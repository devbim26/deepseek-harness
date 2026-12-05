# Structured ТЗ: настройки и первая партия — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Показать в structured-ТЗ счётчики «всего (настроено)», оставить 10 качественно написанных задач, выполнить их реальными агентами и опубликовать подтверждённые результаты с отчётами и кропами.

**Architecture:** `agent-tasks.md` остаётся единственным источником настроек. `build.mjs` читает его и отдельный reviewed-снимок реальных результатов; чистая `structuredHtml` валидирует проекцию и заранее вычисляет счётчики узлов. Шаблон только отображает состояния и формирует автономные HTML-отчёты, включая встроенные PNG.

**Tech Stack:** Node.js >=24.9, ESM, `node:test`, статический HTML/CSS/JavaScript, существующий сервер `tz-demo` и агент сайта NW.

## Global Constraints

- Спецификация: `docs/superpowers/specs/2026-12-05-tz-structured-first-batch-design.md`; все пути реализации относятся к `.worktrees/tz-structured-document`.
- Активные ID: ТЗ5-0133, ТЗ5-0140, ТЗ5-0143, ТЗ5-0144, ТЗ5-0160, ТЗ5-0168, ТЗ5-0176, ТЗ5-0317, ТЗ5-0331, ТЗ5-0332.
- `registry.json` и `demo-facts.json` не меняются. Неподтверждённые результаты не выдумываются.
- Structured HTML остаётся автономным: без сети и внешних ресурсов; PNG встраиваются как data URL.
- Собранный HTML меняется только через `node tz-demo/tools/build.mjs`; коммиты не создаются.
- Файлы завершаются одной новой строкой; существующие чужие изменения сохраняются.

---

### Task 1: Первая партия настроек

**Files:**
- Modify: `tz-demo/data/agent-tasks.md`
- Create: `tz-demo/tools/test/first-batch.test.mjs`

**Interfaces:**
- Consumes: `parseTasks`, `checkTaskText`, `checkCommonText` из `agent-tasks.mjs`.
- Produces: `readTasks().tasks` с ровно 10 активными ID; следующие задачи используют `configuredIds = [...tasks.keys()]`.

- [ ] **Step 1: Написать падающий тест активного состава и предметности задач**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTasks } from '../agent-tasks.mjs';

const IDS = ['ТЗ5-0133', 'ТЗ5-0140', 'ТЗ5-0143', 'ТЗ5-0144', 'ТЗ5-0160', 'ТЗ5-0168', 'ТЗ5-0176', 'ТЗ5-0317', 'ТЗ5-0331', 'ТЗ5-0332'];
const REQUIRED = {
  'ТЗ5-0133': ['2,5', 'отделк', 'МОП'], 'ТЗ5-0140': ['отметк', 'террас', 'перепад'],
  'ТЗ5-0143': ['дворов', 'слева направо'], 'ТЗ5-0144': ['спиной к двери лифта', 'слева направо'],
  'ТЗ5-0160': ['300', 'отмостк', 'периметр'], 'ТЗ5-0168': ['нижнюю', 'торцевую', 'колерован'],
  'ТЗ5-0176': ['планах', 'фасадах', 'СОДК'], 'ТЗ5-0317': ['балкона', 'террасы', 'АР', 'ОВ'],
  'ТЗ5-0331': ['геотекстил', '10–20', 'железобетон'], 'ТЗ5-0332': ['план потолка', 'светильник', 'речевых информатор'],
};

test('активны ровно 10 задач первой партии с предметными условиями', () => {
  const { tasks } = parseTasks(readFileSync(new URL('../../data/agent-tasks.md', import.meta.url), 'utf8'));
  assert.deepEqual([...tasks.keys()], IDS);
  for (const [id, fragments] of Object.entries(REQUIRED)) {
    const text = tasks.get(id).toLowerCase();
    for (const fragment of fragments) assert.ok(text.includes(fragment.toLowerCase()), `${id}: нет «${fragment}»`);
    assert.ok(text.includes('файл') && text.includes('лист'), `${id}: нет адреса доказательства`);
  }
});
```

- [ ] **Step 2: Запустить тест до изменения данных**

Run: `node --test tz-demo/tools/test/first-batch.test.mjs`
Expected: FAIL: текущий файл содержит задачи всего реестра.

- [ ] **Step 3: Оставить общую инструкцию и записать 10 задач**

Каждый раздел начинается `## <ID> · <short>`. Тексты используют точные условия из раздела «Содержание 10 задач» спецификации и заканчиваются строкой: `Доказательства: перечисли каждый найденный случай с файлом, листом и найденным фактом; при неприменимости подтверди отсутствие условия документом.` Для ТЗ5-0317 дополнительно требуются читаемые кропы плана и фасада. Не копировать типовые «Что сделать / Куда идти / Что смотреть»: задача должна содержать конкретное сравнение и перечисление случаев.

- [ ] **Step 4: Проверить файл и существующие задачи**

Run: `node --test tz-demo/tools/test/first-batch.test.mjs tz-demo/tools/test/agent-tasks.test.mjs`
Expected: PASS; пределы задачи 2000, общей инструкции 1500 и промпта 4000 сохраняются.

---

### Task 2: Проекция настроек, результатов и счётчиков

**Files:**
- Modify: `tz-demo/tools/structured.mjs`
- Modify: `tz-demo/tools/test/structured.test.mjs`
- Create: `tz-demo/tools/structured-results.mjs`
- Create: `tz-demo/tools/test/structured-results.test.mjs`
- Modify: `tz-demo/tools/build.mjs`

**Interfaces:**
- `structuredHtml(template, revision, manifest, { configuredIds = [], results = [] } = {})`.
- Каждая запись DATA имеет `configured: boolean` и опциональный `result`; `demo` больше не проецируется.
- `result`: `{ verdict: 'pass'|'partial'|'fail'|'na'|'nd', fact, evidence, note, jobId, answer, crops: [{ caption, source, image }] }`.
- `DATA.counts[node.key]`: `{ total, configured }`.
- `loadStructuredResults(path)`: отсутствующий JSON даёт `[]`; crop `file` читается относительно JSON и становится `image: data:image/png;base64,...`.

- [ ] **Step 1: Заменить ожидания demo тестами configured/result/counts**

Добавить в тест вложенный корень с `1.1` и `1.1.1`; две записи, одна настроена. Проверить:

```js
const data = payloadOf(structuredHtml(TEMPLATE, revision, MANIFEST, {
  configuredIds: ['ТЗ5-0116'],
  results: [{ id: 'ТЗ5-0116', verdict: 'partial', fact: '2,70 м', evidence: 'АР · лист 14', note: '', jobId: 'job-1', answer: 'Соответствует частично', crops: [] }],
}));
assert.equal(data.records[0].configured, true);
assert.equal(data.records[1].configured, false);
assert.equal('demo' in data.records[0], false);
assert.equal(data.records[0].result.verdict, 'partial');
assert.deepEqual(data.counts['R3-1|1.1'], { total: 1, configured: 1 });
assert.deepEqual(data.counts['R3-1|1.1.1'], { total: 1, configured: 0 });
assert.deepEqual(data.counts['R3-1'], { total: 2, configured: 1 });
```

Отдельно проверить PASS для `pass`, `fail`, `na`; FAIL для результата без настройки, неизвестного ID, пустого `jobId`/`answer`, неизвестного вердикта и не-data-URL кропа. Проверить отсутствие мутации revision и options.

- [ ] **Step 2: Запустить тест и увидеть FAIL**

Run: `node --test tz-demo/tools/test/structured.test.mjs`
Expected: FAIL: четвёртого аргумента, `configured`, `result` и `counts` ещё нет.

- [ ] **Step 3: Реализовать строгую проекцию**

В `structured.mjs` заменить `demoOf` на `resultOf(result, configuredIds, knownIds)`, проверяющий обязательные непустые `id`, `verdict`, `fact`, `evidence`, `jobId`, `answer`, строковые `note` и массив `crops`. Каждый crop требует непустые `caption`, `source` и `image` с префиксом `data:image/png;base64,`. Дубликат результата, неизвестный ID и результат без настройки вызывают `Error` с ID.

В `structuredHtml` построить `knownIds`, `configured = new Set(configuredIds)`, `resultById`, проецировать `[...FIELDS, 'configured']`, добавляя `result` только настроенной записи. Рекурсивно заполнить `counts` по `OWN` и `children`, вернуть `payload = { revision, part, outline, records, counts }`.

- [ ] **Step 4: Реализовать и проверить загрузчик reviewed-результатов**

`structured-results.mjs` читает JSON только если файл существует; требует массив. Для каждого `crops[].file` проверяет сигнатуру `89 50 4e 47 0d 0a 1a 0a`, читает Buffer и возвращает новый объект без `file`, с `image`. Отсутствующий или не-PNG файл вызывает ошибку с ID записи и путём. Тест использует `mkdtempSync`, минимальный PNG Buffer и проверяет отсутствие файла, встраивание, неизменность входного JSON и ошибки.

- [ ] **Step 5: Подключить единый источник к сборке**

В `build.mjs` импортировать `readTasks` и `loadStructuredResults`; перед вызовом `structuredHtml` получить:

```js
const configuredIds = [...readTasks().tasks.keys()];
const results = loadStructuredResults(resolve(DEMO, 'data', 'revisions', String(manifest.at(-1).n), 'structured-results.json'));
structuredDocument = structuredHtml(readFileSync(STRUCTURED_TEMPLATE, 'utf8'), current, manifest.at(-1), { configuredIds, results });
```

Итоговая строка сборки дополнительно содержит `настроено ${configuredIds.length}; подтверждённых результатов ${results.length}`.

- [ ] **Step 6: Прогнать тесты проекции**

Run: `node --test tz-demo/tools/test/structured.test.mjs tz-demo/tools/test/structured-results.test.mjs`
Expected: PASS.

---

### Task 3: Счётчики, состояния и отчёты в шаблоне

**Files:**
- Modify: `tz-demo/src/structured.html`
- Build: `tz-demo/TZ-structured.html`

**Interfaces:**
- Consumes: `DATA.counts`, `record.configured`, `record.result`.
- Produces: `.tree-count` и `.section-count` в формате `N (M)`; `.req-crops`; существующие `data-action` продолжают работать.

- [ ] **Step 1: Загрузить UI-навыки**

Вызвать `design` и `dsh-client-ui-ux`; сохранить существующую композиции и стилистику, добавив только недостающие состояния и кропы.

- [ ] **Step 2: Перевести оба счётчика на DATA.counts**

Удалить клиентский `countTree`; оставить `OWN` для карточек. Добавить:

```js
const COUNTS = new Map(Object.entries(DATA.counts));
const countText = (key) => {
  const count = COUNTS.get(key);
  return `${count.total} (${count.configured})`;
};
const countTitle = 'Всего требований (с настройкой проверки)';
```

В `sectionHtml` и `treeNodeHtml` выводить `countText(node.key)` и `title="${countTitle}"`. Drag ghost продолжает читать текст счётчика.

- [ ] **Step 3: Отделить настройку от результата**

`VERDICTS` дополнить `partial: { label: 'Соответствует частично', tone: 'partial' }`; добавить CSS `.verdict-partial` на `--manual-bg` / `--manual-ink`. В `recordHtml` использовать `record.result`, а не `demo`. Нет результата:

```js
const fact = result
  ? `<b>${esc(result.fact)}</b><span class="req-proof-source"> · ${esc(result.evidence)}</span>`
  : `<b>${record.configured ? 'Проверка настроена · результат ещё не получен' : 'Проверка не настроена'}</b>`;
```

Подпись результата — `Результат проверки` при наличии `result`, иначе `Состояние проверки`. Вердикт без результата — `nd` с текстом `Нет данных`; title кнопки — `Показать состояние или сохранённый результат проверки`. Старый `record.demo` нигде не читается.

- [ ] **Step 4: Показать реальный ответ и кропы**

В подробностях выводить `result.jobId` и `result.answer` через `esc`, с CSS `white-space: pre-wrap`. Добавить функцию:

```js
function cropsHtml(result) {
  if (!result?.crops.length) return '';
  return `<div class="req-crops">${result.crops.map((crop) => `<figure><img src="${esc(crop.image)}" alt="${esc(crop.caption)}" loading="lazy"><figcaption>${esc(crop.caption)}<span>${esc(crop.source)}</span></figcaption></figure>`).join('')}</div>`;
}
```

CSS: изображения `display:block; width:100%; height:auto`, figure без внешних ресурсов, подпись переносится. В `reportContent` заменить demo-поля на реальные `result`, добавить ID задания, полный ответ и `cropsHtml`; `reportDocument` называется `Отчёт проверки · <ID>` и не называет реальный результат демонстрационным.

- [ ] **Step 5: Собрать и проверить**

Run: `node tz-demo/tools/build.mjs`
Expected: код 0; 488 записей, настроено 10; число подтверждённых результатов равно фактически сохранённым.

Run: `node --test tz-demo/tools/test/*.test.mjs`
Expected: PASS.

---

### Task 4: Реальные прогоны и reviewed-результаты

**Files:**
- Create after actual completed runs: `tz-demo/data/revisions/5/structured-results.json`
- Create only from inspected evidence: PNG кропы и ссылки на них в `structured-results.json`

**Interfaces:**
- Consumes: 10 задач Task 1, выбранный агент `/api/agent-settings`, задания `/api/nw/jobs`.
- Produces: массив результатов интерфейса Task 2; никаких записей для ошибочных или незавершённых заданий.

- [ ] **Step 1: Запустить существующее демо и проверить настройку агента**

Run: `node tz-demo/tools/serve.mjs` с отдельным свободным `PORT`.
Expected: локальный URL без ошибки; GET `/api/agent-settings` содержит выбранный `agentId`. Не выводить пароль или токены.

- [ ] **Step 2: Запустить ровно 10 проверок через существующий UI/API**

Сформировать пакет только из активных ID. Дождаться терминального состояния каждого задания и сохранить необработанные ответы, идентификаторы и адреса PDF. Если сайт или агент недоступны, не заполнять `structured-results.json` предполагаемыми вердиктами; зафиксировать причину и оставить состояние «результат ещё не получен».

- [ ] **Step 3: Проверить каждый ответ против задачи и PDF**

Для каждого завершённого задания сверить факт, адрес доказательства, условную применимость и вердикт. `partial` сохраняется как `partial`, не преобразуется в `pass` или `fail`. Для ТЗ5-0317 получить из отчёта или исходного доказательства читаемые кропы плана и фасада; в `source` записать файл и лист. Не использовать старые `demo-facts.json` как доказательство.

- [ ] **Step 4: Записать только подтверждённые результаты и пересобрать**

Каждый элемент JSON содержит `id`, `verdict`, `fact`, `evidence`, `note`, `jobId`, `answer`, `crops`; crop содержит `caption`, `source`, `file`. Запустить сборку и тесты. Ожидаемое число результатов равно числу фактически проверенных заданий, а не обязательно 10.

---

### Task 5: Браузерная и итоговая приёмка

**Files:**
- Test: `tz-demo/TZ-structured.html`
- Modify only for reproduced defects: файлы Tasks 1–3

- [ ] **Step 1: Проверить счётчики и состояния в браузере**

Открыть собранную страницу через локальный сервер и `file://`. Проверить текст корня `488 (10)`, 1.1 `29 (4)`, 1.1.1 `2 (2)`; ненастроенная карточка не содержит старого demo-вердикта. Фильтры, поиск, перетаскивание, Enter и сброс не меняют счётчики.

- [ ] **Step 2: Проверить реальные отчёты и кропы**

Для каждого сохранённого результата открыть подробности и три действия отчёта; сверить `jobId`, ответ и вердикт с необработанным ответом. У ТЗ5-0317 проверить кропы в модальном, открытом и скачанном HTML. При отсутствии реальных результатов явно проверить нейтральное состояние и сообщить пропущенную приёмку.

- [ ] **Step 3: Проверить адаптивность и отсутствие ошибок**

На 1536×900, 1280×720, 1024×768 и 390×844 проверить `scrollWidth <= innerWidth`, отсутствие переполнений карточек, внешних resource entries и `window.__demoErrors`.

- [ ] **Step 4: Итоговые проверки**

Run: `node --test tz-demo/tools/test/*.test.mjs && node tz-demo/tools/build.mjs && git diff --check -- tz-demo`
Expected: PASS, успешная сборка и пустой `diff --check`. Сообщить фактические команды, число завершённых реальных проверок и любые невыполненные элементы без маскировки под успех.
