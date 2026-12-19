// Проецирует текущую ревизию в автономный документ глав ТЗ; не читает файлы и не меняет входные данные.
export const STRUCTURED_PART = 'R3-1';
export const STRUCTURED_MARKER = '/*__STRUCTURED_DATA__*/';

const CHAPTER_SHORT = /^Глава \d+$/;
const FIELDS = ['id', 'section', 'title', 'page', 'domain', 'cls', 'severity', 'approval', 'short', 'rule', 'quote'];
const RESULT_FIELDS = ['verdict', 'fact', 'evidence', 'note', 'jobId', 'checkedAt', 'answer', 'crops', 'house'];
const RESULT_OPTIONAL_FIELDS = ['versionKey', 'versionLabel', 'reportPath', 'reportName'];
const CROP_FIELDS = ['caption', 'source', 'image'];
const REQUIRED_TEXT = ['id', 'section', 'domain', 'cls', 'severity', 'short', 'rule', 'quote'];
const REQUIRED_RESULT_TEXT = ['id', 'verdict', 'fact', 'evidence', 'jobId', 'answer', 'house'];
const CLASSES = new Set(['A', 'B', 'C', 'D', 'E']);
const SEVERITIES = new Set(['blocking', 'recommended', 'approval']);
const VERDICTS = new Set(['pass', 'partial', 'fail', 'na', 'nd']);
const PNG_PREFIX = 'data:image/png;base64,';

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
  const projected = Object.fromEntries(RESULT_FIELDS.map((field) => [field, field === 'crops'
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
  for (const field of RESULT_OPTIONAL_FIELDS) {
    if (result[field] === undefined) continue;
    if (typeof result[field] !== 'string' || !result[field].trim()) fail(`результат ${id}: пустое или нетекстовое result.${field}`);
    projected[field] = result[field];
  }
  return projected;
}

// Кварталы и дома, из которых выбирается объект проверки в шапке страницы: у каждого дома
// своя подпись квартала и свои комплекты по домену.
function housesOf(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.length) fail('houses должен быть непустым массивом домов');
  const keys = new Set();
  return value.map((house) => {
    if (house === null || typeof house !== 'object' || Array.isArray(house)) fail('house должен быть объектом с полями quarter, short, house и materials');
    for (const field of ['quarter', 'short', 'house']) {
      if (typeof house[field] !== 'string' || !house[field].trim()) fail(`house.${field} — пустая или нетекстовая строка`);
    }
    const key = `${house.quarter}|${house.house}`;
    if (keys.has(key)) fail(`дом «${house.house}» квартала «${house.quarter}» повторяется`);
    keys.add(key);
    return { quarter: house.quarter, short: house.short, house: house.house, materials: materialsOf(house.materials) };
  });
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

// PDF проверок по записям: берутся только записи текущей ревизии, отчёт без файла не проецируется.
function reportsOf(value, knownIds) {
  if (value === undefined) return new Map();
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail('recordReports должен быть объектом «id → PDF»');
  const reports = new Map();
  for (const [id, report] of Object.entries(value)) {
    if (!knownIds.has(id)) continue;
    if (report === null || typeof report !== 'object' || Array.isArray(report)) fail(`recordReports[${id}] — не объект`);
    if (report.ready !== true) continue;
    if (typeof report.href !== 'string' || !report.href.trim()) fail(`recordReports[${id}].href — пустая или нетекстовая строка`);
    if (typeof report.name !== 'string' || !report.name.trim()) fail(`recordReports[${id}].name — пустая или нетекстовая строка`);
    if (!Number.isInteger(report.size) || report.size < 0) fail(`recordReports[${id}].size — не целое неотрицательное число`);
    reports.set(id, { href: report.href, name: report.name, ready: true, size: report.size });
  }
  return reports;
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

// Сводка карточки главы: требования и настройки — свойства главы, исходы проверок — свойства дома,
// поэтому сводка хранит их отдельно: у выбранного дома свои числа, у остальных домов — нули.
function chapterStats(records) {
  const configured = records.filter((record) => record.configured).length;
  const byHouse = {};
  for (const record of records) {
    const list = Array.isArray(record.results) ? record.results : (record.result ? [record.result] : []);
    for (const result of list) {
      const house = byHouse[result.house] ?? (byHouse[result.house] = { checked: 0, pass: 0, partial: 0, fail: 0, na: 0, nd: 0 });
      house.checked += 1;
      house[result.verdict] += 1;
    }
  }
  for (const house of Object.values(byHouse)) house.pending = Math.max(0, configured - house.checked);
  return { total: records.length, configured, unchecked: records.length - configured, byHouse };
}

/**
 * Встраивает данные глав ТЗ в шаблон отдельной страницы.
 * @param {string} template HTML с маркером STRUCTURED_MARKER.
 * @param {object} revision Текущая ревизия, подготовленная buildRevision.
 * @param {object} manifest Элемент манифеста той же ревизии.
 * @param {object} [options] Настройки и подтверждённые результаты текущей ревизии.
 * @param {string[]} [options.configuredIds=[]] Идентификаторы настроенных задач.
 * @param {object[]} [options.results=[]] Reviewed-результаты настроенных задач.
 * @param {{quarter: string, short: string, house: string, materials: Record<string, string>}[]} [options.houses=[]] Кварталы и дома, доступные для выбора объекта проверки в шапке.
 * @param {Record<string, {href: string, name: string, ready: boolean, size: number}>} [options.recordReports] PDF проверок по идентификаторам записей.
 * @param {{lastChecks?: Record<string, string>}} [options.lastChecks] Даты последнего прогона по идентификаторам записей.
 * @returns {string} Автономный HTML с объявлением DATA.
 */
export function structuredHtml(template, revision, manifest, { configuredIds = [], results = [], recordReports: recordReportsValue, houses: housesValue, lastChecks: lastChecksValue } = {}) {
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
  const lastChecks = lastChecksOf({ lastChecks: lastChecksValue });
  const configured = new Set(configuredIds);
  const recordReports = reportsOf(recordReportsValue, knownIds);
  const resultById = new Map();
  const seenResultKeys = new Set();
  for (const result of results) {
    const projectedResult = resultOf(result, configured, knownIds);
    const versionKey = typeof projectedResult.versionKey === 'string' ? projectedResult.versionKey : '';
    const key = `${result.id}|${versionKey}`;
    if (seenResultKeys.has(key)) fail(`${label}: результат ${result.id}${versionKey ? ` версии ${versionKey}` : ''} повторяется`);
    seenResultKeys.add(key);
    if (!resultById.has(result.id)) resultById.set(result.id, []);
    resultById.get(result.id).push(projectedResult);
  }

  const projected = chapters.map(({ part, outline, selected }) => {
    const records = selected.map((record) => {
      const fields = Object.fromEntries([...FIELDS, 'configured'].map((field) => [field, field === 'configured' ? configured.has(record.id) : record[field]]));
      const all = resultById.get(record.id) ?? [];
      const versioned = all.filter((item) => item.versionKey);
      const list = versioned.length ? versioned : all;
      const legacy = list.length === 1 && !list[0].versionKey;
      const result = !list.length
        ? undefined
        : legacy
          ? list[0]
          : list.reduce((left, right) => (Date.parse(right.checkedAt || 0) >= Date.parse(left.checkedAt || 0) ? right : left));
      const report = recordReports.get(record.id);
      const lastCheck = Object.hasOwn(lastChecks, record.id) ? lastChecks[record.id] : undefined;
      return {
        ...fields,
        ...(lastCheck ? { lastCheck } : {}),
        ...(report ? { report } : {}),
        ...(result ? { result } : {}),
        ...(list.length && !legacy ? { results: list } : {}),
      };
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
    houses: housesOf(housesValue),
    chapters: projected,
  };
  const json = JSON.stringify(payload).replace(/</g, '\\u003c');
  return template.replace(STRUCTURED_MARKER, () => `const DATA = ${json};`);
}
