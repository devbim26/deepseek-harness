#!/usr/bin/env node
// Собирает реестр ревизии ТЗ из data/revisions/<ревизия>/raw: проверяет цитаты по тексту ТЗ, отбраковывает
// ошибки, ставит страницы и закрепляет идентификаторы. Результат — registry.json и orig.json (фрагменты
// исходного текста для кнопки «Посмотреть оригинал») в папке ревизии.
// Использование: node tz-demo/tools/build-registry.mjs [номер ревизии] — без номера собирается последняя в манифесте.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CLASSES, assignIds, currentRevision, loadRevision, loadSource, normalize, placeQuote, previousRevision, readRegistry, revOf, titleOf, validateFile } from './lib.mjs';

const arg = process.argv[2];
if (arg !== undefined && !/^\d+$/.test(arg)) {
  console.error('Использование: build-registry.mjs [номер ревизии]');
  process.exit(1);
}
const revision = loadRevision(arg === undefined ? currentRevision() : Number(arg));
const source = loadSource(revision);
const partById = new Map(revision.parts.map((part) => [part.id, part]));
const METHOD = Object.freeze({ A: 'formula', B: 'model_query', C: 'doc_presence', D: 'process', E: 'manual' });
const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const countBy = (list, keyOf) => list.reduce((acc, item) => {
  const key = keyOf(item);
  acc[key] = (acc[key] ?? 0) + 1;
  return acc;
}, {});

// 1. Прочитать части, отбраковать записи с ошибками, убрать повторы. Запись в виде объекта может нести id —
// связь с прежней записью реестра (изменённая формулировка, перенесённая запись).
const rawDir = resolve(revision.dir, 'raw');
if (!readdirSync(revision.dir).includes('raw')) {
  console.error(`В ${rawDir} нет разметки.`);
  process.exit(1);
}
const files = readdirSync(rawDir).filter((name) => /^part-\d+[a-z]?\.json$/.test(name)).sort();
if (!files.length) {
  console.error(`В ${rawDir} нет файлов part-*.json.`);
  process.exit(1);
}
const candidates = [];
const dropped = [];
const warnings = [];
const seen = new Set();
for (const name of files) {
  for (const row of validateFile(resolve(rawDir, name), source).records) {
    const rec = row.rec;
    if (!rec || typeof rec !== 'object') {
      dropped.push({ file: name, n: row.n, errors: row.errors, quote: '' });
      continue;
    }
    if (row.warnings.length) warnings.push({ file: name, n: row.n, text: row.warnings.join('; '), section: rec.section, rule: rec.rule, quote: rec.quote });
    const key = `${normalize(rec.quote ?? '')}|${normalize(rec.rule ?? '')}`;
    if (row.errors.length || seen.has(key)) {
      dropped.push({ file: name, n: row.n, errors: row.errors.length ? row.errors : ['повтор между файлами'], quote: rec.quote });
      continue;
    }
    seen.add(key);
    candidates.push({ rec, file: name });
  }
}

// 2. Порядок по документу. Повторяющуюся цитату относим к вхождению, ближайшему к ожидаемым страницам пункта.
const placed = candidates
  .map(({ rec, file }) => {
    const place = placeQuote(revision, source, rec.section, rec.quote);
    return { rec, file, offset: place.offset, line: place.line, part: place.part, page: place.page };
  })
  .sort((a, b) => a.offset - b.offset || a.rec.section.localeCompare(b.rec.section, 'ru'));

// 3. Идентификаторы: запись с прежним ключом сопоставления сохраняет id, новая получает следующий номер
// ревизии. Явный id в raw должен называть запись прежнего реестра или прежней сборки этой ревизии.
const ledger = readRegistry(revision) ?? [];
const previous = previousRevision(revision.n);
const prevRecords = previous ? readRegistry(previous) : null;
if (previous && !prevRecords) fail(`Нет реестра предыдущей ревизии ${previous.n} — сначала соберите его: node tz-demo/tools/build-registry.mjs ${previous.n}`);
const known = new Map([...(prevRecords ?? []), ...ledger].map((record) => [record.id, record]));
const linked = placed.filter(({ rec }) => rec.id);
const seenIds = new Map();
for (const { rec, file } of linked) {
  if (!known.has(rec.id)) fail(`${file}: связи с записью ${rec.id} нет — id в raw называет запись реестра ревизии ${previous?.n ?? revision.n}`);
  if (seenIds.has(rec.id)) fail(`${file}: id ${rec.id} указан у двух записей (первая — ${seenIds.get(rec.id)})`);
  seenIds.set(rec.id, file);
}
const { ids, fresh } = assignIds(revision.n, placed.map(({ rec }) => rec), ledger);
const repeated = ids.filter((id, i) => ids.indexOf(id) !== i);
if (repeated.length) fail(`Идентификатор повторяется у двух записей: ${[...new Set(repeated)].join(', ')} — проверьте id в raw`);

// 4. Записи: rev — ревизия последнего изменения формулировки, у записи с прежней цитатой она прежняя.
const records = placed.map(({ rec, part, page }, i) => ({
  id: ids[i],
  rev: revOf(rec, known.get(ids[i]), revision.n),
  section: rec.section,
  title: titleOf(revision, source, part, rec.section),
  part,
  partName: partById.get(part).name,
  page,
  domain: rec.domain,
  cls: rec.cls,
  method: METHOD[rec.cls],
  severity: rec.severity,
  approval: rec.approval,
  short: rec.short,
  rule: rec.rule,
  quote: rec.quote,
}));

// Фрагменты исходного текста для кнопки «Посмотреть оригинал»: блок документа вокруг выбранного вхождения
// цитаты. Записи одного пункта лежат в одном блоке, поэтому хранятся списком с индексом на запись; keys[i]
// относится к записи i реестра. Цитата обязана входить в свой блок целиком: иначе подсветка в странице
// промахнётся.
const origBlocks = [];
const origByRange = new Map();
const origKeys = placed.map(({ rec, line }) => {
  const { first, last } = source.blockOf(line);
  const range = `${first}:${last}`;
  if (!origByRange.has(range)) {
    origByRange.set(range, origBlocks.length);
    origBlocks.push(source.lines.slice(first - 1, last).join('\n'));
  }
  const block = origBlocks[origByRange.get(range)];
  if (!normalize(block).includes(normalize(rec.quote))) {
    console.error(`Оригинал: цитата не входит в блок строк ${first}–${last} — «${rec.quote.slice(0, 70)}»`);
    process.exit(1);
  }
  return origByRange.get(range);
});
writeFileSync(resolve(revision.dir, 'registry.json'), `${JSON.stringify(records, null, 1)}\n`);
writeFileSync(resolve(revision.dir, 'orig.json'), `${JSON.stringify({ blocks: origBlocks, keys: origKeys }, null, 1)}\n`);

// 5. Отчёт.
const byClass = countBy(records, (r) => r.cls);
const byPart = countBy(records, (r) => r.part);
const byDomain = countBy(records, (r) => r.domain);
// Изменённая формулировка — у записи с прежним id цитата отличается от известной записи реестра.
const reworded = records.filter((record, i) => {
  const before = known.get(record.id);
  return before && normalize(before.quote) !== normalize(placed[i].rec.quote);
}).length;
console.log(`Реестр: ${records.length} записей из ${files.length} файлов (ревизия ${revision.n}); отклонено ${dropped.length}; предупреждений по числам ${warnings.length}`);
console.log(`Идентификаторы: сохранено ${records.length - fresh}; новых ${fresh}; изменённых формулировок ${reworded}`);
console.log(`Файлы: ${files.map((name) => `${name} (${candidates.filter((c) => c.file === name).length})`).join(', ')}`);
console.log(`Классы: ${CLASSES.map((cls) => `${cls} ${byClass[cls] ?? 0}`).join(' · ')}`);
// Короткое имя части: «Р1» у разделов, «Гл. 1» у глав.
const partShort = (id) => (id.startsWith('R3-') ? `Гл. ${id.slice(3)}` : `Р${id.slice(1)}`);
for (const part of revision.parts) console.log(`  ${partShort(part.id)} (${part.id}): ${byPart[part.id] ?? 0}`);
console.log(`Разделы проекта: ${Object.entries(byDomain).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
for (const item of dropped) console.log(`  ОТКЛОНЕНО ${item.file} №${item.n}: ${item.errors.join('; ')} | «${String(item.quote).slice(0, 70)}»`);
for (const item of warnings) console.log(`  ЧИСЛО ${item.file} №${item.n} (${item.section}): ${item.text} | rule: ${item.rule} | цитата: «${item.quote.slice(0, 110)}»`);
console.log(`Записано: ${resolve(revision.dir, 'registry.json')}`);
console.log(`Оригинал: блоков ${origBlocks.length} (${(origBlocks.join('').length / 1024).toFixed(0)} КБ) → ${resolve(revision.dir, 'orig.json')}`);
