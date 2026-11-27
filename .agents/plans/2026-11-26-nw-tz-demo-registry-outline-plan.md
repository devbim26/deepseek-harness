# Оглавление ТЗ в реестре демо проверки ТЗ — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** экран «Реестр» демо выбирает требования по оглавлению ТЗ: дерево слева с полными названиями пунктов, клик выделяет узел, Ctrl+клик добавляет узлы к выбору.

**Architecture:** `tz-demo/tools/build.mjs` строит дерево оглавления из реестра и кладёт его в данные страницы (`DATA.outline`). Шаблон `tz-demo/src/index.html` рисует дерево, считает записи по узлам и заменяет фильтры «часть + пункт» набором выделенных узлов `state.filters.nodes`. Собранная страница получается пересборкой.

**Tech Stack:** Node.js 24+, HTML, CSS (grid, flex, медиазапросы), JavaScript без библиотек, Google Chrome (проверяющий скрипт управляет им по протоколу отладки).

## Global Constraints

- Спека: [2026-11-26-nw-tz-demo-registry-outline-design.md](2026-11-26-nw-tz-demo-registry-outline-design.md). При расхождении плана со спекой верна спека.
- Меняются только `tz-demo/tools/build.mjs`, `tz-demo/src/index.html` и пересобранный `tz-demo/NW-ТЗ-автопроверка.html`; собранная страница руками не правится.
- Правки вёрстки ([2026-11-26-nw-tz-demo-layout-fix-plan.md](2026-11-26-nw-tz-demo-layout-fix-plan.md)) вносятся в шаблон до этого изменения: строки сетки реестра и узкая раскладка построены на их CSS. Закоммичены они или нет — неважно.
- Коммит, индекс и push — только по отдельному указанию пользователя.
- Концы строк в обоих файлах — LF; каждый файл заканчивается ровно одним переводом строки.
- Проверяющий скрипт и сценарий внесения живут вне репозитория, в `$SCRATCH`, и в репозиторий не попадают.
- Все команды выполняются в Git Bash из корня репозитория `Harness`. `$SCRATCH` не сохраняется между вызовами оболочки: перед командами задач 1–5 задать `SCRATCH="$(cygpath -u "$TEMP")/nw-tz-outline"`.
- Числа в ожидаемых результатах получены на машине пользователя (Windows, шрифт Segoe UI). На другой машине может отличиться число строк панели фильтров и то, какие подписи обрезаны; состав проверок тот же.

## Файлы

| Файл | Роль |
|---|---|
| `tz-demo/tools/build.mjs` | Сборка страницы; правка — приложение А |
| `tz-demo/src/index.html` | Шаблон демо; правка — приложение Б, относительно шаблона с правками вёрстки |
| `tz-demo/NW-ТЗ-автопроверка.html` | Собранная страница |
| `$SCRATCH/check-outline.mjs` | Проверяющий скрипт — приложение В |
| `$SCRATCH/apply-to-repo.mjs` | Вносит готовые файлы, пересобирает и проверяет — приложение Г |

Проверка ведёт безголовый Chrome по сценариям таблицы приёмки спеки и выходит с кодом 1 при любом нарушении — 79 проверок.

| Группа | Что проверяет |
|---|---|
| Сценарии (1536×740) | выбор узлов и Ctrl+клик, счётчики, поиск, входы с «Трассировки», «Согласований» и «Обзора», клавиатура, длинные названия |
| Раскладки (1536×740, 1920×950, 1280×650, 1536×430, 1024×740, 1024×950) | критерии проекта вёрстки на «Реестре», ширина оглавления, узкое окно и панель поверх списка |

Критерии проекта вёрстки в проверке усилены двумя условиями, которых нет в его собственном скрипте: на обычных размерах экран «Реестр» не прокручивается (в низком и узком окне прокрутка допустима не больше 250 px), а список прокручивается внутри панели. Без них проверка пропускает экран, растянутый на высоту всех 1063 строк, — так бывает, если строкам сетки задать минимум «по содержимому».

## Состояние

**27.11.2026 — внесено в репозиторий задачей 5.** По решению пользователя обе работы по этой странице выполнены в одной сессии и в рекомендуемом порядке: сначала вёрстка по её плану, затем оглавление. Итоговая страница: проверка оглавления — 79 из 79, проверка вёрстки — 42 из 42 состояния; повторный запуск сценария внесения ничего не меняет. Внесено двумя коммитами раздельно: вёрстка по её плану, затем оглавление.

**26.11.2026 — исполнено во временной копии `%TEMP%\nw-tz-outline`:** готовые `tz-demo/tools/build.mjs` и `tz-demo/src/index.html`, приложения А–Г отдельными файлами, снимки в `shots-final/`. Задачи 1–4 выполнены в копии с внесёнными туда правками вёрстки; файлы копии совпали с внесёнными в репозиторий байт в байт.

---

### Task 1: Проверяющий скрипт (красный на текущей странице)

**Files:**
- Create: `$SCRATCH/check-outline.mjs` (приложение В)
- Read: `tz-demo/NW-ТЗ-автопроверка.html`

**Interfaces:**
- Consumes: собранная страница, путь к `chrome.exe`, папка снимков, `tz-demo/data/registry.json`.
- Produces: код выхода `0` — нарушений нет, `1` — есть нарушения или сбой скрипта, `2` — неверные аргументы; снимки `<состояние>-<ШxВ>.png` в папке снимков. Задачи 4 и 5 запускают скрипт после пересборки.

- [ ] **Step 1: Создать папку**

```bash
SCRATCH="$(cygpath -u "$TEMP")/nw-tz-outline"
mkdir -p "$SCRATCH"
```

- [ ] **Step 2: Записать приложение В в `$SCRATCH/check-outline.mjs`**

- [ ] **Step 3: Запустить проверку и убедиться, что она красная**

```bash
node "$SCRATCH/check-outline.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots-before" tz-demo/data/registry.json > "$SCRATCH/before.log" 2>&1; echo "exit code: $?"; tail -1 "$SCRATCH/before.log"
```

Expected: `exit code: 1` и `Итог: нарушений 38 из 46`. Дерева оглавления на странице нет, поэтому сценарии останавливаются на первом обращении к нему.

---

### Task 2: Дерево оглавления в сборке

**Files:**
- Modify: `tz-demo/tools/build.mjs` (приложение А)

**Interfaces:**
- Consumes: `data/registry.json`, `data/approvals.json`.
- Produces: `DATA.outline` — массив из восьми узлов `{ key, num, title, page, children }`; `DATA.parts[].short` («Глава 3») и `DATA.parts[].topic` («Инженерные системы»). Задача 3 рисует дерево по этим полям. Сборка не читает ничего, кроме `data/*.json`, — как и раньше.

- [ ] **Step 1: Убедиться, что сборка воспроизводит текущую страницу**

```bash
node tz-demo/tools/build.mjs
git status --short -- "tz-demo/NW-ТЗ-автопроверка.html"
```

Expected: статус строки страницы такой же, как до команды: пересборка сама по себе страницу не меняет. Если шаблон с правками вёрстки ещё не пересобирался, страница изменится один раз — это правки вёрстки, не это изменение.

- [ ] **Step 2: Внести приложение А**

```bash
git -c core.autocrlf=false apply --check "$SCRATCH/diff/build.diff" && git -c core.autocrlf=false apply "$SCRATCH/diff/build.diff"
```

Без копии — правка руками по приложению А.

- [ ] **Step 3: Пересобрать и проверить число узлов**

```bash
node tz-demo/tools/build.mjs | grep -E "Оглавление|Собрано"
```

Expected: `Оглавление: 151 узлов — 8 частей и 143 пунктов`. Страница собрана; её размер вырастет ещё в задаче 3.

---

### Task 3: Экран «Реестр» в шаблоне

**Files:**
- Modify: `tz-demo/src/index.html` (приложение Б)

**Interfaces:**
- Consumes: `DATA.outline` и `DATA.parts` из задачи 2.
- Produces: разметка `#outline`, `#outline-tree`, `#outline-toggle`; стили `.registry-body`, `.registry-main`, `.outline`, `.tree-*`, `.twisty`; в скриптах — `emptyFilters()`, `facetPredicate()`, `renderRegistry(revealKey)`, `renderTree(revealKey)`, `selectNode(key, additive)`, `revealSelection()`, `setOutlineOpen(open)`. Входы с других экранов передают `openInRegistry({ nodes: new Set([…]) })`.

- [ ] **Step 1: Убедиться, что правки вёрстки внесены**

```bash
grep -c "reg-list, .results, .appr-list { min-height: 300px; }" tz-demo/src/index.html; grep -c "max-height: 820px" tz-demo/src/index.html
```

Expected: `1` и `0`. Если иначе — остановиться и внести правки вёрстки по их плану: это изменение построено на них.

- [ ] **Step 2: Внести приложение Б**

```bash
git -c core.autocrlf=false apply --check "$SCRATCH/diff/page.diff" && git -c core.autocrlf=false apply "$SCRATCH/diff/page.diff"
```

- [ ] **Step 3: Пересобрать**

```bash
node tz-demo/tools/build.mjs | tail -1
```

Expected: `Собрано: …\NW-ТЗ-автопроверка.html (887 КБ)` — было 854 КБ.

---

### Task 4: Пересборка и приёмка

**Files:**
- Test: `$SCRATCH/check-outline.mjs`
- Inspect: снимки в `$SCRATCH/shots-final`, `git diff`

- [ ] **Step 1: Запустить проверку**

```bash
node "$SCRATCH/check-outline.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots-final" tz-demo/data/registry.json > "$SCRATCH/final.log" 2>&1; echo "exit code: $?"; tail -1 "$SCRATCH/final.log"
```

Expected: `exit code: 0` и `Итог: нарушений нет (79 проверок)`.

- [ ] **Step 2: Просмотреть снимки**

| Снимок | Что должно быть видно |
|---|---|
| `registry-1536x740-default.png` | слева оглавление: поиск, выбран корень «Все требования», восемь частей с полными названиями и счётчиками; панель фильтров в две строки; список и карточка записи рядом; подсказка под деревом |
| `registry-1536x740-node.png` | выбран «3.7.7 Требования к АСКУЭ и учету электрической энергии» — строка подсвечена и в поле зрения; подпункты 3.7.1–3.7.10 различимы, длинные — в две строки |
| `registry-1536x740-search.png` | запрос «кровля»: в дереве остались и раскрыты только «Раздел 2» → 2.5 и «Глава 1» → 1.3 → 1.3.4, 1.3.4.1, 1.3.4.2 со счётчиками записей |
| `registry-1536x740-multi.png` | выбраны два узла через Ctrl+клик: «Показано 26 из 1063» |
| `registry-1920x950.png` | та же раскладка на мониторе |
| `registry-1280x650.png` | оглавление 288 px, части читаются; панель фильтров в три строки; список держит 300 px |
| `registry-1536x430.png` | низкое окно: экран прокручивается, список не ниже 300 px |
| `registry-1024x740.png` | узкое окно: оглавление свёрнуто в кнопку «Оглавление ТЗ», список и карточка друг под другом |
| `registry-1024x740-outline-open.png` | панель дерева на месте колонки оглавления, поверх фильтров и списка; шапка страницы не закрыта |

- [ ] **Step 3: Проверить объём изменений**

```bash
git diff --stat -- tz-demo/src/index.html tz-demo/tools/build.mjs "tz-demo/NW-ТЗ-автопроверка.html"
git diff --check -- tz-demo
```

Expected: относительно шаблона с правками вёрстки — 280 вставок и 58 удалений в `index.html`, 114 вставок и 3 удаления в `build.mjs`. Если правки вёрстки не закоммичены, в статистике будут и они. `git diff --check` ничего не печатает.

---

### Task 5: Внести готовое одной командой

Заменяет задачи 1–4, пока жива временная копия `%TEMP%\nw-tz-outline`. Сценарий из приложения Г сначала всё проверяет вхолостую и только потом пишет: при любой ошибке репозиторий остаётся нетронутым.

**Files:**
- Create: `$SCRATCH/apply-to-repo.mjs` (приложение Г), если его нет в копии
- Modify: `tz-demo/tools/build.mjs`, `tz-demo/src/index.html`, `tz-demo/NW-ТЗ-автопроверка.html`

**Interfaces:**
- Consumes: готовые файлы и `diff/*.diff` из копии, `check-outline.mjs` из задачи 1.
- Produces: те же три файла репозитория; результат проверки; снимки в `$SCRATCH/shots-repo`.

- [x] **Step 1: Запустить** (выполнено 27.11.2026)

```bash
node "$SCRATCH/apply-to-repo.mjs" "$(pwd)" "/c/Program Files/Google/Chrome/Application/chrome.exe"
```

Expected: `Шаблон: внесён наложением diff (точно).`, `Сборка: внесён.`, в конце `Итог: нарушений нет (79 проверок)` и `Готово: оглавление внесено, проверка пройдена.`

- [x] **Step 2: Повторить запуск** (выполнено 27.11.2026: файлы не изменились)

```bash
node "$SCRATCH/apply-to-repo.mjs" "$(pwd)" "/c/Program Files/Google/Chrome/Application/chrome.exe" | head -2
```

Expected: `Шаблон: уже внесён.` и `Сборка: уже внесён.`; файлы не меняются.

- [x] **Step 3: Просмотреть снимки** — как в задаче 4, шаг 2, папка `shots-repo`. Снимки с настоящей страницы совпадают с просмотренными 26.11: страница совпала с проверенной копией байт в байт; дополнительно просмотрен `registry-1536x740-node.png` из `shots-repo`.

Отказы без записи, с кодом выхода 1:

| Ситуация в репозитории | Сообщение |
|---|---|
| В шаблоне нет правок вёрстки | «В tz-demo/src/index.html нет правок вёрстки…» |
| Diff не ложится: шаблон сильнее отличается от ожидаемого | «Diff шаблона не ложится… Объедините вручную» |
| Diff сборки не ложится | «Diff сборки не ложится…» |

Сценарий испытан на поддельном репозитории в пяти случаях: чистая база с правками вёрстки; база с лишней строкой; повторный запуск на обеих; отсутствие правок вёрстки; чужая правка внутри затронутой строки.

---

### Task 6: Отчёт и коммит

- [x] **Step 1: Отчитаться пользователю** (27.11.2026)

В отчёте: что изменено (дерево оглавления, выделение узлов, счётчики, фильтры, подписи частей на трёх экранах); результат проверки (79 из 79, код выхода 0); где лежат снимки; что передать в проект вёрстки — добавить панель дерева `.tree` в список исключений его проверяющего скрипта; замеченное и не исправленное: три записи не в своих пунктах и семь подписей «?» в таблице `OUTLINE_TITLES` на проверку.

- [x] **Step 2: Коммит — только если пользователь попросил** (27.11.2026; вёрстка и оглавление закоммичены раздельно, как советует последний абзац ниже, а не одной командой)

Команда фиксирует только файлы этого изменения:

```bash
git add tz-demo/src/index.html tz-demo/tools/build.mjs "tz-demo/NW-ТЗ-автопроверка.html" .agents/plans/2026-11-26-nw-tz-demo-registry-outline-design.md .agents/plans/2026-11-26-nw-tz-demo-registry-outline-plan.md
git commit -m "feat(tz-demo): выбор требований по оглавлению ТЗ в реестре" -- tz-demo/src/index.html tz-demo/tools/build.mjs "tz-demo/NW-ТЗ-автопроверка.html" .agents/plans/2026-11-26-nw-tz-demo-registry-outline-design.md .agents/plans/2026-11-26-nw-tz-demo-registry-outline-plan.md
```

Если правки вёрстки не закоммичены, они войдут в тот же коммит: `index.html` и собранная страница общие. Сначала закоммитить их отдельно — по плану вёрстки.

---

## Самопроверка плана

| Раздел спеки | Где реализован |
|---|---|
| 1. Раскладка | Приложение Б: `.registry-screen`, `.registry-body`, `.registry-main`, медиазапросы 1400 px и 1180 px; проверка «Раскладки» |
| 2. Дерево оглавления | Приложение А — состав и порядок; приложение Б — `renderTree`, стили `.tree-*` |
| 3. Выделение | Приложение Б — `selectNode`, `renderRegistry(revealKey)`; сценарии «клик», «Ctrl+клик» |
| 4. Счётчики | Приложение Б — `renderRegistry`, `facetPredicate`; сценарии фильтров A и B |
| 5. Фильтры над списком | Приложение Б — разметка `.filters`, `renderFilters`; замер строк фильтров при подборе ширины |
| 6. Поиск | Приложение Б — `SEARCH_TEXT`, `visit` в `renderTree`; сценарий «кровля» |
| 7. Подписи частей у записей | Приложение А — `splitPartName`; приложение Б — шапка строки «Трассировки» |
| 8. Входы с других экранов | Приложение Б — `openInRegistry({ nodes })`, `revealSelection`; три сценария входов |
| 9. Клавиатура | Приложение Б — обработчик `keydown` на `#outline-tree`; сценарии клавиатуры |
| 10. Узкое окно | Приложение Б — `setOutlineOpen`, `.outline.is-open`; проверки узкого окна |

## Приложение А. Diff `tz-demo/tools/build.mjs`

Относительно исходного файла.

В обоих приложениях пустые строки контекста приведены без ведущего пробела: `git diff --check` на коммите не принимает концевых пробелов, а `git apply` и `patch` такой diff принимают. Скрипт `verify-plan-diffs.mjs` в копии проверяет, что оба приложения накладываются и дают готовые файлы.

````diff
--- a/tz-demo/tools/build.mjs
+++ b/tz-demo/tools/build.mjs
@@ -1,5 +1,5 @@
 #!/usr/bin/env node
-// Внедряет реестр, демонстрационные результаты и согласования в шаблон → автономный HTML-файл.
+// Внедряет реестр, дерево оглавления, демонстрационные результаты и согласования в шаблон → автономный HTML-файл.
 // Вход: data/registry.json (build-registry.mjs), data/demo-facts.json (make-demo-facts.mjs), data/approvals.json.
 // Использование: node tz-demo/tools/build.mjs
 import { existsSync, readFileSync, writeFileSync } from 'node:fs';
@@ -10,8 +10,47 @@
 const TEMPLATE = resolve(DEMO, 'src', 'index.html');
 const OUTPUT = resolve(DEMO, 'NW-ТЗ-автопроверка.html');
 const MARKER = '/*__DATA__*/';
-const PART_SHORT = Object.freeze({ R1: 'Р1', R2: 'Р2', 'R3-1': 'Гл. 1', 'R3-2': 'Гл. 2', 'R3-3': 'Гл. 3', 'R3-4': 'Гл. 4', R4: 'Р4', R5: 'Р5' });
 const VERDICTS = Object.freeze(['pass', 'fail', 'na']);
+// Номер главы, к которой относятся пункты части: подпункт вкладывается в пункт только внутри своей главы.
+const CHAPTER = Object.freeze({ R1: '1', R2: '2', 'R3-1': '1', 'R3-2': '2', 'R3-3': '3', 'R3-4': '4', R4: '4', R5: '5' });
+// Названия узлов оглавления, которые нельзя взять из записей реестра: подпункты, которых нет в оглавлении ТЗ
+// (по заголовкам в теле ТЗ), и пункты-заголовки без своих записей. Таблица — в проекте
+// .agents/plans/2026-11-26-nw-tz-demo-registry-outline-design.md.
+const OUTLINE_TITLES = Object.freeze({
+  'R3-1|1.3': 'Требования к наружным ограждающим конструкциям',
+  'R3-1|1.3.8.1': 'Кондиционеры',
+  'R3-1|1.8': 'Внутренние элементы здания',
+  'R3-1|1.8.4': 'Зашивки инженерных коммуникаций',
+  'R3-1|1.9': 'Гаражи-стоянки встроенно-пристроенные',
+  'R3-2|ГЛ2': 'Общие требования',
+  'R3-3|ГЛ3': 'Общие требования',
+  'R3-3|3.2.1': 'Размещение радиаторов',
+  'R3-3|3.2.2': 'Оборудование системы отопления',
+  'R3-3|3.2.3': 'Учет системы теплоснабжения',
+  'R3-3|3.2.4': 'ИТП',
+  'R3-3|3.3.1': 'Трубопроводы системы',
+  'R3-3|3.3.2': 'Требования к полотенцесушителям',
+  'R3-3|3.3.3': 'Требования к учету системы',
+  'R3-3|3.3.4': 'Требование к размещению сантехнических приборов',
+  'R3-3|3.3.5': 'Полив',
+  'R3-3|3.3.6': 'Иные требования',
+  'R3-3|3.4.1': 'Ливневая канализация',
+  'R3-3|3.4.2': 'Хоз-бытовая канализация',
+  'R3-3|3.4.3': 'Хоз-бытовая канализация встроенных помещений',
+  'R3-3|3.6.1': 'Вентиляция жилой части',
+  'R3-3|3.6.2': 'Вентиляция встроенных помещений',
+  'R3-3|3.6.3': 'Вентиляция подземного этажа',
+  'R3-3|3.7.1': 'Общие требования для квартир',
+  'R3-3|3.7.2': 'Освещение и электротехническое оборудование',
+  'R3-3|3.7.3': 'Освещение балконов и террас',
+  'R3-3|3.7.4': 'Освещение на подземном этаже',
+  'R3-3|3.7.5': 'Архитектурное освещение',
+  'R3-3|3.7.6': 'Требования к электрощитовому оборудованию',
+  'R3-3|3.7.7': 'Требования к АСКУЭ и учету электрической энергии',
+  'R3-3|3.7.8': 'Электроснабжение встроенных помещений',
+  'R3-3|3.7.9': 'Электроснабжение подвальных помещений',
+  'R3-3|3.7.10': 'Иные требования по электроснабжению',
+});

 const readJson = (name, label) => {
   const path = resolve(DEMO, 'data', name);
@@ -52,6 +91,76 @@
   const quote = linked.map((record) => record.quote).sort((a, b) => b.length - a.length)[0] ?? '';
   return { ...item, quote, count: linked.length };
 });
+const approvalTitles = new Map(approvalItems.map((item) => [`4.${item.n}`, item.title]));
+
+// Часть ТЗ в оглавлении: «Глава 1» или «Раздел 1» и название без них.
+function splitPartName(part) {
+  const match = /^(Раздел \d+|Глава \d+)[.\s]+(.+)$/.exec(part.name);
+  if (!match) {
+    console.error(`Оглавление: не разобрать название части «${part.name}».`);
+    process.exit(1);
+  }
+  return { short: match[1], topic: match[2].replace(/^«|»$/g, '') };
+}
+
+// Дерево оглавления для экрана «Реестр»: часть → пункт → подпункт. Ключ части — её идентификатор,
+// ключ пункта — «часть|номер». Узел пункта создаётся для каждой пары «часть + номер»; подпункт вложен
+// в пункт своей главы, поэтому запись с номером чужой главы лежит прямо в части.
+function buildOutline() {
+  const nodes = new Map();
+  const nodeOf = (part, section) => {
+    const key = section ? `${part}|${section}` : part;
+    if (!nodes.has(key)) nodes.set(key, { key, part, section, own: [], children: [] });
+    return nodes.get(key);
+  };
+  for (const record of records) {
+    const bits = record.section.split('.');
+    const inChapter = /^\d+(\.\d+)+$/.test(record.section) && record.section.startsWith(`${CHAPTER[record.part]}.`);
+    let parent = nodeOf(record.part, '');
+    // Номера от пункта второго уровня до номера записи: 1.3.4.1 → 1.3, 1.3.4, 1.3.4.1.
+    for (const section of inChapter ? bits.slice(1).map((_, i) => bits.slice(0, i + 2).join('.')) : [record.section]) {
+      const node = nodeOf(record.part, section);
+      if (!parent.children.includes(node)) parent.children.push(node);
+      parent = node;
+    }
+    parent.own.push(record);
+  }
+
+  const missingTitle = (node) => {
+    console.error(`Оглавление: нет названия у узла ${node.key} (${node.own.length} записей) — добавьте его в OUTLINE_TITLES.`);
+    process.exit(1);
+  };
+  const titleOf = (node) => {
+    if (OUTLINE_TITLES[node.key]) return OUTLINE_TITLES[node.key];
+    // В Разделе 4, Разделе 5 и Главе 4 у записей пункта общее название: узлы различают пункт чек-листа и формулировка записи.
+    if (node.part === 'R4') return approvalTitles.get(node.section) ?? missingTitle(node);
+    if (node.part === 'R5' || node.part === 'R3-4' || (node.own.length === 1 && !node.own[0].title)) return node.own[0].short;
+    return node.own[0]?.title || missingTitle(node);
+  };
+  const pageOf = (node) => Math.min(node.own[0]?.page ?? Infinity, ...node.children.map(pageOf));
+  const digitsOf = (section) => (/^\d+(\.\d+)*$/.test(section) ? section.split('.').map(Number) : null);
+  const byNumber = (a, b) => {
+    const x = digitsOf(a.section);
+    const y = digitsOf(b.section);
+    // Узлы без номера («Общие требования») — первыми.
+    if (!x || !y) return Number(Boolean(x)) - Number(Boolean(y)) || a.section.localeCompare(b.section);
+    return x.reduce((diff, value, i) => diff || value - (y[i] ?? 0), 0) || y.length - x.length;
+  };
+  const toNode = (node, num, title) => ({
+    key: node.key,
+    num,
+    title,
+    page: pageOf(node),
+    children: node.children.sort(byNumber).map((child) => toNode(child, /^\d/.test(child.section) ? child.section : '', titleOf(child))),
+  });
+  return PARTS.map((part) => {
+    const { short, topic } = splitPartName(part);
+    return toNode(nodeOf(part.id, ''), short, topic);
+  });
+}
+
+const outline = buildOutline();
+const countNodes = (list) => list.reduce((sum, node) => sum + 1 + countNodes(node.children), 0);

 const template = readFileSync(TEMPLATE, 'utf8');
 if (!template.includes(MARKER)) {
@@ -61,7 +170,8 @@
 const payload = {
   // textPages — страницы основного текста с требованиями (6–52); остальные страницы занимают приложения.
   meta: { doc: 'ТЗ по жилым домам. Ревизия 5 от 06.08.2026', pages: 292, textPages: 47, appendices: 38 },
-  parts: PARTS.map((part) => ({ id: part.id, name: part.name, short: PART_SHORT[part.id] })),
+  parts: PARTS.map((part) => ({ id: part.id, name: part.name, ...splitPartName(part) })),
+  outline,
   records,
   approvals: { note: approvalsFile.note ?? '', items: approvalItems },
 };
@@ -71,5 +181,6 @@
 const byDemo = records.filter((r) => r.demo).reduce((acc, r) => ({ ...acc, [r.demo.verdict]: (acc[r.demo.verdict] ?? 0) + 1 }), {});
 console.log(`Реестр: ${records.length} записей; демо-результаты: ${records.filter((r) => r.demo).length} (соответствует ${byDemo.pass ?? 0}, отклонений ${byDemo.fail ?? 0}, неприменимо ${byDemo.na ?? 0})`);
 console.log(`Без результата из классов A–C: ${missingFacts}; лишних id в результатах: ${unknownFacts}; неверных вердиктов: ${badVerdicts}`);
+console.log(`Оглавление: ${countNodes(outline)} узлов — ${outline.length} частей и ${countNodes(outline) - outline.length} пунктов`);
 console.log(`Согласования: ${approvalItems.length} пунктов; без записей в реестре: ${approvalItems.filter((item) => !item.count).map((item) => item.n).join(', ') || 'нет'}`);
 console.log(`Собрано: ${OUTPUT} (${(readFileSync(OUTPUT).length / 1024).toFixed(0)} КБ)`);
````

## Приложение Б. Diff `tz-demo/src/index.html`

Относительно шаблона с внесёнными правками вёрстки. Поэтому сначала задача 3, шаг 1.

````diff
--- a/tz-demo/src/index.html
+++ b/tz-demo/src/index.html
@@ -155,15 +155,45 @@
 .props dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }

 /* Экран «Реестр» */
-.registry-screen { display: grid; grid-template-rows: auto auto minmax(0, 1fr); gap: var(--s4); height: 100%; }
-.filters { display: flex; align-items: center; flex-wrap: wrap; gap: var(--s2) var(--s5); padding: var(--s3) var(--s4); }
-.search { position: relative; display: inline-flex; align-items: center; }
+.registry-screen { display: grid; grid-template-rows: auto minmax(0, 1fr); gap: var(--s4); height: 100%; }
+/* Оглавление — колонкой слева на всю высоту под заголовком; справа фильтры, под ними список и карточка записи. */
+/* 320 px хватает подписи каждой части в одну строку, кроме «Глава 4 Эксплуатационно-технический паспорт» (309 px) — та занимает две. */
+.registry-body { position: relative; display: grid; grid-template-columns: 320px minmax(0, 1fr); gap: var(--s4); min-height: 0; }
+.registry-main { display: grid; grid-template-rows: auto minmax(0, 1fr); gap: var(--s4); min-width: 0; min-height: 0; }
+.outline { display: flex; flex-direction: column; gap: var(--s3); padding: var(--s2); min-height: 0; }
+.outline-toggle { display: none; }
+.search { position: relative; display: flex; width: 100%; align-items: center; }
 .search svg { position: absolute; left: 10px; width: 16px; height: 16px; color: var(--ink-3); pointer-events: none; }
-.search input { width: 280px; max-width: 100%; padding: 8px 12px 8px 34px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); background: var(--surface); font: inherit; color: var(--ink); }
+.search input { width: 100%; padding: 8px 12px 8px 34px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); background: var(--surface); font: inherit; color: var(--ink); }
 .search input::placeholder { color: var(--ink-3); }
+.tree { flex: 1; min-height: 0; overflow: auto; }
+.tree-node:focus { outline: none; }
+.tree-node:focus-visible > .tree-row { outline: 2px solid var(--accent); outline-offset: -2px; }
+/* Длинное название занимает две строки: соседние пункты с общим началом остаются различимы. */
+.tree-row { display: flex; align-items: center; gap: var(--s1); min-height: 30px; padding: 3px 4px; border-radius: var(--radius-sm); color: var(--ink-2); font-size: 13px; cursor: pointer; }
+.tree-node[aria-level="3"] > .tree-row { padding-left: 20px; }
+.tree-node[aria-level="4"] > .tree-row { padding-left: 36px; }
+.tree-node[aria-level="5"] > .tree-row { padding-left: 52px; }
+/* Части ТЗ: номер («Глава 1») полужирный, тема обычным шрифтом. */
+.tree-node[aria-level="2"] > .tree-row { color: var(--ink-2); font-size: 14px; }
+.tree-node[aria-level="2"] > .tree-row > .tree-label > .tree-num { color: var(--ink); font-weight: 600; }
+.tree-node:hover > .tree-row { background: var(--bg); color: var(--ink); }
+.tree-node[aria-selected="true"] > .tree-row { background: var(--accent-tint); color: var(--accent-strong); box-shadow: inset 3px 0 0 var(--accent); }
+.tree-node[aria-selected="true"] > .tree-row > .tree-label > .tree-num { color: var(--accent-strong); }
+.tree-node.is-empty > .tree-row { opacity: .55; }
+.twisty { display: grid; place-items: center; flex: none; width: 16px; height: 20px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--ink-3); font-size: 11px; cursor: pointer; }
+.twisty:hover { background: var(--line); color: var(--ink); }
+.twisty-spacer { flex: none; width: 16px; }
+.tree-label { flex: 1; min-width: 0; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; line-height: 1.35; }
+.tree-num { margin-right: 4px; color: var(--ink-3); }
+.tree-count { flex: none; min-width: 20px; color: var(--ink-3); font-size: 12px; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
+.tree-node[aria-selected="true"] > .tree-row > .tree-count { color: var(--accent-strong); }
+.tree-hint { padding: 0 var(--s2); font-size: 12px; color: var(--ink-3); }
+#reg-count { font-size: 13px; white-space: nowrap; }
+.filters { display: flex; align-items: center; flex-wrap: wrap; gap: var(--s2) var(--s3); padding: var(--s3) var(--s4); }
 .filter-group { display: flex; align-items: center; flex-wrap: wrap; gap: var(--s1); }
 .filter-group-label { font-size: 12px; font-weight: 600; color: var(--ink-3); margin-right: var(--s1); }
-.chip { padding: 4px 10px; border: 1px solid var(--line-strong); border-radius: 999px; background: var(--surface); color: var(--ink-2); font-size: 13px; cursor: pointer; white-space: nowrap; }
+.chip { padding: 6px 12px; border: 1px solid var(--line-strong); border-radius: 999px; background: var(--surface); color: var(--ink-2); font-size: 14px; cursor: pointer; white-space: nowrap; }
 .chip small { color: var(--ink-3); margin-left: 4px; }
 .chip:hover { border-color: var(--accent); color: var(--accent-strong); }
 .chip[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: #fff; }
@@ -297,11 +327,24 @@
   .demo-badge-long { display: none; }
   .keyhint { display: none; }
 }
+@media (max-width: 1400px) {
+  /* 288 px хватает подписи каждой части, кроме Главы 4. */
+  .registry-body { grid-template-columns: 288px minmax(0, 1fr); }
+  /* В узком списке адрес записи виден в карточке записи. */
+  .reg-row { grid-template-columns: 84px 26px minmax(0, 1fr); }
+  .reg-meta { display: none; }
+  .chip { padding-inline: 10px; }
+}
 @media (max-width: 1180px) {
   .step-label { display: none; }
   .overview, .flow, .example, .registry, .approvals-screen, .stages, .benefits, .chain { grid-template-columns: 1fr; }
   /* Список и карточка записи друг под другом делят высоту 3:2; список остаётся не ниже 300 px. */
   .registry { grid-template-rows: minmax(0, 3fr) minmax(0, 2fr); min-height: calc(300px / 0.6 + var(--s4)); }
+  /* Оглавление — панель поверх списка на месте колонки оглавления: раскладка списка и карточки не меняется. */
+  .registry-body { grid-template-columns: minmax(0, 1fr); }
+  .outline { display: none; }
+  .outline-toggle { display: inline-flex; }
+  .outline.is-open { display: flex; position: absolute; z-index: 2; top: 0; left: 0; width: min(360px, 100%); max-height: 60vh; box-shadow: 0 8px 24px rgba(15, 27, 45, .18); }
   .overview { align-content: start; }
   .kpis, .summary { grid-template-columns: repeat(3, minmax(0, 1fr)); }
   .flow-card:not(:last-child)::after { content: none; }
@@ -396,22 +439,30 @@
           <p class="desc">Нажмите на строку, чтобы увидеть дословную цитату, правило проверки и источник данных.</p>
         </div>
       </div>
-      <div class="filters panel">
-        <label class="search">
-          <span class="visually-hidden">Поиск по реестру</span>
-          <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3.5 3.5"/></svg>
-          <input id="reg-search" type="search" placeholder="Поиск: текст, пункт, ID" autocomplete="off">
-        </label>
-        <div class="filter-group" id="filter-parts"></div>
-        <div class="filter-group" id="filter-cls"></div>
-        <div class="filter-group" id="filter-domain"></div>
-        <div class="filter-group" id="filter-extra"></div>
-        <span class="muted" id="reg-count"></span>
-        <button type="button" class="btn btn-ghost btn-sm" data-action="reset-filters">Сбросить</button>
-      </div>
-      <div class="registry">
-        <div class="reg-list" id="reg-list" role="listbox" aria-label="Требования ТЗ"></div>
-        <aside class="reg-detail panel" id="reg-detail" aria-live="polite"></aside>
+      <div class="registry-body">
+        <aside class="outline panel" id="outline">
+          <label class="search">
+            <span class="visually-hidden">Поиск по реестру</span>
+            <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3.5 3.5"/></svg>
+            <input id="reg-search" type="search" placeholder="Поиск: текст, пункт, ID" autocomplete="off">
+          </label>
+          <div class="tree" role="tree" id="outline-tree" aria-label="Оглавление ТЗ" aria-multiselectable="true" aria-describedby="tree-hint"></div>
+          <p class="tree-hint" id="tree-hint"></p>
+        </aside>
+        <div class="registry-main">
+          <div class="filters panel">
+            <button type="button" class="btn btn-sm outline-toggle" id="outline-toggle" data-action="toggle-outline" aria-expanded="false" aria-controls="outline">Оглавление ТЗ</button>
+            <div class="filter-group" id="filter-cls"></div>
+            <span class="muted" id="reg-count"></span>
+            <button type="button" class="btn btn-ghost btn-sm" data-action="reset-filters">Сбросить</button>
+            <div class="filter-group" id="filter-extra"></div>
+            <div class="filter-group" id="filter-domain"></div>
+          </div>
+          <div class="registry">
+            <div class="reg-list" id="reg-list" role="listbox" aria-label="Требования ТЗ"></div>
+            <aside class="reg-detail panel" id="reg-detail" aria-live="polite"></aside>
+          </div>
+        </div>
       </div>
     </div>
   </section>
@@ -541,14 +592,15 @@
 (() => {
   'use strict';

-  const { meta, parts, records, approvals } = DATA;
+  const { meta, parts, outline, records, approvals } = DATA;
   const CLASS_ORDER = ['A', 'B', 'C', 'D', 'E'];
+  // short — имя класса в фильтре реестра и в шапке таблицы «Трассировки».
   const CLASSES = {
-    A: { name: 'Параметрические', who: 'Машина', hint: 'число, диапазон, формула или перечень значений', color: 'var(--c-a)' },
-    B: { name: 'Наличие и условия', who: 'Машина', hint: 'элемент есть или его нет; «если …, то …»', color: 'var(--c-b)' },
-    C: { name: 'Состав документации', who: 'Машина', hint: 'листы, ведомости и альбомы в составе проекта', color: 'var(--c-c)' },
-    D: { name: 'Согласования', who: 'Процесс', hint: 'согласовать, предоставить, утвердить', color: 'var(--c-d)' },
-    E: { name: 'Экспертные', who: 'Человек', hint: 'оценка без измеримого критерия', color: 'var(--c-e)' },
+    A: { name: 'Параметрические', short: 'параметры', who: 'Машина', hint: 'число, диапазон, формула или перечень значений', color: 'var(--c-a)' },
+    B: { name: 'Наличие и условия', short: 'наличие', who: 'Машина', hint: 'элемент есть или его нет; «если …, то …»', color: 'var(--c-b)' },
+    C: { name: 'Состав документации', short: 'документы', who: 'Машина', hint: 'листы, ведомости и альбомы в составе проекта', color: 'var(--c-c)' },
+    D: { name: 'Согласования', short: 'согласования', who: 'Процесс', hint: 'согласовать, предоставить, утвердить', color: 'var(--c-d)' },
+    E: { name: 'Экспертные', short: 'экспертиза', who: 'Человек', hint: 'оценка без измеримого критерия', color: 'var(--c-e)' },
   };
   const VERDICTS = {
     pass: { label: 'Соответствует' },
@@ -637,8 +689,11 @@

   const state = {
     screen: 'overview',
-    filters: { parts: new Set(), cls: new Set(), domain: new Set(), approvalOnly: false, section: null, query: '' },
+    filters: emptyFilters(),
     selectedId: null,
+    // Раскрытые узлы оглавления; outlineOpen — панель оглавления раскрыта в узком окне.
+    open: new Set(),
+    outlineOpen: false,
     run: { status: 'idle', shown: 0, started: 0, feedRendered: 0 },
     resultFilter: 'all',
     assigned: new Set(),
@@ -793,15 +848,45 @@

   /* ---------- Реестр ---------- */

-  function registryView() {
-    const { parts: partFilter, cls, domain, approvalOnly, section, query } = state.filters;
+  // Оглавление ТЗ: ключ части — её идентификатор, ключ пункта — «часть|номер». RECORD_PATH — путь записи:
+  // узел пункта и его родители до части. ROOT_KEY — строка «Все требования» над частями.
+  const ROOT_KEY = 'all';
+  const PARENT_KEY = new Map();
+  const indexNodes = (nodes, parentKey) => {
+    for (const node of nodes) {
+      PARENT_KEY.set(node.key, parentKey);
+      indexNodes(node.children, node.key);
+    }
+  };
+  indexNodes(outline, null);
+  const RECORD_PATH = records.map((r) => {
+    const path = [];
+    for (let key = `${r.part}|${r.section}`; key; key = PARENT_KEY.get(key) ?? null) path.push(key);
+    return path;
+  });
+  // Поисковый текст записей считается один раз: счётчики оглавления пересчитываются на каждое нажатие клавиши.
+  const SEARCH_TEXT = records.map((r) => fold(`${r.id} ${r.section} ${r.title} ${r.short} ${r.rule} ${r.quote} ${r.domain}`));
+
+  // nodes — выбранные узлы оглавления; пустой набор — все записи.
+  function emptyFilters() {
+    return { nodes: new Set(), cls: new Set(), domain: new Set(), approvalOnly: false, query: '' };
+  }
+
+  // Признак «запись проходит по поиску, классу, разделу проекта и согласованию», без учёта выделения в оглавлении.
+  function facetPredicate() {
+    const { cls, domain, approvalOnly, query } = state.filters;
     const needle = fold(query.trim());
-    return records.filter((r) => (!partFilter.size || partFilter.has(r.part))
-      && (!cls.size || cls.has(r.cls))
-      && (!domain.size || domain.has(r.domain))
-      && (!approvalOnly || r.approval)
-      && (!section || r.section === section)
-      && (!needle || fold(`${r.id} ${r.section} ${r.title} ${r.short} ${r.rule} ${r.quote} ${r.domain}`).includes(needle)));
+    return (index) => (!cls.size || cls.has(records[index].cls))
+      && (!domain.size || domain.has(records[index].domain))
+      && (!approvalOnly || records[index].approval)
+      && (!needle || SEARCH_TEXT[index].includes(needle));
+  }
+
+  const inSelection = (index) => !state.filters.nodes.size || RECORD_PATH[index].some((key) => state.filters.nodes.has(key));
+
+  function registryView() {
+    const matches = facetPredicate();
+    return records.filter((_, index) => matches(index) && inSelection(index));
   }

   function chipGroup(node, label, group, entries, extra = '') {
@@ -813,15 +898,101 @@
   }

   function renderFilters() {
-    chipGroup('#filter-parts', 'Раздел ТЗ', 'parts', parts.map((part) => ({ value: part.id, label: part.short, count: stats.byPart[part.id] ?? 0 })));
-    chipGroup('#filter-cls', 'Класс', 'cls', CLASS_ORDER.map((cls) => ({ value: cls, label: cls, count: stats.byClass[cls] ?? 0 })));
+    chipGroup('#filter-cls', 'Класс', 'cls', CLASS_ORDER.map((cls) => ({ value: cls, label: `${cls} · ${CLASSES[cls].short}`, count: stats.byClass[cls] ?? 0 })));
     chipGroup('#filter-domain', 'Раздел проекта', 'domain', Object.entries(stats.byDomain).sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, count, label: value })));
-    const extra = state.filters.section ? `<button type="button" class="chip" aria-pressed="true" data-filter="section" data-value="">Пункт 4.${state.filters.section.slice(2)}<small>${records.filter((r) => r.section === state.filters.section).length}</small></button>` : '';
-    $('#filter-extra').innerHTML = `<button type="button" class="chip" aria-pressed="${state.filters.approvalOnly}" data-filter="approvalOnly" data-value="true">Требует согласования<small>${records.filter((r) => r.approval).length}</small></button>${extra}`;
+    $('#filter-extra').innerHTML = `<button type="button" class="chip" aria-pressed="${state.filters.approvalOnly}" data-filter="approvalOnly" data-value="true">Требует согласования<small>${stats.approvals}</small></button>`;
   }

-  function renderRegistryList() {
-    const view = registryView();
+  // Счётчики оглавления после последнего расчёта: nodeCounts — число записей поддерева узла, проходящих
+  // по фильтрам, без учёта выделения; visibleTotal — число таких записей во всём реестре.
+  let nodeCounts = new Map();
+  let visibleTotal = records.length;
+
+  // revealKey — узел, который после перерисовки остаётся в поле зрения.
+  function renderRegistry(revealKey = null) {
+    const matches = facetPredicate();
+    const counts = new Map();
+    let total = 0;
+    records.forEach((_, index) => {
+      if (!matches(index)) return;
+      total += 1;
+      for (const key of RECORD_PATH[index]) counts.set(key, (counts.get(key) ?? 0) + 1);
+    });
+    nodeCounts = counts;
+    visibleTotal = total;
+    renderFilters();
+    renderTree(revealKey);
+    renderRegistryList(records.filter((_, index) => matches(index) && inSelection(index)));
+  }
+
+  // Дерево оглавления. Пока запрос не пуст, показаны только узлы с записями и выбранные узлы, и все они раскрыты.
+  function renderTree(revealKey = null) {
+    const tree = $('#outline-tree');
+    const { nodes, query } = state.filters;
+    const filtering = Boolean(query.trim());
+    const focusedKey = tree.contains(document.activeElement) ? document.activeElement.dataset.node : null;
+    const scrollTop = tree.scrollTop;
+    const tabStop = focusedKey ?? [...nodes][0] ?? ROOT_KEY;
+
+    // expanded: true или false у узла с подпунктами, null у листа и у корня.
+    const row = (key, level, num, title, count, selected, expanded, group) => {
+      const name = [num, title].filter(Boolean).join(' ');
+      const branch = expanded !== null;
+      const twisty = branch
+        ? `<button type="button" class="twisty" tabindex="-1" aria-label="${expanded ? 'Свернуть' : 'Развернуть'}: ${esc(name)}">${expanded ? '▾' : '▸'}</button>`
+        : '<span class="twisty-spacer" aria-hidden="true"></span>';
+      return `
+        <div class="tree-node${count ? '' : ' is-empty'}" role="treeitem" aria-level="${level}"${branch ? ` aria-expanded="${expanded}"` : ''} aria-selected="${selected}" tabindex="${key === tabStop ? 0 : -1}" data-node="${key}">
+          <div class="tree-row" title="${esc(name)}">${twisty}<span class="tree-label">${num ? `<span class="tree-num">${esc(num)}</span>` : ''}${esc(title)}</span><span class="tree-count">${count}</span></div>
+          ${group ? `<div class="tree-group" role="group">${group}</div>` : ''}
+        </div>`;
+    };
+
+    const visit = (node, level) => {
+      const count = nodeCounts.get(node.key) ?? 0;
+      const selected = nodes.has(node.key);
+      const expanded = filtering || state.open.has(node.key);
+      const group = expanded ? node.children.map((child) => visit(child, level + 1)).join('') : '';
+      return filtering && !count && !selected && !group ? '' : row(node.key, level, node.num, node.title, count, selected, node.children.length ? expanded : null, group);
+    };
+
+    tree.innerHTML = row(ROOT_KEY, 1, '', 'Все требования', visibleTotal, !nodes.size, null, outline.map((node) => visit(node, 2)).join(''));
+    // Остановка Tab остаётся на узле, где был фокус; если он не показан — на корне.
+    const stop = tree.querySelector('.tree-node[tabindex="0"]') ?? tree.firstElementChild;
+    stop.tabIndex = 0;
+    tree.scrollTop = scrollTop;
+    if (focusedKey !== null) (tree.querySelector(`.tree-node[data-node="${CSS.escape(focusedKey)}"]`) ?? stop).focus({ preventScroll: true });
+    if (revealKey !== null) tree.querySelector(`.tree-node[data-node="${CSS.escape(revealKey)}"]`)?.scrollIntoView({ block: 'nearest' });
+  }
+
+  // Клик выбирает узел — единственный выбор; Ctrl+клик (⌘ на macOS) добавляет узел или снимает его. Пустой выбор — все записи.
+  function selectNode(key, additive) {
+    const nodes = new Set(additive ? state.filters.nodes : []);
+    if (key === ROOT_KEY || (additive && nodes.has(key))) nodes.delete(key);
+    else nodes.add(key);
+    state.filters.nodes = nodes;
+    revealSelection();
+    if (key !== ROOT_KEY) state.open.add(key);
+    setOutlineOpen(false);
+    renderRegistry(key);
+  }
+
+  // Раскрывает путь к выбранным узлам оглавления.
+  function revealSelection() {
+    for (const key of state.filters.nodes) {
+      for (let parent = PARENT_KEY.get(key); parent; parent = PARENT_KEY.get(parent) ?? null) state.open.add(parent);
+    }
+  }
+
+  // Панель оглавления в узком окне: раскрыта поверх списка или скрыта.
+  function setOutlineOpen(open) {
+    state.outlineOpen = open;
+    $('#outline').classList.toggle('is-open', open);
+    $('#outline-toggle').setAttribute('aria-expanded', String(open));
+  }
+
+  // view — записи текущего представления; без аргумента считается заново.
+  function renderRegistryList(view = registryView()) {
     if (!view.some((r) => r.id === state.selectedId)) state.selectedId = view[0]?.id ?? null;
     $('#reg-count').textContent = `Показано ${view.length} из ${stats.total}`;
     $('#reg-list').innerHTML = view.length
@@ -868,16 +1039,18 @@
   }

   function resetFilters() {
-    state.filters = { parts: new Set(), cls: new Set(), domain: new Set(), approvalOnly: false, section: null, query: '' };
+    state.filters = emptyFilters();
     $('#reg-search').value = '';
-    renderFilters();
-    renderRegistryList();
+    renderRegistry();
   }

+  // Открывает реестр с заданными фильтрами; оглавление раскрывает путь к выбранным узлам и показывает первый из них.
   function openInRegistry(filters) {
-    state.filters = { parts: new Set(), cls: new Set(), domain: new Set(), approvalOnly: false, section: null, query: '', ...filters };
+    state.filters = { ...emptyFilters(), ...filters };
     $('#reg-search').value = '';
+    revealSelection();
     show('registry');
+    $('#outline-tree .tree-node[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
   }

   function moveSelection(delta) {
@@ -1035,7 +1208,7 @@
         return `<td><button type="button" class="cell-btn" data-part="${part.id}" data-cls="${cls}" title="Открыть в реестре: ${group.length} ${plural(group.length, 'запись', 'записи', 'записей')} класса ${cls}"><b>${group.length}</b><span class="bar">${segments}</span></button></td>`;
       }).join('');
       return `<tr>
-        <th scope="row" class="row-head"><b>${esc(part.short)}</b><span>${esc(part.name)}</span></th>
+        <th scope="row" class="row-head"><b>${esc(part.short)}</b><span>${esc(part.topic)}</span></th>
         ${cells}
         <td class="num"><b>${inPart.length}</b></td>
         <td class="num">${machine ? `${pct(machine, inPart.length)}%` : '—'}</td>
@@ -1089,7 +1262,7 @@
   const RENDER = {
     overview: renderOverview,
     approach: renderApproach,
-    registry: () => { renderFilters(); renderRegistryList(); },
+    registry: renderRegistry,
     checks: renderChecks,
     trace: renderTrace,
     approvals: renderApprovals,
@@ -1098,16 +1271,64 @@

   /* ---------- События ---------- */

+  $('#tree-hint').textContent = `Клик — выбрать · ${/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'}+клик — добавить`;
+
+  // Оглавление: значок сворачивает или раскрывает узел, строка выбирает его. Событие не идёт дальше:
+  // после перерисовки его цель уже вне документа, и общий обработчик кликов не должен его видеть.
+  $('#outline').addEventListener('click', (event) => {
+    event.stopPropagation();
+    const twisty = event.target.closest('button.twisty');
+    if (twisty) {
+      const key = twisty.closest('.tree-node').dataset.node;
+      if (state.open.has(key)) state.open.delete(key);
+      else state.open.add(key);
+      renderTree();
+      return;
+    }
+    const row = event.target.closest('.tree-row');
+    if (row) selectNode(row.parentElement.dataset.node, event.ctrlKey || event.metaKey);
+  });
+
+  // Клавиатура в дереве по ARIA: ↑ и ↓ — фокус по видимым узлам, → и ← — раскрытие и свёртывание, Home и End — края, Enter и Space — выбор.
+  $('#outline-tree').addEventListener('keydown', (event) => {
+    const item = event.target.closest('.tree-node');
+    if (!item) return;
+    const shown = [...$('#outline-tree').querySelectorAll('.tree-node')];
+    const index = shown.indexOf(item);
+    const key = item.dataset.node;
+    const level = Number(item.getAttribute('aria-level'));
+    const toggle = (open) => {
+      if (open) state.open.add(key);
+      else state.open.delete(key);
+      renderTree();
+    };
+    if (event.key === 'ArrowDown') shown[index + 1]?.focus();
+    else if (event.key === 'ArrowUp') shown[index - 1]?.focus();
+    else if (event.key === 'ArrowRight' && item.getAttribute('aria-expanded') === 'false') toggle(true);
+    else if (event.key === 'ArrowRight' && item.getAttribute('aria-expanded') === 'true') shown[index + 1]?.focus();
+    else if (event.key === 'ArrowLeft' && item.getAttribute('aria-expanded') === 'true') toggle(false);
+    else if (event.key === 'ArrowLeft') shown.slice(0, index).reverse().find((node) => Number(node.getAttribute('aria-level')) < level)?.focus();
+    else if (event.key === 'Home') shown[0].focus();
+    else if (event.key === 'End') shown.at(-1).focus();
+    else if (event.key === 'Enter' || event.key === ' ') selectNode(key, event.ctrlKey || event.metaKey);
+    else return;
+    // После перерисовки цель события уже вне документа; общий обработчик клавиш его не получит.
+    event.preventDefault();
+    event.stopPropagation();
+  });
+
   document.addEventListener('click', (event) => {
+    if (state.outlineOpen && !event.target.closest('#outline, #outline-toggle')) setOutlineOpen(false);
     const action = event.target.closest('[data-action]');
     if (action) {
       const { id, value } = action.dataset;
       const actions = {
         run: startRun,
         'reset-filters': resetFilters,
+        'toggle-outline': () => setOutlineOpen(!state.outlineOpen),
         assign: () => { state.assigned.add(id); renderResults(); },
         'filter-class': () => openInRegistry({ cls: new Set([value]) }),
-        'open-approval': () => openInRegistry({ parts: new Set(['R4']), section: `4.${value}` }),
+        'open-approval': () => openInRegistry({ nodes: new Set([`R4|4.${value}`]) }),
       };
       actions[action.dataset.action]?.();
       return;
@@ -1122,16 +1343,14 @@
     if (chip) {
       const { filter, value } = chip.dataset;
       if (filter === 'approvalOnly') state.filters.approvalOnly = !state.filters.approvalOnly;
-      else if (filter === 'section') state.filters.section = null;
       else if (state.filters[filter].has(value)) state.filters[filter].delete(value);
       else state.filters[filter].add(value);
-      renderFilters();
-      renderRegistryList();
+      renderRegistry();
       return;
     }
     const cell = event.target.closest('[data-part]');
     if (cell) {
-      openInRegistry({ parts: new Set([cell.dataset.part]), cls: new Set([cell.dataset.cls]) });
+      openInRegistry({ nodes: new Set([cell.dataset.part]), cls: new Set([cell.dataset.cls]) });
       return;
     }
     const row = event.target.closest('.reg-row[data-id]');
@@ -1146,24 +1365,27 @@

   $('#reg-search').addEventListener('input', (event) => {
     state.filters.query = event.target.value;
-    renderRegistryList();
+    renderRegistry();
   });

   document.addEventListener('keydown', (event) => {
-    if (event.altKey || event.ctrlKey || event.metaKey) return;
+    if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
     const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
-    if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && !typing) {
+    // В оглавлении стрелки двигают фокус по дереву — их обрабатывает само дерево.
+    const inTree = Boolean(event.target.closest?.('#outline-tree'));
+    if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && !typing && !inTree) {
       event.preventDefault();
       stepScreen(event.key === 'ArrowRight' ? 1 : -1);
     }
-    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && state.screen === 'registry' && !typing) {
+    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && state.screen === 'registry' && !typing && !inTree) {
       event.preventDefault();
       moveSelection(event.key === 'ArrowDown' ? 1 : -1);
     }
+    if (event.key === 'Escape' && state.outlineOpen) setOutlineOpen(false);
     if (event.key === 'Escape' && typing) {
       event.target.value = '';
       state.filters.query = '';
-      renderRegistryList();
+      renderRegistry();
     }
   });

````

## Приложение В. `$SCRATCH/check-outline.mjs`

````js
#!/usr/bin/env node
// Приёмка оглавления ТЗ в реестре демо «NW · От ТЗ к автопроверке» по таблице проекта
// .agents/plans/2026-11-26-nw-tz-demo-registry-outline-design.md: ведёт безголовый Chrome по сценариям
// и выходит с кодом 1, если хоть одно ожидание не выполнено. Заодно проверяет критерии проекта вёрстки
// (документ не выше окна, список не ниже 300 px, ничего не обрезано) на экране «Реестр».
// Использование: node check-outline.mjs <chrome.exe> <страница.html> <папка снимков> [registry.json]
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [chrome, page, shotDir, registryPath] = process.argv.slice(2);
if (!chrome || !page || !shotDir) {
  console.error('Использование: node check-outline.mjs <chrome.exe> <страница.html> <папка снимков> [registry.json]');
  process.exit(2);
}
const registry = registryPath ? JSON.parse(readFileSync(registryPath, 'utf8')) : null;
const url = pathToFileURL(resolve(page)).href;
const port = 9933 + Math.floor(Math.random() * 100);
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
const waitFor = async (expression, timeout = 10000) => {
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
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? '  порядок ' : '  НАРУШЕНО'}  ${name}${!ok && detail ? ` — ${detail}` : ''}`);
};
const equal = (name, actual, expected) => check(name, JSON.stringify(actual) === JSON.stringify(expected), `получено ${JSON.stringify(actual)}, ожидалось ${JSON.stringify(expected)}`);

const ROW = (key) => `#outline-tree .tree-node[data-node="${key}"] > .tree-row`;
const PAGE = {
  count: () => `document.querySelector('#reg-count').textContent`,
  keys: () => `[...document.querySelectorAll('#outline-tree .tree-node')].map((node) => node.dataset.node)`,
  selected: () => `[...document.querySelectorAll('#outline-tree .tree-node[aria-selected="true"]')].map((node) => node.dataset.node)`,
  attr: (key, name) => `document.querySelector('#outline-tree .tree-node[data-node="${key}"]')?.getAttribute('${name}')`,
  nodeCount: (key) => `document.querySelector('#outline-tree .tree-node[data-node="${key}"] > .tree-row .tree-count')?.textContent`,
  click: (selector) => `document.querySelector('${selector}').click()`,
  ctrlClick: (selector) => `document.querySelector('${selector}').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))`,
  type: (text) => `(() => { const input = document.querySelector('#reg-search'); input.value = ${JSON.stringify(text)}; input.dispatchEvent(new Event('input', { bubbles: true })); })()`,
  go: (screen) => `document.querySelector('.step[data-go="${screen}"]').click()`,
  screen: () => `document.querySelector('.screen.active').dataset.screen`,
  listSelected: () => `document.querySelector('#reg-list .reg-row[aria-selected="true"]')?.dataset.id ?? null`,
  focused: () => `document.activeElement?.closest('#outline-tree .tree-node')?.dataset.node ?? null`,
  key: (key) => `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`,
  shot: async (name) => {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(resolve(shotDir, `${name}.png`), Buffer.from(shot.data, 'base64'));
  },
};

async function openRegistry(width, height, tag) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  // Якорь меняется без перезагрузки документа, поэтому каждое состояние получает свой адрес запроса.
  await send('Page.navigate', { url: `${url}?v=${tag}-${width}x${height}#registry` });
  return waitFor(`document.readyState === 'complete' && document.querySelector('.screen.active')?.dataset.screen === 'registry'`);
}

// Критерии проекта вёрстки на экране «Реестр»; содержимое прокручиваемых панелей не считается обрезанным.
// scrollAllowed: экрану разрешено прокручиваться (низкое окно, где списку не хватает 300 px).
const PANES = '.reg-list, .reg-detail, .tree';
const LAYOUT = (scrollAllowed) => `(() => {
  const problems = [];
  const root = document.documentElement;
  if (root.scrollHeight > innerHeight + 1 || root.scrollWidth > innerWidth + 1) problems.push('документ ' + root.scrollWidth + 'x' + root.scrollHeight + ' больше окна ' + innerWidth + 'x' + innerHeight);
  const screen = document.querySelector('.screen.active');
  const overflow = screen.scrollHeight - screen.clientHeight;
  if (overflow > (${scrollAllowed} ? 250 : 1)) problems.push('экран прокручивается: содержимое ' + screen.scrollHeight + ' px при видимых ' + screen.clientHeight + ' px');
  const listPane = document.querySelector('.reg-list');
  if (listPane.scrollHeight <= listPane.clientHeight + 1) problems.push('список не прокручивается внутри панели');
  const box = screen.getBoundingClientRect();
  const reach = box.top + (['auto', 'scroll'].includes(getComputedStyle(screen).overflowY) ? screen.scrollHeight : screen.clientHeight);
  const clipped = new Set();
  for (const el of screen.querySelectorAll('*')) {
    if (el.closest('${PANES}') || getComputedStyle(el).position === 'absolute') continue;
    const r = el.getBoundingClientRect();
    if (r.width && r.height && (r.bottom > reach + 1 || r.top < box.top - 1)) clipped.add(el.className.split(' ')[0] || el.tagName);
  }
  if (clipped.size) problems.push('обрезаны блоки: ' + [...clipped].slice(0, 6).join(', '));
  if (screen.scrollHeight > screen.clientHeight + 1) {
    screen.scrollTop = screen.scrollHeight;
    if (screen.lastElementChild.getBoundingClientRect().bottom > box.bottom + 1 || screen.scrollTop + screen.clientHeight < screen.scrollHeight - 1) problems.push('экран не прокручивается до конца');
    screen.scrollTop = 0;
  }
  const list = document.querySelector('.reg-list').getBoundingClientRect();
  if (list.height < 300 - 1) problems.push('список ' + Math.round(list.height) + ' px ниже 300 px');
  const detail = document.querySelector('.reg-detail').getBoundingClientRect();
  if (innerWidth <= 1180) {
    if (detail.left < list.right - 1 && list.bottom > detail.top + 1) problems.push('список накладывается на карточку записи');
    if (detail.top >= list.bottom - 1 && Math.abs(list.height / detail.height - 1.5) > 0.05) problems.push('список и карточка делят высоту не 3:2: ' + Math.round(list.height) + ' px и ' + Math.round(detail.height) + ' px');
  }
  for (const message of window.__demoErrors ?? []) problems.push('ошибка выполнения: ' + message);
  return problems;
})()`;

const LAYOUT_SIZES = Object.freeze(['1536x740', '1920x950', '1280x650', '1536x430', '1024x740', '1024x950']);

// Сценарии выбора, счётчиков, поиска, входов и клавиатуры — на окне 1536×740.
async function scenarios() {
  if (!await openRegistry(1536, 740, 'main')) {
    check('экран «Реестр» открывается', false, 'не загрузился');
    return;
  }
  const parts = ['R1', 'R2', 'R3-1', 'R3-2', 'R3-3', 'R3-4', 'R4', 'R5'];
  await PAGE.shot('registry-1536x740-default');
  equal('по умолчанию: корень и восемь частей', await evaluate(PAGE.keys()), ['all', ...parts]);
  equal('по умолчанию: выбран корень', await evaluate(PAGE.selected()), ['all']);
  equal('по умолчанию: все записи', await evaluate(PAGE.count()), 'Показано 1063 из 1063');
  equal('по умолчанию: части свёрнуты', await evaluate(`[${parts.map((key) => PAGE.attr(key, 'aria-expanded')).join(', ')}]`), parts.map(() => 'false'));
  const partCounts = () => evaluate(`[${['all', ...parts].map((key) => PAGE.nodeCount(key)).join(', ')}]`);
  const defaultCounts = await partCounts();
  equal('по умолчанию: счётчики частей', defaultCounts, ['1063', '17', '98', '488', '40', '390', '2', '19', '9']);

  await evaluate(PAGE.click(ROW('R3-3')));
  equal('клик по «Глава 3»: 390 записей', await evaluate(PAGE.count()), 'Показано 390 из 1063');
  equal('клик по «Глава 3»: узел раскрыт и выбран', [await evaluate(PAGE.attr('R3-3', 'aria-expanded')), await evaluate(PAGE.selected())], ['true', ['R3-3']]);
  equal('клик по «Глава 3»: показаны 15 детей', (await evaluate(PAGE.keys())).filter((key) => key.startsWith('R3-3|')).length, 15);
  await PAGE.shot('registry-1536x740-part');

  await evaluate(PAGE.click(ROW('R3-3|3.7')));
  equal('клик по «3.7»: 116 записей', await evaluate(PAGE.count()), 'Показано 116 из 1063');
  await evaluate(PAGE.click(ROW('R3-3|3.7.7')));
  equal('клик по «3.7.7»: 16 записей', await evaluate(PAGE.count()), 'Показано 16 из 1063');
  await PAGE.shot('registry-1536x740-node');

  await evaluate(PAGE.click(ROW('all')));
  equal('клик по корню: снова все записи', [await evaluate(PAGE.count()), await evaluate(PAGE.selected())], ['Показано 1063 из 1063', ['all']]);

  await evaluate(PAGE.click(ROW('R3-1')));
  await evaluate(PAGE.click(ROW('R3-1|1.3')));
  equal('клик по «1.3»: 184 записи', await evaluate(PAGE.count()), 'Показано 184 из 1063');
  await evaluate(PAGE.click(ROW('R3-1|1.3.4')));
  equal('клик по «1.3.4»: 43 записи', await evaluate(PAGE.count()), 'Показано 43 из 1063');

  // Значок сворачивания меняет только раскрытие.
  const treeState = () => evaluate(`[document.querySelectorAll('#outline-tree .tree-node').length, document.querySelector('#reg-count').textContent, JSON.stringify([...document.querySelectorAll('#outline-tree .tree-node[aria-selected="true"]')].map((node) => node.dataset.node))]`);
  const beforeTwisty = await treeState();
  await evaluate(PAGE.click(`#outline-tree .tree-node[data-node="R3-1|1.3.4"] > .tree-row > button.twisty`));
  const afterTwisty = await treeState();
  equal('значок сворачивания: узел 1.3.4 свёрнут', await evaluate(PAGE.attr('R3-1|1.3.4', 'aria-expanded')), 'false');
  check('значок сворачивания: дети скрыты, выбор и список не изменились', afterTwisty[0] < beforeTwisty[0] && afterTwisty[1] === beforeTwisty[1] && afterTwisty[2] === beforeTwisty[2], JSON.stringify({ before: beforeTwisty, after: afterTwisty }));

  await evaluate(PAGE.click(ROW('R3-3')));
  await evaluate(PAGE.click(ROW('R3-3|3.7')));
  await evaluate(PAGE.click(ROW('R3-3|3.7.7')));
  await evaluate(PAGE.ctrlClick(ROW('R3-3|3.7.8')));
  equal('Ctrl+клик по «3.7.8»: 26 записей', [await evaluate(PAGE.count()), await evaluate(PAGE.selected()).then((s) => s.sort())], ['Показано 26 из 1063', ['R3-3|3.7.7', 'R3-3|3.7.8']]);
  await PAGE.shot('registry-1536x740-multi');
  await evaluate(PAGE.ctrlClick(ROW('R3-3|3.7.8')));
  equal('повторный Ctrl+клик по «3.7.8»: снова 16', await evaluate(PAGE.count()), 'Показано 16 из 1063');
  await evaluate(PAGE.ctrlClick(ROW('R3-3|3.7.7')));
  equal('Ctrl+клик по последнему узлу: выбор пуст, все записи', [await evaluate(PAGE.count()), await evaluate(PAGE.selected())], ['Показано 1063 из 1063', ['all']]);

  await evaluate(PAGE.click('[data-filter="cls"][data-value="A"]'));
  equal('фильтр «A · параметры»: 230 записей', await evaluate(PAGE.count()), 'Показано 230 из 1063');
  equal('фильтр «A · параметры»: счётчики в дереве — Глава 1, Глава 3, Раздел 2', await evaluate(`[${PAGE.nodeCount('R3-1')}, ${PAGE.nodeCount('R3-3')}, ${PAGE.nodeCount('R2')}]`), ['109', '86', '16']);
  equal('фильтр «A · параметры»: узел без записей приглушён', await evaluate(`document.querySelector('#outline-tree .tree-node[data-node="R5"]').classList.contains('is-empty')`), true);
  await evaluate(PAGE.click('[data-action="reset-filters"]'));

  await evaluate(PAGE.click('[data-filter="cls"][data-value="B"]'));
  equal('фильтр «B · наличие»: 541 запись, у «Главы 3» — 247', [await evaluate(PAGE.count()), await evaluate(PAGE.nodeCount('R3-3'))], ['Показано 541 из 1063', '247']);
  await evaluate(PAGE.click('[data-action="reset-filters"]'));
  equal('«Сбросить»: все записи, выбран корень', [await evaluate(PAGE.count()), await evaluate(PAGE.selected())], ['Показано 1063 из 1063', ['all']]);

  await evaluate(PAGE.click(ROW('R3-3')));
  equal('выбор узла не меняет счётчики', await partCounts(), defaultCounts);
  equal('фильтр «B · наличие» при выбранной «Главе 3»: 247 записей', await (await evaluate(PAGE.click('[data-filter="cls"][data-value="B"]')), evaluate(PAGE.count())), 'Показано 247 из 1063');
  await evaluate(PAGE.click('[data-action="reset-filters"]'));

  const beforeSearch = await evaluate(PAGE.keys());
  await evaluate(PAGE.type('кровля'));
  equal('поиск «кровля»: 38 записей', await evaluate(PAGE.count()), 'Показано 38 из 1063');
  equal('поиск «кровля»: в дереве только узлы с записями', await evaluate(PAGE.keys()), ['all', 'R2', 'R2|2.5', 'R3-1', 'R3-1|1.3', 'R3-1|1.3.4', 'R3-1|1.3.4.1', 'R3-1|1.3.4.2']);
  equal('поиск «кровля»: все узлы раскрыты', await evaluate(`[...document.querySelectorAll('#outline-tree .tree-node[aria-expanded]')].every((node) => node.getAttribute('aria-expanded') === 'true')`), true);
  await PAGE.shot('registry-1536x740-search');
  await evaluate(PAGE.type(''));
  equal('поиск очищен: дерево вернулось к прежнему состоянию', await evaluate(PAGE.keys()), beforeSearch);

  await evaluate(PAGE.click(ROW('R5')));
  await evaluate(PAGE.type('кровля'));
  const kept = await evaluate(PAGE.keys());
  check('поиск: выбранный узел без записей остаётся в дереве', kept?.includes('R5') && kept.includes('all'), `получено ${JSON.stringify(kept)}`);
  await evaluate(PAGE.click('[data-action="reset-filters"]'));

  await evaluate(PAGE.go('trace'));
  await evaluate(PAGE.click('.cell-btn[data-part="R3-1"][data-cls="C"]'));
  const classC = registry ? registry.filter((r) => r.part === 'R3-1' && r.cls === 'C').length : null;
  equal('«Трассировка» → ячейка «Глава 1», класс C: выбрана часть и класс', [await evaluate(PAGE.screen()), await evaluate(PAGE.selected()), await evaluate(`document.querySelector('[data-filter="cls"][data-value="C"]').getAttribute('aria-pressed')`)], ['registry', ['R3-1'], 'true']);
  if (classC !== null) equal('«Трассировка» → ячейка «Глава 1», класс C: число записей', await evaluate(PAGE.count()), `Показано ${classC} из 1063`);
  equal('«Трассировка»: путь к выбранному узлу раскрыт', await evaluate(PAGE.attr('R3-1', 'aria-expanded')), 'true');

  await evaluate(PAGE.go('approvals'));
  await evaluate(PAGE.click('[data-action="open-approval"][data-value="6"]'));
  equal('«Согласования» → пункт 6: выбран узел R4|4.6, 4 записи', [await evaluate(PAGE.selected()), await evaluate(PAGE.count()), await evaluate(PAGE.attr('R4', 'aria-expanded'))], [['R4|4.6'], 'Показано 4 из 1063', 'true']);

  await evaluate(PAGE.go('overview'));
  await evaluate(PAGE.click('[data-action="filter-class"][data-value="A"]'));
  equal('«Обзор» → класс A: 230 записей, в дереве выбран корень', [await evaluate(PAGE.count()), await evaluate(PAGE.selected())], ['Показано 230 из 1063', ['all']]);
  await evaluate(PAGE.click('[data-action="reset-filters"]'));

  // Клавиатура.
  await evaluate(`document.querySelector('#outline-tree .tree-node[tabindex="0"]').focus()`);
  equal('клавиатура: Tab останавливается на корне', [await evaluate(PAGE.focused()), await evaluate(`document.querySelectorAll('#outline-tree .tree-node[tabindex="0"]').length`)], ['all', 1]);
  await evaluate(PAGE.key('ArrowDown'));
  await evaluate(PAGE.key('ArrowDown'));
  equal('клавиатура: ↓ ×2 — фокус на «Раздел 2»', await evaluate(PAGE.focused()), 'R2');
  await evaluate(PAGE.key('ArrowRight'));
  equal('клавиатура: → раскрывает узел, фокус остаётся', [await evaluate(PAGE.attr('R2', 'aria-expanded')), await evaluate(PAGE.focused())], ['true', 'R2']);
  const listSelected = await evaluate(PAGE.listSelected());
  await evaluate(PAGE.key('ArrowDown'));
  equal('клавиатура: ↓ — фокус на «2.2»', await evaluate(PAGE.focused()), 'R2|2.2');
  equal('клавиатура: ↑ и ↓ в дереве не двигают выделение списка', await evaluate(PAGE.listSelected()), listSelected);
  await evaluate(PAGE.key('Enter'));
  equal('клавиатура: Enter выбирает узел, фокус сохранён', [await evaluate(PAGE.selected()), await evaluate(PAGE.count()), await evaluate(PAGE.focused())], [['R2|2.2'], 'Показано 1 из 1063', 'R2|2.2']);
  await evaluate(PAGE.key('ArrowLeft'));
  equal('клавиатура: ← у листа — фокус на родителе', await evaluate(PAGE.focused()), 'R2');
  await evaluate(PAGE.key('ArrowLeft'));
  equal('клавиатура: ← сворачивает узел', await evaluate(PAGE.attr('R2', 'aria-expanded')), 'false');
  await evaluate(PAGE.key('End'));
  equal('клавиатура: End — последний видимый узел', await evaluate(`[...document.querySelectorAll('#outline-tree .tree-node')].at(-1) === document.activeElement`), true);
  await evaluate(PAGE.key('Home'));
  equal('клавиатура: Home — корень', await evaluate(PAGE.focused()), 'all');

  await evaluate(PAGE.click(ROW('R3-3')));
  await evaluate(PAGE.click(ROW('R3-3|3.7')));
  const LABEL = (key) => `#outline-tree .tree-node[data-node="${key}"] > .tree-row`;
  const tree = await evaluate(`(() => { const tree = document.querySelector('#outline-tree'); const label = document.querySelector('${LABEL('R3-3|3.7.7')} .tree-label'); const row = document.querySelector('${LABEL('R3-3|3.7.7')}'); return { overflow: tree.scrollWidth > tree.clientWidth + 1, wide: [...document.querySelectorAll('#outline-tree .tree-label')].some((el) => el.scrollWidth > el.clientWidth + 1), lines: Math.round(row.getBoundingClientRect().height), whole: label.scrollHeight <= label.clientHeight + 1, title: row.getAttribute('title') }; })()`);
  equal('длинные названия: без горизонтальной прокрутки', [tree.overflow, tree.wide], [false, false]);
  check('длинные названия: «3.7.7» показан целиком в двух строках', tree.lines > 30 && tree.whole, JSON.stringify(tree));
  equal('длинные названия: подсказка показывает полное название', tree.title, '3.7.7 Требования к АСКУЭ и учету электрической энергии');
  await evaluate(PAGE.click(ROW('R3-1')));
  await evaluate(PAGE.click(ROW('R3-1|1.6')));
  const clamped = await evaluate(`(() => { const label = document.querySelector('${LABEL('R3-1|1.6')} .tree-label'); return { cut: label.scrollHeight > label.clientHeight + 1, title: document.querySelector('${LABEL('R3-1|1.6')}').getAttribute('title') }; })()`);
  check('длинные названия: что не влезло в две строки, обрезается — «1.6»', clamped.cut, JSON.stringify(clamped));
  equal('длинные названия: у обрезанного узла подсказка полная', clamped.title, '1.6 Требования к объемно планировочным решениям вспомогательных помещений');
  await evaluate(PAGE.click('[data-action="reset-filters"]'));
  equal('ошибок выполнения нет', await evaluate(`window.__demoErrors ?? []`), []);
}

// Оглавление в колонках и в узком окне.
async function layouts() {
  for (const size of LAYOUT_SIZES) {
    const [width, height] = size.split('x').map(Number);
    if (!await openRegistry(width, height, 'layout')) {
      check(`${size}: экран «Реестр» открывается`, false, 'не загрузился');
      continue;
    }
    await PAGE.shot(`registry-${size}`);
    const measured = await evaluate(LAYOUT(width <= 1180 || size === '1536x430'));
    const problems = measured ?? ['замер не выполнен: ошибка в выражении проверки'];
    check(`${size}: критерии проекта вёрстки на «Реестре»`, problems.length === 0, problems.join('; '));
    const geo = await evaluate(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { outline: getComputedStyle(document.querySelector('.outline')).display, outlineWidth: Math.round(r('.outline').width), outlineTop: Math.round(r('.outline').top), filtersTop: Math.round(r('.filters').top), gap: Math.round(r('.reg-list').left - r('.outline').right), meta: getComputedStyle(document.querySelector('.reg-row .reg-meta') ?? document.querySelector('.reg-meta')).display, toggle: getComputedStyle(document.querySelector('#outline-toggle')).display }; })()`);
    if (width > 1180) {
      check(`${size}: оглавление — колонка слева под заголовком, в одну линию с фильтрами`, geo.outline !== 'none' && geo.outlineTop === geo.filtersTop && geo.gap > 0, JSON.stringify(geo));
      equal(`${size}: ширина оглавления и столбец адреса`, [geo.outlineWidth, geo.meta], [width >= 1401 ? 320 : 288, width >= 1401 ? 'grid' : 'none']);
    } else {
      equal(`${size}: оглавление свёрнуто в кнопку`, [geo.outline, geo.toggle], ['none', 'flex']);
      const rects = () => evaluate(`JSON.stringify(['.reg-list', '.reg-detail', '.filters'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }))`);
      const closed = await rects();
      await evaluate(PAGE.click('#outline-toggle'));
      const open = await evaluate(`(() => { const el = document.querySelector('.outline'); const style = getComputedStyle(el); return [style.display, style.position, document.querySelector('#outline-toggle').getAttribute('aria-expanded')]; })()`);
      equal(`${size}: кнопка раскрывает оглавление панелью поверх списка`, open, ['flex', 'absolute', 'true']);
      equal(`${size}: панель стоит на месте колонки оглавления, под заголовком экрана`, await evaluate(`(() => { const panel = document.querySelector('.outline').getBoundingClientRect(); const body = document.querySelector('.registry-body').getBoundingClientRect(); return [Math.round(panel.left - body.left), Math.round(panel.top - body.top), Math.round(panel.height) <= innerHeight * 0.6 + 1]; })()`), [0, 0, true]);
      equal(`${size}: открытая панель не сдвигает список и карточку`, await rects(), closed);
      await PAGE.shot(`registry-${size}-outline-open`);
      await evaluate(PAGE.key('Escape'));
      equal(`${size}: Escape закрывает панель`, await evaluate(`document.querySelector('#outline').classList.contains('is-open')`), false);
      await evaluate(PAGE.click('#outline-toggle'));
      await evaluate(PAGE.click('.reg-list'));
      equal(`${size}: клик вне панели закрывает её`, await evaluate(`document.querySelector('#outline').classList.contains('is-open')`), false);
      await evaluate(PAGE.click('#outline-toggle'));
      await evaluate(PAGE.click(ROW('R1')));
      equal(`${size}: выбор узла закрывает панель и применяет фильтр`, [await evaluate(`document.querySelector('#outline').classList.contains('is-open')`), await evaluate(PAGE.selected()), await evaluate(PAGE.count())], [false, ['R1'], 'Показано 17 из 1063']);
    }
  }
}

console.log('Сценарии (1536×740)');
try {
  await scenarios();
  console.log('Раскладки');
  await layouts();
} catch (error) {
  check('проверка дошла до конца без сбоя скрипта', false, error.message);
}

const failed = results.filter((result) => !result.ok);
console.log(failed.length ? `Итог: нарушений ${failed.length} из ${results.length}` : `Итог: нарушений нет (${results.length} проверок)`);
await Promise.race([send('Browser.close').catch(() => undefined), sleep(3000)]);
ws.close();
browser.kill();
process.exitCode = failed.length ? 1 : 0;
````

## Приложение Г. `$SCRATCH/apply-to-repo.mjs`

````js
#!/usr/bin/env node
// Вносит готовое оглавление реестра из временной копии в репозиторий, пересобирает страницу и проверяет результат.
// Правки вёрстки (.agents/plans/2026-11-26-nw-tz-demo-layout-fix-plan.md) должны уже быть внесены в шаблон;
// закоммичены они или нет — неважно.
// Использование: node apply-to-repo.mjs <корень репозитория> <chrome.exe>
import { spawnSync } from 'node:child_process';
import { copyFileSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const [root, chrome] = process.argv.slice(2);
if (!root || !chrome) {
  console.error('Использование: node apply-to-repo.mjs <корень репозитория> <chrome.exe>');
  process.exit(2);
}
const REPO = resolve(root);
const repo = {
  build: resolve(REPO, 'tz-demo/tools/build.mjs'),
  page: resolve(REPO, 'tz-demo/src/index.html'),
  html: resolve(REPO, 'tz-demo/NW-ТЗ-автопроверка.html'),
  registry: resolve(REPO, 'tz-demo/data/registry.json'),
};
const ready = {
  build: resolve(HERE, 'tz-demo/tools/build.mjs'),
  page: resolve(HERE, 'tz-demo/src/index.html'),
  check: resolve(HERE, 'check-outline.mjs'),
};
const base = { build: resolve(HERE, 'diff/orig-build.mjs'), page: resolve(HERE, 'diff/orig-index.html') };
const patch = { build: resolve(HERE, 'diff/build.diff'), page: resolve(HERE, 'diff/page.diff') };

const same = (a, b) => Boolean(b) && readFileSync(a, 'utf8') === readFileSync(b, 'utf8');
const run = (command, args) => spawnSync(command, args, { cwd: REPO, encoding: 'utf8' });
// autocrlf выключен: у файлов демо концы строк LF, и наложение diff не должно их менять.
const git = (args) => run('git', ['-c', 'core.autocrlf=false', ...args]);

// Проверяет вхолостую, как ляжет патч: точно, со смещением строк (patch с нечётким контекстом) или никак.
const dryRun = (patchFile) => {
  if (git(['apply', '--check', patchFile]).status === 0) return { how: 'точно', apply: () => git(['apply', patchFile]) };
  if (run('patch', ['-p1', '--dry-run', '-i', patchFile]).status === 0) return { how: 'со смещением строк', apply: () => run('patch', ['-p1', '-i', patchFile]) };
  return null;
};

// 1. Решение по каждому файлу принимается до первой записи: при любой ошибке репозиторий остаётся нетронутым.
// marker — строка, которая появляется в файле только с этим изменением: по ней внесённое узнаётся и в изменённом файле.
const decide = (name, repoFile, { readyFile, baseFile, patchFile, marker }) => {
  if (same(repoFile, readyFile) || readFileSync(repoFile, 'utf8').includes(marker)) return { name, apply: () => undefined, note: 'уже внесён' };
  if (same(repoFile, baseFile)) return { name, apply: () => copyFileSync(readyFile, repoFile), note: 'внесён' };
  const plan = dryRun(patchFile);
  if (!plan) return null;
  return { name, apply: plan.apply, note: `внесён наложением diff (${plan.how})` };
};

const page = decide('Шаблон', repo.page, { readyFile: ready.page, baseFile: null, patchFile: patch.page, marker: 'id="outline-tree"' })
  ?? (same(repo.page, base.page)
    ? { error: 'В tz-demo/src/index.html нет правок вёрстки. Сначала внесите их по плану 2026-11-26-nw-tz-demo-layout-fix-plan.md: раскладка реестра построена на их CSS.' }
    : { error: `Diff шаблона не ложится на tz-demo/src/index.html: он сильнее отличается от ожидаемого. Объедините вручную с готовым файлом ${ready.page}.` });
const build = decide('Сборка', repo.build, { readyFile: ready.build, baseFile: base.build, patchFile: patch.build, marker: 'OUTLINE_TITLES' })
  ?? { error: `Diff сборки не ложится на tz-demo/tools/build.mjs. Объедините вручную с готовым файлом ${ready.build}.` };
const errors = [page, build].filter((item) => item.error);
if (errors.length) {
  for (const { error } of errors) console.error(error);
  process.exit(1);
}

// 2. Запись, пересборка и проверка.
for (const item of [page, build]) {
  item.apply();
  console.log(`${item.name}: ${item.note}.`);
}
const built = run(process.execPath, [repo.build]);
process.stdout.write(built.stdout);
if (built.status !== 0) {
  console.error(built.stderr || 'Сборка не удалась.');
  process.exit(1);
}
const check = spawnSync(process.execPath, [ready.check, chrome, repo.html, resolve(HERE, 'shots-repo'), repo.registry], { cwd: HERE, encoding: 'utf8' });
process.stdout.write(check.stdout);
console.log(check.status === 0 ? 'Готово: оглавление внесено, проверка пройдена.' : `Оглавление внесено, но проверка не пройдена (код ${check.status}).`);
process.exitCode = check.status === 0 ? 0 : 1;
````
