// Транзакционное удаление прогонов и проверок из runs/: очистка structured-results.json,
// пересборка PDF и HTML, откат изменённых файлов при ошибке.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { ROOT } from './lib.mjs';
import { collectReports, readJson } from './report-store.mjs';
import { projectRuns, reportOutputFiles, visibleRuns } from './reports.mjs';

const execFileAsync = promisify(execFile);
const BUILD_RUN_SCRIPT = resolve(ROOT, 'tz-demo', 'tools', 'build-run-pdfs.mjs');
const BUILD_PAGES_SCRIPT = resolve(ROOT, 'tz-demo', 'tools', 'build.mjs');
const CROP_ID = /^[A-Za-z0-9_-]+$/;
const MAX_BUFFER = 16 * 1024 * 1024;
const RESULTS_BACKUP = 'structured-results.json';

const fail = (status, message) => Object.assign(new Error(message), { status });

function safeRunId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/.test(value) || value.includes('..')) {
    throw fail(400, 'некорректный идентификатор прогона');
  }
  return value;
}

function safeCheckId(value) {
  if (typeof value !== 'string' || !value || value.length > 128 || value === '.' || value === '..' || /[\\/]/.test(value)) {
    throw fail(400, 'некорректный идентификатор проверки');
  }
  return value;
}

async function readOptionalJson(path, label) {
  let text;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`${label}: файл не читается — ${error.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${label}: файл не читается как JSON — ${error.message}`);
  }
}

async function writeAtomic(path, data) {
  const tmp = `${path}.${randomUUID()}.tmp`;
  await mkdir(dirname(path), { recursive: true });
  try {
    await writeFile(tmp, data);
    await rename(tmp, path);
  } catch (error) {
    await rm(tmp, { force: true }).catch((cleanupError) => { void cleanupError; });
    throw error;
  }
}

const writeJson = (path, value) => writeAtomic(path, `${JSON.stringify(value, null, 2)}\n`);

async function writeJsonIfPresent(path, value) {
  if (!existsSync(path)) return;
  await writeJson(path, value);
}

function cropIdsOf(check) {
  const ids = [];
  for (const fact of check.facts ?? []) {
    for (const crop of fact.crops ?? []) {
      if (typeof crop?.id !== 'string' || !CROP_ID.test(crop.id)) {
        throw new Error(`проверка ${check.id}: некорректный идентификатор вырезки`);
      }
      ids.push(crop.id);
    }
  }
  return ids;
}

function recordIdsOf(checks, runId) {
  const ids = [];
  const seen = new Set();
  for (const check of checks) {
    const registry = check?.registry ?? [];
    if (!Array.isArray(registry)) throw new Error(`прогон ${runId}: проверка ${check?.id ?? '?'} имеет некорректный registry`);
    for (const item of registry) {
      if (item === null || typeof item !== 'object' || typeof item.id !== 'string' || !item.id) {
        throw new Error(`прогон ${runId}: проверка ${check.id} имеет некорректную ссылку реестра`);
      }
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      ids.push(item.id);
    }
  }
  return ids;
}

async function removeCheckFromCopy(runDir, checkId) {
  const checksPath = join(runDir, 'checks.json');
  const data = await readOptionalJson(checksPath, `Отчёты: ${checksPath}`);
  if (data === null || typeof data !== 'object' || !Array.isArray(data.checks)) {
    throw new Error(`Прогон ${runDir}: checks.json должен содержать массив checks`);
  }
  const removed = data.checks.find((check) => check?.id === checkId);
  if (!removed) throw fail(404, `проверка ${checkId} не найдена в прогоне`);
  const nextChecks = data.checks.filter((check) => check?.id !== checkId);
  const nextData = { ...data, checks: nextChecks };
  if (Array.isArray(data.findings_summary)) {
    nextData.findings_summary = data.findings_summary
      .map((finding) => (Array.isArray(finding?.checks)
        ? { ...finding, checks: finding.checks.filter((id) => id !== checkId) }
        : finding))
      .filter((finding) => !Array.isArray(finding?.checks) || finding.checks.length > 0);
  }
  await writeJson(checksPath, nextData);

  const previousCropIds = new Set(cropIdsOf(removed));
  const remainingCropIds = new Set(nextChecks.flatMap((check) => cropIdsOf(check)));
  const cropsIndexPath = join(runDir, 'crops', '_index.json');
  const rawCropIndex = await readOptionalJson(cropsIndexPath, `Вырезки: ${cropsIndexPath}`);
  const cropIndex = rawCropIndex ?? {};
  if (typeof cropIndex !== 'object' || Array.isArray(cropIndex)) {
    throw new Error(`Вырезки: ${cropsIndexPath} должен быть объектом «id → запись»`);
  }
  for (const cropId of previousCropIds) {
    if (remainingCropIds.has(cropId)) continue;
    await rm(join(runDir, 'crops', `${cropId}.png`), { force: true });
    delete cropIndex[cropId];
  }
  await writeJsonIfPresent(cropsIndexPath, cropIndex);

  const cropSpecPath = join(runDir, 'crops.json');
  const cropSpec = await readOptionalJson(cropSpecPath, `Вырезки: ${cropSpecPath}`);
  if (cropSpec !== null) {
    if (typeof cropSpec !== 'object' || Array.isArray(cropSpec) || !Array.isArray(cropSpec.spec)) {
      throw new Error(`Вырезки: ${cropSpecPath}: ожидался объект со списком spec`);
    }
    cropSpec.spec = cropSpec.spec.filter((crop) => remainingCropIds.has(crop?.id));
    await writeJson(cropSpecPath, cropSpec);
  }

  await rm(join(runDir, 'checks', `${checkId}.pdf`), { force: true });
  const checkIndexPath = join(runDir, 'checks', '_index.json');
  const rawCheckIndex = await readOptionalJson(checkIndexPath, `Отчёты проверок: ${checkIndexPath}`);
  const checkIndex = rawCheckIndex ?? {};
  if (typeof checkIndex !== 'object' || Array.isArray(checkIndex)) {
    throw new Error(`Отчёты проверок: ${checkIndexPath} должен быть объектом «id → файл»`);
  }
  delete checkIndex[checkId];
  await writeJsonIfPresent(checkIndexPath, checkIndex);
}

const defaultResultsPath = (rev) => resolve(ROOT, 'tz-demo', 'data', 'revisions', String(rev), 'structured-results.json');

async function defaultRebuildRun(runDir) {
  await execFileAsync(process.execPath, [BUILD_RUN_SCRIPT, runDir], { cwd: ROOT, windowsHide: true, maxBuffer: MAX_BUFFER });
}

async function defaultRebuildPages() {
  await execFileAsync(process.execPath, [BUILD_PAGES_SCRIPT], { cwd: ROOT, windowsHide: true, maxBuffer: MAX_BUFFER });
}

/**
 * Создаёт сериализованный сервис журнала прогонов с транзакционным удалением.
 * @param {object} options Параметры сервиса.
 * @param {string} options.runsDir Каталог прогонов.
 * @param {(rev: number) => string} [options.resultsPath] Путь к structured-results.json ревизии.
 * @param {string} [options.tempRoot] Каталог временных рабочих копий вне runsDir.
 * @param {(runDir: string) => Promise<void>} [options.rebuildRun] Пересборка PDF прогона.
 * @param {() => Promise<void>} [options.rebuildPages] Пересборка HTML-страниц.
 * @param {() => object | Promise<object>} [options.context] Контекст проекции реестра.
 * @param {(dir: string) => Promise<void>} [options.removeWorkDir] Удаление временной рабочей папки; по умолчанию `fs.rm` с повторами.
 * @returns {{listRuns: () => Promise<Array<object>>, deleteRun: (runId: string) => Promise<object>, deleteCheck: (runId: string, checkId: string) => Promise<object>}} Методы сервиса.
 */
export function createReportRuns(options = {}) {
  if (options === null || typeof options !== 'object') throw new Error('createReportRuns: параметры должны быть объектом');
  if (typeof options.runsDir !== 'string' || !options.runsDir) throw new Error('createReportRuns: не указан runsDir');
  const runsDir = resolve(options.runsDir);
  const tempRoot = resolve(options.tempRoot ?? tmpdir());
  const resultsPath = options.resultsPath ?? defaultResultsPath;
  const rebuildRun = options.rebuildRun ?? defaultRebuildRun;
  const rebuildPages = options.rebuildPages ?? defaultRebuildPages;
  const context = options.context ?? (() => ({}));
  const removeWorkDir = options.removeWorkDir ?? ((dir) => rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));

  let tail = Promise.resolve();
  const exclusive = (operation) => {
    const result = tail.then(operation);
    tail = result.then(() => undefined, () => undefined);
    return result;
  };

  const list = async () => projectRuns(visibleRuns(await collectReports(runsDir)), await context());

  const loadRun = async (runId) => {
    const runDir = resolve(runsDir, runId);
    const info = await lstat(runDir).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!info?.isDirectory()) throw fail(404, `прогон ${runId} не найден`);
    const checksPath = join(runDir, 'checks.json');
    if (!existsSync(checksPath)) throw fail(404, `прогон ${runId} не найден`);
    const data = readJson(checksPath, `Отчёты: ${checksPath}`);
    reportOutputFiles(data, runId);
    return { runDir, data };
  };

  const performDeletion = async ({ runDir, data, recordIds, stagedCheckId = null }) => {
    const hasStagedRun = stagedCheckId !== null;
    const resultsFile = resolve(resultsPath(data.run.rev));
    await mkdir(tempRoot, { recursive: true });
    const workDir = await mkdtemp(join(tempRoot, 'delete-'));
    const backupDir = join(workDir, 'backup');
    const stagedDir = join(workDir, 'staged');
    let originalMoved = false;
    let resultsWritten = false;
    let committed = false;
    let originalResults = null;
    try {
      if (hasStagedRun) {
        await cp(runDir, stagedDir, { recursive: true });
        await removeCheckFromCopy(stagedDir, stagedCheckId);
        await rebuildRun(stagedDir);
      }
      try {
        originalResults = await readFile(resultsFile);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      let results = [];
      if (originalResults !== null) {
        try {
          results = JSON.parse(originalResults.toString('utf8'));
        } catch (error) {
          throw new Error(`Структурированные результаты ${resultsFile}: файл не читается как JSON — ${error.message}`);
        }
        if (!Array.isArray(results)) throw new Error(`Структурированные результаты ${resultsFile}: ожидался массив`);
        await writeFile(join(workDir, RESULTS_BACKUP), originalResults);
      }
      if (originalResults !== null) {
        const removeIds = new Set(recordIds);
        const filtered = results.filter((item) => !removeIds.has(item?.id));
        await writeJson(resultsFile, filtered);
        resultsWritten = true;
      }
      await rename(runDir, backupDir);
      originalMoved = true;
      if (hasStagedRun) await rename(stagedDir, runDir);
      await rebuildPages();
      committed = true;
      try {
        await removeWorkDir(workDir);
      } catch (cleanupError) {
        // Удаление уже зафиксировано; ошибка очистки резервной копии не отменяет успешный результат.
        void cleanupError;
      }
    } catch (error) {
      if (committed) throw error;
      if (!resultsWritten && !originalMoved) {
        await removeWorkDir(workDir).catch((cleanupError) => { void cleanupError; });
        throw error;
      }
      try {
        if (resultsWritten) await writeAtomic(resultsFile, originalResults);
        if (originalMoved) {
          await rm(runDir, { recursive: true, force: true });
          await rename(backupDir, runDir);
          await rebuildPages();
        }
      } catch (recoveryError) {
        void recoveryError;
        throw Object.assign(new Error(`не удалось восстановить данные; резервная копия: ${workDir}`), { status: 500, recoveryPath: workDir });
      }
      await removeWorkDir(workDir).catch((cleanupError) => { void cleanupError; });
      throw error;
    }
  };

  return {
    listRuns: () => exclusive(() => list()),
    deleteRun: (runId) => exclusive(async () => {
      safeRunId(runId);
      const { runDir, data } = await loadRun(runId);
      const recordIds = recordIdsOf(data.checks, runId);
      await performDeletion({ runDir, data, recordIds });
      return { deleted: 'run', runId, recordIds };
    }),
    deleteCheck: (runId, checkId) => exclusive(async () => {
      safeRunId(runId);
      safeCheckId(checkId);
      const { runDir, data } = await loadRun(runId);
      const check = data.checks.find((item) => item?.id === checkId);
      if (!check) throw fail(404, `проверка ${checkId} не найдена в прогоне ${runId}`);
      if (data.checks.length === 1) {
        const recordIds = recordIdsOf(data.checks, runId);
        await performDeletion({ runDir, data, recordIds });
        return { deleted: 'run', runId, recordIds };
      }
      const recordIds = recordIdsOf([check], runId);
      await performDeletion({ runDir, data, recordIds, stagedCheckId: checkId });
      return { deleted: 'check', runId, checkId, recordIds };
    }),
  };
}
