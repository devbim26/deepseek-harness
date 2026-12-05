// Проецирует текущую ревизию в автономный документ Главы 1; не читает файлы и не меняет входные данные.
export const STRUCTURED_PART = 'R3-1';
export const STRUCTURED_MARKER = '/*__STRUCTURED_DATA__*/';

const FIELDS = ['id', 'section', 'title', 'page', 'domain', 'cls', 'severity', 'approval', 'short', 'rule', 'quote'];
const RESULT_FIELDS = ['verdict', 'fact', 'evidence', 'note', 'jobId', 'answer', 'crops'];
const CROP_FIELDS = ['caption', 'source', 'image'];
const REQUIRED_TEXT = ['id', 'section', 'domain', 'cls', 'severity', 'short', 'rule', 'quote'];
const REQUIRED_RESULT_TEXT = ['id', 'verdict', 'fact', 'evidence', 'jobId', 'answer'];
const CLASSES = new Set(['A', 'B', 'C', 'D', 'E']);
const SEVERITIES = new Set(['blocking', 'recommended', 'approval']);
const VERDICTS = new Set(['pass', 'partial', 'fail', 'na', 'nd']);
const PNG_PREFIX = 'data:image/png;base64,';

const fail = (message) => {
  throw new Error(`Структурированное ТЗ: ${message}`);
};

function resultOf(result, configuredIds, knownIds) {
  const id = typeof result?.id === 'string' && result.id.trim() ? result.id : '?';
  if (result === null || typeof result !== 'object' || Array.isArray(result)) fail(`результат ${id}: некорректный result`);
  for (const field of REQUIRED_RESULT_TEXT) {
    if (typeof result[field] !== 'string' || !result[field].trim()) fail(`результат ${id}: пустое или нетекстовое result.${field}`);
  }
  if (!knownIds.has(result.id)) fail(`результат ${id}: неизвестный ID`);
  if (!configuredIds.has(result.id)) fail(`результат ${id}: запись не настроена`);
  if (!VERDICTS.has(result.verdict)) fail(`результат ${id}: неизвестный result.verdict ${result.verdict}`);
  if (typeof result.note !== 'string') fail(`результат ${id}: нетекстовый result.note`);
  if (!Array.isArray(result.crops)) fail(`результат ${id}: result.crops не массив`);
  return Object.fromEntries(RESULT_FIELDS.map((field) => [field, field === 'crops'
    ? result.crops.map((crop, index) => {
      const path = `result.crops[${index}]`;
      if (crop === null || typeof crop !== 'object' || Array.isArray(crop)) fail(`результат ${id}: некорректный ${path}`);
      for (const cropField of CROP_FIELDS) {
        if (typeof crop[cropField] !== 'string' || !crop[cropField].trim()) fail(`результат ${id}: пустое или нетекстовое ${path}.${cropField}`);
      }
      if (!crop.image.startsWith(PNG_PREFIX)) fail(`результат ${id}: ${path}.image не PNG data URL`);
      return Object.fromEntries(CROP_FIELDS.map((cropField) => [cropField, crop[cropField]]));
    })
    : result[field]]));
}

/**
 * Встраивает данные Главы 1 в шаблон отдельной страницы.
 * @param {string} template HTML с маркером STRUCTURED_MARKER.
 * @param {object} revision Текущая ревизия, подготовленная buildRevision.
 * @param {object} manifest Элемент манифеста той же ревизии.
 * @param {object} [options] Настройки и подтверждённые результаты текущей ревизии.
 * @param {string[]} [options.configuredIds=[]] Идентификаторы настроенных задач.
 * @param {object[]} [options.results=[]] Reviewed-результаты настроенных задач.
 * @returns {string} Автономный HTML с объявлением DATA.
 */
export function structuredHtml(template, revision, manifest, { configuredIds = [], results = [] } = {}) {
  const label = `ревизия ${manifest?.n ?? revision?.n ?? '?'}`;
  if (!template.includes(STRUCTURED_MARKER)) fail(`${label}: в шаблоне нет маркера ${STRUCTURED_MARKER}`);
  if (!Array.isArray(configuredIds)) fail(`${label}: configuredIds не массив`);
  if (!Array.isArray(results)) fail(`${label}: results не массив`);
  const part = revision.parts?.find((item) => item.id === STRUCTURED_PART);
  if (!part) fail(`${label}: нет части ${STRUCTURED_PART}`);
  const outline = revision.outline?.find((node) => node.key === STRUCTURED_PART);
  if (!outline) fail(`${label}: нет корня оглавления ${STRUCTURED_PART}`);
  const selected = revision.records?.filter((record) => record.part === STRUCTURED_PART) ?? [];
  if (!selected.length) fail(`${label}: нет записей части ${STRUCTURED_PART}`);

  for (const record of selected) {
    for (const field of REQUIRED_TEXT) {
      if (typeof record[field] !== 'string' || !record[field].trim()) fail(`${label}: запись ${record.id ?? '?'} имеет пустое или нетекстовое ${field}`);
    }
    if (record.title !== undefined && typeof record.title !== 'string') fail(`${label}: запись ${record.id} имеет нетекстовый title`);
    if (!Number.isInteger(record.page) || record.page <= 0) fail(`${label}: запись ${record.id} имеет некорректный page`);
    if (typeof record.approval !== 'boolean') fail(`${label}: запись ${record.id} имеет небулев approval`);
    if (!CLASSES.has(record.cls)) fail(`${label}: запись ${record.id} имеет неизвестный cls ${record.cls}`);
    if (!SEVERITIES.has(record.severity)) fail(`${label}: запись ${record.id} имеет неизвестную severity ${record.severity}`);
  }

  const knownIds = new Set(selected.map((record) => record.id));
  const configured = new Set(configuredIds);
  const resultById = new Map();
  for (const result of results) {
    const projected = resultOf(result, configured, knownIds);
    if (resultById.has(result.id)) fail(`${label}: результат ${result.id} повторяется`);
    resultById.set(result.id, projected);
  }
  const records = selected.map((record) => {
    const projected = Object.fromEntries([...FIELDS, 'configured'].map((field) => [field, field === 'configured' ? configured.has(record.id) : record[field]]));
    const result = resultById.get(record.id);
    return result ? { ...projected, result } : projected;
  });

  const OWN = new Map();
  for (const record of records) {
    const key = `${STRUCTURED_PART}|${record.section}`;
    if (!OWN.has(key)) OWN.set(key, []);
    OWN.get(key).push(record);
  }
  const counts = {};
  const countTree = (node) => {
    const own = OWN.get(node.key) ?? [];
    const count = { total: own.length, configured: own.filter((record) => record.configured).length };
    counts[node.key] = count;
    for (const child of node.children) {
      const childCount = countTree(child);
      count.total += childCount.total;
      count.configured += childCount.configured;
    }
    return count;
  };
  countTree(outline);

  const payload = {
    revision: manifest,
    part: { id: part.id, name: part.name, short: part.short, topic: part.topic },
    outline,
    records,
    counts,
  };
  const json = JSON.stringify(payload).replace(/</g, '\\u003c');
  return template.replace(STRUCTURED_MARKER, () => `const DATA = ${json};`);
}
