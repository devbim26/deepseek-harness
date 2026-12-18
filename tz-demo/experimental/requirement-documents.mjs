// Документы требований экспериментального интерфейса: файлы data/requirement-documents/<documentId>.json
// с разделами и проверками, их задачи агенту и результаты проверок. Документ привязан к загруженному
// файлу «Чертежей NW» через documentId; живая демо-ветка и её реестр ТЗ не меняются.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLASSES, DOMAINS, ROOT, SEVERITIES } from '../tools/lib.mjs';
import { LIMITS, checkTaskText, typicalTask } from '../tools/agent-tasks.mjs';

const here = dirname(fileURLToPath(import.meta.url));
/** Папка документов требований экспериментального интерфейса. */
export const DOCUMENTS_DIR = resolve(here, '..', 'data', 'requirement-documents');
/** Подпапка результатов проверок документов (относительно папки документов). */
export const RESULTS_DIRNAME = 'results';

const RECORD_ID = /^[A-ZА-ЯЁ]{1,4}\d+-\d+$/u;
const VERDICTS = new Set(['pass', 'partial', 'fail', 'na', 'nd']);

const fail = (message, code = 'INVALID') => {
  const error = new Error(message);
  error.code = code;
  return error;
};

const versionOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12);
const displayPath = (path) => {
  const rel = relative(ROOT, path);
  return rel.startsWith('..') ? path : rel.split(sep).join('/');
};
const isText = (value) => typeof value === 'string' && value.trim().length > 0;

function checkRecord(record, label) {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) throw fail(`${label}: проверка не объект`);
  if (!isText(record.id) || !RECORD_ID.test(record.id)) throw fail(`${label}: идентификатор проверки «${record.id}» не вида «ЗИ1-0001»`);
  for (const field of ['domain', 'cls', 'severity', 'short', 'rule', 'quote', 'task']) {
    if (!isText(record[field])) throw fail(`${label}: у проверки ${record.id} пустое или нетекстовое поле ${field}`);
  }
  if (!DOMAINS.includes(record.domain)) throw fail(`${label}: у проверки ${record.id} неизвестный domain ${record.domain}`);
  if (!CLASSES.includes(record.cls)) throw fail(`${label}: у проверки ${record.id} неизвестный cls ${record.cls}`);
  if (!SEVERITIES.includes(record.severity)) throw fail(`${label}: у проверки ${record.id} неизвестная severity ${record.severity}`);
  if (typeof record.approval !== 'boolean') throw fail(`${label}: у проверки ${record.id} небулев approval`);
  checkTaskText(record.task);
  return record;
}

function checkDocument(raw, file) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw fail(`${file}: документ требований должен быть объектом`);
  for (const field of ['documentId', 'name', 'short', 'sourceFile', 'sourceVersion', 'title']) {
    if (!isText(raw[field])) throw fail(`${file}: пустое или нетекстовое поле ${field}`);
  }
  if (!Number.isInteger(raw.revision) || raw.revision <= 0) throw fail(`${file}: revision должен быть положительным целым`);
  if (!Array.isArray(raw.sections) || !raw.sections.length) throw fail(`${file}: sections должен быть непустым массивом`);
  const ids = new Set();
  for (const section of raw.sections) {
    if (section === null || typeof section !== 'object' || Array.isArray(section)) throw fail(`${file}: раздел документа не объект`);
    if (!isText(section.num) || !isText(section.title)) throw fail(`${file}: у раздела пустые num или title`);
    if (!Array.isArray(section.checks) || !section.checks.length) throw fail(`${file}: раздел ${section.num} не содержит проверок`);
    for (const record of section.checks) {
      checkRecord(record, `${file}: раздел ${section.num}`);
      if (ids.has(record.id)) throw fail(`${file}: проверка ${record.id} встречается дважды`);
      ids.add(record.id);
    }
  }
  return raw;
}

function readDocumentFile(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    throw fail(`документ требований ${path} не читается: ${error.code ?? error.message}`);
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw fail(`документ требований ${path} не JSON: ${error.message}`);
  }
  checkDocument(raw, path);
  return { raw, text, version: versionOf(text), path };
}

function readDocumentFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => /^[^/]+\.json$/.test(name) && !name.endsWith('.results.json') && name !== 'package.json')
    .sort()
    .map((name) => readDocumentFile(resolve(dir, name)));
}

function resultOfDocument(resultsDir, documentId) {
  const path = resolve(resultsDir, `${documentId}.json`);
  if (!existsSync(path)) return [];
  let list;
  try {
    list = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw fail(`результаты документа ${documentId} не читаются как JSON: ${error.message}`);
  }
  if (!Array.isArray(list)) throw fail(`результаты документа ${documentId}: ожидался массив результатов`);
  return list;
}

function checkResult(result, knownIds, documentId) {
  if (result === null || typeof result !== 'object' || Array.isArray(result)) throw fail(`результат документа ${documentId} не объект`);
  const id = typeof result.id === 'string' ? result.id : '?';
  if (!knownIds.has(result.id)) throw fail(`результат ${id}: неизвестный ID в документе ${documentId}`);
  if (!VERDICTS.has(result.verdict)) throw fail(`результат ${id}: неизвестный вердикт ${result.verdict}`);
  for (const field of ['fact', 'evidence', 'jobId', 'answer']) {
    if (typeof result[field] !== 'string' || !result[field].trim()) throw fail(`результат ${id}: пустое или нетекстовое поле ${field}`);
  }
  if (typeof result.house !== 'string' || !result.house.trim()) throw fail(`результат ${id}: не указан дом`);
  if (typeof result.note !== 'string') throw fail(`результат ${id}: нетекстовое поле note`);
  if (result.reportPath !== undefined && typeof result.reportPath !== 'string') {
    throw fail(`результат ${id}: нетекстовое поле reportPath`);
  }
  if (result.reportName !== undefined && typeof result.reportName !== 'string') {
    throw fail(`результат ${id}: нетекстовое поле reportName`);
  }
  return result;
}

function projectDocument(entry, results) {
  const { raw } = entry;
  const partId = `${raw.short}${raw.revision}`;
  const keys = new Map();
  const records = [];
  const tasks = {};
  for (const section of raw.sections) {
    const sectionKey = `${partId}|${section.num}`;
    keys.set(sectionKey, { total: 0, configured: 0 });
    for (const check of section.checks) {
      const record = {
        id: check.id,
        section: section.num,
        title: section.title,
        page: 1,
        domain: check.domain,
        cls: check.cls,
        severity: check.severity,
        approval: check.approval,
        short: check.short,
        rule: check.rule,
        quote: check.quote,
        configured: true,
      };
      records.push(record);
      tasks[record.id] = { text: check.task, typical: check.task === typicalTask(record) };
      keys.get(sectionKey).total += 1;
      keys.get(sectionKey).configured += 1;
    }
  }
  const knownIds = new Set(records.map((record) => record.id));
  const byId = new Map();
  for (const item of results) {
    const result = checkResult(item, knownIds, raw.documentId);
    byId.set(result.id, result);
  }
  const byHouse = {};
  for (const record of records) {
    const result = byId.get(record.id);
    if (!result) continue;
    const { reportPath, reportName, ...rest } = result;
    record.result = rest;
    if (typeof reportPath === 'string' && reportPath.trim()) {
      record.report = {
        href: `/api/nw/report?path=${encodeURIComponent(reportPath)}`,
        name: typeof reportName === 'string' && reportName.trim() ? reportName : 'отчёт.pdf',
        ready: true,
        size: 0,
      };
    }
    const stats = byHouse[result.house] ?? { checked: 0, pass: 0, partial: 0, fail: 0, na: 0, nd: 0, pending: 0 };
    stats.checked += 1;
    if (Object.hasOwn(stats, result.verdict)) stats[result.verdict] += 1;
    byHouse[result.house] = stats;
  }
  const total = records.length;
  for (const stats of Object.values(byHouse)) stats.pending = Math.max(0, total - stats.checked);
  const outline = {
    key: partId,
    num: raw.short,
    title: raw.name,
    page: 1,
    children: raw.sections.map((section) => ({
      key: `${partId}|${section.num}`,
      num: section.num,
      title: section.title,
      page: 1,
      children: [],
    })),
  };
  const counts = { [partId]: { total, configured: total }, ...Object.fromEntries(keys) };
  return {
    id: raw.documentId,
    kind: 'document',
    documentId: raw.documentId,
    name: raw.name,
    short: raw.short,
    revision: raw.revision,
    title: raw.title,
    sourceFile: raw.sourceFile,
    sourceVersion: raw.sourceVersion,
    chapters: [{
      part: { id: partId, name: raw.name, short: raw.short, topic: raw.title },
      outline,
      records,
      counts,
      stats: { total, configured: total, unchecked: 0, byHouse },
    }],
    tasks,
    tasksVersion: entry.version,
    file: displayPath(entry.path),
  };
}

/**
 * Читает документы требований и проецирует их в структуру страницы «Проверки».
 * @param {{dir?: string, resultsDir?: string}} [options] Папка документов и папка результатов.
 * @returns {object[]} Документы с главами, проверками и задачами.
 */
export function loadRequirementDocuments({ dir = DOCUMENTS_DIR, resultsDir = resolve(dir, RESULTS_DIRNAME) } = {}) {
  const entries = readDocumentFiles(dir);
  const seenIds = new Map();
  const documents = [];
  for (const entry of entries) {
    const documentId = entry.raw.documentId;
    if (seenIds.has(documentId)) throw fail(`documentId ${documentId} встречается в двух файлах: ${seenIds.get(documentId)} и ${entry.path}`);
    seenIds.set(documentId, entry.path);
    const results = resultOfDocument(resultsDir, documentId);
    documents.push(projectDocument(entry, results));
  }
  const recordIds = new Set();
  for (const document of documents) {
    for (const chapter of document.chapters) {
      for (const record of chapter.records) {
        if (recordIds.has(record.id)) throw fail(`проверка ${record.id} встречается в нескольких документах требований`);
        recordIds.add(record.id);
      }
    }
  }
  return documents;
}

/**
 * Ищет проверку документа требований по её идентификатору.
 * @param {string} recordId Идентификатор проверки.
 * @param {{dir?: string, resultsDir?: string}} [options] Папки документов и результатов.
 * @returns {{document: object, chapter: object, record: object, task: object}|null} Найденная проверка.
 */
export function findRequirementRecord(recordId, options = {}) {
  const documents = loadRequirementDocuments(options);
  for (const document of documents) {
    for (const chapter of document.chapters) {
      const record = chapter.records.find((item) => item.id === recordId);
      if (record) return { document, chapter, record, task: document.tasks[recordId] };
    }
  }
  return null;
}

/**
 * Заменяет текст задачи агенту проверки документа требований; файл пишется атомарно после проверки версии.
 * @param {{dir?: string, resultsDir?: string, recordId: string, text: string, version: string}} options Правка задачи и версия файла.
 * @returns {{documentId: string, recordId: string, tasks: object, tasksVersion: string}} Обновлённый снимок задач.
 */
export function updateRequirementDocumentTask({ dir = DOCUMENTS_DIR, resultsDir = resolve(dir, RESULTS_DIRNAME), recordId, text, version }) {
  const entries = readDocumentFiles(dir);
  const entry = entries.find((item) => item.raw.sections.some((section) => section.checks.some((check) => check.id === recordId)));
  if (!entry) throw fail(`проверки ${recordId} нет в документах требований`, 'NOT_FOUND');
  if (entry.version !== version) throw fail('файл документа требований изменён — перезагрузите страницу', 'CONFLICT');
  let task;
  try {
    task = checkTaskText(text);
  } catch (error) {
    throw fail(error.message, 'INVALID');
  }
  const check = entry.raw.sections.flatMap((section) => section.checks).find((item) => item.id === recordId);
  check.task = task;
  const nextText = `${JSON.stringify(entry.raw, null, 2)}\n`;
  const tmp = `${entry.path}.tmp`;
  writeFileSync(tmp, nextText, 'utf8');
  try {
    renameSync(tmp, entry.path);
  } catch (error) {
    throw fail(`файл документа требований не перезаписан: ${error.code ?? error.message}`);
  }
  const documents = loadRequirementDocuments({ dir, resultsDir });
  const document = documents.find((item) => item.documentId === entry.raw.documentId);
  return {
    documentId: entry.raw.documentId,
    recordId,
    tasks: document.tasks,
    tasksVersion: versionOf(nextText),
  };
}

/**
 * Сохраняет результат проверки документа требований в файл results/<documentId>.json.
 * @param {{resultsDir: string, documentId: string, result: object}} options Папка результатов, документ и результат.
 * @returns {void}
 */
export function saveRequirementDocumentResult({ resultsDir, documentId, result }) {
  const path = resolve(resultsDir, `${documentId}.json`);
  let list = [];
  if (existsSync(path)) {
    try {
      list = JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
      throw fail(`результаты документа ${documentId} не читаются как JSON: ${error.message}`);
    }
    if (!Array.isArray(list)) throw fail(`результаты документа ${documentId}: ожидался массив результатов`);
  }
  const index = list.findIndex((item) => item !== null && typeof item === 'object' && item.id === result.id);
  if (index >= 0) list[index] = result;
  else list.push(result);
  mkdirSync(resultsDir, { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(list, null, 2)}\n`, 'utf8');
  renameSync(tmp, path);
}

/** Пределы длины задач и собранного промпта — те же, что у задач ТЗ. */
export { LIMITS };
