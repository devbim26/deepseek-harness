// Проецирует текущую ревизию в автономный документ Главы 1; не читает файлы и не меняет входные данные.
export const STRUCTURED_PART = 'R3-1';
export const STRUCTURED_MARKER = '/*__STRUCTURED_DATA__*/';

const FIELDS = ['id', 'section', 'title', 'page', 'domain', 'cls', 'severity', 'approval', 'short', 'rule', 'quote'];
const DEMO_FIELDS = ['verdict', 'fact', 'evidence', 'note'];
const REQUIRED_TEXT = ['id', 'section', 'domain', 'cls', 'severity', 'short', 'rule', 'quote'];
const CLASSES = new Set(['A', 'B', 'C', 'D', 'E']);
const SEVERITIES = new Set(['blocking', 'recommended', 'approval']);
const DEMO_VERDICTS = new Set(['pass', 'fail', 'na']);

const fail = (message) => {
  throw new Error(`Структурированное ТЗ: ${message}`);
};

function calendarDate(value) {
  const match = typeof value === 'string' ? /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value) : null;
  if (!match) return false;
  const [, day, month, year] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function lastChecksOf(options) {
  const value = options?.lastChecks ?? {};
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail('lastChecks должен быть объектом «id → дата»');
  for (const [id, date] of Object.entries(value)) {
    if (!id) fail('lastChecks содержит пустой id');
    if (!calendarDate(date)) fail(`lastChecks[${id}] имеет некорректную дату`);
  }
  return value;
}

function demoOf(record, label) {
  const { demo } = record;
  if (demo === undefined) return undefined;
  if (demo === null || typeof demo !== 'object' || Array.isArray(demo)) fail(`${label}: запись ${record.id} имеет некорректное demo`);
  if (!DEMO_VERDICTS.has(demo.verdict)) fail(`${label}: запись ${record.id} имеет неизвестный demo.verdict ${demo.verdict}`);
  for (const field of ['fact', 'evidence']) {
    if (typeof demo[field] !== 'string' || !demo[field].trim()) fail(`${label}: запись ${record.id} имеет пустое или нетекстовое demo.${field}`);
  }
  if (typeof demo.note !== 'string') fail(`${label}: запись ${record.id} имеет нетекстовый demo.note`);
  return Object.fromEntries(DEMO_FIELDS.map((field) => [field, demo[field]]));
}

/**
 * Встраивает данные Главы 1 в шаблон отдельной страницы.
 * @param {string} template HTML с маркером STRUCTURED_MARKER.
 * @param {object} revision Текущая ревизия, подготовленная buildRevision.
 * @param {object} manifest Элемент манифеста той же ревизии.
 * @param {{lastChecks?: Record<string, string>}} [options] Даты последнего прогона по идентификаторам записей.
 * @returns {string} Автономный HTML с объявлением DATA.
 */
export function structuredHtml(template, revision, manifest, options = {}) {
  const label = `ревизия ${manifest?.n ?? revision?.n ?? '?'}`;
  if (!template.includes(STRUCTURED_MARKER)) fail(`${label}: в шаблоне нет маркера ${STRUCTURED_MARKER}`);
  const lastChecks = lastChecksOf(options);
  const part = revision.parts?.find((item) => item.id === STRUCTURED_PART);
  if (!part) fail(`${label}: нет части ${STRUCTURED_PART}`);
  const outline = revision.outline?.find((node) => node.key === STRUCTURED_PART);
  if (!outline) fail(`${label}: нет корня оглавления ${STRUCTURED_PART}`);
  const selected = revision.records?.filter((record) => record.part === STRUCTURED_PART) ?? [];
  if (!selected.length) fail(`${label}: нет записей части ${STRUCTURED_PART}`);

  const records = selected.map((record) => {
    for (const field of REQUIRED_TEXT) {
      if (typeof record[field] !== 'string' || !record[field].trim()) fail(`${label}: запись ${record.id ?? '?'} имеет пустое или нетекстовое ${field}`);
    }
    if (record.title !== undefined && typeof record.title !== 'string') fail(`${label}: запись ${record.id} имеет нетекстовый title`);
    if (!Number.isInteger(record.page) || record.page <= 0) fail(`${label}: запись ${record.id} имеет некорректный page`);
    if (typeof record.approval !== 'boolean') fail(`${label}: запись ${record.id} имеет небулев approval`);
    if (!CLASSES.has(record.cls)) fail(`${label}: запись ${record.id} имеет неизвестный cls ${record.cls}`);
    if (!SEVERITIES.has(record.severity)) fail(`${label}: запись ${record.id} имеет неизвестную severity ${record.severity}`);
    const projected = Object.fromEntries(FIELDS.map((field) => [field, record[field]]));
    const demo = demoOf(record, label);
    const lastCheck = Object.hasOwn(lastChecks, record.id) ? lastChecks[record.id] : undefined;
    return {
      ...projected,
      ...(demo ? { demo } : {}),
      ...(lastCheck ? { lastCheck } : {}),
    };
  });

  const payload = {
    revision: manifest,
    part: { id: part.id, name: part.name, short: part.short, topic: part.topic },
    outline,
    records,
  };
  const json = JSON.stringify(payload).replace(/</g, '\\u003c');
  return template.replace(STRUCTURED_MARKER, () => `const DATA = ${json};`);
}
