// Сборка размеченного PDF: копия оригинала документации с выделениями,
// рамками и комментариями в аннотациях PDF. Для пакета собираются комментарии
// всех проверок в один документ. Данные берутся из локальных прогонов
// tz-demo/runs (checks.json и crops/_index.json) и исходных PDF в корне чекаута.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const BUILD_TIMEOUT_MS = 60_000;
const VERDICT_LABELS = {
  'соответствует': 'Соответствует',
  'частично': 'Соответствует частично',
  'не соответствует': 'Не соответствует',
  'не проверено': 'Не проверено',
};

const fail = (status, message) => Object.assign(new Error(message), { status });
const safeName = (value) => String(value).replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '') || 'check';

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    throw fail(error?.code === 'ENOENT' ? 404 : 500, `не прочитан ${path}: ${error.message}`);
  }
}

async function listRuns(runsDir) {
  const entries = await readdir(runsDir, { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort().reverse();
}

async function loadChecks(runsDir, runName) {
  const directory = join(runsDir, runName);
  if (resolve(directory) !== resolve(runsDir, basename(runName))) throw fail(400, 'некорректный идентификатор прогона');
  const data = await readJson(join(directory, 'checks.json'));
  if (!data || !Array.isArray(data.checks)) throw fail(500, `прогон ${runName}: нет списка проверок`);
  return { directory, data };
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

function fallbackSource(data, check, repoRoot) {
  const documents = Array.isArray(data.documents) ? data.documents : [];
  const domain = typeof check.domain === 'string' ? check.domain : '';
  const matching = documents.find((item) => typeof item?.set === 'string' && domain && item.set.endsWith(`-${domain}`)) ?? documents[0];
  if (matching && typeof matching.file === 'string') {
    const source = resolve(repoRoot, matching.file);
    if (source.startsWith(repoRoot + sep) && source.endsWith('.pdf')) return source;
  }
  return null;
}

// Аннотации одной проверки: координаты вырезок из crops/_index.json или общая заметка,
// если у проверки нет размеченных вырезок.
async function collectCheckAnnotations({ runsDir, repoRoot, revisionRecord, run, checkId }) {
  const target = await resolveTarget({ runsDir, revisionRecord, run, checkId });
  const { check, data, recordId } = target;
  const verdictLabel = VERDICT_LABELS[check.status] ?? check.status ?? 'Не проверено';
  const index = await readJson(join(target.directory, 'crops', '_index.json')).catch(() => ({}));
  const annotations = [];
  for (const fact of Array.isArray(check.facts) ? check.facts : []) {
    for (const crop of Array.isArray(fact.crops) ? fact.crops : []) {
      const meta = index[crop.id];
      if (!meta || !Array.isArray(meta.rect) || !meta.file || !Number.isInteger(meta.page) || meta.page < 1) continue;
      const source = resolve(repoRoot, meta.file);
      if (!source.startsWith(repoRoot + sep) || !source.endsWith('.pdf')) continue;
      annotations.push({
        source,
        page: meta.page,
        rect: meta.rect,
        title: `Проверка ${check.id}`,
        subject: verdictLabel,
        comment: commentOf(check, fact, crop, meta, verdictLabel),
      });
    }
  }
  if (annotations.length === 0) {
    const source = fallbackSource(data, check, repoRoot);
    if (!source) throw fail(404, `для проверки ${check.id} не найден исходный PDF документации`);
    const comment = [
      `Проверка ${check.id} · ${check.title || 'без названия'}`,
      `Вердикт: ${verdictLabel}`,
      check.found ? `Установлено: ${check.found}` : '',
      check.conclusion ? `Вывод: ${check.conclusion}` : '',
      'Размеченных вырезок по проверке нет — замечание приведено общей заметкой.',
    ].filter(Boolean).join('\n');
    annotations.push({
      source,
      page: 1,
      sticky: true,
      title: `Проверка ${check.id}`,
      subject: verdictLabel,
      comment,
    });
  }
  return { recordId, check, verdictLabel, annotations };
}

// Объединяет аннотации проверок в один план: несколько проверок на одном листе и разные
// исходные документы сводятся в общий список, заметки без вырезок раскладываются по странице.
function mergePlan(entries, { title, subject }) {
  const documents = new Map();
  for (const entry of entries) {
    for (const annotation of entry.annotations) {
      const { source, ...item } = annotation;
      if (!documents.has(source)) documents.set(source, { source, annotations: [] });
      documents.get(source).annotations.push(item);
    }
  }
  for (const document of documents.values()) {
    const stickyCount = new Map();
    for (const item of document.annotations) {
      if (!item.sticky) continue;
      const page = item.page || 1;
      const index = stickyCount.get(page) ?? 0;
      stickyCount.set(page, index + 1);
      item.point = [36, 36 + index * 28];
    }
    document.annotations.sort((a, b) => (a.page || 1) - (b.page || 1)
      || (a.rect?.[1] ?? a.point?.[1] ?? 0) - (b.rect?.[1] ?? b.point?.[1] ?? 0)
      || (a.rect?.[0] ?? a.point?.[0] ?? 0) - (b.rect?.[0] ?? b.point?.[0] ?? 0));
  }
  return { title, subject, documents: [...documents.values()] };
}

async function buildSingle({ runsDir, repoRoot, revisionRecord, run, checkId }) {
  const entry = await collectCheckAnnotations({ runsDir, repoRoot, revisionRecord, run, checkId });
  const filename = `Размеченный_${safeName(entry.recordId || entry.check.id)}_${safeName(entry.check.id)}${entry.check.domain ? `_${safeName(entry.check.domain)}` : ''}.pdf`;
  return {
    filename,
    plan: mergePlan([entry], {
      title: `Размеченный PDF · ${entry.recordId || entry.check.id}${entry.check.domain ? ` · ${entry.check.domain}` : ''}`,
      subject: `${entry.check.id} · ${entry.verdictLabel}`,
    }),
  };
}

async function buildPackage({ runsDir, repoRoot, recordIds, packageNumber }) {
  const entries = [];
  for (const recordId of recordIds) {
    try {
      entries.push(await collectCheckAnnotations({ runsDir, repoRoot, revisionRecord: recordId }));
    } catch (error) {
      // Проверки без локального прогона с разметкой пропускаются: пакет собирается по тем, что есть.
      if (error?.status === 404) continue;
      throw error;
    }
  }
  if (entries.length === 0) throw fail(404, 'для проверок пакета не найдены прогоны с размеченными данными');
  return {
    filename: `Размеченный_Пакет-${safeName(packageNumber)}.pdf`,
    plan: mergePlan(entries, {
      title: `Размеченный PDF · пакет № ${packageNumber} · все проверки`,
      subject: `Проверок в пакете: ${entries.length}`,
    }),
  };
}

/**
 * Создаёт сборщик размеченных PDF по локальным прогонам.
 * @param {{runsDir: string, repoRoot: string, scriptPath: string, python?: string}} options
 * @returns {(query: {recordId?: string, run?: string, checkId?: string, recordIds?: string[], packageNumber?: string}) => Promise<{body: Buffer, filename: string}>}
 */
export function createAnnotatedPdf({ runsDir, repoRoot, scriptPath, python = 'python' }) {
  const root = resolve(repoRoot);
  return async function annotatedPdf({ recordId = '', run = '', checkId = '', recordIds = [], packageNumber = '' } = {}) {
    const built = packageNumber
      ? await buildPackage({ runsDir, repoRoot: root, recordIds, packageNumber })
      : await buildSingle({ runsDir, repoRoot: root, revisionRecord: recordId.trim(), run: run.trim(), checkId: checkId.trim() });
    const work = await mkdtemp(join(tmpdir(), 'tz-annotated-'));
    try {
      const planPath = join(work, 'plan.json');
      const outPath = join(work, 'annotated.pdf');
      await writeFile(planPath, JSON.stringify(built.plan), 'utf8');
      try {
        await execFileAsync(python, [scriptPath, planPath, outPath], { cwd: root, timeout: BUILD_TIMEOUT_MS });
      } catch (error) {
        const detail = typeof error?.stderr === 'string' && error.stderr.trim()
          ? error.stderr.trim()
          : (error?.message ?? String(error));
        throw fail(500, `размеченный PDF не собран: ${detail}`);
      }
      return { body: await readFile(outPath), filename: built.filename };
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  };
}
