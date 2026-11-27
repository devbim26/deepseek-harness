#!/usr/bin/env node
// Разбор расхождений новой ревизии ТЗ: страница, где по каждому пункту, в котором найдены не все цитаты прежнего
// реестра, прежние цитаты стоят рядом с новым текстом пункта. Для каждой цитаты — ближайшие строки нового текста
// и готовая запись разметки со связью (id): инженер выверяет цитату изменённой формулировки и переносит запись
// в свой файл part-*.json новой ревизии; новые требования размечает записями без id.
//   node tz-demo/tools/review-changes.mjs <прежняя ревизия> <новая ревизия> <страница.html>
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { carryRecords, loadRevision, loadSource, readRegistry, suggestLines } from './lib.mjs';

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const [from, to, output] = process.argv.slice(2);
if (!/^\d+$/.test(from ?? '') || !/^\d+$/.test(to ?? '') || !output) fail('Использование: review-changes.mjs <прежняя ревизия> <новая ревизия> <страница.html>');
const prevRevision = loadRevision(Number(from));
const nextRevision = loadRevision(Number(to));
if (nextRevision.n <= prevRevision.n) fail(`Ревизия ${nextRevision.n} не новее ревизии ${prevRevision.n}`);
const prevRecords = readRegistry(prevRevision);
if (!prevRecords) fail(`Нет реестра ревизии ${prevRevision.n} — сначала соберите его: node tz-demo/tools/build-registry.mjs ${prevRevision.n}`);
const nextSource = loadSource(nextRevision);
const { review } = carryRecords({ prevRecords, prevSource: loadSource(prevRevision), prevRevision, nextSource });

const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
// Строки нового текста пункта; пункта нет в новом тексте — строки части.
const rowsOf = (item) => {
  const range = nextSource.itemLines(item) ?? nextSource.partLines(item.part);
  return nextSource.lines.slice(range.first - 1, range.last).map((text, i) => ({ line: range.first + i, text }));
};
const partName = (id) => nextRevision.parts.find((part) => part.id === id)?.name ?? prevRevision.parts.find((part) => part.id === id)?.name ?? id;
const itemLabel = (item) => (item.section ? `п. ${item.section}` : 'вступление главы');
// Запись разметки с прежней разметкой и связью: id остаётся прежним, цитату заменяет инженер.
const rawRecord = (record, quote) => JSON.stringify({
  id: record.id, section: record.section, domain: record.domain, cls: record.cls, severity: record.severity,
  approval: record.approval, short: record.short, rule: record.rule, quote,
}, null, 1);

// Пункты разбора — в порядке прежнего реестра.
const groups = new Map();
for (const entry of review) {
  const key = `${entry.item.part}|${entry.item.section}`;
  const group = groups.get(key) ?? { item: entry.item, entries: [] };
  group.entries.push(entry);
  groups.set(key, group);
}
let suggested = 0;
const sections = [...groups.values()].map(({ item, entries }) => {
  const rows = rowsOf(item);
  const missing = nextSource.itemLines(item) === null;
  const articles = entries.map(({ record, found }) => {
    const suggestions = suggestLines(record.quote, rows);
    if (suggestions.length) suggested += 1;
    return `<article>
      <div class="head"><code>${esc(record.id)}</code> · класс ${esc(record.cls)} · ${esc(record.domain)} · стр. ${record.page}</div>
      <p class="quote">«${esc(record.quote)}»</p>
      ${found.length ? `<p class="note">Цитата найдена в других пунктах (${found.map(itemLabel).join(', ')}) — уточните, куда относится запись.</p>` : ''}
      <h4>Ближайшие строки нового текста</h4>
      ${suggestions.length
        ? `<ol>${suggestions.map((row) => `<li><b>${Math.round(row.score * 100)} %</b> · стр. текста ${row.line}: ${esc(row.text)}</li>`).join('')}</ol>`
        : '<p class="note">Похожих строк нет — требование исключено или переписано целиком.</p>'}
      <h4>Запись для разметки — выверьте цитату</h4>
<pre>${esc(rawRecord(record, suggestions[0]?.text ?? record.quote))}</pre>
    </article>`;
  }).join('\n');
  return `<section>
    <h2>${esc(partName(item.part))} · ${itemLabel(item)}</h2>
    ${missing ? '<p class="note">Пункта нет в новом тексте — показан текст части.</p>' : ''}
    <div class="columns">
      <div><h3>Прежние записи — ${entries.length}</h3>${articles}</div>
      <div><h3>Новый текст ${missing ? 'части' : 'пункта'}</h3>
<pre class="text">${rows.map((row) => `${String(row.line).padStart(5)}  ${esc(row.text)}`).join('\n')}</pre></div>
    </div>
  </section>`;
}).join('\n');
const outputPath = resolve(output);
mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>Разбор расхождений — ревизия ${prevRevision.n} → ревизия ${nextRevision.n}</title>
<style>
body { margin: 24px; font: 15px/1.5 "Segoe UI", Roboto, Arial, sans-serif; color: #0f1b2d; background: #f4f6f9; }
h1 { font-size: 22px; } h2 { margin-top: 32px; font-size: 19px; } h3 { font-size: 16px; } h4 { margin: 12px 0 4px; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; color: #66768c; }
section { background: #fff; border: 1px solid #dfe5ec; border-radius: 10px; padding: 16px 24px; margin-top: 16px; }
.columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 24px; }
article { border-top: 1px solid #dfe5ec; padding-top: 8px; margin-top: 8px; }
.head { color: #66768c; } .quote { font-weight: 600; } .note { font-size: 13px; color: #66768c; } li { margin-bottom: 4px; }
pre { margin: 0; padding: 12px; border-radius: 6px; background: #f4f6f9; font: 13px/1.55 Consolas, Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
</head>
<body>
<h1>Разбор расхождений: ревизия ${prevRevision.n} → ревизия ${nextRevision.n}</h1>
<p>Записей на разбор — ${review.length}, пунктов — ${groups.size}; связь предложена для ${suggested}. Запись с прежним id вносится в файл part-*.json новой ревизии с выверенной цитатой; требование, которого в ТЗ больше нет, не вносится.</p>
${sections}
</body>
</html>
`);
console.log(`Разбор расхождений ревизия ${prevRevision.n} → ревизия ${nextRevision.n}: записей ${review.length} в пунктах ${groups.size}; со сходством не ниже 0,5 — ${suggested}`);
console.log(`Страница: ${outputPath}`);
