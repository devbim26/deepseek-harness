// Общие функции для реестра требований ТЗ: ревизии и их текст, страницы и пункты, нормализация, проверка
// записей, идентификаторы, сравнение ревизий и перенос записей.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, '..', '..');
export const DATA = resolve(ROOT, 'tz-demo', 'data');

export const DOMAINS = Object.freeze(['АР', 'КР', 'ОВ', 'ВК', 'ЭОМ', 'СС', 'АППЗ', 'ГО', 'Общие', 'Эксплуатация']);
export const CLASSES = Object.freeze(['A', 'B', 'C', 'D', 'E']);
export const SEVERITIES = Object.freeze(['blocking', 'recommended', 'approval']);

const readJsonFile = (path, label) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`${label}: файл не читается как JSON — ${error.message}`);
  }
};

// Манифест ревизий ТЗ: единственное место, где записаны номер, дата и объём документа.
export const MANIFEST_PATH = resolve(DATA, 'tz-revisions.json');

const isPositiveInt = (value) => Number.isInteger(value) && value > 0;
const isFilledText = (value) => typeof value === 'string' && value.trim().length > 0;
const isDateText = (value) => typeof value === 'string' && /^\d{2}\.\d{2}\.\d{4}$/.test(value.trim());

/** Читает манифест ревизий ТЗ и проверяет его по правилам 1–5 проекта «пакет проверок». */
export function loadManifest() {
  let raw;
  try {
    raw = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  } catch (error) {
    throw new Error(`Манифест ревизий ТЗ: файл не читается как JSON — ${error.message}`);
  }
  if (!Array.isArray(raw) || !raw.length) throw new Error('Манифест ревизий ТЗ: должен быть непустой массив ревизий');
  const revisions = [];
  for (const entry of raw) {
    const n = entry?.n;
    const at = `Ревизия ${n ?? '?'}`;
    if (!isPositiveInt(n)) throw new Error(`${at}: n — не целое положительное число`);
    const previous = revisions.at(-1);
    if (previous && n <= previous.n) throw new Error(`${at}: n — не больше номера предыдущей ревизии (${previous.n})`);
    if (!isFilledText(entry.name)) throw new Error(`${at}: name — пустая строка`);
    if (!isDateText(entry.date)) throw new Error(`${at}: date — не в виде ДД.ММ.ГГГГ`);
    for (const field of ['pages', 'firstTextPage', 'textPages', 'appendices']) {
      if (!isPositiveInt(entry[field])) throw new Error(`${at}: ${field} — не целое положительное число`);
    }
    if (entry.firstTextPage + entry.textPages - 1 > entry.pages) {
      throw new Error(`${at}: страницы основного текста выходят за пределы документа`);
    }
    revisions.push(entry);
  }
  return revisions;
}

const isPositive = (value) => Number.isInteger(value) && value > 0;
const isText = (value) => typeof value === 'string' && value.trim().length > 0;
const isRange = (value) => Array.isArray(value) && value.length === 2 && value.every(isPositive) && value[0] <= value[1];
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Проверяет конфигурацию текста ревизии; сообщение называет файл и поле.
function validateConfig(config, path) {
  const fail = (message) => {
    throw new Error(`${path}: ${message}`);
  };
  const expect = (ok, message) => {
    if (!ok) fail(message);
  };
  expect(isText(config?.text), 'text — не непустая строка');
  expect(existsSync(resolve(ROOT, config.text)), `нет текста ТЗ по пути ${config.text}`);
  for (const field of ['tocLines', 'column']) expect(isPositive(config?.[field]), `${field} — не целое положительное число`);
  expect(isPositive(config?.body?.first) && isPositive(config.body.last), 'body.first и body.last — не целые положительные числа');
  expect(config.body.first > config.tocLines && config.body.first <= config.body.last, 'body.first должен быть больше tocLines и не больше body.last');
  expect(Array.isArray(config?.parts) && config.parts.length > 0, 'parts — не непустой массив');
  const ids = new Set();
  (config.parts ?? []).forEach((part, i) => {
    const at = `parts[${i}]`;
    expect(isText(part?.id) && !ids.has(part.id), `${at}: id — не непустая уникальная строка`);
    ids.add(part?.id);
    expect(isText(part?.name), `${at}: name — не непустая строка`);
    expect(isPositive(part?.from) && (i ? part.from > config.parts[i - 1].from : part.from === config.body.first), `${at}: from — не номер строки начала части`);
    for (const field of ['intro', 'list']) expect(part[field] === undefined || isText(part[field]), `${at}: ${field} — не непустая строка`);
  });
  for (const field of ['nearPages', 'itemTitles', 'chapter']) {
    expect(isObject(config?.[field]), `${field} — не объект`);
    for (const id of Object.keys(config[field])) expect(ids.has(id), `${field}: часть «${id}» отсутствует в parts`);
  }
  for (const [id, ranges] of Object.entries(config?.nearPages ?? {})) expect(Array.isArray(ranges) && ranges.every(isRange), `nearPages.${id} — не массив диапазонов страниц`);
  for (const [id, titles] of Object.entries(config?.itemTitles ?? {})) {
    expect(isObject(titles), `itemTitles.${id} — не объект`);
    for (const [section, title] of Object.entries(titles)) expect(isText(title), `itemTitles.${id}.${section} — не непустая строка`);
  }
  for (const id of ids) expect(isText(config?.chapter?.[id]), `chapter: нет главы части «${id}»`);
  for (const [field, withRanges] of [['pageRanges', true], ['groupTitles', false]]) {
    expect(Array.isArray(config?.[field]), `${field} — не массив`);
    (config[field] ?? []).forEach((rule, i) => {
      const at = `${field}[${i}]`;
      expect(Array.isArray(rule?.prefixes) && rule.prefixes.length > 0 && rule.prefixes.every(isText), `${at}: prefixes — не непустой массив строк`);
      if (withRanges) expect(Array.isArray(rule?.ranges) && rule.ranges.length > 0 && rule.ranges.every(isRange), `${at}: ranges — не непустой массив диапазонов страниц`);
      else expect(isText(rule?.title), `${at}: title — не непустая строка`);
    });
  }
  expect(isObject(config?.outlineTitles), 'outlineTitles — не объект');
  for (const [key, title] of Object.entries(config?.outlineTitles ?? {})) {
    expect(key.includes('|') && ids.has(key.split('|')[0]), `outlineTitles: ключ «${key}» не вида «часть|пункт» с частью из parts`);
    expect(isText(title), `outlineTitles.${key} — не непустая строка`);
  }
}

/** Ревизия ТЗ по номеру: запись манифеста, конфигурация текста и папка данных data/revisions/<номер>. */
export function loadRevision(n) {
  const entry = loadManifest().find((item) => item.n === n);
  if (!entry) throw new Error(`В манифесте tz-revisions.json нет ревизии ${n}`);
  const dir = resolve(DATA, 'revisions', String(n));
  const path = resolve(dir, 'config.json');
  if (!existsSync(path)) throw new Error(`У ревизии ${n} нет конфигурации ${path}`);
  const config = readJsonFile(path, `Конфигурация ревизии ${n}`);
  validateConfig(config, path);
  return {
    n,
    entry,
    config,
    dir,
    parts: config.parts,
    firstPage: entry.firstTextPage,
    lastPage: entry.firstTextPage + entry.textPages - 1,
  };
}

/** Предыдущая ревизия в манифесте; null — ревизия первая. */
export function previousRevision(n) {
  const before = loadManifest().filter((item) => item.n < n);
  return before.length ? loadRevision(before.at(-1).n) : null;
}

/** Реестр ревизии из её папки данных; null — реестр ещё не собран. */
export function readRegistry(revision) {
  const path = resolve(revision.dir, 'registry.json');
  return existsSync(path) ? readJsonFile(path, `Реестр ревизии ${revision.n}`) : null;
}

/** Номер текущей ревизии — последней в манифесте. */
export const currentRevision = () => loadManifest().at(-1).n;

/** Читает текст ревизии построчно. */
export const readText = (revision) => readFileSync(resolve(ROOT, revision.config.text), 'utf8').split(/\r?\n/);

// Заголовок пункта стоит в начале строки (после перевода страницы) и начинается с номера без ведущих нулей;
// у двух заголовков номер напечатан с точкой («1.9. Гаражи-стоянки»).
const HEADING = /^\f?(\d+(?:\.\d+){1,3})\.?(?![\d.])\s/;
// Пункт-список: номер с точкой стоит первым в строке или после обрывка заголовка таблицы длиной до колонки.
const listPattern = (column) => new RegExp(String.raw`^\f?(?:\S.{0,${column - 3}}?)?\s*(\d{1,2})\.(?=\s*\S)`);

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

/**
 * Службы поиска по строкам текста ревизии: страница, часть и пункт строки, вхождения цитаты, оглавление.
 * Пункт — блок текста от заголовка с номером до следующего заголовка. Пункт-список части с list начинается
 * строкой с очередным номером списка; вступление главы (intro) — от начала части до первого заголовка в ней.
 */
export function indexSource(lines, revision) {
  const { body, tocLines, column } = revision.config;
  const { parts } = revision;
  const slice = lines.slice(body.first - 1, body.last);
  const partById = new Map(parts.map((part) => [part.id, part]));

  // Номер страницы печатается отдельной строкой в конце страницы и строго возрастает.
  const pageEnds = [];
  let expected = revision.firstPage;
  slice.forEach((line, i) => {
    if (line.trim() === String(expected)) {
      pageEnds.push({ line: body.first + i, page: expected });
      expected += 1;
    }
  });
  if (expected !== revision.lastPage + 1) {
    throw new Error(`Ревизия ${revision.n}: не найдены все номера страниц: последнее ${expected - 1}, ожидалось ${revision.lastPage}`);
  }

  const pageOf = (line) => {
    const end = pageEnds.find((e) => e.line >= line);
    return end ? end.page : revision.lastPage;
  };

  const partOf = (line) => {
    let part = parts[0];
    for (const candidate of parts) if (line >= candidate.from) part = candidate;
    return part.id;
  };
  const partEnd = (id) => {
    const index = parts.findIndex((part) => part.id === id);
    return index < parts.length - 1 ? parts[index + 1].from - 1 : body.last;
  };

  // Начала пунктов в порядке следования.
  const LIST_ITEM = listPattern(column);
  const starts = [];
  const listSeen = new Map();
  slice.forEach((line, i) => {
    const n = body.first + i;
    const part = partById.get(partOf(n));
    if (part.list) {
      const match = LIST_ITEM.exec(line);
      if (match && Number(match[1]) === (listSeen.get(part.id) ?? 0) + 1) {
        listSeen.set(part.id, Number(match[1]));
        starts.push({ line: n, part: part.id, section: `${part.list}${match[1]}` });
      }
      return;
    }
    const match = HEADING.exec(line);
    if (match && !/(^|\.)0\d/.test(match[1])) starts.push({ line: n, part: part.id, section: match[1] });
  });

  const sameItem = (a, b) => a.part === b.part && a.section === b.section;
  // Пункт строки: последний заголовок не выше строки; в части до первого заголовка — вступление главы.
  const itemOf = (line) => {
    let lo = 0;
    let hi = starts.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (starts[mid].line <= line) {
        found = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    const part = partOf(line);
    const start = starts[found];
    if (start && start.part === part) return { part, section: start.section };
    return { part, section: partById.get(part).intro ?? '' };
  };
  // Строки пункта в этом тексте: от заголовка до следующего другого заголовка; null — пункта нет.
  const itemLines = (item) => {
    const index = starts.findIndex((start) => sameItem(start, item));
    if (index >= 0) {
      let last = index;
      while (starts[last + 1] && sameItem(starts[last + 1], item)) last += 1;
      return { first: starts[index].line, last: (starts[last + 1]?.line ?? partEnd(item.part) + 1) - 1 };
    }
    const part = partById.get(item.part);
    if (!part || part.intro !== item.section) return null;
    const firstStart = starts.find((start) => start.part === item.part);
    return { first: part.from, last: firstStart ? firstStart.line - 1 : partEnd(item.part) };
  };
  // Строки части в этом тексте.
  const partLines = (id) => ({ first: partById.get(id).from, last: partEnd(id) });

  // Номера и названия подразделов из оглавления ТЗ.
  const titles = new Map();
  for (const line of lines.slice(0, tocLines)) {
    const match = /^\s*(\d+(?:\.\d+)+)\s+(.*?)\s*\.{3,}\s*(\d+)\s*$/.exec(line);
    if (match) titles.set(match[1], { title: match[2].replace(/[.\s]+$/, ''), page: Number(match[3]) });
  }

  const norm = slice.map(normalize);
  const startsAt = new Array(norm.length + 1);
  let total = 0;
  norm.forEach((text, i) => {
    startsAt[i] = total;
    total += text.length;
  });
  startsAt[norm.length] = total;
  const full = norm.join('');

  // Строка, на которой стоит позиция в нормализованном тексте.
  const lineAt = (at) => {
    let lo = 0;
    let hi = norm.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (startsAt[mid] <= at) lo = mid;
      else hi = mid - 1;
    }
    return body.first + lo;
  };

  // Блок исходного текста вокруг строки: от предыдущей пустой строки до следующей, в пределах тела ТЗ.
  // Так показывается «оригинал» записи — фрагмент документа, в котором стоит цитата.
  const blockOf = (line) => {
    let first = line;
    let last = line;
    while (first > body.first && lines[first - 2].trim()) first -= 1;
    while (last < body.last && lines[last].trim()) last += 1;
    return { first, last };
  };

  // Все вхождения цитаты в порядке следования: короткая цитата может повторяться в разных разделах ТЗ.
  const locateAll = (quote) => {
    const needle = normalize(quote);
    const found = [];
    if (!needle) return found;
    for (let at = full.indexOf(needle); at >= 0; at = full.indexOf(needle, at + needle.length)) {
      const line = lineAt(at);
      found.push({ line, page: pageOf(line), part: partOf(line), item: itemOf(line), offset: at });
    }
    return found;
  };

  return { lines, titles, pageOf, partOf, partLines, itemOf, itemLines, locateAll, blockOf, sameItem };
}

export const loadSource = (revision) => indexSource(readText(revision), revision);

// Ожидаемые страницы пункта: у пунктов Разделов 1 и 2 — страницы части до оглавления и страница оглавления;
// у остальных — страница оглавления, затем диапазоны по префиксу номера (пункты-списки, вступления глав).
export function pageRanges(revision, source, section) {
  const { config } = revision;
  const toc = source.titles.get(section);
  const part = Object.keys(config.itemTitles).find((id) => config.itemTitles[id][section]);
  if (part) return [...config.nearPages[part], ...(toc ? [[toc.page, toc.page]] : [])];
  if (toc) return [[toc.page, toc.page]];
  return config.pageRanges.find((rule) => rule.prefixes.some((prefix) => section.startsWith(prefix)))?.ranges ?? [];
}

const distanceToRanges = (page, ranges) => Math.min(...ranges.map(([from, to]) => (page < from ? from - page : page > to ? page - to : 0)));

/**
 * Вхождение цитаты, к которому относится запись: единственное; из повторяющихся — ближайшее к ожидаемым
 * страницам пункта. null — цитаты нет в тексте дословно.
 */
export function placeQuote(revision, source, section, quote) {
  const found = source.locateAll(quote);
  const ranges = pageRanges(revision, source, section);
  const place = found.length > 1 && ranges.length
    ? found.reduce((best, candidate) => (distanceToRanges(candidate.page, ranges) < distanceToRanges(best.page, ranges) ? candidate : best))
    : found[0];
  return place ?? null;
}

/** Название пункта по записи: таблица пунктов части, общее название группы пунктов, оглавление ТЗ. */
export function titleOf(revision, source, part, section) {
  const { config } = revision;
  if (config.itemTitles[part]) return config.itemTitles[part][section] ?? '';
  const group = config.groupTitles.find((rule) => rule.prefixes.some((prefix) => section.startsWith(prefix)));
  return group?.title ?? source.titles.get(section)?.title ?? '';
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

/** Ключ сопоставления записи: нормализованные пункт и цитата; при нескольких записях с одной цитатой в пункте — ещё и правило. */
export const matchKey = (section, quote, rule = '') => `${normalize(section)}|${normalize(quote)}${rule ? `|${normalize(rule)}` : ''}`;

const idOf = (rev, number) => `ТЗ${rev}-${String(number).padStart(4, '0')}`;
const numberOf = (id) => Number(id.slice(id.lastIndexOf('-') + 1));

/**
 * Идентификаторы записей сборки ревизии rev. Идентификатор закрепляется за требованием при первом появлении:
 * запись с прежним ключом сопоставления сохраняет идентификатор, новая получает следующий номер ревизии.
 * records — записи сборки с необязательным id (связь изменённой записи с прежней); ledger — записи, за которыми
 * идентификатор уже закреплён. Возвращает ids в порядке records и fresh — число новых идентификаторов.
 */
export function assignIds(rev, records, ledger) {
  const baseOf = (record) => matchKey(record.section, record.quote);
  const fullOf = (record) => matchKey(record.section, record.quote, record.rule);
  const byBase = new Map();
  const byFull = new Map();
  for (const record of ledger) {
    byFull.set(fullOf(record), record.id);
    byBase.set(baseOf(record), [...(byBase.get(baseOf(record)) ?? []), record]);
  }
  // Следующий свободный номер ревизии — за наибольшим номером её идентификаторов в реестре и в связях.
  const bound = [...ledger, ...records].filter((record) => record.id?.startsWith(`ТЗ${rev}-`));
  let next = bound.reduce((max, record) => Math.max(max, numberOf(record.id)), 0) + 1;
  const first = next;
  const taken = new Set();
  const ids = records.map((record) => {
    if (record.id) return record.id;
    // Одна прежняя запись с этой цитатой в пункте передаёт id записи сборки независимо от текста её правила;
    // несколько прежних записей различаются правилом.
    const group = byBase.get(baseOf(record)) ?? [];
    const inherited = group.length === 1 ? group[0].id : byFull.get(fullOf(record));
    if (inherited && !taken.has(inherited)) {
      taken.add(inherited);
      return inherited;
    }
    return idOf(rev, next++);
  });
  return { ids, fresh: next - first };
}

/** Ревизия последнего изменения формулировки: у записи с прежней цитатой — как у прежней записи, иначе — ревизия сборки. */
export const revOf = (record, previous, rev) => (previous && normalize(previous.quote) === normalize(record.quote) ? previous.rev : rev);

export const CHANGES = Object.freeze(['same', 'moved', 'changed', 'added', 'removed']);

/**
 * Виды изменения записей между реестрами предыдущей и новой ревизий — сравнением по идентификатору.
 * без изменений (same) — запись есть в обеих, rev и пункт совпадают; перенесено (moved) — rev совпадает,
 * пункт или страница отличаются; изменено (changed) — rev равна номеру новой ревизии; добавлено (added) —
 * запись есть только в новой; исключено (removed) — только в предыдущей. Строки идут в порядке нового реестра,
 * исключённые — в порядке предыдущего.
 */
export function diffRevisions(prevRecords, nextRecords, rev) {
  const prevById = new Map(prevRecords.map((record) => [record.id, record]));
  const nextIds = new Set(nextRecords.map((record) => record.id));
  const rows = nextRecords.map((next) => {
    const prev = prevById.get(next.id);
    let change = 'added';
    if (prev) {
      if (next.rev === rev && next.rev !== prev.rev) change = 'changed';
      else change = next.part !== prev.part || next.section !== prev.section || next.page !== prev.page ? 'moved' : 'same';
    }
    return { id: next.id, change, prev: prev ?? null, next };
  });
  for (const prev of prevRecords) if (!nextIds.has(prev.id)) rows.push({ id: prev.id, change: 'removed', prev, next: null });
  return rows;
}

// Поля разметки записи реестра и связь с прежней записью — так перенос записывается в raw новой ревизии.
const RAW_FIELDS = Object.freeze([...Object.keys(FIELDS), 'id']);
const carriedFields = (record) => Object.fromEntries(RAW_FIELDS.map((field) => [field, record[field]]));

/**
 * Перенос записей прежнего реестра в текст новой ревизии без участия человека. Цитата каждой записи ищется
 * в новом тексте той же нормализацией, что проверяет дословность. Запись, найденная в том же пункте, —
 * «без изменений» с прежней разметкой; найденная только в другом пункте — «перенесено» с пунктом нового
 * вхождения; не найденная или найденная в нескольких других пунктах уходит в разбор расхождений.
 * carried — записи вида raw с полем id в порядке следования в новом тексте; review — прежние записи разбора.
 */
export function carryRecords({ prevRecords, prevSource, prevRevision, nextSource }) {
  const carried = [];
  const review = [];
  for (const record of prevRecords) {
    const oldItem = prevSource.itemOf(placeQuote(prevRevision, prevSource, record.section, record.quote).line);
    const others = nextSource.locateAll(record.quote).map((place) => ({ place, item: place.item }));
    const here = others.find(({ item }) => nextSource.sameItem(item, oldItem));
    if (here) {
      carried.push({ record: carriedFields(record), offset: here.place.offset, change: 'same' });
      continue;
    }
    const targets = others.filter(({ item }) => !nextSource.sameItem(item, oldItem))
      .filter(({ item }, i, all) => all.findIndex((other) => nextSource.sameItem(other.item, item)) === i);
    if (targets.length === 1) {
      carried.push({ record: { ...carriedFields(record), section: targets[0].item.section }, offset: targets[0].place.offset, change: 'moved' });
      continue;
    }
    review.push({ record, item: oldItem, found: targets.map((target) => target.item) });
  }
  return { carried: carried.sort((a, b) => a.offset - b.offset), review };
}

const wordsOf = (text) => new Set(text.toLowerCase().replace(/ё/g, 'е').split(/[^a-zа-я0-9]+/i).filter(Boolean));
// Сходство двух текстов по словам: доля общих слов в сумме словарей.
const dice = (a, b) => {
  const x = wordsOf(a);
  const y = wordsOf(b);
  let common = 0;
  for (const word of x) if (y.has(word)) common += 1;
  return x.size + y.size ? (2 * common) / (x.size + y.size) : 0;
};

/**
 * Строки текста, ближайшие к прежней цитате, — для связи изменённой записи с прежней. rows — строки пункта
 * { line, text }; с цитатой сравнивается строка и пара соседних строк. Возвращает не более трёх строк
 * { line, text, score } со сходством не ниже 0,5 — по убыванию сходства.
 */
export function suggestLines(quote, rows) {
  const candidates = rows.flatMap((row, i) => [row, rows[i + 1] ? { line: row.line, text: `${row.text} ${rows[i + 1].text}` } : null]);
  return candidates
    .filter(Boolean)
    .map((row) => ({ ...row, score: dice(quote, row.text) }))
    .filter((row) => row.score >= 0.5)
    .sort((a, b) => b.score - a.score || a.line - b.line)
    .slice(0, 3);
}

/**
 * Привязка картинок ТЗ к записям реестра — правило проекта «картинки ТЗ», раздел 5.1: картинка,
 * стоящая рядом с текстом требований, привязывается к записям, у которых цитата начинается на
 * одной из этих строк; ручная запись из figures.manual.json заменяет автоматическую привязку.
 * records — [{ id, line }], line — строка начала цитаты; manual — { id картинки: [id записей] }.
 * Возвращает Map: идентификатор картинки → множество идентификаторов записей.
 */
export function bindFigures(figures, records, manual = {}) {
  const bindings = new Map(figures.map((figure) => [figure.id, new Set()]));
  for (const { id, line } of records) {
    for (const figure of figures) {
      if (figure.beside.includes(line)) bindings.get(figure.id).add(id);
    }
  }
  for (const [figureId, ids] of Object.entries(manual)) {
    if (!bindings.has(figureId)) {
      throw new Error(`figures.manual.json: картинки ${figureId} нет в перечне sheet.json`);
    }
    bindings.set(figureId, new Set(ids));
  }
  return bindings;
}

/**
 * Место картинки в блоке записи — раздел 4 проекта «картинки ТЗ»: обтекаемая текстом стоит
 * справа от абзаца (float), остальные — после абзаца над ними (after) или до абзаца под ними
 * (before); line — первая строка абзаца, к которому картинка относится. items — элементы блока;
 * null — места в этом блоке нет.
 */
export function figurePlace(figure, items) {
  const paragraphs = items.filter((item) => item.type === 'p');
  const floated = paragraphs.find((item) => item.lines.some((line) => figure.beside.includes(line)));
  if (floated) return { place: 'float', line: floated.lines[0] };
  const after = paragraphs.find((item) => figure.above !== null && item.lines.includes(figure.above));
  if (after) return { place: 'after', line: after.lines[0] };
  const before = paragraphs.find((item) => figure.below !== null && item.lines.includes(figure.below));
  if (before) return { place: 'before', line: before.lines[0] };
  return null;
}

/**
 * Находится ли цитата в форматированном тексте блока — по абзацам (вместе с пунктами списка),
 * той же нормализацией, что проверяет дословность цитат в реестре. Подписи строк таблицы и
 * заголовки пунктов не ищутся: цитата записи — текст требования, а запись, чья цитата склеена
 * из левой колонки и текста (подпись со значением), показывается обычным текстом блока.
 */
export function quoteInItems(quote, items) {
  const text = normalize(items.filter((item) => item.type === 'p').map((item) => item.text).join(' '));
  return text.includes(normalize(quote));
}

/** Название пункта заголовка блока: оглавление реестра, затем название по записи, затем обрывки левой колонки. */
export const headingTitle = (section, outlineTitle, recordTitle, raw) =>
  [outlineTitle, recordTitle, raw].find((value) => typeof value === 'string' && value.trim()) ?? '';
