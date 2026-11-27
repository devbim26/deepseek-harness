// Общие функции для реестра требований ТЗ: исходный текст, страницы, нормализация и проверка записей.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, '..', '..');
export const TEXT_PATH = resolve(ROOT, 'NW_documents_raw', 'TZ', 'tz_full_text.txt');

// Строки исходного текста, в которых лежит содержательная часть ТЗ (страницы 6–52, до приложений).
export const BODY = Object.freeze({ first: 181, last: 1860 });
const FIRST_PAGE = 6;
const LAST_PAGE = 52;

export const DOMAINS = Object.freeze(['АР', 'КР', 'ОВ', 'ВК', 'ЭОМ', 'СС', 'АППЗ', 'ГО', 'Общие', 'Эксплуатация']);
export const CLASSES = Object.freeze(['A', 'B', 'C', 'D', 'E']);
export const SEVERITIES = Object.freeze(['blocking', 'recommended', 'approval']);
export const PARTS = Object.freeze([
  { id: 'R1', name: 'Раздел 1 «Общие данные»', from: 181 },
  { id: 'R2', name: 'Раздел 2 «ТЭП по объекту»', from: 217 },
  { id: 'R3-1', name: 'Глава 1. Архитектурные решения', from: 387 },
  { id: 'R3-2', name: 'Глава 2. Конструктивные решения', from: 1105 },
  { id: 'R3-3', name: 'Глава 3. Инженерные системы', from: 1153 },
  { id: 'R3-4', name: 'Глава 4. Эксплуатационно-технический паспорт', from: 1803 },
  { id: 'R4', name: 'Раздел 4 «Чек-лист согласований»', from: 1807 },
  { id: 'R5', name: 'Раздел 5 «Частые ошибки»', from: 1836 },
]);

/** Убирает различия OCR-слоя: регистр, ё, все пробелы и переносы строк, виды тире и кавычек. */
export function normalize(text) {
  return text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/["\u201c\u201d\u201e\u00ab\u00bb]/g, '"')
    .replace(/[\u00ad\ufeff]/g, '')
    .replace(/\s+/g, '');
}

// Сравнивает числа независимо от десятичного разделителя: «2,5» и «2.5» — одно число.
const withDotDecimals = (text) => text.replace(/(\d),(\d)/g, '$1.$2');

/** Читает исходный текст и строит службы поиска: позиция цитаты, страница, раздел ТЗ. */
export function loadSource() {
  const lines = readFileSync(TEXT_PATH, 'utf8').split(/\r?\n/);
  const body = lines.slice(BODY.first - 1, BODY.last);

  // Номер страницы печатается отдельной строкой в конце страницы и строго возрастает.
  const pageEnds = [];
  let expected = FIRST_PAGE;
  body.forEach((line, i) => {
    if (line.trim() === String(expected)) {
      pageEnds.push({ line: BODY.first + i, page: expected });
      expected += 1;
    }
  });
  if (expected !== LAST_PAGE + 1) {
    throw new Error(`Не найдены все номера страниц: последнее ${expected - 1}, ожидалось ${LAST_PAGE}`);
  }

  const pageOf = (line) => {
    const end = pageEnds.find((e) => e.line >= line);
    return end ? end.page : LAST_PAGE;
  };

  const partOf = (line) => {
    let part = PARTS[0];
    for (const candidate of PARTS) if (line >= candidate.from) part = candidate;
    return part.id;
  };

  const norm = body.map(normalize);
  const starts = new Array(norm.length + 1);
  let total = 0;
  norm.forEach((text, i) => {
    starts[i] = total;
    total += text.length;
  });
  starts[norm.length] = total;
  const full = norm.join('');

  // Строка, на которой стоит позиция в нормализованном тексте.
  const lineAt = (at) => {
    let lo = 0;
    let hi = norm.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= at) lo = mid;
      else hi = mid - 1;
    }
    return BODY.first + lo;
  };

  // Блок исходного текста вокруг строки: от предыдущей пустой строки до следующей, в пределах тела ТЗ.
  // Так показывается «оригинал» записи — фрагмент документа, в котором стоит цитата.
  const blockOf = (line) => {
    let first = line;
    let last = line;
    while (first > BODY.first && lines[first - 2].trim()) first -= 1;
    while (last < BODY.last && lines[last].trim()) last += 1;
    return { first, last };
  };

  // Все вхождения цитаты в порядке следования: короткая цитата может повторяться в разных разделах ТЗ.
  const locateAll = (quote) => {
    const needle = normalize(quote);
    const found = [];
    if (!needle) return found;
    for (let at = full.indexOf(needle); at >= 0; at = full.indexOf(needle, at + needle.length)) {
      const line = lineAt(at);
      found.push({ line, page: pageOf(line), part: partOf(line), offset: at });
    }
    return found;
  };

  return { lines, pageOf, partOf, locateAll, blockOf };
}

// Номера и названия подразделов из оглавления ТЗ.
export function loadTitles() {
  const lines = readFileSync(TEXT_PATH, 'utf8').split(/\r?\n/).slice(0, 180);
  const titles = new Map();
  for (const line of lines) {
    const match = /^\s*(\d+(?:\.\d+)+)\s+(.*?)\s*\.{3,}\s*(\d+)\s*$/.exec(line);
    if (match) titles.set(match[1], { title: match[2].replace(/[.\s]+$/, ''), page: Number(match[3]) });
  }
  return titles;
}

const FIELDS = Object.freeze({
  section: 'номер подраздела ТЗ',
  domain: 'раздел проекта',
  cls: 'класс проверяемости',
  severity: 'критичность',
  approval: 'признак согласования',
  short: 'формулировка',
  rule: 'правило проверки',
  quote: 'цитата',
});

// Проверяет одну запись реестра: состав полей, допустимые значения, дословность цитаты, числа правила.
export function validateRecord(rec, source, seen) {
  const errors = [];
  const warnings = [];
  for (const [field, label] of Object.entries(FIELDS)) {
    if (field !== 'approval' && (typeof rec[field] !== 'string' || !rec[field].trim())) {
      errors.push(`не заполнено поле ${field} (${label})`);
    }
  }
  if (typeof rec.approval !== 'boolean') errors.push('поле approval должно быть true или false');
  if (errors.length) return { errors, warnings };

  if (!DOMAINS.includes(rec.domain)) errors.push(`недопустимый domain «${rec.domain}» (допустимо: ${DOMAINS.join(', ')})`);
  if (!CLASSES.includes(rec.cls)) errors.push(`недопустимый cls «${rec.cls}» (допустимо: A, B, C, D, E)`);
  if (!SEVERITIES.includes(rec.severity)) errors.push(`недопустимый severity «${rec.severity}» (допустимо: ${SEVERITIES.join(', ')})`);
  if (rec.short.length > 140) errors.push(`short длиннее 140 символов (${rec.short.length})`);
  if (rec.rule.length > 140) errors.push(`rule длиннее 140 символов (${rec.rule.length})`);
  if (rec.quote.length < 6) errors.push('цитата короче 6 символов');

  const place = source.locateAll(rec.quote)[0];
  if (!place) errors.push('цитата не найдена в тексте ТЗ дословно');

  const key = `${normalize(rec.quote)}|${normalize(rec.rule)}`;
  if (seen.has(key)) errors.push(`повтор записи №${seen.get(key)} (та же цитата и правило)`);
  else seen.set(key, seen.size + 1);

  // Числа из правила должны стоять в цитате: так ловятся искажённые пороги.
  const quoteNumbers = withDotDecimals(normalize(rec.quote)).match(/\d+(?:\.\d+)?/g) ?? [];
  for (const number of new Set(withDotDecimals(normalize(rec.rule)).match(/\d+(?:\.\d+)?/g) ?? [])) {
    if (!quoteNumbers.includes(number)) warnings.push(`число «${number}» из rule отсутствует в цитате`);
  }
  return { errors, warnings };
}

// Проверяет файл реестра целиком и возвращает записи с результатами проверки каждой.
export function validateFile(path, source) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    return { fatal: `файл не читается как JSON: ${error.message}`, records: [] };
  }
  if (!Array.isArray(raw)) return { fatal: 'JSON должен быть массивом записей', records: [] };
  const seen = new Map();
  // Запись можно задать массивом полей в порядке FIELDS — это короче, чем объект с ключами.
  const expand = (item) => (Array.isArray(item) ? Object.fromEntries(Object.keys(FIELDS).map((field, i) => [field, item[i]])) : item);
  const records = raw.map((item, i) => {
    const rec = expand(item);
    const result = rec && typeof rec === 'object' ? validateRecord(rec, source, seen) : { errors: ['запись не является объектом'], warnings: [] };
    return { n: i + 1, rec, ...result };
  });
  return { records };
}
