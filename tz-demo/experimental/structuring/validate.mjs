// Проверка и нормализация входных данных модуля структуризации: документов требований, задач агенту
// и результатов проверок. Недоверенный текст (цитаты, названия, ответы) не исполняется и не проходит
// управляющие или двунаправленные символы; все отказы — StructuringError с кодом.
import { CLASSES, DOMAINS, SEVERITIES } from '../../tools/lib.mjs';
import { checkTaskText } from '../../tools/agent-tasks.mjs';
import { StructuringError } from './errors.mjs';
import { LIMITS } from './limits.mjs';

const RECORD_ID = /^[A-ZА-ЯЁ]{1,4}\d+-\d+$/u;
const VERDICTS = new Set(['pass', 'partial', 'fail', 'na', 'nd']);
const DOCUMENT_FIELDS = ['documentId', 'name', 'short', 'revision', 'sourceFile', 'sourceVersion', 'title', 'sections'];
const SECTION_FIELDS = ['num', 'title', 'checks'];
const CHECK_FIELDS = ['id', 'domain', 'cls', 'severity', 'approval', 'short', 'rule', 'quote', 'task'];
const RESULT_FIELDS = ['id', 'verdict', 'fact', 'evidence', 'note', 'jobId', 'checkedAt', 'answer', 'crops', 'house', 'reportPath', 'reportName', 'versionKey', 'versionLabel'];
const CROP_FIELDS = ['caption', 'source', 'image'];
// Управляющие символы C0 (кроме табуляции и перевода строки), DEL, двунаправленные
// и невидимые управляющие метки Unicode: ими подменяют порядок или смысл текста.
const UNSAFE_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;

const prefix = (label) => (label ? `${label}: ` : '');
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function rejectUnknown(value, allowed, label) {
  const unknown = Object.keys(value).find((key) => !allowed.includes(key));
  if (unknown) throw new StructuringError('INVALID', `${prefix(label)}неизвестное поле «${unknown}»`);
}

/**
 * Нормализует и проверяет строку: убирает BOM, переводит CRLF в LF, обрезает крайние пробелы,
 * отклоняет пустое значение, управляющие/двунаправленные символы и превышение длины.
 * @param {unknown} value Исходное значение.
 * @param {string} field Имя поля для сообщения.
 * @param {number} limit Предел длины в знаках.
 * @param {{label?: string, allowEmpty?: boolean}} [options] Подпись контекста и разрешение пустой строки.
 * @returns {string} Нормализованная строка.
 */
export function safeText(value, field, limit, { label = '', allowEmpty = false } = {}) {
  if (typeof value !== 'string') throw new StructuringError('INVALID', `${prefix(label)}поле ${field} должно быть строкой`);
  const text = value.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!text && !allowEmpty) throw new StructuringError('INVALID', `${prefix(label)}поле ${field} пустое`);
  if (UNSAFE_CHARS.test(text)) {
    throw new StructuringError('UNSAFE_INPUT', `${prefix(label)}поле ${field} содержит управляющие или двунаправленные символы`);
  }
  if (text.length > limit) {
    throw new StructuringError('LIMIT', `${prefix(label)}поле ${field} длиннее ${limit} знаков`);
  }
  return text;
}

function validateTaskTextUnsafeChecked(text, label) {
  try {
    return checkTaskText(text);
  } catch (error) {
    const code = /длиннее/.test(error.message) ? 'LIMIT' : 'INVALID';
    throw new StructuringError(code, `${prefix(label)}${error.message}`);
  }
}

/**
 * Проверяет и нормализует текст задачи агенту (без заголовков, не длиннее предела, безопасные символы).
 * @param {unknown} value Текст задачи.
 * @param {string} [label] Подпись контекста.
 * @returns {string} Нормализованный текст задачи.
 */
export function validateTaskText(value, label = '') {
  const text = safeText(value, 'task', LIMITS.task, { label });
  return validateTaskTextUnsafeChecked(text, label);
}

/**
 * Проверяет и нормализует документ требований (разделы, проверки, тексты и задачи).
 * @param {unknown} raw Разобранный JSON документа требований.
 * @param {string} [label] Подпись источника для сообщений.
 * @returns {object} Нормализованный документ требований.
 */
export function validateDocument(raw, label = 'документ требований') {
  if (!isPlainObject(raw)) throw new StructuringError('INVALID', `${prefix(label)}ожидался объект документа требований`);
  rejectUnknown(raw, DOCUMENT_FIELDS, label);
  const documentId = safeText(raw.documentId, 'documentId', LIMITS.documentId, { label });
  const name = safeText(raw.name, 'name', LIMITS.documentName, { label });
  const short = safeText(raw.short, 'short', LIMITS.documentShort, { label });
  if (!Number.isInteger(raw.revision) || raw.revision <= 0) {
    throw new StructuringError('INVALID', `${prefix(label)}поле revision должно быть положительным целым числом`);
  }
  const sourceFile = safeText(raw.sourceFile, 'sourceFile', LIMITS.sourceFile, { label });
  const sourceVersion = safeText(raw.sourceVersion, 'sourceVersion', LIMITS.sourceVersion, { label });
  const title = safeText(raw.title, 'title', LIMITS.documentTitle, { label });
  if (!Array.isArray(raw.sections) || !raw.sections.length) {
    throw new StructuringError('INVALID', `${prefix(label)}sections должен быть непустым массивом`);
  }
  if (raw.sections.length > LIMITS.sections) {
    throw new StructuringError('LIMIT', `${prefix(label)}разделов больше ${LIMITS.sections}`);
  }
  const ids = new Set();
  const sections = [];
  let totalChecks = 0;
  for (const [sectionIndex, rawSection] of raw.sections.entries()) {
    const sectionLabel = `${label}: раздел ${sectionIndex + 1}`;
    if (!isPlainObject(rawSection)) throw new StructuringError('INVALID', `${sectionLabel} должен быть объектом`);
    rejectUnknown(rawSection, SECTION_FIELDS, sectionLabel);
    const num = safeText(rawSection.num, 'num', LIMITS.sectionNum, { label: sectionLabel });
    const sectionTitle = safeText(rawSection.title, 'title', LIMITS.sectionTitle, { label: sectionLabel });
    const perSectionLabel = `${label}: раздел ${num}`;
    if (!Array.isArray(rawSection.checks) || !rawSection.checks.length) {
      throw new StructuringError('INVALID', `${prefix(perSectionLabel)}checks должен быть непустым массивом`);
    }
    if (rawSection.checks.length > LIMITS.checksPerSection) {
      throw new StructuringError('LIMIT', `${prefix(perSectionLabel)}проверок больше ${LIMITS.checksPerSection}`);
    }
    totalChecks += rawSection.checks.length;
    if (totalChecks > LIMITS.checksPerDocument) {
      throw new StructuringError('LIMIT', `${prefix(label)}проверок больше ${LIMITS.checksPerDocument}`);
    }
    const checks = rawSection.checks.map((rawCheck) => {
      if (!isPlainObject(rawCheck)) throw new StructuringError('INVALID', `${prefix(perSectionLabel)}проверка должна быть объектом`);
      const id = safeText(rawCheck.id, 'id', LIMITS.checkId, { label: perSectionLabel });
      if (!RECORD_ID.test(id)) {
        throw new StructuringError('INVALID', `${prefix(perSectionLabel)}идентификатор проверки «${id}» не вида «ЗИ1-0001»`);
      }
      if (ids.has(id)) throw new StructuringError('INVALID', `${prefix(perSectionLabel)}проверка ${id} встречается дважды`);
      ids.add(id);
      const checkLabel = `проверка ${id}`;
      rejectUnknown(rawCheck, CHECK_FIELDS, checkLabel);
      const domain = safeText(rawCheck.domain, 'domain', 32, { label: checkLabel });
      if (!DOMAINS.includes(domain)) {
        throw new StructuringError('INVALID', `${checkLabel}: неизвестный domain «${domain}» (допустимо: ${DOMAINS.join(', ')})`);
      }
      const cls = safeText(rawCheck.cls, 'cls', 1, { label: checkLabel });
      if (!CLASSES.includes(cls)) throw new StructuringError('INVALID', `${checkLabel}: неизвестный класс «${cls}»`);
      const severity = safeText(rawCheck.severity, 'severity', 32, { label: checkLabel });
      if (!SEVERITIES.includes(severity)) throw new StructuringError('INVALID', `${checkLabel}: неизвестная критичность «${severity}»`);
      if (typeof rawCheck.approval !== 'boolean') {
        throw new StructuringError('INVALID', `${checkLabel}: поле approval должно быть true или false`);
      }
      return {
        id,
        domain,
        cls,
        severity,
        approval: rawCheck.approval,
        short: safeText(rawCheck.short, 'short', LIMITS.short, { label: checkLabel }),
        rule: safeText(rawCheck.rule, 'rule', LIMITS.rule, { label: checkLabel }),
        quote: safeText(rawCheck.quote, 'quote', LIMITS.quote, { label: checkLabel }),
        task: validateTaskText(rawCheck.task, checkLabel),
      };
    });
    sections.push({ num, title: sectionTitle, checks });
  }
  return { documentId, name, short, revision: raw.revision, sourceFile, sourceVersion, title, sections };
}

/**
 * Разбирает и проверяет JSON документа требований из файла.
 * @param {unknown} text Текст файла документа требований.
 * @param {string} [label] Подпись источника для сообщений.
 * @returns {object} Нормализованный документ требований.
 */
export function parseDocumentText(text, label = 'документ требований') {
  if (typeof text !== 'string') throw new StructuringError('INVALID', `${prefix(label)}ожидался текст JSON`);
  if (Buffer.byteLength(text, 'utf8') > LIMITS.documentBytes) {
    throw new StructuringError('LIMIT', `${prefix(label)}файл больше ${Math.round(LIMITS.documentBytes / 1024)} КБ`);
  }
  let raw;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new StructuringError('INVALID', `${prefix(label)}файл не JSON: ${error.message}`);
  }
  return validateDocument(raw, label);
}

/**
 * Проверяет и нормализует результат проверки документа требований.
 * @param {unknown} result Результат проверки из файла.
 * @param {{knownIds: Set<string>, documentId: string}} context Идентификаторы проверок документа и его ID.
 * @returns {object} Нормализованный результат.
 */
export function validateResult(result, { knownIds, documentId }) {
  const label = `результат документа ${documentId}`;
  if (!isPlainObject(result)) throw new StructuringError('INVALID', `${prefix(label)}ожидался объект результата`);
  rejectUnknown(result, RESULT_FIELDS, label);
  const id = safeText(result.id, 'id', LIMITS.checkId, { label });
  if (!knownIds.has(id)) throw new StructuringError('INVALID', `${prefix(label)}неизвестный ID проверки «${id}»`);
  if (!VERDICTS.has(result.verdict)) {
    throw new StructuringError('INVALID', `${prefix(label)}неизвестный вердикт «${String(result.verdict)}»`);
  }
  const checkedAt = result.checkedAt === undefined || result.checkedAt === ''
    ? ''
    : safeText(result.checkedAt, 'checkedAt', 64, { label });
  if (checkedAt && !Number.isFinite(Date.parse(checkedAt))) {
    throw new StructuringError('INVALID', `${prefix(label)}checkedAt не дата «${checkedAt}»`);
  }
  if (!Array.isArray(result.crops)) throw new StructuringError('INVALID', `${prefix(label)}crops должен быть массивом`);
  const crops = result.crops.map((crop, index) => {
    const cropLabel = `${label}, crops[${index}]`;
    if (!isPlainObject(crop)) throw new StructuringError('INVALID', `${cropLabel} должен быть объектом`);
    rejectUnknown(crop, CROP_FIELDS, cropLabel);
    return {
      caption: safeText(crop.caption, 'caption', LIMITS.short, { label: cropLabel }),
      source: safeText(crop.source, 'source', LIMITS.short, { label: cropLabel }),
      image: safeText(crop.image, 'image', LIMITS.resultAnswer, { label: cropLabel }),
    };
  });
  const normalized = {
    id,
    verdict: result.verdict,
    fact: safeText(result.fact, 'fact', LIMITS.resultFact, { label }),
    evidence: safeText(result.evidence, 'evidence', LIMITS.resultEvidence, { label }),
    note: safeText(result.note ?? '', 'note', LIMITS.resultNote, { label, allowEmpty: true }),
    jobId: safeText(result.jobId, 'jobId', LIMITS.resultJobId, { label }),
    checkedAt,
    answer: safeText(result.answer, 'answer', LIMITS.resultAnswer, { label }),
    crops,
    house: safeText(result.house, 'house', LIMITS.resultHouse, { label }),
  };
  if (result.reportPath !== undefined) {
    normalized.reportPath = safeText(result.reportPath, 'reportPath', LIMITS.resultReportPath, { label });
  }
  if (result.reportName !== undefined) {
    normalized.reportName = safeText(result.reportName, 'reportName', LIMITS.resultReportName, { label });
  }
  if (result.versionKey !== undefined) {
    normalized.versionKey = safeText(result.versionKey, 'versionKey', LIMITS.resultVersionKey, { label });
  }
  if (result.versionLabel !== undefined) {
    normalized.versionLabel = safeText(result.versionLabel, 'versionLabel', LIMITS.resultVersionLabel, { label });
  }
  return normalized;
}
