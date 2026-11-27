#!/usr/bin/env node
// Внедряет реестр, дерево оглавления, фрагменты оригинала, данные здания, демонстрационные результаты и согласования в шаблон → автономный HTML-файл.
// Вход: data/registry.json и data/orig.json (build-registry.mjs), data/demo-facts.json (make-demo-facts.mjs), data/approvals.json, data/buildings.json.
// Использование: node tz-demo/tools/build.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DOMAINS, PARTS, ROOT } from './lib.mjs';

const DEMO = resolve(ROOT, 'tz-demo');
const TEMPLATE = resolve(DEMO, 'src', 'index.html');
const OUTPUT = resolve(DEMO, 'NW-ТЗ-автопроверка.html');
const MARKER = '/*__DATA__*/';
const VERDICTS = Object.freeze(['pass', 'fail', 'na']);
// Номер главы, к которой относятся пункты части: подпункт вкладывается в пункт только внутри своей главы.
const CHAPTER = Object.freeze({ R1: '1', R2: '2', 'R3-1': '1', 'R3-2': '2', 'R3-3': '3', 'R3-4': '4', R4: '4', R5: '5' });
// Названия узлов оглавления, которые нельзя взять из записей реестра: подпункты, которых нет в оглавлении ТЗ
// (по заголовкам в теле ТЗ), и пункты-заголовки без своих записей. Таблица — в проекте
// .agents/plans/2026-11-26-nw-tz-demo-registry-outline-design.md.
const OUTLINE_TITLES = Object.freeze({
  'R3-1|1.3': 'Требования к наружным ограждающим конструкциям',
  'R3-1|1.3.8.1': 'Кондиционеры',
  'R3-1|1.8': 'Внутренние элементы здания',
  'R3-1|1.8.4': 'Зашивки инженерных коммуникаций',
  'R3-1|1.9': 'Гаражи-стоянки встроенно-пристроенные',
  'R3-2|ГЛ2': 'Общие требования',
  'R3-3|ГЛ3': 'Общие требования',
  'R3-3|3.2.1': 'Размещение радиаторов',
  'R3-3|3.2.2': 'Оборудование системы отопления',
  'R3-3|3.2.3': 'Учет системы теплоснабжения',
  'R3-3|3.2.4': 'ИТП',
  'R3-3|3.3.1': 'Трубопроводы системы',
  'R3-3|3.3.2': 'Требования к полотенцесушителям',
  'R3-3|3.3.3': 'Требования к учету системы',
  'R3-3|3.3.4': 'Требование к размещению сантехнических приборов',
  'R3-3|3.3.5': 'Полив',
  'R3-3|3.3.6': 'Иные требования',
  'R3-3|3.4.1': 'Ливневая канализация',
  'R3-3|3.4.2': 'Хоз-бытовая канализация',
  'R3-3|3.4.3': 'Хоз-бытовая канализация встроенных помещений',
  'R3-3|3.6.1': 'Вентиляция жилой части',
  'R3-3|3.6.2': 'Вентиляция встроенных помещений',
  'R3-3|3.6.3': 'Вентиляция подземного этажа',
  'R3-3|3.7.1': 'Общие требования для квартир',
  'R3-3|3.7.2': 'Освещение и электротехническое оборудование',
  'R3-3|3.7.3': 'Освещение балконов и террас',
  'R3-3|3.7.4': 'Освещение на подземном этаже',
  'R3-3|3.7.5': 'Архитектурное освещение',
  'R3-3|3.7.6': 'Требования к электрощитовому оборудованию',
  'R3-3|3.7.7': 'Требования к АСКУЭ и учету электрической энергии',
  'R3-3|3.7.8': 'Электроснабжение встроенных помещений',
  'R3-3|3.7.9': 'Электроснабжение подвальных помещений',
  'R3-3|3.7.10': 'Иные требования по электроснабжению',
});

const readJson = (name, label) => {
  const path = resolve(DEMO, 'data', name);
  if (!existsSync(path)) {
    console.error(`${label}: нет файла ${path} — сначала запустите сборку реестра и генерацию результатов.`);
    process.exit(1);
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    console.error(`${label}: файл не читается как JSON — ${error.message}`);
    process.exit(1);
  }
};

const records = readJson('registry.json', 'registry.json');
const orig = readJson('orig.json', 'orig.json');
// Оригиналы выровнены с записями по порядку: keys[i] — блок исходного текста записи i.
if (orig.keys?.length !== records.length || !Array.isArray(orig.blocks)) {
  console.error(`orig.json: блоков ${orig.keys?.length ?? '?'} при ${records.length} записях реестра — пересоберите реестр: node tz-demo/tools/build-registry.mjs`);
  process.exit(1);
}
const factById = new Map(readJson('demo-facts.json', 'demo-facts.json').map((fact) => [fact.id, fact]));
const approvalsFile = readJson('approvals.json', 'approvals.json');

// Данные здания для «Обзора»: массив кварталов. Правила проверки — в проекте
// .agents/plans/2026-11-27-nw-tz-demo-overview-dashboard-design.md («Сборка страницы»).
const buildings = readJson('buildings.json', 'buildings.json');
const failBuilding = (message) => {
  console.error(`buildings.json: ${message}`);
  process.exit(1);
};
if (!Array.isArray(buildings) || !buildings.length) failBuilding('файл должен быть непустым массивом кварталов');
const quarterNames = new Set();
let houseTotal = 0;
let houseRecord = null;
for (const quarter of buildings) {
  if (typeof quarter?.name !== 'string' || !quarter.name.trim()) failBuilding('у квартала пустое name');
  if (quarterNames.has(quarter.name)) failBuilding(`имя квартала «${quarter.name}» повторяется`);
  quarterNames.add(quarter.name);
  if (!Array.isArray(quarter.houses) || !quarter.houses.length) failBuilding(`у квартала «${quarter.name}» пустой houses`);
  for (const house of quarter.houses) {
    houseTotal += 1;
    if (houseTotal > 1) failBuilding(`второй дом «${house?.name}» — результаты прогона в данных страницы общие, и он показал бы результаты дома «${houseRecord?.name}» под своим именем`);
    if (typeof house?.name !== 'string' || !house.name.trim()) failBuilding(`у дома в квартале «${quarter.name}» пустое name`);
    houseRecord = house;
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

// Демонстрационные результаты присоединяются к записям классов A–C по идентификатору.
let unknownFacts = 0;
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
for (const id of factById.keys()) if (!records.some((record) => record.id === id)) unknownFacts += 1;

// Пункты чек-листа Раздела 4: формулировка ТЗ берётся из самой длинной записи пункта в реестре.
const approvalItems = (approvalsFile.items ?? []).map((item) => {
  const linked = records.filter((record) => record.section === `4.${item.n}`);
  const quote = linked.map((record) => record.quote).sort((a, b) => b.length - a.length)[0] ?? '';
  return { ...item, quote, count: linked.length };
});
const approvalTitles = new Map(approvalItems.map((item) => [`4.${item.n}`, item.title]));

// Часть ТЗ в оглавлении: «Глава 1» или «Раздел 1» и название без них.
function splitPartName(part) {
  const match = /^(Раздел \d+|Глава \d+)[.\s]+(.+)$/.exec(part.name);
  if (!match) {
    console.error(`Оглавление: не разобрать название части «${part.name}».`);
    process.exit(1);
  }
  return { short: match[1], topic: match[2].replace(/^«|»$/g, '') };
}

// Дерево оглавления для экрана «Реестр»: часть → пункт → подпункт. Ключ части — её идентификатор,
// ключ пункта — «часть|номер». Узел пункта создаётся для каждой пары «часть + номер»; подпункт вложен
// в пункт своей главы, поэтому запись с номером чужой главы лежит прямо в части.
function buildOutline() {
  const nodes = new Map();
  const nodeOf = (part, section) => {
    const key = section ? `${part}|${section}` : part;
    if (!nodes.has(key)) nodes.set(key, { key, part, section, own: [], children: [] });
    return nodes.get(key);
  };
  for (const record of records) {
    const bits = record.section.split('.');
    const inChapter = /^\d+(\.\d+)+$/.test(record.section) && record.section.startsWith(`${CHAPTER[record.part]}.`);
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
    console.error(`Оглавление: нет названия у узла ${node.key} (${node.own.length} записей) — добавьте его в OUTLINE_TITLES.`);
    process.exit(1);
  };
  const titleOf = (node) => {
    if (OUTLINE_TITLES[node.key]) return OUTLINE_TITLES[node.key];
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
  return PARTS.map((part) => {
    const { short, topic } = splitPartName(part);
    return toNode(nodeOf(part.id, ''), short, topic);
  });
}

const outline = buildOutline();
const countNodes = (list) => list.reduce((sum, node) => sum + 1 + countNodes(node.children), 0);

const template = readFileSync(TEMPLATE, 'utf8');
if (!template.includes(MARKER)) {
  console.error(`В src/index.html нет маркера ${MARKER}.`);
  process.exit(1);
}
const payload = {
  // textPages — страницы основного текста с требованиями (6–52); остальные страницы занимают приложения.
  meta: { doc: 'ТЗ по жилым домам. Ревизия 5 от 06.08.2026', pages: 292, textPages: 47, appendices: 38 },
  parts: PARTS.map((part) => ({ id: part.id, name: part.name, ...splitPartName(part) })),
  outline,
  buildings,
  records,
  orig: { blocks: orig.blocks, keys: orig.keys },
  approvals: { note: approvalsFile.note ?? '', items: approvalItems },
};
const json = JSON.stringify(payload).replace(/</g, '\\u003c');
writeFileSync(OUTPUT, template.replace(MARKER, () => `const DATA = ${json};`));

const byDemo = records.filter((r) => r.demo).reduce((acc, r) => ({ ...acc, [r.demo.verdict]: (acc[r.demo.verdict] ?? 0) + 1 }), {});
console.log(`Реестр: ${records.length} записей; демо-результаты: ${records.filter((r) => r.demo).length} (соответствует ${byDemo.pass ?? 0}, отклонений ${byDemo.fail ?? 0}, неприменимо ${byDemo.na ?? 0})`);
console.log(`Без результата из классов A–C: ${missingFacts}; лишних id в результатах: ${unknownFacts}; неверных вердиктов: ${badVerdicts}`);
console.log(`Оглавление: ${countNodes(outline)} узлов — ${outline.length} частей и ${countNodes(outline) - outline.length} пунктов`);
console.log(`Согласования: ${approvalItems.length} пунктов; без записей в реестре: ${approvalItems.filter((item) => !item.count).map((item) => item.n).join(', ') || 'нет'}`);
// Итог по единственному дому файла: состав комплекта и обеспеченность машинными проверками.
const plural = (n, one, few, many) => {
  const m10 = n % 10;
  const m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
};
const house = buildings[0].houses[0];
const houseDomains = new Set(house.sections.filter((section) => section.domain).map((section) => section.domain));
const machineRecords = records.filter((record) => ['A', 'B', 'C'].includes(record.cls));
const providedChecks = machineRecords.filter((record) => houseDomains.has(record.domain)).length;
const houseFiles = house.sections.reduce((sum, section) => sum + section.files.length, 0);
const houseSheets = house.sections.reduce((sum, section) => sum + section.files.reduce((pages, file) => pages + file.sheets, 0), 0);
console.log(`${buildings[0].name} → ${house.name} — ${house.sections.length} ${plural(house.sections.length, 'раздел', 'раздела', 'разделов')}, ${houseFiles} ${plural(houseFiles, 'файл', 'файла', 'файлов')}, ${houseSheets} ${plural(houseSheets, 'страница', 'страницы', 'страниц')}; обеспечено ${providedChecks} машинных проверок из ${machineRecords.length}, без комплектов ${machineRecords.length - providedChecks}`);
console.log(`Собрано: ${OUTPUT} (${(readFileSync(OUTPUT).length / 1024).toFixed(0)} КБ)`);
