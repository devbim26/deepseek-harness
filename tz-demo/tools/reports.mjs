// Проверяет прогоны и проецирует реестр PDF; не читает файлы и не меняет входные данные.
export const REPORTS_MARKER = '/*__REPORTS_DATA__*/';

const DOCUMENTS = [
  { kind: 'protocol', kindLabel: 'Протокол' },
  { kind: 'appendix', kindLabel: 'Приложение' },
];
const REQUIRED_TEXT = ['id', 'date', 'object', 'complex', 'tz', 'protocol_title', 'appendix_title'];
const TONES = { 'соответствует': 'pass', 'не соответствует': 'fail', 'частично': 'warn', 'не проверено': 'nd' };
const fail = (message) => { throw new Error(`Реестр отчётов: ${message}`); };
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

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

function projectRun(input) {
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
      statusCounts: run.statuses.map((label) => ({ label, count: checks.filter((check) => check.status === label).length, tone: TONES[label] ?? 'nd' })),
      documents,
    },
  };
}

/** Встраивает минимальную проекцию прогонов в автономный шаблон.
 * @param {string} template HTML с маркером REPORTS_MARKER.
 * @param {Array<object>} inputs Проверяемые записи прогонов и метаданные файлов.
 * @returns {string} Автономный HTML с объявлением DATA.
 */
export function reportsHtml(template, inputs) {
  if (typeof template !== 'string' || !template.includes(REPORTS_MARKER)) fail(`в шаблоне нет маркера ${REPORTS_MARKER}`);
  if (!Array.isArray(inputs)) fail('inputs должен быть массивом');
  const runs = inputs.map(projectRun)
    .sort((a, b) => b.order - a.order || a.value.id.localeCompare(b.value.id, 'ru'))
    .map((entry) => entry.value);
  const json = JSON.stringify({ runs }).replace(/</g, '\\u003c');
  return template.replace(REPORTS_MARKER, () => `const DATA = ${json};`);
}
