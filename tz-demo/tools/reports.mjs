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
  if (data.hidden !== undefined && typeof data.hidden !== 'boolean') fail(`${label}: hidden должен быть булевым`);
  const ids = new Set();
  for (const [index, check] of data.checks.entries()) {
    if (!object(check) || !run.statuses.includes(check.status)) fail(`${label}: проверка ${index + 1} имеет неизвестный status ${check?.status}`);
    if (typeof check.id !== 'string' || !check.id.trim()) fail(`${label}: проверка ${index + 1} имеет пустой или нетекстовый id`);
    if (ids.has(check.id)) fail(`${label}: id проверки ${check.id} повторяется`);
    ids.add(check.id);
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

/** Отбрасывает прогоны, скрытые флагом hidden: они не попадают на страницу отчётов.
 * @param {Array<object>} inputs Проверенные записи прогонов с данными checks.json.
 * @returns {Array<object>} Записи видимых прогонов.
 */
export function visibleRuns(inputs) {
  if (!Array.isArray(inputs)) fail('inputs должен быть массивом');
  return inputs.filter((input) => object(input) && input.data?.hidden !== true);
}

/** Возвращает дату последнего прогона, в котором упоминается запись реестра.
 * @param {Array<object>} inputs Проверенные записи прогонов с данными checks.json.
 * @returns {Map<string, string>} Даты в формате ДД.ММ.ГГГГ по идентификаторам записей.
 */
export function lastCheckDates(inputs) {
  if (!Array.isArray(inputs)) fail('inputs должен быть массивом');
  const latest = new Map();
  for (const input of visibleRuns(inputs)) {
    const { directory, data } = object(input) ? input : {};
    const label = `прогон ${directory ?? '?'}`;
    const { run, checks } = validateRun(data, directory);
    const order = dateOrder(run.date, label);
    for (const check of checks) {
      for (const item of checkRegistry(check, label)) {
        const current = latest.get(item.id);
        if (!current || order > current.order) latest.set(item.id, { order, date: run.date });
      }
    }
  }
  return new Map([...latest].map(([id, { date }]) => [id, date]));
}

/** Проверяет и проецирует ссылки проверки на записи реестра.
 * @param {object} check Проверка из checks.json.
 * @param {string} label Метка прогона для сообщений.
 * @returns {Array<{id: string, quote: string}>} Ссылки с дословными цитатами.
 */
function checkRegistry(check, label) {
  const value = check.registry;
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail(`${label}: проверка ${check.id} имеет некорректный registry`);
  return value.map((item) => {
    if (!object(item) || typeof item.id !== 'string' || !item.id) fail(`${label}: проверка ${check.id} имеет некорректную ссылку реестра`);
    const quote = item.quote;
    if (quote !== undefined && typeof quote !== 'string') fail(`${label}: проверка ${check.id} имеет нетекстовую цитату реестра`);
    return { id: item.id, quote: quote ?? '' };
  });
}

function validateContext(context) {
  const registry = context?.registry ?? [];
  const configuredIds = context?.configuredIds ?? [];
  const buildings = context?.buildings ?? [];
  if (!Array.isArray(registry)) fail('registry должен быть массивом записей');
  if (!Array.isArray(configuredIds) || configuredIds.some((id) => typeof id !== 'string')) fail('configuredIds должен быть массивом строк');
  if (!Array.isArray(buildings)) fail('buildings должен быть массивом кварталов');
  const quarterByHouse = new Map();
  for (const quarter of buildings) {
    if (!object(quarter) || typeof quarter.name !== 'string' || !quarter.name) fail('квартал без имени');
    if (!Array.isArray(quarter.houses)) fail(`квартал ${quarter.name}: houses должен быть массивом`);
    for (const house of quarter.houses) {
      if (!object(house) || typeof house.name !== 'string' || !house.name) fail(`квартал ${quarter.name}: дом без имени`);
      quarterByHouse.set(house.name, quarter.name);
    }
  }
  const byId = new Map();
  for (const record of registry) {
    if (!object(record) || typeof record.id !== 'string' || !record.id) fail('запись реестра без id');
    if (record.page !== undefined && (!Number.isInteger(record.page) || record.page <= 0)) fail(`запись реестра ${record.id}: некорректная страница`);
    if (record.part !== undefined && (typeof record.part !== 'string' || !record.part)) fail(`запись реестра ${record.id}: некорректная часть документа`);
    if (record.topic !== undefined && (typeof record.topic !== 'string' || !record.topic)) fail(`запись реестра ${record.id}: некорректное название части документа`);
    byId.set(record.id, record);
  }
  return { byId, configuredIds, quarterByHouse };
}

/** Проецирует все ссылки проверки на страницы документа, где находится ответ.
 * Повторная ссылка на ту же запись показывается один раз; разные записи не сливаются,
 * даже если указывают на одну страницу.
 * @param {object} check Проверка из checks.json.
 * @param {{byId: Map<string, object>}} context Записи реестра по идентификаторам.
 * @param {string} label Метка прогона для сообщений.
 * @returns {Array<{id: string, page: number|null, domain: string, section: string, part: string, topic: string}>} Страницы по каждой записи.
 */
function checkTargets(check, context, label) {
  const targets = [];
  const seen = new Set();
  for (const item of checkRegistry(check, label)) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const record = context.byId.get(item.id);
    if (!record) continue;
    const page = Number.isInteger(record.page) && record.page > 0 ? record.page : null;
    const domain = typeof record.domain === 'string' ? record.domain : '';
    const section = typeof record.section === 'string' ? record.section : '';
    targets.push({
      id: item.id, page, domain, section,
      part: typeof record.part === 'string' ? record.part : '',
      topic: typeof record.topic === 'string' ? record.topic : '',
    });
  }
  return targets;
}

function summaryOf(checks, context, label) {
  const { byId, configuredIds } = context;
  const checked = new Set();
  for (const check of checks) {
    for (const item of checkRegistry(check, label)) {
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
    const labels = new Set(checkRegistry(check, label).map((item) => byId.get(item.id)?.cls).filter((cls) => typeof cls === 'string' && cls));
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
      cls: checkRegistry(check, label).map((item) => byId.get(item.id)?.cls).find((cls) => typeof cls === 'string' && cls) ?? '',
      recordId: checkRegistry(check, label)[0]?.id ?? '',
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

const CHECK_TEXT_FIELDS = ['title', 'domain', 'section', 'requirement', 'found', 'conclusion', 'sheets'];
const CHECK_LIST_FIELDS = ['remarks', 'request'];
const CROP_ID = /^[A-Za-z0-9_-]+$/;

function checkText(check, field, label) {
  const value = check[field];
  if (value === undefined) return '';
  if (typeof value !== 'string') fail(`${label}: проверка ${check.id} имеет нетекстовое ${field}`);
  return value;
}

function checkStrings(check, field, label) {
  const value = check[field];
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) fail(`${label}: проверка ${check.id} имеет некорректный ${field}`);
  return [...value];
}

function checkCrops(fact, check, index, label) {
  const value = fact.crops;
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail(`${label}: факт ${index + 1} проверки ${check.id} имеет некорректный crops`);
  return value.map((crop) => {
    if (!object(crop) || typeof crop.id !== 'string' || !CROP_ID.test(crop.id)) fail(`${label}: факт ${index + 1} проверки ${check.id} имеет некорректный идентификатор вырезки`);
    if (crop.caption !== undefined && typeof crop.caption !== 'string') fail(`${label}: вырезка ${crop.id} проверки ${check.id} имеет нетекстовую подпись`);
    return { id: crop.id, caption: crop.caption ?? '' };
  });
}

function checkFacts(check, label) {
  const value = check.facts;
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail(`${label}: проверка ${check.id} имеет некорректный facts`);
  return value.map((fact, index) => {
    if (!object(fact) || typeof fact.sheet !== 'string' || typeof fact.text !== 'string') fail(`${label}: факт ${index + 1} проверки ${check.id} должен содержать sheet и text`);
    return { sheet: fact.sheet, text: fact.text, crops: checkCrops(fact, check, index, label) };
  });
}

function comparisonOf(check, label) {
  const value = check.comparison;
  if (value === undefined) return null;
  if (!object(value)) fail(`${label}: проверка ${check.id} имеет некорректный comparison`);
  const { header, rows } = value;
  if (!Array.isArray(header) || !header.length || header.some((cell) => typeof cell !== 'string' || !cell.trim())) fail(`${label}: сверка проверки ${check.id} имеет некорректную шапку`);
  if (!Array.isArray(rows)) fail(`${label}: сверка проверки ${check.id} имеет некорректные строки`);
  const checkedRows = rows.map((row) => {
    if (!Array.isArray(row) || row.length !== header.length || row.some((cell) => typeof cell !== 'string')) fail(`${label}: строка сверки проверки ${check.id} должна содержать ${header.length} текстовых ячеек`);
    return [...row];
  });
  return { header: [...header], rows: checkedRows };
}

function cropOf(crop, directory, cropFiles, label) {
  const name = `${crop.id}.png`;
  const file = cropFiles[crop.id];
  if (file !== undefined) {
    if (!object(file) || !Number.isInteger(file.size) || file.size < 0) fail(`${label}: ${name} имеет некорректный size`);
    if (file.signature !== 'PNG') fail(`${label}: ${name} не является PNG`);
  }
  return {
    ...crop,
    href: `runs/${encodeURIComponent(directory)}/crops/${encodeURIComponent(name)}`,
    ready: file !== undefined,
  };
}

// Имя скачиваемого PDF проверки: «П-03_Нумерация секций_7.3.pdf». Знаки пути и служебные
// символы имени файла заменяются дефисом; подпись из check.title необязательна.
function checkReportName(check, title, houseKey) {
  const raw = `${check.id}_${title || 'проверка'}_${houseKey}.pdf`;
  return raw.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
}

// Отчёт проверки — отдельный PDF из приложения прогона (checks/<id>.pdf). Отсутствие файла
// оставляет кнопки выключенными: общее приложение под проверкой не открывается.
function reportOf(check, label, directory, checkReports, title, houseKey) {
  const file = checkReports[check.id];
  if (file === undefined) return { name: null, href: null, ready: false, size: null };
  if (!object(file) || typeof file.name !== 'string' || !file.name || /[\\/]/.test(file.name)) {
    fail(`${label}: отчёт проверки ${check.id} имеет некорректное имя файла`);
  }
  if (!Number.isInteger(file.size) || file.size < 0) fail(`${label}: отчёт проверки ${check.id} имеет некорректный size`);
  if (file.signature !== '%PDF') fail(`${label}: отчёт проверки ${check.id} не начинается с %PDF`);
  return {
    name: checkReportName(check, title, houseKey),
    href: `runs/${encodeURIComponent(directory)}/checks/${encodeURIComponent(file.name)}`,
    ready: true,
    size: file.size,
  };
}

function projectCheck(check, label, directory, cropFiles, context, checkReports, houseKey) {
  const facts = checkFacts(check, label).map((fact) => ({
    ...fact,
    crops: fact.crops.map((crop) => cropOf(crop, directory, cropFiles, label)),
  }));
  const texts = Object.fromEntries(CHECK_TEXT_FIELDS.map((field) => [field, checkText(check, field, label)]));
  return {
    id: check.id,
    status: check.status,
    tone: toneOf(check.status),
    ...texts,
    report: reportOf(check, label, directory, checkReports, texts.title, houseKey),
    facts,
    comparison: comparisonOf(check, label),
    ...Object.fromEntries(CHECK_LIST_FIELDS.map((field) => [field, checkStrings(check, field, label)])),
    registry: checkRegistry(check, label),
    targets: checkTargets(check, context, label),
  };
}

/** Собирает разделы документации из ссылок проверок для вкладок прогона.
 * Проверка учитывается в каждом разделе своих записей; проверки без записей идут в «Без раздела».
 * @param {Array<object>} checkItems Проверки прогона с полем targets.
 * @returns {Array<{key: string, label: string, count: number}>} Разделы в порядке частей документа.
 */
function sectionsOf(checkItems) {
  const sections = new Map();
  const add = (key, label) => {
    if (!sections.has(key)) sections.set(key, { key, label, count: 0 });
    sections.get(key).count += 1;
  };
  for (const item of checkItems) {
    const own = new Map();
    for (const target of item.targets) {
      if (!target.part) continue;
      if (!own.has(target.part)) own.set(target.part, target.topic || target.part);
    }
    if (own.size === 0) add('none', 'Без раздела');
    else for (const [key, label] of own) add(key, label);
  }
  return [...sections.values()].sort((a, b) => {
    if (a.key === 'none') return 1;
    if (b.key === 'none') return -1;
    return a.key.localeCompare(b.key, 'ru', { numeric: true });
  });
}

// Время обновления данных прогона: метка каталога прогона. Того же дня — только «ЧЧ:ММ» под датой;
// другого — «ДД.ММ.ГГГГ ЧЧ:ММ», чтобы время чужого дня не читалось как время прогона.
function timeOf(dirTime, runDate) {
  if (!Number.isFinite(dirTime)) return null;
  const date = new Date(dirTime);
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(runDate);
  if (!match) return null;
  const pad = (value) => String(value).padStart(2, '0');
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const sameDay = date.getDate() === Number(match[1]) && date.getMonth() + 1 === Number(match[2]) && date.getFullYear() === Number(match[3]);
  return sameDay ? clock : `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${clock}`;
}

function projectRun(input, context) {
  if (!object(input)) fail('запись прогона не является объектом');
  const { directory, data, files, crops } = input;
  const label = `прогон ${directory ?? '?'}`;
  const { run, checks } = validateRun(data, directory);
  if (!object(files)) fail(`${label}: files должен быть объектом существующих PDF`);
  const cropFiles = crops ?? {};
  if (!object(cropFiles)) fail(`${label}: crops должен быть объектом файлов вырезок`);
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
  // Ключ дома в id прогона: «2026-11-26-7.3-demo» → «7.3»; по нему из buildings.json проецируются
  // имена квартала и дома — задание повторного анализа отправляет их плагину сайта. Дом вне buildings.json
  // оставляет пару пустой: кнопка анализа на странице сообщает об отсутствии привязки.
  const houseKey = /^\d{4}-\d{2}-\d{2}-(\d+(?:\.\d+)*)-/.exec(run.id)?.[1];
  const checkReports = input.checkReports ?? {};
  if (!object(checkReports)) fail(`${label}: checkReports должен быть объектом PDF проверок`);
  const checkItems = checks.map((check) => projectCheck(check, label, directory, cropFiles, context, checkReports, houseKey ?? run.id));
  const quarter = houseKey !== undefined && context.quarterByHouse.has(houseKey) ? context.quarterByHouse.get(houseKey) : null;
  return {
    order: dateOrder(run.date, label),
    value: {
      id: run.id, date: run.date, time: timeOf(input.dirTime, run.date), rev: run.rev, object: run.object, complex: run.complex, tz: run.tz,
      checks: checks.length, hasRemarks: checks.some((check) => check.status !== 'соответствует'),
      statusCounts: run.statuses.map((label) => ({ label, count: checks.filter((check) => check.status === label).length, tone: toneOf(label) })),
      checkItems,
      sections: sectionsOf(checkItems),
      ...summaryOf(checks, context, label),
      documents,
      quarter,
      house: quarter === null ? null : houseKey,
    },
  };
}

/** Отдельные PDF проверок по записям реестра: поздний прогон перекрывает ранний.
 * Проверка попадает на каждую запись, которую она проверяет; отчёт без файла не проецируется.
 * @param {Array<object>} inputs Проверенные записи прогонов с данными checks.json.
 * @returns {Map<string, {name: string, href: string, ready: true, size: number}>} PDF по идентификатору записи.
 */
export function recordCheckPdfs(inputs) {
  if (!Array.isArray(inputs)) fail('inputs должен быть массивом');
  const ordered = visibleRuns(inputs).map((input) => {
    const label = `прогон ${input.directory}`;
    const { run, checks } = validateRun(input.data, input.directory);
    return { input, run, checks, label, order: dateOrder(run.date, label) };
  }).sort((a, b) => a.order - b.order || a.run.id.localeCompare(b.run.id, 'ru'));
  const reports = new Map();
  for (const { input, run, checks, label } of ordered) {
    const checkReports = input.checkReports ?? {};
    if (!object(checkReports)) fail(`${label}: checkReports должен быть объектом PDF проверок`);
    const houseKey = /^\d{4}-\d{2}-\d{2}-(\d+(?:\.\d+)*)-/.exec(run.id)?.[1] ?? run.id;
    for (const check of checks) {
      const report = reportOf(check, label, input.directory, checkReports, typeof check.title === 'string' ? check.title : '', houseKey);
      if (!report.ready) continue;
      for (const item of checkRegistry(check, label)) reports.set(item.id, report);
    }
  }
  return reports;
}

/** Проецирует видимые прогоны и итоги проверок без встраивания в шаблон.
 * @param {Array<object>} inputs Проверяемые записи прогонов и метаданные файлов.
 * @param {{registry?: Array<object>, configuredIds?: string[]}} [context] Реестр текущей ревизии и настроенные проверки.
 * @returns {Array<object>} Прогоны от новых к старым с документами, проверками и итогами.
 */
export function projectRuns(inputs, context = {}) {
  if (!Array.isArray(inputs)) fail('inputs должен быть массивом');
  const checkedContext = validateContext(context);
  return visibleRuns(inputs).map((input) => projectRun(input, checkedContext))
    .sort((a, b) => b.order - a.order || a.value.id.localeCompare(b.value.id, 'ru'))
    .map((entry) => entry.value);
}

/** Встраивает минимальную проекцию прогонов и итогов в автономный шаблон.
 * @param {string} template HTML с маркером REPORTS_MARKER.
 * @param {Array<object>} inputs Проверяемые записи прогонов и метаданные файлов.
 * @param {{registry?: Array<object>, configuredIds?: string[]}} [context] Реестр текущей ревизии и настроенные проверки.
 * @returns {string} Автономный HTML с объявлением DATA.
 */
export function reportsHtml(template, inputs, context = {}) {
  if (typeof template !== 'string' || !template.includes(REPORTS_MARKER)) fail(`в шаблоне нет маркера ${REPORTS_MARKER}`);
  const json = JSON.stringify({ runs: projectRuns(inputs, context) }).replace(/</g, '\\u003c');
  return template.replace(REPORTS_MARKER, () => `const DATA = ${json};`);
}
