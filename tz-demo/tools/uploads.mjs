// Страница «Загрузка документов»: разбор имён файлов, реестр загрузок и дерево «квартал → дом → раздел → файлы».
// Дерево собирается из трёх источников: data/buildings.json с существующими комплектами, файлы
// NW_documents_raw/drawings и NW_documents_raw/TZ, реестр NW_documents_raw/uploads.json с созданными
// кварталами и домами и загруженными через страницу файлами. Существующие файлы не копируются и не меняются.
import { existsSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DOMAINS } from './lib.mjs';

export const UPLOADS_MARKER = '/*__UPLOADS_DATA__*/';
/** Имя файла реестра внутри NW_documents_raw. */
export const UPLOADS_REGISTRY = 'uploads.json';
/** Раздел файлов, у которых раздел не распознан и не выбран пользователем; совпадает с «Прочее» drawing5. */
export const COMMON_SECTION = 'Прочее';
/** Справочник кодов разделов проектной документации: по нему разбирается имя файла и выбирается раздел в окне загрузки. */
export const SECTION_CODES = Object.freeze([
  'АР', 'АР1', 'АР2', 'КР', 'КЖ', 'КЖ1', 'КЖ2', 'КЖ3', 'КЖ4', 'КЖ5', 'КЖ6', 'КЖ7', 'КЖ8', 'КЖ9',
  'ОВ', 'ВК', 'ЭОМ', 'СС', 'АППЗ', 'ГО', 'АИ', 'ТХ', 'НВК', 'ТС', 'ОЗ', 'КМ', 'КМД', 'АС', 'ГС', 'ПБ', 'СО', 'ОДИ',
]);

const fail = (message) => { throw new Error(`Страница загрузки: ${message}`); };

// Имя чертежа: «ДД<разд>ММ<разд>ГГГГ-комплекс-РАЗДЕЛ[ изм.N].pdf»; разделитель даты — '-', '.' или '_'.
const DRAWING_NAME = /^(\d{2})[-._](\d{2})[-._](\d{4})-(.+?)-([А-ЯЁ]{1,4}\d{0,2})(?: изм\.(\d+))?\.pdf$/;

/** Разбирает имя файла чертежа; version 0 — базовый выпуск, N — изм.N. */
export function parseDrawingName(name) {
  const match = DRAWING_NAME.exec(name);
  if (!match) fail(`не разобрать имя чертежа «${name}» — ожидается «ДД.ММ.ГГГГ-комплекс-РАЗДЕЛ[ изм.N].pdf»`);
  const [, day, month, year, complex, section, change] = match;
  return { section, complex, date: `${day}.${month}.${year}`, version: change ? Number(change) : 0 };
}

// Разбор имени загружаемого файла. Раздел — отдельный токен из заглавных букв с номером; изменения пишутся
// сокращённо или полностью («изм.2», «изм 2», «изм2», «изменение 2», «редакция 3»); слова, которые разделом
// не являются, из кандидатов исключаются.
const SECTION_TOKEN = /^[А-ЯЁA-Z]{1,4}\d{0,2}$/;
const NOT_SECTION = new Set([
  'ТЗ', 'ИЗМ', 'ИЗМЕНЕНИЕ', 'ИЗМЕНЕНИЯ', 'РЕД', 'РЕДАКЦИЯ', 'РЕВИЗИЯ', 'ВЫПУСК', 'БАЗОВАЯ', 'ДОМ', 'КВАРТАЛ',
  'ЛИСТ', 'ЛИСТОВ', 'СТР', 'СТРАНИЦ', 'СТРАНИЦА', 'ТОМ', 'ЧАСТЬ', 'КНИГА', 'РАЗДЕЛ', 'ДОП', 'PDF',
]);
const CHANGE_WORD = /^(?:ИЗМ|РЕД|РЕВ)/;
const CHANGE = /(?:^|[^\p{L}\p{N}])(?:изм(?:енени[ея])?|измен|ред(?:акция)?)\.?\s*№?\s*(\d{1,3})/iu;
const DATE_DMY = /(\d{2})[.\-_](\d{2})[.\-_](\d{4})/;
const DATE_YMD = /(\d{4})-(\d{2})-(\d{2})/;
const HOUSE_MARK = /(?<![\p{L}\p{N}])(\d{1,2}(?:\.\d{1,2})+|\d{1,2}Пр)(?![\p{L}\p{N}])/iu;
const SHEETS_AFTER = /(?<![\p{N}])(\d{1,4})\s*(?:лист(?:ов|а|ы)?|л\.|стр(?:аниц)?\.?)(?![\p{L}])/iu;
const SHEETS_BEFORE = /(?:лист(?:ов|а|ы)?|стр(?:аниц)?)\.?\s*[:.]?\s*(\d{1,4})/iu;

/**
 * Разбирает имя файла документа; неподходящее имя не ошибка — поля остаются пустыми.
 * @param {string} name Имя файла с расширением.
 * @returns {{ section: string|null, known: string[], candidates: string[], version: number, date: string|null, houseMark: string|null, sheets: number|null }}
 *   section — единственный распознанный раздел справочника; known — разделы справочника из имени;
 *   candidates — все токены, похожие на раздел; version — 0 без изменения, N — изм.N;
 *   date — ДД.ММ.ГГГГ; houseMark — марка дома из имени; sheets — число листов.
 */
export function parseFileName(name) {
  const base = String(name).replace(/\.pdf$/i, '');
  const dateMatch = DATE_DMY.exec(base);
  let date = null;
  let rest = base;
  if (dateMatch) {
    const [, day, month, year] = dateMatch;
    if (Number(day) >= 1 && Number(day) <= 31 && Number(month) >= 1 && Number(month) <= 12) {
      date = `${day}.${month}.${year}`;
      rest = base.replace(dateMatch[0], ' ');
    }
  } else {
    const iso = DATE_YMD.exec(base);
    if (iso) {
      const [, year, month, day] = iso;
      if (Number(day) >= 1 && Number(day) <= 31 && Number(month) >= 1 && Number(month) <= 12) {
        date = `${day}.${month}.${year}`;
        rest = base.replace(iso[0], ' ');
      }
    }
  }
  const tokens = rest.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const candidates = [...new Set(tokens.filter((token) => SECTION_TOKEN.test(token) && !NOT_SECTION.has(token) && !CHANGE_WORD.test(token)))];
  const known = candidates.filter((code) => SECTION_CODES.includes(code));
  const change = CHANGE.exec(base);
  const mark = HOUSE_MARK.exec(rest);
  const sheets = SHEETS_AFTER.exec(base) ?? SHEETS_BEFORE.exec(base);
  return {
    section: known.length === 1 ? known[0] : null,
    known,
    candidates,
    version: change ? Number(change[1]) : 0,
    date,
    houseMark: mark ? mark[1] : null,
    sheets: sheets ? Number(sheets[1]) : null,
  };
}

/** Домен требований ТЗ для кода раздела; у разделов вне справочника домена нет. */
export function domainOfSection(code) {
  if (DOMAINS.includes(code)) return code;
  return /^КЖ\d*$/.test(code) ? 'КР' : null;
}

const SEGMENT_FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f]/;
const RESERVED_DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Имя каталога, которое можно создать в NW_documents_raw.
 * @param {string} name Имя от пользователя.
 * @param {number} [max=64] Предельная длина.
 * @returns {boolean} Один безопасный сегмент пути Windows без точек и пробелов по краям.
 */
export function isSafeSegment(name, max = 64) {
  return typeof name === 'string' && name.length > 0 && name.length <= max && name === name.trim()
    && !name.endsWith('.') && name !== '.' && name !== '..' && !SEGMENT_FORBIDDEN.test(name) && !RESERVED_DEVICE.test(name);
}

/** Имя файла документа: безопасный сегмент с расширением .pdf. */
export function isSafeFileName(name) {
  return typeof name === 'string' && name.toLowerCase().endsWith('.pdf') && name.length > 4 && isSafeSegment(name, 180) && !name.startsWith('.');
}

/** Код раздела, который можно создать в дереве дома. */
export function isSectionCode(code) {
  return code === COMMON_SECTION || (typeof code === 'string' && /^[А-ЯЁA-Z]{1,6}\d{0,2}$/.test(code));
}

/**
 * Относительный путь документа внутри NW_documents_raw.
 * @param {string} path Путь с прямыми слэшами.
 * @returns {boolean} Каждый сегмент — безопасное имя каталога или файла.
 */
export function isSafeDocumentPath(path) {
  if (typeof path !== 'string' || path === '') return false;
  const segments = path.split('/');
  return segments.at(-1).toLowerCase().endsWith('.pdf') && segments.every((segment) => isSafeSegment(segment, 180));
}

/** Имя раздела для отправки в drawing5: буквы, цифры, пробелы и знаки до 64 символов. */
export function isSectionName(name) {
  return typeof name === 'string' && name === name.trim() && /^[\p{L}\p{N}][\p{L}\p{N} ._+\-()]{0,63}$/u.test(name);
}

/** Привести имя квартала к виду «Квартал N» — так же, как это делает Telegram-бот. */
export const normalizeQuarterName = (raw) => {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return '';
  if (/^\d+$/.test(text)) return `Квартал ${text}`;
  if (/^\d+\s*кв\.?$/i.test(text)) return `Квартал ${text.match(/^\d+/)[0]}`;
  const named = /^квартал\s+(.+)$/i.exec(text);
  return named ? `Квартал ${named[1]}` : text;
};

/** Имя дома для показа и сравнения: без префикса «Здание» и лишних пробелов. */
export const normalizeHouseName = (raw) => String(raw ?? '').trim().replace(/\s+/g, ' ').replace(/^здание\s+/i, '').trim();

/** Имя здания в drawing5 по имени дома: «8.1» → «Здание 8.1». */
export const drawingHouseName = (name) => `Здание ${String(name ?? '').trim()}`;

export const sameName = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

/** Числовой номер версии из метки drawing5 («v2», «2», «изм. 2») для сортировки и проверки конфликтов. */
export function versionNumber(label) {
  const match = /(\d+)/.exec(String(label ?? ''));
  return match ? Number(match[1]) : 0;
}

// Метка времени drawing5 (ISO) → «ДД.ММ.ГГГГ ЧЧ:ММ» без сдвига часового пояса.
const isoText = (value) => {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  return match ? `${match[3]}.${match[2]}.${match[1]} ${match[4]}:${match[5]}` : null;
};

/** Ключ секции по имени: одинаковые имена из разных записей drawing5 показываются одним разделом. */
const sectionKey = (name) => String(name ?? '').trim() || COMMON_SECTION;

/**
 * Дерево страницы из ответов drawing5: кварталы → дома → разделы → версии документов.
 * @param {{ quarters: Array<{development_id: string, name: string, houses: Array<{house_id: string, name: string, sections: object[]}>}>, tzDocs?: object[] }} sources
 *   quarters — кварталы с домами и ответами list_sections; tzDocs — ответ tz_list_documents.
 * @returns {{ tz: object, quarters: object[], sections: string[], unlisted: string[] }} Дерево для страницы загрузки.
 */
export function drawing5Tree({ quarters = [], tzDocs = [] }) {
  const quarterList = quarters.map((development) => ({
    name: String(development.name ?? '').trim(),
    developmentId: development.development_id,
    houses: (development.houses ?? []).map((house) => {
      const sections = new Map();
      for (const raw of house.sections ?? []) {
        const code = sectionKey(raw?.name);
        let section = sections.get(code);
        if (!section) {
          section = { code, domain: domainOfSection(code), common: code === COMMON_SECTION, files: [] };
          sections.set(code, section);
        }
        for (const version of raw?.versions ?? []) {
          const file = String(version?.name ?? '').trim();
          section.files.push({
            label: String(version?.version ?? '').trim() || 'v1',
            version: versionNumber(version?.version),
            file,
            path: `drawing5/${version?.document_id ?? ''}`,
            size: null,
            date: parseFileName(file).date,
            uploadedAt: isoText(version?.ready_at) ?? '—',
            sheets: version?.sheets_total ?? null,
            href: null,
            seeded: false,
            documentId: version?.document_id ?? '',
            status: version?.status ?? 'ready',
            error: version?.error ?? null,
            progress: version?.progress ?? null,
            pagesDone: version?.pages_done ?? null,
            pagesTotal: version?.pages_total ?? null,
            timings: version?.timings ?? null,
          });
        }
      }
      return {
        name: normalizeHouseName(house.name) || String(house.name ?? '').trim(),
        houseId: house.house_id,
        developmentId: development.development_id,
        sections: [...sections.values()].sort((a, b) => (a.common === b.common ? byCode(a, b) : a.common ? 1 : -1)),
      };
    }).sort(byName),
  })).sort(byName);
  return { tz: drawing5Tz(tzDocs), quarters: quarterList, sections: SECTION_CODES, unlisted: [] };
}

/**
 * Карточка ТЗ из ответа tz_list_documents: документы company / category=tz и их версии.
 * @param {object[]} docs документы drawing5 ТЗ.
 * @returns {{ name: string, versions: object[] }} Название ТЗ и версии с номерами ревизий.
 */
export function drawing5Tz(docs = []) {
  const documents = (Array.isArray(docs) ? docs : [])
    .filter((doc) => doc?.level === 'company' && doc?.category === 'tz');
  const entries = [];
  for (const doc of documents) {
    for (const version of doc.versions ?? []) entries.push({ doc, version });
  }
  entries.sort((a, b) => String(a.version.created ?? '').localeCompare(String(b.version.created ?? '')));
  const used = new Set();
  let lastN = 0;
  const versions = entries.map(({ doc, version }) => {
    const fromName = /Ревизия\s*(\d+)/i.exec(`${doc.name ?? ''} ${version.file ?? ''}`);
    let n = fromName ? Number(fromName[1]) : 0;
    if (!n || used.has(n)) n = Math.max(lastN, ...used) + 1;
    used.add(n);
    if (n > lastN) lastN = n;
    const created = isoText(version.created);
    return {
      n,
      file: version.file ?? doc.name ?? 'ТЗ.pdf',
      path: `drawing5/${doc.document_id}/${version.version}`,
      size: null,
      date: created ? created.slice(0, 10) : null,
      uploadedAt: created ?? '—',
      pages: version.pages ?? null,
      href: null,
      seeded: false,
      documentId: doc.document_id,
      version: version.version,
      status: version.status ?? doc.status ?? 'ready',
      error: version.error ?? null,
    };
  }).sort((a, b) => a.n - b.n);
  const latest = documents.at(-1);
  const name = String(latest?.name ?? versions.at(-1)?.file ?? 'Техническое задание')
    .replace(/\.pdf$/i, '')
    .replace(/\s*\.?\s*Ревизия\s*\d+.*$/i, '')
    .trim();
  return { name: name || 'Техническое задание', versions };
}

export const versionLabel = (version) => (version === 0 ? 'выпуск' : `изм. ${version}`);
const versionOfLabel = (label) => {
  const match = /^изм\.?\s*(\d+)$/i.exec(String(label).trim());
  return match ? Number(match[1]) : 0;
};
const byName = (a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true });
const byCode = (a, b) => a.code.localeCompare(b.code, 'ru', { numeric: true });
const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');
/** Ссылка со страницы tz-demo/TZ-uploads.html на файл NW_documents_raw: работает и из file://. */
export const fileHref = (path) => `../NW_documents_raw/${encodePath(path)}`;
const normalizeMark = (value) => String(value).toLowerCase().replace(/^дом\s*/, '').replace(/[\s_]+/g, '');

/** Пустой реестр загрузок: кварталы и дома, созданные на странице, файлы домов и ревизии ТЗ. */
export const emptyRegistry = () => ({ version: 1, quarters: [], files: [], tz: [] });

/**
 * Читает реестр загрузок; отсутствующий файл — пустой реестр, битый — ошибка.
 * @param {string} path Путь к файлу реестра.
 * @returns {{ version: number, quarters: Array<{ name: string, houses: string[] }>, files: object[], tz: object[] }} Реестр.
 */
export function readUploadsRegistry(path) {
  if (!existsSync(path)) return emptyRegistry();
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    fail(`реестр ${path} не читается как JSON: ${error.message}`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) fail(`реестр ${path}: ожидался объект`);
  const text = (value, label) => {
    if (typeof value !== 'string' || !value) fail(`реестр ${path}: ${label} — не строка`);
    return value;
  };
  const number = (value, label) => {
    if (!Number.isInteger(value) || value < 0) fail(`реестр ${path}: ${label} — не целое неотрицательное число`);
    return value;
  };
  const optional = (value, label) => (value === null || value === undefined || value === '' ? null : text(value, label));
  if (!Array.isArray(parsed.quarters) || !Array.isArray(parsed.files) || !Array.isArray(parsed.tz)) {
    fail(`реестр ${path}: quarters, files и tz должны быть массивами`);
  }
  return {
    version: 1,
    quarters: parsed.quarters.map((quarter, index) => ({
      name: text(quarter?.name, `quarters[${index}].name`),
      houses: (Array.isArray(quarter?.houses) ? quarter.houses : []).map((house, at) => text(house, `quarters[${index}].houses[${at}]`)),
    })),
    files: parsed.files.map((file, index) => ({
      quarter: text(file?.quarter, `files[${index}].quarter`),
      house: text(file?.house, `files[${index}].house`),
      section: text(file?.section, `files[${index}].section`),
      file: text(file?.file, `files[${index}].file`),
      path: text(file?.path, `files[${index}].path`),
      size: number(file?.size, `files[${index}].size`),
      version: number(file?.version, `files[${index}].version`),
      date: optional(file?.date, `files[${index}].date`),
      uploadedAt: text(file?.uploadedAt, `files[${index}].uploadedAt`),
      sheets: file?.sheets === null || file?.sheets === undefined ? null : number(file.sheets, `files[${index}].sheets`),
      houseMark: optional(file?.houseMark, `files[${index}].houseMark`),
    })),
    tz: parsed.tz.map((item, index) => ({
      n: number(item?.n, `tz[${index}].n`),
      file: text(item?.file, `tz[${index}].file`),
      path: text(item?.path, `tz[${index}].path`),
      size: number(item?.size, `tz[${index}].size`),
      date: optional(item?.date, `tz[${index}].date`),
      uploadedAt: text(item?.uploadedAt, `tz[${index}].uploadedAt`),
    })),
  };
}

/** Записывает реестр целиком через временный файл: на диске не остаётся наполовину записанного реестра. */
export function writeUploadsRegistry(path, registry) {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(registry, null, 2)}\n`);
  renameSync(tmp, path);
}

/**
 * Имя файла в каталоге раздела: при совпадении перед расширением добавляется номер в скобках.
 * @param {string} dir Каталог назначения.
 * @param {string} name Исходное имя файла.
 * @returns {string} Имя, под которым файла ещё нет в каталоге.
 */
export function uniqueFileName(dir, name) {
  if (!existsSync(resolve(dir, name))) return name;
  const stem = name.replace(/\.pdf$/i, '');
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${stem} (${index}).pdf`;
    if (!existsSync(resolve(dir, candidate))) return candidate;
  }
  fail(`в каталоге ${dir} уже есть 999 файлов «${stem}.pdf»`);
}

// Комплект дома из buildings.json: файлы лежат в каталоге чертежей, размер берётся с диска, версия — из подписи.
function seedSections(house, drawingsDir, hrefOf) {
  return house.sections.map((section) => ({
    code: section.mark,
    domain: section.domain ?? domainOfSection(section.mark),
    common: false,
    files: section.files.map((file) => {
      const path = resolve(drawingsDir, file.file);
      if (!existsSync(path)) fail(`нет файла ${file.file} раздела «${section.mark}» дома «${house.name}»`);
      const info = statSync(path);
      if (!info.isFile()) fail(`${file.file} не является обычным файлом`);
      const parsed = parseDrawingName(file.file);
      const version = versionOfLabel(file.label);
      return {
        label: versionLabel(version), version, file: file.file, path: `drawings/${file.file}`, size: info.size,
        date: parsed.date, uploadedAt: `${parsed.date} 12:00`, sheets: file.sheets, href: hrefOf(`drawings/${file.file}`),
        seeded: true, houseMark: parsed.complex,
      };
    }).sort((a, b) => a.version - b.version),
  }));
}

// Ревизии ТЗ: текущая ревизия манифеста с реальным PDF и загруженные через страницу ревизии.
function tzOf(manifest, tzDir, registry, hrefOf) {
  if (!Array.isArray(manifest) || !manifest.length) fail('манифест ревизий ТЗ должен быть непустым массивом');
  const revision = manifest.at(-1);
  if (!existsSync(tzDir)) fail(`нет каталога ТЗ ${tzDir}`);
  const tzFile = readdirSync(tzDir).find((name) => name.endsWith('.pdf') && name.includes(`Ревизия ${revision.n}`));
  if (!tzFile) fail(`в ${tzDir} нет PDF ревизии ${revision.n}`);
  const info = statSync(resolve(tzDir, tzFile));
  if (!info.isFile()) fail(`${tzFile} не является обычным файлом`);
  const versions = [{
    n: revision.n, file: tzFile, path: `TZ/${tzFile}`, size: info.size, date: revision.date,
    uploadedAt: `${revision.date} 12:00`, pages: revision.pages, href: hrefOf(`TZ/${tzFile}`), seeded: true,
  }];
  for (const item of registry.tz) {
    versions.push({ ...item, pages: null, href: hrefOf(item.path), seeded: false });
  }
  return { name: revision.name, versions: versions.sort((a, b) => a.n - b.n) };
}

/**
 * Дерево документов страницы: ТЗ проекта и кварталы с домами, разделами и файлами.
 * @param {{ buildings: object[], drawingsDir: string, tzDir: string, manifest: object[], registry?: object, hrefOf?: (path: string) => string }} sources
 *   buildings — data/buildings.json; drawingsDir и tzDir — каталоги NW_documents_raw; manifest — ревизии ТЗ;
 *   registry — реестр загрузок; hrefOf — ссылка на файл по пути внутри NW_documents_raw.
 * @returns {{ tz: object, quarters: object[], sections: string[], unlisted: string[] }}
 *   unlisted — PDF каталога чертежей, которых нет в buildings.json: страница их не показывает.
 */
export function uploadsTree({ buildings, drawingsDir, tzDir, manifest, registry = emptyRegistry(), hrefOf = fileHref }) {
  if (!Array.isArray(buildings) || !buildings.length) fail('buildings.json: нужен непустой массив кварталов');
  if (!existsSync(drawingsDir)) fail(`нет каталога чертежей ${drawingsDir}`);
  const quarters = new Map();
  const listed = new Set();
  for (const quarter of buildings) {
    if (typeof quarter?.name !== 'string' || !quarter.name) fail('buildings.json: у квартала пустое name');
    if (!Array.isArray(quarter.houses) || !quarter.houses.length) fail(`buildings.json: у квартала «${quarter.name}» пустой houses`);
    const houses = new Map();
    for (const house of quarter.houses) {
      if (typeof house?.name !== 'string' || !house.name) fail(`buildings.json: у дома в квартале «${quarter.name}» пустое name`);
      if (!Array.isArray(house.sections)) fail(`buildings.json: у дома «${house.name}» sections — не массив`);
      for (const section of house.sections) for (const file of section.files ?? []) listed.add(file.file);
      houses.set(house.name, { name: house.name, sections: seedSections(house, drawingsDir, hrefOf) });
    }
    quarters.set(quarter.name, { name: quarter.name, houses });
  }
  for (const quarter of registry.quarters) {
    const target = quarters.get(quarter.name) ?? { name: quarter.name, houses: new Map() };
    for (const house of quarter.houses) {
      if (!target.houses.has(house)) target.houses.set(house, { name: house, sections: [] });
    }
    quarters.set(quarter.name, target);
  }
  for (const file of registry.files) {
    const house = quarters.get(file.quarter)?.houses.get(file.house);
    if (!house) fail(`реестр: файл ${file.path} ссылается на отсутствующий дом «${file.house}» квартала «${file.quarter}»`);
    let section = house.sections.find((item) => item.code === file.section);
    if (!section) {
      section = { code: file.section, domain: domainOfSection(file.section), common: file.section === COMMON_SECTION, files: [] };
      house.sections.push(section);
    }
    section.files.push({
      label: versionLabel(file.version), version: file.version, file: file.file, path: file.path, size: file.size,
      date: file.date, uploadedAt: file.uploadedAt, sheets: file.sheets, href: hrefOf(file.path), seeded: false, houseMark: file.houseMark,
    });
  }
  const list = [...quarters.values()].sort(byName).map((quarter) => ({
    name: quarter.name,
    houses: [...quarter.houses.values()].sort(byName).map((house) => ({
      name: house.name,
      sections: house.sections.map((section) => ({
        ...section,
        files: section.files.slice().sort((a, b) => a.version - b.version || a.uploadedAt.localeCompare(b.uploadedAt, 'ru')),
      })).sort((a, b) => (a.common === b.common ? byCode(a, b) : a.common ? 1 : -1)),
    })),
  }));
  const unlisted = readdirSync(drawingsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.pdf') && !listed.has(entry.name))
    .map((entry) => entry.name);
  return { tz: tzOf(manifest, tzDir, registry, hrefOf), quarters: list, sections: SECTION_CODES, unlisted };
}

/** Дом дерева по именам квартала и дома. */
export function findHouse(tree, quarterName, houseName) {
  return tree.quarters.find((quarter) => quarter.name === quarterName)?.houses.find((house) => house.name === houseName) ?? null;
}

/**
 * Строка «Материалы» задания проверки Harness: комплекты дома по доменам требований.
 * @param {object} tree Дерево документов.
 * @param {string} quarterName Квартал.
 * @param {string} houseName Дом.
 * @returns {Record<string, string>} Домен → «выпуск (100 л.), изм. 1 (56 л.)»; у раздела без домена ключ — код раздела.
 */
export function materialsOf(tree, quarterName, houseName) {
  const house = findHouse(tree, quarterName, houseName);
  if (!house) return {};
  const byDomain = new Map();
  for (const section of house.sections) {
    if (!section.files.length) continue;
    const domain = section.domain ?? section.code;
    if (!byDomain.has(domain)) byDomain.set(domain, []);
    byDomain.get(domain).push({
      mark: section.code,
      files: section.files.map((file) => `${file.label}${file.sheets ? ` (${file.sheets} л.)` : ''}`).join(', '),
    });
  }
  return Object.fromEntries([...byDomain].map(([domain, sections]) => [domain, sections.length > 1
    ? sections.map((section) => `${section.mark}: ${section.files}`).join('; ')
    : sections[0].files]));
}

/**
 * Документы дома для маркеров интерфейса: отдельная запись на каждую версию раздела.
 * @param {object} tree Дерево документов.
 * @param {string} quarterName Квартал.
 * @param {string} houseName Дом.
 * @returns {Array<{ key: string, section: string, domain: string, version: number, label: string, file: string, sheets: number|null, status: string }>}
 *   key — ключ раздела и версии для отметки отключения; domain — домен требований раздела (код раздела без домена).
 */
export function documentsOf(tree, quarterName, houseName) {
  const house = findHouse(tree, quarterName, houseName);
  if (!house) return [];
  const documents = [];
  for (const section of house.sections) {
    if (!section.files.length) continue;
    const domain = section.domain ?? section.code;
    for (const file of section.files) {
      documents.push({
        key: `${section.code}|${file.documentId || file.path || file.version}`,
        section: section.code,
        domain,
        version: file.version,
        label: file.label ?? versionLabel(file.version),
        file: file.file,
        sheets: file.sheets ?? null,
        status: file.status ?? 'ready',
      });
    }
  }
  return documents;
}

/**
 * План загрузки файлов в дом: что распознано из имени и куда файл попадёт без правок пользователя.
 * @param {object} tree Дерево документов.
 * @param {string} quarterName Квартал.
 * @param {string} houseName Дом.
 * @param {Array<{ name: string, size: number }>} files Выбранные файлы.
 * @returns {object[]} По файлу: разбор имени, целевой раздел и версия, предупреждения и предложенная версия при конфликте.
 */
export function planFiles(tree, quarterName, houseName, files) {
  const house = findHouse(tree, quarterName, houseName);
  if (!house) fail(`нет дома «${houseName}» в квартале «${quarterName}»`);
  return files.map((file) => {
    const parsed = parseFileName(file.name);
    const targetSection = parsed.section ?? COMMON_SECTION;
    const taken = new Set(house.sections.find((section) => section.code === targetSection)?.files.map((item) => item.version) ?? []);
    const suggestedVersion = Math.max(-1, ...taken) + 1;
    const warnings = [];
    if (!/\.pdf$/i.test(file.name)) warnings.push('не PDF — такой файл сервер не примет');
    if (parsed.known.length > 1) warnings.push(`в имени несколько разделов (${parsed.known.join(', ')}) — выберите раздел`);
    else if (!parsed.section) {
      warnings.push(parsed.candidates.length
        ? `код «${parsed.candidates.at(-1)}» не в справочнике — выберите раздел`
        : `раздел не распознан — файл попадёт в «${COMMON_SECTION}»`);
    }
    if (parsed.houseMark && normalizeMark(parsed.houseMark) !== normalizeMark(houseName)) {
      warnings.push(`в имени файла дом ${parsed.houseMark}, а выбран дом ${houseName}`);
    }
    if (taken.has(parsed.version)) warnings.push(`в разделе ${targetSection} уже есть ${versionLabel(parsed.version)} — предложена ${versionLabel(suggestedVersion)}`);
    return {
      name: file.name, size: file.size, section: parsed.section, known: parsed.known, candidates: parsed.candidates,
      version: parsed.version, date: parsed.date, houseMark: parsed.houseMark, sheets: parsed.sheets, warnings,
      target: { section: targetSection, version: parsed.version, conflict: taken.has(parsed.version), suggestedVersion },
    };
  });
}

/** Дерево документов для встраивания в страницу: реестр читается с диска, ссылки — относительные. */
export function uploadsSeed({ manifest, buildings, drawingsDir, tzDir, registryPath }) {
  return uploadsTree({ buildings, drawingsDir, tzDir, manifest, registry: readUploadsRegistry(registryPath) });
}

/** Внедряет seed в шаблон: маркер заменяется одним объявлением SEED. */
export function uploadsHtml(template, seed) {
  if (typeof template !== 'string' || !template.includes(UPLOADS_MARKER)) fail(`в шаблоне нет маркера ${UPLOADS_MARKER}`);
  const json = JSON.stringify(seed).replace(/</g, '\\u003c');
  return template.replace(UPLOADS_MARKER, () => `const SEED = ${json};`);
}
