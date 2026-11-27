#!/usr/bin/env node
// Переносит записи реестра предыдущей ревизии в текст новой ревизии без участия человека: цитата каждой записи
// ищется в новом тексте; найденная в том же пункте уходит в разметку новой ревизии как «без изменений», найденная
// только в другом пункте — как «перенесено»; остальные перечисляются для разбора расхождений (review-changes.mjs).
//   node tz-demo/tools/carry-records.mjs <прежняя ревизия> <новая ревизия>
// Результат: data/revisions/<новая>/raw/part-00.json — перенесённые записи с прежними id и разметкой.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { carryRecords, loadRevision, loadSource, readRegistry } from './lib.mjs';

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const [from, to] = process.argv.slice(2);
if (!/^\d+$/.test(from ?? '') || !/^\d+$/.test(to ?? '')) fail('Использование: carry-records.mjs <прежняя ревизия> <новая ревизия>');
const prevRevision = loadRevision(Number(from));
const nextRevision = loadRevision(Number(to));
if (nextRevision.n <= prevRevision.n) fail(`Ревизия ${nextRevision.n} не новее ревизии ${prevRevision.n}`);
const prevRecords = readRegistry(prevRevision);
if (!prevRecords) fail(`Нет реестра ревизии ${prevRevision.n} — сначала соберите его: node tz-demo/tools/build-registry.mjs ${prevRevision.n}`);
const outputPath = resolve(nextRevision.dir, 'raw', 'part-00.json');
if (existsSync(outputPath)) fail(`${outputPath} уже есть. Перенос записывается один раз; правки новой ревизии вносятся в другие файлы part-*.json, повторный перенос — после удаления этого файла`);

const { carried, review } = carryRecords({
  prevRecords,
  prevSource: loadSource(prevRevision),
  prevRevision,
  nextSource: loadSource(nextRevision),
});
mkdirSync(resolve(nextRevision.dir, 'raw'), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify(carried.map((item) => item.record), null, 1)}\n`);
const same = carried.filter((item) => item.change === 'same').length;
console.log(`Перенос из ревизии ${prevRevision.n} в ревизию ${nextRevision.n}: без изменений ${same}; перенесено ${carried.length - same}; на разбор расхождений ${review.length}`);
console.log(`Записано: ${outputPath}`);
