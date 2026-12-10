# 运行 PDF 报告注册表——Implementation Plan

[English](2026-12-05-tz-pdf-report-registry.md) | 中文

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建自治页面 `TZ-reports.html`，显示来自 `tz-demo/runs` 的真实协议和附件、文件状态与检查结果，并提供与 `TZ-structured.html` 的双向导航。

**Architecture:** `reports.mjs` 校验输入记录并将其纯投影到 `DATA.runs`；`build.mjs` 扫描运行的直接目录，读取 PDF 大小与签名，并将 JSON 嵌入新模板。页面只使用 PDF 相对链接，`serve.mjs` 以 `application/pdf` 返回文件。

**Tech Stack:** Node.js >=24.9、ESM、`node:test`、无依赖的静态 HTML/CSS/JavaScript、现有 `tz-structured-document` worktree、Browser Use 和 design audit。

**Specification:** 主 workspace 中的 `docs/superpowers/specs/2026-12-05-tz-pdf-report-registry-design.md`；俄语和中文版本具有同等效力。

## 全局约束

- 除非明确指出主 workspace，所有任务命令均从 `C:/Users/Lenovo/Desktop/проект SOFT_2/Models FIN/Harness/.worktrees/tz-structured-document` 执行。
- 不回滚或覆盖现有未提交更改；`TZ-structured.html` 只能通过 `node tz-demo/tools/build.mjs` 修改。
- 不修改 `tz-demo/src/index.html`、`TZ-control.html` 的内容、agent 任务 API、现有演示 HTML 报告和 structured 页面行为，顶栏导航除外。
- 不添加服务器 API、IndexedDB、依赖、外部资源、网络调用、针对要求的单独 PDF 或新图标。
- 所有文件恰好以一个换行结尾；所有数据文本均转义，JSON 将每个 `<` 替换为 `<`。
- 未经所有者另行明确请求，不创建提交；此规则取代通用计划模板中的提交步骤。
- 主 workspace 中的计划和规范文档由俄语版本、中文版本及 `.i18n.yaml` 组成；编辑后只重新记录属于本任务的文档对。
- 首次 UI 编辑前，将原始生成的 HTML 保存到 `tz-demo` 之外；不得把重建的图像称为原始快照。
- UI 使用已加载的 `design`、`dsh-client-ui-ux`、alignment、spacing 和 icons；浏览器检查前加载 `browser-use:control-browser`。
- 只报告实际执行的命令和已检查状态；明确说明未覆盖部分。

---

### Task 1: 注册表投影与模块测试

**文件：**
- 创建：`tz-demo/tools/reports.mjs`
- 创建：`tz-demo/tools/test/reports.test.mjs`

**接口：**
- 输入：`{ directory: string, data: { run: object, checks: Array<{status: string}> }, files: Record<string, {size: number, signature: string}> }[]`；`files` 只包含现有 PDF。
- 输出：`REPORTS_MARKER = '/*__REPORTS_DATA__*/'`；供构建使用的 `reportOutputFiles(data, directory): {protocol: string, appendix: string}`；生成 `DATA.runs` 的 `reportsHtml(template, inputs): string`。
- 每个 `DATA.runs[]` 包含 `id`、`date`、`rev`、`object`、`complex`、`tz`、`checks`、`hasRemarks`、`statusCounts` 和 `documents`；文档包含 `kind`、`kindLabel`、`title`、`name`、`href`、`ready`、`size`。

- [ ] **Step 1: 编写投影的失败测试**

完整创建 `tz-demo/tools/test/reports.test.mjs`：

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { REPORTS_MARKER, reportOutputFiles, reportsHtml } from '../reports.mjs';

const TEMPLATE = '<script>\n/*__REPORTS_DATA__*/\n</script>';
const STATUSES = ['соответствует', 'не соответствует', 'частично', 'не проверено'];
const REQUIRED = ['id', 'date', 'object', 'complex', 'tz', 'protocol_title', 'appendix_title'];

function makeInput() {
  return {
    directory: '2026-11-26-7.3-demo',
    data: {
      run: {
        id: '2026-11-26-7.3-demo', date: '26.11.2026', rev: 5,
        object: 'Жилой дом № 7.3 по генплану', complex: 'Северный берег, квартал 7',
        tz: 'ТЗ по жилым домам, ревизия 5', protocol_title: 'Протокол прогона',
        appendix_title: 'Приложение к протоколу', outputs: {
          protocol: '01_Протокол.md', appendix: '02_Приложение.md', audit: 'аудит.json',
        }, statuses: [...STATUSES],
      },
      checks: STATUSES.map((status) => ({ id: `П-${status}`, status, quote: 'не проецируется' })),
    },
    files: {
      '01_Протокол.pdf': { size: 100085, signature: '%PDF' },
      '02_Приложение.pdf': { size: 1997412, signature: '%PDF' },
    },
  };
}

function payloadOf(html) {
  const match = /^<script>\nconst DATA = (.*);\n<\/script>$/.exec(html);
  assert.ok(match, 'маркер заменён одним объявлением DATA');
  return JSON.parse(match[1]);
}

test('проецируются прогон, два документа, статусы и ничего из содержимого проверок', () => {
  const input = makeInput();
  const before = structuredClone(input);
  const data = payloadOf(reportsHtml(TEMPLATE, [input]));
  assert.equal(data.runs.length, 1);
  const run = data.runs[0];
  assert.deepEqual(Object.keys(run), ['id', 'date', 'rev', 'object', 'complex', 'tz', 'checks', 'hasRemarks', 'statusCounts', 'documents']);
  assert.equal(run.checks, 4);
  assert.equal(run.hasRemarks, true);
  assert.deepEqual(run.statusCounts, [
    { label: 'соответствует', count: 1, tone: 'pass' },
    { label: 'не соответствует', count: 1, tone: 'fail' },
    { label: 'частично', count: 1, tone: 'warn' },
    { label: 'не проверено', count: 1, tone: 'nd' },
  ]);
  assert.deepEqual(run.documents.map((doc) => [doc.kind, doc.name, doc.ready, doc.size]), [
    ['protocol', '01_Протокол.pdf', true, 100085],
    ['appendix', '02_Приложение.pdf', true, 1997412],
  ]);
  assert.equal(run.documents[0].href, `runs/${encodeURIComponent(input.directory)}/01_%D0%9F%D1%80%D0%BE%D1%82%D0%BE%D0%BA%D0%BE%D0%BB.pdf`);
  assert.equal(JSON.stringify(data).includes('не проецируется'), false);
  assert.deepEqual(input, before);
});

test('прогоны сортируются по календарной дате, затем по ID', () => {
  const old = makeInput();
  const newer = makeInput();
  newer.directory = '2026-12-01-other';
  newer.data.run.id = newer.directory;
  newer.data.run.date = '01.12.2026';
  const sameDate = makeInput();
  sameDate.directory = '2026-12-01-alpha';
  sameDate.data.run.id = sameDate.directory;
  sameDate.data.run.date = '01.12.2026';
  const data = payloadOf(reportsHtml(TEMPLATE, [old, newer, sameDate]));
  assert.deepEqual(data.runs.map((run) => run.id), ['2026-12-01-alpha', '2026-12-01-other', '2026-11-26-7.3-demo']);
});

test('отсутствующий PDF остаётся в проекции без размера и не останавливает сборку', () => {
  const input = makeInput();
  delete input.files['02_Приложение.pdf'];
  const doc = payloadOf(reportsHtml(TEMPLATE, [input])).runs[0].documents[1];
  assert.equal(doc.ready, false);
  assert.equal(doc.size, null);
});

test('все проверки «соответствует» дают прогон без замечаний', () => {
  const input = makeInput();
  input.data.checks = [{ status: 'соответствует' }, { status: 'соответствует' }];
  assert.equal(payloadOf(reportsHtml(TEMPLATE, [input])).runs[0].hasRemarks, false);
});

test('статус из run.statuses без заранее заданного тона получает нейтральный тон', () => {
  const input = makeInput();
  input.data.run.statuses = ['соответствует', 'ожидает'];
  input.data.checks = [{ status: 'ожидает' }];
  const run = payloadOf(reportsHtml(TEMPLATE, [input])).runs[0];
  assert.deepEqual(run.statusCounts[1], { label: 'ожидает', count: 1, tone: 'nd' });
  assert.equal(run.hasRemarks, true);
});

test('символ < экранируется во встроенном JSON', () => {
  const input = makeInput();
  input.data.run.object = 'Порог < 2 </script>';
  const html = reportsHtml(TEMPLATE, [input]);
  assert.ok(html.includes('Порог \\u003c 2 \\u003c/script>'));
  assert.equal(html.includes('Порог < 2 </script>'), false);
});

test('пустой список прогонов допустим', () => {
  assert.deepEqual(payloadOf(reportsHtml(TEMPLATE, [])), { runs: [] });
});

test('сборка заранее получает безопасные имена PDF', () => {
  assert.deepEqual(reportOutputFiles(makeInput().data, '2026-11-26-7.3-demo'), {
    protocol: '01_Протокол.pdf', appendix: '02_Приложение.pdf',
  });
});

for (const field of REQUIRED) {
  test(`отклоняется пустое ${field}`, () => {
    const input = makeInput();
    input.data.run[field] = ' ';
    assert.throws(() => reportsHtml(TEMPLATE, [input]), new RegExp(field));
  });
}

const invalidCases = [
  ['нет маркера', () => {}, '<script></script>', /маркер/],
  ['ID не совпадает с каталогом', (input) => { input.data.run.id = 'other'; }, TEMPLATE, /id/],
  ['небезопасный каталог', (input) => { input.directory = '../run'; input.data.run.id = '../run'; }, TEMPLATE, /directory/],
  ['нецелая ревизия', (input) => { input.data.run.rev = 0; }, TEMPLATE, /rev/],
  ['неправильная календарная дата', (input) => { input.data.run.date = '31.02.2026'; }, TEMPLATE, /date/],
  ['неправильный формат даты', (input) => { input.data.run.date = '1.01.2026'; }, TEMPLATE, /date/],
  ['нет statuses', (input) => { input.data.run.statuses = []; }, TEMPLATE, /statuses/],
  ['дубликат statuses', (input) => { input.data.run.statuses = ['соответствует', 'соответствует']; input.data.checks = [{ status: 'соответствует' }]; }, TEMPLATE, /statuses/],
  ['нет checks', (input) => { input.data.checks = []; }, TEMPLATE, /checks/],
  ['статус вне statuses', (input) => { input.data.checks[0].status = 'другой'; }, TEMPLATE, /status/],
  ['путь в protocol', (input) => { input.data.run.outputs.protocol = '../secret.md'; }, TEMPLATE, /protocol/],
  ['путь в appendix', (input) => { input.data.run.outputs.appendix = 'folder/report.md'; }, TEMPLATE, /appendix/],
  ['не md', (input) => { input.data.run.outputs.protocol = 'report.pdf'; }, TEMPLATE, /protocol/],
  ['нет files', (input) => { input.files = null; }, TEMPLATE, /files/],
  ['неправильный размер', (input) => { input.files['01_Протокол.pdf'].size = -1; }, TEMPLATE, /size/],
  ['не PDF', (input) => { input.files['01_Протокол.pdf'].signature = 'HTML'; }, TEMPLATE, /%PDF/],
];
for (const [name, mutate, template, expected] of invalidCases) {
  test(`отклоняется: ${name}`, () => {
    const input = makeInput();
    mutate(input);
    assert.throws(() => reportsHtml(template, [input]), expected);
  });
}

test('константа маркера не меняется', () => {
  assert.equal(REPORTS_MARKER, '/*__REPORTS_DATA__*/');
});
```

- [ ] **Step 2: 运行测试并确认 FAIL 原因**

Run: `node --test tz-demo/tools/test/reports.test.mjs`

预期：实现前以 `../reports.mjs` 的 `ERR_MODULE_NOT_FOUND` 失败；这证明新模块不存在，而不是断言有误。

- [ ] **Step 3: 创建纯投影**

完整创建 `tz-demo/tools/reports.mjs`：

```js
// Проверяет прогоны и проецирует реестр PDF; не читает файлы и не меняет входные данные.
export const REPORTS_MARKER = '/*__REPORTS_DATA__*/';

const DOCUMENTS = [
  { kind: 'protocol', kindLabel: 'Протокол' },
  { kind: 'appendix', kindLabel: 'Приложение' },
];
const REQUIRED_TEXT = ['id', 'date', 'object', 'complex', 'tz', 'protocol_title', 'appendix_title'];
const TONES = { 'соответствует': 'pass', 'не соответствует': 'fail', 'частично': 'warn', 'не проверено': 'nd' };
const fail = (message) => { throw new Error(`Реестр отчётов: ${message}`); };
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function validateRun(data, directory) {
  const label = `прогон ${directory ?? '?'}`;
  if (typeof directory !== 'string' || !directory || directory === '.' || directory === '..' || /[\\/]/.test(directory)) fail(`${label}: некорректный directory`);
  if (!object(data) || !object(data.run)) fail(`${label}: нет объекта run`);
  const { run } = data;
  for (const field of REQUIRED_TEXT) {
    if (typeof run[field] !== 'string' || !run[field].trim()) fail(`${label}: пустое или нетекстовое run.${field}`);
  }
  if (run.id !== directory) fail(`${label}: run.id ${run.id} не совпадает с directory ${directory}`);
  if (!Number.isInteger(run.rev) || run.rev <= 0) fail(`${label}: некорректный run.rev`);
  dateOrder(run.date, label);
  if (!object(run.outputs)) fail(`${label}: нет объекта run.outputs`);
  if (!Array.isArray(run.statuses) || !run.statuses.length || run.statuses.some((status) => typeof status !== 'string' || !status.trim()) || new Set(run.statuses).size !== run.statuses.length) fail(`${label}: run.statuses должен быть непустым списком уникальных строк`);
  if (!Array.isArray(data.checks) || !data.checks.length) fail(`${label}: checks должен быть непустым массивом`);
  for (const [index, check] of data.checks.entries()) {
    if (!object(check) || !run.statuses.includes(check.status)) fail(`${label}: проверка ${index + 1} имеет неизвестный status ${check?.status}`);
  }
  return { run, checks: data.checks };
}

function dateOrder(value, label) {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value);
  if (!match) fail(`${label}: run.date должен иметь формат ДД.ММ.ГГГГ`);
  const [, day, month, year] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) fail(`${label}: run.date не является календарной датой`);
  return year * 10000 + month * 100 + day;
}

function outputFiles(run, label) {
  const result = {};
  for (const { kind } of DOCUMENTS) {
    const source = run.outputs[kind];
    if (typeof source !== 'string' || source.length <= 3 || !source.endsWith('.md') || /[\\/]/.test(source) || source === '.' || source === '..') fail(`${label}: run.outputs.${kind} должен быть простым именем .md`);
    result[kind] = `${source.slice(0, -3)}.pdf`;
  }
  return result;
}

/** Возвращает проверенные имена PDF для чтения каталога прогона.
 * @param {object} data Содержимое checks.json.
 * @param {string} directory Имя непосредственного каталога runs.
 * @returns {{protocol: string, appendix: string}} Имена protocol и appendix.
 */
export function reportOutputFiles(data, directory) {
  const { run } = validateRun(data, directory);
  return outputFiles(run, `прогон ${directory}`);
}

function projectRun(input) {
  if (!object(input)) fail('запись прогона не является объектом');
  const { directory, data, files } = input;
  const label = `прогон ${directory ?? '?'}`;
  const { run, checks } = validateRun(data, directory);
  if (!object(files)) fail(`${label}: files должен быть объектом существующих PDF`);
  const names = outputFiles(run, label);
  const documents = DOCUMENTS.map(({ kind, kindLabel }) => {
    const name = names[kind];
    const file = files[name];
    if (file !== undefined) {
      if (!object(file) || !Number.isInteger(file.size) || file.size < 0) fail(`${label}: ${name} имеет некорректный size`);
      if (file.signature !== '%PDF') fail(`${label}: ${name} не начинается с %PDF`);
    }
    return {
      kind, kindLabel, title: run[`${kind}_title`], name,
      href: `runs/${encodeURIComponent(directory)}/${encodeURIComponent(name)}`,
      ready: file !== undefined, size: file?.size ?? null,
    };
  });
  return {
    order: dateOrder(run.date, label),
    value: {
      id: run.id, date: run.date, rev: run.rev, object: run.object, complex: run.complex, tz: run.tz,
      checks: checks.length, hasRemarks: checks.some((check) => check.status !== 'соответствует'),
      statusCounts: run.statuses.map((label) => ({ label, count: checks.filter((check) => check.status === label).length, tone: TONES[label] ?? 'nd' })),
      documents,
    },
  };
}

/** Встраивает минимальную проекцию прогонов в автономный шаблон.
 * @param {string} template HTML с маркером REPORTS_MARKER.
 * @param {Array<object>} inputs Проверяемые записи прогонов и метаданные файлов.
 * @returns {string} Автономный HTML с объявлением DATA.
 */
export function reportsHtml(template, inputs) {
  if (typeof template !== 'string' || !template.includes(REPORTS_MARKER)) fail(`в шаблоне нет маркера ${REPORTS_MARKER}`);
  if (!Array.isArray(inputs)) fail('inputs должен быть массивом');
  const runs = inputs.map(projectRun)
    .sort((a, b) => b.order - a.order || a.value.id.localeCompare(b.value.id, 'ru'))
    .map((entry) => entry.value);
  const json = JSON.stringify({ runs }).replace(/</g, '\\u003c');
  return template.replace(REPORTS_MARKER, () => `const DATA = ${json};`);
}
```

- [ ] **Step 4: 实现后运行模块测试**

Run: `node --test tz-demo/tools/test/reports.test.mjs`

预期：文件内全部测试 PASS，退出码为 0。若 FAIL，修复具体投影差异，不削弱数据校验。

---

### Task 2: 正确提供静态 PDF

**文件：**
- 修改：`tz-demo/tools/serve.mjs:72-78`
- 测试：`tz-demo/tools/test/public-access.test.mjs`

**接口：**
- 输入：现有静态路由 `/runs/<目录>/<文件>.pdf` 和当前运行的真实 PDF。
- 输出：`Content-Type: application/pdf`；其他路由和公开访问锁保持不变。

- [ ] **Step 1: 添加真实静态 PDF 的失败测试**

在 `tz-demo/tools/test/public-access.test.mjs` 末尾添加：

```js
test('статический PDF прогона отдаётся для просмотра и сохраняет сигнатуру', async (t) => {
  const { base } = await startDemo(t);
  const directory = '2026-11-26-7.3-demo';
  const name = '01_Протокол_прогона_Дом-7.3.pdf';
  const path = `/runs/${encodeURIComponent(directory)}/${encodeURIComponent(name)}`;
  const response = await fetch(`${base}${path}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  const body = Buffer.from(await response.arrayBuffer());
  assert.equal(body.subarray(0, 4).toString('latin1'), '%PDF');
});
```

- [ ] **Step 2: 修复前运行服务器测试**

Run: `node --test tz-demo/tools/test/public-access.test.mjs`

预期：新测试 FAIL，实际 `content-type` 为 `application/octet-stream`；其他测试保持原结果。

- [ ] **Step 3: 只添加 PDF MIME 类型**

在 `TYPES` 对象的 `.json` 行之后插入：

```js
  '.pdf': 'application/pdf',
```

- [ ] **Step 4: 重复服务器测试**

Run: `node --test tz-demo/tools/test/public-access.test.mjs`

预期：文件内全部测试 PASS，包括既有公开密码检查。

---

### Task 3: 报告页面、导航与构建

**文件：**
- 创建：`tz-demo/src/reports.html`
- 修改：`tz-demo/src/structured.html:37-44,184-206,210-213`
- 修改：`tz-demo/tools/build.mjs:1-33,225-238,263-265`
- 构建：`tz-demo/TZ-reports.html`、`tz-demo/TZ-structured.html`
- 保持不变：`tz-demo/TZ-control.html`

**接口：**
- 输入：Task 1 的 `reportsHtml`、`reportOutputFiles` 和 `DATA.runs` 结构；Task 2 的静态 PDF。
- 输出：带 `[data-run]`、`[data-document]`、`[data-filter]`、`#search`、`#result-count`、`#empty`、`#archive-empty` 的自治页面；`TZ-structured.html` ↔ `TZ-reports.html` 导航。

- [ ] **Step 1: UI 编辑前保存原始快照**

Run:

```sh
BASELINE="C:/Users/Lenovo/.zcode/v2/visualizations/ef05e71f851b31cfb6f07ff2cb23aec09cebc9bf5a43b36f149bad8bc4aab2bf/tz-reports-before"
mkdir -p "$BASELINE"
cp tz-demo/TZ-structured.html "$BASELINE/TZ-structured.html"
cp tz-demo/TZ-control.html "$BASELINE/TZ-control.html"
node -e "const fs=require('fs'),c=require('crypto'); console.log(c.createHash('sha256').update(fs.readFileSync('tz-demo/TZ-control.html')).digest('hex'))"
```

预期：两个原始 HTML 均存在于 `$BASELINE`；记录输出的 SHA-256 以便构建后比较。此步骤之前不得编辑任何 UI 文件。

- [ ] **Step 2: 创建自治页面模板**

完整创建 `tz-demo/src/reports.html`：

```html
<!DOCTYPE html>
<html lang="ru" data-zcode-design>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>NW · Отчёты прогонов</title>
<style>
:root {
  --accent: #1e88e5; --accent-strong: #1565c0; --accent-tint: #e6f2fd;
  --bg: #f4f6f9; --surface: #fff; --line: #dfe5ec; --line-strong: #c6d0dc;
  --ink: #0f1b2d; --ink-2: #3b4a60; --ink-3: #66768c;
  --manual-bg: #fbf0da; --manual-ink: #8a5714;
  --pass-bg: #e3f3ea; --pass-ink: #146c45;
  --fail-bg: #fbe8e8; --fail-ink: #b12f2f;
  --na-bg: #eceff3; --na-ink: #4d5c70;
  --radius: 10px; --radius-sm: 6px;
  --s1: 4px; --s2: 8px; --s3: 12px; --s4: 16px; --s5: 24px; --s6: 32px;
  --font: "Segoe UI Variable Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --mono: "Cascadia Mono", Consolas, "SF Mono", Menlo, monospace;
  --shadow: 0 1px 2px rgba(15, 27, 45, .06);
}
* { box-sizing: border-box; }
body { margin: 0; font: 15px/1.5 var(--font); color: var(--ink); background: var(--bg); -webkit-font-smoothing: antialiased; }
h1, h2, h3, p { margin: 0; }
h1, h2, h3 { font-weight: 500; }
button, input { font: inherit; }
button, a { -webkit-tap-highlight-color: transparent; }
a { color: inherit; }
[hidden] { display: none !important; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.visually-hidden { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.topbar { position: sticky; top: 0; z-index: 10; height: 64px; display: flex; align-items: center; gap: var(--s5); padding: 0 var(--s6); background: var(--surface); border-bottom: 1px solid var(--line); }
.brand { display: flex; align-items: center; gap: var(--s2); white-space: nowrap; }
.brand-mark { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 18%; background: var(--accent); color: #fff; font-size: 13px; font-weight: 500; }
.brand-name { font-size: 17px; font-weight: 500; }
.brand-sep { width: 1px; height: 20px; margin: 0 var(--s1); background: var(--line-strong); }
.brand-product { color: var(--ink-2); font-size: 14px; }
.page-nav { margin-left: auto; display: flex; align-items: center; gap: var(--s2); }
.page-nav a { display: inline-flex; align-items: center; min-height: 32px; padding: 5px 10px; border-radius: 999px; color: var(--ink-2); font-size: 13px; text-decoration: none; white-space: nowrap; }
.page-nav a[aria-current="page"] { background: var(--accent-tint); color: var(--accent-strong); font-weight: 500; }
.page { width: min(1280px, 100%); margin: 0 auto; padding: var(--s5) var(--s6) 48px; }
.eyebrow { color: var(--accent-strong); font-size: 13px; font-weight: 500; letter-spacing: .06em; text-transform: uppercase; }
h1 { margin: var(--s2) 0 var(--s3); font-size: clamp(28px, 2.5vw, 40px); line-height: 1.15; letter-spacing: -.02em; }
.lead { max-width: 70ch; color: var(--ink-2); }
.summary { margin-top: var(--s2); color: var(--ink-3); font-size: 13px; }
.panel { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow); }
.toolbar { margin-top: var(--s5); padding: var(--s3); display: flex; align-items: center; flex-wrap: wrap; gap: var(--s3); }
.search { position: relative; flex: 1 1 280px; max-width: 460px; }
.search svg { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); width: 16px; height: 16px; color: var(--ink-3); pointer-events: none; }
.search input { width: 100%; min-height: 36px; padding: 8px 12px 8px 34px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); background: var(--surface); color: var(--ink); }
.search input::placeholder { color: var(--ink-3); }
.filters { display: flex; flex-wrap: wrap; gap: var(--s1); }
.chip { min-height: 32px; padding: 5px 10px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); color: var(--ink-2); font-size: 13px; cursor: pointer; }
.chip[aria-pressed="true"] { border-color: var(--accent); background: var(--accent-tint); color: var(--accent-strong); font-weight: 500; }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: var(--s2); min-height: 34px; padding: 7px 12px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); background: var(--surface); color: var(--ink); font-size: 13px; font-weight: 500; text-decoration: none; cursor: pointer; }
.btn svg { flex: none; width: 14px; height: 14px; }
.btn-primary { border-color: var(--accent); background: var(--accent); color: #fff; }
.btn-ghost { margin-left: auto; border-color: transparent; background: transparent; color: var(--accent-strong); }
.btn:disabled { border-color: var(--line); background: var(--bg); color: var(--ink-3); cursor: not-allowed; }
.count { color: var(--ink-3); font-size: 13px; white-space: nowrap; }
.runs { display: grid; gap: var(--s4); margin-top: var(--s4); }
.run { overflow: hidden; }
.run-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--s4); padding: var(--s5) var(--s5) var(--s3); }
.run-head h2 { font-size: 20px; line-height: 1.35; overflow-wrap: anywhere; }
.run-complex { margin-top: var(--s1); color: var(--ink-2); overflow-wrap: anywhere; }
.run-verdict { flex: none; padding: 3px 10px; border-radius: 999px; font-size: 13px; font-weight: 500; }
.run-verdict.pass { background: var(--pass-bg); color: var(--pass-ink); }
.run-verdict.warn { background: var(--manual-bg); color: var(--manual-ink); }
.run-meta { display: flex; flex-wrap: wrap; gap: var(--s2) var(--s4); padding: 0 var(--s5); color: var(--ink-2); font-size: 13px; }
.run-meta code { padding: 2px 6px; border-radius: var(--radius-sm); background: var(--bg); font: 12px/1.5 var(--mono); overflow-wrap: anywhere; }
.run-tz { flex-basis: 100%; color: var(--ink-3); }
.status-list { display: flex; flex-wrap: wrap; gap: var(--s2); padding: var(--s3) var(--s5) var(--s5); }
.status { display: inline-flex; align-items: center; gap: var(--s2); padding: 3px 9px; border-radius: 999px; font-size: 12px; }
.status b { font-weight: 500; font-variant-numeric: tabular-nums; }
.status-pass { background: var(--pass-bg); color: var(--pass-ink); }
.status-fail { background: var(--fail-bg); color: var(--fail-ink); }
.status-warn { background: var(--manual-bg); color: var(--manual-ink); }
.status-nd { background: var(--na-bg); color: var(--na-ink); }
.documents { border-top: 1px solid var(--line); }
.document-row { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: var(--s4); padding: var(--s4) var(--s5); }
.document-row + .document-row { border-top: 1px solid var(--line); }
.document-copy { min-width: 0; }
.document-kind { color: var(--accent-strong); font-size: 12px; font-weight: 500; text-transform: uppercase; letter-spacing: .05em; }
.document-copy h3 { margin-top: 2px; font-size: 16px; line-height: 1.4; overflow-wrap: anywhere; }
.file-name { margin-top: var(--s1); color: var(--ink-3); font: 12px/1.5 var(--mono); overflow-wrap: anywhere; }
.file-state { padding: 3px 9px; border-radius: 999px; font-size: 12px; white-space: nowrap; }
.file-state.ready { background: var(--accent-tint); color: var(--accent-strong); }
.file-state.missing { background: var(--manual-bg); color: var(--manual-ink); }
.document-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: var(--s2); }
.disabled-note { flex-basis: 100%; color: var(--ink-3); font-size: 12px; text-align: right; }
.empty-state { margin-top: var(--s4); padding: 48px var(--s5); text-align: center; }
.empty-state b { display: block; margin-bottom: var(--s2); font-size: 18px; font-weight: 500; }
.empty-state span { display: block; margin-bottom: var(--s4); color: var(--ink-3); }
.template-note { max-width: 720px; margin: 48px auto; padding: var(--s5); }
.template-note p + p { margin-top: var(--s3); }
@media (hover: hover) {
  .page-nav a:hover { background: var(--bg); color: var(--accent-strong); }
  .chip:hover { border-color: var(--accent); color: var(--accent-strong); }
  .btn:not(:disabled):hover { border-color: var(--accent); color: var(--accent-strong); }
  .btn-primary:not(:disabled):hover { border-color: var(--accent-strong); background: var(--accent-strong); color: #fff; }
}
@media (pointer: coarse) { .search input { font-size: 16px; } }
@media (max-width: 720px) {
  .topbar { padding: 0 var(--s4); gap: var(--s3); }
  .brand-product, .brand-sep { display: none; }
  .page { padding: var(--s4) var(--s3) 32px; }
  .search { max-width: none; flex-basis: 100%; }
  .count { order: 3; }
  .btn-ghost { margin-left: 0; }
  .run-head { padding: var(--s4) var(--s4) var(--s3); flex-direction: column; }
  .run-meta { padding: 0 var(--s4); }
  .status-list { padding: var(--s3) var(--s4) var(--s4); }
  .document-row { grid-template-columns: minmax(0, 1fr) auto; align-items: start; padding: var(--s4); }
  .document-actions { grid-column: 1 / -1; justify-content: flex-start; }
  .document-actions .btn { flex: 1 1 150px; }
  .disabled-note { text-align: left; }
}
@media (max-width: 520px) {
  .brand-name { display: none; }
  .page-nav { gap: var(--s1); }
  .document-row { grid-template-columns: minmax(0, 1fr); }
  .document-actions { grid-column: 1; }
}
</style>
</head>
<body>
<header class="topbar">
  <div class="brand"><span class="brand-mark" aria-hidden="true">NW</span><span class="brand-name">Северный берег</span><span class="brand-sep" aria-hidden="true"></span><span class="brand-product">TZ control</span></div>
  <nav class="page-nav" aria-label="Разделы демо"><a href="TZ-structured.html">Структурированное ТЗ</a><a href="TZ-reports.html" aria-current="page">Отчёты</a></nav>
</header>
<main class="page">
  <section aria-labelledby="reports-title" data-od-id="reports-header">
    <p class="eyebrow">Проверки проектной документации</p>
    <h1 id="reports-title">Отчёты прогонов</h1>
    <p class="lead">PDF-файлы сохранены в папках прогонов; реестр обновляется при сборке страниц.</p>
    <p class="summary" id="reports-summary"></p>
  </section>
  <div class="panel toolbar" id="report-filters" aria-label="Поиск и фильтры" data-od-id="reports-filters">
    <label class="search"><span class="visually-hidden">Поиск по отчётам</span><svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3.5 3.5"/></svg><input id="search" type="search" placeholder="Поиск: объект, прогон, файл" autocomplete="off"></label>
    <div class="filters" role="group" aria-label="Результат прогона"><button type="button" class="chip" data-filter="all" aria-pressed="true">Все</button><button type="button" class="chip" data-filter="remarks" aria-pressed="false">С замечаниями</button><button type="button" class="chip" data-filter="clean" aria-pressed="false">Без замечаний</button></div>
    <span class="count" id="result-count" aria-live="polite"></span>
    <button type="button" class="btn btn-ghost" data-action="reset">Сбросить</button>
  </div>
  <div class="runs" id="runs" data-od-id="reports-list"></div>
  <div class="panel empty-state" id="empty" hidden><b>По этим условиям отчётов нет</b><span>Измените запрос или сбросьте фильтры.</span><button type="button" class="btn" data-action="reset">Сбросить фильтры</button></div>
  <div class="panel empty-state" id="archive-empty" hidden><b>PDF-отчётов пока нет</b><span>Соберите протокол прогона, затем обновите страницы командой node tz-demo/tools/build.mjs.</span></div>
</main>
<script>window.addEventListener('error', (event) => { (window.__demoErrors ??= []).push(event.message); });</script>
<script>
/*__REPORTS_DATA__*/
</script>
<script>
(() => {
  'use strict';
  if (typeof DATA === 'undefined') {
    document.body.innerHTML = '<main><div class="panel template-note"><p><b>Это шаблон реестра отчётов — данные не встроены.</b></p><p>Рабочая страница собирается в <code>tz-demo/TZ-reports.html</code> командой <code>node tz-demo/tools/build.mjs</code>.</p></div></main>';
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
  const OPEN_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 9.5v3a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3"/><path d="M9.5 2.5h4v4"/><path d="m13.5 2.5-6 6"/></svg>';
  const DOWNLOAD_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.5v8"/><path d="m4.5 7 3.5 3.5L11.5 7"/><path d="M2.5 11.5v1a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1"/></svg>';
  const state = { filter: 'all', query: '' };
  const sizeText = (bytes) => bytes < 1024 ? `${bytes} Б` : bytes < 1048576 ? `${Math.round(bytes / 1024)} КБ` : `${(bytes / 1048576).toFixed(1).replace('.', ',')} МБ`;

  function documentHtml(doc) {
    const actions = doc.ready
      ? `<a class="btn" href="${esc(doc.href)}" target="_blank" rel="noopener">${OPEN_ICON}<span>Открыть</span></a><a class="btn btn-primary" href="${esc(doc.href)}" download="${esc(doc.name)}">${DOWNLOAD_ICON}<span>Скачать</span></a>`
      : '<button type="button" class="btn" disabled>Открыть</button><button type="button" class="btn" disabled>Скачать</button><span class="disabled-note">Сначала соберите PDF прогона</span>';
    return `<section class="document-row" data-document="${doc.kind}"><div class="document-copy"><span class="document-kind">${doc.kindLabel}</span><h3>${esc(doc.title)}</h3><p class="file-name">${esc(doc.name)} · ${doc.ready ? sizeText(doc.size) : 'файл отсутствует'}</p></div><span class="file-state ${doc.ready ? 'ready' : 'missing'}">${doc.ready ? 'PDF готов' : 'PDF не создан'}</span><div class="document-actions">${actions}</div></section>`;
  }

  function runHtml(run) {
    return `<article class="panel run" data-run="${esc(run.id)}" data-remarks="${run.hasRemarks}" data-od-id="run-${esc(run.id)}"><div class="run-head"><div><h2>${esc(run.object)}</h2><p class="run-complex">${esc(run.complex)}</p></div><span class="run-verdict ${run.hasRemarks ? 'warn' : 'pass'}">${run.hasRemarks ? 'С замечаниями' : 'Без замечаний'}</span></div><div class="run-meta"><span>ID <code>${esc(run.id)}</code></span><span>${esc(run.date)}</span><span>ТЗ, ревизия ${run.rev}</span><span>${run.checks} ${plural(run.checks, 'проверка', 'проверки', 'проверок')}</span><span class="run-tz">${esc(run.tz)}</span></div><div class="status-list" aria-label="Результаты проверок">${run.statusCounts.map((status) => `<span class="status status-${status.tone}">${esc(status.label)} <b>${status.count}</b></span>`).join('')}</div><div class="documents">${run.documents.map(documentHtml).join('')}</div></article>`;
  }

  $('#runs').innerHTML = DATA.runs.map(runHtml).join('');
  const totalDocuments = DATA.runs.flatMap((run) => run.documents);
  const ready = totalDocuments.filter((doc) => doc.ready).length;
  const checks = DATA.runs.reduce((sum, run) => sum + run.checks, 0);
  $('#reports-summary').textContent = `${DATA.runs.length} ${plural(DATA.runs.length, 'прогон', 'прогона', 'прогонов')} · ${ready} PDF · ${checks} ${plural(checks, 'проверка', 'проверки', 'проверок')}`;
  const views = DATA.runs.map((run) => ({
    run,
    node: [...document.querySelectorAll('[data-run]')].find((node) => node.dataset.run === run.id),
    text: fold([run.id, run.object, run.complex, run.tz, ...run.documents.flatMap((doc) => [doc.title, doc.name])].join(' ')),
  }));
  $('#report-filters').hidden = DATA.runs.length === 0;
  $('#archive-empty').hidden = DATA.runs.length !== 0;

  function applyFilters() {
    const query = fold(state.query);
    let visible = 0;
    for (const view of views) {
      const byFilter = state.filter === 'all' || (state.filter === 'remarks' ? view.run.hasRemarks : !view.run.hasRemarks);
      const show = byFilter && (!query || view.text.includes(query));
      view.node.hidden = !show;
      if (show) visible += 1;
    }
    $('#result-count').textContent = `Показано ${visible} из ${DATA.runs.length} ${plural(DATA.runs.length, 'прогона', 'прогонов', 'прогонов')}`;
    $('#empty').hidden = DATA.runs.length === 0 || visible !== 0;
    for (const button of document.querySelectorAll('[data-filter]')) button.setAttribute('aria-pressed', String(button.dataset.filter === state.filter));
  }

  function reset() {
    state.filter = 'all';
    state.query = '';
    $('#search').value = '';
    applyFilters();
  }
  document.addEventListener('click', (event) => {
    const filter = event.target.closest('[data-filter]');
    if (filter) { state.filter = filter.dataset.filter; applyFilters(); }
    if (event.target.closest('[data-action="reset"]')) reset();
  });
  $('#search').addEventListener('input', (event) => { state.query = event.target.value; applyFilters(); });
  applyFilters();
})();
</script>
</body>
</html>
```

- [ ] **Step 3: 在 structured 页面添加共享导航**

在 `tz-demo/src/structured.html` 中，将 `.demo-badge` 规则替换为：

```css
.page-nav { margin-left: auto; display: flex; align-items: center; gap: var(--s2); }
.page-nav a { display: inline-flex; align-items: center; min-height: 32px; padding: 5px 10px; border-radius: 999px; color: var(--ink-2); font-size: 13px; text-decoration: none; white-space: nowrap; }
.page-nav a[aria-current="page"] { background: var(--accent-tint); color: var(--accent-strong); font-weight: 500; }
```

在 `@media (hover: hover)` 块中添加：

```css
  .page-nav a:hover { background: var(--bg); color: var(--accent-strong); }
```

在 `@media (max-width: 720px)` 块中删除 `.demo-badge` 规则，并在整个块之后添加：

```css
@media (max-width: 520px) {
  .brand-name { display: none; }
  .page-nav { gap: var(--s1); }
}
```

将 `<span class="demo-badge">Структурированное ТЗ</span>` 替换为：

```html
  <nav class="page-nav" aria-label="Разделы демо"><a href="TZ-structured.html" aria-current="page">Структурированное ТЗ</a><a href="TZ-reports.html">Отчёты</a></nav>
```

预期：`.topbar` 高度保持 64 px；structured 页面的 JavaScript 不变。

- [ ] **Step 4: 接入 runs 读取并生成第三个页面**

在 `tz-demo/tools/build.mjs` 中将第二行注释替换为：

```js
// Внедряет данные в шаблоны → автономные HTML-файлы: рабочее демо, структурированная Глава 1 и реестр PDF-отчётов.
```

将 `node:fs` 和 structured 模块的导入行替换为：

```js
import { closeSync, existsSync, openSync, readFileSync, readdirSync, readSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DOMAINS, loadManifest, loadRevision, ROOT } from './lib.mjs';
import { STRUCTURED_PART, structuredHtml } from './structured.mjs';
import { reportOutputFiles, reportsHtml } from './reports.mjs';
```

在 `STRUCTURED_OUTPUT` 后添加常量：

```js
const REPORTS_TEMPLATE = resolve(DEMO, 'src', 'reports.html');
const REPORTS_OUTPUT = resolve(DEMO, 'TZ-reports.html');
const RUNS = resolve(DEMO, 'runs');
```

在 `readJson` 函数后添加：

```js
function pdfSignature(path) {
  const descriptor = openSync(path, 'r');
  try {
    const head = Buffer.alloc(4);
    const read = readSync(descriptor, head, 0, 4, 0);
    return head.subarray(0, read).toString('latin1');
  } finally {
    closeSync(descriptor);
  }
}

function collectReports() {
  if (!existsSync(RUNS)) return [];
  const inputs = [];
  for (const entry of readdirSync(RUNS, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const directory = entry.name;
    const runDir = resolve(RUNS, directory);
    const checksPath = resolve(runDir, 'checks.json');
    if (!existsSync(checksPath)) continue;
    const data = readJson(checksPath, `Отчёты: ${checksPath}`);
    const names = reportOutputFiles(data, directory);
    const files = {};
    for (const name of Object.values(names)) {
      const path = resolve(runDir, name);
      if (!existsSync(path)) continue;
      const info = statSync(path);
      if (!info.isFile()) throw new Error(`Реестр отчётов: прогон ${directory}: ${name} не является обычным файлом`);
      files[name] = { size: info.size, signature: pdfSignature(path) };
    }
    inputs.push({ directory, data, files });
  }
  return inputs;
}
```

将从 `let structuredDocument;` 到两个 `writeFileSync` 的准备与写入块替换为：

```js
let structuredDocument;
let reportsDocument;
let reportInputs;
try {
  structuredDocument = structuredHtml(readFileSync(STRUCTURED_TEMPLATE, 'utf8'), current, manifest.at(-1));
  reportInputs = collectReports();
  reportsDocument = reportsHtml(readFileSync(REPORTS_TEMPLATE, 'utf8'), reportInputs);
} catch (error) {
  fail(error.message);
}
writeFileSync(OUTPUT, template.replace(MARKER, () => `const DATA = ${json};`));
writeFileSync(STRUCTURED_OUTPUT, structuredDocument);
writeFileSync(REPORTS_OUTPUT, reportsDocument);
```

添加为最后一行汇总：

```js
const reportFiles = reportInputs.flatMap((input) => Object.values(reportOutputFiles(input.data, input.directory)).map((name) => ({ input, name })));
const reportReady = reportFiles.filter(({ input, name }) => Object.hasOwn(input.files, name)).length;
const reportChecks = reportInputs.reduce((sum, input) => sum + input.data.checks.length, 0);
console.log(`Отчёты: ${reportInputs.length} ${plural(reportInputs.length, 'прогон', 'прогона', 'прогонов')}, ${reportReady} готовых PDF, отсутствуют ${reportFiles.length - reportReady}; проверок ${reportChecks}; ${REPORTS_OUTPUT} (${(readFileSync(REPORTS_OUTPUT).length / 1024).toFixed(0)} КБ)`);
```

预期：文件读写保留在 `build.mjs`；没有 `checks.json` 的目录被跳过，不安全名称在访问 PDF 前被拒绝。

- [ ] **Step 5: 执行模块测试与构建**

Run: `node --test tz-demo/tools/test/*.test.mjs`

预期：全部 demo 测试 PASS，退出码为 0。

Run: `node tz-demo/tools/build.mjs`

预期：退出码为 0；单独输出 `Отчёты: 1 прогон, 2 готовых PDF, отсутствуют 0; проверок 10; ...`；保留现有注册表和 structured 页面汇总行。

重复计算 SHA-256：

```sh
node -e "const fs=require('fs'),c=require('crypto'); console.log(c.createHash('sha256').update(fs.readFileSync('tz-demo/TZ-control.html')).digest('hex'))"
```

预期：数值与 Step 1 的记录一致。如果不同，停止并比较源文件与产物，不回滚他人的更改。

---

### Task 4: 浏览器验收、fixture 与设计检查

**文件：**
- 测试：`tz-demo/TZ-reports.html`、`tz-demo/TZ-structured.html`
- 在仓库外创建：`C:/Users/Lenovo/.zcode/v2/visualizations/ef05e71f851b31cfb6f07ff2cb23aec09cebc9bf5a43b36f149bad8bc4aab2bf/make-report-fixtures.mjs`
- 仅为复现的缺陷修改：`tz-demo/src/reports.html`、`tz-demo/src/structured.html`、`tz-demo/tools/reports.mjs`、`tz-demo/tools/test/reports.test.mjs`、`tz-demo/tools/build.mjs`

**接口：**
- 输入：Task 3 生成的页面和选择器，以及 Task 3 的原始 baseline。
- 输出：确认的 HTTP 和 `file://` 场景、空档案、缺失 PDF、长文本、四种宽度、audit 结果和实际 diff。

- [ ] **Step 1: 在仓库外创建独立 fixture**

在指定可视化目录中完整创建 `make-report-fixtures.mjs`：

```js
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const WORK = 'C:/Users/Lenovo/Desktop/проект SOFT_2/Models FIN/Harness/.worktrees/tz-structured-document';
const OUT = 'C:/Users/Lenovo/.zcode/v2/visualizations/ef05e71f851b31cfb6f07ff2cb23aec09cebc9bf5a43b36f149bad8bc4aab2bf/tz-report-fixtures';
const { reportOutputFiles, reportsHtml } = await import(pathToFileURL(resolve(WORK, 'tz-demo/tools/reports.mjs')).href);
const template = readFileSync(resolve(WORK, 'tz-demo/src/reports.html'), 'utf8');
const directory = '2026-11-26-7.3-demo';
const data = JSON.parse(readFileSync(resolve(WORK, `tz-demo/runs/${directory}/checks.json`), 'utf8'));
const names = reportOutputFiles(data, directory);
const protocol = resolve(WORK, `tz-demo/runs/${directory}/${names.protocol}`);
const files = {
  [names.protocol]: { size: readFileSync(protocol).length, signature: readFileSync(protocol).subarray(0, 4).toString('latin1') },
};
mkdirSync(OUT, { recursive: true });
writeFileSync(resolve(OUT, 'missing-report.html'), reportsHtml(template, [{ directory, data, files }]));
writeFileSync(resolve(OUT, 'empty-report.html'), reportsHtml(template, []));
const longData = structuredClone(data);
longData.run.object = 'Очень длинное название жилого дома с полным описанием объекта '.repeat(5).trim();
longData.run.protocol_title = 'Протокол проверки с длинным заголовком '.repeat(4).trim();
longData.run.outputs.protocol = `${'длинное-имя-протокола-'.repeat(5)}.md`;
writeFileSync(resolve(OUT, 'long-report.html'), reportsHtml(template, [{ directory, data: longData, files: {} }]));
console.log(OUT);
```

Run: `node "C:/Users/Lenovo/.zcode/v2/visualizations/ef05e71f851b31cfb6f07ff2cb23aec09cebc9bf5a43b36f149bad8bc4aab2bf/make-report-fixtures.mjs"`

预期：退出码为 0；创建 `missing-report.html`、`empty-report.html`、`long-report.html`；此命令不修改仓库工作文件。

- [ ] **Step 2: 启动本地服务器并打开真实页面**

加载 `start-servers` 和 `browser-use:control-browser`，遵循其启动与控制流程。如果端口 4179 空闲，服务器命令为：

Run: `PORT=4179 node tz-demo/tools/serve.mjs`

预期：后台进程报告 `http://127.0.0.1:4179/`。在 1536×900 viewport 下打开 `http://127.0.0.1:4179/TZ-reports.html`。未经确认所有者不得终止占用端口的进程：先判断它是否已经是此 demo；如果是其他进程，使用空闲端口并在报告中给出实际地址。

在页面上下文中执行：

```js
(() => {
  const passed = [];
  const assert = (condition, name) => { if (!condition) throw new Error(name); passed.push(name); };
  const visibleRuns = () => [...document.querySelectorAll('[data-run]')].filter((node) => !node.hidden);
  const search = (value) => {
    const input = document.querySelector('#search');
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  assert(DATA.runs.length === 1 && visibleRuns().length === 1, 'один реальный прогон');
  assert(document.querySelector('#reports-summary').textContent === '1 прогон · 2 PDF · 10 проверок', 'сводка соответствует файлам и проверкам');
  assert(document.querySelectorAll('[data-document]').length === 2, 'протокол и приложение');
  assert([...document.querySelectorAll('.file-state.ready')].length === 2, 'оба PDF готовы');
  assert([...document.querySelectorAll('.status b')].map((node) => node.textContent).join(',') === '6,2,1,1', 'счётчики 6/2/1/1');
  assert(document.querySelector('[data-run]').textContent.includes('Жилой дом № 7.3 по генплану'), 'реальный объект');
  const links = [...document.querySelectorAll('[data-document] a[download]')];
  assert(links.length === 2 && links.every((link) => link.download.endsWith('.pdf')), 'скачивание имеет имена PDF');
  assert([...document.querySelectorAll('[data-document] a[target="_blank"]')].every((link) => link.rel === 'noopener' && link.href.includes('/runs/')), 'открытие ведёт к PDF в runs');
  document.querySelector('[data-filter="clean"]').click();
  assert(visibleRuns().length === 0 && !document.querySelector('#empty').hidden, 'без замечаний даёт пустое состояние');
  document.querySelector('[data-filter="remarks"]').click();
  assert(visibleRuns().length === 1, 'с замечаниями оставляет прогон');
  search('02_Приложение');
  assert(visibleRuns().length === 1 && visibleRuns()[0].querySelectorAll('[data-document]').length === 2, 'поиск по имени файла сохраняет оба документа');
  search('уникальный-запрос-без-результата');
  assert(visibleRuns().length === 0, 'нулевой поиск');
  document.querySelector('[data-action="reset"]').click();
  assert(visibleRuns().length === 1 && document.querySelector('#search').value === '' && document.querySelector('[data-filter="all"]').getAttribute('aria-pressed') === 'true', 'сброс восстанавливает список');
  assert(document.querySelector('.page-nav [aria-current="page"]').textContent === 'Отчёты', 'активная навигация');
  assert(performance.getEntriesByType('resource').length === 0, 'страница не загружает внешние ресурсы');
  assert((window.__demoErrors ?? []).length === 0, 'ошибок JavaScript нет');
  return { passed: passed.length, results: passed };
})()
```

预期：对象 `passed: 16`，错误列表为空。然后通过真实链接进入 `TZ-structured.html`，检查 `aria-current="page"`，再经「Отчёты」返回。在新标签页打开协议链接：浏览器显示 PDF，地址包含编码路径 `/runs/2026-11-26-7.3-demo/...pdf`。

- [ ] **Step 3: 检查 file:// 和三个 fixture**

通过 `file:///` 打开生成的 `tz-demo/TZ-reports.html`。预期：显示一次运行和两个就绪 PDF；搜索、筛选及相对导航可用；无外部资源和错误。

打开 fixture 目录中的 `missing-report.html` 并执行：

```js
(() => {
  const missing = document.querySelector('[data-document="appendix"]');
  const ready = document.querySelector('[data-document="protocol"]');
  if (!missing || !ready) throw new Error('документы fixture не найдены');
  if (missing.querySelector('.file-state').textContent !== 'PDF не создан') throw new Error('нет состояния отсутствующего PDF');
  if (missing.querySelectorAll('button:disabled').length !== 2 || missing.querySelector('a')) throw new Error('действия отсутствующего PDF доступны');
  if (!missing.textContent.includes('Сначала соберите PDF прогона')) throw new Error('нет пояснения');
  if (ready.querySelectorAll('a').length !== 2) throw new Error('готовый протокол потерял действия');
  return 'missing PDF: PASS';
})()
```

预期：`missing PDF: PASS`。

打开 `empty-report.html`。预期：`#report-filters` 隐藏，`#archive-empty` 可见，存在「PDF-отчётов пока нет」文本且无错误。

在 390×844 下打开 `long-report.html`。预期：长对象、标题和文件名均换行，`document.documentElement.scrollWidth <= innerWidth`，缺失 PDF 显示可见说明。

- [ ] **Step 4: 检查两个页面的宽度与键盘操作**

对 `TZ-reports.html` 和 `TZ-structured.html` 检查 1536×900、1280×720、1024×768 和 390×844。在每个尺寸执行：

```js
({
  viewport: [innerWidth, innerHeight],
  horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
  overflowingRuns: [...document.querySelectorAll('[data-run]')].filter((node) => !node.hidden && node.scrollWidth > node.clientWidth + 1).map((node) => node.dataset.run),
  navigation: [...document.querySelectorAll('.page-nav a')].map((node) => ({ text: node.textContent, current: node.getAttribute('aria-current') })),
  errors: window.__demoErrors ?? [],
})
```

预期：`horizontalOverflow: false`，`overflowingRuns` 和 `errors` 为空；恰好一个 `aria-current="page"`；导航和操作可见。在 390 px 下，structured 页面隐藏「Северный берег」文字，保留 NW 标志和两个链接。

在 reports 页面用 Tab 依次经过导航、搜索、chip 和首个 PDF 的操作。预期：顺序符合阅读顺序，焦点可见，Enter 打开链接，Space 激活筛选按钮，fixture 的 disabled 按钮不进入 tab 顺序。

在 structured 页面用 Enter 添加条目，并在重置后执行独立 pointer 场景：

```js
(() => {
  const link = document.querySelector('a[data-node]');
  const row = link.closest('.tree-row');
  const zone = document.querySelector('.doc-pane');
  const from = row.getBoundingClientRect();
  const to = zone.getBoundingClientRect();
  const x = from.left + Math.min(80, from.width / 2);
  const y = from.top + from.height / 2;
  row.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: y }));
  window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, button: 0, pointerId: 1, clientX: to.left + to.width / 2, clientY: to.top + 160 }));
  window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, clientX: to.left + to.width / 2, clientY: to.top + 160 }));
  const visible = [...document.querySelectorAll('[data-record]')].filter((node) => !node.hidden).length;
  if (visible === 0) throw new Error('перетаскивание не добавило пункт');
  return { visibleRecordsAfterDrag: visible, errors: window.__demoErrors ?? [] };
})()
```

预期：`visibleRecordsAfterDrag > 0` 且无错误。类别筛选和搜索继续工作；「Сбросить」与导航修改前一样清空右侧区域。

- [ ] **Step 5: 运行 design audit 并只修复新缺陷**

Run:

```sh
DESIGN="C:/Users/Lenovo/.zcode/cli/plugins/cache/zcode-plugins-official/design/0.8.0/skills/design"
BASELINE="C:/Users/Lenovo/.zcode/v2/visualizations/ef05e71f851b31cfb6f07ff2cb23aec09cebc9bf5a43b36f149bad8bc4aab2bf/tz-reports-before"
node "$DESIGN/scripts/audit.mjs" "tz-demo/TZ-reports.html" "1440,1024,768,390" --surface operate
node "$DESIGN/scripts/audit.mjs" "tz-demo/TZ-structured.html" "1440,1024,768,390" --baseline "$BASELINE/TZ-structured.html" --project --surface operate
```

预期：reports 为 `must-fix 0`；structured 没有新的 `must-fix`，从 baseline 继承的问题单独列出且不称为已修复。外部资源、控制台错误和不可读标签不能以继承为借口。如果 audit 不可用，记录原因，不得仅凭代码宣称视觉验收。

- [ ] **Step 6: 检查最终测试和 diff**

任何修复后，重复所有受影响的浏览器场景和构建，然后执行：

Run: `node --test tz-demo/tools/test/*.test.mjs`

预期：最后一次编辑后 PASS。

Run: `git diff --check -- tz-demo`

预期：空输出，退出码为 0。对新的 untracked 文件，另外检查恰好一个末尾换行且无行尾空格。

Run: `git status --short -- tz-demo`

预期：新增 `src/reports.html`、`tools/reports.mjs`、`tools/test/reports.test.mjs`、`TZ-reports.html`；只修改 `src/structured.html`、`tools/build.mjs`、`tools/serve.mjs`、`tools/test/public-access.test.mjs` 和生成的 `TZ-structured.html`；先前存在的更改保留。不创建提交。最终回复给出页面链接、实际执行的命令、浏览器已验证状态、audit 结果及所有未检查项和原因。
