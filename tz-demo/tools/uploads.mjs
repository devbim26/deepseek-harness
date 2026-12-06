// Страница «Загрузка документов»: парсер имён чертежей, сбор предзаполненных записей (seed)
// из реальных файлов NW_documents_raw и проекция seed в шаблон. Файлы не копируются и не меняются.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { ROOT } from './lib.mjs';

export const UPLOADS_MARKER = '/*__UPLOADS_DATA__*/';

const DEMO = resolve(ROOT, 'tz-demo');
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

const versionLabel = (num) => (num === 0 ? 'базовая' : `изм.${num}`);
const byCode = (a, b) => a.code.localeCompare(b.code, 'ru', { numeric: true });
// Ссылки со страницы tz-demo/TZ-uploads.html на исходные файлы.
const hrefBase = (dir) => relative(DEMO, dir).replaceAll('\\', '/');

/** Разделы проектной документации из каталога чертежей: версии по номеру, разделы по коду. */
export function collectSections(drawingsDir) {
  if (!existsSync(drawingsDir)) fail(`нет каталога чертежей ${drawingsDir}`);
  const sections = new Map();
  let files = 0;
  for (const entry of readdirSync(drawingsDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.pdf')) continue;
    files += 1;
    const parsed = parseDrawingName(entry.name);
    const info = statSync(resolve(drawingsDir, entry.name));
    if (!info.isFile()) fail(`${entry.name} не является обычным файлом`);
    const version = {
      num: parsed.version,
      label: versionLabel(parsed.version),
      file: entry.name,
      size: info.size,
      date: parsed.date,
      uploadedAt: `${parsed.date} 12:00`,
      href: `${hrefBase(drawingsDir)}/${encodeURIComponent(entry.name)}`,
      seeded: true,
    };
    const bucket = sections.get(parsed.section) ?? [];
    if (bucket.some((item) => item.num === version.num)) fail(`раздел «${parsed.section}»: версия ${version.label} встречается дважды (${entry.name})`);
    bucket.push(version);
    sections.set(parsed.section, bucket);
  }
  if (!files) fail(`в каталоге чертежей ${drawingsDir} нет PDF`);
  return [...sections.entries()]
    .map(([code, versions]) => ({ code, versions: versions.sort((a, b) => a.num - b.num) }))
    .sort(byCode);
}

/** Предзаполненные записи страницы: текущая ревизия ТЗ с реальным PDF и разделы из чертежей. */
export function uploadsSeed({ manifest, drawingsDir, tzDir }) {
  if (!Array.isArray(manifest) || !manifest.length) fail('манифест ревизий ТЗ должен быть непустым массивом');
  const revision = manifest.at(-1);
  if (!existsSync(tzDir)) fail(`нет каталога ТЗ ${tzDir}`);
  const tzFile = readdirSync(tzDir).find((name) => name.endsWith('.pdf') && name.includes(`Ревизия ${revision.n}`));
  if (!tzFile) fail(`в ${tzDir} нет PDF ревизии ${revision.n}`);
  const info = statSync(resolve(tzDir, tzFile));
  if (!info.isFile()) fail(`${tzFile} не является обычным файлом`);
  return {
    tz: {
      name: revision.name,
      versions: [{
        n: revision.n,
        file: tzFile,
        size: info.size,
        date: revision.date,
        uploadedAt: `${revision.date} 12:00`,
        pages: revision.pages,
        href: `${hrefBase(tzDir)}/${encodeURIComponent(tzFile)}`,
        seeded: true,
      }],
    },
    sections: collectSections(drawingsDir),
  };
}

/** Внедряет seed в шаблон: маркер заменяется одним объявлением SEED. */
export function uploadsHtml(template, seed) {
  if (typeof template !== 'string' || !template.includes(UPLOADS_MARKER)) fail(`в шаблоне нет маркера ${UPLOADS_MARKER}`);
  const json = JSON.stringify(seed).replace(/</g, '\\u003c');
  return template.replace(UPLOADS_MARKER, () => `const SEED = ${json};`);
}
