#!/usr/bin/env node
// Собирает реестр из data/raw: проверяет цитаты по тексту ТЗ, отбраковывает ошибки, ставит страницы и ID.
// Результат: tz-demo/data/registry.json и tz-demo/data/orig.json — фрагменты исходного текста для кнопки
// «Посмотреть оригинал». Использование: node tz-demo/tools/build-registry.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CLASSES, PARTS, ROOT, loadSource, loadTitles, normalize, validateFile } from './lib.mjs';

const DEMO = resolve(ROOT, 'tz-demo');
const OUTPUT = resolve(DEMO, 'data', 'registry.json');
const METHOD = Object.freeze({ A: 'formula', B: 'model_query', C: 'doc_presence', D: 'process', E: 'manual' });
const PART_SHORT = Object.freeze({ R1: 'Р1', R2: 'Р2', 'R3-1': 'Гл. 1', 'R3-2': 'Гл. 2', 'R3-3': 'Гл. 3', 'R3-4': 'Гл. 4', R4: 'Р4', R5: 'Р5' });
const countBy = (list, keyOf) => list.reduce((acc, item) => {
  const key = keyOf(item);
  acc[key] = (acc[key] ?? 0) + 1;
  return acc;
}, {});

const source = loadSource();
const titles = loadTitles();

// Названия пунктов Разделов 1 и 2: в оглавлении их нет, они есть только в теле ТЗ.
const R1_TITLES = Object.freeze({
  '1.1': 'Основания для проектирования',
  '1.2': 'Стадийность проектирования с выделением этапов строительства',
  '1.3': 'Класс сложности. Уровень ответственности',
  '1.4': 'Категория комфортности по шуму',
  '1.5': 'Дополнительные требования',
});
const R2_TITLES = Object.freeze({
  '2.2': 'Площадь жилого здания',
  '2.3': 'Тип и этажность объекта. Количество и типы секций',
  '2.4': 'Требования к Госстройэкспертизе',
  '2.5': 'Перечень работ и услуг, поручаемых заказчиком проектной организации-исполнителю',
  '2.6': 'Требования к альбому архитектурно-планировочных решений и к ПД стадии «А»',
  '2.7': 'Требования к проектной документации стадии «С»',
  '2.8': 'Требования к оформлению внесения изменений в ПД',
});
// Номер пункта не уникален в ТЗ: 1.1 есть и в Разделе 1, и в Главе 1, а 2.3 — в Разделе 2 и в Главе 2.
const pageRanges = (section) => {
  const toc = titles.get(section);
  if (R1_TITLES[section]) return [[6, 6], ...(toc ? [[toc.page, toc.page]] : [])];
  if (R2_TITLES[section]) return [[7, 11], ...(toc ? [[toc.page, toc.page]] : [])];
  if (toc) return [[toc.page, toc.page]];
  if (/^(4\.|Г4\.)/.test(section)) return [[51, 52]];
  if (/^5\./.test(section)) return [[52, 52]];
  if (section === 'ГЛ2') return [[32, 32]];
  if (section === 'ГЛ3') return [[33, 34]];
  return [];
};
const distanceToRanges = (page, ranges) => Math.min(...ranges.map(([from, to]) => (page < from ? from - page : page > to ? page - to : 0)));
const titleOf = (section, part) => {
  if (part === 'R1') return R1_TITLES[section] ?? '';
  if (part === 'R2') return R2_TITLES[section] ?? '';
  if (section.startsWith('4.')) return 'Чек-лист согласований с Заказчиком';
  if (section === 'ГЛ2') return 'Конструктивные решения. Общие требования';
  if (section === 'ГЛ3') return 'Инженерные системы. Общие требования';
  if (section.startsWith('5.')) return 'Частые ошибки';
  if (section.startsWith('Г4.')) return 'Эксплуатационно-технический паспорт';
  return titles.get(section)?.title ?? '';
};

// 1. Прочитать части, отбраковать записи с ошибками, убрать повторы.
const rawDir = resolve(DEMO, 'data', 'raw');
const files = readdirSync(rawDir).filter((name) => /^part-\d+[a-z]?\.json$/.test(name)).sort();
if (!files.length) {
  console.error('В tz-demo/data/raw нет файлов part-*.json.');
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
  .map(({ rec }) => {
    const found = source.locateAll(rec.quote);
    const ranges = pageRanges(rec.section);
    const place = found.length > 1 && ranges.length
      ? found.reduce((best, candidate) => (distanceToRanges(candidate.page, ranges) < distanceToRanges(best.page, ranges) ? candidate : best))
      : found[0];
    return { rec, offset: place.offset, line: place.line, part: place.part, page: place.page };
  })
  .sort((a, b) => a.offset - b.offset || a.rec.section.localeCompare(b.rec.section, 'ru'));

const records = placed.map(({ rec, part, page }, i) => ({
  id: `ТЗ5-${String(i + 1).padStart(4, '0')}`,
  section: rec.section,
  title: titleOf(rec.section, part),
  part,
  partName: PARTS.find((p) => p.id === part).name,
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
const origPath = resolve(DEMO, 'data', 'orig.json');
writeFileSync(OUTPUT, `${JSON.stringify(records, null, 1)}\n`);
writeFileSync(origPath, `${JSON.stringify({ blocks: origBlocks, keys: origKeys }, null, 1)}\n`);

// 3. Отчёт.
const byClass = countBy(records, (r) => r.cls);
const byPart = countBy(records, (r) => r.part);
const byDomain = countBy(records, (r) => r.domain);
console.log(`Реестр: ${records.length} записей из ${files.length} файлов; отклонено ${dropped.length}; предупреждений по числам ${warnings.length}`);
console.log(`Файлы: ${files.map((name) => `${name} (${candidates.filter((c) => c.file === name).length})`).join(', ')}`);
console.log(`Классы: ${CLASSES.map((cls) => `${cls} ${byClass[cls] ?? 0}`).join(' · ')}`);
for (const part of PARTS) console.log(`  ${PART_SHORT[part.id]} (${part.id}): ${byPart[part.id] ?? 0}`);
console.log(`Разделы проекта: ${Object.entries(byDomain).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
for (const item of dropped) console.log(`  ОТКЛОНЕНО ${item.file} №${item.n}: ${item.errors.join('; ')} | «${String(item.quote).slice(0, 70)}»`);
for (const item of warnings) console.log(`  ЧИСЛО ${item.file} №${item.n} (${item.section}): ${item.text} | rule: ${item.rule} | цитата: «${item.quote.slice(0, 110)}»`);
console.log(`Записано: ${OUTPUT}`);
console.log(`Оригинал: блоков ${origBlocks.length} (${(origBlocks.join('').length / 1024).toFixed(0)} КБ) → ${origPath}`);
