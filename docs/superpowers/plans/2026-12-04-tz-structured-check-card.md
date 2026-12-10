# Карточка проверки structured-страницы — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Воспроизвести на `TZ-structured.html` предоставленную карточку проверки с локальными демо-результатами и раскрытием «Подробнее» по образцу основного сервиса.

**Architecture:** Существующая чистая функция `structuredHtml` проецирует опциональные demo-поля в автономную страницу. Шаблон один раз создаёт карточки и скрытые зоны результата; кнопки только меняют DOM-состояние, фильтры продолжают переключать `hidden`, сеть и серверные API не используются.

**Tech Stack:** Node.js >=24.9, ESM, `node:test`, статический HTML/CSS/JavaScript, Browser Use, существующий worktree `tz-structured-document`.

## Global Constraints

- Спецификация: `docs/superpowers/specs/2026-12-04-tz-structured-check-card-design.md` в основном workspace.
- Все команды и пути задач относятся к worktree `C:/Users/Lenovo/Desktop/проект SOFT_2/Models FIN/Harness/.worktrees/tz-structured-document`.
- Страница открывается через `file://` и `http://127.0.0.1:4179/TZ-structured.html`, без внешних ресурсов, сетевых запросов и новых зависимостей.
- Демо-результат обозначается видимой подписью «Демо-результат»; настоящая проверка не имитируется.
- `tz-demo/src/index.html` и содержимое `tz-demo/TZ-control.html` не меняются.
- Раскрытие повторяет `.pkg-proof-head` / `setProofOpen`: кликабельна вся шапка, «Подробнее» ↔ «Свернуть», два шеврона, `aria-expanded`, `aria-controls`, `hidden`, поворот 200 мс и reduced motion.
- Собранный `tz-demo/TZ-structured.html` изменяется только через `node tz-demo/tools/build.mjs`.
- Весь пользовательский текст экранируется существующей `esc`; JSON заменяет каждый `<` на `\\u003c`.
- Существующие чужие незакоммиченные изменения не откатываются и не перезаписываются.
- Коммиты не создаются без отдельного явного запроса владельца.
- Файлы завершаются ровно одной новой строкой.

---

### Task 1: Проекция демонстрационных результатов

**Files:**
- Modify: `tz-demo/tools/test/structured.test.mjs`
- Modify: `tz-demo/tools/structured.mjs`

**Interfaces:**
- Consumes: `structuredHtml(template: string, revision: object, manifest: object): string`, существующие записи с опциональным `record.demo`.
- Produces: в `DATA.records` опциональное `demo: { verdict: 'pass' | 'fail' | 'na', fact: string, evidence: string, note: string }`; Task 2 использует только эти поля.

- [ ] **Step 1: Заменить модульный тест полной версией с ожиданиями demo-полей**

Заменить `tz-demo/tools/test/structured.test.mjs` следующим содержимым:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { STRUCTURED_MARKER, STRUCTURED_PART, structuredHtml } from '../structured.mjs';

const TEMPLATE = '<script>\n/*__STRUCTURED_DATA__*/\n</script>';
const MANIFEST = { n: 5, name: 'ТЗ по жилым домам', date: '06.08.2026', pages: 292, firstTextPage: 6, textPages: 47, appendices: 38 };
const FIELDS = ['id', 'section', 'title', 'page', 'domain', 'cls', 'severity', 'approval', 'short', 'rule', 'quote'];
const DEMO = { verdict: 'pass', fact: 'Отсутствует', evidence: '7.3-АР изм. 5 · лист 5', note: '' };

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
  const first = makeRecord({ demo: { ...DEMO, ignored: 'не проецируется' } });
  const second = makeRecord({ id: 'ТЗ5-0117', section: '1.1.1', title: '', short: 'Вторая запись' });
  const foreign = makeRecord({ id: 'ТЗ5-0001', part: 'R1', section: '1.1' });
  const revision = makeRevision([foreign, first, second]);
  const before = structuredClone(revision);
  const data = payloadOf(structuredHtml(TEMPLATE, revision, MANIFEST));
  assert.deepEqual(data.revision, MANIFEST);
  assert.deepEqual(data.part, { id: STRUCTURED_PART, name: 'Глава 1. Архитектурные решения', short: 'Глава 1', topic: 'Архитектурные решения' });
  assert.equal(data.outline.key, STRUCTURED_PART);
  assert.deepEqual(data.records.map((record) => record.id), ['ТЗ5-0116', 'ТЗ5-0117']);
  assert.deepEqual(Object.keys(data.records[0]), [...FIELDS, 'demo']);
  assert.deepEqual(Object.keys(data.records[1]), FIELDS);
  assert.deepEqual(data.records[0].demo, DEMO);
  assert.equal('demo' in data.records[1], false);
  assert.equal('part' in data.records[0], false);
  assert.deepEqual(revision, before);
});

for (const verdict of ['pass', 'fail', 'na']) {
  test(`проецируется вердикт ${verdict}`, () => {
    const data = payloadOf(structuredHtml(TEMPLATE, makeRevision([makeRecord({ demo: { ...DEMO, verdict } })]), MANIFEST));
    assert.equal(data.records[0].demo.verdict, verdict);
  });
}

test('запись без demo остаётся допустимой', () => {
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision(), MANIFEST));
  assert.equal('demo' in data.records[0], false);
});

test('символ < не попадает во встроенный JSON без экранирования', () => {
  const record = makeRecord({ short: 'Порог < 2 </script>', demo: { ...DEMO, evidence: 'лист < 5 </script>' } });
  const html = structuredHtml(TEMPLATE, makeRevision([record]), MANIFEST);
  assert.ok(html.includes('Порог \\u003c 2 \\u003c/script>'));
  assert.ok(html.includes('лист \\u003c 5 \\u003c/script>'));
  assert.equal(html.includes('Порог < 2 </script>'), false);
  assert.equal(html.includes('лист < 5 </script>'), false);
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
  ['demo null', (revision) => { revision.records[0].demo = null; }, TEMPLATE, /ТЗ5-0116.*demo/],
  ['demo массив', (revision) => { revision.records[0].demo = []; }, TEMPLATE, /ТЗ5-0116.*demo/],
  ['неизвестный demo.verdict', (revision) => { revision.records[0].demo = { ...DEMO, verdict: 'other' }; }, TEMPLATE, /ТЗ5-0116.*verdict/],
  ['пустой demo.fact', (revision) => { revision.records[0].demo = { ...DEMO, fact: ' ' }; }, TEMPLATE, /ТЗ5-0116.*fact/],
  ['нетекстовый demo.evidence', (revision) => { revision.records[0].demo = { ...DEMO, evidence: 5 }; }, TEMPLATE, /ТЗ5-0116.*evidence/],
  ['нетекстовый demo.note', (revision) => { revision.records[0].demo = { ...DEMO, note: null }; }, TEMPLATE, /ТЗ5-0116.*note/],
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

Expected: FAIL; первый тест ожидает проецируемое `demo`, а текущая реализация его удаляет. Отдельно фиксируется assertion, а не синтаксическая ошибка теста.

- [ ] **Step 3: Реализовать строгую проекцию demo**

Заменить `tz-demo/tools/structured.mjs` следующим содержимым:

```js
// Проецирует текущую ревизию в автономный документ Главы 1; не читает файлы и не меняет входные данные.
export const STRUCTURED_PART = 'R3-1';
export const STRUCTURED_MARKER = '/*__STRUCTURED_DATA__*/';

const FIELDS = ['id', 'section', 'title', 'page', 'domain', 'cls', 'severity', 'approval', 'short', 'rule', 'quote'];
const DEMO_FIELDS = ['verdict', 'fact', 'evidence', 'note'];
const REQUIRED_TEXT = ['id', 'section', 'domain', 'cls', 'severity', 'short', 'rule', 'quote'];
const CLASSES = new Set(['A', 'B', 'C', 'D', 'E']);
const SEVERITIES = new Set(['blocking', 'recommended', 'approval']);
const DEMO_VERDICTS = new Set(['pass', 'fail', 'na']);

const fail = (message) => {
  throw new Error(`Структурированное ТЗ: ${message}`);
};

function demoOf(record, label) {
  const { demo } = record;
  if (demo === undefined) return undefined;
  if (demo === null || typeof demo !== 'object' || Array.isArray(demo)) fail(`${label}: запись ${record.id} имеет некорректное demo`);
  if (!DEMO_VERDICTS.has(demo.verdict)) fail(`${label}: запись ${record.id} имеет неизвестный demo.verdict ${demo.verdict}`);
  for (const field of ['fact', 'evidence']) {
    if (typeof demo[field] !== 'string' || !demo[field].trim()) fail(`${label}: запись ${record.id} имеет пустое или нетекстовое demo.${field}`);
  }
  if (typeof demo.note !== 'string') fail(`${label}: запись ${record.id} имеет нетекстовый demo.note`);
  return Object.fromEntries(DEMO_FIELDS.map((field) => [field, demo[field]]));
}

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
    if (!SEVERITIES.has(record.severity)) fail(`${label}: запись ${record.id} имеет неизвестную severity ${record.severity}`);
    const projected = Object.fromEntries(FIELDS.map((field) => [field, record[field]]));
    const demo = demoOf(record, label);
    return demo ? { ...projected, demo } : projected;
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

Expected: PASS всех тестов файла, код выхода 0.

---

### Task 2: Карточка референса и раскрытие основного сервиса

**Files:**
- Modify: `tz-demo/src/structured.html:8-136,194-205,252-261,432-469`
- Build: `tz-demo/TZ-structured.html`

**Interfaces:**
- Consumes: `DATA.records[].demo` из Task 1.
- Produces: `[data-record]`, `[data-action="check"]`, `[data-action="remove"]`, `[data-action="toggle-proof"]`, `.req-proof`, `.req-proof-region`; Task 3 проверяет эти элементы.

- [ ] **Step 1: Загрузить обязательные UI-инструкции**

Вызвать `Skill` с `skill: "design"` и применить его к изменению существующей HTML-страницы. Вызвать `Skill` с `skill: "dsh-client-ui-ux"` как проектную точку проверки UI. Не подключать внешние пакеты, шрифты или ресурсы и не менять утверждённую композицию.

- [ ] **Step 2: Добавить цвета действий и вердиктов**

В `:root` сразу после строки `--manual-bg...` вставить:

```css
  --pass-bg: #e3f3ea; --pass-ink: #146c45;
  --fail-bg: #fbe8e8; --fail-ink: #b12f2f;
  --na-bg: #eceff3; --na-ink: #4d5c70;
  --warn: #e07b39; --warn-strong: #c2611d;
```

Сразу после базового `.btn` добавить:

```css
.btn-sm { min-height: 30px; padding: 4px 10px; font-size: 13px; white-space: nowrap; }
.btn-primary { border-color: var(--accent); background: var(--accent); color: #fff; }
.btn-trash { width: 30px; height: 30px; flex: none; padding-inline: 0; border-color: var(--warn); background: var(--warn); color: #fff; }
.btn-trash svg { width: 15px; height: 15px; }
```

- [ ] **Step 3: Заменить стили прежней карточки стилями референса**

Заменить блок от `.requirements` через `.original-place` следующим CSS:

```css
.requirements { display: grid; gap: var(--s2); }
.requirement { overflow: hidden; scroll-margin-top: 80px; }
.req-line { display: grid; grid-template-columns: minmax(150px, .75fr) minmax(0, 1.5fr) auto; gap: var(--s4); align-items: center; padding: var(--s3) var(--s4); }
.req-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--s2) var(--s4); min-width: 0; }
.detail-id { color: var(--ink-3); font-family: var(--mono); font-size: 12px; }
.req-severity { color: var(--ink-2); font-size: 13px; }
.req-title { min-width: 0; font-size: 16px; font-weight: 500; line-height: 1.5; overflow-wrap: anywhere; }
.req-actions { display: flex; align-items: center; justify-content: flex-end; gap: var(--s4); }
.class-label { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 500; }
.cls-badge { display: inline-grid; place-items: center; flex: none; width: 26px; height: 26px; border-radius: 8px; font-size: 13px; font-weight: 500; }
.cls-a { background: var(--c-a-bg); color: var(--c-a-ink); }
.cls-b { background: var(--c-b-bg); color: var(--c-b-ink); }
.cls-c { background: var(--c-c-bg); color: var(--c-c-ink); }
.cls-d { background: var(--c-d-bg); color: var(--c-d-ink); }
.cls-e { background: var(--c-e-bg); color: var(--c-e-ink); }
.tag { display: inline-flex; align-items: center; width: fit-content; padding: 2px 8px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg); color: var(--ink-2); font-size: 12px; font-weight: 500; white-space: nowrap; }
.approval { flex-basis: 100%; border-color: transparent; background: var(--manual-bg); color: var(--manual-ink); }
.verdict { display: inline-flex; align-items: center; flex: none; padding: 3px 10px; border-radius: 999px; font-size: 13px; font-weight: 500; white-space: nowrap; }
.verdict-pass { background: var(--pass-bg); color: var(--pass-ink); }
.verdict-fail { background: var(--fail-bg); color: var(--fail-ink); }
.verdict-na { background: var(--na-bg); color: var(--na-ink); }
.verdict-nd { border: 1px dashed var(--line-strong); background: var(--surface); color: var(--ink-3); }
.req-proof { border-top: 1px solid var(--line); background: var(--bg); }
.req-proof-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--s1) var(--s3); width: 100%; padding: var(--s2) var(--s4); border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.req-proof-fact { display: flex; align-items: baseline; flex: 1 1 320px; flex-wrap: wrap; gap: 2px var(--s2); min-width: 0; overflow-wrap: anywhere; }
.req-proof-fact small { flex-basis: 100%; color: var(--ink-3); font-size: 11px; letter-spacing: .06em; text-transform: uppercase; }
.req-proof-fact b { font-weight: 500; }
.req-proof-source { color: var(--ink-2); font-size: 13px; }
.req-proof-more { display: inline-flex; align-items: center; gap: 4px; color: var(--accent-strong); font-size: 13px; font-weight: 500; white-space: nowrap; }
.req-proof-head svg { flex: none; width: 14px; height: 14px; transition: transform .2s ease; }
.req-proof-head > svg { width: 16px; height: 16px; margin-left: auto; }
.req-proof-head[aria-expanded="true"] svg { transform: rotate(180deg); }
.req-proof-region { display: grid; gap: var(--s3); padding: 0 var(--s4) var(--s3); }
.req-proof-region[hidden] { display: none; }
.req-rule { display: grid; grid-template-columns: 76px minmax(0, 1fr); gap: var(--s3); align-items: baseline; }
.req-rule > span { color: var(--ink-3); font-size: 12px; font-weight: 500; text-transform: uppercase; letter-spacing: .06em; }
code { display: block; padding: 7px 10px; border-radius: var(--radius-sm); background: var(--surface); font: 13px/1.5 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
.req-original { padding: var(--s3) var(--s4); border-left: 3px solid var(--accent); border-radius: 0 var(--radius-sm) var(--radius-sm) 0; background: var(--surface); line-height: 1.55; overflow-wrap: anywhere; }
.req-original-label { margin-bottom: var(--s1); color: var(--ink-3); font-size: 11px; letter-spacing: .06em; text-transform: uppercase; }
.req-meta { display: flex; align-items: center; flex-wrap: wrap; gap: var(--s2) var(--s4); color: var(--ink-2); font-size: 12px; }
.req-note { color: var(--ink-2); font-size: 13px; }
```

В `@media (hover: hover)` добавить:

```css
  .btn-primary:hover { border-color: var(--accent-strong); background: var(--accent-strong); color: #fff; }
  .btn-trash:hover { border-color: var(--warn-strong); background: var(--warn-strong); color: #fff; }
  .req-proof-head:hover { background: var(--na-bg); }
```

В существующий `@media (prefers-reduced-motion: reduce)` добавить:

```css
  .req-proof-head svg { transition: none; }
```

В `@media (max-width: 720px)` заменить прежние `.requirement` / `.req-rule` правила следующими:

```css
  .req-line { grid-template-columns: minmax(0, 1fr); align-items: start; gap: var(--s3); padding: var(--s3); }
  .req-head { grid-column: 1; grid-row: 1; }
  .req-title { grid-column: 1; grid-row: 2; }
  .req-actions { grid-column: 1; grid-row: 3; justify-content: flex-start; gap: var(--s2); }
  .req-proof-head { padding-inline: var(--s3); }
  .req-proof-fact { flex-basis: 100%; }
  .req-proof-region { padding: 0 var(--s3) var(--s3); }
  .req-rule { grid-template-columns: minmax(0, 1fr); gap: var(--s1); }
```

- [ ] **Step 4: Заменить разметку записи и добавить SVG/вердикты**

Заменить строку `const SEVERITY...` следующими константами:

```js
  const SEVERITY = { blocking: 'Обязательное', recommended: 'Рекомендательное', approval: 'Согласование' };
  const VERDICTS = {
    pass: { label: 'Соответствует', tone: 'pass' },
    fail: { label: 'Не соответствует', tone: 'fail' },
    na: { label: 'Неприменимо', tone: 'na' },
    nd: { label: 'Нет данных', tone: 'nd' },
  };
  const CHEVRON_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m4 6 4 4 4-4"/></svg>';
  const TRASH_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4h11"/><path d="M5.5 4V2.5h5V4"/><path d="M4 4v9.5a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 .5-.5V4"/><path d="M6.5 7v4.5M9.5 7v4.5"/></svg>';
```

В `state` добавить набор скрытых корзиной ID:

```js
  const state = { classes: new Set(), removed: new Set(), query: '', open: new Set([root.key]), active: root.key, focus: root.key };
```

Заменить всю функцию `recordHtml` следующей версией:

```js
  function recordHtml(record) {
    const cls = CLASSES[record.cls];
    const demo = record.demo;
    const verdict = VERDICTS[demo?.verdict ?? 'nd'];
    const resultId = `result-${record.id}`;
    const proofId = `proof-${record.id}`;
    const fact = demo
      ? `<b>${esc(demo.fact)}</b><span class="req-proof-source">${esc(demo.evidence)}</span>`
      : '<b>Демонстрационный результат не задан</b>';
    return `<article class="panel requirement" id="${esc(recordAnchor(record))}" data-record="${esc(record.id)}">
      <div class="req-line">
        <div class="req-head"><span class="detail-id">${esc(record.id)}</span><span class="req-severity">${esc(SEVERITY[record.severity])}</span>${record.approval ? '<span class="tag approval">Требует согласования</span>' : ''}</div>
        <p class="req-title">${esc(record.short)}</p>
        <div class="req-actions">
          <button type="button" class="btn btn-sm btn-primary" data-action="check" data-id="${esc(record.id)}" aria-expanded="false" aria-controls="${esc(resultId)}" title="Показать записанный демонстрационный результат">Проверить</button>
          <button type="button" class="btn btn-sm btn-trash" data-action="remove" data-id="${esc(record.id)}" aria-label="Скрыть требование ${esc(record.id)} до сброса" title="Скрыть требование до сброса">${TRASH_ICON}</button>
        </div>
      </div>
      <div class="req-proof" id="${esc(resultId)}" hidden>
        <button type="button" class="req-proof-head" data-action="toggle-proof" data-id="${esc(record.id)}" aria-expanded="false" aria-controls="${esc(proofId)}">
          <span class="req-proof-fact"><small>Демо-результат</small>${fact}</span>
          <span class="verdict verdict-${verdict.tone}">${verdict.label}</span>
          <span class="req-proof-more"><span data-proof-label>Подробнее</span>${CHEVRON_ICON}</span>
          ${CHEVRON_ICON}
        </button>
        <div class="req-proof-region" id="${esc(proofId)}" hidden>
          <div class="req-rule"><span>Правило</span><code>${esc(record.rule)}</code></div>
          <blockquote class="req-original"><p class="req-original-label">Дословно в ТЗ</p>«${esc(record.quote)}»</blockquote>
          <div class="req-meta"><span class="class-label"><span class="cls-badge cls-${record.cls.toLowerCase()}">${record.cls}</span>${esc(cls.name)}</span><span class="tag">${esc(record.domain)}</span><span>п. ${esc(record.section)} · стр. ${record.page}</span></div>
          ${demo?.note ? `<p class="req-note">${esc(demo.note)}</p>` : ''}
        </div>
      </div>
    </article>`;
  }
```

- [ ] **Step 5: Включить локальные действия и сохранить фильтры**

В `applyFilters` заменить вычисление `show`:

```js
      const show = !state.removed.has(item.record.id) && (!state.classes.size || state.classes.has(item.record.cls)) && (!query || item.text.includes(query));
```

Заменить текущий обработчик `document.addEventListener('click', ...)` следующим кодом:

```js
  function setProofOpen(zone, open) {
    const head = zone.querySelector('.req-proof-head');
    const region = zone.querySelector('.req-proof-region');
    head.setAttribute('aria-expanded', String(open));
    region.hidden = !open;
    zone.querySelector('[data-proof-label]').textContent = open ? 'Свернуть' : 'Подробнее';
  }

  document.addEventListener('click', (event) => {
    const action = event.target.closest('[data-action]');
    if (!action) return;
    if (action.dataset.action === 'reset') {
      state.classes.clear();
      state.removed.clear();
      state.query = '';
      $('#search').value = '';
      applyFilters();
      return;
    }
    const card = action.closest('.requirement');
    if (!card) return;
    if (action.dataset.action === 'check') {
      card.querySelector('.req-proof').hidden = false;
      action.setAttribute('aria-expanded', 'true');
      return;
    }
    if (action.dataset.action === 'toggle-proof') {
      setProofOpen(card.querySelector('.req-proof'), action.getAttribute('aria-expanded') !== 'true');
      return;
    }
    if (action.dataset.action === 'remove') {
      const id = action.dataset.id;
      const index = ARTICLES.findIndex((item) => item.record.id === id);
      state.removed.add(id);
      applyFilters();
      const next = ARTICLES.slice(index + 1).find((item) => !item.node.hidden);
      const focusTarget = next?.node.querySelector('[data-action="check"]') ?? $('[data-action="reset"]');
      focusTarget.focus({ preventScroll: true });
    }
  });
```

- [ ] **Step 6: Собрать страницу и проверить модульные тесты**

Run: `node tz-demo/tools/build.mjs`

Expected: код 0; строка `Структурированное ТЗ: Глава 1 — 488 записей`.

Run: `node --test tz-demo/tools/test/*.test.mjs`

Expected: PASS всех тестов, код выхода 0.

---

### Task 3: Браузерная приёмка, адаптивность и итоговый diff

**Files:**
- Test: `tz-demo/TZ-structured.html`
- Modify only for a measured acceptance defect: `tz-demo/src/structured.html`, `tz-demo/tools/structured.mjs`, `tz-demo/tools/test/structured.test.mjs`

**Interfaces:**
- Consumes: собранная страница и селекторы из Task 2.
- Produces: подтверждённые desktop/mobile представления, проверенные действия и список фактически выполненных команд.

- [ ] **Step 1: Проверить неизменность TZ-control и собрать текущую версию**

До сборки и после неё вычислить SHA-256 `tz-demo/TZ-control.html`:

Run: `node -e "const fs=require('fs'),c=require('crypto');console.log(c.createHash('sha256').update(fs.readFileSync('tz-demo/TZ-control.html')).digest('hex'))"`

Run: `node tz-demo/tools/build.mjs`

Повторить команду SHA-256. Expected: оба значения совпадают. Если отличаются, остановиться и сравнить источник/артефакт; не откатывать чужие изменения.

- [ ] **Step 2: Открыть страницу и выполнить функциональную приёмку**

Вызвать `Skill` с `skill: "browser-use:control-browser"`. Открыть `http://127.0.0.1:4179/TZ-structured.html` при viewport 1536×900. После обновления DOM-снимка выполнить в контексте страницы:

```js
(async () => {
  const results = [];
  const assert = (condition, name) => {
    if (!condition) throw new Error(name);
    results.push(name);
  };
  const articles = () => [...document.querySelectorAll('[data-record]')];
  const visible = () => articles().filter((node) => !node.hidden);
  const card = (id) => document.querySelector(`[data-record="${id}"]`);
  const reset = () => document.querySelector('[data-action="reset"]').click();
  const search = (value) => {
    const input = document.querySelector('#search');
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  assert(articles().length === 488 && visible().length === 488, '488 карточек видны исходно');
  assert(articles().every((node) => node.querySelector('.req-proof').hidden), 'все результаты исходно скрыты');

  const target = card('ТЗ5-0118');
  const targetData = DATA.records.find((record) => record.id === 'ТЗ5-0118');
  const check = target.querySelector('[data-action="check"]');
  check.click();
  const proof = target.querySelector('.req-proof');
  assert(!proof.hidden && check.getAttribute('aria-expanded') === 'true', 'Проверить открывает результат и aria-expanded');
  assert(target.querySelector('.verdict-pass').textContent === 'Соответствует', 'показан вердикт pass');
  assert(target.querySelector('.req-proof-fact').textContent.includes(targetData.demo.fact), 'показан сохранённый факт');
  assert(target.querySelector('.req-proof-fact').textContent.includes(targetData.demo.evidence), 'показан сохранённый источник');

  const head = target.querySelector('.req-proof-head');
  const region = target.querySelector('.req-proof-region');
  head.click();
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert(head.getAttribute('aria-expanded') === 'true' && !region.hidden, 'Подробнее раскрывает область');
  assert(head.querySelector('[data-proof-label]').textContent === 'Свернуть', 'подпись меняется на Свернуть');
  assert([...head.querySelectorAll('svg')].every((svg) => getComputedStyle(svg).transform !== 'none'), 'оба шеврона повернуты');
  assert(region.querySelector('code').textContent === targetData.rule, 'в области исходное правило');
  assert(region.querySelector('blockquote').textContent.includes(targetData.quote), 'в области дословная цитата');
  head.click();
  assert(head.getAttribute('aria-expanded') === 'false' && region.hidden && head.querySelector('[data-proof-label]').textContent === 'Подробнее', 'повторный щелчок сворачивает область');
  head.click();
  search('кровля');
  reset();
  assert(head.getAttribute('aria-expanded') === 'true' && !region.hidden && !proof.hidden, 'фильтры сохраняют результат и раскрытие');

  const noDemoData = DATA.records.find((record) => !record.demo);
  const noDemo = card(noDemoData.id);
  noDemo.querySelector('[data-action="check"]').click();
  assert(noDemo.querySelector('.verdict-nd').textContent === 'Нет данных', 'запись без demo получает нейтральный вердикт');
  assert(noDemo.querySelector('.req-proof-fact').textContent.includes('Демонстрационный результат не задан'), 'факт без demo не выдумывается');

  target.querySelector('[data-action="remove"]').click();
  assert(target.hidden && visible().length === 487, 'корзина скрывает карточку и меняет счётчик');
  assert(document.activeElement.dataset.action === 'check', 'фокус переходит к следующей карточке');
  reset();
  assert(!target.hidden && visible().length === 488, 'сброс возвращает скрытую корзиной карточку');
  assert(!proof.hidden && head.getAttribute('aria-expanded') === 'true', 'сброс сохраняет результат и подробности');

  document.querySelector('[data-class="A"]').click();
  assert(visible().length === 109, 'класс A оставляет 109');
  reset();
  search('кровля');
  assert(visible().length === 37, 'поиск кровля оставляет 37');
  search('нет-такого-требования-unique');
  assert(visible().length === 0 && !document.querySelector('#empty').hidden, 'нулевой поиск показывает пустое состояние');
  reset();
  assert(visible().length === 488, 'сброс восстанавливает 488');
  assert(performance.getEntriesByType('resource').length === 0, 'внешних ресурсов нет');
  assert((window.__demoErrors ?? []).length === 0, 'ошибок выполнения нет');
  return { passed: results.length, results, errors: window.__demoErrors ?? [] };
})()
```

Expected: объект с `passed: 25` и пустым `errors`. Если FAIL, исправить конкретный дефект, пересобрать и повторить весь сценарий.

- [ ] **Step 3: Проверить клавиатурное раскрытие**

На `ТЗ5-0118` сфокусировать `.req-proof-head` через реальный locator, нажать Enter, затем Space.

Expected: Enter меняет `aria-expanded` на `true`, Space возвращает `false`; фокус остаётся на той же кнопке, подпись и `hidden` меняются синхронно. Отдельно проверить `:focus-visible` визуально.

- [ ] **Step 4: Проверить четыре размера окна и внешний вид**

Для каждого viewport — 1536×900, 1280×720, 1024×768 и 390×844 — выполнить:

```js
({
  viewport: [innerWidth, innerHeight],
  documentWidth: document.documentElement.scrollWidth,
  horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
  visibleRecords: [...document.querySelectorAll('[data-record]')].filter((node) => !node.hidden).length,
  overflowingCards: [...document.querySelectorAll('[data-record]')].filter((node) => !node.hidden && node.scrollWidth > node.clientWidth + 1).map((node) => node.dataset.record),
  errors: window.__demoErrors ?? [],
})
```

Expected: `visibleRecords: 488`, `horizontalOverflow: false`, пустые `overflowingCards` и `errors` на каждом размере. На широких окнах три колонки; на 390 px блоки идут последовательно: метаданные, требование, затем действия. Серая шапка переносится без наложений.

Сделать emitted screenshots карточки `ТЗ5-0118` с показанным результатом: на 1536×900 с раскрытыми подробностями и на 390×844 в свёрнутом состоянии. Сравнить с предоставленным референсом: расположение ID, критичности, согласования, требования, действий, вердикта, «Подробнее» и двух шевронов.

- [ ] **Step 5: Проверить итоговые тесты и diff**

Run: `node --test tz-demo/tools/test/*.test.mjs`

Expected: PASS после последней правки.

Run: `git diff --check -- tz-demo/src/structured.html tz-demo/tools/structured.mjs tz-demo/tools/test/structured.test.mjs tz-demo/TZ-structured.html`

Expected: пустой вывод, код 0.

Run: `git status --short -- tz-demo`

Expected: изменения только в исходнике structured-страницы, её проекции, тестах, сборочном подключении из прежней задачи и собранном HTML; ранее существовавшие изменения остаются на месте.

Не создавать коммит. Сообщить владельцу ссылку на готовую страницу, фактически выполненные команды, результаты функциональной и визуальной приёмки, а также любые пропущенные проверки с их причиной.
