# Удаление прогонов и проверок Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** показывать на `reports.html` реальные прогоны и окончательно удалять прогон или отдельную проверку после подтверждения, очищая связанные результаты и пересобирая документы.

**Architecture:** общий читатель `runs/` и чистая проекция `reports.mjs` используются и сборкой, и новым сервисом `createReportRuns`. Сервис сериализует чтение и удаление, работает на временной копии, пересобирает PDF/HTML и восстанавливает исходные файлы при ошибке. HTTP-маршруты монтируются до общего прокси; браузер получает журнал по API и удаляет элементы только после успешного обновления.

**Tech Stack:** Node.js >= 24.9, ESM, `node:test`, `assert/strict`, `jsdom`, ванильные HTML/CSS/JS, существующие Python-скрипты PDF через `build-run-pdfs.mjs`.

**Спецификация:** [2026-12-22-tz-report-deletion-design.md](../specs/2026-12-22-tz-report-deletion-design.md).

## Global Constraints

- Работать только в `tz-demo/` и уже созданных документах `docs/superpowers/{specs,plans}/`; `packages/`, `apps/`, `vendor/` не изменять.
- Сохранить существующие незакоммиченные изменения пользователя; не применять `git checkout`, `git restore`, `git reset` или массовое перезаписывание файлов.
- Коммиты и публикация не входят в работу без отдельной явной просьбы пользователя.
- Автоматические тесты выполняются только на временных каталогах. Не вызывать удаление против реального `tz-demo/runs` и реального `structured-results.json`.
- Внешний сайт NW не изменять. Локальные прогоны и `structured-results.json` удаляются; уже опубликованные на NW файлы остаются.
- Сами требования, реестр, задачи агенту и исходная проектная документация не удаляются.
- Стиль соседних файлов: ESM, отступ 2 пробела, одинарные кавычки, русские сообщения и локальные комментарии, ровно один перевод строки в конце файла.
- Ошибки несут числовой `.status`; ответ об успехе отправляется только после пересборки. При неудачном восстановлении сообщить путь к сохранённой резервной копии.
- Перед изменением HTML загрузить `design:design`; перед браузерной проверкой — `browser-testing-with-devtools`.

## Карта файлов

- Create `tz-demo/tools/report-store.mjs` — чтение `runs/<runId>/checks.json`, PDF, PNG и индексов в структуру входа проекции.
- Modify `tz-demo/tools/build.mjs` — использовать общий `collectReports(RUNS)` вместо локальных функций чтения.
- Modify `tz-demo/tools/reports.mjs` — экспортировать чистую `projectRuns(inputs, context)`; `reportsHtml` использует её.
- Create `tz-demo/tools/report-runs.mjs` — сериализованный журнал и транзакционные `deleteRun`/`deleteCheck` с откатом.
- Create `tz-demo/tools/test/report-store.test.mjs` — файловые тесты читателя.
- Create `tz-demo/tools/test/report-runs.test.mjs` — удаление, связанные результаты, вырезки, вызовы пересборки и откат.
- Modify `tz-demo/tools/test/reports.test.mjs` — проверка совместимости чистой проекции.
- Modify `tz-demo/experimental/serve.mjs` — `GET /api/report-runs`, два `DELETE`-маршрута, размеченный PDF конкретного прогона.
- Modify `tz-demo/experimental/annotated.mjs` — пакетная сборка по `checks` одного `runId`.
- Modify `tz-demo/experimental/reports.html` — реальный журнал, собственные документы/проверки, крестики и подтверждение.
- Modify `tz-demo/experimental/test/reports.test.mjs` — JSDOM-тесты реального журнала и удаления.
- Modify `tz-demo/experimental/test/serve.test.mjs` — API, статусы, отсутствие проксирования и выбор прогона для PDF.
- Modify `tz-demo/experimental/README.md` — текущее поведение, API, последствия и проверка.

---

### Task 1: Общий читатель и чистая проекция реальных прогонов

**Files:**
- Create: `tz-demo/tools/report-store.mjs`
- Modify: `tz-demo/tools/build.mjs:8-126,411`
- Modify: `tz-demo/tools/reports.mjs:456-471`
- Test: `tz-demo/tools/test/report-store.test.mjs`, `tz-demo/tools/test/reports.test.mjs`

**Interfaces:**
- Produces: `collectReports(runsDir)` → `Array<{directory,data,files,dirTime,crops,checkReports}>`.
- Produces: `projectRuns(inputs, context = {})` → `Array<Run>`, где `Run` содержит `id,date,time,rev,object,complex,tz,checks,hasRemarks,statusCounts,checkItems,sections,passRate,coverage,byDomain,byClass,problems,documents,quarter,house`.
- Consumes: существующие `visibleRuns`, `reportOutputFiles` и правила `reports.mjs` не меняют формат данных.

- [ ] **Step 1: Написать падающий файловый тест**

Создать `report-store.test.mjs` с fixture, содержащей `checks.json`, `%PDF`-файлы, PNG-сигнатуру, `checks/_index.json` и `crops/C-01.png`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectReports } from '../report-store.mjs';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const data = {
  run: {
    id: '2026-12-05-7.3-first-batch', date: '05.12.2026', rev: 5,
    object: 'Дом 7.3', complex: 'Квартал 7', tz: 'ТЗ, ревизия 5',
    protocol_title: 'Протокол', appendix_title: 'Приложение',
    outputs: { protocol: '01.md', appendix: '02.md' },
    statuses: ['соответствует', 'не соответствует', 'частично', 'не проверено'],
  },
  checks: [{ id: 'П-01', status: 'не соответствует', facts: [{ sheet: 'АР.1', text: 'Факт', crops: [{ id: 'C-01' }] }] }],
};

test('collectReports читает документы, вырезки и индекс PDF проверки', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tz-report-store-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const runDir = join(root, data.run.id);
  await mkdir(join(runDir, 'checks'), { recursive: true });
  await mkdir(join(runDir, 'crops'), { recursive: true });
  await writeFile(join(runDir, 'checks.json'), JSON.stringify(data));
  await writeFile(join(runDir, '01.pdf'), '%PDF-1.4');
  await writeFile(join(runDir, '02.pdf'), '%PDF-1.4');
  await writeFile(join(runDir, 'crops', 'C-01.png'), PNG);
  await writeFile(join(runDir, 'checks', 'П-01.pdf'), '%PDF-1.4');
  await writeFile(join(runDir, 'checks', '_index.json'), JSON.stringify({ 'П-01': { file: 'П-01.pdf', pages: [2, 2] } }));
  const [input] = await collectReports(root);
  assert.equal(input.directory, data.run.id);
  assert.equal(input.files['01.pdf'].signature, '%PDF');
  assert.equal(input.crops['C-01'].signature, 'PNG');
  assert.deepEqual(input.checkReports['П-01'], { name: 'П-01.pdf', size: 8, signature: '%PDF' });
});
```

Добавить в существующий `reports.test.mjs` импорт `projectRuns` и утверждение `assert.deepEqual(projectRuns([makeInput()]), payloadOf(reportsHtml(TEMPLATE, [makeInput()])).runs)`.

- [ ] **Step 2: Запустить тесты и убедиться в причине отказа**

Run: `node --test tz-demo/tools/test/report-store.test.mjs tz-demo/tools/test/reports.test.mjs`
Expected: FAIL: `Cannot find module .../report-store.mjs` и отсутствующий экспорт `projectRuns`.

- [ ] **Step 3: Вынести чтение и проекцию без изменения поведения**

Перенести из `build.mjs` в `report-store.mjs` `readJson`, `headBytes`, `pdfSignature`, `collectCrops`, `collectCheckReports`; заменить завершение процесса в `readJson` на выброшенную ошибку с тем же текстом. Экспортировать:

```js
export async function collectReports(runsDir) {
  const entries = await readdir(runsDir, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const inputs = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const directory = entry.name;
    const runDir = resolve(runsDir, directory);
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
    inputs.push({ directory, data, files, dirTime: statSync(runDir).mtimeMs, crops: collectCrops(runDir, directory), checkReports: collectCheckReports(runDir, directory) });
  }
  return inputs;
}
```

В `build.mjs` оставить `reportInputs = visibleRuns(await collectReports(RUNS));`: файл является ESM и допускает `await` на верхнем уровне существующего блока сборки. Удалить перенесённые локальные помощники и неиспользуемые импорты `fs`.

В `reports.mjs` вынести существующее тело проекции:

```js
export function projectRuns(inputs, context = {}) {
  if (!Array.isArray(inputs)) fail('inputs должен быть массивом');
  const checkedContext = validateContext(context);
  return visibleRuns(inputs).map((input) => projectRun(input, checkedContext))
    .sort((a, b) => b.order - a.order || a.value.id.localeCompare(b.value.id, 'ru'))
    .map((entry) => entry.value);
}

export function reportsHtml(template, inputs, context = {}) {
  if (typeof template !== 'string' || !template.includes(REPORTS_MARKER)) fail(`в шаблоне нет маркера ${REPORTS_MARKER}`);
  const json = JSON.stringify({ runs: projectRuns(inputs, context) }).replace(/</g, '\\u003c');
  return template.replace(REPORTS_MARKER, () => `const DATA = ${json};`);
}
```

- [ ] **Step 4: Запустить проверку совместимости**

Run: `node --test tz-demo/tools/test/report-store.test.mjs tz-demo/tools/test/reports.test.mjs`
Expected: PASS всех тестов; существующие ожидания `reportsHtml` не изменены.

Run: `node tz-demo/tools/build.mjs`
Expected: сборка завершается без ошибки; `git diff --stat -- tz-demo/TZ-control.html tz-demo/TZ-structured.html tz-demo/TZ-reports.html tz-demo/TZ-uploads.html` показывает только изменившийся штамп сборки, если он обновляется генератором.

---

### Task 2: Транзакционное удаление с очисткой результатов и откатом

**Files:**
- Create: `tz-demo/tools/report-runs.mjs`
- Test: `tz-demo/tools/test/report-runs.test.mjs`

**Interfaces:**
- Consumes: `collectReports`, `projectRuns`, `visibleRuns`.
- Produces: `createReportRuns(options)` → `{ listRuns(), deleteRun(runId), deleteCheck(runId, checkId) }`.
- Options: `{runsDir, resultsPath = (rev) => ..., tempRoot, rebuildRun = async (runDir) => ..., rebuildPages = async () => ..., context = () => ({})}`.
- `listRuns()` → `Run[]`; удаление возвращает `{deleted:'run',runId,recordIds}` или `{deleted:'check',runId,checkId,recordIds}`.

- [ ] **Step 1: Написать падающие тесты удаления и отката**

Создать fixture с двумя проверками. `П-01` ссылается на `ТЗ5-0133` и использует `C-shared`, `C-only`; `П-02` ссылается на `ТЗ5-0144` и тоже использует `C-shared`. Результаты содержат обе записи, вариант `ТЗ5-0133` с `versionKey:'v2'` и несвязанную `ТЗ5-9999`.

Основные тесты:

```js
test('deleteCheck удаляет проверку, все её результаты и только личную вырезку, затем меняет прогон', async (t) => {
  const fixture = await makeFixture(t);
  const service = createReportRuns(fixture.options);
  const result = await service.deleteCheck(fixture.runId, 'П-01');
  assert.deepEqual(result.recordIds, ['ТЗ5-0133']);
  const checks = await readJson(fixture.checksPath);
  assert.deepEqual(checks.checks.map((check) => check.id), ['П-02']);
  const results = await readJson(fixture.resultsPath);
  assert.deepEqual(results.map((item) => item.id), ['ТЗ5-9999']);
  assert.equal(await exists(join(fixture.runDir, 'crops', 'C-only.png')), false);
  assert.equal(await exists(join(fixture.runDir, 'crops', 'C-shared.png')), true);
  assert.deepEqual(fixture.calls, ['run', 'pages']);
  assert.equal((await service.listRuns())[0].checks, 1);
});

test('deleteRun удаляет каталог и связанные результаты всех версий', async (t) => {
  const fixture = await makeFixture(t);
  await createReportRuns(fixture.options).deleteRun(fixture.runId);
  assert.equal(await exists(fixture.runDir), false);
  assert.deepEqual((await readJson(fixture.resultsPath)).map((item) => item.id), ['ТЗ5-9999']);
  assert.deepEqual(fixture.calls, ['pages']);
});

test('ошибка buildRun или buildPages восстанавливает каталог и результаты', async (t) => {
  const fixture = await makeFixture(t, { failAt: 'pages' });
  const beforeChecks = await readFile(fixture.checksPath, 'utf8');
  const beforeResults = await readFile(fixture.resultsPath, 'utf8');
  await assert.rejects(createReportRuns(fixture.options).deleteCheck(fixture.runId, 'П-01'), /сборка pages/);
  assert.equal(await readFile(fixture.checksPath, 'utf8'), beforeChecks);
  assert.equal(await readFile(fixture.resultsPath, 'utf8'), beforeResults);
  assert.equal(await exists(join(fixture.runDir, 'crops', 'C-only.png')), true);
});

test('deleteCheck последней проверки удаляет весь прогон; чтение ждёт операцию', async (t) => {
  const fixture = await makeFixture(t, { oneCheck: true, delayPages: true });
  const service = createReportRuns(fixture.options);
  const deletion = service.deleteCheck(fixture.runId, 'П-01');
  const reading = service.listRuns();
  await deletion;
  assert.deepEqual(await reading, []);
});
```

Добавить тесты `400` для `../outside`, `404` для неизвестного прогона/проверки и сохранение резервной копии с `.recoveryPath`, если и пересборка, и восстановление завершаются ошибкой.

- [ ] **Step 2: Запустить тесты и подтвердить отсутствие реализации**

Run: `node --test tz-demo/tools/test/report-runs.test.mjs`
Expected: FAIL: `Cannot find module .../report-runs.mjs`.

- [ ] **Step 3: Реализовать очистку копии прогона**

В `report-runs.mjs` использовать `fs/promises`, `randomUUID`, `execFile` через `promisify`. Идентификаторы:

```js
const fail = (status, message) => Object.assign(new Error(message), { status });
function safeRunId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/.test(value) || value.includes('..')) throw fail(400, 'некорректный идентификатор прогона');
  return value;
}
function safeCheckId(value) {
  if (typeof value !== 'string' || !value || value.length > 128 || value === '.' || value === '..' || /[\\/]/.test(value)) throw fail(400, 'некорректный идентификатор проверки');
  return value;
}
```

`removeCheckFromCopy(runDir, checkId)` записывает новый `checks.json` атомарно и выполняет именно эти правила:

```js
const remainingCropIds = new Set(nextChecks.flatMap((check) => (check.facts ?? []).flatMap((fact) => (fact.crops ?? []).map((crop) => crop.id))));
for (const cropId of previousCropIds) {
  if (remainingCropIds.has(cropId)) continue;
  await rm(join(runDir, 'crops', `${cropId}.png`), { force: true });
  delete cropIndex[cropId];
}
await writeJsonIfPresent(join(runDir, 'crops', '_index.json'), cropIndex);
if (cropSpec) {
  cropSpec.spec = cropSpec.spec.filter((crop) => remainingCropIds.has(crop.id));
  await writeJson(join(runDir, 'crops.json'), cropSpec);
}
await rm(join(runDir, 'checks', `${checkId}.pdf`), { force: true });
delete checkIndex[checkId];
await writeJsonIfPresent(join(runDir, 'checks', '_index.json'), checkIndex);
```

Связанные `recordIds` берутся только из удаляемой проверки либо из всех проверок удаляемого прогона. Фильтр результатов — `results.filter((item) => !recordIds.has(item.id))`, без дополнительного условия по `versionKey`.

- [ ] **Step 4: Реализовать сериализацию, пересборку и откат**

Все публичные методы проходят одну очередь:

```js
let tail = Promise.resolve();
const exclusive = (operation) => {
  const result = tail.then(operation);
  tail = result.then(() => undefined, () => undefined);
  return result;
};
```

Внутренняя `list()` вызывает `projectRuns(visibleRuns(await collectReports(runsDir)), await context())`.

Для `deleteCheck` сначала скопировать прогон в `mkdtemp(join(tempRoot, 'delete-'))/staged`, изменить копию и вызвать `rebuildRun(staged)`. Если проверка последняя, перейти к ветке удаления всего прогона без `rebuildRun`.

Затем в той же рабочей папке сохранить исходный `structured-results.json`, атомарно записать отфильтрованный файл и выполнить замену:

```js
await rename(runDir, backupDir);
originalMoved = true;
if (hasStagedRun) await rename(stagedDir, runDir);
await rebuildPages();
await rm(workDir, { recursive: true, force: true });
```

В `catch` восстановить `structured-results.json` из сохранённого буфера (или удалить созданный файл, если исходного не было), удалить изменённый `runDir`, вернуть `backupDir` на место и повторно вызвать `rebuildPages`. Только после успешного восстановления удалить `workDir`. Если любой шаг восстановления падает, не удалять `workDir`; выбросить ошибку `500` с текстом `` `не удалось восстановить данные; резервная копия: ${workDir}` `` и свойством `recoveryPath`.

По умолчанию `rebuildRun` и `rebuildPages` вызывают:

```js
await execFileAsync(process.execPath, [buildRunScript, runDir], { cwd: ROOT, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
await execFileAsync(process.execPath, [buildPagesScript], { cwd: ROOT, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
```

- [ ] **Step 5: Запустить тесты удаления и совместимости**

Run: `node --test tz-demo/tools/test/report-runs.test.mjs tz-demo/tools/test/report-store.test.mjs tz-demo/tools/test/reports.test.mjs`
Expected: PASS; после каждого теста временные fixture удалены, реальный `tz-demo/runs` не менялся.

---

### Task 3: HTTP API и размеченный PDF выбранного прогона

**Files:**
- Modify: `tz-demo/experimental/serve.mjs`
- Modify: `tz-demo/experimental/annotated.mjs:44-58,168-200`
- Test: `tz-demo/experimental/test/serve.test.mjs`, `tz-demo/experimental/test/annotated.test.mjs` при наличии

**Interfaces:**
- Consumes: `createReportRuns(options)` из Task 2.
- Produces: `GET /api/report-runs` → `{runs}`; `DELETE /api/report-runs/<runId>` и `/checks/<checkId>` → результат сервиса.
- Produces: `GET /api/annotated-pdf?package=<runId>[&inline=1]`; `<runId>` — стабильный идентификатор, не число.

- [ ] **Step 1: Написать падающие API-тесты**

В `serve.test.mjs` создать сервер с `reportService`:

```js
const calls = [];
const reportService = {
  listRuns: async () => [{ id: '2026-12-05-7.3-first-batch', checks: 1 }],
  deleteRun: async (runId) => { calls.push(['run', runId]); return { deleted: 'run', runId, recordIds: [] }; },
  deleteCheck: async (runId, checkId) => { calls.push(['check', runId, checkId]); return { deleted: 'check', runId, checkId, recordIds: [] }; },
};
const server = createExperimentServer({ backend: backendUrl, reportService });
```

Проверить `GET`, кириллический `checkId` через `encodeURIComponent`, `404` из `.status`, `405` для `POST /api/report-runs`, а также `backendSeen` без `/api/report-runs`. Добавить тест, что `package=2026-12-05-7.3-first-batch` не проходит старую числовую валидацию и передаёт в сборщик этот прогон; `package=abc` теперь получает `404`, `package=..%2Foutside` — `400`.

- [ ] **Step 2: Запустить тесты и убедиться в старом поведении**

Run: `node --test tz-demo/experimental/test/serve.test.mjs`
Expected: FAIL: `/api/report-runs` уходит в прокси, `package=<runId>` отвечает `400` из-за `/^\d+$/`.

- [ ] **Step 3: Подключить сервис и маршруты до прокси**

Добавить опцию `reportService = null` в `createExperimentServer`. Если она не задана, создать `createReportRuns({runsDir: RUNS_DIR, context: reportContext})`. `reportContext` повторяет контекст `build.mjs`: `readTasks().tasks.keys()`, `buildings.json`, `readRegistry(loadRevision(currentRevision()))`, `part/topic` из частей ревизии.

Маршрут:

```js
async function reportRunsRoute(req, res, pathname) {
  const checkMatch = /^\/api\/report-runs\/([^/]+)\/checks\/([^/]+)$/.exec(pathname);
  const runMatch = /^\/api\/report-runs\/([^/]+)$/.exec(pathname);
  if (pathname !== '/api/report-runs' && !runMatch && !checkMatch) return false;
  try {
    const method = req.method ?? 'GET';
    if (pathname === '/api/report-runs') {
      if (method !== 'GET' && method !== 'HEAD') throw new RequestError(405, `метод ${method} не поддерживается`);
      sendJson(res, 200, { runs: await reportRuns.listRuns() });
    } else {
      if (method !== 'DELETE') throw new RequestError(405, `метод ${method} не поддерживается`);
      const result = checkMatch
        ? await reportRuns.deleteCheck(checkMatch[1], checkMatch[2])
        : await reportRuns.deleteRun(runMatch[1]);
      sendJson(res, 200, result);
    }
  } catch (error) {
    sendJson(res, statusOfError(error), { error: error.message, ...(error.recoveryPath ? { recoveryPath: error.recoveryPath } : {}) });
  }
  return true;
}
```

Вызвать маршрут до `experimentDataRoute` и общего `/api/*`.

- [ ] **Step 4: Собирать размеченный PDF только из выбранного прогона**

В `annotated.mjs` заменить пакетную сборку по `recordIds` на:

```js
async function buildPackage({ runsDir, repoRoot, run }) {
  const loaded = await loadChecks(runsDir, run);
  const entries = [];
  for (const check of loaded.data.checks) {
    entries.push(await collectCheckAnnotations({ runsDir, repoRoot, run, checkId: check.id }));
  }
  if (!entries.length) throw fail(404, `в прогоне ${run} нет проверок с размеченными данными`);
  return {
    filename: `Размеченный_${safeName(run)}.pdf`,
    plan: mergePlan(entries, { title: `Размеченный PDF · ${run}`, subject: `Проверок в пакете: ${entries.length}` }),
  };
}
```

Параметр сборщика — `packageRun`; ветка вызова — `packageRun ? buildPackage({runsDir,repoRoot,run:packageRun}) : buildSingle(...)`. В `annotatedPdfRoute` не загружать `structured-results` и не ограничивать пакет цифрами: передать `packageRun: packageNumber`; без `package`, `record` или пары `run/check` оставить `400`.

- [ ] **Step 5: Запустить серверные тесты**

Run: `node --test tz-demo/experimental/test/serve.test.mjs`
Expected: PASS; запросы журнала и размеченного PDF не попадают в общий прокси.

---

### Task 4: Реальный журнал и собственные документы каждого прогона

**Files:**
- Modify: `tz-demo/experimental/reports.html`
- Test: `tz-demo/experimental/test/reports.test.mjs`

**Interfaces:**
- Consumes: `GET /api/report-runs` и документы `run.documents`, `run.checkItems`, `run.statusCounts`, `run.byDomain`.
- Produces: `journal = {status:'idle'|'loading'|'ready'|'error',runs:[],error:''}`, `loadRuns()`, `openReportsDialog(run)`.
- Produces: `activeRunId` для окна; крестики добавляются в Task 5.

- [ ] **Step 1: Переписать JSDOM fixtures на реальную проекцию**

Создать `runsPayload()` с двумя прогонами. Первый содержит документы protocol/appendix, проверки `П-01` (`fail`) и `П-02` (`pass`), `byDomain:[{domain:'АР'}]`, `passRate:50`, даты 05.12.2026 и 26.11.2026. Проверка содержит:

```js
{
  id: 'П-01', status: 'не соответствует', tone: 'fail', title: 'Высота потолков МОП',
  domain: 'АР', section: '1.1', requirement: 'Не ниже 2,5 м', found: 'Показано 2,2 м',
  conclusion: 'Не соответствует', sheets: '17', remarks: ['Увеличить высоту'], request: [],
  registry: [{ id: 'ТЗ5-0133', quote: 'Не ниже 2.5м' }],
  targets: [{ id: 'ТЗ5-0133', page: 12, domain: 'АР', section: '1.1' }],
  facts: [{ sheet: '7.3-АР.17', text: 'Проёмы 2100 мм', crops: [{ id: 'C-01a', caption: 'Ведомость', href: '/runs/run/crops/C-01a.png', ready: true }] }],
  comparison: { header: ['Требование', 'Факт'], rows: [['2500 мм', '2100 мм']] },
  report: { href: '/runs/run/checks/%D0%9F-01.pdf', name: 'П-01.pdf', ready: true, size: 1024 },
}
```

`openPage` должен отвечать на `/api/report-runs`, а не `/api/experiment-data`; `Date.now()` фиксируется на 22.12.2026 для периодов. Существующие тесты фильтров и сортировки адаптировать к идентификаторам прогонов вместо чисел.

Добавить ожидания: два прогона, `Пакет 2026-12-05-7.3-first-batch`, только две его проверки, ссылки `/runs/<runId>/...`, размеченный PDF `?package=<runId>`, отсутствие `.demo-badge` и текста «демо-данные», загрузка/ошибка/повтор/пустой журнал.

- [ ] **Step 2: Запустить JSDOM-тесты и подтвердить отказ**

Run: `node --test tz-demo/experimental/test/reports.test.mjs`
Expected: FAIL: страница использует встроенные `RUNS` и `/api/experiment-data`.

- [ ] **Step 3: Заменить источник данных и отрисовку строк**

Удалить встроенные `RUNS`, `NOW` от самого свежего пакета и глобальный `checkDocs`. Добавить:

```js
const journal = { status: 'idle', runs: [], error: '' };
let activeRunId = '';
async function loadRuns() {
  if (journal.status === 'loading') return;
  journal.status = 'loading';
  journal.error = '';
  render();
  try {
    const response = await fetch('/api/report-runs', { cache: 'no-store' });
    const body = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(body?.runs)) throw new Error(body?.error ?? `сервер ответил ${response.status}`);
    journal.runs = body.runs;
    journal.status = 'ready';
  } catch (error) {
    journal.status = 'error';
    journal.error = error?.message ?? String(error);
  }
  render();
}
```

`render()` использует `journal.runs`; `matches()` вычисляет период от `Date.now()`. Значения строк берутся без выдумывания: номер — `run.id`, объект — `houseLabel(run)` или `run.object`, ревизия — `run.rev`, разделы — `run.byDomain.map((row) => row.domain)`, число — `run.checks`, процент — `run.passRate`, статусы — `run.statusCounts`, готовность — число `documents.filter((doc) => doc.ready)`. Длительность не показывать.

Добавить `runStamp(run)` для `datetime` и сортировки: дата `ДД.ММ.ГГГГ` плюс `ЧЧ:ММ` из `run.time`; если `time` уже содержит полную дату, использовать её. Верхний диапазон первой колонки и `overflow-wrap:anywhere` настроить для длинного `runId`.

- [ ] **Step 4: Отрисовать документы и проверки реального прогона**

`reportDocs(run)` возвращает `run.documents` с абсолютным `href` и третий документ:

```js
{ type: 'Размеченный PDF', file: `Размеченный_${run.id}.pdf`, ready: true,
  href: `/api/annotated-pdf?package=${encodeURIComponent(run.id)}`,
  openHref: `/api/annotated-pdf?package=${encodeURIComponent(run.id)}&inline=1` }
```

Убрать `REPORT_DISABLED_TITLE` и демонстрационное предупреждение. Для готового протокола/приложения рендерить настоящие ссылки, для отсутствующего PDF — disabled с `PDF не сформирован`.

`checkDocHtml(check)` показывает `check.id,title,tone,status,conclusion`, `check.targets`, PDF `check.report`. Подробное окно показывает `requirement,found,conclusion,sheets,registry,comparison,facts,remarks,request`; существующий безопасный markdown-рендерер использовать для текстовых полей, чтобы сохранить текущую незакоммиченную поддержку markdown и экранирование HTML. Вложения вырезок — только `crop.href` из локального `runs/`, с `alt=crop.caption || crop.id`.

При повторном открытии по `activeRunId` список всегда берётся из выбранного `run.checkItems`, не из актуальных результатов другого прогона.

- [ ] **Step 5: Запустить JSDOM-тесты**

Run: `node --test tz-demo/experimental/test/reports.test.mjs`
Expected: PASS; `window.__demoErrors` отсутствует, общие и вложенные окна закрываются, фильтры работают после загрузки.

---

### Task 5: Крестики, подтверждение и обновление после удаления

**Files:**
- Modify: `tz-demo/experimental/reports.html`
- Test: `tz-demo/experimental/test/reports.test.mjs`

**Interfaces:**
- Consumes: `journal`, `activeRunId`, `loadRuns`, API из Task 3.
- Produces: `openDeleteConfirm({kind:'run'|'check',runId,checkId?})`; один `pendingDeletion` запрещает параллельные операции.

- [ ] **Step 1: Написать падающие тесты пользовательского сценария**

Добавить тесты:

```js
test('крестик пакета требует подтверждение и отправляет DELETE', async (t) => {
  const { window, requests } = openPage(t, { deletion: true });
  await waitFor(() => window.document.querySelectorAll('.run-row').length === 2);
  const document = window.document;
  click(window, document.querySelector('[data-action="delete-run"]'));
  assert.equal(document.getElementById('delete-dialog').open, true);
  assert.equal(requests.filter((request) => request.method === 'DELETE').length, 0);
  click(window, document.getElementById('delete-cancel'));
  assert.equal(requests.filter((request) => request.method === 'DELETE').length, 0);
  click(window, document.querySelector('[data-action="delete-run"]'));
  click(window, document.getElementById('delete-ok'));
  await waitFor(() => requests.some((request) => request.method === 'DELETE'));
  assert.equal(requests.find((request) => request.method === 'DELETE').url, '/api/report-runs/2026-12-05-7.3-first-batch');
});

test('крестик проверки сообщает последствия, ошибка не удаляет строку, последняя проверка предупреждает о пакете', async (t) => {
  const { window, requests } = openPage(t, { deleteCheckFails: true });
  await openFirstReport(window);
  click(window, window.document.querySelector('[data-action="delete-check"]'));
  assert.match(window.document.getElementById('delete-message').textContent, /странице «Проверки»/);
  click(window, window.document.getElementById('delete-ok'));
  await waitFor(() => !window.document.getElementById('delete-error').hidden);
  assert.equal(window.document.querySelectorAll('.check-doc').length, 2);
  assert.match(window.document.getElementById('delete-error').textContent, /пересборка не удалась/);
  assert.equal(requests.filter((request) => request.method === 'DELETE').length, 1);
});
```

Отдельно проверить текст `Это последняя проверка: весь пакет будет удалён`, блокировку `delete-ok` во время отложенного ответа, `DELETE .../checks/%D0%9F-01`, закрытие окна удалённого прогона и повторный `GET /api/report-runs` после успеха.

- [ ] **Step 2: Запустить тесты и убедиться в отсутствии действий**

Run: `node --test tz-demo/experimental/test/reports.test.mjs`
Expected: FAIL: элементы `[data-action="delete-run"]`, `[data-action="delete-check"]`, `delete-dialog` отсутствуют.

- [ ] **Step 3: Добавить крестики и доступное окно подтверждения**

В действия строки и карточки добавить одинаковый SVG-крестик:

```html
<button type="button" class="delete-btn" data-action="delete-run" data-run-id="..." aria-label="Удалить пакет ..." title="Удалить пакет">
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="m4 4 8 8M12 4l-8 8"/></svg>
</button>
```

Для проверки `data-action="delete-check"`, `data-check-id`, доступное имя `Удалить проверку <id>`. Минимальная область — 32×32 px, цвет `--fail-ink` при hover/focus, видимый `:focus-visible`, на мобильном кнопки не перекрывают текст.

Добавить `<dialog id="delete-dialog" aria-labelledby="delete-title" aria-describedby="delete-message">` с `delete-title`, `delete-message`, скрытым `delete-error[role=alert]`, `delete-cancel`, красной `delete-ok`. Во время операции `delete-ok.disabled=true`, текст `Удаление…`; `cancel` при блокировке предотвращается.

- [ ] **Step 4: Реализовать запрос и согласованное обновление**

Текст пакета: `Будут безвозвратно удалены файлы прогона <runId> и связанные актуальные результаты на странице «Проверки». Требования и задачи агенту сохранятся.`

Текст проверки: `Проверка <checkId> будет удалена из прогона вместе с PDF и неиспользуемыми вырезками. Связанные актуальные результаты на странице «Проверки» также будут удалены, общие документы прогона пересоберутся.` Для последней: `Это последняя проверка: весь пакет <runId> и его файлы будут удалены вместе со связанными актуальными результатами.`

Обработчик:

```js
async function confirmDeletion() {
  if (!pendingDeletion || deleteBusy) return;
  deleteBusy = true;
  const request = pendingDeletion;
  try {
    const path = request.kind === 'run'
      ? `/api/report-runs/${encodeURIComponent(request.runId)}`
      : `/api/report-runs/${encodeURIComponent(request.runId)}/checks/${encodeURIComponent(request.checkId)}`;
    const response = await fetch(path, { method: 'DELETE', headers: { accept: 'application/json' } });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error ?? `сервер ответил ${response.status}`);
    await loadRuns();
    if (journal.status !== 'ready') throw new Error(journal.error || 'обновлённый журнал не загрузился');
    if (request.kind === 'run' || !journal.runs.some((run) => run.id === request.runId)) closeReportsDialog();
    else if ($('#reports-dialog').open) renderReportsDialog(journal.runs.find((run) => run.id === request.runId));
    closeDeleteConfirm();
  } catch (error) {
    showDeleteError(error?.message ?? String(error));
  } finally {
    deleteBusy = false;
    updateDeleteButtons();
  }
}
```

`loadRuns()` должен разрешать принудительное обновление после завершения DELETE; для этого вызов происходит после завершения предыдущего запроса и не отклоняется состоянием `ready`. Не удалять DOM до успешного ответа и обновления журнала.

- [ ] **Step 5: Запустить полный набор тестов страницы**

Run: `node --test tz-demo/experimental/test/reports.test.mjs`
Expected: PASS; отмена не вызывает DELETE, повторный клик не создаёт второй DELETE, ошибка оставляет строку и диалог открытыми.

---

### Task 6: Документация и проверка на копии без удаления реальных данных

**Files:**
- Modify: `tz-demo/experimental/README.md`
- Modify: `tz-demo/experimental/test/serve.test.mjs`
- Verify: временная копия реального прогона вне `tz-demo/runs`

**Interfaces:**
- Consumes: все предыдущие интерфейсы.
- Produces: актуальное описание журнала, маршрутов, пересборки, отката и ограничения внешних отчётов NW.

- [ ] **Step 1: Обновить README**

Заменить описание шаблона и демонстрационных `RUNS` на реальный `GET /api/report-runs`. В разделе «Страница «Итоги проверок»» описать крестики, подтверждение, удаление связанных результатов, сохранение требований/задач, пересборку и последнюю проверку.

В таблицу сервера добавить:

```md
| `GET /api/report-runs` | реальные прогоны из `tz-demo/runs` с собственными документами и проверками |
| `DELETE /api/report-runs/<runId>` | окончательное удаление прогона и связанных сохранённых результатов после подтверждения в интерфейсе |
| `DELETE /api/report-runs/<runId>/checks/<checkId>` | удаление проверки, личных вырезок и связанных результатов; пересборка PDF; последняя проверка удаляет прогон |
```

Явно записать: внешние опубликованные отчёты NW не удаляются; ошибка пересборки восстанавливает локальные данные; автоматические тесты работают на временных каталогах.

- [ ] **Step 2: Запустить сфокусированные тесты**

Run: `node --test tz-demo/tools/test/report-store.test.mjs tz-demo/tools/test/report-runs.test.mjs tz-demo/tools/test/reports.test.mjs tz-demo/experimental/test/reports.test.mjs tz-demo/experimental/test/serve.test.mjs`
Expected: PASS всех тестов.

Run: `node --test tz-demo/experimental/test/*.test.mjs`
Expected: PASS; существующие страницы и ассистент не сломаны.

- [ ] **Step 3: Проверить настоящий PDF-генератор на копии**

Скопировать `tz-demo/runs/2026-12-05-7.3-first-batch` в новый временный каталог вне `tz-demo/runs`; удалить из **копии** `checks.json` одну проверку и её неиспользуемые вырезки через сервис с `rebuildPages: async () => {}`. Настоящий `rebuildRun` должен завершиться успешно.

Run из корня репозитория в Git Bash:

```sh
node --input-type=module <<'NODE'
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createReportRuns } from './tz-demo/tools/report-runs.mjs';

const runId = '2026-12-05-7.3-first-batch';
const temp = await mkdtemp(join(tmpdir(), 'tz-report-real-pdf-'));
try {
  const runsDir = join(temp, 'runs');
  const resultsPath = join(temp, 'structured-results.json');
  await cp(join(process.cwd(), 'tz-demo', 'runs', runId), join(runsDir, runId), { recursive: true });
  await writeFile(resultsPath, '[]\n');
  const service = createReportRuns({ runsDir, resultsPath: () => resultsPath, tempRoot: join(temp, 'work'), rebuildPages: async () => {} });
  await service.deleteCheck(runId, 'П-01');
  const data = JSON.parse(await readFile(join(runsDir, runId, 'checks.json'), 'utf8'));
  assert.equal(data.checks.some((check) => check.id === 'П-01'), false);
  for (const output of ['protocol', 'appendix']) {
    const name = data.run.outputs[output].replace(/\.md$/, '.pdf');
    assert.equal((await readFile(join(runsDir, runId, name))).subarray(0, 4).toString('latin1'), '%PDF');
  }
  console.log(`PDF пересобран на копии: ${data.checks.length} проверок`);
} finally {
  await rm(temp, { recursive: true, force: true });
}
NODE
```

Expected: `PDF пересобран на копии: 9 проверок`; скопированный прогон содержит протокол, приложение и PDF только оставшихся проверок; исходный `git status --short -- tz-demo/runs tz-demo/data/revisions/5/structured-results.json` не изменился.

- [ ] **Step 4: Проверить браузер без удаления**

Запустить сервер с `reportService`, читающим копию fixture, либо временной копией всего `runsDir`; не запускать DELETE против рабочего каталога. Через DevTools проверить desktop 1440 px и mobile 390 px:

- длинный `runId` не перекрывает крестик;
- каждый прогон и каждая проверка имеют крестик и доступное имя;
- отмена не вызывает DELETE;
- подтверждение удаляет данные только во временной копии;
- сообщение об ошибке видно, диалог остаётся открытым;
- клавиатурный фокус виден, Esc заблокирован во время операции.

- [ ] **Step 5: Проверить итоговый diff и сообщить только выполненные проверки**

Run: `git diff --check`
Expected: отсутствуют whitespace-ошибки.

Run: `git status --short`
Expected: перечислены изменённые файлы задачи и ранее существовавшие изменения пользователя; временные копии и резервные каталоги удалены.

В финальном отчёте перечислить фактически запущенные команды, результат браузерной проверки и ограничение по внешним отчётам NW. Не заявлять развёртывание на `tz-control2.dev-bim.com`, если туннель/сервер не перезапускался.
