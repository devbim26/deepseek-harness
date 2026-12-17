#!/usr/bin/env node
// Внедряет данные в шаблоны → автономные HTML-файлы: рабочее демо, структурированные главы ТЗ и реестр PDF-отчётов.
// Для рабочего демо по каждой ревизии ТЗ манифеста — реестр с деревом оглавления,
// фрагментами оригинала, демонстрационными результатами и согласованиями; общие для ревизий — манифест и данные здания.
// Вход: data/tz-revisions.json, data/buildings.json, data/revisions/<ревизия>/{config.json, registry.json, orig.json,
// demo-facts.json, approvals.json} (build-registry.mjs, make-demo-facts.mjs).
// Использование: node tz-demo/tools/build.mjs
import { closeSync, existsSync, openSync, readFileSync, readdirSync, readSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readTasks } from './agent-tasks.mjs';
import { DOMAINS, loadManifest, loadRevision, ROOT } from './lib.mjs';
import { loadStructuredResults } from './structured-results.mjs';
import { structuredHtml } from './structured.mjs';
import { lastCheckDates, recordCheckPdfs, reportOutputFiles, reportsHtml, visibleRuns } from './reports.mjs';
import { UPLOADS_REGISTRY, uploadsHtml, uploadsSeed } from './uploads.mjs';

const DEMO = resolve(ROOT, 'tz-demo');
const TEMPLATE = resolve(DEMO, 'src', 'index.html');
const OUTPUT = resolve(DEMO, 'TZ-control.html');
const STRUCTURED_TEMPLATE = resolve(DEMO, 'src', 'structured.html');
const STRUCTURED_OUTPUT = resolve(DEMO, 'TZ-structured.html');
const REPORTS_TEMPLATE = resolve(DEMO, 'src', 'reports.html');
const REPORTS_OUTPUT = resolve(DEMO, 'TZ-reports.html');
const UPLOADS_TEMPLATE = resolve(DEMO, 'src', 'uploads.html');
const UPLOADS_OUTPUT = resolve(DEMO, 'TZ-uploads.html');
const RAW_DOCS = resolve(ROOT, 'NW_documents_raw');
const RUNS = resolve(DEMO, 'runs');
const ANALYSES_PATH = resolve(DEMO, 'data', 'analyses.json');
const MARKER = '/*__DATA__*/';
const VERDICTS = Object.freeze(['pass', 'fail', 'na']);
const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const readJson = (path, label) => {
  if (!existsSync(path)) {
    fail(`${label}: нет файла ${path} — сначала запустите сборку реестра и генерацию результатов.`);
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    fail(`${label}: файл не читается как JSON — ${error.message}`);
  }
};

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function headBytes(path, length) {
  const descriptor = openSync(path, 'r');
  try {
    const head = Buffer.alloc(length);
    const read = readSync(descriptor, head, 0, length, 0);
    return head.subarray(0, read);
  } finally {
    closeSync(descriptor);
  }
}

function pdfSignature(path) {
  return headBytes(path, 4).toString('latin1');
}

// Вырезки прогона: PNG из каталога crops; страница ссылается на файлы и грузит их при раскрытии проверки.
function collectCrops(runDir, directory) {
  const cropsDir = resolve(runDir, 'crops');
  if (!existsSync(cropsDir)) return {};
  const crops = {};
  for (const entry of readdirSync(cropsDir, { withFileTypes: true })) {
    if (!entry.name.endsWith('.png')) continue;
    const path = resolve(cropsDir, entry.name);
    const info = statSync(path);
    if (!info.isFile()) throw new Error(`Реестр отчётов: прогон ${directory}: ${entry.name} не является обычным файлом`);
    if (!headBytes(path, 8).equals(PNG_SIGNATURE)) throw new Error(`Реестр отчётов: прогон ${directory}: ${entry.name} не начинается с сигнатуры PNG`);
    crops[entry.name.slice(0, -4)] = { size: info.size, signature: 'PNG' };
  }
  return crops;
}

// Отчёты проверок прогона: checks/_index.json пишет build-check-pdfs.mjs. Индекс связывает
// проверку с отдельным PDF; без индекса кнопки «Открыть/Скачать PDF» остаются выключенными.
function collectCheckReports(runDir, directory) {
  const checkDir = resolve(runDir, 'checks');
  const indexPath = resolve(checkDir, '_index.json');
  if (!existsSync(indexPath)) return {};
  const index = readJson(indexPath, `Отчёты проверок: ${indexPath}`);
  if (index === null || typeof index !== 'object' || Array.isArray(index)) {
    throw new Error(`Реестр отчётов: прогон ${directory}: checks/_index.json должен быть объектом «id → файл»`);
  }
  const reports = {};
  for (const [id, entry] of Object.entries(index)) {
    if (entry === null || typeof entry !== 'object' || typeof entry.file !== 'string' || !entry.file
      || entry.file === '.' || entry.file === '..' || /[\\/]/.test(entry.file)) {
      throw new Error(`Реестр отчётов: прогон ${directory}: у проверки ${id} некорректный файл отчёта`);
    }
    const path = resolve(checkDir, entry.file);
    if (!existsSync(path)) continue;
    const info = statSync(path);
    if (!info.isFile()) throw new Error(`Реестр отчётов: прогон ${directory}: checks/${entry.file} не является обычным файлом`);
    reports[id] = { name: entry.file, size: info.size, signature: pdfSignature(path) };
  }
  return reports;
}

function collectReports() {
  if (!existsSync(RUNS)) return [];
  const inputs = [];
  for (const entry of readdirSync(RUNS, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const directory = entry.name;
    const runDir = resolve(RUNS, directory);
    const checksPath = resolve(runDir, 'checks.json');
    if (!existsSync(checksPath)) continue;
    const data = readJson(checksPath, `Отчёты: ${checksPath}`);
    const names = reportOutputFiles(data, directory);
    const files = {};
    for (const name of Object.values(names)) {
      const path = resolve(runDir, name);
      if (!existsSync(path)) continue;
      const info = statSync(path);
      if (!info.isFile()) throw new Error(`Реестр отчётов: прогон ${directory}: ${name} не является обычным файлом`);
      files[name] = { size: info.size, signature: pdfSignature(path) };
    }
    inputs.push({ directory, data, files, dirTime: statSync(runDir).mtimeMs, crops: collectCrops(runDir, directory), checkReports: collectCheckReports(runDir, directory) });
  }
  return inputs;
}

const manifest = loadManifest();
const numbers = new Set(manifest.map((item) => item.n));

// Данные здания для «Обзора»: массив кварталов. Правила проверки — в проекте
// .agents/plans/2026-11-27-nw-tz-demo-overview-dashboard-design.md («Сборка страницы»).
const buildings = readJson(resolve(DEMO, 'data', 'buildings.json'), 'buildings.json');
const failBuilding = (message) => {
  fail(`buildings.json: ${message}`);
};
if (!Array.isArray(buildings) || !buildings.length) failBuilding('файл должен быть непустым массивом кварталов');
const quarterNames = new Set();
const houseNames = new Set();
for (const quarter of buildings) {
  if (typeof quarter?.name !== 'string' || !quarter.name.trim()) failBuilding('у квартала пустое name');
  if (quarter.short !== undefined && (typeof quarter.short !== 'string' || !quarter.short.trim())) failBuilding(`у квартала «${quarter.name}» пустое short`);
  if (quarterNames.has(quarter.name)) failBuilding(`имя квартала «${quarter.name}» повторяется`);
  quarterNames.add(quarter.name);
  if (!Array.isArray(quarter.houses) || !quarter.houses.length) failBuilding(`у квартала «${quarter.name}» пустой houses`);
  for (const house of quarter.houses) {
    if (typeof house?.name !== 'string' || !house.name.trim()) failBuilding(`у дома в квартале «${quarter.name}» пустое name`);
    if (houseNames.has(house.name)) failBuilding(`имя дома «${house.name}» повторяется: дом должен быть один во всех кварталах`);
    houseNames.add(house.name);
    if (!Array.isArray(house.sections)) failBuilding(`у дома «${house.name}» sections — не массив`);
    const marks = new Set();
    for (const section of house.sections) {
      if (typeof section?.mark !== 'string' || !section.mark.trim()) failBuilding(`у раздела дома «${house.name}» пустая mark`);
      if (marks.has(section.mark)) failBuilding(`марка «${section.mark}» повторяется в доме «${house.name}»`);
      marks.add(section.mark);
      if (section.domain != null && !DOMAINS.includes(section.domain)) failBuilding(`раздел «${section.mark}» дома «${house.name}»: домен «${section.domain}» вне DOMAINS (допустимо: ${DOMAINS.join(', ')})`);
      if (!Array.isArray(section.files) || !section.files.length) failBuilding(`у раздела «${section.mark}» дома «${house.name}» пустой files`);
      for (const file of section.files) {
        if (typeof file?.label !== 'string' || !file.label.trim() || typeof file?.file !== 'string' || !file.file.trim()) failBuilding(`файл раздела «${section.mark}» дома «${house.name}»: пустые label или file`);
        if (!Number.isInteger(file?.sheets) || file.sheets <= 0) failBuilding(`файл «${file.file ?? '?'}» раздела «${section.mark}» дома «${house.name}»: sheets — не целое положительное число`);
      }
    }
  }
}

// Часть ТЗ в оглавлении: «Глава 1» или «Раздел 1» и название без них.
function splitPartName(part) {
  const match = /^(Раздел \d+|Глава \d+)[.\s]+(.+)$/.exec(part.name);
  if (!match) {
    fail(`Ревизия: не разобрать название части «${part.name}».`);
  }
  return { short: match[1], topic: match[2].replace(/^«|»$/g, '') };
}

// Данные одной ревизии ТЗ: части, записи с демонстрационными результатами, оглавление, оригиналы и согласования.
function buildRevision(revision) {
  const { dir, config } = revision;
  const label = (name) => `Ревизия ${revision.n}, ${name}`;
  const records = readJson(resolve(dir, 'registry.json'), label('registry.json'));
  const orig = readJson(resolve(dir, 'orig.json'), label('orig.json'));
  // Оригиналы выровнены с записями по порядку: keys[i] — блок исходного текста записи i.
  if (orig.keys?.length !== records.length || !Array.isArray(orig.blocks)) {
    fail(`Ревизия ${revision.n}: блоков ${orig.keys?.length ?? '?'} при ${records.length} записях реестра — пересоберите реестр: node tz-demo/tools/build-registry.mjs ${revision.n}`);
  }
  const foreign = records.find((record) => !numbers.has(record.rev) || record.rev > revision.n);
  if (foreign) fail(`Ревизия ${revision.n}: у записи ${foreign.id} rev ${foreign.rev} — не номер ревизии из манифеста не позже ${revision.n}`);

  // Демонстрационные результаты присоединяются к записям классов A–C по идентификатору.
  const factById = new Map(readJson(resolve(dir, 'demo-facts.json'), label('demo-facts.json')).map((fact) => [fact.id, fact]));
  let badVerdicts = 0;
  let missingFacts = 0;
  for (const record of records) {
    const fact = factById.get(record.id);
    if (!fact) {
      if (['A', 'B', 'C'].includes(record.cls)) missingFacts += 1;
      continue;
    }
    if (!VERDICTS.includes(fact.verdict)) badVerdicts += 1;
    record.demo = { verdict: fact.verdict, fact: fact.fact ?? '', evidence: fact.evidence ?? '', note: fact.note ?? '' };
  }
  const unknownFacts = [...factById.keys()].filter((id) => !records.some((record) => record.id === id)).length;

  // Пункты чек-листа Раздела 4: формулировка ТЗ берётся из самой длинной записи пункта в реестре.
  const approvalsFile = readJson(resolve(dir, 'approvals.json'), label('approvals.json'));
  const approvalItems = (approvalsFile.items ?? []).map((item) => {
    const linked = records.filter((record) => record.section === `4.${item.n}`);
    const quote = linked.map((record) => record.quote).sort((a, b) => b.length - a.length)[0] ?? '';
    return { ...item, quote, count: linked.length };
  });
  const approvalTitles = new Map(approvalItems.map((item) => [`4.${item.n}`, item.title]));

  // Дерево оглавления для экрана «Реестр»: часть → пункт → подпункт. Ключ части — её идентификатор,
  // ключ пункта — «часть|номер». Узел пункта создаётся для каждой пары «часть + номер»; подпункт вложен
  // в пункт своей главы, поэтому запись с номером чужой главы лежит прямо в части.
  const outline = (() => {
    const nodes = new Map();
    const nodeOf = (part, section) => {
      const key = section ? `${part}|${section}` : part;
      if (!nodes.has(key)) nodes.set(key, { key, part, section, own: [], children: [] });
      return nodes.get(key);
    };
    for (const record of records) {
      const bits = record.section.split('.');
      const inChapter = /^\d+(\.\d+)+$/.test(record.section) && record.section.startsWith(`${config.chapter[record.part]}.`);
      let parent = nodeOf(record.part, '');
      // Номера от пункта второго уровня до номера записи: 1.3.4.1 → 1.3, 1.3.4, 1.3.4.1.
      for (const section of inChapter ? bits.slice(1).map((_, i) => bits.slice(0, i + 2).join('.')) : [record.section]) {
        const node = nodeOf(record.part, section);
        if (!parent.children.includes(node)) parent.children.push(node);
        parent = node;
      }
      parent.own.push(record);
    }

    const missingTitle = (node) => {
      fail(`Ревизия ${revision.n}, оглавление: нет названия у узла ${node.key} (${node.own.length} записей) — добавьте его в outlineTitles конфигурации.`);
    };
    const titleOf = (node) => {
      if (config.outlineTitles[node.key]) return config.outlineTitles[node.key];
      // В Разделе 4, Разделе 5 и Главе 4 у записей пункта общее название: узлы различают пункт чек-листа и формулировка записи.
      if (node.part === 'R4') return approvalTitles.get(node.section) ?? missingTitle(node);
      if (node.part === 'R5' || node.part === 'R3-4' || (node.own.length === 1 && !node.own[0].title)) return node.own[0].short;
      return node.own[0]?.title || missingTitle(node);
    };
    const pageOf = (node) => Math.min(node.own[0]?.page ?? Infinity, ...node.children.map(pageOf));
    const digitsOf = (section) => (/^\d+(\.\d+)*$/.test(section) ? section.split('.').map(Number) : null);
    const byNumber = (a, b) => {
      const x = digitsOf(a.section);
      const y = digitsOf(b.section);
      // Узлы без номера («Общие требования») — первыми.
      if (!x || !y) return Number(Boolean(x)) - Number(Boolean(y)) || a.section.localeCompare(b.section);
      return x.reduce((diff, value, i) => diff || value - (y[i] ?? 0), 0) || y.length - x.length;
    };
    const toNode = (node, num, title) => ({
      key: node.key,
      num,
      title,
      page: pageOf(node),
      children: node.children.sort(byNumber).map((child) => toNode(child, /^\d/.test(child.section) ? child.section : '', titleOf(child))),
    });
    return revision.parts.map((part) => {
      const { short, topic } = splitPartName(part);
      return toNode(nodeOf(part.id, ''), short, topic);
    });
  })();

  // Картинки ТЗ: вырезки ревизии встраиваются data URL; перечень — sheet.json, привязки к записям —
  // figures у orig.json. Пустой sheet.json означает ревизию без структуры листа (картинок нет).
  const figuresInfo = (() => {
    const sheetPath = resolve(dir, 'sheet.json');
    if (!existsSync(sheetPath)) return { figures: [], withFigures: 0, sourceKb: 0, embeddedKb: 0 };
    const sheet = readJson(sheetPath, label('sheet.json'));
    if (!Array.isArray(sheet.figures)) fail(`Ревизия ${revision.n}: sheet.json — нет перечня figures`);
    const figureById = new Map(sheet.figures.map((figure) => [figure.id, figure]));
    let sourceBytes = 0;
    const figures = sheet.figures.map((figure) => {
      const path = resolve(dir, figure.file);
      if (!existsSync(path)) fail(`Ревизия ${revision.n}: нет вырезки ${figure.file} (картинка ${figure.id})`);
      const bytes = readFileSync(path);
      sourceBytes += bytes.length;
      return { id: figure.id, page: figure.page, share: figure.share, src: `data:image/webp;base64,${bytes.toString('base64')}` };
    });
    if (!Array.isArray(orig.figures) || orig.figures.length !== records.length) {
      fail(`Ревизия ${revision.n}: figures в orig.json — ${orig.figures?.length ?? '?'} при ${records.length} записях — пересоберите реестр: node tz-demo/tools/build-registry.mjs ${revision.n}`);
    }
    const used = new Set();
    for (const list of orig.figures) {
      for (const entry of list) {
        if (!figureById.has(entry.id)) fail(`Ревизия ${revision.n}: у записи названа картинка ${entry.id}, которой нет в перечне sheet.json`);
        used.add(entry.id);
      }
    }
    const unbound = sheet.figures.filter((figure) => !used.has(figure.id)).map((figure) => figure.id);
    if (unbound.length) fail(`Ревизия ${revision.n}: картинки ${unbound.join(', ')} не привязаны ни к одной записи`);
    const embeddedKb = figures.reduce((sum, figure) => sum + figure.src.length, 0) / 1024;
    return { figures, withFigures: orig.figures.filter((list) => list.length).length, sourceKb: sourceBytes / 1024, embeddedKb };
  })();

  return {
    n: revision.n,
    parts: revision.parts.map((part) => ({ id: part.id, name: part.name, ...splitPartName(part) })),
    outline,
    records,
    orig,
    figures: figuresInfo.figures,
    approvals: { note: approvalsFile.note ?? '', items: approvalItems },
    facts: { missing: missingFacts, unknown: unknownFacts, bad: badVerdicts, figures: figuresInfo },
  };
}

// Ревизии встраиваются в порядке манифеста: от ранней к поздней; последняя — текущая.
const revisions = manifest.map((item) => buildRevision(loadRevision(item.n)));
const current = revisions.at(-1);
const { records, outline, approvals } = current;
const countNodes = (list) => list.reduce((sum, node) => sum + 1 + countNodes(node.children), 0);

const template = readFileSync(TEMPLATE, 'utf8');
if (!template.includes(MARKER)) {
  fail(`В src/index.html нет маркера ${MARKER}.`);
}
const payload = { tzRevisions: manifest, revisions, buildings };
const json = JSON.stringify(payload).replace(/</g, '\\u003c');
writeFileSync(OUTPUT, template.replace(MARKER, () => `const DATA = ${json};`));
const configuredIds = [...readTasks().tasks.keys()];
const storedResults = loadStructuredResults(resolve(DEMO, 'data', 'revisions', String(manifest.at(-1).n), 'structured-results.json'));

// Дата и время последней проверки: новый результат несёт checkedAt; у старых записей время берётся
// из сохранённого анализа той же записи (data/analyses.json, пишется сервером демо при завершении задания).
const analyses = existsSync(ANALYSES_PATH) ? readJson(ANALYSES_PATH, 'analyses.json') : {};
if (analyses === null || typeof analyses !== 'object' || Array.isArray(analyses)) fail('analyses.json: ожидался объект «id → анализ»');
const checkedAtOf = (id) => {
  const doneAt = analyses[id]?.doneAt;
  return typeof doneAt === 'string' && Number.isFinite(Date.parse(doneAt)) ? doneAt : '';
};
const results = storedResults.map((result) => ({ ...result, checkedAt: result.checkedAt || checkedAtOf(result.id) }));

// Комплекты дома по домену для строки «Материалы» промпта страницы глав: «выпуск (100 л.), изм. 1 (56 л.)»;
// у домена из нескольких марок каждая начинается своей маркой — как в промпте рабочего демо.
function houseMaterials(house) {
  const byDomain = new Map();
  for (const section of house.sections) {
    if (!section.domain) continue;
    if (!byDomain.has(section.domain)) byDomain.set(section.domain, []);
    byDomain.get(section.domain).push({ mark: section.mark, files: section.files.map((file) => `${file.label} (${file.sheets} л.)`).join(', ') });
  }
  return Object.fromEntries([...byDomain].map(([domain, sections]) => [domain, sections.length > 1
    ? sections.map((section) => `${section.mark}: ${section.files}`).join('; ')
    : sections[0].files]));
}
// Дом результата проверки: прогон, чьи проверки ссылаются на запись реестра; дом назван
// каталогом прогона — «2026-12-05-7.3-first-batch». Результат без прогона принадлежит
// единственному дому данных; при нескольких домах такой результат — ошибка данных.
function resultsWithHouse(results, reportInputs, houses) {
  const houseByRecord = new Map();
  for (const input of reportInputs) {
    const house = /^\d{4}-\d{2}-\d{2}-(\d+(?:\.\d+)*)-/.exec(input.directory)?.[1];
    if (!house) continue;
    for (const check of input.data.checks ?? []) {
      for (const item of check.registry ?? []) {
        if (typeof item?.id === 'string') houseByRecord.set(item.id, house);
      }
    }
  }
  const known = new Set(houses.map((house) => house.house));
  return results.map((result) => {
    const house = houseByRecord.get(result.id) ?? (houses.length === 1 ? houses[0].house : '');
    if (!house) fail(`Результат проверки «${result.id}» не привязан к дому: добавьте прогон этого дома в runs/ или оставьте один дом в buildings.json`);
    if (!known.has(house)) fail(`Результат проверки «${result.id}» привязан к дому «${house}», которого нет в buildings.json`);
    return { ...result, house };
  });
}
// Кварталы и дома страницы глав: из них выбирается объект проверки в шапке, у каждого дома
// своя подпись квартала и свои комплекты по домену.
const houses = buildings.flatMap((quarter) => quarter.houses.map((house) => ({
  quarter: quarter.name,
  short: quarter.short ?? quarter.name,
  house: house.name,
  materials: houseMaterials(house),
})));
// Опубликованные отчёты по записям: поиск на сайте NW по идентификатору записи. Поиск по дереву
// отчётов идёт несколько секунд, поэтому запросы идут параллельно, а сайт может быть выключен —
// тогда остаётся PDF проверки прогона.
async function publishedReports(ids, quarter) {
  const nwUrl = process.env.TZ_DEMO_NW_URL ?? 'http://127.0.0.1:3081';
  const found = await Promise.all(ids.map(async (id) => {
    try {
      const response = await fetch(`${nwUrl}/plugins/reports/api/search?q=${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) return null;
      const body = await response.json();
      const items = Array.isArray(body?.items) ? body.items : [];
      const own = items.filter((item) => item?.kind === 'file' && typeof item.path === 'string' && typeof item.name === 'string'
        && (!quarter || item.path.includes(`/${quarter}/`)) && item.name.includes(id)
        && !/d/.test(item.name.slice(item.name.indexOf(id) + id.length, item.name.indexOf(id) + id.length + 1)));
      const newest = own.sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0))[0];
      return newest ? [id, { href: `/api/nw/report?path=${encodeURIComponent(newest.path)}`, name: newest.name, size: newest.size ?? 0 }] : null;
    } catch (error) {
      // Сайт NW недоступен или поиск ничего не нашёл: остаётся PDF проверки прогона.
      void error;
      return null;
    }
  }));
  return new Map(found.filter(Boolean));
}

let structuredDocument;
let reportsDocument;
let uploadsDocument;
let uploadsSeedData;
let reportInputs;
try {
  reportInputs = visibleRuns(collectReports());
  const recordReports = Object.fromEntries(recordCheckPdfs(reportInputs));
  // Опубликованный отчёт записи важнее PDF прогона: агент собрал его по задаче и положил в панель «Отчёты».
  for (const [id, published] of await publishedReports(Object.keys(recordReports), buildings[0].name)) {
    recordReports[id] = { ...recordReports[id], ...published };
  }
  structuredDocument = structuredHtml(readFileSync(STRUCTURED_TEMPLATE, 'utf8'), current, manifest.at(-1), {
    configuredIds, results: resultsWithHouse(results, reportInputs, houses),
    houses,
    recordReports,
    lastChecks: Object.fromEntries(lastCheckDates(reportInputs)),
  });
  const partTopics = new Map(current.parts.map((part) => [part.id, part.topic]));
  const registry = records.map(({ id, cls, severity, domain, section, page, part, partName }) => ({
    id, cls, severity, domain, section, page, part, topic: partTopics.get(part) ?? partName,
  }));
  reportsDocument = reportsHtml(readFileSync(REPORTS_TEMPLATE, 'utf8'), reportInputs, { registry, configuredIds, buildings });
  uploadsSeedData = uploadsSeed({
    manifest, buildings, drawingsDir: resolve(RAW_DOCS, 'drawings'), tzDir: resolve(RAW_DOCS, 'TZ'),
    registryPath: resolve(RAW_DOCS, UPLOADS_REGISTRY),
  });
  uploadsDocument = uploadsHtml(readFileSync(UPLOADS_TEMPLATE, 'utf8'), uploadsSeedData);
} catch (error) {
  fail(error.message);
}
// Штампы сборки и последнего анализа: вкладки показывают их в шапке и по опросу /api/page-state
// перезагружаются сами, когда надзорник пересобрал страницы с новыми данными.
const buildStamp = new Date().toISOString();
let lastAnalysis = null;
const lastAnalysisFile = resolve(DEMO, 'data', 'last-analysis.json');
if (existsSync(lastAnalysisFile)) {
  try {
    const parsed = JSON.parse(readFileSync(lastAnalysisFile, 'utf8'));
    if (typeof parsed?.recordId === 'string' && parsed.recordId.trim() && typeof parsed?.doneAt === 'string' && parsed.doneAt.trim()) {
      lastAnalysis = { recordId: parsed.recordId, doneAt: parsed.doneAt };
    } else {
      console.warn('last-analysis.json: нет recordId или doneAt — метка последнего анализа не встроена');
    }
  } catch (error) {
    console.warn(`last-analysis.json не читается как JSON — метка последнего анализа не встроена: ${error.message}`);
  }
}
const metaValues = {
  __BUILD_TIME__: buildStamp,
  __LAST_ANALYSIS_RECORD__: lastAnalysis?.recordId ?? '',
  __LAST_ANALYSIS_AT__: lastAnalysis?.doneAt ?? '',
};
const withStamps = (document) => Object.entries(metaValues).reduce((html, [marker, value]) => html.replace(marker, () => value), document);
structuredDocument = withStamps(structuredDocument);
reportsDocument = withStamps(reportsDocument);
writeFileSync(STRUCTURED_OUTPUT, structuredDocument);
writeFileSync(REPORTS_OUTPUT, reportsDocument);
writeFileSync(UPLOADS_OUTPUT, uploadsDocument);

const plural = (n, one, few, many) => {
  const m10 = n % 10;
  const m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
};
const byDemo = records.filter((r) => r.demo).reduce((acc, r) => ({ ...acc, [r.demo.verdict]: (acc[r.demo.verdict] ?? 0) + 1 }), {});
console.log(`Реестр: ${records.length} записей; демо-результаты: ${records.filter((r) => r.demo).length} (соответствует ${byDemo.pass ?? 0}, отклонений ${byDemo.fail ?? 0}, неприменимо ${byDemo.na ?? 0})`);
console.log(`Без результата из классов A–C: ${current.facts.missing}; лишних id в результатах: ${current.facts.unknown}; неверных вердиктов: ${current.facts.bad}`);
console.log(`Оглавление: ${countNodes(outline)} узлов — ${outline.length} частей и ${countNodes(outline) - outline.length} пунктов`);
console.log(`Согласования: ${approvals.items.length} пунктов; без записей в реестре: ${approvals.items.filter((item) => !item.count).map((item) => item.n).join(', ') || 'нет'}`);
const figuresInfo = current.facts.figures;
console.log(`Картинки ТЗ: ${figuresInfo.figures.length}, ${figuresInfo.sourceKb.toFixed(0)} КБ → в странице ${figuresInfo.embeddedKb.toFixed(0)} КБ; записи с картинками: ${figuresInfo.withFigures}`);
const latest = manifest.at(-1);
const withRev = records.filter((record) => record.rev === latest.n).length;
console.log(`Ревизии ТЗ: ${manifest.length}; текущая — ревизия ${latest.n} от ${latest.date}, ${latest.pages} ${plural(latest.pages, 'страница', 'страницы', 'страниц')}; записи с rev ${latest.n}: ${withRev}`);
// Итог по единственному дому файла: состав комплекта и обеспеченность машинными проверками.
const house = buildings[0].houses[0];
const houseDomains = new Set(house.sections.filter((section) => section.domain).map((section) => section.domain));
const machineRecords = records.filter((record) => ['A', 'B', 'C'].includes(record.cls));
const providedChecks = machineRecords.filter((record) => houseDomains.has(record.domain)).length;
const houseFiles = house.sections.reduce((sum, section) => sum + section.files.length, 0);
const houseSheets = house.sections.reduce((sum, section) => sum + section.files.reduce((pages, file) => pages + file.sheets, 0), 0);
console.log(`${buildings[0].name} → ${house.name} — ${house.sections.length} ${plural(house.sections.length, 'раздел', 'раздела', 'разделов')}, ${houseFiles} ${plural(houseFiles, 'файл', 'файла', 'файлов')}, ${houseSheets} ${plural(houseSheets, 'страница', 'страницы', 'страниц')}; обеспечено ${providedChecks} машинных проверок из ${machineRecords.length}, без комплектов ${machineRecords.length - providedChecks}`);
console.log(`Собрано: ${OUTPUT} (${(readFileSync(OUTPUT).length / 1024).toFixed(0)} КБ)`);
const structuredChapters = current.parts.filter((part) => /^Глава \d+$/.test(part.short));
const structuredCounts = structuredChapters.map((part) => `${part.short}: ${current.records.filter((record) => record.part === part.id).length}`).join(', ');
console.log(`Структурированное ТЗ: ${structuredChapters.length} ${plural(structuredChapters.length, 'глава', 'главы', 'глав')}; записей по главам — ${structuredCounts}; настроено ${configuredIds.length}; подтверждённых результатов ${results.length}; ${STRUCTURED_OUTPUT} (${(readFileSync(STRUCTURED_OUTPUT).length / 1024).toFixed(0)} КБ)`);
const reportFiles = reportInputs.flatMap((input) => Object.values(reportOutputFiles(input.data, input.directory)).map((name) => ({ input, name })));
const reportReady = reportFiles.filter(({ input, name }) => Object.hasOwn(input.files, name)).length;
const reportChecks = reportInputs.reduce((sum, input) => sum + input.data.checks.length, 0);
const reportChecksReady = reportInputs.reduce((sum, input) => sum + input.data.checks.filter((check) => Object.hasOwn(input.checkReports ?? {}, check.id)).length, 0);
console.log(`Отчёты: ${reportInputs.length} ${plural(reportInputs.length, 'прогон', 'прогона', 'прогонов')}, ${reportReady} готовых PDF, отсутствуют ${reportFiles.length - reportReady}; проверок ${reportChecks}, PDF проверок ${reportChecksReady}; ${REPORTS_OUTPUT} (${(readFileSync(REPORTS_OUTPUT).length / 1024).toFixed(0)} КБ)`);
const uploadHouses = uploadsSeedData.quarters.flatMap((quarter) => quarter.houses);
const uploadFiles = uploadHouses.reduce((sum, house) => sum + house.sections.reduce((count, section) => count + section.files.length, 0), 0);
console.log(`Загрузка документов: ${uploadsSeedData.quarters.length} ${plural(uploadsSeedData.quarters.length, 'квартал', 'квартала', 'кварталов')}, ${uploadHouses.length} ${plural(uploadHouses.length, 'дом', 'дома', 'домов')}, ${uploadFiles} ${plural(uploadFiles, 'файл', 'файла', 'файлов')}; ${UPLOADS_OUTPUT} (${(readFileSync(UPLOADS_OUTPUT).length / 1024).toFixed(0)} КБ)`);
if (uploadsSeedData.unlisted.length) {
  console.warn(`Загрузка документов: PDF без записи в buildings.json на странице не показаны: ${uploadsSeedData.unlisted.join(', ')}`);
}
