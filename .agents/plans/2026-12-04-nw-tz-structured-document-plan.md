# Структурированное ТЗ — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Собрать отдельную автономную страницу `tz-demo/TZ-structured.html`, которая показывает Главу 1 ТЗ ревизии 5 как структурированный документ в стилистике текущего демо.

**Architecture:** Существующий `build.mjs` передаёт уже подготовленную текущую ревизию в чистую функцию `structuredHtml`; функция выбирает `R3-1`, валидирует записи и подставляет компактный JSON в новый шаблон. Шаблон один раз строит оглавление и все 488 карточек, после чего фильтры только переключают `hidden`, сохраняя состояние `<details>` и не обращаясь к сети.

**Tech Stack:** Node.js >=24.9, ESM, `node:test`, статический HTML/CSS/JavaScript, нативные `<details>`, ARIA tree, существующие визуальные переменные TZ control.

## Global Constraints

- Спецификация: `.agents/plans/2026-12-04-nw-tz-structured-document-design.md`; охват — только `R3-1`, 488 записей, 46 пунктов с записями, страницы 12–32.
- Не менять `tz-demo/src/index.html`, данные реестра, сервер, маршруты, проверки и навигацию текущего демо.
- Стилистика — текущее демо: Segoe UI, синий акцент, светлые панели, карточки и метки A–E; не имитировать PDF.
- Ведущий текст — `short`, затем `rule`; `quote` находится внутри свёрнутого по умолчанию `<details>`.
- Страница открывается через `file://`, без сервера, внешних ресурсов и новых зависимостей.
- Весь текст реестра экранируется; JSON для `<script>` заменяет каждый `<` на `\\u003c`.
- Файлы завершаются ровно одной новой строкой; комментарии только для нелокальных или неочевидных решений.
- В репозитории уже есть чужие незакоммиченные правки; не перезаписывать и не откатывать их.
- Не создавать коммиты без отдельного явного запроса владельца.

---

### Task 1: Проекция и проверка данных Главы 1

**Files:**
- Create: `tz-demo/tools/structured.mjs`
- Create: `tz-demo/tools/test/structured.test.mjs`

**Interfaces:**
- Consumes: объект текущей ревизии из `buildRevision()` в `tz-demo/tools/build.mjs`; элемент манифеста из `data/tz-revisions.json`.
- Produces: `STRUCTURED_PART: 'R3-1'`, `STRUCTURED_MARKER: '/*__STRUCTURED_DATA__*/'`, `structuredHtml(template: string, revision: object, manifest: object): string`.

- [ ] **Step 1: Написать падающие модульные тесты**

Создать `tz-demo/tools/test/structured.test.mjs` полностью:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { STRUCTURED_MARKER, STRUCTURED_PART, structuredHtml } from '../structured.mjs';

const TEMPLATE = '<script>\n/*__STRUCTURED_DATA__*/\n</script>';
const MANIFEST = { n: 5, name: 'ТЗ по жилым домам', date: '06.08.2026', pages: 292, firstTextPage: 6, textPages: 47, appendices: 38 };
const FIELDS = ['id', 'section', 'title', 'page', 'domain', 'cls', 'severity', 'approval', 'short', 'rule', 'quote'];

function makeRecord(overrides = {}) {
  return {
    id: 'ТЗ5-0116', rev: 5, section: '1.1', title: 'Требования к объемно-планировочным решениям',
    part: STRUCTURED_PART, partName: 'Глава 1. Архитектурные решения', page: 12,
    domain: 'АР', cls: 'D', method: 'process', severity: 'approval', approval: true,
    short: 'Объёмно-планировочные решения согласованы с Заказчиком',
    rule: 'согласовано(Заказчик; объёмно-планировочные решения)',
    quote: 'Объемно-планировочные решения согласовать с Заказчиком',
    ...overrides,
  };
}

function makeRevision(records = [makeRecord()]) {
  return {
    n: 5,
    parts: [
      { id: 'R1', name: 'Раздел 1 «Общие данные»', short: 'Раздел 1', topic: 'Общие данные' },
      { id: STRUCTURED_PART, name: 'Глава 1. Архитектурные решения', short: 'Глава 1', topic: 'Архитектурные решения' },
    ],
    outline: [{ key: STRUCTURED_PART, num: 'Глава 1', title: 'Архитектурные решения', page: 12, children: [] }],
    records,
  };
}

function payloadOf(html) {
  const match = /^<script>\nconst DATA = (.*);\n<\/script>$/.exec(html);
  assert.ok(match, 'маркер заменён одним объявлением DATA');
  return JSON.parse(match[1]);
}

test('выбирается только Глава 1, порядок и исходный объект сохраняются', () => {
  const first = makeRecord({ demo: { verdict: 'pass' } });
  const second = makeRecord({ id: 'ТЗ5-0117', section: '1.1.1', title: '', short: 'Вторая запись' });
  const foreign = makeRecord({ id: 'ТЗ5-0001', part: 'R1', section: '1.1' });
  const revision = makeRevision([foreign, first, second]);
  const before = structuredClone(revision);
  const data = payloadOf(structuredHtml(TEMPLATE, revision, MANIFEST));
  assert.deepEqual(data.revision, MANIFEST);
  assert.deepEqual(data.part, { id: STRUCTURED_PART, name: 'Глава 1. Архитектурные решения', short: 'Глава 1', topic: 'Архитектурные решения' });
  assert.equal(data.outline.key, STRUCTURED_PART);
  assert.deepEqual(data.records.map((record) => record.id), ['ТЗ5-0116', 'ТЗ5-0117']);
  assert.deepEqual(Object.keys(data.records[0]), FIELDS);
  assert.equal('demo' in data.records[0], false);
  assert.equal('part' in data.records[0], false);
  assert.deepEqual(revision, before);
});

test('символ < не попадает во встроенный JSON без экранирования', () => {
  const html = structuredHtml(TEMPLATE, makeRevision([makeRecord({ short: 'Порог < 2 </script>' })]), MANIFEST);
  assert.ok(html.includes('Порог \\u003c 2 \\u003c/script>'));
  assert.equal(html.includes('Порог < 2 </script>'), false);
});

test('пустой title допустим', () => {
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision([makeRecord({ title: '' })]), MANIFEST));
  assert.equal(data.records[0].title, '');
});

const invalidCases = [
  ['нет части', (revision) => { revision.parts = []; }, TEMPLATE, /нет части R3-1/],
  ['нет корня оглавления', (revision) => { revision.outline = []; }, TEMPLATE, /нет корня оглавления R3-1/],
  ['нет записей', (revision) => { revision.records = [makeRecord({ part: 'R1' })]; }, TEMPLATE, /нет записей части R3-1/],
  ['нет маркера', () => {}, '<script></script>', /нет маркера/],
  ['title не строка', (revision) => { revision.records[0].title = null; }, TEMPLATE, /title/],
  ['page не положительное целое', (revision) => { revision.records[0].page = 0; }, TEMPLATE, /page/],
  ['approval не boolean', (revision) => { revision.records[0].approval = null; }, TEMPLATE, /approval/],
  ['неизвестный класс', (revision) => { revision.records[0].cls = 'F'; }, TEMPLATE, /cls/],
  ['неизвестная критичность', (revision) => { revision.records[0].severity = 'other'; }, TEMPLATE, /severity/],
];
for (const [name, mutate, template, expected] of invalidCases) {
  test(`сборка отклоняется: ${name}`, () => {
    const revision = makeRevision();
    mutate(revision);
    assert.throws(() => structuredHtml(template, revision, MANIFEST), expected);
  });
}

for (const field of ['id', 'section', 'domain', 'cls', 'severity', 'short', 'rule', 'quote']) {
  test(`сборка отклоняет пустое ${field}`, () => {
    const revision = makeRevision();
    revision.records[0][field] = '';
    assert.throws(() => structuredHtml(TEMPLATE, revision, MANIFEST), new RegExp(field));
  });
}

test('константы принадлежат согласованному шаблону', () => {
  assert.equal(STRUCTURED_PART, 'R3-1');
  assert.equal(STRUCTURED_MARKER, '/*__STRUCTURED_DATA__*/');
});
```

- [ ] **Step 2: Запустить тест и убедиться в причине FAIL**

Run: `node --test tz-demo/tools/test/structured.test.mjs`
Expected: FAIL с `ERR_MODULE_NOT_FOUND` для `../structured.mjs`; это проверяет, что тест действительно использует новый модуль.

- [ ] **Step 3: Реализовать чистую функцию сборки**

Создать `tz-demo/tools/structured.mjs` полностью:

```js
// Проецирует текущую ревизию в автономный документ Главы 1; не читает файлы и не меняет входные данные.
export const STRUCTURED_PART = 'R3-1';
export const STRUCTURED_MARKER = '/*__STRUCTURED_DATA__*/';

const FIELDS = ['id', 'section', 'title', 'page', 'domain', 'cls', 'severity', 'approval', 'short', 'rule', 'quote'];
const REQUIRED_TEXT = ['id', 'section', 'domain', 'cls', 'severity', 'short', 'rule', 'quote'];
const CLASSES = new Set(['A', 'B', 'C', 'D', 'E']);
const SEVERITIES = new Set(['blocking', 'recommended', 'approval']);

const fail = (message) => {
  throw new Error(`Структурированное ТЗ: ${message}`);
};

/**
 * Встраивает данные Главы 1 в шаблон отдельной страницы.
 * @param {string} template HTML с маркером STRUCTURED_MARKER.
 * @param {object} revision Текущая ревизия, подготовленная buildRevision.
 * @param {object} manifest Элемент манифеста той же ревизии.
 * @returns {string} Автономный HTML с объявлением DATA.
 */
export function structuredHtml(template, revision, manifest) {
  const label = `ревизия ${manifest?.n ?? revision?.n ?? '?'}`;
  if (!template.includes(STRUCTURED_MARKER)) fail(`${label}: в шаблоне нет маркера ${STRUCTURED_MARKER}`);
  const part = revision.parts?.find((item) => item.id === STRUCTURED_PART);
  if (!part) fail(`${label}: нет части ${STRUCTURED_PART}`);
  const outline = revision.outline?.find((node) => node.key === STRUCTURED_PART);
  if (!outline) fail(`${label}: нет корня оглавления ${STRUCTURED_PART}`);
  const selected = revision.records?.filter((record) => record.part === STRUCTURED_PART) ?? [];
  if (!selected.length) fail(`${label}: нет записей части ${STRUCTURED_PART}`);

  const records = selected.map((record) => {
    for (const field of REQUIRED_TEXT) {
      if (typeof record[field] !== 'string' || !record[field].trim()) fail(`${label}: запись ${record.id ?? '?'} имеет пустое или нетекстовое ${field}`);
    }
    if (record.title !== undefined && typeof record.title !== 'string') fail(`${label}: запись ${record.id} имеет нетекстовый title`);
    if (!Number.isInteger(record.page) || record.page <= 0) fail(`${label}: запись ${record.id} имеет некорректный page`);
    if (typeof record.approval !== 'boolean') fail(`${label}: запись ${record.id} имеет небулев approval`);
    if (!CLASSES.has(record.cls)) fail(`${label}: запись ${record.id} имеет неизвестный cls ${record.cls}`);
    if (!SEVERITIES.has(record.severity)) fail(`${label}: запись ${record.id} имеет неизвестный severity ${record.severity}`);
    return Object.fromEntries(FIELDS.map((field) => [field, record[field]]));
  });

  const payload = {
    revision: manifest,
    part: { id: part.id, name: part.name, short: part.short, topic: part.topic },
    outline,
    records,
  };
  const json = JSON.stringify(payload).replace(/</g, '\\u003c');
  return template.replace(STRUCTURED_MARKER, () => `const DATA = ${json};`);
}
```

- [ ] **Step 4: Запустить модульные тесты после реализации**

Run: `node --test tz-demo/tools/test/structured.test.mjs`
Expected: PASS для всех тестов файла; отсутствуют `ERR_MODULE_NOT_FOUND` и assertion errors.

---

### Task 2: Автономный документ и интеграция с общей сборкой

**Files:**
- Create: `tz-demo/src/structured.html`
- Modify: `tz-demo/tools/build.mjs:7-14,215-227,241-252`
- Create: `tz-demo/TZ-structured.html` через сборку, не ручным редактированием

**Interfaces:**
- Consumes: `structuredHtml(template, current, manifest.at(-1))` и `STRUCTURED_PART` из Task 1.
- Produces: автономный HTML с глобальным `DATA`, `window.__demoErrors`, карточками `[data-record]`, пунктами `[data-section]`, ссылками оглавления `[data-node]` и фильтрами `[data-class]`.

- [ ] **Step 1: Загрузить обязательные инструкции для HTML-дизайна**

Вызвать `Skill` с `skill: "design"` и применить его к новой странице. Не менять утверждённую композицию и не подключать внешние пакеты, шрифты или ресурсы.

- [ ] **Step 2: Создать полный шаблон страницы**

Создать `tz-demo/src/structured.html` со следующим содержимым:

```html
<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>NW · Структурированное ТЗ — Глава 1</title>
<style>
:root {
  --accent: #1e88e5; --accent-strong: #1565c0; --accent-tint: #e6f2fd;
  --bg: #f4f6f9; --surface: #fff; --line: #dfe5ec; --line-strong: #c6d0dc;
  --ink: #0f1b2d; --ink-2: #3b4a60; --ink-3: #66768c;
  --manual-bg: #fbf0da; --manual-ink: #8a5714;
  --c-a-bg: #e6f2fd; --c-a-ink: #1565c0; --c-b-bg: #e2f5ee; --c-b-ink: #13835f;
  --c-c-bg: #eceff3; --c-c-ink: #56657a; --c-d-bg: #fbf0da; --c-d-ink: #a5691a;
  --c-e-bg: #e9ecf0; --c-e-ink: #44536a;
  --radius: 10px; --radius-sm: 6px;
  --s1: 4px; --s2: 8px; --s3: 12px; --s4: 16px; --s5: 24px; --s6: 32px;
  --font: "Segoe UI Variable Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --mono: "Cascadia Mono", Consolas, "SF Mono", Menlo, monospace;
  --shadow: 0 1px 2px rgba(15, 27, 45, .06);
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body { margin: 0; font: 15px/1.5 var(--font); color: var(--ink); background: var(--bg); -webkit-font-smoothing: antialiased; }
h1, h2, h3, h4, p, blockquote { margin: 0; }
button, input { font: inherit; }
button { color: inherit; }
a { color: inherit; }
[hidden] { display: none !important; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.visually-hidden { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.topbar { position: sticky; top: 0; z-index: 10; height: 64px; display: flex; align-items: center; gap: var(--s5); padding: 0 var(--s6); background: var(--surface); border-bottom: 1px solid var(--line); }
.brand { display: flex; align-items: center; gap: var(--s2); white-space: nowrap; }
.brand-mark { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 18%; background: var(--accent); color: #fff; font-weight: 700; font-size: 13px; letter-spacing: .5px; }
.brand-name { font-weight: 700; font-size: 17px; }
.brand-sep { width: 1px; height: 20px; background: var(--line-strong); margin: 0 var(--s1); }
.brand-product { color: var(--ink-2); font-size: 14px; }
.demo-badge { margin-left: auto; padding: var(--s1) var(--s3); border-radius: 999px; background: var(--manual-bg); color: var(--manual-ink); font-size: 12px; font-weight: 600; white-space: nowrap; }
.page { width: min(1680px, 100%); margin: 0 auto; padding: var(--s5) var(--s6) 48px; }
.eyebrow { font-size: 13px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--accent-strong); }
h1 { margin: var(--s2) 0 var(--s3); font-size: clamp(28px, 2.5vw, 40px); line-height: 1.15; letter-spacing: -.02em; }
.lead { color: var(--ink-2); max-width: 84ch; }
.summary { margin-top: var(--s2); color: var(--ink-3); font-size: 13px; }
.panel { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow); }
.toolbar { margin-top: var(--s5); padding: var(--s3); display: flex; align-items: center; flex-wrap: wrap; gap: var(--s3); }
.search { position: relative; flex: 1 1 280px; max-width: 460px; }
.search svg { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); width: 16px; height: 16px; color: var(--ink-3); pointer-events: none; }
.search input { width: 100%; padding: 8px 12px 8px 34px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); background: var(--surface); color: var(--ink); }
.search input::placeholder { color: var(--ink-3); }
.filters { display: flex; flex-wrap: wrap; gap: var(--s1); }
.chip { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); color: var(--ink-2); font-size: 13px; cursor: pointer; }
.chip small { color: var(--ink-3); font-variant-numeric: tabular-nums; }
.chip:hover { border-color: var(--accent); color: var(--accent-strong); }
.chip[aria-pressed="true"] { border-color: var(--accent); background: var(--accent-tint); color: var(--accent-strong); font-weight: 600; }
.btn { display: inline-flex; align-items: center; justify-content: center; padding: 7px 12px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); background: var(--surface); color: var(--ink); font-weight: 600; cursor: pointer; }
.btn:hover { border-color: var(--accent); color: var(--accent-strong); }
.btn-ghost { margin-left: auto; border-color: transparent; background: transparent; color: var(--accent-strong); }
.count { color: var(--ink-3); font-size: 13px; white-space: nowrap; }
.layout { display: grid; grid-template-columns: 320px minmax(0, 1fr); align-items: start; gap: var(--s4); margin-top: var(--s4); }
.outline { position: sticky; top: 80px; max-height: calc(100vh - 96px); overflow: auto; padding: var(--s3) var(--s2); }
.outline-title { padding: 0 var(--s2) var(--s2); font-size: 13px; font-weight: 700; }
.outline-hint { padding: 0 var(--s2) var(--s3); color: var(--ink-3); font-size: 12px; }
.tree-group { margin-left: 12px; }
.tree-row { display: flex; align-items: center; gap: 2px; min-height: 30px; border-radius: var(--radius-sm); }
.tree-row:hover { background: var(--bg); }
.tree-node[aria-selected="true"] > .tree-row { background: var(--accent-tint); box-shadow: inset 3px 0 0 var(--accent); }
.twisty { flex: none; width: 24px; height: 28px; padding: 0; border: 0; background: transparent; color: var(--ink-3); cursor: pointer; }
.twisty-spacer { flex: none; width: 24px; }
.tree-link { flex: 1; min-width: 0; padding: 5px 2px; color: var(--ink-2); font-size: 13px; line-height: 1.35; text-decoration: none; overflow-wrap: anywhere; }
.tree-node[aria-selected="true"] > .tree-row .tree-link { color: var(--accent-strong); font-weight: 600; }
.tree-num { margin-right: 4px; font-weight: 600; }
.tree-count { flex: none; padding-right: 6px; color: var(--ink-3); font-size: 12px; font-variant-numeric: tabular-nums; }
.document { min-width: 0; display: grid; gap: var(--s4); scroll-margin-top: 80px; }
.doc-section { min-width: 0; scroll-margin-top: 80px; }
.section-head { display: flex; align-items: baseline; gap: var(--s3); margin: var(--s3) 0; }
.section-head h2 { font-size: 22px; line-height: 1.3; }
.section-head h3 { font-size: 18px; line-height: 1.35; }
.section-head h4 { font-size: 16px; line-height: 1.4; }
.section-num { color: var(--accent-strong); }
.section-count { flex: none; color: var(--ink-3); font-size: 12px; }
.doc-children { display: grid; gap: var(--s2); margin-left: var(--s4); }
.requirements { display: grid; gap: var(--s2); }
.requirement { padding: var(--s4); scroll-margin-top: 80px; }
.req-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--s2); margin-bottom: var(--s2); }
.detail-id { color: var(--ink-3); font-family: var(--mono); font-size: 12px; }
.class-label { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; }
.cls-badge { display: inline-grid; place-items: center; width: 26px; height: 26px; border-radius: 8px; font-size: 13px; font-weight: 700; }
.cls-a { background: var(--c-a-bg); color: var(--c-a-ink); }
.cls-b { background: var(--c-b-bg); color: var(--c-b-ink); }
.cls-c { background: var(--c-c-bg); color: var(--c-c-ink); }
.cls-d { background: var(--c-d-bg); color: var(--c-d-ink); }
.cls-e { background: var(--c-e-bg); color: var(--c-e-ink); }
.req-title { font-size: 16px; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
.req-rule { display: grid; grid-template-columns: 76px minmax(0, 1fr); gap: var(--s3); align-items: baseline; margin-top: var(--s3); }
.req-rule > span { color: var(--ink-3); font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; }
code { display: block; padding: 7px 10px; border-radius: var(--radius-sm); background: var(--bg); font: 13px/1.5 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
.req-meta { display: flex; flex-wrap: wrap; gap: var(--s2) var(--s4); margin-top: var(--s3); color: var(--ink-2); font-size: 12px; }
.tag { display: inline-flex; padding: 2px 8px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg); font-weight: 600; }
.approval { background: var(--manual-bg); color: var(--manual-ink); border-color: transparent; }
.original { margin-top: var(--s3); border-top: 1px solid var(--line); padding-top: var(--s2); }
.original summary { width: fit-content; color: var(--accent-strong); font-size: 13px; font-weight: 600; cursor: pointer; }
.original blockquote { margin-top: var(--s3); padding: var(--s3) var(--s4); border-left: 3px solid var(--accent); border-radius: 0 var(--radius-sm) var(--radius-sm) 0; background: var(--bg); line-height: 1.55; }
.original-place { margin-top: var(--s2); color: var(--ink-3); font-size: 12px; }
.empty-state { padding: 48px var(--s5); text-align: center; }
.empty-state b { display: block; margin-bottom: var(--s2); font-size: 18px; }
.empty-state span { display: block; margin-bottom: var(--s4); color: var(--ink-3); }
.template-note { max-width: 720px; margin: 48px auto; padding: var(--s5); }
.template-note p + p { margin-top: var(--s3); }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
@media (max-width: 1180px) {
  .layout { grid-template-columns: minmax(0, 1fr); }
  .outline { position: static; max-height: 320px; }
}
@media (max-width: 720px) {
  .topbar { padding: 0 var(--s4); gap: var(--s3); }
  .brand-name { font-size: 15px; }
  .brand-product, .brand-sep { display: none; }
  .demo-badge { padding-inline: var(--s2); }
  .page { padding: var(--s4) var(--s3) 32px; }
  .search { max-width: none; flex-basis: 100%; }
  .count { order: 3; }
  .btn-ghost { margin-left: 0; }
  .doc-children { margin-left: 0; }
  .requirement { padding: var(--s3); }
  .req-rule { grid-template-columns: minmax(0, 1fr); gap: var(--s1); }
}
</style>
</head>
<body>
<header class="topbar">
  <div class="brand"><span class="brand-mark" aria-hidden="true">NW</span><span class="brand-name">Северный берег</span><span class="brand-sep" aria-hidden="true"></span><span class="brand-product">TZ control</span></div>
  <span class="demo-badge">Структурированное ТЗ</span>
</header>
<main class="page">
  <section aria-labelledby="part-title">
    <p class="eyebrow" id="revision-label"></p>
    <h1 id="part-title"></h1>
    <p class="lead">Сначала — нормализованная формулировка и правило проверки. Дословная формулировка исходного ТЗ раскрывается у каждого требования.</p>
    <p class="summary" id="part-summary"></p>
  </section>
  <div class="panel toolbar" aria-label="Поиск и фильтры">
    <label class="search">
      <span class="visually-hidden">Поиск по структурированному ТЗ</span>
      <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3.5 3.5"/></svg>
      <input id="search" type="search" placeholder="Поиск: текст, пункт, ID" autocomplete="off">
    </label>
    <div class="filters" id="class-filters" role="group" aria-label="Класс требования"></div>
    <span class="count" id="result-count" aria-live="polite"></span>
    <button type="button" class="btn btn-ghost" data-action="reset">Сбросить</button>
  </div>
  <div class="layout">
    <aside class="panel outline" aria-label="Оглавление Главы 1">
      <div class="outline-title">Оглавление главы</div>
      <div class="outline-hint">Клик по пункту ведёт к его требованиям. Стрелки ↑ ↓ ← → работают в дереве.</div>
      <div id="outline-tree" role="tree" aria-label="Пункты Главы 1"></div>
    </aside>
    <div>
      <div class="document" id="document"></div>
      <div class="panel empty-state" id="empty" hidden><b>По этим условиям требований нет</b><span>Измените запрос или сбросьте фильтры.</span><button type="button" class="btn" data-action="reset">Сбросить фильтры</button></div>
    </div>
  </div>
</main>
<script>
window.addEventListener('error', (event) => { (window.__demoErrors ??= []).push(event.message); });
</script>
<script>
/*__STRUCTURED_DATA__*/
(() => {
  'use strict';
  if (typeof DATA === 'undefined') {
    document.body.innerHTML = '<main><div class="panel template-note"><p><b>Это шаблон структурированного ТЗ — данные не встроены.</b></p><p>Рабочая страница собирается в <code>tz-demo/TZ-structured.html</code> командой <code>node tz-demo/tools/build.mjs</code>.</p></div></main>';
    return;
  }

  const $ = (selector) => document.querySelector(selector);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const fold = (value) => String(value ?? '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  const plural = (n, one, few, many) => {
    const m10 = n % 10;
    const m100 = n % 100;
    return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
  };
  const CLASS_ORDER = ['A', 'B', 'C', 'D', 'E'];
  const CLASSES = {
    A: { name: 'Параметрические', short: 'параметры' },
    B: { name: 'Наличие и условия', short: 'наличие' },
    C: { name: 'Состав документации', short: 'документы' },
    D: { name: 'Согласования', short: 'согласования' },
    E: { name: 'Экспертные', short: 'экспертиза' },
  };
  const SEVERITY = { blocking: 'Обязательное', recommended: 'Рекомендательное', approval: 'Согласование' };
  const records = DATA.records;
  const root = DATA.outline;
  const state = { classes: new Set(), query: '', open: new Set([root.key]), active: root.key, focus: root.key };
  const nodeAnchor = (node) => `node-${node.key}`;
  const recordAnchor = (record) => `record-${record.id}`;
  const NODES = [];
  const NODE_BY_KEY = new Map();
  const PARENT = new Map();
  const COUNTS = new Map();
  const OWN = new Map();

  for (const record of records) {
    const key = `${DATA.part.id}|${record.section}`;
    if (!OWN.has(key)) OWN.set(key, []);
    OWN.get(key).push(record);
  }
  function indexTree(node, parent = null) {
    NODES.push(node);
    NODE_BY_KEY.set(node.key, node);
    PARENT.set(node.key, parent);
    for (const child of node.children) indexTree(child, node.key);
  }
  function countTree(node) {
    const count = (OWN.get(node.key)?.length ?? 0) + node.children.reduce((sum, child) => sum + countTree(child), 0);
    COUNTS.set(node.key, count);
    return count;
  }
  indexTree(root);
  countTree(root);
  const NODE_BY_HASH = new Map(NODES.flatMap((node) => {
    const id = nodeAnchor(node);
    return [[id, node.key], [encodeURIComponent(id), node.key]];
  }));

  $('#revision-label').textContent = `${DATA.revision.name} · ревизия ${DATA.revision.n} от ${DATA.revision.date}`;
  $('#part-title').textContent = `${DATA.part.short}. ${DATA.part.topic}`;
  const sections = new Set(records.map((record) => record.section)).size;
  const firstPage = Math.min(...records.map((record) => record.page));
  const lastPage = Math.max(...records.map((record) => record.page));
  $('#part-summary').textContent = `${records.length} ${plural(records.length, 'требование', 'требования', 'требований')} · ${sections} ${plural(sections, 'пункт', 'пункта', 'пунктов')} · страницы ${firstPage}–${lastPage}`;

  $('#class-filters').innerHTML = [
    `<button type="button" class="chip" data-class="" aria-pressed="true">Все</button>`,
    ...CLASS_ORDER.map((cls) => {
      const count = records.filter((record) => record.cls === cls).length;
      return `<button type="button" class="chip" data-class="${cls}" aria-pressed="false">${cls} · ${CLASSES[cls].short}<small>${count}</small></button>`;
    }),
  ].join('');

  function recordHtml(record) {
    const cls = CLASSES[record.cls];
    return `<article class="panel requirement" id="${esc(recordAnchor(record))}" data-record="${esc(record.id)}">
      <div class="req-head"><span class="detail-id">${esc(record.id)}</span><span class="class-label"><span class="cls-badge cls-${record.cls.toLowerCase()}">${record.cls}</span>${esc(cls.name)}</span></div>
      <p class="req-title">${esc(record.short)}</p>
      <div class="req-rule"><span>Правило</span><code>${esc(record.rule)}</code></div>
      <div class="req-meta"><span class="tag">${esc(record.domain)}</span><span>стр. ${record.page}</span><span>${esc(SEVERITY[record.severity])}</span>${record.approval ? '<span class="tag approval">Требует согласования</span>' : ''}</div>
      <details class="original"><summary>Дословно в ТЗ</summary><blockquote>«${esc(record.quote)}»</blockquote><p class="original-place">п. ${esc(record.section)} · стр. ${record.page}</p></details>
    </article>`;
  }

  function sectionHtml(node, depth) {
    const tag = depth === 0 ? 'h2' : depth === 1 ? 'h3' : 'h4';
    const own = OWN.get(node.key) ?? [];
    return `<section class="doc-section" id="${esc(nodeAnchor(node))}" data-section="${esc(node.key)}">
      <div class="section-head"><${tag}><span class="section-num">${esc(node.num)}</span> ${esc(node.title)}</${tag}><span class="section-count">${COUNTS.get(node.key)}</span></div>
      ${own.length ? `<div class="requirements">${own.map(recordHtml).join('')}</div>` : ''}
      ${node.children.length ? `<div class="doc-children">${node.children.map((child) => sectionHtml(child, depth + 1)).join('')}</div>` : ''}
    </section>`;
  }

  const documentNode = $('#document');
  documentNode.id = nodeAnchor(root);
  documentNode.innerHTML = `${(OWN.get(root.key) ?? []).map(recordHtml).join('')}${root.children.map((node) => sectionHtml(node, 0)).join('')}`;

  function treeNodeHtml(node, level) {
    const branch = node.children.length > 0;
    const expanded = state.open.has(node.key);
    return `<div class="tree-node" role="treeitem" aria-level="${level}" aria-selected="${state.active === node.key}"${branch ? ` aria-expanded="${expanded}"` : ''}>
      <div class="tree-row">
        ${branch ? `<button type="button" class="twisty" tabindex="-1" data-toggle="${esc(node.key)}" aria-label="${expanded ? 'Свернуть' : 'Развернуть'}: ${esc(node.num)} ${esc(node.title)}">${expanded ? '▾' : '▸'}</button>` : '<span class="twisty-spacer" aria-hidden="true"></span>'}
        <a class="tree-link" tabindex="${state.focus === node.key ? 0 : -1}" href="#${encodeURIComponent(nodeAnchor(node))}" data-node="${esc(node.key)}"><span class="tree-num">${esc(node.num)}</span>${esc(node.title)}</a>
        <span class="tree-count">${COUNTS.get(node.key)}</span>
      </div>
      ${branch && expanded ? `<div class="tree-group" role="group">${node.children.map((child) => treeNodeHtml(child, level + 1)).join('')}</div>` : ''}
    </div>`;
  }

  const outlineNode = $('#outline-tree');
  function renderOutline() {
    outlineNode.innerHTML = treeNodeHtml(root, 1);
  }
  function focusNode(key) {
    outlineNode.querySelector(`a[data-node="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  }
  function openBranch(key) {
    state.open.add(key);
    for (let parent = PARENT.get(key); parent; parent = PARENT.get(parent)) state.open.add(parent);
  }
  function renderAndFocus(key) {
    state.focus = key;
    renderOutline();
    focusNode(key);
  }
  renderOutline();

  outlineNode.addEventListener('click', (event) => {
    const toggle = event.target.closest('[data-toggle]');
    if (toggle) {
      const key = toggle.dataset.toggle;
      if (state.open.has(key)) state.open.delete(key);
      else state.open.add(key);
      renderAndFocus(key);
      return;
    }
    const link = event.target.closest('a[data-node]');
    if (!link) return;
    event.preventDefault();
    const key = link.dataset.node;
    state.active = key;
    openBranch(key);
    renderAndFocus(key);
    const target = document.getElementById(nodeAnchor(NODE_BY_KEY.get(key)));
    if (!target) return;
    location.hash = encodeURIComponent(target.id);
    target.scrollIntoView({ block: 'start' });
  });

  outlineNode.addEventListener('keydown', (event) => {
    const link = event.target.closest('a[data-node]');
    if (!link) return;
    const key = link.dataset.node;
    const node = NODE_BY_KEY.get(key);
    const links = [...outlineNode.querySelectorAll('a[data-node]')].filter((item) => item.getClientRects().length);
    const index = links.indexOf(link);
    let next = null;
    if (event.key === 'ArrowDown') next = links[index + 1]?.dataset.node;
    else if (event.key === 'ArrowUp') next = links[index - 1]?.dataset.node;
    else if (event.key === 'Home') next = links[0]?.dataset.node;
    else if (event.key === 'End') next = links.at(-1)?.dataset.node;
    else if (event.key === 'ArrowRight' && node.children.length) {
      if (!state.open.has(key)) state.open.add(key);
      else next = node.children[0].key;
    } else if (event.key === 'ArrowLeft') {
      if (state.open.has(key) && node.children.length) state.open.delete(key);
      else next = PARENT.get(key);
    } else if (event.key === ' ') {
      event.preventDefault();
      link.click();
      return;
    } else return;
    event.preventDefault();
    renderAndFocus(next ?? key);
  });

  const ARTICLES = records.map((record) => {
    const node = NODE_BY_KEY.get(`${DATA.part.id}|${record.section}`);
    return {
      record,
      node: document.getElementById(recordAnchor(record)),
      text: fold([record.id, record.section, node?.num, node?.title, record.title, record.short, record.rule, record.quote, record.domain].join(' ')),
    };
  });
  const SECTIONS = [...documentNode.querySelectorAll('[data-section]')].reverse();

  function applyFilters() {
    const query = fold(state.query);
    let visible = 0;
    for (const item of ARTICLES) {
      const show = (!state.classes.size || state.classes.has(item.record.cls)) && (!query || item.text.includes(query));
      item.node.hidden = !show;
      if (show) visible += 1;
    }
    for (const section of SECTIONS) section.hidden = !section.querySelector('.requirement:not([hidden])');
    documentNode.hidden = visible === 0;
    $('#empty').hidden = visible !== 0;
    $('#result-count').textContent = `Показано ${visible} из ${records.length}`;
    for (const button of $('#class-filters').querySelectorAll('[data-class]')) {
      const cls = button.dataset.class;
      button.setAttribute('aria-pressed', String(cls ? state.classes.has(cls) : state.classes.size === 0));
    }
  }

  $('#class-filters').addEventListener('click', (event) => {
    const button = event.target.closest('[data-class]');
    if (!button) return;
    const cls = button.dataset.class;
    if (!cls) state.classes.clear();
    else if (state.classes.has(cls)) state.classes.delete(cls);
    else state.classes.add(cls);
    applyFilters();
  });
  $('#search').addEventListener('input', (event) => {
    state.query = event.target.value;
    applyFilters();
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest('[data-action="reset"]')) return;
    state.classes.clear();
    state.query = '';
    $('#search').value = '';
    applyFilters();
  });

  function syncHash() {
    const key = NODE_BY_HASH.get(location.hash.slice(1));
    if (!key) return;
    const restoreFocus = outlineNode.contains(document.activeElement);
    state.active = key;
    state.focus = key;
    openBranch(key);
    renderOutline();
    if (restoreFocus) focusNode(key);
  }
  window.addEventListener('hashchange', syncHash);
  applyFilters();
  syncHash();
})();
</script>
</body>
</html>
```

- [ ] **Step 3: Подключить второй выход к `build.mjs`**

Добавить импорт после импорта `./lib.mjs`:

```js
import { STRUCTURED_PART, structuredHtml } from './structured.mjs';
```

Добавить константы после `OUTPUT`:

```js
const STRUCTURED_TEMPLATE = resolve(DEMO, 'src', 'structured.html');
const STRUCTURED_OUTPUT = resolve(DEMO, 'TZ-structured.html');
```

Сразу после существующего `writeFileSync(OUTPUT, template.replace(...))` вставить:

```js
let structuredDocument;
try {
  structuredDocument = structuredHtml(readFileSync(STRUCTURED_TEMPLATE, 'utf8'), current, manifest.at(-1));
} catch (error) {
  fail(error.message);
}
writeFileSync(STRUCTURED_OUTPUT, structuredDocument);
```

После существующей строки `Собрано: ...` добавить отдельный итог:

```js
const structuredCount = current.records.filter((record) => record.part === STRUCTURED_PART).length;
console.log(`Структурированное ТЗ: Глава 1 — ${structuredCount} записей; ${STRUCTURED_OUTPUT} (${(readFileSync(STRUCTURED_OUTPUT).length / 1024).toFixed(0)} КБ)`);
```

Не перемещать и не переписывать остальную логику `build.mjs`.

- [ ] **Step 4: Собрать обе страницы**

Перед сборкой сохранить хеш уже существующего рабочего HTML, чтобы отличить новую функциональность от чужих правок:

Run: `node -e "const fs=require('fs'),c=require('crypto');console.log(c.createHash('sha256').update(fs.readFileSync('tz-demo/TZ-control.html')).digest('hex'))"`
Expected: один SHA-256; сохранить его в журнале выполнения.

Run: `node tz-demo/tools/build.mjs`
Expected: завершение с кодом 0; существующие строки итога плюс `Структурированное ТЗ: Глава 1 — 488 записей; ...TZ-structured.html`.

Run: `node -e "const fs=require('fs'),c=require('crypto');console.log(c.createHash('sha256').update(fs.readFileSync('tz-demo/TZ-control.html')).digest('hex'))"`
Expected: SHA-256 совпадает с предсборочным. Если отличается, остановиться и сравнить источник и артефакт; не откатывать чужие изменения.

- [ ] **Step 5: Запустить все тесты демо**

Run: `node --test tz-demo/tools/test/*.test.mjs`
Expected: PASS всех существующих и новых тестов; код выхода 0.

---

### Task 3: Браузерная приёмка, адаптивность и финальная проверка

**Files:**
- Test: `tz-demo/TZ-structured.html`
- Modify only if a measured acceptance defect requires it: `tz-demo/src/structured.html`
- Rebuild after any source correction: `tz-demo/TZ-structured.html`

**Interfaces:**
- Consumes: собранный файл из Task 2 и browser automation через `browser-use:control-browser`.
- Produces: проверенные desktop/mobile представления и журнал выполненных проверок; новых runtime API нет.

- [ ] **Step 1: Открыть локальный файл в браузере**

Вызвать `Skill` с `skill: "browser-use:control-browser"`, открыть `file:///C:/Users/Lenovo/Desktop/%D0%BF%D1%80%D0%BE%D0%B5%D0%BA%D1%82%20SOFT_2/Models%20FIN/Harness/tz-demo/TZ-structured.html` при viewport 1536×900. Если браузерный драйвер не принимает `file://`, открыть тот же путь через его поддерживаемый локальный механизм; не запускать сервер только ради страницы.

Expected: заголовок «Глава 1. Архитектурные решения», слева оглавление, справа документ; внешних сетевых запросов нет.

- [ ] **Step 2: Выполнить функциональную приёмку одним скриптом в контексте страницы**

Выполнить через браузерный инструмент следующий JavaScript. Он использует только реальные клики и события страницы, не изменяет исходные данные:

```js
(() => {
  const results = [];
  const assert = (condition, name) => {
    if (!condition) throw new Error(name);
    results.push(name);
  };
  const articles = () => [...document.querySelectorAll('[data-record]')];
  const visible = () => articles().filter((node) => !node.hidden);
  const search = (value) => {
    const input = document.querySelector('#search');
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const reset = () => document.querySelector('[data-action="reset"]').click();
  const classClick = (value) => document.querySelector(`[data-class="${value}"]`).click();
  const nodeClick = (key) => document.querySelector(`a[data-node="${key}"]`).click();

  assert(articles().length === 488, '488 карточек встроены');
  assert(visible().length === 488, '488 карточек видны исходно');
  assert(articles().every((node) => !node.querySelector('details').open), 'все цитаты исходно свёрнуты');
  classClick('A');
  assert(visible().length === 109, 'класс A оставляет 109');
  reset();
  search('кровля');
  assert(visible().length === 37, 'поиск «кровля» оставляет 37');
  classClick('A');
  assert(visible().length > 0 && visible().length < 37 && visible().every((node) => node.querySelector('.cls-badge').textContent === 'A'), 'поиск и класс применяются вместе');
  reset();
  assert(visible().length === 488, 'сброс возвращает 488');

  nodeClick('R3-1|1.3');
  nodeClick('R3-1|1.3.4');
  assert(document.getElementById('node-R3-1|1.3.4') !== null && decodeURIComponent(location.hash.slice(1)) === 'node-R3-1|1.3.4', 'пункт 1.3.4 существует и оглавление ведёт к его якорю');
  nodeClick('R3-1|1.8');
  nodeClick('R3-1|1.8.4');
  assert(document.getElementById('node-R3-1|1.8.4') !== null && decodeURIComponent(location.hash.slice(1)) === 'node-R3-1|1.8.4', 'групповой пункт 1.8.4 существует и получает якорь');

  const first = articles()[0];
  const record = DATA.records.find((item) => item.id === first.dataset.record);
  first.querySelector('summary').click();
  assert(first.querySelector('details').open, 'цитата раскрывается');
  assert(first.querySelector('blockquote').textContent === `«${record.quote}»`, 'цитата дословная');
  search('кровля');
  reset();
  assert(first.querySelector('details').open, 'фильтры сохраняют раскрытие цитаты');

  search('нет-такого-требования-unique');
  assert(visible().length === 0 && !document.querySelector('#empty').hidden, 'нулевой поиск показывает пустое состояние');
  reset();
  location.hash = '#unknown-node';
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  assert(visible().length === 488, 'неизвестный hash не меняет документ');
  assert((window.__demoErrors ?? []).length === 0, 'ошибок выполнения нет');
  assert(performance.getEntriesByType('resource').length === 0, 'внешних ресурсов нет');
  return { passed: results.length, results, errors: window.__demoErrors ?? [] };
})()
```

Expected: объект с `passed: 16` и пустым `errors`; при FAIL исправить конкретный дефект в `src/structured.html`, пересобрать и повторить весь скрипт.

- [ ] **Step 3: Проверить клавиатуру и фокус**

В браузере сфокусировать ссылку корня дерева и последовательно выполнить ArrowDown, ArrowRight, ArrowLeft, Home, End, Space.

Expected: фокус остаётся видимым и не покидает документ без перехода по Tab; ArrowDown/ArrowUp двигаются по видимым узлам, ArrowRight раскрывает или входит в дочерний узел, ArrowLeft сворачивает или поднимается к родителю, Home/End выбирают границы видимого дерева, Space активирует пункт; `window.__demoErrors` остаётся пустым.

- [ ] **Step 4: Проверить четыре размера окна**

Для каждого viewport — 1536×900, 1280×720, 1024×768 и 390×844 — выполнить:

```js
({
  viewport: [innerWidth, innerHeight],
  documentWidth: document.documentElement.scrollWidth,
  horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
  visibleRecords: [...document.querySelectorAll('[data-record]')].filter((node) => !node.hidden).length,
  errors: window.__demoErrors ?? [],
})
```

Expected: `visibleRecords: 488`, `horizontalOverflow: false`, пустой `errors` на каждом размере. На 1536 и 1280 оглавление слева и ограничено высотой окна; на 1024 и 390 оно находится над документом и не перекрывает карточки. Длинные `short`, `rule`, `quote` переносятся. Если измерение показывает переполнение, исправить только соответствующий CSS и повторить все четыре измерения.

- [ ] **Step 5: Проверить итоговый diff и гигиену файлов**

Run: `git diff --check -- .agents/plans/2026-12-04-nw-tz-structured-document-design.md .agents/plans/2026-12-04-nw-tz-structured-document-plan.md tz-demo/src/structured.html tz-demo/tools/structured.mjs tz-demo/tools/build.mjs tz-demo/tools/test/structured.test.mjs tz-demo/TZ-structured.html`
Expected: пустой вывод и код 0.

Run: `git status --short -- tz-demo .agents/plans/2026-12-04-nw-tz-structured-document-design.md .agents/plans/2026-12-04-nw-tz-structured-document-plan.md`
Expected: новая страница, её исходник, модуль и тест видны отдельно; ранее существовавшие изменения остаются на месте.

Run: `node --test tz-demo/tools/test/*.test.mjs`
Expected: повторный PASS после последней возможной правки; код 0.

Не создавать коммит. Сообщить владельцу путь к готовому HTML, фактически выполненные команды и результаты браузерной приёмки.
