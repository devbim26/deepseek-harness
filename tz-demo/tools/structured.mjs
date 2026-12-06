// Проецирует текущую ревизию в автономный документ глав ТЗ; не читает файлы и не меняет входные данные.
export const STRUCTURED_PART = 'R3-1';
export const STRUCTURED_MARKER = '/*__STRUCTURED_DATA__*/';

const CHAPTER_SHORT = /^Глава \d+$/;
const FIELDS = ['id', 'section', 'title', 'page', 'domain', 'cls', 'severity', 'approval', 'short', 'rule', 'quote'];
const RESULT_FIELDS = ['verdict', 'fact', 'evidence', 'note', 'jobId', 'checkedAt', 'answer', 'crops'];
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

function validateRecord(record, label) {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) fail(`${label}: запись не объект`);
  for (const field of REQUIRED_TEXT) {
    if (typeof record[field] !== 'string' || !record[field].trim()) fail(`${label}: запись ${record.id ?? '?'} имеет пустое или нетекстовое ${field}`);
  }
  if (record.title !== undefined && typeof record.title !== 'string') fail(`${label}: запись ${record.id} имеет нетекстовый title`);
  if (!Number.isInteger(record.page) || record.page <= 0) fail(`${label}: запись ${record.id} имеет некорректный page`);
  if (typeof record.approval !== 'boolean') fail(`${label}: запись ${record.id} имеет небулев approval`);
  if (!CLASSES.has(record.cls)) fail(`${label}: запись ${record.id} имеет неизвестный cls ${record.cls}`);
  if (!SEVERITIES.has(record.severity)) fail(`${label}: запись ${record.id} имеет неизвестную severity ${record.severity}`);
}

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
  if (result.checkedAt !== undefined) {
    if (typeof result.checkedAt !== 'string') fail(`результат ${id}: нетекстовый result.checkedAt`);
    if (result.checkedAt && !Number.isFinite(Date.parse(result.checkedAt))) fail(`результат ${id}: result.checkedAt не дата «${result.checkedAt}»`);
  }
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
    : field === 'checkedAt' ? (typeof result.checkedAt === 'string' ? result.checkedAt : '') : result[field]]));
}

// Объект проверки для промпта: квартал и дом, к которым привязаны задания агента.
function objectOf(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) fail('object должен быть объектом с полями quarter и house');
  for (const field of ['quarter', 'house']) {
    if (typeof value[field] !== 'string' || !value[field].trim()) fail(`object.${field} — пустая или нетекстовая строка`);
  }
  return { quarter: value.quarter, house: value.house };
}

// Комплекты дома по домену для строки «Материалы» промпта.
function materialsOf(value) {
  if (value === undefined) return {};
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail('materials должен быть объектом «домен → комплекты»');
  const materials = {};
  for (const [domain, text] of Object.entries(value)) {
    if (!domain.trim()) fail('materials содержит пустой домен');
    if (typeof text !== 'string' || !text.trim()) fail(`materials[${domain}] — пустая или нетекстовая строка`);
    materials[domain] = text;
  }
  return materials;
}

function outlineKeys(outline) {
  const keys = new Set();
  const walk = (node) => {
    keys.add(node.key);
    for (const child of node.children) walk(child);
  };
  walk(outline);
  return keys;
}

// Счётчики «всего (настроено)» по каждому узлу: собственные записи и всё поддерево.
function countOutline(outline, own) {
  const counts = {};
  const count = (node) => {
    const records = own.get(node.key) ?? [];
    const total = { total: records.length, configured: records.filter((record) => record.configured).length };
    counts[node.key] = total;
    for (const child of node.children) {
      const childCount = count(child);
      total.total += childCount.total;
      total.configured += childCount.configured;
    }
    return total;
  };
  count(outline);
  return counts;
}

// Сводка карточки главы: требования, настроенные и проверенные записи, исходы проверок и записи без проверки.
function chapterStats(records) {
  const verdicts = { pass: 0, partial: 0, fail: 0, na: 0, nd: 0 };
  let checked = 0;
  for (const record of records) {
    if (!record.result) continue;
    checked += 1;
    verdicts[record.result.verdict] += 1;
  }
  const configured = records.filter((record) => record.configured).length;
  return {
    total: records.length,
    configured,
    checked,
    pending: configured - checked,
    unchecked: records.length - configured,
    ...verdicts,
  };
}

/**
 * Встраивает данные глав ТЗ в шаблон отдельной страницы.
 * @param {string} template HTML с маркером STRUCTURED_MARKER.
 * @param {object} revision Текущая ревизия, подготовленная buildRevision.
 * @param {object} manifest Элемент манифеста той же ревизии.
 * @param {object} [options] Настройки и подтверждённые результаты текущей ревизии.
 * @param {string[]} [options.configuredIds=[]] Идентификаторы настроенных задач.
 * @param {object[]} [options.results=[]] Reviewed-результаты настроенных задач.
 * @param {{quarter: string, house: string}} [options.object] Объект проверки: квартал и дом для заданий агента.
 * @param {Record<string, string>} [options.materials] Комплекты дома по домену для строки «Материалы» промпта.
 * @returns {string} Автономный HTML с объявлением DATA.
 */
export function structuredHtml(template, revision, manifest, { configuredIds = [], results = [], object: objectValue, materials: materialsValue } = {}) {
  const label = `ревизия ${manifest?.n ?? revision?.n ?? '?'}`;
  if (!template.includes(STRUCTURED_MARKER)) fail(`${label}: в шаблоне нет маркера ${STRUCTURED_MARKER}`);
  if (!Array.isArray(configuredIds)) fail(`${label}: configuredIds не массив`);
  if (!Array.isArray(results)) fail(`${label}: results не массив`);
  if (!Array.isArray(revision.parts)) fail(`${label}: нет частей ревизии`);
  if (!revision.parts.some((part) => part.id === STRUCTURED_PART)) fail(`${label}: нет части ${STRUCTURED_PART}`);
  const chapterParts = revision.parts.filter((part) => CHAPTER_SHORT.test(part.short ?? ''));
  if (!chapterParts.length) fail(`${label}: нет глав ТЗ`);
  if (!chapterParts.some((part) => part.id === STRUCTURED_PART)) fail(`${label}: часть ${STRUCTURED_PART} не является главой`);

  const chapters = chapterParts.map((part) => {
    if (typeof part.name !== 'string' || !part.name.trim()) fail(`${label}: у части ${part.id} нет названия`);
    if (typeof part.topic !== 'string' || !part.topic.trim()) fail(`${label}: у части ${part.id} нет темы`);
    const outline = revision.outline?.find((node) => node.key === part.id);
    if (!outline) fail(`${label}: нет корня оглавления ${part.id}`);
    const keys = outlineKeys(outline);
    const selected = revision.records?.filter((record) => record.part === part.id) ?? [];
    if (!selected.length) fail(`${label}: нет записей части ${part.id}`);
    for (const record of selected) {
      validateRecord(record, label);
      if (!keys.has(`${part.id}|${record.section}`)) fail(`${label}: пункт ${record.section} записи ${record.id} отсутствует в оглавлении ${part.id}`);
    }
    return { part: { id: part.id, name: part.name, short: part.short, topic: part.topic }, outline, selected };
  });

  const knownIds = new Set(chapters.flatMap((chapter) => chapter.selected.map((record) => record.id)));
  const configured = new Set(configuredIds);
  const resultById = new Map();
  for (const result of results) {
    const projected = resultOf(result, configured, knownIds);
    if (resultById.has(result.id)) fail(`${label}: результат ${result.id} повторяется`);
    resultById.set(result.id, projected);
  }

  const projected = chapters.map(({ part, outline, selected }) => {
    const records = selected.map((record) => {
      const fields = Object.fromEntries([...FIELDS, 'configured'].map((field) => [field, field === 'configured' ? configured.has(record.id) : record[field]]));
      const result = resultById.get(record.id);
      return result ? { ...fields, result } : fields;
    });
    const own = new Map();
    for (const record of records) {
      const key = `${part.id}|${record.section}`;
      if (!own.has(key)) own.set(key, []);
      own.get(key).push(record);
    }
    return { part, outline, records, counts: countOutline(outline, own), stats: chapterStats(records) };
  });

  const payload = {
    revision: manifest,
    defaultPart: STRUCTURED_PART,
    object: objectOf(objectValue),
    materials: materialsOf(materialsValue),
    chapters: projected,
  };
  const json = JSON.stringify(payload).replace(/</g, '\\u003c');
  return template.replace(STRUCTURED_MARKER, () => `const DATA = ${json};`);
}
