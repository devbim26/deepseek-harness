# Демо проверки ТЗ — пакет проверок: манифест ревизий, поле `rev` и список «ТЗ» — предусловие плана ревизий

**Цель:** внести ту часть проекта [«пакет проверок, журнал прогонов и ревизии ТЗ»](2026-11-27-nw-tz-demo-package-runs-design.md), без которой не начинается [план учёта изменений при новой ревизии ТЗ](2026-11-27-nw-tz-demo-tz-revisions-plan.md): манифест ревизий, поле `rev` у записи реестра, список «ТЗ» на «Обзоре», числа документа из выбранной ревизии и модель состояния `state.tz` / `state.package`.

**Почему это отдельный план.** План ревизий требует эти интерфейсы как предусловие ([Global Constraints](../2026-11-27-nw-tz-demo-tz-revisions-plan.md), задача 0 шаг 1): без манифеста, поля `rev` и списка «ТЗ» он останавливается на первом шаге. Сам проект «пакет проверок» имеет только проект, не план реализации; здесь вносится его ревизионная часть — та, что в самом проекте идёт первой («Порядок работ», раздел «Риски»: сначала манифест ревизий, поле `rev`, список «ТЗ» и метки ревизии, затем пакет и журнал). Пакет проверок, журнал прогонов, метки `REV5` у записей и надписи экранов в этот объём не входят — они остаются за проектом «пакет проверок».

**Что проверяет план ревизий.** Шесть интерфейсов: `tz-demo/data/tz-revisions.json`; поле `rev` у записей реестра; функция проверки манифеста в `lib.mjs`; `DATA.tzRevisions` в данных страницы; `state.tz`, `state.package`, `state.filters.packageOnly`; список «ТЗ» с идентификатором `tz-select`.

## Global Constraints

- Проект: [2026-11-27-nw-tz-demo-package-runs-design.md](2026-11-27-nw-tz-demo-package-runs-design.md), разделы 4 (модель данных), 5 (манифест и `rev`), 6 (список «ТЗ»), 7 (числа из выбранной ревизии), 9 (сборка страницы). При расхождении плана с проектом верен проект.
- Меняются только `tz-demo/tools/lib.mjs`, `tz-demo/tools/build-registry.mjs`, `tz-demo/tools/build.mjs`, `tz-demo/src/index.html`, новый `tz-demo/data/tz-revisions.json` и пересобранная `tz-demo/NW-ТЗ-автопроверка.html`.
- Не меняются: `tz-demo/tools/make-demo-facts.mjs`, `verify-quotes.mjs`, `dump-body.mjs`, `build-run-report.mjs` — приложение З плана ревизий ищет в них якоря; `tz-demo/data/buildings.json`, `orig.json`, `demo-facts.json`, `approvals.json`; `tz-demo/runs/**`.
- `tz-demo/data/registry.json` пересобирается: единственное отличие — добавленное поле `rev` у 1063 записей; ни одна другая строка файла не меняется.
- Поле `rev` у записи реестра стоит сразу после `id` — так его кладёт приложение Ж плана ревизий, и пересборка реестра после этого плана обязана дать байт в байт тот же `registry.json`.
- Номер идентификатора записи — номер текущей ревизии из манифеста: `ТЗ5-0001`.
- Идентификаторы записей, их порядок и все прочие поля реестра не меняются: меняется только добавленное поле `rev`.
- Проверяющие скрипты живут вне репозитория, в `$SCRATCH`. `$SCRATCH` не сохраняется между вызовами оболочки: перед командами задач задать `SCRATCH="$(cygpath -u "$TEMP")/nw-tz-rev"`. Пути в аргументах Node — windows-видом: `"$(cygpath -m "$SCRATCH/…")"`.
- Все команды выполняются в Git Bash из корня репозитория `Harness`.
- Коммит, индекс и push — только по отдельному указанию пользователя. Файлы не перемещаются.
- Концы строк — LF; каждый файл заканчивается ровно одним переводом строки.

## Файлы

| Файл | Роль |
|---|---|
| `tz-demo/data/tz-revisions.json` | Манифест ревизий ТЗ — номера, даты и объём документа (задача 1) |
| `tz-demo/tools/lib.mjs` | `loadManifest()` и её помощники — блок, который переносится на место метки в приложении А плана ревизий (задача 1) |
| `tz-demo/tools/build-registry.mjs` | Номер ревизии из манифеста: префикс идентификатора и поле `rev` записи (задача 1) |
| `tz-demo/tools/build.mjs` | Манифест в данные страницы, проверка `rev` записи, строка итога сборки (задача 1, задача 2) |
| `tz-demo/src/index.html` | Список «ТЗ», числа выбранной ревизии, модель состояния (задача 2) |

---

### Task 1: Манифест ревизий, поле `rev`, сборка

**Files:**
- Create: `tz-demo/data/tz-revisions.json`
- Modify: `tz-demo/tools/lib.mjs`, `tz-demo/tools/build-registry.mjs`, `tz-demo/tools/build.mjs`

- [ ] **Step 1: Манифест ревизий**

Записать `tz-demo/data/tz-revisions.json` — отформатированное `JSON.stringify(массив, null, 1)` с переводом строки в конце:

```json
[
 {
  "n": 5,
  "name": "ТЗ по жилым домам",
  "date": "06.08.2026",
  "pages": 292,
  "firstTextPage": 6,
  "textPages": 47,
  "appendices": 38
 }
]
```

- [ ] **Step 2: `lib.mjs` — функция проверки манифеста**

В `tz-demo/tools/lib.mjs` рядом с началом файла, после `export const ROOT`, добавить `export const DATA = resolve(ROOT, 'tz-demo', 'data');` и отдельным блоком — функцию проверки манифеста с её помощниками (приложение А). Блок переносится на место метки в `lib.mjs` плана ревизий без правок: он не использует ничего, кроме `DATA`, `readFileSync` и `ROOT`.

Правила проверки (проект, раздел 5) — сборка останавливается с сообщением, называющим ревизию и поле:

1. файл — не непустой массив;
2. `n` — не целое положительное число или не больше номера предыдущей ревизии;
3. `name` — пустая строка или `date` не в виде `ДД.ММ.ГГГГ`;
4. `pages`, `firstTextPage`, `textPages` или `appendices` — не целое положительное число;
5. страницы основного текста выходят за пределы документа: `firstTextPage + textPages − 1 > pages`.

- [ ] **Step 3: `build-registry.mjs` — номер ревизии и поле `rev`**

Текущая ревизия — последняя в манифесте. Её номер задаёт префикс идентификатора (`ТЗ5-0001`) и значение поля `rev` у каждой записи. Поле `rev` в записи стоит сразу после `id`.

- [ ] **Step 4: `build.mjs` — манифест в данные страницы, проверка `rev`, строка итога**

`build.mjs` читает манифест правилами 1–5, останавливается, если `rev` какой-либо записи — не номер ревизии из манифеста, и передаёт массив `tzRevisions` в данные страницы. Сборка печатает строку:

```
Ревизии ТЗ: 1; текущая — ревизия 5 от 06.08.2026, 292 страницы; записи с rev 5: 1063
```

- [ ] **Step 5: Пересобрать и сверить**

```bash
node tz-demo/tools/build-registry.mjs | head -2
node tz-demo/tools/make-demo-facts.mjs > /dev/null && node tz-demo/tools/build.mjs | grep "Ревизии ТЗ"
node -e "const r=require('node:fs').readFileSync('tz-demo/data/registry.json','utf8');console.log((r.match(/\"rev\": 5/g)||[]).length)"
git diff --stat -- tz-demo/data/registry.json tz-demo/data/orig.json tz-demo/data/demo-facts.json
```

Expected: `Реестр: 1063 записей из 6 файлов; отклонено 0; предупреждений по числам 0`; строка «Ревизии ТЗ: 1; текущая — ревизия 5 от 06.08.2026, 292 страницы; записи с rev 5: 1063»; `1063`; в `git diff --stat` — только `registry.json` (добавлено поле `rev` в 1063 записях), `orig.json` и `demo-facts.json` не менялись.

---

### Task 2: Страница — список «ТЗ» и числа выбранной ревизии

**Files:**
- Modify: `tz-demo/src/index.html`, `tz-demo/tools/build.mjs`

- [ ] **Step 1: Данные страницы**

`build.mjs` передаёт в данные страницы `tzRevisions` — массив ревизий манифеста — и больше не передаёт `meta`. Строка `meta` из данных страницы удаляется: её место занимает массив ревизий.

- [ ] **Step 2: Список «ТЗ»**

В панели «Объект проверки» на «Обзоре» после списка «Здание» — третий список с подписью «ТЗ», идентификатор `tz-select`. Варианты идут от ранней ревизии к поздней, по умолчанию выбрана последняя. Надпись варианта: `Ревизия 5 от 06.08.2026`. Значение варианта — позиция ревизии в списке, начиная с нуля: смена выбора записывает позицию в `state.tz`.

- [ ] **Step 3: Числа и надписи из выбранной ревизии**

Надпись над заголовком «Обзора», КПИ (число страниц, страниц текста с требованиями, приложений), строка об источнике и карточка «ТЗ» на «Подходе» берут числа из выбранной ревизии, а не из констант страницы:

| Где | Текст | Поля ревизии |
|---|---|---|
| Надпись над заголовком «Обзора» | «ТЗ по жилым домам · ревизия 5 от 06.08.2026» | `name`, `n`, `date` |
| КПИ — три из пяти | 292 · 47 · 38 | `pages`, `textPages`, `appendices` |
| Строка об источнике | «Основной текст с требованиями — страницы 6–52, приложения 1–38 — страницы 53–292. Требования в реестре приведены дословно.» | `firstTextPage`, `textPages`, `appendices`, `pages` |
| «Подход», карточка «ТЗ» | «292 страницы текста, таблиц и 38 приложений. Вручную их читают выборочно, и следа проверки не остаётся.» | `pages`, `appendices` |

- [ ] **Step 4: Модель состояния**

В `state` появляются `tz` — позиция выбранной ревизии в `DATA.tzRevisions`; `package` — множество идентификаторов записей пакета (пустое: пакет проверок — часть проекта «пакет проверок»); в `state.filters` появляется `packageOnly` — признак фильтра чипа пакета, `emptyFilters()` его возвращает. Сброс фильтров (`emptyFilters()`) сохраняет сброс `packageOnly`.

- [ ] **Step 5: Пересобрать и проверить страницу**

```bash
node tz-demo/tools/build.mjs | grep "Ревизии ТЗ"
node "$SCRATCH/check-revisions.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$(cygpath -m "$SCRATCH/shots-prereq")" "tz-demo/data" | tail -1
git diff --check -- tz-demo; git status --short -- tz-demo
```

Expected: строка «Ревизии ТЗ: 1; текущая — ревизия 5 от 06.08.2026, 292 страницы; записи с rev 5: 1063» и `Итог: нарушений 0 из 12` — список «ТЗ» (надписи, выбор по умолчанию), надпись над заголовком, КПИ, обход семи экранов и `window.__demoErrors`. Снимки — в `$SCRATCH/shots-prereq`.

Приёмочный скрипт — `$SCRATCH/check-page-prereq.mjs` (отдельная копия `$SCRATCH/check-revisions.mjs` плана ревизий: данные ревизии читаются из плоской раскладки `tz-demo/data`, пока файлы не переехали в `tz-demo/data/revisions/<номер>/`).

---

### Task 3: Отказы на испорченных копиях манифеста

**Files:**
- Test: копия `$SCRATCH/work`; скрипт — приложение Б.

- [ ] **Step 1: Копия и скрипт отказов**

Скопировать дерево в `$SCRATCH/work` — инструменты считают корень по своему расположению, поэтому копия самостоятельна:

```bash
rm -rf "$SCRATCH/work"; mkdir -p "$SCRATCH/work/tz-demo" "$SCRATCH/work/NW_documents_raw/TZ"
cp -r tz-demo/tools tz-demo/src tz-demo/data "$SCRATCH/work/tz-demo/"; cp NW_documents_raw/TZ/tz_full_text.txt "$SCRATCH/work/NW_documents_raw/TZ/"
```

Скрипт отказов — вне репозитория, в `$SCRATCH/broken-manifest.mjs` (приложение Б): он запускается из `$SCRATCH/work`, портит по одному правилу манифест или запись реестра, запускает `node tz-demo/tools/build.mjs`, сверяет сообщение и код выхода, восстанавливает файлы. Случаи: не массив; пустой массив; `n` — не целое положительное число; `n` — не больше номера предыдущей ревизии; `name` — пустая строка; `date` — не в виде `ДД.ММ.ГГГГ`; `pages` — не целое положительное число; `firstTextPage + textPages − 1 > pages`; `rev` записи — не номер ревизии из манифеста.

- [ ] **Step 2: Прогон**

```bash
cd "$SCRATCH/work" && node "$(cygpath -m "$SCRATCH/broken-manifest.mjs")" | tail -1
```

Expected: `Итог: нарушений 0 из 9` — каждый отказ останавливает сборку с сообщением, называющим ревизию и поле.

---

## Приложение А. Блок `lib.mjs` — манифест ревизий

Блок переносится на место метки в приложении А плана ревизий без правок. Имена помощников (`isPositiveInt`, `isFilledText`, `isDateText`) не совпадают с именами в приложении А (`isPositive`, `isText`) — блок можно вставлять рядом с ними.

```js
// Манифест ревизий ТЗ: единственное место, где записаны номер, дата и объём документа.
export const MANIFEST_PATH = resolve(DATA, 'tz-revisions.json');

const isPositiveInt = (value) => Number.isInteger(value) && value > 0;
const isFilledText = (value) => typeof value === 'string' && value.trim().length > 0;
const isDateText = (value) => typeof value === 'string' && /^\d{2}\.\d{2}\.\d{4}$/.test(value.trim());

/** Читает манифест ревизий ТЗ и проверяет его по правилам 1–5 проекта «пакет проверок». */
export function loadManifest() {
  let raw;
  try {
    raw = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  } catch (error) {
    throw new Error(`Манифест ревизий ТЗ: файл не читается как JSON — ${error.message}`);
  }
  if (!Array.isArray(raw) || !raw.length) throw new Error('Манифест ревизий ТЗ: должен быть непустой массив ревизий');
  const revisions = [];
  for (const entry of raw) {
    const n = entry?.n;
    const at = `Ревизия ${n ?? '?'}`;
    if (!isPositiveInt(n)) throw new Error(`${at}: n — не целое положительное число`);
    const previous = revisions.at(-1);
    if (previous && n <= previous.n) throw new Error(`${at}: n — не больше номера предыдущей ревизии (${previous.n})`);
    if (!isFilledText(entry.name)) throw new Error(`${at}: name — пустая строка`);
    if (!isDateText(entry.date)) throw new Error(`${at}: date — не в виде ДД.ММ.ГГГГ`);
    for (const field of ['pages', 'firstTextPage', 'textPages', 'appendices']) {
      if (!isPositiveInt(entry[field])) throw new Error(`${at}: ${field} — не целое положительное число`);
    }
    if (entry.firstTextPage + entry.textPages - 1 > entry.pages) {
      throw new Error(`${at}: страницы основного текста выходят за пределы документа`);
    }
    revisions.push(entry);
  }
  return revisions;
}
```

## Приложение Б. `$SCRATCH/broken-manifest.mjs`

Запускается из `$SCRATCH/work`.

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const manifestPath = 'tz-demo/data/tz-revisions.json';
const registryPath = 'tz-demo/data/registry.json';
const goodManifest = readFileSync(manifestPath, 'utf8');
const goodRegistry = readFileSync(registryPath, 'utf8');
const run = (args) => {
  const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
  return { code: result.status, out: result.stdout + result.stderr };
};
const cases = [
  ['манифест — не массив', manifestPath, goodManifest, (m) => ({ m }), ['tz-demo/tools/build.mjs'], 'должен быть непустой массив'],
  ['манифест — пустой массив', manifestPath, goodManifest, (m) => [], ['tz-demo/tools/build.mjs'], 'должен быть непустой массив'],
  ['n — не целое положительное число', manifestPath, goodManifest, (m) => { m[0].n = 0; return m; }, ['tz-demo/tools/build.mjs'], 'n — не целое положительное число'],
  ['n — не больше номера предыдущей ревизии', manifestPath, goodManifest, (m) => { m[0].n = 4; m.push({ ...m[0], n: 4 }); return m; }, ['tz-demo/tools/build.mjs'], 'не больше номера предыдущей ревизии'],
  ['name — пустая строка', manifestPath, goodManifest, (m) => { m[0].name = '  '; return m; }, ['tz-demo/tools/build.mjs'], 'name — пустая строка'],
  ['date — не в виде ДД.ММ.ГГГГ', manifestPath, goodManifest, (m) => { m[0].date = '6.8.2026'; return m; }, ['tz-demo/tools/build.mjs'], 'date — не в виде ДД.ММ.ГГГГ'],
  ['pages — не целое положительное число', manifestPath, goodManifest, (m) => { m[0].pages = 0; return m; }, ['tz-demo/tools/build.mjs'], 'pages — не целое положительное число'],
  ['страницы текста за пределами документа', manifestPath, goodManifest, (m) => { m[0].textPages = 300; return m; }, ['tz-demo/tools/build.mjs'], 'страницы основного текста выходят за пределы документа'],
  ['rev записи — не номер ревизии из манифеста', registryPath, goodRegistry, (r) => { r[0].rev = 9; return r; }, ['tz-demo/tools/build.mjs'], 'rev «9» — такого номера ревизии нет в манифесте'],
];
let bad = 0;
for (const [name, path, good, corrupt, args, needle] of cases) {
  const json = JSON.parse(good);
  const value = corrupt(json);
  writeFileSync(path, `${JSON.stringify(value, null, 1)}\n`);
  const result = run(args);
  writeFileSync(path, good);
  const line = result.out.split('\n').find((item) => item.includes('Error') || /Ревизия|Манифест|Реестр/.test(item)) ?? '';
  const ok = result.code === 1 && result.out.includes(needle);
  if (!ok) bad += 1;
  console.log(`${ok ? '  порядок ' : '  НАРУШЕНО'}  ${name} — код ${result.code}: ${line.replace(/^Error: /, '').slice(0, 140)}`);
}
writeFileSync(manifestPath, goodManifest);
writeFileSync(registryPath, goodRegistry);
console.log(`Итог: нарушений ${bad} из ${cases.length}`);
```

## Риски

- Якоря приложения З плана ревизий и правки задачи 3 рассчитаны на текущие файлы. Этот план не меняет `make-demo-facts.mjs`, `verify-quotes.mjs`, `dump-body.mjs`, `build-run-report.mjs` — их якоря остаются в силе. `lib.mjs`, `build-registry.mjs`, `build.mjs` и `src/index.html` планом ревизий заменяются целиком (приложения А, Ж, И и задача 3), поэтому правки этого плана в них не мешают.
- Приложение О плана ревизий опирается на `#tz-select`, `#reg-count`, `.summary-tile`, `#kpis .kpi:nth-child(3) b`, `.overview .eyebrow` и `#dash-panel .dash-state`. Этот план сохраняет все эти элементы; надпись `.overview .eyebrow` становится собираемой из ревизии — её текст при одной ревизии прежний.
- `state.package` и `state.filters.packageOnly` появляются без интерфейса пакета: пакет проверок — часть проекта «пакет проверок». Здесь они нужны плану ревизий — он пересобирает выборку и фильтры при смене ревизии.
- Идентификатор записи реестра получает префикс номера текущей ревизии. Пока в манифесте одна ревизия 5, идентификаторы не меняются; `registry.json` после этого плана отличается от прежнего только полем `rev`.

## Состояние на 27.11.2026

План выполнен полностью: задачи 1–3 приняты проверкой. Всё внесено в рабочее дерево без коммита и без индекса.

**Что сделано сверх этого плана.** После него выполнен [план ревизий ТЗ](2026-11-27-nw-tz-demo-tz-revisions-plan.md) (задачи 0–7). Он меняет раскладку данных и модель данных страницы, поэтому план [«пакет проверок»](2026-11-27-nw-tz-demo-package-runs-plan.md) сверяет дерево, оставшееся после обоих планов.

**Что нужно учесть при сверке (задача 4а другого плана).**

| Ожидание другого плана | Факт после обоих планов |
|---|---|
| `tz-demo/data/registry.json`, `orig.json` | переехали в `tz-demo/data/revisions/5/` — `check-rules.mjs` должен указывать на `revisions/5/registry.json` и `revisions/5/orig.json` |
| Отказ по `rev`: «Реестр: у записи ТЗ5-0001 поле rev «4» — такого номера ревизии нет в манифесте» | сборка страницы заменена приложением И плана ревизий: «Ревизия 5: у записи ТЗ5-0001 rev 4 — не номер ревизии из манифеста не позже 5» |
| Строка сборки реестра без «(ревизия 5)» | «Реестр: 1063 записей из 6 файлов (ревизия 5); отклонено 0; предупреждений по числам 0» |
| Функция полного имени ревизии `tzName(revision)` | `revisionLabel(rev)`; надпись варианта списка — `revisionOption(rev)` |
| Идентификатор карточки «ТЗ» на «Подходе» `#approach-tz-text` | `#approach-tz` |
| `#overview-eyebrow`, `#source-line` | совпадают |
| `state.package`, `packageOnly` — добавить | уже есть, дублировать не надо |
| Данные страницы: `DATA.parts`, `DATA.records`, … | `DATA = { tzRevisions, revisions, buildings }`; записи выбранной ревизии лежат в `revisions[state.tz]`, в шаблоне доступны под теми же именами `parts`, `records`, `outline`, `orig`, `approvals` — их переприсваивает `applyRevision()` |

**Проверено чужим скриптом.** `check-rules.mjs` другого плана, запущенный на копии дерева с исправленными путями: правила манифеста — 0 нарушений (сообщения `loadManifest()` совпадают с ожидаемыми дословно); расходится только формулировка отказа по `rev` — см. таблицу.

**Проверки.** Тесты 16 из 16; реестр, оригиналы и демо-результаты ревизии 5 побайтно равны прежним файлам; страница с одной ревизией — 0 нарушений из 9; с двумя ревизиями в копии — 0 из 38; отказы манифеста — 9 из 9, отказы конфигурации и идентификаторов — 11 из 11.
