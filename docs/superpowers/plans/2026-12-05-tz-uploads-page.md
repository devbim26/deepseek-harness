# Страница «Загрузка документов» — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Собрать `tz-demo/TZ-uploads.html` — автономную демо-страницу загрузки ТЗ (версии с переключателем) и проектной документации по разделам (версии внутри раздела) с прогресс-баром, датой и временем загрузки; добавить переход на неё в шапку главной страницы.

**Architecture:** По образцу reports-страницы: проекция `tz-demo/tools/uploads.mjs` читает реальные файлы `NW_documents_raw/`, валидирует их и внедряет seed в шаблон `tz-demo/src/uploads.html` заменой маркера; `tz-demo/tools/build.mjs` собирает страницу вместе с остальными. Загрузка — браузерная симуляция, реестр в `localStorage` (`tz-demo.uploads.v1`), предзаполненные записи ссылаются на реальные PDF.

**Tech Stack:** Node.js ESM (`node:test`), статический HTML/CSS/JS без зависимостей.

**Spec:** [2026-12-05-tz-uploads-page-design.md](../specs/2026-12-05-tz-uploads-page-design.md)

## Global Constraints

- ESM (`import`), относительные импорты между инструментами — с расширением `.mjs`.
- Тесты — `node:test` + `assert/strict`, запуск: `node --test tz-demo/tools/test/uploads.test.mjs`.
- Русская UI-копирайтинг, sentence case; ошибки сборки через `fail(...)` с понятным сообщением.
- JSON внедряется с экранированием `<` → `\u003c`; маркер заменяется одним объявлением.
- Файлы заканчиваются ровно одной пустой строкой (pre-commit gate).
- Коммиты: `feat(tz-demo): ...` / `test(tz-demo): ...`, описание по-русски, как в истории ветки.
- Страница автономна: открывается через `file://`, ссылки на PDF — относительные (`../NW_documents_raw/...`).

## Структура файлов

- Создать `tz-demo/tools/uploads.mjs` — парсер имён чертежей, сбор seed, проекция в шаблон.
- Создать `tz-demo/tools/test/uploads.test.mjs` — тесты парсера, seed, проекции, статические гейты шаблона и главной страницы.
- Создать `tz-demo/src/uploads.html` — шаблон страницы (разметка, стили, клиентская логика).
- Изменить `tz-demo/tools/build.mjs` — сборка `TZ-uploads.html`.
- Изменить `tz-demo/src/index.html` — кнопка перехода в шапке.

---

### Task 1: Парсер имён чертежей и сбор seed (`tools/uploads.mjs`)

**Files:**
- Create: `tz-demo/tools/uploads.mjs`
- Test: `tz-demo/tools/test/uploads.test.mjs`

**Interfaces:**
- Consumes: `ROOT` из `tz-demo/tools/lib.mjs` (корень репозитория).
- Produces:
  - `UPLOADS_MARKER` — строка `'/*__UPLOADS_DATA__*/'`;
  - `parseDrawingName(name: string) → { section: string, complex: string, date: string, version: number }` — version 0 = базовый выпуск, N = изм.N;
  - `collectSections(drawingsDir: string) → Array<{ code: string, versions: Array<VersionRecord> }>`;
  - `uploadsSeed({ manifest, drawingsDir, tzDir }) → { tz: { name, versions: [TzRecord] }, sections }`;
  - `VersionRecord = { num, label, file, size, date, uploadedAt, href, seeded: true }`;
  - `TzRecord = { n, file, size, date, uploadedAt, pages, href, seeded: true }`;
  - `uploadsHtml(template, seed)` — в Task 2.

- [ ] **Step 1: Write the failing test**

Создать `tz-demo/tools/test/uploads.test.mjs`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectSections, parseDrawingName, UPLOADS_MARKER, uploadsHtml, uploadsSeed } from '../uploads.mjs';

test('parseDrawingName: базовый выпуск без изм.', () => {
  assert.deepEqual(parseDrawingName('21.08_2025-7.3-ОВ.pdf'), {
    section: 'ОВ', complex: '7.3', date: '21.08.2025', version: 0,
  });
});

test('parseDrawingName: версия изм.N и разные разделители даты', () => {
  assert.deepEqual(parseDrawingName('21.08_2025-7.3-АР изм.5.pdf'), {
    section: 'АР', complex: '7.3', date: '21.08.2025', version: 5,
  });
  assert.deepEqual(parseDrawingName('05-01-2026-1Пр-КЖ1.pdf'), {
    section: 'КЖ1', complex: '1Пр', date: '05.01.2026', version: 0,
  });
  assert.deepEqual(parseDrawingName('05_01_2026-1Пр-7.3-КЖ5.pdf'), {
    section: 'КЖ5', complex: '1Пр-7.3', date: '05.01.2026', version: 0,
  });
  assert.deepEqual(parseDrawingName('05.05_2026-7.3-АИ изм.1.pdf'), {
    section: 'АИ', complex: '7.3', date: '05.05.2026', version: 1,
  });
});

test('parseDrawingName: неподходящее имя — ошибка с именем файла', () => {
  assert.throws(() => parseDrawingName('чертеж.pdf'), /чертеж\.pdf/);
});

function fakeDir(files) {
  const dir = mkdtempSync(join(tmpdir(), 'uploads-'));
  for (const [name, size] of Object.entries(files)) writeFileSync(join(dir, name), Buffer.alloc(size));
  return dir;
}

test('collectSections: группировка по разделам, сортировка версий и разделов', () => {
  const dir = fakeDir({
    '21.08_2025-7.3-АР.pdf': 100,
    '21.08_2025-7.3-АР изм.2.pdf': 200,
    '21.08_2025-7.3-АР изм.1.pdf': 150,
    '05-01-2026-1Пр-КЖ1.pdf': 300,
  });
  const sections = collectSections(dir);
  assert.deepEqual(sections.map((s) => s.code), ['АР', 'КЖ1']);
  const ar = sections[0];
  assert.deepEqual(ar.versions.map((v) => v.num), [0, 1, 2]);
  assert.deepEqual(ar.versions.map((v) => v.label), ['базовая', 'изм.1', 'изм.2']);
  const base = ar.versions[0];
  assert.equal(base.file, '21.08_2025-7.3-АР.pdf');
  assert.equal(base.size, 100);
  assert.equal(base.date, '21.08.2025');
  assert.equal(base.uploadedAt, '21.08.2025 12:00');
  assert.equal(base.seeded, true);
  assert.ok(base.href.endsWith(encodeURIComponent('21.08_2025-7.3-АР.pdf')));
});

test('collectSections: дубликат версии — ошибка', () => {
  const dir = fakeDir({
    '21.08_2025-7.3-АР изм.1.pdf': 100,
    '05.05_2026-7.3-АР изм.1.pdf': 100,
  });
  assert.throws(() => collectSections(dir), /изм\.1/);
});

test('collectSections: пустой каталог — ошибка', () => {
  assert.throws(() => collectSections(fakeDir({})), /нет PDF/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tz-demo/tools/test/uploads.test.mjs`
Expected: FAIL — `Cannot find module '../uploads.mjs'`.

- [ ] **Step 3: Write minimal implementation**

Создать `tz-demo/tools/uploads.mjs`:

```js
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tz-demo/tools/test/uploads.test.mjs`
Expected: PASS (4 теста; тесты `uploadsSeed`/`uploadsHtml` пока не написаны).

- [ ] **Step 5: Commit**

```bash
git add tz-demo/tools/uploads.mjs tz-demo/tools/test/uploads.test.mjs
git commit -m "feat(tz-demo): парсер имён чертежей и разделы для страницы загрузки"
```

---

### Task 2: Seed ТЗ и проекция `uploadsHtml`

**Files:**
- Modify: `tz-demo/tools/uploads.mjs`
- Test: `tz-demo/tools/test/uploads.test.mjs`

**Interfaces:**
- Consumes: `collectSections`, `UPLOADS_MARKER`, `fail`, `hrefBase` из Task 1.
- Produces:
  - `uploadsSeed({ manifest, drawingsDir, tzDir }) → { tz: { name: string, versions: [TzRecord] }, sections }` — берёт последнюю ревизию манифеста, ищет её PDF в `tzDir` по подстроке `Ревизия ${n}`;
  - `uploadsHtml(template: string, seed: object) → string` — заменяет `UPLOADS_MARKER` на `const SEED = <json>;`, `<` экранируется как `\u003c`.

- [ ] **Step 1: Write the failing test**

Добавить в `tz-demo/tools/test/uploads.test.mjs`:

```js
test('uploadsSeed: ревизия ТЗ из манифеста с реальным PDF и разделы', () => {
  const tzDir = fakeDir({ 'ТЗ по жилым домам. Ревизия 5 от 06.08.2026.pdf': 500 });
  const drawingsDir = fakeDir({ '21.08_2025-7.3-ОВ.pdf': 100 });
  const manifest = [{ n: 5, name: 'ТЗ по жилым домам', date: '06.08.2026', pages: 292, firstTextPage: 6, textPages: 47, appendices: 38 }];
  const seed = uploadsSeed({ manifest, drawingsDir, tzDir });
  assert.equal(seed.tz.name, 'ТЗ по жилым домам');
  assert.equal(seed.tz.versions.length, 1);
  const version = seed.tz.versions[0];
  assert.deepEqual({ n: version.n, date: version.date, pages: version.pages, size: version.size, uploadedAt: version.uploadedAt, seeded: version.seeded }, {
    n: 5, date: '06.08.2026', pages: 292, size: 500, uploadedAt: '06.08.2026 12:00', seeded: true,
  });
  assert.ok(version.href.endsWith(encodeURIComponent('ТЗ по жилым домам. Ревизия 5 от 06.08.2026.pdf')));
  assert.deepEqual(seed.sections.map((s) => s.code), ['ОВ']);
});

test('uploadsSeed: нет PDF ревизии — ошибка с номером ревизии', () => {
  const tzDir = fakeDir({ 'ТЗ по жилым домам. Ревизия 4 от 01.01.2026.pdf': 100 });
  const drawingsDir = fakeDir({ '21.08_2025-7.3-ОВ.pdf': 100 });
  const manifest = [{ n: 5, name: 'ТЗ по жилым домам', date: '06.08.2026', pages: 292, firstTextPage: 6, textPages: 47, appendices: 38 }];
  assert.throws(() => uploadsSeed({ manifest, drawingsDir, tzDir }), /ревизии 5/);
});

test('uploadsHtml: маркер заменён одним объявлением SEED, < экранирован', () => {
  const template = '<script>\n/*__UPLOADS_DATA__*/\n</script>';
  const html = uploadsHtml(template, { tz: { name: 'a<b', versions: [] }, sections: [] });
  const match = /^<script>\nconst SEED = (.*);\n<\/script>$/.exec(html);
  assert.ok(match, 'маркер заменён одним объявлением SEED');
  assert.equal(JSON.parse(match[1]).tz.name, 'a<b');
  assert.ok(!html.includes('<b'));
});

test('uploadsHtml: шаблон без маркера — ошибка', () => {
  assert.throws(() => uploadsHtml('<script></script>', {}), new RegExp(UPLOADS_MARKER.replace(/[/*]/g, '\\$&')));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tz-demo/tools/test/uploads.test.mjs`
Expected: FAIL — `uploadsSeed is not a function` / `uploadsHtml is not a function`.

- [ ] **Step 3: Write minimal implementation**

Добавить в конец `tz-demo/tools/uploads.mjs`:

```js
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tz-demo/tools/test/uploads.test.mjs`
Expected: PASS (8 тестов).

- [ ] **Step 5: Commit**

```bash
git add tz-demo/tools/uploads.mjs tz-demo/tools/test/uploads.test.mjs
git commit -m "feat(tz-demo): seed ТЗ и проекция страницы загрузки"
```

---

### Task 3: Шаблон страницы `src/uploads.html`

**Files:**
- Create: `tz-demo/src/uploads.html`
- Test: `tz-demo/tools/test/uploads.test.mjs`

**Interfaces:**
- Consumes: `UPLOADS_MARKER` (`/*__UPLOADS_DATA__*/` → `const SEED = {...}`) из Task 2; форма seed из Task 1–2.
- Produces: шаблон с маркером, навигацией `TZ-control.html` / `TZ-structured.html` / `TZ-reports.html`, ключом `localStorage` `tz-demo.uploads.v1`; Task 4 собирает его в `TZ-uploads.html`.

- [ ] **Step 1: Write the failing test**

Добавить в `tz-demo/tools/test/uploads.test.mjs`:

```js
import { readFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEMO = resolvePath(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('шаблон uploads.html: маркер, навигация и ключ реестра', () => {
  const template = readFileSync(resolvePath(DEMO, 'src', 'uploads.html'), 'utf8');
  assert.ok(template.includes(UPLOADS_MARKER), 'в шаблоне есть маркер данных');
  for (const href of ['TZ-control.html', 'TZ-structured.html', 'TZ-reports.html']) {
    assert.ok(template.includes(`href="${href}"`), `навигация содержит ${href}`);
  }
  assert.ok(template.includes('tz-demo.uploads.v1'), 'ключ localStorage зафиксирован');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tz-demo/tools/test/uploads.test.mjs`
Expected: FAIL — `ENOENT: src/uploads.html`.

- [ ] **Step 3: Write the template**

Создать `tz-demo/src/uploads.html`:

```html
<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<title>NW · Загрузка документов</title>
<style>
:root {
  --accent: #1e88e5; --accent-strong: #1565c0; --accent-tint: #e6f2fd;
  --bg: #f4f6f9; --surface: #fff; --line: #dfe5ec; --line-strong: #c6d0dc;
  --ink: #0f1b2d; --ink-2: #3b4a60; --ink-3: #66768c;
  --fail: #cf3b3b;
  --radius: 10px; --radius-sm: 6px;
  --s1: 4px; --s2: 8px; --s3: 12px; --s4: 16px; --s5: 24px; --s6: 32px;
  --font: "Segoe UI Variable Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --mono: "Cascadia Mono", Consolas, "SF Mono", Menlo, monospace;
  --shadow: 0 1px 2px rgba(15, 27, 45, .06);
}
* { box-sizing: border-box; }
body { margin: 0; font: 15px/1.5 var(--font); color: var(--ink); background: var(--bg); -webkit-font-smoothing: antialiased; }
h1, h2, h3, p, dl, dt, dd { margin: 0; }
h1, h2, h3 { font-weight: 500; }
button, input { font: inherit; }
button, a { -webkit-tap-highlight-color: transparent; }
a { color: inherit; }
[hidden] { display: none !important; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.topbar { position: sticky; top: 0; z-index: 10; height: 64px; display: flex; align-items: center; gap: var(--s5); padding: 0 var(--s6); background: var(--surface); border-bottom: 1px solid var(--line); }
.brand { display: flex; align-items: center; gap: var(--s2); white-space: nowrap; }
.brand-mark { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 18%; background: var(--accent); color: #fff; font-size: 13px; font-weight: 500; }
.brand-name { font-size: 17px; font-weight: 500; }
.brand-sep { width: 1px; height: 20px; margin: 0 var(--s1); background: var(--line-strong); }
.brand-product { color: var(--ink-2); font-size: 14px; }
.page-nav { margin-left: auto; display: flex; align-items: center; gap: var(--s2); }
.page-nav a { display: inline-flex; align-items: center; min-height: 32px; padding: 5px 10px; border-radius: 999px; color: var(--ink-2); font-size: 13px; text-decoration: none; white-space: nowrap; }
.page-nav a:hover { background: var(--bg); color: var(--accent-strong); }
.page-nav a[aria-current="page"] { background: var(--accent-tint); color: var(--accent-strong); font-weight: 500; }
.page { width: min(1080px, 100%); margin: 0 auto; padding: var(--s5) var(--s6) 48px; }
.eyebrow { color: var(--accent-strong); font-size: 13px; font-weight: 500; letter-spacing: .06em; text-transform: uppercase; }
h1 { margin: var(--s2) 0 var(--s3); font-size: clamp(28px, 2.5vw, 40px); line-height: 1.15; letter-spacing: -.02em; }
.lead { max-width: 70ch; color: var(--ink-2); }
.panel { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow); }
.card { margin-top: var(--s5); padding: var(--s5); }
.card-head { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: var(--s3); }
.card-head h2 { font-size: 20px; }
.card-sub { margin-top: var(--s1); color: var(--ink-2); font-size: 13px; }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: var(--s2); min-height: 34px; padding: 7px 12px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); background: var(--surface); color: var(--ink); font-size: 13px; font-weight: 500; text-decoration: none; cursor: pointer; white-space: nowrap; }
.btn:hover { border-color: var(--accent); color: var(--accent-strong); }
.btn-primary { border-color: var(--accent-strong); background: var(--accent-strong); color: #fff; }
.btn-primary:hover { background: var(--accent); border-color: var(--accent); color: #fff; }
.btn-sm { min-height: 30px; padding: 4px 10px; }
.btn:disabled { border-color: var(--line); background: var(--bg); color: var(--ink-3); cursor: not-allowed; }
.chips { display: flex; flex-wrap: wrap; gap: var(--s1); margin-top: var(--s4); }
.chip { min-height: 32px; padding: 5px 12px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); color: var(--ink-2); font-size: 13px; cursor: pointer; }
.chip[aria-selected="true"] { border-color: var(--accent); background: var(--accent); color: #fff; font-weight: 500; }
.version-detail { display: flex; align-items: flex-end; justify-content: space-between; flex-wrap: wrap; gap: var(--s3); margin-top: var(--s3); padding: var(--s4); border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--bg); }
.facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s2) var(--s5); }
.facts dt { color: var(--ink-3); font-size: 12px; }
.facts dd { overflow-wrap: anywhere; }
.sections { margin-top: var(--s4); border-top: 1px solid var(--line); }
.section + .section { border-top: 1px solid var(--line); }
.section-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: var(--s2) var(--s3); padding: var(--s3) 0; }
.section-toggle { display: flex; align-items: center; flex-wrap: wrap; gap: var(--s2) var(--s3); min-width: 0; padding: var(--s1) 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.section-code { font-size: 16px; font-weight: 600; }
.section-current { padding: 2px 10px; border-radius: 999px; background: var(--accent-tint); color: var(--accent-strong); font-size: 13px; font-weight: 500; }
.section-meta { color: var(--ink-3); font-size: 13px; }
.section-chevron { flex: none; width: 16px; height: 16px; margin-left: auto; color: var(--ink-3); transition: transform .2s ease; }
.section-toggle[aria-expanded="true"] .section-chevron { transform: rotate(180deg); }
.section-body { padding: 0 0 var(--s3); }
.version-row { display: grid; grid-template-columns: 88px minmax(0, 1fr) auto auto auto; align-items: center; gap: var(--s2) var(--s4); padding: var(--s2) 0; border-top: 1px dashed var(--line); }
.version-label { font-weight: 500; white-space: nowrap; }
.version-file { color: var(--ink-2); font-size: 13px; overflow-wrap: anywhere; }
.version-size, .version-date { color: var(--ink-3); font-size: 13px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.upload-dialog { width: min(520px, calc(100% - 32px)); padding: var(--s5); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: 0 12px 32px rgba(15, 27, 45, .18); }
.upload-dialog::backdrop { background: rgba(15, 27, 45, .4); }
.upload-dialog h3 { font-size: 18px; }
.upload-target { margin-top: var(--s1); color: var(--ink-2); font-size: 13px; }
.upload-file { display: block; margin-top: var(--s4); width: 100%; padding: var(--s3); border: 1px dashed var(--line-strong); border-radius: var(--radius-sm); }
.upload-error { margin-top: var(--s2); color: var(--fail); font-size: 13px; }
.progress { display: flex; align-items: center; gap: var(--s3); margin-top: var(--s4); }
.progress-bar { flex: 1; height: 8px; overflow: hidden; border-radius: 999px; background: var(--line); }
.progress-fill { width: 0; height: 100%; border-radius: inherit; background: var(--accent); transition: width .1s linear; }
.progress-label { min-width: 44px; text-align: right; color: var(--ink-2); font-size: 13px; font-variant-numeric: tabular-nums; }
.dialog-actions { display: flex; justify-content: flex-end; gap: var(--s2); margin-top: var(--s5); }
@media (max-width: 720px) {
  .topbar { padding: 0 var(--s4); gap: var(--s3); }
  .brand-product, .brand-sep, .brand-name { display: none; }
  .page-nav { gap: var(--s1); }
  .page { padding: var(--s4) var(--s4) 32px; }
  .facts { grid-template-columns: minmax(0, 1fr); }
  .version-row { grid-template-columns: 72px minmax(0, 1fr) auto; }
  .version-size, .version-row .btn { display: none; }
}
</style>
</head>
<body>
<header class="topbar">
  <div class="brand"><span class="brand-mark" aria-hidden="true">NW</span><span class="brand-name">Северный берег</span><span class="brand-sep" aria-hidden="true"></span><span class="brand-product">TZ control</span></div>
  <nav class="page-nav" aria-label="Разделы демо"><a href="TZ-control.html">Контроль</a><a href="TZ-structured.html">Структурированное ТЗ</a><a href="TZ-reports.html">Итоги</a><a href="TZ-uploads.html" aria-current="page">Загрузка документов</a></nav>
</header>
<main class="page">
  <p class="eyebrow">Документы проекта</p>
  <h1>Загрузка документов</h1>
  <p class="lead">Техническое задание и проектная документация по разделам. У каждого документа — история версий с датой и временем загрузки.</p>

  <section class="panel card" aria-labelledby="tz-title">
    <div class="card-head">
      <div>
        <h2 id="tz-title">Техническое задание</h2>
        <p class="card-sub" id="tz-sub"></p>
      </div>
      <button type="button" class="btn btn-primary" id="tz-upload">Загрузить новую версию ТЗ</button>
    </div>
    <div class="chips" id="tz-chips" role="tablist" aria-label="Версии ТЗ"></div>
    <div class="version-detail" id="tz-detail"></div>
  </section>

  <section class="panel card" aria-labelledby="sections-title">
    <div class="card-head">
      <div>
        <h2 id="sections-title">Проектная документация</h2>
        <p class="card-sub" id="sections-sub"></p>
      </div>
    </div>
    <div class="sections" id="sections"></div>
  </section>
</main>

<dialog class="upload-dialog" id="upload-dialog" aria-labelledby="upload-title">
  <h3 id="upload-title">Загрузка документа</h3>
  <p class="upload-target" id="upload-target"></p>
  <input type="file" class="upload-file" id="upload-file" accept="application/pdf,.pdf">
  <p class="upload-error" id="upload-error" role="alert" hidden></p>
  <div class="progress" id="upload-progress" hidden>
    <div class="progress-bar"><div class="progress-fill" id="progress-fill"></div></div>
    <span class="progress-label" id="progress-label">0%</span>
  </div>
  <div class="dialog-actions">
    <button type="button" class="btn" id="upload-cancel">Отмена</button>
    <button type="button" class="btn btn-primary" id="upload-start" disabled>Загрузить</button>
  </div>
</dialog>

<script>window.addEventListener('error', (event) => { (window.__demoErrors ??= []).push(event.message); });</script>
<script>
/*__UPLOADS_DATA__*/
const STORE_KEY = 'tz-demo.uploads.v1';
const $ = (id) => document.getElementById(id);
const esc = (value) => String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const pad = (n) => String(n).padStart(2, '0');
const fmtNow = () => {
  const d = new Date();
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fmtSize = (bytes) => bytes >= 1048576
  ? `${(bytes / 1048576).toFixed(1).replace('.', ',')} МБ`
  : `${Math.max(1, Math.round(bytes / 1024))} КБ`;
const plural = (n, one, few, many) => {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
};

// Реестр загрузок: первичное наполнение — seed сборки, дальнейшее состояние — localStorage.
function loadRegistry() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.tz && Array.isArray(parsed.sections)) return parsed;
    }
  } catch (error) {
    console.warn(`Реестр загрузок сброшен: ${error.message}`);
  }
  return structuredClone(SEED);
}
const registry = loadRegistry();
const save = () => localStorage.setItem(STORE_KEY, JSON.stringify(registry));
let selectedTz = registry.tz.versions.at(-1).n;

const CHEVRON = '<svg class="section-chevron" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m4 6 4 4 4-4"/></svg>';

function renderTz() {
  const versions = registry.tz.versions;
  const current = versions.at(-1);
  $('tz-sub').textContent = `${registry.tz.name} · Ревизия №${current.n} · ${current.date}${current.pages ? ` · ${current.pages} стр.` : ''}`;
  $('tz-chips').innerHTML = versions.map((v) =>
    `<button type="button" class="chip" role="tab" aria-selected="${v.n === selectedTz}" data-n="${v.n}">№${v.n}</button>`).join('');
  const v = versions.find((item) => item.n === selectedTz) ?? current;
  $('tz-detail').innerHTML = `
    <dl class="facts">
      <div><dt>Файл</dt><dd>${esc(v.file)}</dd></div>
      <div><dt>Дата документа</dt><dd>${esc(v.date)}</dd></div>
      <div><dt>Загружено</dt><dd>${esc(v.uploadedAt)}</dd></div>
      <div><dt>Размер</dt><dd>${fmtSize(v.size)}${v.pages ? ` · ${v.pages} стр.` : ''}</dd></div>
    </dl>
    ${v.href ? `<a class="btn" href="${v.href}">Открыть PDF</a>` : ''}`;
}

const nextSectionNum = (section) => Math.max(...section.versions.map((v) => v.num)) + 1;

function renderSections() {
  const total = registry.sections.reduce((sum, s) => sum + s.versions.length, 0);
  $('sections-sub').textContent = `${registry.sections.length} ${plural(registry.sections.length, 'раздел', 'раздела', 'разделов')} · ${total} ${plural(total, 'файл', 'файла', 'файлов')}`;
  $('sections').innerHTML = registry.sections.map((section) => {
    const current = section.versions.at(-1);
    return `<div class="section" data-code="${esc(section.code)}">
      <div class="section-row">
        <button type="button" class="section-toggle" aria-expanded="false">
          <span class="section-code">${esc(section.code)}</span>
          <span class="section-current">${esc(current.label)}</span>
          <span class="section-meta">${section.versions.length} ${plural(section.versions.length, 'версия', 'версии', 'версий')} · последняя загрузка ${esc(current.uploadedAt)}</span>
          ${CHEVRON}
        </button>
        <button type="button" class="btn btn-sm section-upload" data-code="${esc(section.code)}">Загрузить версию</button>
      </div>
      <div class="section-body" hidden>
        ${section.versions.slice().reverse().map((v) => `
          <div class="version-row">
            <span class="version-label">${esc(v.label)}</span>
            <span class="version-file">${esc(v.file)}</span>
            <span class="version-size">${fmtSize(v.size)}</span>
            <span class="version-date">${esc(v.uploadedAt)}</span>
            ${v.href ? `<a class="btn btn-sm" href="${v.href}">Открыть PDF</a>` : '<span></span>'}
          </div>`).join('')}
      </div>
    </div>`;
  }).join('');
}

// Диалог загрузки: выбор PDF, симуляция прогресса 2–4 с, запись появляется по завершении.
const dialog = $('upload-dialog');
const fileInput = $('upload-file');
const startBtn = $('upload-start');
let uploadTarget = null;
let cancelSimulation = null;

function openUpload(target) {
  uploadTarget = target;
  $('upload-error').hidden = true;
  $('upload-progress').hidden = true;
  fileInput.value = '';
  startBtn.disabled = true;
  $('upload-target').textContent = target.kind === 'tz'
    ? `Следующая версия: ревизия №${registry.tz.versions.at(-1).n + 1}`
    : `Раздел ${target.code} · следующая версия: изм.${nextSectionNum(registry.sections.find((s) => s.code === target.code))}`;
  dialog.showModal();
}

fileInput.addEventListener('change', () => {
  const file = fileInput.files[0];
  $('upload-error').hidden = true;
  startBtn.disabled = true;
  if (!file) return;
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    $('upload-error').textContent = `«${file.name}» — не PDF. Выберите файл в формате PDF.`;
    $('upload-error').hidden = false;
    return;
  }
  startBtn.disabled = false;
});

startBtn.addEventListener('click', () => {
  const file = fileInput.files[0];
  if (!file || !uploadTarget) return;
  startBtn.disabled = true;
  $('upload-progress').hidden = false;
  const fill = $('progress-fill');
  const label = $('progress-label');
  // Длительность пропорциональна размеру файла: 2–4 с.
  const total = Math.min(4000, Math.max(2000, 1500 + (file.size / 1048576) * 60));
  const started = performance.now();
  const tick = () => {
    const pct = Math.min(100, Math.round(((performance.now() - started) / total) * 100));
    fill.style.width = `${pct}%`;
    label.textContent = `${pct}%`;
    if (pct < 100) {
      const timer = setTimeout(tick, 80);
      cancelSimulation = () => clearTimeout(timer);
      return;
    }
    finishUpload(file);
  };
  tick();
});

function finishUpload(file) {
  const now = fmtNow();
  const record = { file: file.name, size: file.size, date: now.slice(0, 10), uploadedAt: now, href: null, seeded: false };
  if (uploadTarget.kind === 'tz') {
    const n = registry.tz.versions.at(-1).n + 1;
    registry.tz.versions.push({ n, pages: null, ...record });
    selectedTz = n;
    renderTz();
  } else {
    const section = registry.sections.find((s) => s.code === uploadTarget.code);
    const num = nextSectionNum(section);
    section.versions.push({ num, label: `изм.${num}`, ...record });
    renderSections();
  }
  save();
  dialog.close();
}

$('upload-cancel').addEventListener('click', () => { cancelSimulation?.(); dialog.close(); });
dialog.addEventListener('cancel', () => cancelSimulation?.());

$('tz-upload').addEventListener('click', () => openUpload({ kind: 'tz' }));
$('tz-chips').addEventListener('click', (event) => {
  const chip = event.target.closest('.chip');
  if (!chip) return;
  selectedTz = Number(chip.dataset.n);
  renderTz();
});
$('sections').addEventListener('click', (event) => {
  const uploadBtn = event.target.closest('.section-upload');
  if (uploadBtn) {
    openUpload({ kind: 'section', code: uploadBtn.dataset.code });
    return;
  }
  const toggle = event.target.closest('.section-toggle');
  if (toggle) {
    const body = toggle.closest('.section').querySelector('.section-body');
    const expanded = toggle.getAttribute('aria-expanded') === 'true';
    toggle.setAttribute('aria-expanded', String(!expanded));
    body.hidden = expanded;
  }
});

renderTz();
renderSections();
</script>
</body>
</html>
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tz-demo/tools/test/uploads.test.mjs`
Expected: PASS (9 тестов).

- [ ] **Step 5: Commit**

```bash
git add tz-demo/src/uploads.html tz-demo/tools/test/uploads.test.mjs
git commit -m "feat(tz-demo): шаблон страницы «Загрузка документов»"
```

---

### Task 4: Сборка в build.mjs и переход из шапки главной

**Files:**
- Modify: `tz-demo/tools/build.mjs`
- Modify: `tz-demo/src/index.html` (topbar, строка с `help-button`)
- Test: `tz-demo/tools/test/uploads.test.mjs`

**Interfaces:**
- Consumes: `uploadsHtml`, `uploadsSeed` из Task 2; `loadManifest`, `ROOT` из `lib.mjs` (уже импортированы в build.mjs).
- Produces: `tz-demo/TZ-uploads.html` после `node tz-demo/tools/build.mjs`; ссылка `TZ-uploads.html` в шапке собранного `TZ-control.html`.

- [ ] **Step 1: Write the failing test**

Добавить в `tz-demo/tools/test/uploads.test.mjs`:

```js
test('главная страница ссылается на TZ-uploads.html из шапки', () => {
  const index = readFileSync(resolvePath(DEMO, 'src', 'index.html'), 'utf8');
  assert.ok(index.includes('href="TZ-uploads.html"'), 'в шапке главной есть переход на страницу загрузки');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tz-demo/tools/test/uploads.test.mjs`
Expected: FAIL — `в шапке главной есть переход на страницу загрузки`.

- [ ] **Step 3: Wire the build and the topbar button**

В `tz-demo/tools/build.mjs`:

1) Импорт (добавить к существующему импорту из `./reports.mjs`):

```js
import { uploadsHtml, uploadsSeed } from './uploads.mjs';
```

2) Рядом с `REPORTS_OUTPUT`:

```js
const UPLOADS_TEMPLATE = resolve(DEMO, 'src', 'uploads.html');
const UPLOADS_OUTPUT = resolve(DEMO, 'TZ-uploads.html');
const RAW_DOCS = resolve(ROOT, 'NW_documents_raw');
```

3) В блоке `try` (где собираются structured и reports), добавить рядом с присваиваниями `structuredDocument`/`reportsDocument`:

```js
  uploadsDocument = uploadsHtml(
    readFileSync(UPLOADS_TEMPLATE, 'utf8'),
    uploadsSeed({ manifest, drawingsDir: resolve(RAW_DOCS, 'drawings'), tzDir: resolve(RAW_DOCS, 'TZ') }),
  );
```

и перед `try` объявить `let uploadsDocument;` рядом с `let structuredDocument;` / `let reportsDocument;`.

4) После `writeFileSync(REPORTS_OUTPUT, reportsDocument);`:

```js
writeFileSync(UPLOADS_OUTPUT, uploadsDocument);
```

5) В конец, после `console.log` про отчёты:

```js
const uploadSections = uploadsDocument ? JSON.parse(/const SEED = (.*);/.exec(readFileSync(UPLOADS_OUTPUT, 'utf8'))[1]).sections : [];
console.log(`Загрузка документов: разделов ${uploadSections.length}; ${UPLOADS_OUTPUT} (${(readFileSync(UPLOADS_OUTPUT).length / 1024).toFixed(0)} КБ)`);
```

В `tz-demo/src/index.html` в шапке перед кнопкой `help-button` вставить:

```html
  <a class="btn btn-sm" href="TZ-uploads.html" title="Загрузка документов: версии ТЗ и проектной документации">Документы</a>
```

(строка сейчас: `<button type="button" class="btn btn-sm help-button" id="help-button" ...`).

- [ ] **Step 4: Run test and build**

Run: `node --test tz-demo/tools/test/uploads.test.mjs`
Expected: PASS (10 тестов).

Run: `node tz-demo/tools/build.mjs`
Expected: сборка завершается, последние строки включают `Загрузка документов: разделов 10; .../TZ-uploads.html (...)`; создан `tz-demo/TZ-uploads.html`.

Проверить seed в собранной странице:

```bash
node -e "const s=require('fs').readFileSync('tz-demo/TZ-uploads.html','utf8');const d=JSON.parse(/const SEED = (.*);/.exec(s)[1]);console.log(d.tz.versions[0].n, d.sections.length, d.sections.find(x=>x.code==='АР').versions.length)"
```

Expected: `5 10 6`.

- [ ] **Step 5: Commit**

```bash
git add tz-demo/tools/build.mjs tz-demo/src/index.html tz-demo/tools/test/uploads.test.mjs tz-demo/TZ-uploads.html tz-demo/TZ-control.html
git commit -m "feat(tz-demo): страница «Загрузка документов» и переход из шапки"
```

---

## Self-Review

- Покрытие spec: карточка ТЗ (Task 3), переключатель версий (Task 3 chips), карточка разделов (Task 3), диалог с прогресс-баром и отменой (Task 3), seed из реальных данных (Tasks 1–2), сборка и кнопка (Task 4), ошибки сборки на битых именах/пустом каталоге (Task 1), не-PDF и отмена в диалоге (Task 3), тесты (все задачи). Покрыто всё.
- Плейсхолдеров нет; сигнатуры `parseDrawingName`, `collectSections`, `uploadsSeed`, `uploadsHtml`, `UPLOADS_MARKER` согласованы между задачами.
