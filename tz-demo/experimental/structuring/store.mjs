// Хранилище модуля структуризации: документы требований в data/requirement-documents/<documentId>.json,
// результаты проверок в results/<documentId>.json, задачи агенту и версии файлов. Запись атомарная,
// входные данные проходят validate.mjs; ошибки — StructuringError.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from '../../tools/lib.mjs';
import { StructuringError } from './errors.mjs';
import { LIMITS } from './limits.mjs';
import { projectDocument } from './project.mjs';
import { parseDocumentText, validateResult, validateTaskText } from './validate.mjs';

const here = dirname(fileURLToPath(import.meta.url));
/** Папка документов требований модуля структуризации. */
export const DOCUMENTS_DIR = resolve(here, '..', '..', 'data', 'requirement-documents');
/** Подпапка результатов проверок документов (относительно папки документов). */
export const RESULTS_DIRNAME = 'results';

const versionOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12);
const displayPath = (path) => {
  const rel = relative(ROOT, path);
  return rel.startsWith('..') ? path : rel.split(sep).join('/');
};
const knownIdsOf = (raw) => new Set(raw.sections.flatMap((section) => section.checks.map((check) => check.id)));

function writeAtomic(path, text, label) {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, text, 'utf8');
  try {
    renameSync(tmp, path);
  } catch (error) {
    throw new StructuringError('INTERNAL', `${label}: файл не перезаписан — ${error.code ?? error.message}`);
  }
}

function readDocumentFile(path) {
  const label = displayPath(path);
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    throw new StructuringError('INVALID', `документ требований ${label} не читается: ${error.code ?? error.message}`);
  }
  const raw = parseDocumentText(text, label);
  return { raw, text, version: versionOf(text), path: label, fullPath: path };
}

function readDocumentFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => /^[^/]+\.json$/.test(name) && !name.endsWith('.results.json') && name !== 'package.json')
    .sort()
    .map((name) => readDocumentFile(resolve(dir, name)));
}

function readResultsFile(resultsDir, documentId, knownIds) {
  const path = resolve(resultsDir, `${documentId}.json`);
  if (!existsSync(path)) return [];
  let list;
  try {
    list = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new StructuringError('INVALID', `результаты документа ${documentId} не читаются как JSON: ${error.message}`);
  }
  if (!Array.isArray(list)) throw new StructuringError('INVALID', `результаты документа ${documentId}: ожидался массив результатов`);
  if (list.length > LIMITS.resultsPerDocument) {
    throw new StructuringError('LIMIT', `результатов документа ${documentId} больше ${LIMITS.resultsPerDocument}`);
  }
  return list.map((item) => validateResult(item, { knownIds, documentId }));
}

/**
 * Читает документы требований и проецирует их в структуру страницы «Проверки».
 * @param {{dir?: string, resultsDir?: string}} [options] Папка документов и папка результатов.
 * @returns {object[]} Документы с главами, проверками, задачами и результатами.
 */
export function loadRequirementDocuments({ dir = DOCUMENTS_DIR, resultsDir = resolve(dir, RESULTS_DIRNAME) } = {}) {
  const entries = readDocumentFiles(dir);
  const seenDocumentIds = new Map();
  const seenRecordIds = new Set();
  const documents = [];
  for (const entry of entries) {
    const { documentId } = entry.raw;
    if (seenDocumentIds.has(documentId)) {
      throw new StructuringError('INVALID', `documentId ${documentId} встречается в двух файлах: ${seenDocumentIds.get(documentId)} и ${entry.path}`);
    }
    seenDocumentIds.set(documentId, entry.path);
    for (const id of knownIdsOf(entry.raw)) {
      if (seenRecordIds.has(id)) throw new StructuringError('INVALID', `проверка ${id} встречается в нескольких документах требований`);
      seenRecordIds.add(id);
    }
    const results = readResultsFile(resultsDir, documentId, knownIdsOf(entry.raw));
    documents.push(projectDocument({ raw: entry.raw, results, version: entry.version, file: entry.path }));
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
  if (!entry) throw new StructuringError('NOT_FOUND', `проверки ${recordId} нет в документах требований`);
  if (entry.version !== version) {
    throw new StructuringError('CONFLICT', 'файл документа требований изменён — перезагрузите страницу');
  }
  const task = validateTaskText(text, `проверка ${recordId}`);
  const check = entry.raw.sections.flatMap((section) => section.checks).find((item) => item.id === recordId);
  check.task = task;
  const nextText = `${JSON.stringify(entry.raw, null, 2)}\n`;
  writeAtomic(entry.fullPath, nextText, 'документ требований');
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
 * @param {{dir?: string, resultsDir?: string, documentId: string, result: object}} options Папка документов, результатов, документ и результат.
 * @returns {void}
 */
export function saveRequirementDocumentResult({ dir = DOCUMENTS_DIR, resultsDir = resolve(dir, RESULTS_DIRNAME), documentId, result }) {
  const entry = readDocumentFiles(dir).find((item) => item.raw.documentId === documentId);
  if (!entry) throw new StructuringError('NOT_FOUND', `документа требований ${documentId} нет`);
  const knownIds = knownIdsOf(entry.raw);
  const checked = validateResult(result, { knownIds, documentId });
  const path = resolve(resultsDir, `${documentId}.json`);
  const list = readResultsFile(resultsDir, documentId, knownIds);
  const index = list.findIndex((item) => item.id === checked.id && (item.versionKey ?? '') === (checked.versionKey ?? ''));
  if (index >= 0) list[index] = checked;
  else list.push(checked);
  if (list.length > LIMITS.resultsPerDocument) {
    throw new StructuringError('LIMIT', `результатов документа ${documentId} больше ${LIMITS.resultsPerDocument}`);
  }
  mkdirSync(resultsDir, { recursive: true });
  writeAtomic(path, `${JSON.stringify(list, null, 2)}\n`, 'результаты документа');
}
