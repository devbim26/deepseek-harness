// Сборка размеченного PDF: копия оригинала документации с выделениями,
// рамками и комментариями в аннотациях PDF. Для пакета собираются комментарии
// всех проверок в один документ. Данные берутся из локальных прогонов
// tz-demo/runs (checks.json и crops/_index.json) и исходных PDF в корне чекаута.
import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const BUILD_TIMEOUT_MS = 60_000;
const MAX_BUFFER = 16 * 1024 * 1024;
const CACHE_DIR = '.annotated-cache';
const VERDICT_LABELS = {
  'соответствует': 'Соответствует',
  'частично': 'Соответствует частично',
  'не соответствует': 'Не соответствует',
  'не проверено': 'Не проверено',
};
const VERDICT_TONES = {
  'соответствует': 'pass',
  'частично': 'partial',
  'не соответствует': 'fail',
  'не проверено': 'unknown',
};
const TONE_SEVERITY = { fail: 3, partial: 2, pass: 1, unknown: 0 };

const fail = (status, message) => Object.assign(new Error(message), { status });
const safeName = (value) => String(value).replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '') || 'check';

/**
 * Возвращает тон вердикта для цветов разметки.
 * @param {string} [status] Статус проверки из checks.json.
 * @returns {'pass'|'partial'|'fail'|'unknown'} Тон вердикта.
 */
export function verdictTone(status) {
  return VERDICT_TONES[status] ?? 'unknown';
}

/**
 * Возвращает человекочитаемый вердикт проверки.
 * @param {string} [status] Статус проверки из checks.json.
 * @returns {string} Подпись вердикта.
 */
export function verdictLabel(status) {
  return VERDICT_LABELS[status] ?? status ?? 'Не проверено';
}

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') throw fail(404, `не прочитан ${path}: файл не найден`);
    if (error instanceof SyntaxError) throw fail(500, `не прочитан ${path}: некорректный JSON — ${error.message}`);
    throw fail(500, `не прочитан ${path}: ${error.message}`);
  }
}

async function listRuns(runsDir) {
  const entries = await readdir(runsDir, { withFileTypes: true }).catch(() => []);
  const names = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const checksPath = join(runsDir, entry.name, 'checks.json');
    const present = await stat(checksPath).then((info) => info.isFile(), () => false);
    if (present) names.push(entry.name);
  }
  return names.sort().reverse();
}

async function loadChecks(runsDir, runName) {
  if (typeof runName !== 'string' || runName === '' || runName === '.' || runName === '..' || /[\\/]/.test(runName)) {
    throw fail(400, 'некорректный идентификатор прогона');
  }
  const directory = join(runsDir, runName);
  if (resolve(directory) !== resolve(runsDir, basename(runName))) throw fail(400, 'некорректный идентификатор прогона');
  const data = await readJson(join(directory, 'checks.json'));
  if (!data || !Array.isArray(data.checks)) throw fail(500, `прогон ${runName}: нет списка проверок`);
  return { directory, data };
}

async function loadCropIndex(directory) {
  const path = join(directory, 'crops', '_index.json');
  try {
    const index = JSON.parse(await readFile(path, 'utf8'));
    if (!index || typeof index !== 'object' || Array.isArray(index)) {
      throw fail(500, `не прочитан ${path}: ожидался объект «id → запись»`);
    }
    return index;
  } catch (error) {
    if (error?.code === 'ENOENT') return {};
    if (error?.status) throw error;
    if (error instanceof SyntaxError) throw fail(500, `не прочитан ${path}: некорректный JSON — ${error.message}`);
    throw fail(500, `не прочитан ${path}: ${error.message}`);
  }
}

async function resolveTarget({ runsDir, revisionRecord, run, checkId }) {
  if (run && checkId) {
    const loaded = await loadChecks(runsDir, run);
    const check = loaded.data.checks.find((item) => item.id === checkId);
    if (!check) throw fail(404, `проверки ${checkId} нет в прогоне ${run}`);
    return { runName: run, directory: loaded.directory, data: loaded.data, check, recordId: revisionRecord || (check.registry?.[0]?.id ?? '') };
  }
  if (!revisionRecord) throw fail(400, 'нужен параметр record или пара run и check');
  for (const runName of await listRuns(runsDir)) {
    const loaded = await loadChecks(runsDir, runName);
    const check = loaded.data.checks.find((item) => (item.registry ?? []).some((entry) => entry?.id === revisionRecord));
    if (check) return { runName, directory: loaded.directory, data: loaded.data, check, recordId: revisionRecord };
  }
  throw fail(404, `для записи ${revisionRecord} не найден прогон с проверкой`);
}

function commentOf(check, fact, crop, meta, verdictLabel) {
  const sheet = meta.sheet || `стр. ${meta.page}`;
  const note = crop.caption || meta.note || '';
  return [
    `Проверка ${check.id} · ${check.title || 'без названия'}`,
    `Вердикт: ${verdictLabel}`,
    fact?.text ? `Факт: ${fact.text}` : '',
    `Лист: ${sheet} (стр. ${meta.page})`,
    note ? `Вырезка: ${note}` : '',
  ].filter(Boolean).join('\n');
}

function fallbackComment(check, verdictLabel) {
  return [
    `Проверка ${check.id} · ${check.title || 'без названия'}`,
    `Вердикт: ${verdictLabel}`,
    check.found ? `Установлено: ${check.found}` : '',
    check.conclusion ? `Вывод: ${check.conclusion}` : '',
    'Размеченных вырезок по проверке нет — замечание приведено на сводной странице.',
  ].filter(Boolean).join('\n');
}

function documentOrderOf(data, root) {
  const documents = Array.isArray(data?.documents) ? data.documents : [];
  const order = [];
  for (const item of documents) {
    if (typeof item?.file !== 'string') continue;
    const source = resolve(root, item.file);
    if (source.startsWith(root + sep) && source.endsWith('.pdf') && !order.includes(source)) order.push(source);
  }
  return order;
}

/**
 * Собирает аннотации одной проверки из вырезок; при отсутствии вырезок формирует заметку для сводной страницы.
 * @param {object} options Параметры разбора проверки.
 * @param {object} options.check Проверка из checks.json.
 * @param {object} [options.cropIndex] Индекс вырезок crops/_index.json.
 * @param {string} options.repoRoot Корень чекаута с исходными PDF.
 * @param {string} [options.recordId] Идентификатор записи реестра для имени файла.
 * @returns {{recordId: string, check: object, verdictLabel: string, tone: string, annotations: Array<object>, note: object|null, warnings: string[]}} Аннотации и заметка проверки.
 */
export function collectCheckAnnotations({ check, cropIndex = {}, repoRoot, recordId = '' }) {
  const root = resolve(repoRoot);
  const label = verdictLabel(check.status);
  const tone = verdictTone(check.status);
  const warnings = [];
  const annotations = [];
  let sequence = 0;
  for (const fact of Array.isArray(check.facts) ? check.facts : []) {
    for (const crop of Array.isArray(fact.crops) ? fact.crops : []) {
      const cropId = typeof crop?.id === 'string' ? crop.id : '';
      const meta = cropId ? cropIndex[cropId] : undefined;
      if (!meta) {
        warnings.push(`проверка ${check.id}: вырезка ${cropId || '?'} не найдена в crops/_index.json`);
        continue;
      }
      const rect = Array.isArray(meta.rect) && meta.rect.length === 4 && meta.rect.every(Number.isFinite)
        ? meta.rect.map(Number)
        : null;
      if (!rect || !meta.file || !Number.isInteger(meta.page) || meta.page < 1) {
        warnings.push(`проверка ${check.id}: вырезка ${cropId} имеет некорректные координаты или страницу`);
        continue;
      }
      const source = resolve(root, meta.file);
      if (!source.startsWith(root + sep) || !source.endsWith('.pdf')) {
        warnings.push(`проверка ${check.id}: вырезка ${cropId} ссылается на PDF вне корня чекаута`);
        continue;
      }
      sequence += 1;
      annotations.push({
        source,
        page: meta.page,
        rect,
        label: `${check.id}.${sequence}`,
        title: `Проверка ${check.id}`,
        subject: label,
        tone,
        comment: commentOf(check, fact, crop, meta, label),
      });
    }
  }
  const note = annotations.length === 0
    ? {
      id: check.id,
      title: check.title || 'без названия',
      domain: typeof check.domain === 'string' ? check.domain : '',
      verdict: label,
      status: check.status ?? '',
      tone,
      comment: fallbackComment(check, label),
    }
    : null;
  return { recordId, check, verdictLabel: label, tone, annotations, note, warnings };
}

/**
 * Объединяет аннотации проверок в план: одинаковые вырезки разных проверок сводятся в одну
 * аннотацию с общим комментарием, документы идут в порядке checks.json.
 * @param {Array<object>} entries Результаты collectCheckAnnotations.
 * @param {{title: string, subject: string, documentOrder?: string[]}} options Заголовок и порядок документов.
 * @returns {object} План сборки размеченного PDF.
 */
export function mergePlan(entries, { title, subject, documentOrder = [] }) {
  const warnings = [];
  const checks = [];
  const notes = [];
  const byKey = new Map();
  const encountered = [];
  for (const entry of entries) {
    warnings.push(...(entry.warnings ?? []));
    checks.push({
      id: entry.check.id,
      title: entry.check.title || 'без названия',
      domain: typeof entry.check.domain === 'string' ? entry.check.domain : '',
      verdict: entry.verdictLabel,
      status: entry.check.status ?? '',
      tone: entry.tone,
      annotations: entry.annotations.length,
      notes: entry.note ? 1 : 0,
    });
    if (entry.note) notes.push(entry.note);
    for (const annotation of entry.annotations) {
      const key = `${annotation.source}\u0000${annotation.page}\u0000${annotation.rect.join(',')}`;
      const existing = byKey.get(key);
      if (!existing) {
        const merged = {
          source: annotation.source,
          page: annotation.page,
          rect: [...annotation.rect],
          title: annotation.title,
          subject: annotation.subject,
          tone: annotation.tone,
          comment: annotation.comment,
          checkIds: [entry.check.id],
          labels: [annotation.label],
          verdicts: [entry.verdictLabel],
          label: annotation.label,
        };
        byKey.set(key, merged);
        encountered.push(merged);
        continue;
      }
      if (!existing.checkIds.includes(entry.check.id)) existing.checkIds.push(entry.check.id);
      if (!existing.verdicts.includes(entry.verdictLabel)) existing.verdicts.push(entry.verdictLabel);
      existing.labels.push(annotation.label);
      existing.comment = `${existing.comment}\n\n— — —\n\n${annotation.comment}`;
      existing.title = `Проверка ${existing.checkIds.join(', ')}`;
      existing.subject = existing.verdicts.join(' / ');
      if (TONE_SEVERITY[annotation.tone] > TONE_SEVERITY[existing.tone]) existing.tone = annotation.tone;
      existing.label = `${existing.labels[0]} +${existing.labels.length - 1}`;
    }
  }
  const bySource = new Map();
  for (const annotation of encountered) {
    if (!bySource.has(annotation.source)) bySource.set(annotation.source, []);
    bySource.get(annotation.source).push(annotation);
  }
  const sources = [];
  for (const source of documentOrder) {
    if (bySource.has(source) && !sources.includes(source)) sources.push(source);
  }
  for (const source of bySource.keys()) {
    if (!sources.includes(source)) sources.push(source);
  }
  const documents = sources.map((source) => ({
    source,
    name: basename(source),
    annotations: bySource.get(source).sort((a, b) => a.page - b.page
      || (a.rect[1] ?? 0) - (b.rect[1] ?? 0)
      || (a.rect[0] ?? 0) - (b.rect[0] ?? 0)
      || a.label.localeCompare(b.label)),
  }));
  return { title, subject, checks, documents, notes, warnings };
}

async function buildSingle({ runsDir, repoRoot, revisionRecord, run, checkId }) {
  const target = await resolveTarget({ runsDir, revisionRecord, run, checkId });
  const cropIndex = await loadCropIndex(target.directory);
  const entry = collectCheckAnnotations({ check: target.check, cropIndex, repoRoot, recordId: target.recordId });
  const filename = `Размеченный_${safeName(entry.recordId || entry.check.id)}_${safeName(entry.check.id)}${entry.check.domain ? `_${safeName(entry.check.domain)}` : ''}.pdf`;
  return {
    filename,
    plan: mergePlan([entry], {
      title: `Размеченный PDF · ${entry.recordId || entry.check.id}${entry.check.domain ? ` · ${entry.check.domain}` : ''}`,
      subject: `${entry.check.id} · ${entry.verdictLabel}`,
      documentOrder: documentOrderOf(target.data, resolve(repoRoot)),
    }),
  };
}

async function buildPackage({ runsDir, repoRoot, run }) {
  const loaded = await loadChecks(runsDir, run);
  const root = resolve(repoRoot);
  const cropIndex = await loadCropIndex(loaded.directory);
  const entries = [];
  for (const check of loaded.data.checks) {
    entries.push(collectCheckAnnotations({ check, cropIndex, repoRoot: root }));
  }
  if (!entries.length) throw fail(404, `в прогоне ${run} нет проверок с размеченными данными`);
  return {
    filename: `Размеченный_${safeName(run)}.pdf`,
    plan: mergePlan(entries, {
      title: `Размеченный PDF · ${run}`,
      subject: `Проверок в пакете: ${entries.length}`,
      documentOrder: documentOrderOf(loaded.data, root),
    }),
  };
}

async function fingerprintOf(plan, { scriptPath, python }) {
  const hash = createHash('sha256');
  hash.update(JSON.stringify(plan));
  hash.update(`\0python:${python}`);
  const script = await stat(scriptPath).catch(() => null);
  hash.update(`\0script:${script?.size ?? 0}:${script?.mtimeMs ?? 0}`);
  for (const document of plan.documents) {
    const info = await stat(document.source).catch(() => null);
    hash.update(`\0source:${document.source}:${info?.size ?? -1}:${info?.mtimeMs ?? -1}`);
  }
  return hash.digest('hex');
}

async function buildIntoCache({ plan, scriptPath, python, root, cacheDir, cachePath }) {
  const work = await mkdtemp(join(tmpdir(), 'tz-annotated-'));
  const outTemp = join(cacheDir, `.${basename(cachePath)}.${randomUUID()}.tmp`);
  try {
    await mkdir(cacheDir, { recursive: true });
    const planPath = join(work, 'plan.json');
    await writeFile(planPath, JSON.stringify(plan), 'utf8');
    try {
      await execFileAsync(python, [scriptPath, planPath, outTemp], {
        cwd: root,
        timeout: BUILD_TIMEOUT_MS,
        windowsHide: true,
        maxBuffer: MAX_BUFFER,
      });
    } catch (error) {
      const detail = typeof error?.stderr === 'string' && error.stderr.trim()
        ? error.stderr.trim()
        : (error?.message ?? String(error));
      throw fail(500, `размеченный PDF не собран: ${detail}`);
    }
    try {
      await rename(outTemp, cachePath);
    } catch (error) {
      const existing = await stat(cachePath).catch(() => null);
      if (!existing?.isFile()) throw error;
      await rm(outTemp, { force: true }).catch(() => {});
    }
    const info = await stat(cachePath);
    return info.size;
  } finally {
    await rm(outTemp, { force: true }).catch(() => {});
    await rm(work, { recursive: true, force: true });
  }
}

/**
 * Создаёт сборщик размеченных PDF по локальным прогонам.
 * @param {{runsDir: string, repoRoot: string, scriptPath: string, python?: string}} options
 * @returns {(query: {recordId?: string, run?: string, checkId?: string, packageRun?: string}) => Promise<{path: string, filename: string, size: number}>}
 */
export function createAnnotatedPdf({ runsDir, repoRoot, scriptPath, python = 'python' }) {
  const root = resolve(repoRoot);
  const cacheDir = resolve(runsDir, CACHE_DIR);
  const pending = new Map();
  return async function annotatedPdf({ recordId = '', run = '', checkId = '', packageRun = '' } = {}) {
    const built = packageRun
      ? await buildPackage({ runsDir, repoRoot: root, run: packageRun.trim() })
      : await buildSingle({ runsDir, repoRoot: root, revisionRecord: recordId.trim(), run: run.trim(), checkId: checkId.trim() });
    if (built.plan.warnings?.length) console.warn('[размеченный PDF]', ...built.plan.warnings);
    const fingerprint = await fingerprintOf(built.plan, { scriptPath, python });
    const cachePath = join(cacheDir, `${fingerprint}.pdf`);
    const cached = await stat(cachePath).catch(() => null);
    if (cached?.isFile()) return { path: cachePath, filename: built.filename, size: cached.size };
    let pendingBuild = pending.get(cachePath);
    if (!pendingBuild) {
      pendingBuild = buildIntoCache({
        plan: built.plan,
        scriptPath,
        python,
        root,
        cacheDir,
        cachePath,
      });
      pending.set(cachePath, pendingBuild);
      pendingBuild.finally(() => pending.delete(cachePath)).catch(() => {});
    }
    const size = await pendingBuild;
    return { path: cachePath, filename: built.filename, size };
  };
}
