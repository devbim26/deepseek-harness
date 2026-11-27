# «Обзор»: выбор здания и дашборд проверок — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** на экране «Обзор» демо выбирается здание — квартал, затем здание, — видны загруженные комплекты чертежей и состояние проверок по ТЗ; проверки разделов проекта без комплектов получают состояние «нет данных» на «Проверках», «Реестре» и «Трассировке».

**Architecture:** новый файл `tz-demo/data/buildings.json` описывает кварталы, дома и комплекты; `build.mjs` проверяет его шестью правилами и кладёт в данные страницы как `DATA.buildings`. Шаблон считает обеспеченность по разделу проекта: машинная проверка (A–C) обеспечена, когда у выбранного дома есть раздел дома с тем же `domain`; необеспеченные получают вердикт «∅ Нет данных», который задан домом, а не прогоном. Дашборд «Проверки по дому» заменяет диаграмму «Кто проверяет требования», полоса прогона удаляется.

**Tech Stack:** Node.js 24+, HTML, CSS (grid, flex, медиазапросы), JavaScript без библиотек, Google Chrome (проверяющий скрипт ведёт его по протоколу отладки).

## Global Constraints

- Спека: [2026-11-27-nw-tz-demo-overview-dashboard-design.md](2026-11-27-nw-tz-demo-overview-dashboard-design.md). При расхождении плана со спекой верна спека.
- Числа спеки — реестр ревизии 5: 1063 записи; машинные A–C — 896; обеспечено 614 (АР 370, ОВ 122, ВК 79, КР 43); без комплектов 282 (ЭОМ 144, СС 65, Общие 62, АППЗ 7, ГО 2, Эксплуатация 2); согласования D — 126 (выполнено 6, в работе 7, ожидают 3, вне чек-листа 110); экспертиза E — 41; после прогона ✓ 597 · ✗ 11 · – 6; по АР ✓ 358 · ✗ 8 · – 4. Имена строк разделов проекта — точные значения `DOMAINS` («Общие», «Эксплуатация»).
- Меняются только `tz-demo/data/buildings.json`, `tz-demo/tools/build.mjs`, `tz-demo/src/index.html` и пересобранный `tz-demo/NW-ТЗ-автопроверка.html`; собранная страница руками не правится.
- Правки разделителей и окна «Оригинал в ТЗ» лежат в рабочем дереве не закоммиченными; этот проект вносится поверх них. `initSplitter`, `openInRegistry`, диалог оригинала не трогать.
- Коммит, индекс и push — только по отдельному указанию пользователя.
- Концы строк — LF; каждый файл заканчивается ровно одним переводом строки.
- Проверяющий скрипт живёт вне репозитория, в `$SCRATCH`. `$SCRATCH` не сохраняется между вызовами оболочки: перед командами задач задать `SCRATCH="$(cygpath -u "$TEMP")/nw-tz-overview"`.
- Все команды выполняются в Git Bash из корня репозитория `Harness`.
- `demo-facts.json`, `make-demo-facts.mjs`, `registry.json`, `approvals.json`, `orig.json` не меняются; иллюстративные вердикты по необеспеченным проверкам (275 «соответствует», 4 отклонения, 3 «неприменимо») остаются в данных, страница их не показывает.

## Файлы

| Файл | Роль |
|---|---|
| `tz-demo/data/buildings.json` | Новый файл данных здания (задача 1) |
| `tz-demo/tools/build.mjs` | Чтение, проверка и передача `buildings`, строка итога (задача 2) |
| `tz-demo/src/index.html` | Панель объекта и дашборд на «Обзоре», состояние «нет данных» (задачи 3–4) |
| `tz-demo/NW-ТЗ-автопроверка.html` | Собранная страница, пересборка после задач 2 и 4 |
| `$SCRATCH/check-overview.mjs` | Проверяющий скрипт — приложение А (задача 5) |

---

### Task 1: Данные здания `buildings.json`

**Files:**
- Create: `tz-demo/data/buildings.json`

**Interfaces:**
- Produces: массив кварталов `[{ name, houses: [{ name, sections: [{ mark, domain?, files: [{ label, sheets, file }] }] }] }]`. Пока один дом «7.3» в квартале «Квартал 7». `domain` — значение из `DOMAINS`; у раздела АИ поля нет (нет соответствия в реестре). Имена файлов — из локального хранилища `NW_documents_raw/drawings`; числа листов — таблица «Состав дома 7.3» спеки.

- [ ] **Step 1: Записать файл**

```json
[
  {
    "name": "Квартал 7",
    "houses": [
      {
        "name": "7.3",
        "sections": [
          { "mark": "АР", "domain": "АР", "files": [
            { "label": "выпуск", "sheets": 100, "file": "21.08_2025-7.3-АР.pdf" },
            { "label": "изм. 1", "sheets": 56, "file": "21.08_2025-7.3-АР изм.1.pdf" },
            { "label": "изм. 2", "sheets": 31, "file": "21.08_2025-7.3-АР изм.2.pdf" },
            { "label": "изм. 3", "sheets": 6, "file": "21.08_2025-7.3-АР изм.3.pdf" },
            { "label": "изм. 4", "sheets": 2, "file": "21.08_2025-7.3-АР изм.4.pdf" },
            { "label": "изм. 5", "sheets": 3, "file": "21.08_2025-7.3-АР изм.5.pdf" }
          ] },
          { "mark": "ОВ", "domain": "ОВ", "files": [
            { "label": "выпуск", "sheets": 74, "file": "21.08-2025-7.3-ОВ.pdf" }
          ] },
          { "mark": "ВК", "domain": "ВК", "files": [
            { "label": "выпуск", "sheets": 73, "file": "21.08_2025-7.3-ВК.pdf" }
          ] },
          { "mark": "АИ", "files": [
            { "label": "изм. 1", "sheets": 135, "file": "05.05_2026-7.3-АИ изм.1.pdf" }
          ] },
          { "mark": "КЖ1", "domain": "КР", "files": [
            { "label": "выпуск", "sheets": 17, "file": "05-01-2026-1Пр-КЖ1.pdf" }
          ] },
          { "mark": "КЖ2", "domain": "КР", "files": [
            { "label": "выпуск", "sheets": 69, "file": "05-01-2026-1Пр-КЖ2.pdf" }
          ] },
          { "mark": "КЖ3", "domain": "КР", "files": [
            { "label": "выпуск", "sheets": 210, "file": "05-01-2026-1Пр-КЖ3.pdf" }
          ] },
          { "mark": "КЖ4", "domain": "КР", "files": [
            { "label": "выпуск", "sheets": 41, "file": "05-01-2026-1Пр-КЖ4.pdf" }
          ] },
          { "mark": "КЖ5", "domain": "КР", "files": [
            { "label": "выпуск", "sheets": 27, "file": "05_01_2026-1Пр-7.3-КЖ5.pdf" }
          ] },
          { "mark": "КЖ6", "domain": "КР", "files": [
            { "label": "выпуск", "sheets": 28, "file": "21.08_2025-7.3-КЖ6.pdf" }
          ] }
        ]
      }
    ]
  }
]
```

- [ ] **Step 2: Сверить числа**

```bash
node -e "const b=require('./tz-demo/data/buildings.json');const h=b[0].houses[0];const f=h.sections.reduce((s,x)=>s+x.files.length,0);const p=h.sections.reduce((s,x)=>s+x.files.reduce((t,y)=>t+y.sheets,0),0);console.log(h.sections.length,f,p)"
```

Expected: `10 15 872`.

---

### Task 2: Сборка — чтение, проверка, строка итога

**Files:**
- Modify: `tz-demo/tools/build.mjs`

**Interfaces:**
- Consumes: `data/buildings.json` (задача 1), `DOMAINS` из `tools/lib.mjs`, `data/registry.json`.
- Produces: `DATA.buildings` — тот же массив без изменений; строка итога в stdout; при нарушении любого из шести правил — выход с кодом 1 и сообщением, называющим запись.

- [ ] **Step 1: Импорт `DOMAINS` и комментарий входов**

В строке импорта: `import { DOMAINS, PARTS, ROOT } from './lib.mjs';`. Строка комментария входов: `// Вход: data/registry.json и data/orig.json (build-registry.mjs), data/demo-facts.json (make-demo-facts.mjs), data/approvals.json, data/buildings.json.`

- [ ] **Step 2: Блок чтения и проверки после `approvalsFile`**

```js
// Данные здания для «Обзора»: массив кварталов. Правила проверки — в проекте
// .agents/plans/2026-11-27-nw-tz-demo-overview-dashboard-design.md («Сборка страницы»).
const buildings = readJson('buildings.json', 'buildings.json');
const failBuilding = (message) => {
  console.error(`buildings.json: ${message}`);
  process.exit(1);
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
```

- [ ] **Step 3: `buildings` в payload**

После строки `outline,` добавить `buildings,`.

- [ ] **Step 4: Строка итога перед последним `console.log`**

```js
// Итог по единственному дому файла: состав комплекта и обеспеченность машинными проверками.
const plural = (n, one, few, many) => {
  const m10 = n % 10;
  const m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
};
const house = buildings[0].houses[0];
const houseDomains = new Set(house.sections.filter((section) => section.domain).map((section) => section.domain));
const machineRecords = records.filter((record) => ['A', 'B', 'C'].includes(record.cls));
const providedChecks = machineRecords.filter((record) => houseDomains.has(record.domain)).length;
const houseFiles = house.sections.reduce((sum, section) => sum + section.files.length, 0);
const houseSheets = house.sections.reduce((sum, section) => sum + section.files.reduce((pages, file) => pages + file.sheets, 0), 0);
console.log(`${buildings[0].name} → ${house.name} — ${house.sections.length} ${plural(house.sections.length, 'раздел', 'раздела', 'разделов')}, ${houseFiles} ${plural(houseFiles, 'файл', 'файла', 'файлов')}, ${houseSheets} ${plural(houseSheets, 'страница', 'страницы', 'страниц')}; обеспечено ${providedChecks} машинных проверок из ${machineRecords.length}, без комплектов ${machineRecords.length - providedChecks}`);
```

- [ ] **Step 5: Пересобрать**

```bash
node tz-demo/tools/build.mjs | grep -E "Квартал|Собрано"
```

Expected: `Квартал 7 → 7.3 — 10 разделов, 15 файлов, 872 страницы; обеспечено 614 машинных проверок из 896, без комплектов 282`.

- [ ] **Step 6: Подтвердить шесть правил на испорченных копиях**

Для каждого правила — скрипт копирует `buildings.json`, портит его, запускает сборку и восстанавливает файл. Проверить по одному разу (в цикле вручную или отдельными командами); каждая сборка должна завершиться кодом 1 с ожидаемым сообщением:

| Правило | Порча | Ожидаемое сообщение начинается с |
|---|---|---|
| 1 | `[]` вместо массива | `buildings.json: файл должен быть непустым массивом` |
| 2 | у квартала `"name": ""` | `пустое name` |
| 2б | два квартала с одним именем | `имя квартала повторяется` |
| 3 | `"houses": []` | `пустой houses` |
| 4 | второй дом в квартале | `второй дом` |
| 5 | `"mark": ""` | `пустая mark` |
| 5б | `"domain": "ХХ"` | `вне DOMAINS` |
| 6 | `"sheets": 0` | `sheets — не целое положительное` |

После проверок — рабочая пересборка (шаг 5) и `git status --short -- tz-demo/data/buildings.json` показывает только новый файл без изменений.

---

### Task 3: Шаблон — «Обзор»: панель объекта и дашборд

**Files:**
- Modify: `tz-demo/src/index.html`

**Interfaces:**
- Consumes: `DATA.buildings` (задача 2), `openInRegistry(filters)` (принимает `{ domain: new Set([…]) }` без изменений), `state.run`.
- Produces: `state.quarter`/`state.house`, `houseOf()`, `applyHouse()`, `houseDomainSet`, `isMachineRecord()`, новый `outcomeOf(record)` с вердиктом `nd`; `renderObjectPanel()`, `renderDashboard()`; действия `open-domain`. Входы с дашборда: строка раздела → `openInRegistry({ domain })`, «Машина» → `show('checks')`, «Согласования» → `show('approvals')`, «Экспертиза» → `filter-class E`.

- [ ] **Step 1: CSS — убрать `.run-strip*`, `.donut*`, `.legend*`, `.dot` остаётся; добавить стили панелей**

Вместо блока «Экран „Обзор"» после `.kpis`:

```css
.object-panel { margin-top: var(--s5); padding: var(--s4) var(--s5); display: grid; gap: var(--s3); }
.object-picks { display: flex; align-items: center; flex-wrap: wrap; gap: var(--s3) var(--s5); }
.object-picks label { display: inline-flex; align-items: center; gap: var(--s2); font-size: 13px; color: var(--ink-3); }
.object-picks select { padding: 6px 10px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); background: var(--surface); font: inherit; color: var(--ink); }
.object-total { margin-left: auto; font-size: 13px; color: var(--ink-2); white-space: nowrap; }
.kits { display: flex; flex-wrap: wrap; gap: var(--s2); }
.kit { padding: 4px 10px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg); color: var(--ink-2); font-size: 13px; font-weight: 600; white-space: nowrap; cursor: default; }
.dash-panel { padding: var(--s5); display: flex; flex-direction: column; gap: var(--s4); min-height: 0; }
.dash-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--s3); }
.dash-state { font-size: 13px; color: var(--ink-3); }
.dash-table { width: 100%; border-collapse: collapse; }
.dash-table th, .dash-table td { text-align: left; padding: var(--s2) 0; border-bottom: 1px solid var(--line); font-size: 13px; vertical-align: top; }
.dash-table th { font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: var(--ink-3); font-weight: 600; }
.dash-num { font-variant-numeric: tabular-nums; white-space: nowrap; }
.dash-label { font-size: 12px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-3); }
.dash-rows { display: grid; gap: 2px; min-height: 0; overflow: auto; }
.dash-row { display: grid; grid-template-columns: 110px minmax(0, 1fr) 76px auto; align-items: center; gap: var(--s3); width: 100%; padding: 6px 8px; border: 0; border-radius: var(--radius-sm); background: transparent; text-align: left; font-size: 13px; cursor: pointer; }
.dash-row:hover { background: var(--bg); }
.dash-row b { font-variant-numeric: tabular-nums; }
.dash-note { color: var(--ink-3); white-space: nowrap; }
.bar-hatch { background: repeating-linear-gradient(135deg, var(--na) 0 3px, var(--line) 3px 6px); }
```

- [ ] **Step 2: Разметка «Обзора»**

Левая колонка: `<div class="panel run-strip" id="run-strip"></div>` заменить на панель объекта:

```html
<div class="panel object-panel">
  <span class="example-label">Объект проверки</span>
  <div class="object-picks">
    <label>Квартал <select id="quarter-select" aria-label="Квартал"></select></label>
    <label>Здание <select id="house-select" aria-label="Здание"></select></label>
    <span class="object-total" id="object-total"></span>
  </div>
  <div class="kits" id="kits"></div>
</div>
```

Правая колонка: `<div class="panel donut-panel">…</div>` целиком заменить на `<div class="panel dash-panel" id="dash-panel"></div>`.

- [ ] **Step 3: Скрипт — данные, обеспеченность, вердикт «нет данных»**

В деструктуризации данных: `const { meta, parts, outline, records, approvals, orig, buildings } = DATA;`.

В `VERDICTS` добавить `nd: { label: 'Нет данных' }`; в `SYMBOL` — `nd: '∅'`.

Заменить `outcomeOf` и добавить рядом:

```js
const isMachineRecord = (record) => record.cls === 'A' || record.cls === 'B' || record.cls === 'C';
// Обеспеченность по разделу проекта: у выбранного дома есть раздел дома с тем же domain.
let houseDomainSet = new Set();
const houseOf = () => buildings[state.quarter].houses[state.house];
function applyHouse() {
  houseDomainSet = new Set(houseOf().sections.filter((section) => section.domain).map((section) => section.domain));
}
const outcomeOf = (record) => {
  if (isMachineRecord(record)) return houseDomainSet.has(record.domain) ? record.demo?.verdict ?? 'nd' : 'nd';
  return record.cls === 'D' ? 'approval' : 'manual';
};
```

В `state` добавить `quarter: 0, house: 0,` и после создания `state` вызвать `applyHouse();`.

Удалить `donutSvg()`, `renderRunStrip()`, `runCounts` остаётся. `renderOverview` — КПИ, затем `renderObjectPanel(); renderDashboard();` (блок легенды и доната удалить; `stats.autoShare` и `stats.docShare` удалить из `stats`).

```js
function renderObjectPanel() {
  const house = houseOf();
  $('#quarter-select').innerHTML = buildings.map((quarter, i) => `<option value="${i}"${i === state.quarter ? ' selected' : ''}>${esc(quarter.name)}</option>`).join('');
  $('#house-select').innerHTML = buildings[state.quarter].houses.map((item, i) => `<option value="${i}"${i === state.house ? ' selected' : ''}>${esc(item.name)}</option>`).join('');
  if (!house.sections.length) {
    $('#object-total').textContent = '';
    $('#kits').innerHTML = '<span class="note">Комплекты не загружены</span>';
    return;
  }
  const files = house.sections.reduce((sum, section) => sum + section.files.length, 0);
  const sheets = house.sections.reduce((sum, section) => sum + section.files.reduce((pages, file) => pages + file.sheets, 0), 0);
  $('#object-total').textContent = `${house.sections.length} ${plural(house.sections.length, 'раздел', 'раздела', 'разделов')} · ${files} ${plural(files, 'файл', 'файла', 'файлов')} · ${sheets} ${plural(sheets, 'страница', 'страницы', 'страниц')}`;
  $('#kits').innerHTML = house.sections.map((section) => {
    const rest = section.files.length - 1;
    const title = section.files.map((file) => `${section.mark}: ${file.label} — ${file.sheets} л. (${file.file})`).join('; ');
    return `<span class="kit" title="${esc(title)}">${esc(section.mark)} ${section.files[0].sheets} л.${rest ? ` + ${rest} изм.` : ''}</span>`;
  }).join('');
}
```

```js
function renderDashboard() {
  const done = state.run.status === 'done';
  const machineRecs = records.filter(isMachineRecord);
  const providedRecs = machineRecs.filter((record) => houseDomainSet.has(record.domain));
  const missingCount = machineRecs.length - providedRecs.length;
  const passCount = providedRecs.filter((record) => record.demo?.verdict === 'pass').length;
  const failCount = providedRecs.filter((record) => record.demo?.verdict === 'fail').length;
  const naCount = providedRecs.filter((record) => record.demo?.verdict === 'na').length;
  const dRecs = records.filter((record) => record.cls === 'D');
  const statusOfD = (record) => approvals.items.find((item) => `4.${item.n}` === record.section)?.status;
  const dDone = dRecs.filter((record) => statusOfD(record) === 'done').length;
  const dProgress = dRecs.filter((record) => statusOfD(record) === 'progress').length;
  const dPending = dRecs.filter((record) => statusOfD(record) === 'pending').length;
  const dOut = dRecs.length - dDone - dProgress - dPending;
  const eRecs = records.filter((record) => record.cls === 'E');
  const machineText = done
    ? `выполнено ${providedRecs.length} (✓ ${passCount} · ✗ ${failCount} · – ${naCount}); осталось ${missingCount} без комплектов`
    : `выполнено 0; осталось ${machineRecs.length}: ${providedRecs.length} готовы к проверке, ${missingCount} без комплектов`;
  const approvalText = `выполнено ${dDone}; осталось ${dRecs.length - dDone}: ${dProgress} в работе, ${dPending} ожидают, ${dOut} вне чек-листа`;
  const routes = [
    { label: 'Машина · классы A–C', total: machineRecs.length, text: machineText, attrs: 'data-go="checks"' },
    { label: 'Согласования · класс D', total: dRecs.length, text: approvalText, attrs: 'data-go="approvals"' },
    { label: 'Экспертиза · класс E', total: eRecs.length, text: `выполнено 0; осталось ${eRecs.length}`, attrs: 'data-action="filter-class" data-value="E"' },
  ];
  const byDomain = new Map();
  for (const record of machineRecs) {
    const row = byDomain.get(record.domain) ?? { total: 0, pass: 0, fail: 0, na: 0 };
    row.total += 1;
    if (record.demo && houseDomainSet.has(record.domain)) row[record.demo.verdict] += 1;
    byDomain.set(record.domain, row);
  }
  const domainRows = [...byDomain.entries()].sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0])).map(([domain, row]) => {
    const provided = houseDomainSet.has(domain);
    const bar = !provided
      ? `<i class="bar-hatch" style="width:100%"></i>`
      : done
        ? ['pass', 'fail', 'na'].map((verdict) => row[verdict] ? `<i class="seg-${verdict}" style="width:${pct(row[verdict], row.total)}%"></i>` : '').join('')
        : '';
    const checked = done && provided ? row.total : 0;
    const note = !provided ? 'нет комплектов' : done ? `✓ ${row.pass} · ✗ ${row.fail} · – ${row.na}` : 'готова к проверке';
    return `<button type="button" class="dash-row" data-action="open-domain" data-value="${esc(domain)}" title="Открыть раздел ${esc(domain)} в реестре">
      <b>${esc(domain)}</b><span class="bar">${bar}</span><span class="dash-num">${checked} / ${row.total}</span><span class="dash-note">${note}</span>
    </button>`;
  }).join('');
  const runState = state.run.status === 'running' ? 'Идёт проверка…' : done ? 'Прогон завершён' : 'Прогон ещё не запускался';
  $('#dash-panel').innerHTML = `
    <div class="dash-head">
      <div><h2>Проверки по дому ${esc(houseOf().name)}</h2><p class="dash-state">${runState}</p></div>
      <button type="button" class="btn btn-sm" data-go="checks">К проверкам</button>
    </div>
    <table class="dash-table">
      <thead><tr><th>Маршрут</th><th class="dash-num">Всего</th><th>Состав</th></tr></thead>
      <tbody>${routes.map((route) => `<tr>
        <th scope="row"><button type="button" class="link-btn" ${route.attrs}>${route.label}</button></th>
        <td class="dash-num"><b>${route.total}</b></td><td>${route.text}</td>
      </tr>`).join('')}</tbody>
    </table>
    <span class="dash-label">Машинные проверки по разделам проекта</span>
    <div class="dash-rows">${domainRows}</div>`;
}
```

В `startRun` завершение прогона: вместо `renderRunStrip()` — `if (state.screen === 'overview') renderOverview();` (перезапускать текущий экран не нужно: `renderChecks()` уже вызван).

Обработчики списков — рядом с другими обработчиками:

```js
$('#quarter-select').addEventListener('change', (event) => {
  state.quarter = Number(event.target.value);
  state.house = 0;
  applyHouse();
  renderObjectPanel();
  renderDashboard();
});
$('#house-select').addEventListener('change', (event) => {
  state.house = Number(event.target.value);
  applyHouse();
  renderObjectPanel();
  renderDashboard();
});
```

В карту действий добавить `'open-domain': () => openInRegistry({ domain: new Set([value]) }),`.

---

### Task 4: Шаблон — состояние «нет данных»

**Files:**
- Modify: `tz-demo/src/index.html`

**Interfaces:**
- Consumes: `outcomeOf` с `nd` из задачи 3.
- Produces: вкладка «Нет данных», шесть плиток сводки, причина в строке результата и карточке реестра, штриховка в «Трассировке», блок до запуска с домом и 614.

- [ ] **Step 1: CSS**

К вердиктам: `.verdict-nd { border: 1px dashed var(--line-strong); color: var(--ink-3); background: var(--surface); }`. К сегментам: `.seg-nd { background: repeating-linear-gradient(135deg, var(--na) 0 3px, var(--surface) 3px 6px); }`. Плитки: `.summary { grid-template-columns: repeat(6, minmax(0, 1fr)); }` (узкая раскладка `repeat(3, …)` остаётся).

- [ ] **Step 2: Проверки**

`RESULT_ORDER = { fail: 0, nd: 1, na: 2, pass: 3, approval: 4, manual: 5 };` (строки «нет данных» идут после отклонений).

`TABS` — после «Отклонений» вставить `{ id: 'nd', label: 'Нет данных' },`.

`resultView()`: фильтр `route` — только согласования и экспертиза: `state.resultFilter === 'route' ? ['approval', 'manual'].includes(outcomeOf(r)) : outcomeOf(r) === state.resultFilter`.

`resultRow()` — для `outcome === 'nd'`: факт «—», в графе доказательства причина, действия нет:

```js
const reason = `Комплекты раздела ${r.domain} не загружены`;
const isMachine = Boolean(r.demo) && outcome !== 'nd';
// … в графе факта: ${isMachine ? esc(r.demo.fact) : '—'}
// … в графе доказательства: ${outcome === 'nd' ? reason : isMachine ? esc(r.demo.evidence) : (approvalItem ? `${APPROVAL_STATUS[approvalItem.status]}: ${esc(approvalItem.note)}` : ROUTE_TEXT[outcome])}
```

`summaryTiles()` — шесть плиток: к существующим пяти между «неприменимо» и маршрутной добавить `{ tone: '', value: counts.nd ?? 0, label: 'нет данных' }`.

`renderChecks()` — в блоке `idle`: подпись экрана и текст блока:

```js
$('#checks-eyebrow').textContent = `Автопроверки · дом ${houseOf().name}`;
// … <b>Проверка дома ${esc(houseOf().name)} по ${providedCount} требованиям из ${machineCount} машинных</b>
```

где `providedCount = records.filter((r) => isMachineRecord(r) && houseDomainSet.has(r.domain)).length`, `machineCount = records.filter(isMachineRecord).length`. В разметке экрана «Проверки» дать подписи идентификатор: `<p class="eyebrow" id="checks-eyebrow">Автопроверки</p>`.

`updateRunLive()` — к счётчику хода добавить `${verdictChip('nd')} ${counts.nd ?? 0}`.

- [ ] **Step 3: Реестр**

`renderRegistryDetail()` — поле «Результат прогона»: для `outcomeOf(r) === 'nd'` — вердикт и причина независимо от статуса прогона:

```js
${outcomeOf(r) === 'nd'
  ? `${verdictChip('nd')}<p class="note" style="margin-top: var(--s1)">Комплекты раздела ${esc(r.domain)} не загружены</p>`
  : state.run.status === 'done' ? `…как сейчас…` : '<span class="note">Прогон ещё не запускался</span>'}
```

- [ ] **Step 4: Трассировка**

`renderTrace()`: легенда — `['pass', 'fail', 'na', 'nd', 'approval', 'manual']`; в ячейках — тот же список сегментов (`MACHINE_VERDICTS` без изменений: столбец «Вердикт машины» считает только ✓ ✗ –).

- [ ] **Step 5: Пересобрать**

```bash
node tz-demo/tools/build.mjs | tail -1
```

Expected: строка `Собрано: …\NW-ТЗ-автопроверка.html (… КБ)` без ошибок.

---

### Task 5: Приёмка в безголовом Chrome

**Files:**
- Test: `$SCRATCH/check-overview.mjs` (приложение А)
- Inspect: снимки в `$SCRATCH/shots`, `git diff --check`

Скрипт ведёт безголовый Chrome по сценариям таблицы приёмки спеки и выходит с кодом 1 при любом нарушении. Сценарии: «Обзор» (списки, десять меток, итог, нет полосы прогона и диаграммы), дашборд до прогона (896/614/282, 126/6/120, 41, десять строк, шесть «нет комплектов»), прогон с `prefers-reduced-motion` и дашборд после (✓ 597 · ✗ 11 · – 6; АР «✓ 358 · ✗ 8 · – 4» и «370 / 370»), «Проверки» после прогона (вкладка «Нет данных · 282», плитки 614/597/11/6/282/167, причина ЭОМ), переходы (строка раздела → чип раздела и «Показано 461 из 1063» для АР; «Машина» → «Проверки»; «Экспертиза» → чип E), раскладки 1536×740 / 1920×950 / 1280×650 (документ не шире и не выше окна, панель объекта, КПИ и таблица маршрутов на «Обзоре» без прокрутки, список разделов может прокручиваться), `window.__demoErrors` пуст на каждом шаге. Отдельный замер: высота `.dash-panel` на 1536×740 — не больше 628 px; если больше — сначала уменьшить набивку строк таблицы, затем разбор строки согласований уйти в подсказку; список разделов и комплекты не сокращать.

- [ ] **Step 1: Написать и запустить скрипт**

```bash
SCRATCH="$(cygpath -u "$TEMP")/nw-tz-overview"; mkdir -p "$SCRATCH"
node "$SCRATCH/check-overview.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots" > "$SCRATCH/final.log" 2>&1; echo "exit code: $?"; tail -3 "$SCRATCH/final.log"
```

Expected: `exit code: 0`, в конце `Итог: нарушений нет`.

- [ ] **Step 2: Просмотреть снимки**

| Снимок | Что должно быть видно |
|---|---|
| `overview-1536x740-default.png` | «Квартал 7» и «7.3», десять меток комплектов, итог «10 разделов · 15 файлов · 872 страницы», справа дашборд с таблицей маршрутов и десятью строками разделов |
| `overview-1536x740-done.png` | машина 896 / 614 / 282 с разбором ✓ 597 · ✗ 11 · – 6; у АР «✓ 358 · ✗ 8 · – 4» |
| `checks-done.png` | вкладка «Нет данных · 282», шесть плиток, строка ЭОМ с причиной |
| `registry-domain.png` | чип «ЭОМ» нажат, «Показано 159 из 1063» |
| `overview-1920x950.png`, `overview-1280x650.png` | та же раскладка на других окнах, без наложений |

- [ ] **Step 3: Объём изменений**

```bash
git diff --check -- tz-demo; git status --short -- tz-demo
```

Expected: `git diff --check` ничего не печатает; в статусе — изменённые `src/index.html`, `tools/build.mjs`, собранная страница и новый `data/buildings.json` (плюс чужие незакоммиченные правки разделителей и оригинала).

---

### Task 6: Статус проекта и отчёт

- [ ] **Step 1: Статус в спеке**

В [2026-11-27-nw-tz-demo-overview-dashboard-design.md](2026-11-27-nw-tz-demo-overview-dashboard-design.md) строку «Статус» заменить на внесённую с датой и итогом проверок (как в проекте оглавления).

- [ ] **Step 2: Отчёт пользователю**

Что изменено, результат проверки (число проверок, код выхода), где снимки, замеченное и не исправленное. Коммит — только по отдельному указанию.

---

## Самопроверка плана

| Раздел спеки | Где реализован |
|---|---|
| 1. Раскладка «Обзора» | Задача 3, шаги 1–2; приёмка сценарий 1 и 6 |
| 2. Панель «Объект проверки» | Задача 3, `renderObjectPanel`; приёмка сценарий 1 |
| 3. Данные здания | Задачи 1–2; сверка `10 15 872`; приёмка сценарий 1 |
| 4. Сборка страницы | Задача 2, шесть правил на испорченных копиях |
| 5. Обеспеченность | Задача 3, `applyHouse`/`outcomeOf`; строка итога задачи 2 |
| 6. Дашборд | Задача 3, `renderDashboard`; приёмка сценарии 2, 3, 5 |
| 7. Состояние «нет данных» | Задача 4; приёмка сценарии 3, 4 |
| Риск: высота правой колонки | Задача 5, отдельный замер и порядок сокращения |

## Состояние

**27.11.2026 — внесено в репозиторий.** Задачи 1–6 выполнены в рабочем дереве, поверх не закоммиченных разделителей реестра и окна «Оригинал в ТЗ». Строка итога сборки совпала со спекой байт в байт; шесть правил проверки подтверждены на восьми испорченных копиях `buildings.json` (включая повторы имени квартала и пустой `houses`). Приёмка: 72 из 72, код выхода 0 — сценарии таблицы приёмки спеки и обход всех семи экранов на 1536×740, 1920×950, 1280×650; высота дашборда на 1536×740 — 588 px из 628 (риск спеки не реализовался: хватило набивки строк — `padding` строк разделов 6→3 px и `var(--s2)`→`var(--s1)` в таблице маршрутов; разбор согласований в подсказку не уводился). Снимки в `%TEMP%\nw-tz-overview\shots`, скрипт проверки — `%TEMP%\nw-tz-overview\check-overview.mjs`. Правлено сверх плана: у таблицы маршрутов появились `tbody th { width: 168px }` и `padding-right` у «Всего» — без них «Всего» и «Состав» слипались, а «Машина · классы A–C» переносилась с висячей буквы. Коммит не выполнялся — ждёт указания пользователя.
