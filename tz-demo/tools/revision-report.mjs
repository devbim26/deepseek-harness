#!/usr/bin/env node
// Отчёт об изменениях между реестрами двух ревизий ТЗ: число записей по видам изменений, частям ТЗ, разделам
// проекта и классам; списки перенесённых, изменённых, добавленных и исключённых записей. Отчёт не строится,
// если идентификатор новой ревизии повторяется или не назван прежней записью и номером новой ревизии.
//   node tz-demo/tools/revision-report.mjs <прежняя ревизия> <новая ревизия>
import { CHANGES, diffRevisions, loadRevision, readRegistry } from './lib.mjs';

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const [from, to] = process.argv.slice(2);
if (!/^\d+$/.test(from ?? '') || !/^\d+$/.test(to ?? '')) fail('Использование: revision-report.mjs <прежняя ревизия> <новая ревизия>');
const prevRevision = loadRevision(Number(from));
const nextRevision = loadRevision(Number(to));
if (nextRevision.n <= prevRevision.n) fail(`Ревизия ${nextRevision.n} не новее ревизии ${prevRevision.n}`);
const prevRecords = readRegistry(prevRevision);
const nextRecords = readRegistry(nextRevision);
for (const [revision, records] of [[prevRevision, prevRecords], [nextRevision, nextRecords]]) {
  if (!records) fail(`Нет реестра ревизии ${revision.n} — сначала соберите его: node tz-demo/tools/build-registry.mjs ${revision.n}`);
}
const repeated = nextRecords.map((record) => record.id).filter((id, i, all) => all.indexOf(id) !== i);
if (repeated.length) fail(`Ревизия ${nextRevision.n}: идентификатор повторяется: ${[...new Set(repeated)].join(', ')}`);
const foreign = nextRecords.find((record) => !prevRecords.some((prev) => prev.id === record.id) && !record.id.startsWith(`ТЗ${nextRevision.n}-`));
if (foreign) fail(`Ревизия ${nextRevision.n}: запись ${foreign.id} — не прежняя запись и не номер новой ревизии`);

const rows = diffRevisions(prevRecords, nextRecords, nextRevision.n);
const LABEL = { same: 'без изменений', moved: 'перенесено', changed: 'изменено', added: 'добавлено', removed: 'исключено' };
const LIST = { moved: 'Перенесены', changed: 'Изменены', added: 'Добавлены', removed: 'Исключены' };
const empty = () => Object.fromEntries(CHANGES.map((change) => [change, 0]));
// Число записей каждого вида изменения по группам: запись берётся в новой ревизии, исключённая — в прежней.
const tally = (keyOf) => {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row.next ?? row.prev);
    const counts = groups.get(key) ?? empty();
    counts[row.change] += 1;
    groups.set(key, counts);
  }
  return groups;
};
const line = (counts) => CHANGES.map((change) => `${LABEL[change]} ${counts[change]}`).join(' · ');
const partName = (id) => nextRevision.parts.find((part) => part.id === id)?.name ?? prevRevision.parts.find((part) => part.id === id)?.name ?? id;
const place = (record) => `п. ${record.section}, стр. ${record.page}`;

console.log(`Изменения ревизия ${prevRevision.n} → ревизия ${nextRevision.n}: записей ${prevRecords.length} → ${nextRecords.length}`);
console.log(`  ${line(tally(() => 'все').get('все'))}`);
console.log('По частям ТЗ:');
for (const [id, counts] of tally((record) => record.part)) console.log(`  ${partName(id)} (${id}): ${line(counts)}`);
console.log('По разделам проекта:');
for (const [domain, counts] of tally((record) => record.domain)) console.log(`  ${domain}: ${line(counts)}`);
console.log('По классам:');
for (const [cls, counts] of [...tally((record) => record.cls)].sort(([a], [b]) => a.localeCompare(b))) console.log(`  ${cls}: ${line(counts)}`);
for (const change of ['moved', 'changed', 'added', 'removed']) {
  const list = rows.filter((row) => row.change === change);
  console.log(`${LIST[change]} (${list.length}):`);
  for (const { prev, next } of list) {
    if (change === 'moved') console.log(`  ${prev.id}: ${place(prev)} → ${place(next)} · «${next.short}»`);
    else if (change === 'changed') console.log(`  ${next.id}: ${place(next)} · «${prev.quote}» → «${next.quote}»`);
    else if (change === 'added') console.log(`  ${next.id}: ${place(next)} · класс ${next.cls} · «${next.short}»`);
    else console.log(`  ${prev.id}: ${place(prev)} · «${prev.short}»`);
  }
}
