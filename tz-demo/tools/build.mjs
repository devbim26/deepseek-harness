#!/usr/bin/env node
// Внедряет реестр, демонстрационные результаты и согласования в шаблон → автономный HTML-файл.
// Вход: data/registry.json (build-registry.mjs), data/demo-facts.json (make-demo-facts.mjs), data/approvals.json.
// Использование: node tz-demo/tools/build.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PARTS, ROOT } from './lib.mjs';

const DEMO = resolve(ROOT, 'tz-demo');
const TEMPLATE = resolve(DEMO, 'src', 'index.html');
const OUTPUT = resolve(DEMO, 'NW-ТЗ-автопроверка.html');
const MARKER = '/*__DATA__*/';
const PART_SHORT = Object.freeze({ R1: 'Р1', R2: 'Р2', 'R3-1': 'Гл. 1', 'R3-2': 'Гл. 2', 'R3-3': 'Гл. 3', 'R3-4': 'Гл. 4', R4: 'Р4', R5: 'Р5' });
const VERDICTS = Object.freeze(['pass', 'fail', 'na']);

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
const factById = new Map(readJson('demo-facts.json', 'demo-facts.json').map((fact) => [fact.id, fact]));
const approvalsFile = readJson('approvals.json', 'approvals.json');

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

const template = readFileSync(TEMPLATE, 'utf8');
if (!template.includes(MARKER)) {
  console.error(`В src/index.html нет маркера ${MARKER}.`);
  process.exit(1);
}
const payload = {
  // textPages — страницы основного текста с требованиями (6–52); остальные страницы занимают приложения.
  meta: { doc: 'ТЗ по жилым домам. Ревизия 5 от 06.08.2026', pages: 292, textPages: 47, appendices: 38 },
  parts: PARTS.map((part) => ({ id: part.id, name: part.name, short: PART_SHORT[part.id] })),
  records,
  approvals: { note: approvalsFile.note ?? '', items: approvalItems },
};
const json = JSON.stringify(payload).replace(/</g, '\\u003c');
writeFileSync(OUTPUT, template.replace(MARKER, () => `const DATA = ${json};`));

const byDemo = records.filter((r) => r.demo).reduce((acc, r) => ({ ...acc, [r.demo.verdict]: (acc[r.demo.verdict] ?? 0) + 1 }), {});
console.log(`Реестр: ${records.length} записей; демо-результаты: ${records.filter((r) => r.demo).length} (соответствует ${byDemo.pass ?? 0}, отклонений ${byDemo.fail ?? 0}, неприменимо ${byDemo.na ?? 0})`);
console.log(`Без результата из классов A–C: ${missingFacts}; лишних id в результатах: ${unknownFacts}; неверных вердиктов: ${badVerdicts}`);
console.log(`Согласования: ${approvalItems.length} пунктов; без записей в реестре: ${approvalItems.filter((item) => !item.count).map((item) => item.n).join(', ') || 'нет'}`);
console.log(`Собрано: ${OUTPUT} (${(readFileSync(OUTPUT).length / 1024).toFixed(0)} КБ)`);
