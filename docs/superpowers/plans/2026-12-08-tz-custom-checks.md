# TZ Custom Checks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Добавить на `TZ-structured.html` самостоятельные кастомные проверки с серверным сохранением, редактированием, предпросмотром промпта, настоящим запуском и просмотром ответа и PDF-отчёта.

**Architecture:** Новый модуль `custom-checks.mjs` владеет отдельным JSON-хранилищем; `serve.mjs` добавляет CRUD-маршруты и разрешает существующей очереди `/api/nw/jobs` принимать сохранённые custom-ID. Structured-страница повторно использует загруженные общую инструкцию, настройку агента, выбранный квартал/дом, опрос заданий и окно отчёта. Пользовательские проверки не входят во встроенный `DATA` и не изменяют результаты записей реестра.

**Tech Stack:** Node.js >=24.9, ESM, `node:test`, статический HTML/CSS/JavaScript, существующие `serve.mjs`, `startFakeNw` и браузерная проверка без новых зависимостей.

## Global Constraints

- Спецификация: `docs/superpowers/specs/2026-12-08-tz-custom-checks-design.md` в корневом чекауте.
- Все пути реализации ниже относятся к `.worktrees/tz-structured-document`; именно эту копию `TZ2.bat` обслуживает на `127.0.0.1:8766`.
- Существующие несохранённые изменения worktree сохраняются; файлы не перезаписываются целиком ради локальных правок.
- Кастомная проверка самостоятельна: `{ id: custom-<UUID>, title, task }`; она не привязывается к записи или пункту ТЗ.
- Промпт содержит название, выбранные на structured-странице квартал и дом, текст задачи и общую инструкцию из `agent-tasks.md`.
- Название — непустая строка до 120 знаков; задача использует `LIMITS.task`, собранный промпт — `LIMITS.prompt`.
- Создание, редактирование и одиночный запуск входят в объём; удаление, пакетный запуск и новый селектор дома не добавляются.
- Custom-задание не меняет `structured-results.json`, сохранённые ответы записей, страницы реестра и не инициирует пересборку или перезапуск демо.
- Сохранённые проверки живут на диске; задания и их результаты живут в памяти сервера и исчезают при его перезапуске.
- Сайт NW в автоматических тестах заменяется `startFakeNw`; реальный внешний прогон не запускается без отдельного запроса.
- Собранный `tz-demo/TZ-structured.html` обновляется только через `node tz-demo/tools/build.mjs`.
- Новых зависимостей нет. Весь пользовательский текст и ответ агента экранируются; страница не получает внешних ресурсов.
- Коммиты не создаются без отдельного явного запроса владельца. Файлы завершаются одной новой строкой.

---

### Task 1: Отдельное хранилище кастомных проверок

**Files:**
- Create: `tz-demo/tools/custom-checks.mjs`
- Test: `tz-demo/tools/test/custom-checks.test.mjs`

**Interfaces:**
- Consumes: `LIMITS.task` и `versionOf` из `agent-tasks.mjs`; `DATA` из `lib.mjs`.
- Produces: `CUSTOM_CHECKS_PATH`, `CUSTOM_TITLE_LIMIT`, `isCustomCheckId(value)`, `parseCustomChecks(source)`, `renderCustomChecks(checks)`, `readCustomChecks(path)`, `writeCustomChecks(path, text)`, `addCustomCheck(source, { title, task })`, `updateCustomCheck(source, { id, title, task })`.
- `readCustomChecks` возвращает `{ version, text, checks }`; отсутствующий файл даёт канонический пустой текст и не создаёт файл.

- [ ] **Step 1: Написать падающие тесты пустого чтения, создания и редактирования**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CUSTOM_TITLE_LIMIT, addCustomCheck, parseCustomChecks, readCustomChecks,
  renderCustomChecks, updateCustomCheck, writeCustomChecks,
} from '../custom-checks.mjs';
import { LIMITS } from '../agent-tasks.mjs';

test('пустое хранилище не создаёт файл; создание и правка сохраняют ID и порядок', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-custom-checks-'));
  try {
    const path = join(dir, 'custom-checks.json');
    const empty = readCustomChecks(path);
    assert.deepEqual(empty.checks, []);
    assert.equal(existsSync(path), false);
    const firstText = addCustomCheck(empty.text, { title: '  Проверка дверей  ', task: '  Сверь ширину всех дверей.  ' });
    const first = parseCustomChecks(firstText)[0];
    assert.match(first.id, /^custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    assert.equal(first.title, 'Проверка дверей');
    assert.equal(first.task, 'Сверь ширину всех дверей.');
    const secondText = addCustomCheck(firstText, { title: 'Проверка пандусов', task: 'Сверь уклоны.' });
    const updatedText = updateCustomCheck(secondText, { id: first.id, title: 'Двери', task: 'Проверь каждую дверь.' });
    assert.deepEqual(parseCustomChecks(updatedText), [
      { id: first.id, title: 'Двери', task: 'Проверь каждую дверь.' },
      { ...parseCustomChecks(secondText)[1] },
    ]);
    writeCustomChecks(path, updatedText);
    assert.deepEqual(readCustomChecks(path).checks, parseCustomChecks(updatedText));
    assert.deepEqual(readdirSync(dir), ['custom-checks.json']);
    assert.equal(readFileSync(path, 'utf8'), updatedText);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
```

Добавить табличные тесты: `renderCustomChecks` отклоняет повтор ID, ID без префикса `custom-`, пустые и нестроковые `title`/`task`, название длиннее `CUSTOM_TITLE_LIMIT`, задачу длиннее `LIMITS.task`; `parseCustomChecks` отклоняет невалидный JSON, корень не с объектом `checks` и неизвестные поля записи; `updateCustomCheck` отклоняет неизвестный ID без изменения исходной строки. Отдельный тест повторяет сценарий занятого пути из `agent-tasks.test.mjs`: временный файл удаляется, основной путь остаётся прежним.

- [ ] **Step 2: Запустить тест и убедиться в ожидаемом FAIL**

Run: `node --test .worktrees/tz-structured-document/tz-demo/tools/test/custom-checks.test.mjs`
Expected: FAIL с `ERR_MODULE_NOT_FOUND` для `../custom-checks.mjs`.

- [ ] **Step 3: Реализовать модуль хранения**

Использовать `randomUUID` из `node:crypto`, `readFileSync`, `renameSync`, `rmSync`, `writeFileSync` из `node:fs`. Канонический пустой текст:

```js
const EMPTY_TEXT = '{"checks":[]}\n';
export const CUSTOM_TITLE_LIMIT = 120;
export const isCustomCheckId = (value) => /^custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
```

`renderCustomChecks(checks)` нормализует крайние пробелы, проверяет каждую запись и дубликаты, возвращает `${JSON.stringify({ checks: normalized }, null, 2)}\n`. `parseCustomChecks(source)` разбирает JSON и повторно вызывает ту же проверку записей, не возвращая ссылку на входной объект. `addCustomCheck` добавляет `{ id: \`custom-${randomUUID()}\`, title, task }` в конец; `updateCustomCheck` меняет только `title` и `task` найденного ID. `readCustomChecks` обрабатывает только `ENOENT` как `EMPTY_TEXT`; другие ошибки и испорченный JSON сообщаются с путём. `writeCustomChecks` валидирует текст, пишет `${path}.tmp`, атомарно переименовывает и при ошибке удаляет временный файл.

- [ ] **Step 4: Прогнать тесты хранилища и соседнего формата**

Run: `node --test .worktrees/tz-structured-document/tz-demo/tools/test/custom-checks.test.mjs .worktrees/tz-structured-document/tz-demo/tools/test/agent-tasks.test.mjs`
Expected: PASS для всех тестов; отсутствующий файл по-прежнему не создаётся при GET-эквивалентном чтении.

---

### Task 2: CRUD API с версией хранилища

**Files:**
- Modify: `tz-demo/tools/serve.mjs`
- Test: `tz-demo/tools/test/custom-checks-api.test.mjs`

**Interfaces:**
- Consumes: все функции Task 1 и существующие `readJsonBody`, `assertSameHost`, `sendJson`, `Reply`.
- Produces: `GET /api/custom-checks` → 200 `{ version, checks }`; `POST /api/custom-checks` с `{ title, task, version }` → 201 с новым снимком; `PUT /api/custom-checks/<id>` → 200 с новым снимком.
- `createDemoServer` принимает опциональный `customChecksPath = CUSTOM_CHECKS_PATH`; тесты и очередь заданий используют тот же путь.

- [ ] **Step 1: Написать падающий API-тест создания, чтения и редактирования**

Создать сервер на свободном порту по образцу `agent-tasks.test.mjs`, с `customChecksPath` во временном каталоге и функцией `call(method, path, body, headers)`. Основной сценарий:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

test('API: пустой список, создание, перечитывание и редактирование', async (t) => {
  const { call, path } = await startServer(t);
  const empty = await call('GET', '/api/custom-checks');
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.json.checks, []);
  assert.equal(existsSync(path), false);
  const created = await call('POST', '/api/custom-checks', { title: 'Двери', task: 'Проверь двери.', version: empty.json.version });
  assert.equal(created.status, 201);
  assert.equal(created.json.checks.length, 1);
  const check = created.json.checks[0];
  assert.match(check.id, /^custom-/);
  assert.notEqual(created.json.version, empty.json.version);
  const updated = await call('PUT', `/api/custom-checks/${encodeURIComponent(check.id)}`, { title: 'Двери МОП', task: 'Проверь каждую дверь.', version: created.json.version });
  assert.equal(updated.status, 200);
  assert.deepEqual(updated.json.checks, [{ id: check.id, title: 'Двери МОП', task: 'Проверь каждую дверь.' }]);
  assert.deepEqual((await call('GET', '/api/custom-checks')).json, updated.json);
});
```

- [ ] **Step 2: Добавить отказы и проверить FAIL до реализации**

Таблично проверить: чужой `Origin` → 403; не-JSON content-type → 415; не-JSON и не-объект → 400; отсутствие/пустота `title`, `task`, `version` → 400; длинные поля → 400; неизвестный ID → 404; устаревшая версия → 409; `DELETE` записи и `PUT` коллекции → 405. После каждого отказа содержимое файла не меняется. Для испорченного существующего JSON GET возвращает 500.

Run: `node --test .worktrees/tz-structured-document/tz-demo/tools/test/custom-checks-api.test.mjs`
Expected: FAIL: маршруты пока попадают в статическую отдачу и возвращают 404.

- [ ] **Step 3: Добавить маршрут и опцию сервера**

В `serve.mjs` импортировать модуль Task 1, задать `CUSTOM_API = '/api/custom-checks'` и добавить `customChecksPath` в параметры `createDemoServer`. Добавить самостоятельный обработчик `customChecksRoutes(req, res, pathname, customChecksPath)` и вызвать его до `jobRoutes` и статической отдачи.

Общий код сохранения:

```js
async function saveCustom(req, customChecksPath, id = null) {
  const body = await readJsonBody(req);
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Reply(400, 'ожидается JSON с полями title, task и version');
  for (const field of ['title', 'task', 'version']) if (typeof body[field] !== 'string' || !body[field].trim()) throw new Reply(400, `поле «${field}» должно быть непустой строкой`);
  const current = readCustomChecks(customChecksPath);
  if (current.version !== body.version) throw new Reply(409, 'файл кастомных проверок изменён — перезагрузите список');
  if (id !== null && !current.checks.some((check) => check.id === id)) throw new Reply(404, `кастомной проверки ${id} нет`);
  let text;
  try {
    text = id === null
      ? addCustomCheck(current.text, body)
      : updateCustomCheck(current.text, { ...body, id });
  } catch (error) {
    throw new Reply(400, error.message);
  }
  writeCustomChecks(customChecksPath, text);
  const snapshot = readCustomChecks(customChecksPath);
  return { version: snapshot.version, checks: snapshot.checks };
}
```

GET возвращает только `version` и `checks`; POST отвечает 201, PUT — 200. Неизвестный метод на известном пути даёт 405. Ошибки чтения существующего испорченного файла не превращаются в 400: они остаются 500 с сообщением.

- [ ] **Step 4: Прогнать API и существующие серверные тесты**

Run: `node --test .worktrees/tz-structured-document/tz-demo/tools/test/custom-checks.test.mjs .worktrees/tz-structured-document/tz-demo/tools/test/custom-checks-api.test.mjs .worktrees/tz-structured-document/tz-demo/tools/test/agent-tasks.test.mjs .worktrees/tz-structured-document/tz-demo/tools/test/public-access.test.mjs`
Expected: PASS; публичный замок и Host/Origin продолжают действовать.

---

### Task 3: Запуск custom-ID через существующую очередь

**Files:**
- Modify: `tz-demo/tools/serve.mjs`
- Test: `tz-demo/tools/test/jobs.test.mjs`

**Interfaces:**
- Consumes: `customChecksPath`, `readCustomChecks`, `isCustomCheckId` из Tasks 1–2; существующие `recordOf`, `JOB_ACTIVE_PHASES`, `startFakeNw`.
- Produces: `POST /api/nw/jobs` принимает `recordId` либо из текущего реестра, либо из `custom-checks.json`; внутреннее `job.custom` различает источник без изменения публичного `jobView`.

- [ ] **Step 1: Расширить временный сервер тестов отдельным custom-хранилищем**

В `startDemo` создавать `customChecksPath = join(dir, 'custom-checks.json')`, передавать его в `createDemoServer` и возвращать из helper вместе с путями файлов анализа/результатов, которые уже используют текущие тесты. Не использовать настоящий `tz-demo/data/custom-checks.json` ни в одном тесте.

- [ ] **Step 2: Написать падающий тест настоящего custom-задания без побочных эффектов реестра**

```js
test('кастомное задание: промпт доходит до NW, сырой ответ возвращается без файлов реестра', async (t) => {
  const nw = await startFakeNw(t);
  nw.state.runResult = { answer: ANSWER_WITH_RESULT };
  const { call, dir } = await startDemo(t, nw.base);
  const empty = await call('GET', '/api/custom-checks');
  const created = await call('POST', '/api/custom-checks', {
    title: 'Двери МОП', task: 'Проверь каждую дверь.', version: empty.json.version,
  });
  const customId = created.json.checks[0].id;
  const customPrompt = 'Задача: Двери МОП\n\nОбщая инструкция: тест';
  const job = await call('POST', '/api/nw/jobs', {
    recordId: customId, agentId: AGENT, task: customPrompt, quarter: 'Квартал 7', house: '7.3',
  });
  assert.equal(job.status, 201);
  assert.equal(job.json.job.recordId, customId);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), customId)?.phase === 'done'));
  assert.equal(jobOf(await jobsOf(call), customId).answer, ANSWER_WITH_RESULT);
  assert.equal(nw.state.started[0].task, customPrompt);
  for (const name of ['structured-results.json', 'analyses.json', 'last-analysis.json']) {
    assert.equal(existsSync(join(dir, name)), false, name);
  }
});
```

Тест использует временные `structured-results.json`, `analyses.json` и `last-analysis.json` из `startDemo`: ни один файл не должен появиться после custom-прогона. Перезапуск страниц исключается отдельным custom-follower в Task 5; серверный тест не добавляет искусственный вызов `onRestart`, которого нет и в обычном `finishJob`.

- [ ] **Step 3: Добавить отказы и запрет параллельного дубликата**

В `jobs.test.mjs` проверить: неизвестный `custom-<UUID>` → 404; после `nw.state.holdRun = true` повторный POST с тем же custom-ID → 409; обычные записи продолжают проходить существующие тесты анализа и обновления результата.

Run: `node --test .worktrees/tz-structured-document/tz-demo/tools/test/jobs.test.mjs`
Expected: FAIL: custom-ID пока отклоняется как запись вне реестра.

- [ ] **Step 4: Реализовать источник ID и защиту результатов реестра**

В ветке POST `/api/nw/jobs` расширить вызов до `jobRoutes(req, res, pathname, records, customChecksPath)` и сигнатуру до `jobRoutes(req, res, pathname, recordsList, customChecksPath)`. Источник ID определяется до создания задания:

```js
const custom = isCustomCheckId(recordId);
if (custom) {
  if (!readCustomChecks(customChecksPath).checks.some((check) => check.id === recordId)) {
    throw new Reply(404, `кастомной проверки ${recordId} нет`);
  }
} else {
  recordOf(recordId, recordsOf(recordsList));
}
```

Добавить внутреннее `custom` в создаваемый job, не включая его в `jobView`. Существующая проверка активного дубликата остаётся по `recordId`. В `finishJob` реестровый блок `if (phase === 'done')` становится `if (phase === 'done' && !job.custom)`: общими остаются `Object.assign`, фаза, `doneAt`, освобождение слота, очистка истории и `pumpJobs`; разбор `resultFromAnswer`, обновление `structured-results.json`, `saveAnalysis` и `lastAnalysisPath` выполняются только для реестрового задания. В `startJob` payload сайта получает `job.custom ? job.task : \`${job.task}\n\n${RESULT_INSTRUCTION}\``, поэтому к согласованному custom-промпту не добавляется техническая инструкция итог-блока. Ошибки custom-задания также не трогают файлы записей.

- [ ] **Step 5: Прогнать очередь, API и отмену**

Run: `node --test .worktrees/tz-structured-document/tz-demo/tools/test/jobs.test.mjs .worktrees/tz-structured-document/tz-demo/tools/test/custom-checks-api.test.mjs`
Expected: PASS; существующие тесты завершения, анализа, ошибок, таймаута, очереди и отмены сохраняют поведение.

---

### Task 4: Панель под оглавлением и редактор кастомной проверки

**Files:**
- Modify: `tz-demo/src/structured.html`
- Build: `tz-demo/TZ-structured.html`
- Browser check: `tz-demo/TZ-structured.html`

**Interfaces:**
- Consumes: CRUD API Task 2, существующие данные выбранного квартала/дома, общая инструкция и настройка агента structured-страницы.
- Produces: `#custom-checks`, `#custom-list`, `#custom-dialog`, `#custom-title`, `#custom-task`, `#custom-preview`; изолированные действия `data-custom-action`.
- Клиентское состояние `customState = { status: 'loading', message: '', version: '', checks: [], editingId: null, preview: false, saving: false }` не смешивается с `DATA` и состоянием реестра.

- [ ] **Step 1: Загрузить UI-навыки и перечитать шаблон перед правкой**

Вызвать `design` и `dsh-client-ui-ux`; перечитать `tz-demo/src/structured.html`, потому что in-app design mode может записывать стили прямо в HTML. Сохранить текущие размеры, цвета, типографику, русские подписи и существующие несохранённые изменения.

- [ ] **Step 2: Добавить отдельную панель под оглавлением**

Обернуть текущий `aside#outline` в левый вертикальный контейнер, не меняя порядок разделителя и `.doc-pane` в основной сетке:

```html
<div class="outline-stack">
  <aside class="panel outline" id="outline"><!-- существующее содержимое без изменений --></aside>
  <section class="panel custom-checks" id="custom-checks" aria-labelledby="custom-title-heading">
    <div class="custom-head">
      <h2 id="custom-title-heading">Кастомные проверки</h2>
      <button type="button" class="btn btn-sm" data-custom-action="add" aria-label="Добавить кастомную проверку" title="Добавить кастомную проверку">+</button>
    </div>
    <div id="custom-list" aria-live="polite"></div>
  </section>
</div>
```

CSS задаёт `.outline-stack { position: sticky; top: 80px; height: calc(100vh - 96px); display: grid; grid-template-rows: minmax(120px, 1fr) auto; gap: var(--s4); align-self: start; }`, убирает sticky у `#outline`, оставляет прокрутку `.outline-scroll` и ограничивает список кастомных проверок внутри панели. На `max-width: 1180px` контейнер становится статичным с `height: auto`, оглавление сохраняет предел 320px, кастомная панель идёт следом во всю ширину.

- [ ] **Step 3: Добавить модальное окно по существующему prompt-шаблону**

Добавить `#custom-dialog` с заголовком «Кастомная проверка», местом выбранного объекта, полем названия с `maxlength="120"`, многострочной задачей, счётчиком, предпросмотром и статусом. Действия: `copy`, `preview`, `revert`, `save`, `close`. Использовать классы текущего `#prompt-dialog`; добавить только стили `input` и двух полей, не копируя весь CSS реестрового окна. Кнопки «Типовая» нет.

- [ ] **Step 4: Реализовать чтение и отображение списка**

Добавить `loadCustomChecks()` с использованием существующего `readJson(response)` из structured-шаблона: `GET /api/custom-checks` с `cache: 'no-store'`, сохранение полного снимка и `renderCustomChecks()`. При `TypeError` сообщение: «Сервер демо не отвечает — откройте TZ control 2 через TZ2.bat»; при HTTP-ошибке показывается `error` сервера. Ошибка содержит кнопку `data-custom-action="retry"`.

Пустой список: «Дополнительная проверка появится здесь после сохранения». Каждая строка содержит кнопку названия `data-custom-action="edit"` с ID и отдельную зону состояния/запуска, заполнение которой завершается в Task 5. Весь title вставляется через существующий `esc`. При смене квартала/дома существующий обработчик дополнительно обновляет место в открытом редакторе и список состояний.

- [ ] **Step 5: Реализовать сборку промпта и состояние редактора**

Добавить функции с такими результатами:

```js
function customPromptOf(check) {
  const common = tasksState.data?.common ?? '';
  return [
    `Задача: ${check.title.trim()}`,
    `Объект: ${selected?.quarter ?? '?'}, дом ${selected?.house ?? '?'}`,
    '', check.task.trim(), '', 'Общая инструкция:', common,
  ].join('\n');
}
```

`customPromptOf` читает текущие `selected.quarter`, `selected.house` и уже загруженную `tasksState.data.common`; повторный запрос на каждый ввод не выполняется. `loadTasks()` после обновления `tasksState` обновляет открытый custom-preview, а `selectHouse(house)` после `selected = house` обновляет место в редакторе и вызывает `renderCustomChecks()`. `updateCustomEditor()` считает длину результата `customPromptOf`, использует `tasksState.data.limits.task` и `tasksState.data.limits.prompt`, отключает Save при неизменённых/пустых полях, превышении пределов или `customState.saving`; Preview показывает именно этот текст. Revert возвращает сохранённые title/task, для новой проверки — пустые. Copy использует `navigator.clipboard.writeText` и при отказе показывает инструкцию ручного копирования.

- [ ] **Step 6: Реализовать создание и редактирование с сохранением**

`openCustomEditor(id = null)` заполняет `editingId`, поля и место выбранного объекта, закрывает старый preview и открывает dialog. `saveCustomEditor()` отправляет:

```js
const creating = customState.editingId === null;
const response = await fetch(creating ? '/api/custom-checks' : `/api/custom-checks/${encodeURIComponent(customState.editingId)}`, {
  method: creating ? 'POST' : 'PUT',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    title: $('#custom-title').value,
    task: $('#custom-task').value,
    version: customState.version,
  }),
});
```

Пока идёт запрос, поля и действия редактирования блокируются. Успех заменяет `version` и `checks` полным ответом, закрывает окно и перерисовывает список. 409 оставляет ввод и показывает «Файл изменён вне окна — повторите загрузку списка»; остальные отказы оставляют окно открытым с сообщением. Esc и Close не выполняют запись. Отдельные listeners панели и dialog читают только `data-custom-action`, не попадая в реестровый `data-action` и его ранний выход для элементов вне `.requirement`.

В инициализации рядом с `loadTasks()`, `loadSettings()` и `restoreRecordReports()` добавить `void loadCustomChecks()`. `loadTasks()` и `loadSettings()` после `syncRunButtons()` дополнительно обновляют custom-редактор/кнопки; функции объявлены через `function`, поэтому существующий порядок вызовов сохраняется.

- [ ] **Step 7: Собрать и проверить CRUD в браузере**

Run: `node .worktrees/tz-structured-document/tz-demo/tools/build.mjs`
Expected: код 0, сборка включает новую панель и dialog.

В изолированном сервере с временным `customChecksPath` проверить: пустое состояние; +; блокировку пустых/длинных полей; предпросмотр с выбранными объектом и общей инструкцией; создание; редактирование; Revert; Copy; закрытие без сохранения; восстановление списка после reload; сообщение и Retry при недоступном API и при открытии через `file://`. Проверить клавиатурный фокус, Esc и отсутствие `window.__demoErrors`. Временный файл используется, чтобы не оставлять учебную проверку в данных владельца.

---

### Task 5: Запуск, опрос, ответ и отчёт кастомной проверки

**Files:**
- Modify: `tz-demo/src/structured.html`
- Build: `tz-demo/TZ-structured.html`
- Test: `tz-demo/tools/test/jobs.test.mjs`

**Interfaces:**
- Consumes: сохранённые проверки Task 4, `POST/GET /api/nw/jobs` Task 3, `settingsState.agentId`, `selected`, `customPromptOf(check)`, существующие `readJson` и `JOB_POLL_MS`.
- Produces: `customState.jobs`, `customState.starting`, `startCustomRun(id)`, `restoreCustomJobs()`, `applyCustomJobs(jobs)`, `ensureCustomPolling()`, `showCustomResult(id)`; строки получают состояния queued/sent/running/done/failed и действия отчёта.

- [ ] **Step 1: Добавить статус и кнопку запуска в строку**

Расширить клиентское состояние через `jobs: new Map()`, `starting: new Set()`, `pollTimer: 0`. Для каждой проверки выбрать последнее по `at` задание с совпадающими `recordId`, `quarter` и `house`. Активные фазы — `queued`, `sent`, `running`; им соответствуют «В очереди», «Отправлено», «Выполняется». `done` — «Готово», `failed` — «Ошибка». Без задания выводится нейтральная подпись «Ещё не запускалась для этого дома».

Кнопка «Проверить» вызывает `startCustomRun(check.id)`. Она disabled при `starting.has(id)`, активном задании, незагруженных tasks/settings, отсутствии `agentId`, пустом сохранённом тексте или превышении предела; title содержит конкретную причину. Смена дома перерисовывает строки и не показывает чужой результат.

- [ ] **Step 2: Реализовать запуск без повторного внешнего контура**

```js
async function startCustomRun(id) {
  const check = customState.checks.find((item) => item.id === id);
  if (!check || !selected || customState.starting.has(id) || tasksState.status !== 'ready' || settingsState.status !== 'ready' || !settingsState.agentId) return;
  customState.starting.add(id);
  customState.message = '';
  renderCustomChecks();
  try {
    const response = await fetch('/api/nw/jobs', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        recordId: id, agentId: settingsState.agentId, task: customPromptOf(check),
        quarter: selected.quarter, house: selected.house,
      }),
    });
    const body = await readJson(response);
    if (response.status === 409) await restoreCustomJobs();
    else if (!response.ok || !body?.job) throw new Error(body?.error ?? `сервер ответил ${response.status}`);
    else customState.jobs.set(body.job.id, body.job);
  } catch (error) {
    customState.message = error instanceof TypeError ? 'Сервер демо не отвечает' : error.message;
  } finally {
    customState.starting.delete(id);
    renderCustomChecks();
    ensureCustomPolling();
  }
}
```

`starting` закрывает окно между кликом и ответом POST, поэтому двойной клик не создаёт два задания. При сетевом TypeError показывается «Сервер демо не отвечает» и повтор разрешён. HTTP 409 после гонки заменяется чтением списка заданий, а не повторным POST. Агент читается из уже загруженного `settingsState.agentId`; новый выбор не добавляется.

- [ ] **Step 3: Восстановить и опрашивать задания**

При загрузке панели `restoreCustomJobs()` выполняет `GET /api/nw/jobs` через существующий `readJson`, передаёт массив в `applyCustomJobs(jobs)`, перерисовывает список и запускает опрос. `applyCustomJobs` сохраняет по `job.id` только задания, чей `recordId` есть среди custom-checks. Инициализация Task 4 становится `void loadCustomChecks().then(restoreCustomJobs)`, чтобы фильтрация не обгоняла загрузку списка проверок.

`ensureCustomPolling()` ставит один `setTimeout` на `JOB_POLL_MS`, если хотя бы одно задание активно; повторный вызов не создаёт параллельный таймер. Каждый успешный ответ заменяет соответствующие записи и перерисовывает список; временный сбой GET оставляет последнее известное состояние и повторяет опрос. Терминальные задания останавливают таймер. Отдельный custom-follower не вызывает реестровые `followJob()`, `applyPdfReport()` и `rebuildPages()`, не меняет `structured-results.json` и не запускает `/api/restart`.

- [ ] **Step 4: Показать ответ и PDF в существующем окне отчёта**

`showCustomResult(id)` использует последнее задание текущего дома и заполняет `#report-title` названием проверки. Тело содержит квартал, дом, агента, фазу, экранированный `answer` в `<pre class="custom-answer">` или `error`. Только при `job.phase === 'done' && job.reportPath` добавить:

```js
const reportHref = `/api/nw/report?path=${encodeURIComponent(job.reportPath)}`;
const reportLinks = `<a class="btn btn-sm" href="${esc(reportHref)}" target="_blank" rel="noopener">Открыть отчёт</a><a class="btn btn-sm btn-primary" href="${esc(reportHref)}&download=1">Скачать отчёт</a>`;
```

CSS `.custom-answer { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; }`. Без завершённого ответа окно не создаёт успешный результат; без `reportPath` ссылки не показываются.

- [ ] **Step 5: Проверить серверные гарантии и браузерный цикл**

Run: `node --test .worktrees/tz-structured-document/tz-demo/tools/test/jobs.test.mjs .worktrees/tz-structured-document/tz-demo/tools/test/custom-checks-api.test.mjs`
Expected: PASS, включая отсутствие записи результата реестра и дубликатов активного custom-задания.

В браузере с временным custom-хранилищем и `startFakeNw` проверить запуск, одну кнопку/таймер, queued → running → done, ответ после reload, failed без ссылок успеха, open/download PDF и изоляцию результатов другого дома. Не запускать настоящего агента. Убедиться, что обычная проверка записи по-прежнему сохраняет свой результат и инициирует предусмотренный ею цикл обновления.

---

### Task 6: Документация, сборка и итоговая приёмка

**Files:**
- Modify: `tz-demo/README.md`
- Modify: комментарий маршрутов в `tz-demo/tools/serve.mjs`
- Build: `tz-demo/TZ-structured.html`
- Verify only: `tz-demo/TZ-reports.html`, `tz-demo/TZ-uploads.html` и остальные существующие изменения не откатываются.

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces: задокументированные `custom-checks.json`, CRUD API и custom-ID в `/api/nw/jobs`; воспроизводимая сборка и браузерная проверка.

- [ ] **Step 1: Обновить документацию демо**

В разделе маршрутов README добавить `/api/custom-checks`: отдельное хранилище, версии, создание и редактирование. В описании `/api/nw/jobs` указать, что `recordId` может быть ID реестра или существующей кастомной проверки. В разделе structured-страницы описать панель под оглавлением, промпт с общей инструкцией и текущим домом, отсутствие удаления/пакетного запуска, in-memory срок жизни результатов и отсутствие изменений результатов реестра. В комментарии `serve.mjs` перечислить новые маршруты без дублирования всего README.

- [ ] **Step 2: Прогнать focused-тесты всего затронутого контура**

Run: `node --test .worktrees/tz-structured-document/tz-demo/tools/test/custom-checks.test.mjs .worktrees/tz-structured-document/tz-demo/tools/test/custom-checks-api.test.mjs .worktrees/tz-structured-document/tz-demo/tools/test/jobs.test.mjs .worktrees/tz-structured-document/tz-demo/tools/test/agent-tasks.test.mjs .worktrees/tz-structured-document/tz-demo/tools/test/public-access.test.mjs .worktrees/tz-structured-document/tz-demo/tools/test/nw-proxy.test.mjs .worktrees/tz-structured-document/tz-demo/tools/test/structured.test.mjs`
Expected: PASS всех тестов; существующая база перед изменениями — 121 PASS для structured/jobs/agent-tasks.

- [ ] **Step 3: Собрать страницы и проверить diff**

Run: `node .worktrees/tz-structured-document/tz-demo/tools/build.mjs`
Expected: код 0; `TZ-structured.html` содержит панель и dialog, источником изменений является `src/structured.html`.

Run: `git -C .worktrees/tz-structured-document diff --check && git diff --check -- docs/superpowers/specs/2026-12-08-tz-custom-checks-design.md docs/superpowers/plans/2026-12-08-tz-custom-checks.md`
Expected: пустой вывод. Отдельно просмотреть `git diff --stat` и убедиться, что чужие изменения не исчезли.

- [ ] **Step 4: Обновить демо на порту 8766 и проверить адаптивность**

Если 8766 работает под существующим надзорником, использовать штатный `POST /api/restart`, не запуская `TZ2.bat` и не уничтожая процессы. После готовности открыть [TZ-structured.html](http://127.0.0.1:8766/TZ-structured.html). Если надзорника нет, поднять отдельный тестовый порт с временными данными и сообщить фактический URL вместо утверждения об обновлении 8766.

На 1536×900, 1280×720, 1024×768 и 390×844 проверить: панель непосредственно под оглавлением; отсутствие горизонтальной прокрутки; читаемые длинные названия; доступные +, поля, Save, Run и отчёт; видимый фокус; корректные Esc и возврат фокуса. Проверить, что оглавление, drag/drop, Enter, фильтры, splitter, селекторы дома и обычные отчёты работают. `window.__demoErrors` пуст, внешних resource requests нет; к серверу демо идут только заявленные API.

- [ ] **Step 5: Зафиксировать фактический результат**

Сообщить выполненные команды и их результат, число тестов, URL проверки, сценарии с `startFakeNw` и любые непроверенные элементы. Не выдавать fake-прогон за проверку настоящим агентом. Не создавать коммит без отдельного запроса владельца.
