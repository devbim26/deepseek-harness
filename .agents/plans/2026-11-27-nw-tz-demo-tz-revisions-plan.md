# Демо проверки ТЗ — учёт изменений при новой ревизии ТЗ: подготовка до загрузки следующей ревизии — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Цель:** реестр каждой ревизии ТЗ лежит в своей папке и собирается с закреплёнными идентификаторами, страница показывает данные выбранной ревизии, а новая ревизия проходит инструментами: перенос записей без участия человека → разбор расхождений → действующие проверки → отчёт об изменениях → публикация.

**Архитектура:** константы текста ревизии 5 переезжают из `lib.mjs`, `build-registry.mjs` и `build.mjs` в конфигурацию ревизии `tz-demo/data/revisions/<номер>/config.json`. `lib.mjs` получает службы пунктов текста (блок от заголовка с номером до следующего заголовка), закрепление идентификаторов по ключу сопоставления «пункт + цитата», сравнение реестров по `id` и перенос записей; три новых инструмента — короткие обёртки над ними. Сборка страницы встраивает каждую ревизию манифеста; страница держит записи выбранной ревизии в переприсваиваемых именах (`applyRevision`) и пересчитывает их при смене ревизии списком «ТЗ».

**Tech Stack:** Node.js 24+ (ESM, встроенный `node --test`), HTML, CSS, JavaScript без библиотек, Google Chrome по протоколу отладки для приёмки.

## Global Constraints

- Спека: [2026-11-27-nw-tz-demo-tz-revisions-design.md](2026-11-27-nw-tz-demo-tz-revisions-design.md). При расхождении плана со спекой верна спека.
- Объём плана — раздел 6 спеки «Что сделать до загрузки следующей ревизии»: пункты 1–5, задачи 0.1 и 5.1a родительского плана. Экраны с двумя ревизиями (разделы 2, 4 и 5 спеки: чипы «Изменено» и «Перенесено», состояние «Перепроверить», возврат согласований в «Ожидает», окно «Сравнение ревизий») не строятся, пока в демо одна ревизия, — отдельный план после ответа на открытый вопрос 1 спеки.
- Предусловие: внесён проект [«пакет проверок, журнал прогонов и ревизии ТЗ»](2026-11-27-nw-tz-demo-package-runs-design.md) — есть `tz-demo/data/tz-revisions.json`, поле `rev` у записей, в `lib.mjs` функция проверки манифеста, в странице `DATA.tzRevisions`, `state.tz`, `state.package`, `state.filters.packageOnly` и список «ТЗ» с идентификатором `tz-select`. Задача 0 это проверяет.
- Числа реестра ревизии 5: 1063 записей, идентификаторы `ТЗ5-0001`…`ТЗ5-1063`, `rev` 5 у всех. Тестовая правка десяти пунктов: `без изменений 1056 · перенесено 2 · изменено 3 · добавлено 5 · исключено 2`, записей `1063 → 1066`, при переносе `без изменений 1056; перенесено 2; на разбор расхождений 5`, при сборке `сохранено 1061; новых 5; изменённых формулировок 3`.
- Тестовая ревизия 6 существует только в копии `$SCRATCH/work`. В репозитории и манифесте остаётся одна ревизия.
- Меняются только файлы `tz-demo/tools/`, `tz-demo/data/`, `tz-demo/src/index.html`, пересобранная `tz-demo/NW-ТЗ-автопроверка.html` и одна строка `tz-demo/runs/2026-11-26-7.3-demo/checks.json`; собранная страница руками не правится.
- `tz-demo/data/revisions/5/registry.json`, `orig.json` и `demo-facts.json` после плана байт в байт равны файлам до плана.
- Не меняются: `tz-demo/data/buildings.json`, `tz-revisions.json`, `demo-facts.manual.json`, `tz-demo/tools/serve.mjs`, `drawings-search.mjs`, `build-run-pdfs.mjs`, инструменты на Python, файлы прогонов кроме `checks.json`.
- Коммит, индекс и push — только по отдельному указанию пользователя. Файлы переносятся командой `mv`, не `git mv`. Из-за этого шаг 2 задачи 0 проверяет не чистоту `git status`, а побайтовое совпадение пересобранных файлов с копиями: `registry.json`, `orig.json`, `demo-facts.json` после пересборки обязаны совпасть с копиями, снятыми до пересборки.
- Концы строк — LF; каждый файл заканчивается ровно одним переводом строки.
- Проверяющие скрипты живут вне репозитория, в `$SCRATCH`. `$SCRATCH` не сохраняется между вызовами оболочки: перед командами задач задать `SCRATCH="$(cygpath -u "$TEMP")/nw-tz-rev"`. Пути в аргументах Node — windows-видом: `"$(cygpath -m "$SCRATCH/…")"`.
- Все команды выполняются в Git Bash из корня репозитория `Harness`, кроме задачи 6, которая с шага 1 продолжает в копии `$SCRATCH/work`.
- Код приложений прогнан в копии `%TEMP%\nw-tz-rev\work` 27.11.2026: реестр, оригиналы, демо-результаты и аудит прогона совпали с исходными файлами; 16 тестов, приёмка страницы 9 из 9 и 38 из 38, отказы на испорченных данных 11 из 11. Проект «пакет проверок» в копии был не внесён: манифест, поле `rev` и элементы страницы (список «ТЗ», надпись ревизии, состояние пакета) заменяла эмуляция по его проекту, поэтому приёмка страницы повторяется на настоящей странице в задачах 3 и 6.

## Решения плана

Спека задаёт модель; ниже — решения, которых она не задаёт.

1. **Пункт строки текста** — блок от заголовка с номером до следующего заголовка. Заголовок начинается в начале строки (после возможного перевода страницы) с номера вида `1.2`, `1.3.4`, `1.3.4.1` без ведущих нулей, возможно с точкой после номера («1.9. Гаражи-стоянки»). В части с полем `list` пункт начинается строкой с очередным номером списка; в части с полем `intro` строки до первого заголовка — вступление главы. На тексте ревизии 5 пункт строки совпадает с разметкой у 1058 записей из 1063; остальные пять — цитаты с несколькими вхождениями на одной странице.
2. **«Тот же пункт» при переносе** — пункт нового вхождения равен пункту прежнего вхождения этой же записи, а не пункту из разметки. Так на решение не влияет описка в разметке и заголовок, пропущенный одинаково в обоих текстах.
3. **Откуда идентификатор при сборке.** Журнал идентификаторов — прежний реестр этой ревизии (`registry.json` в её папке). Связь с прежней ревизией — поле `id` у записи разметки в виде объекта (поля разметки и `id`). Единственная прежняя запись с той же цитатой в том же пункте передаёт идентификатор независимо от текста правила; несколько прежних различаются правилом. Новый идентификатор — следующий номер с префиксом ревизии сборки.
4. **`rev`** равна `rev` известной записи с тем же `id`, если нормализованная цитата та же; иначе — номер ревизии сборки.
5. **Манифест — опубликованные ревизии.** Запись новой ревизии вносится в манифест до переноса: без неё `loadRevision` не находит текст. Сборка страницы останавливается, пока у ревизии нет всех файлов, поэтому страница репозитория пересобирается только на публикации.
6. **Смена ревизии на странице** сбрасывает выборку, фильтры, поиск, назначения «В работу» и текущий прогон — он шёл по прежней ревизии; записи пакета, которых нет в выбранной ревизии, уходят из пакета; журнал прогонов не меняется. Правило действия результата (раздел 4 спеки) — следующий план.
7. **Протокол прогона:** поле `run.rev` в `checks.json` связывает прогон с ревизией; реестр и текст берутся из её папки.
8. **Чек-лист и демо-результаты новой ревизии:** `approvals.json` копируется из прежней ревизии, `demo-facts.json` строит `make-demo-facts.mjs <номер>`.
9. **Тесты** — встроенный запускатель Node: `node --test tz-demo/tools/test/*.test.mjs`; в гейты репозитория не включаются.

## Файлы

| Файл | Роль |
|---|---|
| `tz-demo/tools/lib.mjs` | Ревизии и конфигурация, службы текста, идентификаторы, сравнение, перенос (задача 1) |
| `tz-demo/tools/test/*.mjs` | 16 модульных тестов на учебном тексте (задача 1) |
| `tz-demo/data/revisions/5/config.json` | Конфигурация текста ревизии 5 (задача 1) |
| `tz-demo/data/revisions/5/{raw/,registry.json,orig.json,demo-facts.json,approvals.json}` | Данные ревизии 5 — переезд из `tz-demo/data/` (задача 2) |
| `tz-demo/tools/build-registry.mjs`, `build.mjs`, `make-demo-facts.mjs`, `verify-quotes.mjs`, `dump-body.mjs`, `build-run-report.mjs` | Данные по ревизиям (задачи 2, 5) |
| `tz-demo/src/index.html` | Контекст ревизии (задача 3) |
| `tz-demo/tools/carry-records.mjs`, `review-changes.mjs`, `revision-report.mjs` | Инструменты новой ревизии (задача 4) |
| `tz-demo/runs/2026-11-26-7.3-demo/checks.json` | Поле `run.rev` (задача 2) |
| `$SCRATCH/apply-tools.mjs` | Правки четырёх инструментов одной командой — приложение З |
| `$SCRATCH/make-test-edit.mjs` | Тестовая правка десяти пунктов — приложение Н |
| `$SCRATCH/check-revisions.mjs` | Приёмка страницы по протоколу отладки — приложение О |
| `$SCRATCH/broken.mjs` | Отказы на испорченных копиях — приложение П |

---

### Task 0: Исходное состояние

**Files:** none — только чтение и копия вне репозитория.

- [ ] **Step 1: Интерфейсы проекта «пакет проверок»**

```bash
test -f tz-demo/data/tz-revisions.json && echo "манифест есть"; grep -c '"rev": 5' tz-demo/data/registry.json; grep -n "^export function\|^export const" tz-demo/tools/lib.mjs; grep -c 'id="tz-select"' tz-demo/src/index.html; grep -c "state\.tz\|state\.package\|packageOnly" tz-demo/src/index.html
```

Expected: `манифест есть`, `1063`, среди экспортов `lib.mjs` — функция проверки манифеста, `1`, не меньше `3`. Если функция манифеста названа не `loadManifest` — переименовать её и все вызовы в `loadManifest` (приложение А её вызывает). Если список «ТЗ» имеет другой идентификатор — привести его к `tz-select`. Если чего-то из перечисленного нет — остановиться: сначала вносится проект «пакет проверок».

- [ ] **Step 2: Исходные файлы для сверки**

```bash
SCRATCH="$(cygpath -u "$TEMP")/nw-tz-rev"; mkdir -p "$SCRATCH/baseline"
node tz-demo/tools/build-registry.mjs > "$SCRATCH/baseline/registry.log" 2>&1 && node tz-demo/tools/make-demo-facts.mjs > /dev/null 2>&1 && node tz-demo/tools/build.mjs > /dev/null 2>&1
cp tz-demo/data/registry.json tz-demo/data/orig.json tz-demo/data/demo-facts.json "$SCRATCH/baseline/"
git status --short -- tz-demo
```

Expected: в статусе нет изменений в `tz-demo/data` и в собранной странице, кроме чужих незакоммиченных правок.

- [ ] **Step 3: Копия для проверок**

```bash
rm -rf "$SCRATCH/work"; mkdir -p "$SCRATCH/work/tz-demo" "$SCRATCH/work/NW_documents_raw/TZ"
cp -r tz-demo/tools tz-demo/src tz-demo/data "$SCRATCH/work/tz-demo/"; cp NW_documents_raw/TZ/tz_full_text.txt "$SCRATCH/work/NW_documents_raw/TZ/"
```

Инструменты считают корень по своему расположению, поэтому копия самостоятельна.

---

### Task 1: `lib.mjs` — конфигурация ревизии, пункты текста, идентификаторы, сравнение, перенос

**Files:**
- Modify: `tz-demo/tools/lib.mjs` — приложение А
- Create: `tz-demo/tools/test/fixture.mjs`, `source.test.mjs`, `ids.test.mjs`, `revisions.test.mjs` — приложения Б–Д
- Create: `tz-demo/data/revisions/5/config.json` — приложение Е

**Interfaces:**
- Consumes: `loadManifest()` проекта «пакет проверок» — массив ревизий манифеста.
- Produces: `loadRevision(n)` → `{ n, entry, config, dir, parts, firstPage, lastPage }`; `currentRevision()`; `previousRevision(n)`; `readRegistry(revision)` (или `null`); `loadSource(revision)` и `indexSource(lines, revision)` → `{ lines, titles, pageOf, partOf, partLines, itemOf, itemLines, locateAll, blockOf, sameItem }`; `pageRanges(revision, source, section)`; `placeQuote(revision, source, section, quote)`; `titleOf(revision, source, part, section)`; `matchKey(section, quote, rule?)`; `assignIds(rev, records, ledger)` → `{ ids, fresh }`; `revOf(record, previous, rev)`; `CHANGES`; `diffRevisions(prevRecords, nextRecords, rev)`; `carryRecords({ prevRecords, prevSource, prevRevision, nextSource })` → `{ carried, review }`; `suggestLines(quote, rows)`. `normalize`, `validateRecord`, `validateFile`, `DOMAINS`, `CLASSES`, `SEVERITIES`, `ROOT` — как раньше. Экспорты `TEXT_PATH`, `BODY`, `PARTS` и `loadTitles` уходят.

- [ ] **Step 1: Записать тесты — приложения Б, В, Г, Д**

- [ ] **Step 2: Тесты красные**

```bash
node --test tz-demo/tools/test/*.test.mjs 2>&1 | grep -E "^ℹ (tests|pass|fail)"
```

Expected: `fail 3` — три файла не загружаются: у `lib.mjs` нет экспорта `indexSource`.

- [ ] **Step 3: Заменить `lib.mjs` приложением А**

Функцию проверки манифеста проекта «пакет проверок» (`loadManifest`) и её помощники сохранить на месте метки в приложении А. Блок переносится посимвольно: его помощники (`isPositiveInt`, `isFilledText`, `isDateText`) не совпадают по именам с помощниками приложения А (`isPositive`, `isText`) — это сделано намеренно, чтобы перенос не требовал правок. Дублировать их или слить в один нельзя: приложение А зовёт свои, а блок манифеста приносит свои.

- [ ] **Step 4: Тесты зелёные**

```bash
node --test tz-demo/tools/test/*.test.mjs 2>&1 | grep -E "^ℹ (tests|pass|fail)"
```

Expected: `tests 16`, `pass 16`, `fail 0`.

- [ ] **Step 5: Конфигурация ревизии 5**

Записать приложение Е в `tz-demo/data/revisions/5/config.json` (`mkdir -p tz-demo/data/revisions/5`).

Между задачами 1 и 2 сборка реестра и страницы не работают: задача 2 выполняется сразу за задачей 1.

---

### Task 2: Данные по ревизиям — файлы и инструменты

**Files:**
- Move: `tz-demo/data/raw/` → `tz-demo/data/revisions/5/raw/`; `registry.json`, `orig.json`, `demo-facts.json`, `approvals.json` → `tz-demo/data/revisions/5/`
- Modify: `tz-demo/tools/build-registry.mjs` — приложение Ж
- Modify: `tz-demo/tools/make-demo-facts.mjs`, `verify-quotes.mjs`, `dump-body.mjs`, `build-run-report.mjs` — приложение З
- Modify: `tz-demo/tools/build.mjs` — приложение И
- Modify: `tz-demo/runs/2026-11-26-7.3-demo/checks.json`

**Interfaces:**
- Consumes: экспорты задачи 1.
- Produces: `build-registry.mjs [номер]` — реестр и оригиналы в папке ревизии, по умолчанию последняя ревизия манифеста; `make-demo-facts.mjs [номер]`; `verify-quotes.mjs [--rev <номер>] <файл>…`; `build-run-report.mjs` читает `run.rev`. Данные страницы: `DATA = { tzRevisions, revisions, buildings }`, где `revisions[i] = { n, parts, outline, records, orig, approvals, facts }` в порядке манифеста; поля `meta`, `parts`, `outline`, `records`, `orig`, `approvals` верхнего уровня уходят.

- [ ] **Step 1: Перенести файлы**

```bash
mkdir -p tz-demo/data/revisions/5
mv tz-demo/data/raw tz-demo/data/revisions/5/raw
mv tz-demo/data/registry.json tz-demo/data/orig.json tz-demo/data/demo-facts.json tz-demo/data/approvals.json tz-demo/data/revisions/5/
```

- [ ] **Step 2: `build-registry.mjs` — приложение Ж** (полная замена файла)

- [ ] **Step 3: Правки четырёх инструментов одной командой**

```bash
node "$SCRATCH/apply-tools.mjs" tz-demo/tools
```

Expected: `правлен make-demo-facts.mjs`, `правлен verify-quotes.mjs`, `правлен dump-body.mjs`, `правлен build-run-report.mjs`. Скрипт останавливается, если якорь найден не ровно один раз.

- [ ] **Step 4: `build.mjs` — приложение И** (полная замена файла)

- [ ] **Step 5: Ревизия прогона в `checks.json`**

В `tz-demo/runs/2026-11-26-7.3-demo/checks.json` внутри `"run"` после строки `"date": "26.11.2026",` добавить строку `"rev": 5,`.

- [ ] **Step 6: Пересобрать и сверить с исходными файлами**

```bash
node tz-demo/tools/build-registry.mjs | sed -n '1,2p'
cmp tz-demo/data/revisions/5/registry.json "$SCRATCH/baseline/registry.json" && echo "реестр тот же"
cmp tz-demo/data/revisions/5/orig.json "$SCRATCH/baseline/orig.json" && echo "оригиналы те же"
node tz-demo/tools/make-demo-facts.mjs > /dev/null && cmp tz-demo/data/revisions/5/demo-facts.json "$SCRATCH/baseline/demo-facts.json" && echo "демо-результаты те же"
node tz-demo/tools/verify-quotes.mjs tz-demo/data/revisions/5/raw/part-91.json | tail -1
node tz-demo/tools/dump-body.mjs 185 186 | head -2
```

Expected: `Реестр: 1063 записей из 6 файлов (ревизия 5); отклонено 0; предупреждений по числам 0` и `Идентификаторы: сохранено 1063; новых 0; изменённых формулировок 0`; три строки «… те же»; `ИТОГ: ошибок 0.`; `## 1.1 Основания для проектирования` и `Решение Мингорисполкома от 24.06.2021 № 1833`.

---

### Task 3: Страница — контекст ревизии

**Files:**
- Modify: `tz-demo/src/index.html`

**Interfaces:**
- Consumes: `DATA.revisions` (задача 2), `state.tz`, `state.package`, `emptyFilters()` со сбросом `packageOnly` (проект «пакет проверок»).
- Produces: `applyRevision()`; обработчик списка «ТЗ» вызывает её перед перерисовкой.

- [ ] **Step 1: Деструктуризация данных**

В строке `const { … } = DATA;` убрать `parts`, `outline`, `records`, `approvals`, `orig` и добавить `revisions`: `const { tzRevisions, revisions, buildings } = DATA;` (прочие поля проекта «пакет проверок» сохранить).

- [ ] **Step 2: Удалить три блока вычислений по записям**

| Блок | От | До (не удаляется) |
|---|---|---|
| Счётчики и образец | `const stats = (() => {` | `const state = {` |
| Порядок прогона | комментарий `// Порядок прогона перемешан…` и `const runOrder = (() => {` | `/* ---------- Навигация ---------- */` |
| Пути и поисковый текст | комментарий `// Оглавление ТЗ: ключ части…` и `const PARENT_KEY = new Map();` | `// nodes — выбранные узлы оглавления` |

В третьем блоке оставить `const ROOT_KEY = 'all';`, комментарий над ним заменить на `// ROOT_KEY — строка «Все требования» над частями.`

- [ ] **Step 3: Перед `const state = {` вставить контекст ревизии**

```js
  // Записи выбранной ревизии ТЗ и всё, что из них вычислено. Функции страницы читают эти имена при вызове,
  // поэтому смена ревизии — переприсваивание в applyRevision, без правки каждой функции.
  let parts;
  let records;
  let orig;
  let approvals;
  let outline;
  let stats;
  let hero;
  let runOrder;
  let PARENT_KEY;
  let RECORD_PATH;
  let SEARCH_TEXT;

  function applyRevision() {
    ({ parts, records, orig, approvals, outline } = revisions[state.tz]);
    // Оглавление ТЗ: RECORD_PATH — путь записи: узел пункта и его родители до части.
    PARENT_KEY = new Map();
    const indexNodes = (nodes, parentKey) => {
      for (const node of nodes) {
        PARENT_KEY.set(node.key, parentKey);
        indexNodes(node.children, node.key);
      }
    };
    indexNodes(outline, null);
    RECORD_PATH = records.map((r) => {
      const path = [];
      for (let key = `${r.part}|${r.section}`; key; key = PARENT_KEY.get(key) ?? null) path.push(key);
      return path;
    });
    // Поисковый текст записей считается один раз на ревизию: счётчики оглавления пересчитываются на каждое нажатие клавиши.
    SEARCH_TEXT = records.map((r) => fold(`${r.id} ${r.section} ${r.title} ${r.short} ${r.rule} ${r.quote} ${r.domain}`));
    const byClass = countBy(records, (r) => r.cls);
    stats = {
      total: records.length,
      byClass,
      byPart: countBy(records, (r) => r.part),
      byDomain: countBy(records, (r) => r.domain),
      approvals: records.filter((r) => r.approval).length,
    };
    // Образец для экранов «Подход» и «Трассировка»: параметрическое требование с готовым результатом.
    hero = records.find((r) => r.cls === 'A' && r.demo && fold(r.quote).includes('не ниже 2.5м'))
      ?? records.find((r) => r.cls === 'A' && r.demo?.verdict === 'pass')
      ?? records[0];
    // Порядок прогона перемешан, чтобы классы требований шли вперемешку; детерминирован между запусками.
    runOrder = (() => {
      const order = records.slice();
      let seed = 7;
      for (let i = order.length - 1; i > 0; i -= 1) {
        seed = (seed * 9301 + 49297) % 233280;
        const j = seed % (i + 1);
        [order[i], order[j]] = [order[j], order[i]];
      }
      return order;
    })();
    // Выборка, фильтры и прогон относятся к записям прежней ревизии. Записи пакета, которых нет в выбранной
    // ревизии, уходят из пакета; журнал прогонов не меняется.
    state.filters = emptyFilters();
    state.selectedId = null;
    state.open = new Set();
    $('#reg-search').value = '';
    state.run.status = 'idle';
    state.resultFilter = 'all';
    state.assigned = new Set();
    state.package = new Set([...state.package].filter((id) => records.some((r) => r.id === id)));
  }
```

- [ ] **Step 4: Первый вызов**

Сразу после создания `state`, перед первым вызовом `applyHouse();` — строка `applyRevision();`.

- [ ] **Step 5: Смена ревизии списком «ТЗ»**

В обработчике `change` списка «ТЗ» после присваивания `state.tz` — строка `applyRevision();` (перерисовка остаётся своей).

- [ ] **Step 6: Останов прогона**

В `startRun` первой строкой функции кадра прогона (`const frame = (now) => {`) — `if (state.run.status !== 'running') return;`: кадры идущего прогона останавливаются, когда смена ревизии сбросила прогон.

- [ ] **Step 7: Пересобрать и проверить страницу**

```bash
node tz-demo/tools/build.mjs | grep "Ревизии ТЗ"
node "$SCRATCH/check-revisions.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$(cygpath -m "$SCRATCH/shots-repo")" "tz-demo/data" | tail -1
```

Expected: `Ревизии ТЗ: 1; текущая — ревизия 5 от 06.08.2026, 292 страницы; записи с rev 5: 1063` и `Итог: нарушений 0 из 9` — список «ТЗ», обход семи экранов и `window.__demoErrors`. Снимки — в `$SCRATCH/shots-repo`.

- [ ] **Step 8: Объём изменений**

```bash
git diff --check -- tz-demo; git status --short -- tz-demo
```

Expected: `git diff --check` ничего не печатает; в статусе — изменённые инструменты, шаблон, собранная страница и `checks.json`, удалённые файлы данных и новая папка `tz-demo/data/revisions/`.

---

### Task 4: Инструменты новой ревизии

**Files:**
- Create: `tz-demo/tools/carry-records.mjs` — приложение К
- Create: `tz-demo/tools/review-changes.mjs` — приложение Л
- Create: `tz-demo/tools/revision-report.mjs` — приложение М

**Interfaces:**
- Consumes: `carryRecords`, `suggestLines`, `diffRevisions`, `loadRevision`, `loadSource`, `readRegistry` (задача 1).
- Produces: `carry-records.mjs <прежняя> <новая>` → `data/revisions/<новая>/raw/part-00.json`; `review-changes.mjs <прежняя> <новая> <страница.html>`; `revision-report.mjs <прежняя> <новая>` → отчёт в stdout. Каждый инструмент выходит с кодом 1 и сообщением на неверные аргументы и данные.

- [ ] **Step 1: Записать три инструмента — приложения К, Л, М**

- [ ] **Step 2: Отказы на неверных аргументах**

```bash
node tz-demo/tools/carry-records.mjs; echo "код $?"
node tz-demo/tools/review-changes.mjs 5; echo "код $?"
node tz-demo/tools/revision-report.mjs 5 5; echo "код $?"
```

Expected: три раза `код 1`; сообщения `Использование: carry-records.mjs <прежняя ревизия> <новая ревизия>`, `Использование: review-changes.mjs <прежняя ревизия> <новая ревизия> <страница.html>`, `Ревизия 5 не новее ревизии 5`.

---

### Task 5: Прогон — ревизия в протоколе

**Files:**
- Inspect: копия папки прогона в `$SCRATCH/run`

- [ ] **Step 1: Собрать протокол на копии прогона**

```bash
rm -rf "$SCRATCH/run"; cp -r tz-demo/runs/2026-11-26-7.3-demo "$SCRATCH/run"
node tz-demo/tools/build-run-report.mjs "$(cygpath -m "$SCRATCH/run")" | head -1
cmp "$SCRATCH/run/Дом-7.3_аудит_ТЗ.json" tz-demo/runs/2026-11-26-7.3-demo/Дом-7.3_аудит_ТЗ.json && echo "аудит тот же"
```

Expected: `проверок: 10; вырезок: 28; итоги: соответствует — 6, не соответствует — 2, частично — 1, не проверено — 1` и `аудит тот же`. Протокол в копии отличается от файла в репозитории только пустой графой «Стр.» — в репозитории она заполнена после сборки PDF.

- [ ] **Step 2: Без ревизии прогон не собирается**

```bash
node -e "const fs=require('node:fs'),p=process.argv[1],d=JSON.parse(fs.readFileSync(p,'utf8'));delete d.run.rev;fs.writeFileSync(p,JSON.stringify(d,null,1)+'\n')" "$(cygpath -m "$SCRATCH/run/checks.json")"
node tz-demo/tools/build-run-report.mjs "$(cygpath -m "$SCRATCH/run")" 2>&1 | grep "Error" | head -1
git status --short -- tz-demo/runs
```

Expected: `Error: checks.json: в run нет rev — номера ревизии ТЗ прогона`; в статусе среди файлов прогона изменён только `checks.json`.

---

### Task 6: Сквозная проверка на тестовой правке десяти пунктов

**Files:**
- Test: копия `$SCRATCH/work`; скрипты — приложения Н, О, П

Копия с двумя ревизиями: реальная ревизия 5 и ревизия 6 — текст ревизии 5 с десятью правками (три изменённые формулировки, два перенесённых требования, одно исключённое, одно разделённое на два, три добавленных). Идентификаторы правок ниже — для текущих реестра и текста.

- [ ] **Step 1: Обновить копию до состояния репозитория**

```bash
rm -rf "$SCRATCH/work"; mkdir -p "$SCRATCH/work/tz-demo" "$SCRATCH/work/NW_documents_raw/TZ"
cp -r tz-demo/tools tz-demo/src tz-demo/data "$SCRATCH/work/tz-demo/"; cp NW_documents_raw/TZ/tz_full_text.txt "$SCRATCH/work/NW_documents_raw/TZ/"
cd "$SCRATCH/work"; W="$(cygpath -m "$SCRATCH/work")"
```

- [ ] **Step 2: Текст ревизии 6, конфигурация, запись манифеста**

```bash
node "$SCRATCH/make-test-edit.mjs" "$W" prepare
```

Expected: `Тестовая правка: изменено ТЗ5-0011, ТЗ5-0012, ТЗ5-0013; перенесено ТЗ5-0016 → п. 2.3, ТЗ5-0025 → п. 1.5; исключено ТЗ5-0028; разделено ТЗ5-0031; добавлено 3` и `Ожидается в отчёте: без изменений 1056 · перенесено 2 · изменено 3 · добавлено 5 · исключено 2`.

- [ ] **Step 3: Перенос без участия человека**

```bash
node tz-demo/tools/carry-records.mjs 5 6 | head -1
node tz-demo/tools/carry-records.mjs 5 6 > /dev/null; echo "код $?"
```

Expected: `Перенос из ревизии 5 в ревизию 6: без изменений 1056; перенесено 2; на разбор расхождений 5`; повторный перенос — `код 1` (файл `part-00.json` уже есть).

- [ ] **Step 4: Разбор расхождений**

```bash
node tz-demo/tools/review-changes.mjs 5 6 "$(cygpath -m "$SCRATCH/review-5-6.html")" | head -1
```

Expected: `Разбор расхождений ревизия 5 → ревизия 6: записей 5 в пунктах 2`. Открыть `$SCRATCH/review-5-6.html` в браузере: по каждому пункту слева прежние цитаты с идентификатором, ближайшими строками нового текста и готовой записью разметки, справа — новый текст пункта.

- [ ] **Step 5: Разметка инженера**

Инженер вносит изменённые формулировки записями с прежним `id` и новые требования записями без `id` в свой файл `part-*.json`. В проверке это делает сценарий:

```bash
node "$SCRATCH/make-test-edit.mjs" "$W" markup
node tz-demo/tools/verify-quotes.mjs --rev 6 tz-demo/data/revisions/6/raw/part-91.json | tail -1
```

Expected: `Разметка ревизии 6: изменённых записей 3, новых 5 → …part-91.json` и `ИТОГ: ошибок 0.`

- [ ] **Step 6: Действующие проверки и сборка реестра**

```bash
node tz-demo/tools/build-registry.mjs 6 | sed -n '1,2p'
```

Expected: `Реестр: 1066 записей из 2 файлов (ревизия 6); отклонено 0; предупреждений по числам 0` и `Идентификаторы: сохранено 1061; новых 5; изменённых формулировок 3`.

- [ ] **Step 7: Отчёт об изменениях**

```bash
node tz-demo/tools/revision-report.mjs 5 6 > "$SCRATCH/report-5-6.log"; sed -n '1,2p' "$SCRATCH/report-5-6.log"; grep -c "^  ТЗ" "$SCRATCH/report-5-6.log"
```

Expected: `Изменения ревизия 5 → ревизия 6: записей 1063 → 1066`, `  без изменений 1056 · перенесено 2 · изменено 3 · добавлено 5 · исключено 2` и `12` — по числу перенесённых, изменённых, добавленных и исключённых записей. Отчёт показывает владельцу реестра, что подтверждается перед публикацией (задача 5.1b родительского плана).

- [ ] **Step 8: Публикация в копии**

```bash
cp tz-demo/data/revisions/5/approvals.json tz-demo/data/revisions/6/
node tz-demo/tools/make-demo-facts.mjs 6 > /dev/null && node tz-demo/tools/build.mjs | grep "Ревизии ТЗ"
node "$SCRATCH/check-revisions.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$(cygpath -m "$SCRATCH/shots-two")" "$W/tz-demo/data" | tail -1
```

Expected: `Ревизии ТЗ: 2; текущая — ревизия 6 от 27.11.2026, 292 страницы; записи с rev 6: 8` и `Итог: нарушений 0 из 38`: две ревизии в списке «ТЗ», последняя выбрана по умолчанию, счётчики, поиск и оригинал записи ревизии 6, прогон ревизии 6, сброс выбора, поиска и прогона при смене ревизии, останов идущего прогона, обход семи экранов на обеих ревизиях.

- [ ] **Step 9: Отказы на испорченных копиях**

```bash
node "$SCRATCH/broken.mjs" | tail -1
```

Expected: `Итог: нарушений 0 из 11` — семь правил конфигурации, повтор идентификатора, чужой идентификатор, `rev` вне манифеста; `rev` не позже ревизии принимается. Скрипт восстанавливает файлы.

- [ ] **Step 10: Снимки**

| Снимок | Что должно быть видно |
|---|---|
| `overview-rev6.png` | список «ТЗ» с ревизией 6, 1066 требований в КПИ |
| `registry-rev6.png` | найденная записью `ТЗ6-0001` строка и карточка |
| `overview-rev5.png` | ревизия 5, 1063 требований, «Прогон ещё не запускался» после смены ревизии |
| `checks-rev5.png` | «Проверки» в состоянии до запуска |

```bash
cd - > /dev/null
```

---

### Task 7: Статус, родительский план, отчёт

- [ ] **Step 1: Статус в спеке**

В [2026-11-27-nw-tz-demo-tz-revisions-design.md](2026-11-27-nw-tz-demo-tz-revisions-design.md) строку «Статус» заменить на: `> **Статус:** разделы 1–3 и 6 внесены 27.11.2026 — [план реализации](2026-11-27-nw-tz-demo-tz-revisions-plan.md). Экраны разделов 4 и 5 не строятся, пока в демо одна ревизия. Вопрос о наличии другой ревизии ТЗ задан 27.11.2026 и остался без ответа.`

- [ ] **Step 2: Родительский план**

В [2026-11-26-nw-tz-compliance-system-plan.md](2026-11-26-nw-tz-compliance-system-plan.md):

1. Задача 0.1: первый критерий приёмки заменить на `ID закрепляется за требованием при первом появлении и сохраняется при пересборке; ключ сопоставления вычисляется из пункта ТЗ и цитаты записи` (открытый вопрос 2 спеки); «Проверка» — на `node --test tz-demo/tools/test/ids.test.mjs`; сквозная проверка на тестовой правке; «Файлы» — на `tz-demo/tools/lib.mjs, tz-demo/tools/build-registry.mjs, tz-demo/data/revisions/<ревизия>/registry.json`; отметить `- [x]` с датой.
2. Задача 5.1a: отметить `- [x]` с датой; в «Проверка» дописать `— на тестовой правке 10 пунктов: без изменений 1056 · перенесено 2 · изменено 3 · добавлено 5 · исключено 2`.

- [ ] **Step 3: Отчёт пользователю**

Что изменено, результаты задач 1–6 (числа и коды выхода), где снимки и страница разбора, замеченное и не исправленное. Коммит — только по отдельному указанию.

---

## Самопроверка плана

| Раздел спеки | Где реализован |
|---|---|
| 1. Идентичность требования: `id`, ключ сопоставления | Решения 3–4; задачи 1 (`matchKey`, `assignIds`, `revOf`), 2 (`build-registry.mjs`); тесты приложения Г |
| 1. Условие задачи 0.1: пересборка сохраняет `id`, новые получают следующие номера | Задача 2, шаг 6 (1063 записи, `сохранено 1063; новых 0`); задача 6, шаг 6 (`новых 5`) |
| 2. Виды изменений | Задача 1 (`diffRevisions`); тест приложения Д; отчёт — задача 6, шаг 7 |
| 3. Порядок обработки: шаги 1–2 | Задачи 4 (`carry-records.mjs`), 6 (шаги 2–3) |
| 3. Шаг 3 — разбор расхождений | Задача 4 (`review-changes.mjs`); задача 6, шаги 4–5 |
| 3. Шаг 4 — проверки | Задача 6, шаги 5–6 (`verify-quotes.mjs`, сборка реестра) |
| 3. Шаги 5–6 — отчёт и публикация | Задача 6, шаги 7–8 |
| 6.1 Стабильные идентификаторы | Задачи 1–2 |
| 6.2 Константы текста — в конфигурацию ревизии | Приложение Е; задача 1 (`loadRevision`, `validateConfig`); отказы — приложение П |
| 6.3 Данные страницы — по ревизии | Задача 2 (переезд, `build.mjs`); задача 3 (`applyRevision`) |
| 6.4 Инструмент сопоставления реестров | Задачи 1, 4, 6 |
| 6.5 Привязка прогона к дому и ревизии, ревизия в протоколе | Задачи 2 (шаг 5), 3 (решение 6), 5 |
| Разделы 2, 4, 5 спеки — экраны с двумя ревизиями | Вне плана: условие Global Constraints |
| Открытый вопрос 2 — критерий задачи 0.1 | Задача 7, шаг 2 |

## Риски

- Якоря приложения З и правки задачи 3 рассчитаны на текущие файлы; проект «пакет проверок» их не меняет, кроме строки деструктуризации данных — она описана по содержанию. Если после его внесения якорь найден не один раз, правка вносится руками по парам «было — стало» приложения З.
- Блок манифеста из `lib.mjs` переносится на место метки приложения А как есть: его помощники (`isPositiveInt`, `isFilledText`, `isDateText`) намеренно названы иначе, чем помощники приложения А (`isPositive`, `isText`). Слить их в один нельзя — блок переносится посимвольно.
- Приложение О опирается на подписи и имена классов страницы: `#tz-select`, `#reg-count`, `#run-status .run-idle`, `.summary-tile b`, `#dash-panel .dash-state`, `#kpis .kpi:nth-child(3) b`, надпись над заголовком «Обзора». Проект «пакет проверок» их сохраняет по своему проекту; если при его внесении они изменились, поправить селекторы приложения О, а не ожидания.
- Ожидаемые числа задачи 6 верны для текущих реестра и текста. После ревизии классов (задача 0.3 родительского плана) идентификаторы правок меняются; числа проверок страницы приложение О считает по данным копии.
- Пункт строки определяется по заголовкам текста. Заголовок, не распознанный в новом тексте и распознанный в прежнем, даёт «перенесено» вместо «без изменений» — запись попадает в список перенесённых отчёта на оценку владельца.
- Цитата прежней записи, целиком вошедшая в новую формулировку, считается неизменной: расхождение цитаты после нормализации — единственный признак изменения (спека, раздел 2).
- Вторая ревизия в странице добавляет около 1,2 МБ к файлу; для двух–трёх ревизий приемлемо (спека, «Отвергнутые варианты»).
- Идентификаторы записей в отчёте прогона 26.11.2026 и в `demo-facts.json` не меняются: пересборка ревизии 5 даёт прежний реестр.

---

## Приложение А. Полный файл `tz-demo/tools/lib.mjs`

Функция `loadManifest` и её помощники — проекта «пакет проверок»; они остаются в файле на месте метки.

````js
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

// loadManifest() — проверка манифеста ревизий ТЗ: функция проекта «пакет проверок», остаётся в файле.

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
````

## Приложение Б. `tz-demo/tools/test/fixture.mjs`

````js
// Учебный текст ТЗ для тестов: две страницы, три части, заголовки трёх видов и пункт-список.
export const BASE_LINES = [
  'Оглавление',
  '   1.1 Основания для проектирования ...... 1',
  '',
  'РАЗДЕЛ 1 «ОБЩИЕ ДАННЫЕ»',
  '1.1 Основания для      Решение Мингорисполкома от 24.06.2021 № 1833',
  '                        Проектирование двухстадийное.',
  '                                                                 1',
  '\fРАЗДЕЛ 3 «ИНЖЕНЕРНЫЕ СИСТЕМЫ»',
  'Глава 3. Общие требования   Инженерные системы разрабатывать согласно ТУ и ТТ.',
  '3.1 Теплоснабжение    Температура теплоносителя 90-70 °C.',
  '                        Учет тепла поквартирный.',
  '3.2. Отопление         Радиаторы стальные.',
  'РАЗДЕЛ 4 «Чек –      1.Предоставлять на согласование узел крепления маркиз',
  'лист                 2.Предоставить Заказчику таблицу коэффициента армирования',
  '                                                                 2',
];

/** Ревизия учебного текста: тело — строки 4–15, страницы 1–2, части начинаются на строках 4, 8 и 13. */
export const revisionOf = () => ({
  n: 6,
  firstPage: 1,
  lastPage: 2,
  parts: [
    { id: 'R1', name: 'Раздел 1 «Общие данные»', from: 4 },
    { id: 'R3', name: 'Глава 3. Инженерные системы', from: 8, intro: 'ГЛ3' },
    { id: 'R4', name: 'Раздел 4 «Чек-лист согласований»', from: 13, list: '4.' },
  ],
  config: {
    text: 'fixture.txt',
    tocLines: 2,
    column: 19,
    body: { first: 4, last: 15 },
    nearPages: { R1: [[1, 1]] },
    itemTitles: { R1: { '1.1': 'Основания для проектирования' } },
    pageRanges: [{ prefixes: ['4.'], ranges: [[2, 2]] }],
    groupTitles: [{ prefixes: ['4.'], title: 'Чек-лист согласований с Заказчиком' }],
    chapter: { R1: '1', R3: '3', R4: '4' },
    outlineTitles: {},
  },
});
````

## Приложение В. `tz-demo/tools/test/source.test.mjs`

````js
import test from 'node:test';
import assert from 'node:assert/strict';
import { indexSource, pageRanges, placeQuote, titleOf } from '../lib.mjs';
import { BASE_LINES, revisionOf } from './fixture.mjs';

const source = indexSource(BASE_LINES, revisionOf());
const item = (part, section) => ({ part, section });

test('страница и часть строки', () => {
  assert.equal(source.pageOf(5), 1);
  assert.equal(source.pageOf(10), 2);
  assert.equal(source.partOf(5), 'R1');
  assert.equal(source.partOf(11), 'R3');
  assert.equal(source.partOf(14), 'R4');
});

test('пункт строки: заголовок, вступление главы, заголовок с точкой, пункт-список', () => {
  assert.deepEqual(source.itemOf(6), item('R1', '1.1'));
  assert.deepEqual(source.itemOf(9), item('R3', 'ГЛ3'));
  assert.deepEqual(source.itemOf(11), item('R3', '3.1'));
  assert.deepEqual(source.itemOf(12), item('R3', '3.2'));
  assert.deepEqual(source.itemOf(13), item('R4', '4.1'));
  assert.deepEqual(source.itemOf(14), item('R4', '4.2'));
});

test('строки пункта и части', () => {
  assert.deepEqual(source.itemLines(item('R3', '3.1')), { first: 10, last: 11 });
  assert.deepEqual(source.itemLines(item('R3', 'ГЛ3')), { first: 8, last: 9 });
  assert.equal(source.itemLines(item('R3', '3.9')), null);
  assert.deepEqual(source.partLines('R3'), { first: 8, last: 12 });
});

test('оглавление, ожидаемые страницы и название пункта', () => {
  const revision = revisionOf();
  assert.deepEqual(source.titles.get('1.1'), { title: 'Основания для проектирования', page: 1 });
  assert.deepEqual(pageRanges(revision, source, '1.1'), [[1, 1], [1, 1]]);
  assert.deepEqual(pageRanges(revision, source, '4.2'), [[2, 2]]);
  assert.deepEqual(pageRanges(revision, source, '3.1'), []);
  assert.equal(titleOf(revision, source, 'R1', '1.1'), 'Основания для проектирования');
  assert.equal(titleOf(revision, source, 'R1', '1.9'), '');
  assert.equal(titleOf(revision, source, 'R4', '4.2'), 'Чек-лист согласований с Заказчиком');
  assert.equal(titleOf(revision, source, 'R3', '3.1'), '');
});

test('вхождение цитаты: строка, страница, пункт; отсутствие цитаты', () => {
  const found = source.locateAll('Радиаторы стальные.');
  assert.deepEqual(found.map(({ line, page, part, item }) => ({ line, page, part, item })), [{ line: 12, page: 2, part: 'R3', item: item('R3', '3.2') }]);
  assert.equal(source.locateAll('нет такой цитаты').length, 0);
  assert.equal(placeQuote(revisionOf(), source, '3.1', 'нет такой цитаты'), null);
  // Регистр и пробельные символы на поиск не влияют.
  assert.equal(placeQuote(revisionOf(), source, '3.2', '  РАДИАТОРЫ   стальные.').line, 12);
});

test('номера страниц: не все найдены — ошибка называет ревизию', () => {
  const lines = BASE_LINES.slice();
  lines[14] = '';
  assert.throws(() => indexSource(lines, revisionOf()), /Ревизия 6: не найдены все номера страниц: последнее 1, ожидалось 2/);
});
````

## Приложение Г. `tz-demo/tools/test/ids.test.mjs`

````js
import test from 'node:test';
import assert from 'node:assert/strict';
import { assignIds, matchKey, revOf } from '../lib.mjs';

const record = (section, quote, rule = 'правило', id) => ({ section, quote, rule, ...(id ? { id } : {}) });
const withIds = (records, ids) => records.map((item, i) => ({ ...item, id: ids[i] }));

test('ключ сопоставления не зависит от регистра, ё, пробелов и видов тире; правило различает записи', () => {
  assert.equal(matchKey('1.1', 'Высота — 2,5 м'), matchKey(' 1.1 ', 'высота - 2,5   м'));
  assert.notEqual(matchKey('1.1', 'цитата', 'правило А'), matchKey('1.1', 'цитата', 'правило Б'));
});

test('запись, вставленная в середину, получает следующий номер — остальные не сдвигаются; удаление не меняет остальных', () => {
  const first = [record('1.1', 'Цитата один'), record('1.1', 'Цитата два'), record('1.2', 'Цитата три')];
  const built = assignIds(5, first, []);
  assert.deepEqual(built, { ids: ['ТЗ5-0001', 'ТЗ5-0002', 'ТЗ5-0003'], fresh: 3 });
  const ledger = withIds(first, built.ids);
  assert.deepEqual(assignIds(5, first, ledger), { ids: built.ids, fresh: 0 });
  assert.deepEqual(assignIds(5, [first[0], record('1.1', 'Цитата новая'), first[1], first[2]], ledger), { ids: ['ТЗ5-0001', 'ТЗ5-0004', 'ТЗ5-0002', 'ТЗ5-0003'], fresh: 1 });
  assert.deepEqual(assignIds(5, [first[0], first[2]], ledger), { ids: ['ТЗ5-0001', 'ТЗ5-0003'], fresh: 0 });
});

test('новые номера продолжают нумерацию своей ревизии; номера другой ревизии её не занимают', () => {
  const ledger = [record('1.1', 'Перенесённая', 'правило', 'ТЗ5-0100'), record('2.1', 'Своя', 'правило', 'ТЗ6-0001')];
  assert.deepEqual(assignIds(6, [record('1.1', 'Перенесённая'), record('2.1', 'Своя'), record('2.2', 'Новая')], ledger).ids, ['ТЗ5-0100', 'ТЗ6-0001', 'ТЗ6-0002']);
});

test('две записи с одной цитатой в пункте различаются правилом', () => {
  const pair = [record('1.1', 'Одна цитата', 'правило А'), record('1.1', 'Одна цитата', 'правило Б')];
  const ledger = withIds(pair, assignIds(5, pair, []).ids);
  assert.deepEqual(assignIds(5, [pair[1], pair[0]], ledger).ids, ['ТЗ5-0002', 'ТЗ5-0001']);
});

test('изменённый текст правила не теряет идентификатор', () => {
  const ledger = withIds([record('1.1', 'Цитата один')], ['ТЗ5-0001']);
  assert.deepEqual(assignIds(5, [record('1.1', 'Цитата один', 'иное правило')], ledger).ids, ['ТЗ5-0001']);
});

test('явная связь сохраняет идентификатор прежней записи', () => {
  assert.deepEqual(assignIds(6, [record('1.1', 'Новая формулировка', 'правило', 'ТЗ5-0100')], []).ids, ['ТЗ5-0100']);
});

test('rev: прежняя цитата сохраняет ревизию формулировки, новая даёт ревизию сборки', () => {
  const previous = { quote: 'Высота — 2,5 м', rev: 5 };
  assert.equal(revOf({ quote: 'высота - 2,5 м' }, previous, 6), 5);
  assert.equal(revOf({ quote: 'Высота — 2,8 м' }, previous, 6), 6);
  assert.equal(revOf({ quote: 'Новая цитата' }, undefined, 6), 6);
});
````

## Приложение Д. `tz-demo/tools/test/revisions.test.mjs`

````js
import test from 'node:test';
import assert from 'node:assert/strict';
import { carryRecords, diffRevisions, indexSource, suggestLines } from '../lib.mjs';
import { BASE_LINES, revisionOf } from './fixture.mjs';

test('виды изменений определяются сравнением по id', () => {
  const prev = [
    { id: 'ТЗ5-0001', rev: 5, part: 'R1', section: '1.1', page: 1 },
    { id: 'ТЗ5-0002', rev: 5, part: 'R1', section: '1.1', page: 1 },
    { id: 'ТЗ5-0003', rev: 5, part: 'R3', section: '3.1', page: 2 },
    { id: 'ТЗ5-0004', rev: 5, part: 'R3', section: '3.2', page: 2 },
    { id: 'ТЗ5-0005', rev: 5, part: 'R3', section: '3.2', page: 2 },
  ];
  const next = [
    { id: 'ТЗ5-0003', rev: 5, part: 'R3', section: '3.2', page: 2 },
    { id: 'ТЗ6-0001', rev: 6, part: 'R3', section: '3.2', page: 2 },
    { id: 'ТЗ5-0001', rev: 5, part: 'R1', section: '1.1', page: 1 },
    { id: 'ТЗ5-0002', rev: 6, part: 'R1', section: '1.1', page: 1 },
    { id: 'ТЗ5-0004', rev: 5, part: 'R3', section: '3.2', page: 3 },
  ];
  assert.deepEqual(diffRevisions(prev, next, 6).map((row) => [row.id, row.change]), [
    ['ТЗ5-0003', 'moved'], ['ТЗ6-0001', 'added'], ['ТЗ5-0001', 'same'], ['ТЗ5-0002', 'changed'], ['ТЗ5-0004', 'moved'], ['ТЗ5-0005', 'removed'],
  ]);
});

// Прежний реестр по BASE_LINES; новый текст: формулировка изменена, цитата ушла в другой пункт,
// цитата найдена в двух других пунктах, требование исключено.
const markup = (id, section, quote) => ({ id, section, quote, domain: 'ОВ', cls: 'B', severity: 'blocking', approval: false, short: `Формулировка ${id}`, rule: `Правило ${id}` });
const prevRecords = [
  markup('ТЗ5-0001', '1.1', 'Решение Мингорисполкома от 24.06.2021 № 1833'),
  markup('ТЗ5-0002', '1.1', 'Проектирование двухстадийное.'),
  markup('ТЗ5-0003', '3.1', 'Температура теплоносителя 90-70 °C'),
  markup('ТЗ5-0004', '3.1', 'Учет тепла поквартирный.'),
  markup('ТЗ5-0005', '3.2', 'Радиаторы стальные.'),
  markup('ТЗ5-0006', 'ГЛ3', 'Инженерные системы разрабатывать согласно ТУ и ТТ.'),
];
const nextLines = BASE_LINES.slice();
nextLines[5] = '                        Проектирование одностадийное.';
nextLines[8] = 'Глава 3. Общие требования   Инженерные системы разрабатывать по техническим условиям.';
nextLines[9] = '3.1 Теплоснабжение    Радиаторы стальные.';
nextLines[10] = '                        Температура теплоносителя 90-70 °C.';
nextLines[11] = '3.2. Отопление         Учет тепла поквартирный.';
nextLines[12] = 'РАЗДЕЛ 4 «Чек –      1.Радиаторы стальные. Предоставлять на согласование узел крепления';

test('перенос: без изменений — в том же пункте, перенесено — в другом, остальное — на разбор', () => {
  const revision = revisionOf();
  const { carried, review } = carryRecords({ prevRecords, prevSource: indexSource(BASE_LINES, revision), prevRevision: revision, nextSource: indexSource(nextLines, revision) });
  assert.deepEqual(carried.map(({ record, change }) => [record.id, record.section, change]), [
    ['ТЗ5-0001', '1.1', 'same'], ['ТЗ5-0003', '3.1', 'same'], ['ТЗ5-0004', '3.2', 'moved'],
  ]);
  assert.deepEqual(carried[2].record, markup('ТЗ5-0004', '3.2', 'Учет тепла поквартирный.'));
  assert.deepEqual(review.map(({ record, found }) => [record.id, found]), [
    ['ТЗ5-0002', []],
    ['ТЗ5-0005', [{ part: 'R3', section: '3.1' }, { part: 'R4', section: '4.1' }]],
    ['ТЗ5-0006', []],
  ]);
});

test('ближайшие строки: сходство по словам, не ниже 0,5, по убыванию; пара соседних строк — тоже кандидат', () => {
  const rows = [
    { line: 5, text: 'Решение Мингорисполкома от 24.06.2021 № 1833' },
    { line: 6, text: 'Проектирование одностадийное.' },
    { line: 7, text: 'Проектирование двухстадийное и посекционное.' },
  ];
  assert.deepEqual(suggestLines('Проектирование двухстадийное.', rows).map(({ line, score }) => [line, Number(score.toFixed(2))]), [[7, 0.67], [6, 0.57], [6, 0.5]]);
  assert.deepEqual(suggestLines('Крыльца выполнить из бетона.', rows), []);
});
````

## Приложение Е. `tz-demo/data/revisions/5/config.json`

````json
{
 "text": "NW_documents_raw/TZ/tz_full_text.txt",
 "tocLines": 180,
 "column": 19,
 "body": { "first": 181, "last": 1860 },
 "parts": [
  { "id": "R1", "name": "Раздел 1 «Общие данные»", "from": 181 },
  { "id": "R2", "name": "Раздел 2 «ТЭП по объекту»", "from": 217 },
  { "id": "R3-1", "name": "Глава 1. Архитектурные решения", "from": 387 },
  { "id": "R3-2", "name": "Глава 2. Конструктивные решения", "from": 1105, "intro": "ГЛ2" },
  { "id": "R3-3", "name": "Глава 3. Инженерные системы", "from": 1153, "intro": "ГЛ3" },
  { "id": "R3-4", "name": "Глава 4. Эксплуатационно-технический паспорт", "from": 1803, "intro": "Г4." },
  { "id": "R4", "name": "Раздел 4 «Чек-лист согласований»", "from": 1807, "list": "4." },
  { "id": "R5", "name": "Раздел 5 «Частые ошибки»", "from": 1836, "list": "5." }
 ],
 "nearPages": { "R1": [[6, 6]], "R2": [[7, 11]] },
 "itemTitles": {
  "R1": {
   "1.1": "Основания для проектирования",
   "1.2": "Стадийность проектирования с выделением этапов строительства",
   "1.3": "Класс сложности. Уровень ответственности",
   "1.4": "Категория комфортности по шуму",
   "1.5": "Дополнительные требования"
  },
  "R2": {
   "2.2": "Площадь жилого здания",
   "2.3": "Тип и этажность объекта. Количество и типы секций",
   "2.4": "Требования к Госстройэкспертизе",
   "2.5": "Перечень работ и услуг, поручаемых заказчиком проектной организации-исполнителю",
   "2.6": "Требования к альбому архитектурно-планировочных решений и к ПД стадии «А»",
   "2.7": "Требования к проектной документации стадии «С»",
   "2.8": "Требования к оформлению внесения изменений в ПД"
  }
 },
 "pageRanges": [
  { "prefixes": ["4.", "Г4."], "ranges": [[51, 52]] },
  { "prefixes": ["5."], "ranges": [[52, 52]] },
  { "prefixes": ["ГЛ2"], "ranges": [[32, 32]] },
  { "prefixes": ["ГЛ3"], "ranges": [[33, 34]] }
 ],
 "groupTitles": [
  { "prefixes": ["4."], "title": "Чек-лист согласований с Заказчиком" },
  { "prefixes": ["ГЛ2"], "title": "Конструктивные решения. Общие требования" },
  { "prefixes": ["ГЛ3"], "title": "Инженерные системы. Общие требования" },
  { "prefixes": ["5."], "title": "Частые ошибки" },
  { "prefixes": ["Г4."], "title": "Эксплуатационно-технический паспорт" }
 ],
 "chapter": { "R1": "1", "R2": "2", "R3-1": "1", "R3-2": "2", "R3-3": "3", "R3-4": "4", "R4": "4", "R5": "5" },
 "outlineTitles": {
  "R3-1|1.3": "Требования к наружным ограждающим конструкциям",
  "R3-1|1.3.8.1": "Кондиционеры",
  "R3-1|1.8": "Внутренние элементы здания",
  "R3-1|1.8.4": "Зашивки инженерных коммуникаций",
  "R3-1|1.9": "Гаражи-стоянки встроенно-пристроенные",
  "R3-2|ГЛ2": "Общие требования",
  "R3-3|ГЛ3": "Общие требования",
  "R3-3|3.2.1": "Размещение радиаторов",
  "R3-3|3.2.2": "Оборудование системы отопления",
  "R3-3|3.2.3": "Учет системы теплоснабжения",
  "R3-3|3.2.4": "ИТП",
  "R3-3|3.3.1": "Трубопроводы системы",
  "R3-3|3.3.2": "Требования к полотенцесушителям",
  "R3-3|3.3.3": "Требования к учету системы",
  "R3-3|3.3.4": "Требование к размещению сантехнических приборов",
  "R3-3|3.3.5": "Полив",
  "R3-3|3.3.6": "Иные требования",
  "R3-3|3.4.1": "Ливневая канализация",
  "R3-3|3.4.2": "Хоз-бытовая канализация",
  "R3-3|3.4.3": "Хоз-бытовая канализация встроенных помещений",
  "R3-3|3.6.1": "Вентиляция жилой части",
  "R3-3|3.6.2": "Вентиляция встроенных помещений",
  "R3-3|3.6.3": "Вентиляция подземного этажа",
  "R3-3|3.7.1": "Общие требования для квартир",
  "R3-3|3.7.2": "Освещение и электротехническое оборудование",
  "R3-3|3.7.3": "Освещение балконов и террас",
  "R3-3|3.7.4": "Освещение на подземном этаже",
  "R3-3|3.7.5": "Архитектурное освещение",
  "R3-3|3.7.6": "Требования к электрощитовому оборудованию",
  "R3-3|3.7.7": "Требования к АСКУЭ и учету электрической энергии",
  "R3-3|3.7.8": "Электроснабжение встроенных помещений",
  "R3-3|3.7.9": "Электроснабжение подвальных помещений",
  "R3-3|3.7.10": "Иные требования по электроснабжению"
 }
}
````

## Приложение Ж. Полный файл `tz-demo/tools/build-registry.mjs`

````js
#!/usr/bin/env node
// Собирает реестр ревизии ТЗ из data/revisions/<ревизия>/raw: проверяет цитаты по тексту ТЗ, отбраковывает
// ошибки, ставит страницы и закрепляет идентификаторы. Результат — registry.json и orig.json (фрагменты
// исходного текста для кнопки «Посмотреть оригинал») в папке ревизии.
// Использование: node tz-demo/tools/build-registry.mjs [номер ревизии] — без номера собирается последняя в манифесте.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CLASSES, assignIds, currentRevision, loadRevision, loadSource, normalize, placeQuote, previousRevision, readRegistry, revOf, titleOf, validateFile } from './lib.mjs';

const arg = process.argv[2];
if (arg !== undefined && !/^\d+$/.test(arg)) {
  console.error('Использование: build-registry.mjs [номер ревизии]');
  process.exit(1);
}
const revision = loadRevision(arg === undefined ? currentRevision() : Number(arg));
const source = loadSource(revision);
const partById = new Map(revision.parts.map((part) => [part.id, part]));
const METHOD = Object.freeze({ A: 'formula', B: 'model_query', C: 'doc_presence', D: 'process', E: 'manual' });
const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const countBy = (list, keyOf) => list.reduce((acc, item) => {
  const key = keyOf(item);
  acc[key] = (acc[key] ?? 0) + 1;
  return acc;
}, {});

// 1. Прочитать части, отбраковать записи с ошибками, убрать повторы. Запись в виде объекта может нести id —
// связь с прежней записью реестра (изменённая формулировка, перенесённая запись).
const rawDir = resolve(revision.dir, 'raw');
if (!readdirSync(revision.dir).includes('raw')) {
  console.error(`В ${rawDir} нет разметки.`);
  process.exit(1);
}
const files = readdirSync(rawDir).filter((name) => /^part-\d+[a-z]?\.json$/.test(name)).sort();
if (!files.length) {
  console.error(`В ${rawDir} нет файлов part-*.json.`);
  process.exit(1);
}
const candidates = [];
const dropped = [];
const warnings = [];
const seen = new Set();
for (const name of files) {
  for (const row of validateFile(resolve(rawDir, name), source).records) {
    const rec = row.rec;
    if (!rec || typeof rec !== 'object') {
      dropped.push({ file: name, n: row.n, errors: row.errors, quote: '' });
      continue;
    }
    if (row.warnings.length) warnings.push({ file: name, n: row.n, text: row.warnings.join('; '), section: rec.section, rule: rec.rule, quote: rec.quote });
    const key = `${normalize(rec.quote ?? '')}|${normalize(rec.rule ?? '')}`;
    if (row.errors.length || seen.has(key)) {
      dropped.push({ file: name, n: row.n, errors: row.errors.length ? row.errors : ['повтор между файлами'], quote: rec.quote });
      continue;
    }
    seen.add(key);
    candidates.push({ rec, file: name });
  }
}

// 2. Порядок по документу. Повторяющуюся цитату относим к вхождению, ближайшему к ожидаемым страницам пункта.
const placed = candidates
  .map(({ rec, file }) => {
    const place = placeQuote(revision, source, rec.section, rec.quote);
    return { rec, file, offset: place.offset, line: place.line, part: place.part, page: place.page };
  })
  .sort((a, b) => a.offset - b.offset || a.rec.section.localeCompare(b.rec.section, 'ru'));

// 3. Идентификаторы: запись с прежним ключом сопоставления сохраняет id, новая получает следующий номер
// ревизии. Явный id в raw должен называть запись прежнего реестра или прежней сборки этой ревизии.
const ledger = readRegistry(revision) ?? [];
const previous = previousRevision(revision.n);
const prevRecords = previous ? readRegistry(previous) : null;
if (previous && !prevRecords) fail(`Нет реестра предыдущей ревизии ${previous.n} — сначала соберите его: node tz-demo/tools/build-registry.mjs ${previous.n}`);
const known = new Map([...(prevRecords ?? []), ...ledger].map((record) => [record.id, record]));
const linked = placed.filter(({ rec }) => rec.id);
const seenIds = new Map();
for (const { rec, file } of linked) {
  if (!known.has(rec.id)) fail(`${file}: связи с записью ${rec.id} нет — id в raw называет запись реестра ревизии ${previous?.n ?? revision.n}`);
  if (seenIds.has(rec.id)) fail(`${file}: id ${rec.id} указан у двух записей (первая — ${seenIds.get(rec.id)})`);
  seenIds.set(rec.id, file);
}
const { ids, fresh } = assignIds(revision.n, placed.map(({ rec }) => rec), ledger);
const repeated = ids.filter((id, i) => ids.indexOf(id) !== i);
if (repeated.length) fail(`Идентификатор повторяется у двух записей: ${[...new Set(repeated)].join(', ')} — проверьте id в raw`);

// 4. Записи: rev — ревизия последнего изменения формулировки, у записи с прежней цитатой она прежняя.
const records = placed.map(({ rec, part, page }, i) => ({
  id: ids[i],
  rev: revOf(rec, known.get(ids[i]), revision.n),
  section: rec.section,
  title: titleOf(revision, source, part, rec.section),
  part,
  partName: partById.get(part).name,
  page,
  domain: rec.domain,
  cls: rec.cls,
  method: METHOD[rec.cls],
  severity: rec.severity,
  approval: rec.approval,
  short: rec.short,
  rule: rec.rule,
  quote: rec.quote,
}));

// Фрагменты исходного текста для кнопки «Посмотреть оригинал»: блок документа вокруг выбранного вхождения
// цитаты. Записи одного пункта лежат в одном блоке, поэтому хранятся списком с индексом на запись; keys[i]
// относится к записи i реестра. Цитата обязана входить в свой блок целиком: иначе подсветка в странице
// промахнётся.
const origBlocks = [];
const origByRange = new Map();
const origKeys = placed.map(({ rec, line }) => {
  const { first, last } = source.blockOf(line);
  const range = `${first}:${last}`;
  if (!origByRange.has(range)) {
    origByRange.set(range, origBlocks.length);
    origBlocks.push(source.lines.slice(first - 1, last).join('\n'));
  }
  const block = origBlocks[origByRange.get(range)];
  if (!normalize(block).includes(normalize(rec.quote))) {
    console.error(`Оригинал: цитата не входит в блок строк ${first}–${last} — «${rec.quote.slice(0, 70)}»`);
    process.exit(1);
  }
  return origByRange.get(range);
});
writeFileSync(resolve(revision.dir, 'registry.json'), `${JSON.stringify(records, null, 1)}\n`);
writeFileSync(resolve(revision.dir, 'orig.json'), `${JSON.stringify({ blocks: origBlocks, keys: origKeys }, null, 1)}\n`);

// 5. Отчёт.
const byClass = countBy(records, (r) => r.cls);
const byPart = countBy(records, (r) => r.part);
const byDomain = countBy(records, (r) => r.domain);
// Изменённая формулировка — у записи с прежним id цитата отличается от известной записи реестра.
const reworded = records.filter((record, i) => {
  const before = known.get(record.id);
  return before && normalize(before.quote) !== normalize(placed[i].rec.quote);
}).length;
console.log(`Реестр: ${records.length} записей из ${files.length} файлов (ревизия ${revision.n}); отклонено ${dropped.length}; предупреждений по числам ${warnings.length}`);
console.log(`Идентификаторы: сохранено ${records.length - fresh}; новых ${fresh}; изменённых формулировок ${reworded}`);
console.log(`Файлы: ${files.map((name) => `${name} (${candidates.filter((c) => c.file === name).length})`).join(', ')}`);
console.log(`Классы: ${CLASSES.map((cls) => `${cls} ${byClass[cls] ?? 0}`).join(' · ')}`);
// Короткое имя части: «Р1» у разделов, «Гл. 1» у глав.
const partShort = (id) => (id.startsWith('R3-') ? `Гл. ${id.slice(3)}` : `Р${id.slice(1)}`);
for (const part of revision.parts) console.log(`  ${partShort(part.id)} (${part.id}): ${byPart[part.id] ?? 0}`);
console.log(`Разделы проекта: ${Object.entries(byDomain).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
for (const item of dropped) console.log(`  ОТКЛОНЕНО ${item.file} №${item.n}: ${item.errors.join('; ')} | «${String(item.quote).slice(0, 70)}»`);
for (const item of warnings) console.log(`  ЧИСЛО ${item.file} №${item.n} (${item.section}): ${item.text} | rule: ${item.rule} | цитата: «${item.quote.slice(0, 110)}»`);
console.log(`Записано: ${resolve(revision.dir, 'registry.json')}`);
console.log(`Оригинал: блоков ${origBlocks.length} (${(origBlocks.join('').length / 1024).toFixed(0)} КБ) → ${resolve(revision.dir, 'orig.json')}`);
````

## Приложение З. `$SCRATCH/apply-tools.mjs`

````js
#!/usr/bin/env node
// Черновые правки четырёх инструментов копии под данные по ревизиям. Использование: node apply-tools.mjs <папка tools>
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = process.argv[2];
const edit = (name, pairs) => {
  const path = resolve(dir, name);
  let text = readFileSync(path, 'utf8');
  for (const [from, to] of pairs) {
    const count = text.split(from).length - 1;
    if (count !== 1) throw new Error(`${name}: якорь найден ${count} раз: ${from.slice(0, 70)}`);
    text = text.replace(from, () => to);
  }
  if (!text.endsWith('\n')) throw new Error(`${name}: нет перевода строки в конце`);
  writeFileSync(path, text);
  console.log('правлен', name);
};

edit('make-demo-facts.mjs', [
  ["// Использование: node tz-demo/tools/make-demo-facts.mjs → tz-demo/data/demo-facts.json", "// Использование: node tz-demo/tools/make-demo-facts.mjs [номер ревизии] → data/revisions/<ревизия>/demo-facts.json; без номера — последняя ревизия манифеста"],
  ["import { ROOT } from './lib.mjs';", "import { currentRevision, loadRevision, readRegistry, ROOT } from './lib.mjs';"],
  ["const registry = readJson('registry.json');", `const arg = process.argv[2];
if (arg !== undefined && !/^\\d+$/.test(arg)) {
  console.error('Использование: make-demo-facts.mjs [номер ревизии]');
  process.exit(1);
}
const revision = loadRevision(arg === undefined ? currentRevision() : Number(arg));
const registry = readRegistry(revision);
if (!registry) {
  console.error(\`Нет реестра ревизии \${revision.n} — сначала соберите его: node tz-demo/tools/build-registry.mjs \${revision.n}\`);
  process.exit(1);
}`],
  ["writeFileSync(resolve(DATA, 'demo-facts.json'),", "writeFileSync(resolve(revision.dir, 'demo-facts.json'),"],
]);

edit('verify-quotes.mjs', [
  ['// Использование: node tz-demo/tools/verify-quotes.mjs tz-demo/data/raw/part-01.json [...]', '// Использование: node tz-demo/tools/verify-quotes.mjs [--rev <номер>] <файл.json> [...]; без --rev — последняя ревизия манифеста'],
  ["import { ROOT, loadSource, validateFile } from './lib.mjs';", "import { currentRevision, loadRevision, loadSource, validateFile } from './lib.mjs';"],
  [`const files = process.argv.slice(2).map((path) => resolve(ROOT, path));
if (!files.length) {
  console.error('Использование: node tz-demo/tools/verify-quotes.mjs <файл.json> [...]');
  process.exit(1);
}

const source = loadSource();`, `const args = process.argv.slice(2);
const revFlag = args.indexOf('--rev');
if (!args.length || (revFlag !== -1 && !/^\\d+$/.test(args[revFlag + 1] ?? ''))) {
  console.error('Использование: node tz-demo/tools/verify-quotes.mjs [--rev <номер>] <файл.json> [...]');
  process.exit(1);
}
const files = (revFlag === -1 ? args : [...args.slice(0, revFlag), ...args.slice(revFlag + 2)]).map((path) => resolve(path));
if (!files.length) {
  console.error('Использование: node tz-demo/tools/verify-quotes.mjs [--rev <номер>] <файл.json> [...]');
  process.exit(1);
}

const source = loadSource(loadRevision(revFlag === -1 ? currentRevision() : Number(args[revFlag + 1])));`],
]);

edit('dump-body.mjs', [
  ["import { BODY, TEXT_PATH } from './lib.mjs';\nimport { readFileSync } from 'node:fs';\n\nconst [from, to] = [Number(process.argv[2] ?? BODY.first), Number(process.argv[3] ?? BODY.last)];\nconst COLUMN = 19;\nconst lines = readFileSync(TEXT_PATH, 'utf8').split(/\\r?\\n/);", "import { currentRevision, loadRevision, loadSource } from './lib.mjs';\n\n// Текст и границы тела — последней ревизии манифеста.\nconst revision = loadRevision(currentRevision());\nconst { body, column: COLUMN } = revision.config;\nconst [from, to] = [Number(process.argv[2] ?? body.first), Number(process.argv[3] ?? body.last)];\nconst lines = loadSource(revision).lines;"],
  ['let expected = 6;', 'let expected = revision.firstPage;'],
]);

edit('build-run-report.mjs', [
  ["import { BODY, loadSource, normalize, ROOT } from './lib.mjs';", "import { loadRevision, loadSource, normalize, readRegistry } from './lib.mjs';"],
  [`const registry = new Map(
  JSON.parse(readFileSync(resolve(ROOT, 'tz-demo', 'data', 'registry.json'), 'utf8')).map((r) => [r.id, r]),
);
const source = loadSource();`, `// Реестр и текст ТЗ — ревизии прогона: run.rev связывает прогон с ревизией ТЗ, по которой он шёл.
if (!Number.isInteger(data.run?.rev)) throw new Error('checks.json: в run нет rev — номера ревизии ТЗ прогона');
const revision = loadRevision(data.run.rev);
const records = readRegistry(revision);
if (!records) throw new Error(\`Нет реестра ревизии \${revision.n} — соберите его: node tz-demo/tools/build-registry.mjs \${revision.n}\`);
const registry = new Map(records.map((r) => [r.id, r]));
const source = loadSource(revision);
const { first, last } = revision.config.body;`],
  ["const bodyFolded = source.lines.slice(BODY.first - 1, BODY.last).map(fold);", "const bodyFolded = source.lines.slice(first - 1, last).map(fold);"],
  ["return source.pageOf(BODY.first + line);", "return source.pageOf(first + line);"],
]);
````

## Приложение И. Полный файл `tz-demo/tools/build.mjs`

````js
#!/usr/bin/env node
// Внедряет данные в шаблон → автономный HTML-файл: по каждой ревизии ТЗ манифеста — реестр с деревом оглавления,
// фрагментами оригинала, демонстрационными результатами и согласованиями; общие для ревизий — манифест и данные здания.
// Вход: data/tz-revisions.json, data/buildings.json, data/revisions/<ревизия>/{config.json, registry.json, orig.json,
// demo-facts.json, approvals.json} (build-registry.mjs, make-demo-facts.mjs).
// Использование: node tz-demo/tools/build.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DOMAINS, loadManifest, loadRevision, ROOT } from './lib.mjs';

const DEMO = resolve(ROOT, 'tz-demo');
const TEMPLATE = resolve(DEMO, 'src', 'index.html');
const OUTPUT = resolve(DEMO, 'NW-ТЗ-автопроверка.html');
const MARKER = '/*__DATA__*/';
const VERDICTS = Object.freeze(['pass', 'fail', 'na']);
const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const readJson = (path, label) => {
  if (!existsSync(path)) {
    fail(`${label}: нет файла ${path} — сначала запустите сборку реестра и генерацию результатов.`);
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    fail(`${label}: файл не читается как JSON — ${error.message}`);
  }
};

const manifest = loadManifest();
const numbers = new Set(manifest.map((item) => item.n));

// Данные здания для «Обзора»: массив кварталов. Правила проверки — в проекте
// .agents/plans/2026-11-27-nw-tz-demo-overview-dashboard-design.md («Сборка страницы»).
const buildings = readJson(resolve(DEMO, 'data', 'buildings.json'), 'buildings.json');
const failBuilding = (message) => {
  fail(`buildings.json: ${message}`);
};
if (!Array.isArray(buildings) || !buildings.length) failBuilding('файл должен быть непустым массивом кварталов');
const quarterNames = new Set();
let houseTotal = 0;
let houseRecord = null;
for (const quarter of buildings) {
  if (typeof quarter?.name !== 'string' || !quarter.name.trim()) failBuilding('у квартала пустое name');
  if (quarterNames.has(quarter.name)) failBuilding(`имя квартала «${quarter.name}» повторяется`);
  quarterNames.add(quarter.name);
  if (!Array.isArray(quarter.houses) || !quarter.houses.length) failBuilding(`у квартала «${quarter.name}» пустой houses`);
  for (const house of quarter.houses) {
    houseTotal += 1;
    if (houseTotal > 1) failBuilding(`второй дом «${house?.name}» — результаты прогона в данных страницы общие, и он показал бы результаты дома «${houseRecord?.name}» под своим именем`);
    if (typeof house?.name !== 'string' || !house.name.trim()) failBuilding(`у дома в квартале «${quarter.name}» пустое name`);
    houseRecord = house;
    if (!Array.isArray(house.sections)) failBuilding(`у дома «${house.name}» sections — не массив`);
    const marks = new Set();
    for (const section of house.sections) {
      if (typeof section?.mark !== 'string' || !section.mark.trim()) failBuilding(`у раздела дома «${house.name}» пустая mark`);
      if (marks.has(section.mark)) failBuilding(`марка «${section.mark}» повторяется в доме «${house.name}»`);
      marks.add(section.mark);
      if (section.domain != null && !DOMAINS.includes(section.domain)) failBuilding(`раздел «${section.mark}» дома «${house.name}»: домен «${section.domain}» вне DOMAINS (допустимо: ${DOMAINS.join(', ')})`);
      if (!Array.isArray(section.files) || !section.files.length) failBuilding(`у раздела «${section.mark}» дома «${house.name}» пустой files`);
      for (const file of section.files) {
        if (typeof file?.label !== 'string' || !file.label.trim() || typeof file?.file !== 'string' || !file.file.trim()) failBuilding(`файл раздела «${section.mark}» дома «${house.name}»: пустые label или file`);
        if (!Number.isInteger(file?.sheets) || file.sheets <= 0) failBuilding(`файл «${file.file ?? '?'}» раздела «${section.mark}» дома «${house.name}»: sheets — не целое положительное число`);
      }
    }
  }
}

// Часть ТЗ в оглавлении: «Глава 1» или «Раздел 1» и название без них.
function splitPartName(part) {
  const match = /^(Раздел \d+|Глава \d+)[.\s]+(.+)$/.exec(part.name);
  if (!match) {
    fail(`Ревизия: не разобрать название части «${part.name}».`);
  }
  return { short: match[1], topic: match[2].replace(/^«|»$/g, '') };
}

// Данные одной ревизии ТЗ: части, записи с демонстрационными результатами, оглавление, оригиналы и согласования.
function buildRevision(revision) {
  const { dir, config } = revision;
  const label = (name) => `Ревизия ${revision.n}, ${name}`;
  const records = readJson(resolve(dir, 'registry.json'), label('registry.json'));
  const orig = readJson(resolve(dir, 'orig.json'), label('orig.json'));
  // Оригиналы выровнены с записями по порядку: keys[i] — блок исходного текста записи i.
  if (orig.keys?.length !== records.length || !Array.isArray(orig.blocks)) {
    fail(`Ревизия ${revision.n}: блоков ${orig.keys?.length ?? '?'} при ${records.length} записях реестра — пересоберите реестр: node tz-demo/tools/build-registry.mjs ${revision.n}`);
  }
  const foreign = records.find((record) => !numbers.has(record.rev) || record.rev > revision.n);
  if (foreign) fail(`Ревизия ${revision.n}: у записи ${foreign.id} rev ${foreign.rev} — не номер ревизии из манифеста не позже ${revision.n}`);

  // Демонстрационные результаты присоединяются к записям классов A–C по идентификатору.
  const factById = new Map(readJson(resolve(dir, 'demo-facts.json'), label('demo-facts.json')).map((fact) => [fact.id, fact]));
  let badVerdicts = 0;
  let missingFacts = 0;
  for (const record of records) {
    const fact = factById.get(record.id);
    if (!fact) {
      if (['A', 'B', 'C'].includes(record.cls)) missingFacts += 1;
      continue;
    }
    if (!VERDICTS.includes(fact.verdict)) badVerdicts += 1;
    record.demo = { verdict: fact.verdict, fact: fact.fact ?? '', evidence: fact.evidence ?? '', note: fact.note ?? '' };
  }
  const unknownFacts = [...factById.keys()].filter((id) => !records.some((record) => record.id === id)).length;

  // Пункты чек-листа Раздела 4: формулировка ТЗ берётся из самой длинной записи пункта в реестре.
  const approvalsFile = readJson(resolve(dir, 'approvals.json'), label('approvals.json'));
  const approvalItems = (approvalsFile.items ?? []).map((item) => {
    const linked = records.filter((record) => record.section === `4.${item.n}`);
    const quote = linked.map((record) => record.quote).sort((a, b) => b.length - a.length)[0] ?? '';
    return { ...item, quote, count: linked.length };
  });
  const approvalTitles = new Map(approvalItems.map((item) => [`4.${item.n}`, item.title]));

  // Дерево оглавления для экрана «Реестр»: часть → пункт → подпункт. Ключ части — её идентификатор,
  // ключ пункта — «часть|номер». Узел пункта создаётся для каждой пары «часть + номер»; подпункт вложен
  // в пункт своей главы, поэтому запись с номером чужой главы лежит прямо в части.
  const outline = (() => {
    const nodes = new Map();
    const nodeOf = (part, section) => {
      const key = section ? `${part}|${section}` : part;
      if (!nodes.has(key)) nodes.set(key, { key, part, section, own: [], children: [] });
      return nodes.get(key);
    };
    for (const record of records) {
      const bits = record.section.split('.');
      const inChapter = /^\d+(\.\d+)+$/.test(record.section) && record.section.startsWith(`${config.chapter[record.part]}.`);
      let parent = nodeOf(record.part, '');
      // Номера от пункта второго уровня до номера записи: 1.3.4.1 → 1.3, 1.3.4, 1.3.4.1.
      for (const section of inChapter ? bits.slice(1).map((_, i) => bits.slice(0, i + 2).join('.')) : [record.section]) {
        const node = nodeOf(record.part, section);
        if (!parent.children.includes(node)) parent.children.push(node);
        parent = node;
      }
      parent.own.push(record);
    }

    const missingTitle = (node) => {
      fail(`Ревизия ${revision.n}, оглавление: нет названия у узла ${node.key} (${node.own.length} записей) — добавьте его в outlineTitles конфигурации.`);
    };
    const titleOf = (node) => {
      if (config.outlineTitles[node.key]) return config.outlineTitles[node.key];
      // В Разделе 4, Разделе 5 и Главе 4 у записей пункта общее название: узлы различают пункт чек-листа и формулировка записи.
      if (node.part === 'R4') return approvalTitles.get(node.section) ?? missingTitle(node);
      if (node.part === 'R5' || node.part === 'R3-4' || (node.own.length === 1 && !node.own[0].title)) return node.own[0].short;
      return node.own[0]?.title || missingTitle(node);
    };
    const pageOf = (node) => Math.min(node.own[0]?.page ?? Infinity, ...node.children.map(pageOf));
    const digitsOf = (section) => (/^\d+(\.\d+)*$/.test(section) ? section.split('.').map(Number) : null);
    const byNumber = (a, b) => {
      const x = digitsOf(a.section);
      const y = digitsOf(b.section);
      // Узлы без номера («Общие требования») — первыми.
      if (!x || !y) return Number(Boolean(x)) - Number(Boolean(y)) || a.section.localeCompare(b.section);
      return x.reduce((diff, value, i) => diff || value - (y[i] ?? 0), 0) || y.length - x.length;
    };
    const toNode = (node, num, title) => ({
      key: node.key,
      num,
      title,
      page: pageOf(node),
      children: node.children.sort(byNumber).map((child) => toNode(child, /^\d/.test(child.section) ? child.section : '', titleOf(child))),
    });
    return revision.parts.map((part) => {
      const { short, topic } = splitPartName(part);
      return toNode(nodeOf(part.id, ''), short, topic);
    });
  })();

  return {
    n: revision.n,
    parts: revision.parts.map((part) => ({ id: part.id, name: part.name, ...splitPartName(part) })),
    outline,
    records,
    orig: { blocks: orig.blocks, keys: orig.keys },
    approvals: { note: approvalsFile.note ?? '', items: approvalItems },
    facts: { missing: missingFacts, unknown: unknownFacts, bad: badVerdicts },
  };
}

// Ревизии встраиваются в порядке манифеста: от ранней к поздней; последняя — текущая.
const revisions = manifest.map((item) => buildRevision(loadRevision(item.n)));
const current = revisions.at(-1);
const { records, outline, approvals } = current;
const countNodes = (list) => list.reduce((sum, node) => sum + 1 + countNodes(node.children), 0);

const template = readFileSync(TEMPLATE, 'utf8');
if (!template.includes(MARKER)) {
  fail(`В src/index.html нет маркера ${MARKER}.`);
}
const payload = { tzRevisions: manifest, revisions, buildings };
const json = JSON.stringify(payload).replace(/</g, '\\u003c');
writeFileSync(OUTPUT, template.replace(MARKER, () => `const DATA = ${json};`));

const plural = (n, one, few, many) => {
  const m10 = n % 10;
  const m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
};
const byDemo = records.filter((r) => r.demo).reduce((acc, r) => ({ ...acc, [r.demo.verdict]: (acc[r.demo.verdict] ?? 0) + 1 }), {});
console.log(`Реестр: ${records.length} записей; демо-результаты: ${records.filter((r) => r.demo).length} (соответствует ${byDemo.pass ?? 0}, отклонений ${byDemo.fail ?? 0}, неприменимо ${byDemo.na ?? 0})`);
console.log(`Без результата из классов A–C: ${current.facts.missing}; лишних id в результатах: ${current.facts.unknown}; неверных вердиктов: ${current.facts.bad}`);
console.log(`Оглавление: ${countNodes(outline)} узлов — ${outline.length} частей и ${countNodes(outline) - outline.length} пунктов`);
console.log(`Согласования: ${approvals.items.length} пунктов; без записей в реестре: ${approvals.items.filter((item) => !item.count).map((item) => item.n).join(', ') || 'нет'}`);
const latest = manifest.at(-1);
const withRev = records.filter((record) => record.rev === latest.n).length;
console.log(`Ревизии ТЗ: ${manifest.length}; текущая — ревизия ${latest.n} от ${latest.date}, ${latest.pages} ${plural(latest.pages, 'страница', 'страницы', 'страниц')}; записи с rev ${latest.n}: ${withRev}`);
// Итог по единственному дому файла: состав комплекта и обеспеченность машинными проверками.
const house = buildings[0].houses[0];
const houseDomains = new Set(house.sections.filter((section) => section.domain).map((section) => section.domain));
const machineRecords = records.filter((record) => ['A', 'B', 'C'].includes(record.cls));
const providedChecks = machineRecords.filter((record) => houseDomains.has(record.domain)).length;
const houseFiles = house.sections.reduce((sum, section) => sum + section.files.length, 0);
const houseSheets = house.sections.reduce((sum, section) => sum + section.files.reduce((pages, file) => pages + file.sheets, 0), 0);
console.log(`${buildings[0].name} → ${house.name} — ${house.sections.length} ${plural(house.sections.length, 'раздел', 'раздела', 'разделов')}, ${houseFiles} ${plural(houseFiles, 'файл', 'файла', 'файлов')}, ${houseSheets} ${plural(houseSheets, 'страница', 'страницы', 'страниц')}; обеспечено ${providedChecks} машинных проверок из ${machineRecords.length}, без комплектов ${machineRecords.length - providedChecks}`);
console.log(`Собрано: ${OUTPUT} (${(readFileSync(OUTPUT).length / 1024).toFixed(0)} КБ)`);
````

## Приложение К. `tz-demo/tools/carry-records.mjs`

````js
#!/usr/bin/env node
// Переносит записи реестра предыдущей ревизии в текст новой ревизии без участия человека: цитата каждой записи
// ищется в новом тексте; найденная в том же пункте уходит в разметку новой ревизии как «без изменений», найденная
// только в другом пункте — как «перенесено»; остальные перечисляются для разбора расхождений (review-changes.mjs).
//   node tz-demo/tools/carry-records.mjs <прежняя ревизия> <новая ревизия>
// Результат: data/revisions/<новая>/raw/part-00.json — перенесённые записи с прежними id и разметкой.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { carryRecords, loadRevision, loadSource, readRegistry } from './lib.mjs';

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const [from, to] = process.argv.slice(2);
if (!/^\d+$/.test(from ?? '') || !/^\d+$/.test(to ?? '')) fail('Использование: carry-records.mjs <прежняя ревизия> <новая ревизия>');
const prevRevision = loadRevision(Number(from));
const nextRevision = loadRevision(Number(to));
if (nextRevision.n <= prevRevision.n) fail(`Ревизия ${nextRevision.n} не новее ревизии ${prevRevision.n}`);
const prevRecords = readRegistry(prevRevision);
if (!prevRecords) fail(`Нет реестра ревизии ${prevRevision.n} — сначала соберите его: node tz-demo/tools/build-registry.mjs ${prevRevision.n}`);
const outputPath = resolve(nextRevision.dir, 'raw', 'part-00.json');
if (existsSync(outputPath)) fail(`${outputPath} уже есть. Перенос записывается один раз; правки новой ревизии вносятся в другие файлы part-*.json, повторный перенос — после удаления этого файла`);

const { carried, review } = carryRecords({
  prevRecords,
  prevSource: loadSource(prevRevision),
  prevRevision,
  nextSource: loadSource(nextRevision),
});
mkdirSync(resolve(nextRevision.dir, 'raw'), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify(carried.map((item) => item.record), null, 1)}\n`);
const same = carried.filter((item) => item.change === 'same').length;
console.log(`Перенос из ревизии ${prevRevision.n} в ревизию ${nextRevision.n}: без изменений ${same}; перенесено ${carried.length - same}; на разбор расхождений ${review.length}`);
console.log(`Записано: ${outputPath}`);
````

## Приложение Л. `tz-demo/tools/review-changes.mjs`

````js
#!/usr/bin/env node
// Разбор расхождений новой ревизии ТЗ: страница, где по каждому пункту, в котором найдены не все цитаты прежнего
// реестра, прежние цитаты стоят рядом с новым текстом пункта. Для каждой цитаты — ближайшие строки нового текста
// и готовая запись разметки со связью (id): инженер выверяет цитату изменённой формулировки и переносит запись
// в свой файл part-*.json новой ревизии; новые требования размечает записями без id.
//   node tz-demo/tools/review-changes.mjs <прежняя ревизия> <новая ревизия> <страница.html>
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { carryRecords, loadRevision, loadSource, readRegistry, suggestLines } from './lib.mjs';

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const [from, to, output] = process.argv.slice(2);
if (!/^\d+$/.test(from ?? '') || !/^\d+$/.test(to ?? '') || !output) fail('Использование: review-changes.mjs <прежняя ревизия> <новая ревизия> <страница.html>');
const prevRevision = loadRevision(Number(from));
const nextRevision = loadRevision(Number(to));
if (nextRevision.n <= prevRevision.n) fail(`Ревизия ${nextRevision.n} не новее ревизии ${prevRevision.n}`);
const prevRecords = readRegistry(prevRevision);
if (!prevRecords) fail(`Нет реестра ревизии ${prevRevision.n} — сначала соберите его: node tz-demo/tools/build-registry.mjs ${prevRevision.n}`);
const nextSource = loadSource(nextRevision);
const { review } = carryRecords({ prevRecords, prevSource: loadSource(prevRevision), prevRevision, nextSource });

const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
// Строки нового текста пункта; пункта нет в новом тексте — строки части.
const rowsOf = (item) => {
  const range = nextSource.itemLines(item) ?? nextSource.partLines(item.part);
  return nextSource.lines.slice(range.first - 1, range.last).map((text, i) => ({ line: range.first + i, text }));
};
const partName = (id) => nextRevision.parts.find((part) => part.id === id)?.name ?? prevRevision.parts.find((part) => part.id === id)?.name ?? id;
const itemLabel = (item) => (item.section ? `п. ${item.section}` : 'вступление главы');
// Запись разметки с прежней разметкой и связью: id остаётся прежним, цитату заменяет инженер.
const rawRecord = (record, quote) => JSON.stringify({
  id: record.id, section: record.section, domain: record.domain, cls: record.cls, severity: record.severity,
  approval: record.approval, short: record.short, rule: record.rule, quote,
}, null, 1);

// Пункты разбора — в порядке прежнего реестра.
const groups = new Map();
for (const entry of review) {
  const key = `${entry.item.part}|${entry.item.section}`;
  const group = groups.get(key) ?? { item: entry.item, entries: [] };
  group.entries.push(entry);
  groups.set(key, group);
}
let suggested = 0;
const sections = [...groups.values()].map(({ item, entries }) => {
  const rows = rowsOf(item);
  const missing = nextSource.itemLines(item) === null;
  const articles = entries.map(({ record, found }) => {
    const suggestions = suggestLines(record.quote, rows);
    if (suggestions.length) suggested += 1;
    return `<article>
      <div class="head"><code>${esc(record.id)}</code> · класс ${esc(record.cls)} · ${esc(record.domain)} · стр. ${record.page}</div>
      <p class="quote">«${esc(record.quote)}»</p>
      ${found.length ? `<p class="note">Цитата найдена в других пунктах (${found.map(itemLabel).join(', ')}) — уточните, куда относится запись.</p>` : ''}
      <h4>Ближайшие строки нового текста</h4>
      ${suggestions.length
        ? `<ol>${suggestions.map((row) => `<li><b>${Math.round(row.score * 100)} %</b> · стр. текста ${row.line}: ${esc(row.text)}</li>`).join('')}</ol>`
        : '<p class="note">Похожих строк нет — требование исключено или переписано целиком.</p>'}
      <h4>Запись для разметки — выверьте цитату</h4>
<pre>${esc(rawRecord(record, suggestions[0]?.text ?? record.quote))}</pre>
    </article>`;
  }).join('\n');
  return `<section>
    <h2>${esc(partName(item.part))} · ${itemLabel(item)}</h2>
    ${missing ? '<p class="note">Пункта нет в новом тексте — показан текст части.</p>' : ''}
    <div class="columns">
      <div><h3>Прежние записи — ${entries.length}</h3>${articles}</div>
      <div><h3>Новый текст ${missing ? 'части' : 'пункта'}</h3>
<pre class="text">${rows.map((row) => `${String(row.line).padStart(5)}  ${esc(row.text)}`).join('\n')}</pre></div>
    </div>
  </section>`;
}).join('\n');
const outputPath = resolve(output);
mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>Разбор расхождений — ревизия ${prevRevision.n} → ревизия ${nextRevision.n}</title>
<style>
body { margin: 24px; font: 15px/1.5 "Segoe UI", Roboto, Arial, sans-serif; color: #0f1b2d; background: #f4f6f9; }
h1 { font-size: 22px; } h2 { margin-top: 32px; font-size: 19px; } h3 { font-size: 16px; } h4 { margin: 12px 0 4px; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; color: #66768c; }
section { background: #fff; border: 1px solid #dfe5ec; border-radius: 10px; padding: 16px 24px; margin-top: 16px; }
.columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 24px; }
article { border-top: 1px solid #dfe5ec; padding-top: 8px; margin-top: 8px; }
.head { color: #66768c; } .quote { font-weight: 600; } .note { font-size: 13px; color: #66768c; } li { margin-bottom: 4px; }
pre { margin: 0; padding: 12px; border-radius: 6px; background: #f4f6f9; font: 13px/1.55 Consolas, Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
</head>
<body>
<h1>Разбор расхождений: ревизия ${prevRevision.n} → ревизия ${nextRevision.n}</h1>
<p>Записей на разбор — ${review.length}, пунктов — ${groups.size}; связь предложена для ${suggested}. Запись с прежним id вносится в файл part-*.json новой ревизии с выверенной цитатой; требование, которого в ТЗ больше нет, не вносится.</p>
${sections}
</body>
</html>
`);
console.log(`Разбор расхождений ревизия ${prevRevision.n} → ревизия ${nextRevision.n}: записей ${review.length} в пунктах ${groups.size}; со сходством не ниже 0,5 — ${suggested}`);
console.log(`Страница: ${outputPath}`);
````

## Приложение М. `tz-demo/tools/revision-report.mjs`

````js
#!/usr/bin/env node
// Отчёт об изменениях между реестрами двух ревизий ТЗ: число записей по видам изменений, частям ТЗ, разделам
// проекта и классам; списки перенесённых, изменённых, добавленных и исключённых записей. Отчёт не строится,
// если идентификатор новой ревизии повторяется или не назван прежней записью и номером новой ревизии.
//   node tz-demo/tools/revision-report.mjs <прежняя ревизия> <новая ревизия>
import { CHANGES, diffRevisions, loadRevision, readRegistry } from './lib.mjs';

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const [from, to] = process.argv.slice(2);
if (!/^\d+$/.test(from ?? '') || !/^\d+$/.test(to ?? '')) fail('Использование: revision-report.mjs <прежняя ревизия> <новая ревизия>');
const prevRevision = loadRevision(Number(from));
const nextRevision = loadRevision(Number(to));
if (nextRevision.n <= prevRevision.n) fail(`Ревизия ${nextRevision.n} не новее ревизии ${prevRevision.n}`);
const prevRecords = readRegistry(prevRevision);
const nextRecords = readRegistry(nextRevision);
for (const [revision, records] of [[prevRevision, prevRecords], [nextRevision, nextRecords]]) {
  if (!records) fail(`Нет реестра ревизии ${revision.n} — сначала соберите его: node tz-demo/tools/build-registry.mjs ${revision.n}`);
}
const repeated = nextRecords.map((record) => record.id).filter((id, i, all) => all.indexOf(id) !== i);
if (repeated.length) fail(`Ревизия ${nextRevision.n}: идентификатор повторяется: ${[...new Set(repeated)].join(', ')}`);
const foreign = nextRecords.find((record) => !prevRecords.some((prev) => prev.id === record.id) && !record.id.startsWith(`ТЗ${nextRevision.n}-`));
if (foreign) fail(`Ревизия ${nextRevision.n}: запись ${foreign.id} — не прежняя запись и не номер новой ревизии`);

const rows = diffRevisions(prevRecords, nextRecords, nextRevision.n);
const LABEL = { same: 'без изменений', moved: 'перенесено', changed: 'изменено', added: 'добавлено', removed: 'исключено' };
const LIST = { moved: 'Перенесены', changed: 'Изменены', added: 'Добавлены', removed: 'Исключены' };
const empty = () => Object.fromEntries(CHANGES.map((change) => [change, 0]));
// Число записей каждого вида изменения по группам: запись берётся в новой ревизии, исключённая — в прежней.
const tally = (keyOf) => {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row.next ?? row.prev);
    const counts = groups.get(key) ?? empty();
    counts[row.change] += 1;
    groups.set(key, counts);
  }
  return groups;
};
const line = (counts) => CHANGES.map((change) => `${LABEL[change]} ${counts[change]}`).join(' · ');
const partName = (id) => nextRevision.parts.find((part) => part.id === id)?.name ?? prevRevision.parts.find((part) => part.id === id)?.name ?? id;
const place = (record) => `п. ${record.section}, стр. ${record.page}`;

console.log(`Изменения ревизия ${prevRevision.n} → ревизия ${nextRevision.n}: записей ${prevRecords.length} → ${nextRecords.length}`);
console.log(`  ${line(tally(() => 'все').get('все'))}`);
console.log('По частям ТЗ:');
for (const [id, counts] of tally((record) => record.part)) console.log(`  ${partName(id)} (${id}): ${line(counts)}`);
console.log('По разделам проекта:');
for (const [domain, counts] of tally((record) => record.domain)) console.log(`  ${domain}: ${line(counts)}`);
console.log('По классам:');
for (const [cls, counts] of [...tally((record) => record.cls)].sort(([a], [b]) => a.localeCompare(b))) console.log(`  ${cls}: ${line(counts)}`);
for (const change of ['moved', 'changed', 'added', 'removed']) {
  const list = rows.filter((row) => row.change === change);
  console.log(`${LIST[change]} (${list.length}):`);
  for (const { prev, next } of list) {
    if (change === 'moved') console.log(`  ${prev.id}: ${place(prev)} → ${place(next)} · «${next.short}»`);
    else if (change === 'changed') console.log(`  ${next.id}: ${place(next)} · «${prev.quote}» → «${next.quote}»`);
    else if (change === 'added') console.log(`  ${next.id}: ${place(next)} · класс ${next.cls} · «${next.short}»`);
    else console.log(`  ${prev.id}: ${place(prev)} · «${prev.short}»`);
  }
}
````

## Приложение Н. `$SCRATCH/make-test-edit.mjs`

````js
#!/usr/bin/env node
// Тестовая правка текста ТЗ для сквозной проверки учёта ревизий: копия текста ревизии 5 с десятью правками — три
// изменённые формулировки (один знак), два перенесённых требования, одно исключённое, одно разделённое на два
// и три добавленных. Число строк текста не меняется, поэтому конфигурация ревизии 6 отличается от ревизии 5
// только путём к тексту. Работает в копии репозитория; файлы репозитория не меняются.
//   node make-test-edit.mjs <корень копии> prepare   — текст ревизии 6, её конфигурация, запись манифеста, сценарий
//   node make-test-edit.mjs <корень копии> markup    — разметка инженера: изменённые и новые записи ревизии 6
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [root, mode] = process.argv.slice(2);
if (!root || !['prepare', 'markup'].includes(mode)) {
  console.error('Использование: make-test-edit.mjs <корень копии> prepare|markup');
  process.exit(2);
}
const lib = await import(pathToFileURL(resolve(root, 'tz-demo', 'tools', 'lib.mjs')).href);
const DATA = resolve(root, 'tz-demo', 'data');
const DIR = resolve(DATA, 'revisions', '6');
const TEXT = 'NW_documents_raw/TZ/tz_full_text_rev6.txt';
const COLUMN = 19;
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const writeJson = (path, value) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 1)}\n`);
};
const scenarioPath = resolve(DIR, 'scenario.json');

if (mode === 'prepare') {
  const revision = lib.loadRevision(5);
  const source = lib.loadSource(revision);
  const records = lib.readRegistry(revision);
  const { body } = revision.config;
  const lines = source.lines.slice();
  const norm = lib.normalize;
  // Нормализованная строка с позициями исходных символов — как подсветка цитаты в странице.
  const normMap = (text) => {
    const chars = [];
    const at = [];
    for (let i = 0; i < text.length; i += 1) {
      const raw = text[i];
      if (/[\s\u00ad\ufeff]/.test(raw)) continue;
      let ch = raw.toLowerCase();
      if (ch === 'ё') ch = 'е';
      else if (/[\u2010-\u2015\u2212]/.test(ch)) ch = '-';
      else if (/["\u201c\u201d\u201e\u00ab\u00bb]/.test(ch)) ch = '"';
      chars.push(ch);
      at.push(i);
    }
    return { text: chars.join(''), at };
  };
  // Число размещённых цитат, опирающихся на строку. Править можно строку, на которой лежит ровно одна цитата
  // и лежит она целиком, — тогда правка не задевает соседние и многострочные цитаты.
  const touched = new Map();
  const single = [];
  for (const record of records) {
    const line = lib.placeQuote(revision, source, record.section, record.quote).line;
    const needle = norm(record.quote);
    let acc = '';
    let end = line;
    for (let n = line; n <= body.last; n += 1) {
      acc += norm(lines[n - 1]);
      if (acc.includes(needle)) {
        end = n;
        break;
      }
    }
    for (let n = line; n <= end; n += 1) touched.set(n, (touched.get(n) ?? 0) + 1);
    if (line === end && source.locateAll(record.quote).length === 1 && lines[line - 1].slice(0, COLUMN).trim() === '') single.push({ record, line });
  }
  const own = single.filter(({ line }) => touched.get(line) === 1);
  const blank = (n) => lines[n - 1].slice(0, COLUMN).trim() === '';
  // Свободная строка — текст правой колонки без цитат записей внутри пункта с номером.
  const free = [];
  for (let n = body.first; n <= body.last; n += 1) {
    const item = source.itemOf(n);
    if (touched.has(n) || !blank(n) || lines[n - 1].slice(COLUMN).trim().length < 15 || !item.section) continue;
    if (['R4', 'R5'].includes(item.part)) continue;
    free.push(n);
  }
  const [c1, c2, c3, m1, m2, r1, s1] = own;
  const used = new Set([c1, c2, c3, m1, m2, r1, s1].map((item) => item.line));
  const takeFree = (prefer) => {
    const line = free.find((n) => !used.has(n) && prefer(n));
    if (!line) throw new Error('В тексте не хватило свободных строк для тестовой правки');
    used.add(line);
    return line;
  };
  const prefix = (n) => lines[n - 1].slice(0, COLUMN);
  const setRight = (n, text) => {
    lines[n - 1] = `${prefix(n)}${text}`;
  };

  // Изменённая формулировка: в цитате с цифрой последняя цифра меняется на следующую — расхождение на один знак;
  // в цитате без цифр перед последним словом вставляется слово, чтобы прежняя цитата не читалась дословно.
  const reword = (quote) => {
    if (/\d/.test(quote)) return quote.replace(/\d(?=[^\d]*$)/, (digit) => String((Number(digit) + 1) % 10));
    const words = quote.split(/\s+/);
    words.splice(words.length - 1, 0, '(уточнено)');
    return words.join(' ');
  };
  const changed = [c1, c2, c3].map(({ record, line }) => {
    const newQuote = reword(record.quote);
    const { text, at } = normMap(lines[line - 1]);
    const start = text.indexOf(norm(record.quote));
    const from = at[start];
    const to = at[start + norm(record.quote).length - 1] + 1;
    lines[line - 1] = `${lines[line - 1].slice(0, from)}${newQuote}${lines[line - 1].slice(to)}`;
    return { id: record.id, section: record.section, quote: record.quote, newQuote };
  });

  // Перенесённое требование: строка цитаты меняется местами со свободной строкой другого пункта.
  const moved = [m1, m2].map(({ record, line }) => {
    const home = source.itemOf(line);
    const target = takeFree((n) => !source.sameItem(source.itemOf(n), home));
    [lines[line - 1], lines[target - 1]] = [lines[target - 1], lines[line - 1]];
    return { id: record.id, from: { part: record.part, section: record.section, page: record.page }, to: { ...source.itemOf(target), page: source.pageOf(target) } };
  });

  // Исключённое требование: строка с цитатой получает посторонний текст.
  setRight(r1.line, 'Требование исключено в тестовой правке ревизии 6.');
  const removed = { id: r1.record.id, part: r1.record.part, section: r1.record.section, page: r1.record.page, quote: r1.record.quote };

  // Разделённое требование: цитата делится на две записи — по одной в строке исходной цитаты и свободной строке.
  const words = s1.record.quote.split(/\s+/);
  const cut = Math.max(1, Math.floor(words.length / 2));
  const first = `${words.slice(0, cut).join(' ').replace(/[,;:]$/, '')}.`;
  const second = `${words.slice(cut).join(' ')}${/[.!?:]$/.test(s1.record.quote) ? '' : '.'}`;
  const secondLine = takeFree((n) => source.partOf(n) === s1.record.part);
  setRight(s1.line, first);
  setRight(secondLine, second);
  const split = {
    id: s1.record.id,
    part: s1.record.part,
    section: s1.record.section,
    secondSection: source.itemOf(secondLine).section,
    page: s1.record.page,
    quote: s1.record.quote,
    quotes: [{ quote: first }, { quote: second }],
  };

  // Добавленные требования: новые формулировки в свободных строках.
  const added = ['АР', 'ОВ', 'ВК'].map((domain, i) => {
    const line = takeFree(() => true);
    const quote = `Новая ревизия ТЗ: требование добавлено для проверки учёта изменений под номером ${i + 1}.`;
    setRight(line, quote);
    return { item: source.itemOf(line), page: source.pageOf(line), domain, quote };
  });

  writeFileSync(resolve(root, TEXT), lines.join('\n'));
  writeJson(resolve(DIR, 'config.json'), { ...readJson(resolve(DATA, 'revisions', '5', 'config.json')), text: TEXT });
  const manifestPath = resolve(DATA, 'tz-revisions.json');
  const manifest = readJson(manifestPath);
  if (!manifest.some((item) => item.n === 6)) {
    manifest.push({ n: 6, name: 'ТЗ по жилым домам', date: '27.11.2026', pages: 292, firstTextPage: 6, textPages: 47, appendices: 38 });
    writeJson(manifestPath, manifest);
  }
  writeJson(scenarioPath, { changed, moved, removed, split, added });
  console.log(`Тестовая правка: изменено ${changed.map((item) => item.id).join(', ')}; перенесено ${moved.map((item) => `${item.id} → п. ${item.to.section}`).join(', ')}; исключено ${removed.id}; разделено ${split.id}; добавлено ${added.length}`);
  console.log(`Ожидается в отчёте: без изменений ${records.length - 7} · перенесено 2 · изменено 3 · добавлено 5 · исключено 2`);
} else {
  const scenario = readJson(scenarioPath);
  const prev = new Map(lib.readRegistry(lib.loadRevision(5)).map((record) => [record.id, record]));
  const fields = (record) => ({ section: record.section, domain: record.domain, cls: record.cls, severity: record.severity, approval: record.approval, short: record.short, rule: record.rule });
  // Изменённая формулировка связывается с прежней записью полями id; новые требования записываются без id.
  const reworded = scenario.changed.map(({ id, newQuote }) => ({ id, ...fields({ ...prev.get(id), quote: newQuote }), quote: newQuote }));
  const source = prev.get(scenario.split.id);
  const fresh = [
    ...scenario.added.map(({ item, domain, quote }) => ({ section: item.section, domain, cls: 'B', severity: 'recommended', approval: false, short: 'Требование добавлено в ревизии 6', rule: 'в составе проекта есть(требование добавлено)', quote })),
    ...scenario.split.quotes.map(({ quote }, i) => ({ section: i ? scenario.split.secondSection : scenario.split.section, domain: source.domain, cls: source.cls, severity: source.severity, approval: source.approval, short: 'Часть разделённого требования', rule: 'есть(часть требования)', quote })),
  ];
  writeJson(resolve(DIR, 'raw', 'part-91.json'), [...reworded, ...fresh]);
  console.log(`Разметка ревизии 6: изменённых записей ${reworded.length}, новых ${fresh.length} → ${resolve(DIR, 'raw', 'part-91.json')}`);
}
````

## Приложение О. `$SCRATCH/check-revisions.mjs`

````js
#!/usr/bin/env node
// Проверка смены ревизии ТЗ на странице демо, собранной в копии с двумя ревизиями (тестовая правка 10 пунктов):
// ведёт безголовый Chrome по сценариям и выходит с кодом 1, если хоть одно ожидание не выполнено.
// Использование: node check-revisions.mjs <chrome.exe> <страница.html> <папка снимков> <папка data копии>
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [chrome, page, shotDir, dataDir] = process.argv.slice(2);
if (!chrome || !page || !shotDir || !dataDir) {
  console.error('Использование: node check-revisions.mjs <chrome.exe> <страница.html> <папка снимков> <папка data копии>');
  process.exit(2);
}
// Ожидаемые числа ревизии — по данным копии: реестру, демо-результатам и комплектам дома.
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const expectedOf = (n) => {
  const records = readJson(resolve(dataDir, 'revisions', String(n), 'registry.json'));
  const facts = new Map(readJson(resolve(dataDir, 'revisions', String(n), 'demo-facts.json')).map((fact) => [fact.id, fact]));
  const house = readJson(resolve(dataDir, 'buildings.json'))[0].houses[0];
  const provided = new Set(house.sections.map((section) => section.domain).filter(Boolean));
  const machine = records.filter((record) => ['A', 'B', 'C'].includes(record.cls));
  const checked = machine.filter((record) => provided.has(record.domain));
  const count = (verdict) => checked.filter((record) => facts.get(record.id)?.verdict === verdict).length;
  return {
    total: records.length,
    tiles: [checked.length, count('pass'), count('fail'), count('na'), machine.length - checked.length, records.filter((record) => ['D', 'E'].includes(record.cls)).length].map(String),
  };
};

const url = pathToFileURL(resolve(page)).href;
const port = 9920 + Math.floor(Math.random() * 80);
mkdirSync(shotDir, { recursive: true });
const browser = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${port}`, `--user-data-dir=${resolve(shotDir, '.profile')}`, 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function pageTarget() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const target = targets.find((item) => item.type === 'page');
      if (target) return target;
    } catch (error) {
      if (attempt === 79) throw new Error(`браузер не открыл порт отладки: ${error.message}`);
    }
    await sleep(250);
  }
  throw new Error('браузер не открыл страницу');
}

const ws = new WebSocket((await pageTarget()).webSocketDebuggerUrl);
await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = () => fail(new Error('нет соединения с браузером')); });
let seq = 0;
const pending = new Map();
ws.onmessage = (event) => {
  const message = JSON.parse(event.data);
  pending.get(message.id)?.(message);
  pending.delete(message.id);
};
ws.onclose = () => {
  for (const done of pending.values()) done({ error: { message: 'соединение закрыто' } });
  pending.clear();
};
const send = (method, params = {}) => new Promise((ok, fail) => {
  const id = ++seq;
  pending.set(id, (message) => (message.error ? fail(new Error(message.error.message)) : ok(message.result)));
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  try {
    return (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
  } catch {
    return undefined; // контекст выполнения заменяется, пока идёт навигация
  }
};
const waitFor = async (expression, timeout = 15000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await evaluate(expression)) return true;
    await sleep(100);
  }
  return false;
};

/* ---------- Проверки ---------- */
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? '  порядок ' : '  НАРУШЕНО'}  ${name}${!ok && detail ? ` — ${detail}` : ''}`);
};
const equal = (name, actual, expected) => check(name, JSON.stringify(actual) === JSON.stringify(expected), `получено ${JSON.stringify(actual)}, ожидалось ${JSON.stringify(expected)}`);

const PAGE = {
  open: async (width, height, hash, reducedMotion = true) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: reducedMotion ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : [] });
    return send('Page.navigate', { url: `${url}?v=${hash}-${width}x${height}${hash ? '#' + hash : ''}` });
  },
  click: (selector) => evaluate(`(() => { const node = document.querySelector('${selector}'); if (!node) return 'нет: ${selector}'; node.click(); return true; })()`),
  text: (selector) => evaluate(`document.querySelector('${selector}')?.textContent.trim() ?? null`),
  all: (selector) => evaluate(`[...document.querySelectorAll('${selector}')].map((node) => node.textContent.trim())`),
  screen: () => evaluate(`document.querySelector('.screen.active')?.dataset.screen ?? null`),
  go: async (screen) => {
    await PAGE.click(`.step[data-go="${screen}"]`);
    await waitFor(`document.querySelector('.screen.active')?.dataset.screen === '${screen}'`);
  },
  shot: async (name) => {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(resolve(shotDir, `${name}.png`), Buffer.from(shot.data, 'base64'));
  },
  errors: () => evaluate(`window.__demoErrors?.length ?? 0`),
  // Смена ревизии списком «ТЗ» на «Обзоре»: index — позиция ревизии от ранней к поздней.
  pick: async (index) => {
    await PAGE.go('overview');
    await evaluate(`(() => { const select = document.querySelector('#tz-select'); select.value = '${index}'; select.dispatchEvent(new Event('change')); return true; })()`);
    await sleep(150);
  },
  idle: () => evaluate(`Boolean(document.querySelector('#run-status .run-idle'))`),
};

// Ревизии страницы — по списку «ТЗ»: одна (репозиторий) — только обход экранов; две (копия с тестовой правкой) —
// сценарии смены ревизии.
await PAGE.open(1536, 740, 'overview');
await waitFor(`document.readyState === 'complete' && document.querySelector('.screen.active')?.dataset.screen === 'overview'`);
const options = await PAGE.all('#tz-select option');
const numbers = options.map((label) => Number(/Ревизия (\d+)/.exec(label)[1]));
const dateOf = (n) => readJson(resolve(dataDir, 'tz-revisions.json')).find((item) => item.n === n).date;
const expected = Object.fromEntries(numbers.map((n) => [n, expectedOf(n)]));
equal('список «ТЗ»: ревизии от ранней к поздней', options, numbers.map((n) => `Ревизия ${n} от ${dateOf(n)}`));
if (numbers.length === 2) {
const [old, latest] = numbers;
// 1. Страница открывается на последней ревизии.
equal('по умолчанию выбрана последняя ревизия', await PAGE.text('#tz-select option:checked'), options[1]);
equal('надпись над заголовком — последняя ревизия', await PAGE.text('.overview .eyebrow'), `ТЗ по жилым домам · ревизия ${latest} от ${dateOf(latest)}`);
equal('КПИ: требований реестра 6', await PAGE.text('#kpis .kpi:nth-child(3) b'), String(expected[latest].total));
await PAGE.shot('overview-rev6');
await PAGE.go('registry');
equal('реестр 6: счётчик', await PAGE.text('#reg-count'), `Показано ${expected[latest].total} из ${expected[latest].total}`);
equal('реестр 6: строк', (await PAGE.all('#reg-list .reg-row')).length, expected[latest].total);
equal('поиск ТЗ6-0001 в ревизии 6: одна строка', await evaluate(`(() => { const input = document.querySelector('#reg-search'); input.value = 'ТЗ6-0001'; input.dispatchEvent(new Event('input')); return document.querySelectorAll('#reg-list .reg-row').length; })()`), 1);
check('реестр 6: оригинал записи ТЗ6-0001 открывается', await evaluate(`(() => { document.querySelector('#reg-list .reg-row')?.click(); document.querySelector('#reg-detail [data-action="show-original"]')?.click(); return document.querySelector('#orig-dialog')?.open === true && document.querySelector('#orig-text mark') !== null; })()`));
await evaluate(`document.querySelector('#orig-dialog')?.close()`);
check('реестр 6: __demoErrors пуст', (await PAGE.errors()) === 0, `ошибок ${await PAGE.errors()}`);
await PAGE.shot('registry-rev6');

// 2. Прогон по ревизии 6, затем смена ревизии: выборка, поиск и прогон сбрасываются.
await PAGE.go('checks');
await PAGE.click('.run-idle [data-action="run"]');
const done = await waitFor(`document.querySelectorAll('.summary-tile').length === 6`, 20000);
check('прогон ревизии 6 завершился сводкой', done);
equal('плитки прогона ревизии 6', await PAGE.all('.summary-tile b'), expected[latest].tiles);
await PAGE.pick(0);
equal('надпись над заголовком — прежняя ревизия', await PAGE.text('.overview .eyebrow'), `ТЗ по жилым домам · ревизия ${old} от ${dateOf(old)}`);
equal('КПИ: требований реестра 5', await PAGE.text('#kpis .kpi:nth-child(3) b'), String(expected[old].total));
equal('дашборд: прогон сброшен', await PAGE.text('#dash-panel .dash-state'), 'Прогон ещё не запускался');
equal('дашборд: машина до прогона', await PAGE.text('.dash-table tbody tr:nth-child(1) td:nth-child(3)'), 'выполнено 0; осталось 896: 614 готовы к проверке, 282 без комплектов');
await PAGE.shot('overview-rev5');
await PAGE.go('registry');
equal('реестр 5: счётчик', await PAGE.text('#reg-count'), `Показано ${expected[old].total} из ${expected[old].total}`);
equal('поиск сброшен', await evaluate(`document.querySelector('#reg-search').value`), '');
equal('поиск ТЗ6-0001 в ревизии 5: записей нет', await evaluate(`(() => { const input = document.querySelector('#reg-search'); input.value = 'ТЗ6-0001'; input.dispatchEvent(new Event('input')); return document.querySelector('#reg-list .empty-state b')?.textContent.trim() ?? null; })()`), 'По этим условиям записей нет');
await PAGE.click('#reg-list [data-action="reset-filters"]');
equal('сброс фильтров возвращает реестр целиком', await PAGE.text('#reg-count'), `Показано ${expected[old].total} из ${expected[old].total}`);
await PAGE.go('checks');
check('«Проверки» после смены ревизии: прогон не запускался', await PAGE.idle());
await PAGE.shot('checks-rev5');

// 3. Прогон идёт, ревизия меняется: кадры прогона останавливаются, экран показывает состояние до запуска.
await PAGE.open(1536, 740, 'overview', false);
await waitFor(`document.querySelector('.screen.active')?.dataset.screen === 'overview'`);
await PAGE.go('checks');
await PAGE.click('.run-idle [data-action="run"]');
await waitFor(`document.querySelector('#run-feed')`);
await PAGE.pick(1);
await PAGE.go('checks');
await sleep(1200);
check('прогон остановлен сменой ревизии: через 1,2 с экран до запуска', await PAGE.idle());
// Счётчик закрытого экрана обновляется при его открытии.
await PAGE.go('registry');
equal('прогон остановлен: реестр ревизии 6 открыт', await PAGE.text('#reg-count'), `Показано ${expected[latest].total} из ${expected[latest].total}`);
check('после остановки прогона __demoErrors пуст', (await PAGE.errors()) === 0, `ошибок ${await PAGE.errors()}`);
}

// 2. Обход семи экранов на каждой ревизии: документ не больше окна, __demoErrors пуст.
const SWEEP = () => evaluate(`(() => {
  const root = document.documentElement;
  const problems = [];
  if (root.scrollHeight > innerHeight + 1 || root.scrollWidth > innerWidth + 1) problems.push('документ ' + root.scrollWidth + 'x' + root.scrollHeight + ' больше окна');
  if ((window.__demoErrors?.length ?? 0) > 0) problems.push('__demoErrors: ' + window.__demoErrors.join('; '));
  return problems;
})()`);
for (const index of numbers.map((_, i) => i)) {
  for (const screen of ['overview', 'approach', 'registry', 'checks', 'trace', 'approvals', 'roadmap']) {
    await PAGE.open(1536, 740, screen);
    await waitFor(`document.querySelector('.screen.active')?.dataset.screen === '${screen}'`);
    await PAGE.pick(index);
    await PAGE.go(screen);
    const problems = await SWEEP();
    check(`ревизия ${numbers[index]}, экран ${screen}: документ в окне, ошибок нет`, !problems?.length, (problems ?? []).join('; '));
  }
}
check('финал: __demoErrors пуст', (await PAGE.errors()) === 0, `ошибок ${await PAGE.errors()}`);

const bad = results.filter((item) => !item.ok);
console.log(`Итог: нарушений ${bad.length} из ${results.length}`);
browser.kill();
process.exit(bad.length ? 1 : 0);
````

## Приложение П. `$SCRATCH/broken.mjs`

Запускается из `$SCRATCH/work`.

````js
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const run = (args) => { const r = spawnSync(process.execPath, args, { encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
const configPath = 'tz-demo/data/revisions/5/config.json';
const registry6 = 'tz-demo/data/revisions/6/registry.json';
const goodConfig = readFileSync(configPath, 'utf8');
const goodRegistry = readFileSync(registry6, 'utf8');
const cases = [
  ['body.first не больше tocLines', configPath, goodConfig, (c) => { c.body.first = 10; }, ['tz-demo/tools/build-registry.mjs', '5'], 'body.first должен быть больше tocLines'],
  ['from части меньше предыдущей', configPath, goodConfig, (c) => { c.parts[3].from = 100; }, ['tz-demo/tools/build-registry.mjs', '5'], 'parts[3]: from'],
  ['нет главы части', configPath, goodConfig, (c) => { delete c.chapter.R5; }, ['tz-demo/tools/build.mjs'], 'chapter: нет главы части «R5»'],
  ['ключ оглавления чужой части', configPath, goodConfig, (c) => { c.outlineTitles['R9|1.1'] = 'x'; }, ['tz-demo/tools/build.mjs'], 'outlineTitles: ключ «R9|1.1»'],
  ['нет текста ТЗ', configPath, goodConfig, (c) => { c.text = 'NW_documents_raw/TZ/нет-файла.txt'; }, ['tz-demo/tools/build-registry.mjs', '5'], 'нет текста ТЗ по пути'],
  ['intro — не строка', configPath, goodConfig, (c) => { c.parts[4].intro = 5; }, ['tz-demo/tools/build.mjs'], 'parts[4]: intro — не непустая строка'],
  ['диапазон страниц задан наоборот', configPath, goodConfig, (c) => { c.pageRanges[0].ranges = [[52, 51]]; }, ['tz-demo/tools/build.mjs'], 'pageRanges[0]: ranges'],
  ['идентификатор повторяется', registry6, goodRegistry, (r) => { r[1].id = r[0].id; }, ['tz-demo/tools/revision-report.mjs', '5', '6'], 'идентификатор повторяется: ТЗ5-0001'],
  ['запись с чужим идентификатором', registry6, goodRegistry, (r) => { r[10].id = 'ТЗ9-0001'; }, ['tz-demo/tools/revision-report.mjs', '5', '6'], 'запись ТЗ9-0001 — не прежняя запись'],
  ['rev вне манифеста', registry6, goodRegistry, (r) => { r[2].rev = 9; }, ['tz-demo/tools/build.mjs'], 'rev 9 — не номер ревизии из манифеста'],
  ['rev позже ревизии записи', registry6, goodRegistry, (r) => { r[2].rev = 5; r[2].quote = r[2].quote + ' изм'; }, ['tz-demo/tools/build.mjs'], null],
];
let bad = 0;
for (const [name, path, good, corrupt, args, needle] of cases) {
  const json = JSON.parse(good);
  corrupt(json);
  writeFileSync(path, JSON.stringify(json, null, 1) + '\n');
  const result = run(args);
  writeFileSync(path, good);
  const line = result.out.split('\n').find((item) => item.includes('Error') || /ревизи|Реестр|Собрано/.test(item)) ?? '';
  const ok = needle === null ? result.code === 0 : result.code === 1 && result.out.includes(needle);
  if (!ok) bad += 1;
  console.log(`${ok ? '  порядок ' : '  НАРУШЕНО'}  ${name} — код ${result.code}: ${line.replace(/^Error: /, '').slice(0, 140)}`);
}
writeFileSync(configPath, goodConfig);
writeFileSync(registry6, goodRegistry);
console.log(`Итог: нарушений ${bad} из ${cases.length}`);
````
