// Проверяет прогоны и проецирует реестр PDF и итоги проверок; не читает файлы и не меняет входные данные.
export const REPORTS_MARKER = '/*__REPORTS_DATA__*/';

const DOCUMENTS = [
  { kind: 'protocol', kindLabel: 'Протокол' },
  { kind: 'appendix', kindLabel: 'Приложение' },
];
const REQUIRED_TEXT = ['id', 'date', 'object', 'complex', 'tz', 'protocol_title', 'appendix_title'];
const TONES = { 'соответствует': 'pass', 'не соответствует': 'fail', 'частично': 'warn', 'не проверено': 'nd' };
const TONE_ORDER = { fail: 0, warn: 1, nd: 2 };
const fail = (message) => { throw new Error(`Реестр отчётов: ${message}`); };
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const toneOf = (status) => TONES[status] ?? 'nd';
const percent = (part, total) => total === 0 ? 0 : Math.round(part / total * 100);

function validateRun(data, directory) {
  const label = `прогон ${directory ?? '?'}`;
  if (typeof directory !== 'string' || !directory || directory === '.' || directory === '..' || /[\\/]/.test(directory)) fail(`${label}: некорректный directory`);
  if (!object(data) || !object(data.run)) fail(`${label}: нет объекта run`);
  const { run } = data;
  for (const field of REQUIRED_TEXT) {
    if (typeof run[field] !== 'string' || !run[field].trim()) fail(`${label}: пустое или нетекстовое run.${field}`);
  }
  if (run.id !== directory) fail(`${label}: run.id ${run.id} не совпадает с directory ${directory}`);
  if (!Number.isInteger(run.rev) || run.rev <= 0) fail(`${label}: некорректный run.rev`);
  dateOrder(run.date, label);
  if (!object(run.outputs)) fail(`${label}: нет объекта run.outputs`);
  if (!Array.isArray(run.statuses) || !run.statuses.length || run.statuses.some((status) => typeof status !== 'string' || !status.trim()) || new Set(run.statuses).size !== run.statuses.length) fail(`${label}: run.statuses должен быть непустым списком уникальных строк`);
  if (!Array.isArray(data.checks) || !data.checks.length) fail(`${label}: checks должен быть непустым массивом`);
  for (const [index, check] of data.checks.entries()) {
    if (!object(check) || !run.statuses.includes(check.status)) fail(`${label}: проверка ${index + 1} имеет неизвестный status ${check?.status}`);
  }
  return { run, checks: data.checks };
}

function dateOrder(value, label) {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value);
  if (!match) fail(`${label}: run.date должен иметь формат ДД.ММ.ГГГГ`);
  const [, day, month, year] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) fail(`${label}: run.date не является календарной датой`);
  return year * 10000 + month * 100 + day;
}

function outputFiles(run, label) {
  const result = {};
  for (const { kind } of DOCUMENTS) {
    const source = run.outputs[kind];
    if (typeof source !== 'string' || source.length <= 3 || !source.endsWith('.md') || /[\\/]/.test(source) || source === '.' || source === '..') fail(`${label}: run.outputs.${kind} должен быть простым именем .md`);
    result[kind] = `${source.slice(0, -3)}.pdf`;
  }
  return result;
}

/** Возвращает проверенные имена PDF для чтения каталога прогона.
 * @param {object} data Содержимое checks.json.
 * @param {string} directory Имя непосредственного каталога runs.
 * @returns {{protocol: string, appendix: string}} Имена protocol и appendix.
 */
export function reportOutputFiles(data, directory) {
  const { run } = validateRun(data, directory);
  return outputFiles(run, `прогон ${directory}`);
}

function validateContext(context) {
  const registry = context?.registry ?? [];
  const configuredIds = context?.configuredIds ?? [];
  if (!Array.isArray(registry)) fail('registry должен быть массивом записей');
  if (!Array.isArray(configuredIds) || configuredIds.some((id) => typeof id !== 'string')) fail('configuredIds должен быть массивом строк');
  const byId = new Map();
  for (const record of registry) {
    if (!object(record) || typeof record.id !== 'string' || !record.id) fail('запись реестра без id');
    byId.set(record.id, record);
  }
  return { byId, configuredIds };
}

function summaryOf(checks, context, label) {
  const { byId, configuredIds } = context;
  const checked = new Set();
  for (const check of checks) {
    for (const item of check.registry ?? []) {
      if (!object(item) || typeof item.id !== 'string') fail(`${label}: проверка ${check.id ?? '?'} имеет некорректную ссылку реестра`);
      if (byId.size > 0 && !byId.has(item.id)) fail(`${label}: проверка ${check.id ?? '?'} ссылается на запись ${item.id}, которой нет в реестре`);
      if (byId.has(item.id)) checked.add(item.id);
    }
  }
  const blocking = [...byId.values()].filter((record) => record.severity === 'blocking').length;
  const blockingChecked = [...checked].filter((id) => byId.get(id)?.severity === 'blocking').length;
  const pass = checks.filter((check) => check.status === 'соответствует').length;
  const domains = new Map();
  for (const check of checks) {
    const domain = typeof check.domain === 'string' && check.domain ? check.domain : '—';
    if (!domains.has(domain)) domains.set(domain, { domain, total: 0, pass: 0, fail: 0, partial: 0, unchecked: 0 });
    const row = domains.get(domain);
    row.total += 1;
    if (check.status === 'соответствует') row.pass += 1;
    else if (check.status === 'не соответствует') row.fail += 1;
    else if (check.status === 'частично') row.partial += 1;
    else row.unchecked += 1;
  }
  const classes = new Map();
  for (const check of checks) {
    const labels = new Set((check.registry ?? []).map((item) => byId.get(item.id)?.cls).filter((cls) => typeof cls === 'string' && cls));
    for (const cls of labels) {
      if (!classes.has(cls)) classes.set(cls, { cls, total: 0, pass: 0, fail: 0, partial: 0, unchecked: 0 });
      const row = classes.get(cls);
      row.total += 1;
      if (check.status === 'соответствует') row.pass += 1;
      else if (check.status === 'не соответствует') row.fail += 1;
      else if (check.status === 'частично') row.partial += 1;
      else row.unchecked += 1;
    }
  }
  const problems = checks
    .filter((check) => check.status !== 'соответствует')
    .map((check) => ({
      id: check.id, title: check.title ?? '', status: check.status, tone: toneOf(check.status),
      domain: check.domain ?? '—', section: check.section ?? '',
      cls: (check.registry ?? []).map((item) => byId.get(item.id)?.cls).find((cls) => typeof cls === 'string' && cls) ?? '',
      order: TONE_ORDER[toneOf(check.status)] ?? 2,
    }))
    .sort((a, b) => a.order - b.order || a.domain.localeCompare(b.domain, 'ru') || a.section.localeCompare(b.section, 'ru') || String(a.id).localeCompare(String(b.id), 'ru'))
    .map(({ order, ...problem }) => problem);
  return {
    passRate: percent(pass, checks.length),
    coverage: {
      checked: checked.size, registry: byId.size, blocking, blockingChecked,
      blockingCoverage: percent(blockingChecked, blocking), configured: configuredIds.length,
    },
    byDomain: [...domains.values()],
    byClass: [...classes.values()].sort((a, b) => a.cls.localeCompare(b.cls, 'ru')),
    problems,
  };
}

function projectRun(input, context) {
  if (!object(input)) fail('запись прогона не является объектом');
  const { directory, data, files } = input;
  const label = `прогон ${directory ?? '?'}`;
  const { run, checks } = validateRun(data, directory);
  if (!object(files)) fail(`${label}: files должен быть объектом существующих PDF`);
  const names = outputFiles(run, label);
  const documents = DOCUMENTS.map(({ kind, kindLabel }) => {
    const name = names[kind];
    const file = files[name];
    if (file !== undefined) {
      if (!object(file) || !Number.isInteger(file.size) || file.size < 0) fail(`${label}: ${name} имеет некорректный size`);
      if (file.signature !== '%PDF') fail(`${label}: ${name} не начинается с %PDF`);
    }
    return {
      kind, kindLabel, title: run[`${kind}_title`], name,
      href: `runs/${encodeURIComponent(directory)}/${encodeURIComponent(name)}`,
      ready: file !== undefined, size: file?.size ?? null,
    };
  });
  return {
    order: dateOrder(run.date, label),
    value: {
      id: run.id, date: run.date, rev: run.rev, object: run.object, complex: run.complex, tz: run.tz,
      checks: checks.length, hasRemarks: checks.some((check) => check.status !== 'соответствует'),
      statusCounts: run.statuses.map((label) => ({ label, count: checks.filter((check) => check.status === label).length, tone: toneOf(label) })),
      ...summaryOf(checks, context, label),
      documents,
    },
  };
}

/** Встраивает минимальную проекцию прогонов и итогов в автономный шаблон.
 * @param {string} template HTML с маркером REPORTS_MARKER.
 * @param {Array<object>} inputs Проверяемые записи прогонов и метаданные файлов.
 * @param {{registry?: Array<object>, configuredIds?: string[]}} [context] Реестр текущей ревизии и настроенные проверки.
 * @returns {string} Автономный HTML с объявлением DATA.
 */
export function reportsHtml(template, inputs, context = {}) {
  if (typeof template !== 'string' || !template.includes(REPORTS_MARKER)) fail(`в шаблоне нет маркера ${REPORTS_MARKER}`);
  if (!Array.isArray(inputs)) fail('inputs должен быть массивом');
  const checkedContext = validateContext(context);
  const runs = inputs.map((input) => projectRun(input, checkedContext))
    .sort((a, b) => b.order - a.order || a.value.id.localeCompare(b.value.id, 'ru'))
    .map((entry) => entry.value);
  const json = JSON.stringify({ runs }).replace(/</g, '\\u003c');
  return template.replace(REPORTS_MARKER, () => `const DATA = ${json};`);
}
