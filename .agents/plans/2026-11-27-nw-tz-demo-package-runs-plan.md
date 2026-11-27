# Пакет проверок, журнал прогонов и ревизии ТЗ — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Цель:** в демо выбирается ревизия ТЗ и у каждой записи стоит метка ревизии; в «Реестре» записи собираются в пакет — фильтром и поштучно, на «Проверках» пакет запускается отдельной кнопкой, результаты показывают последний прогон, а журнал в шапке хранит дату, состав (вид, дом, ревизия ТЗ) и итог каждого запуска.

**Архитектура:** манифест ревизий `tz-demo/data/tz-revisions.json` — единственное место с номером, датой и объёмом документа ТЗ; `loadManifest()` в `tz-demo/tools/lib.mjs` проверяет его для обеих сборок, сборка реестра ставит полю `rev` номер текущей ревизии, сборка страницы передаёт массив `tzRevisions` вместо `meta`. Шаблон держит пакет (`state.package`), журнал (`state.runs`) и записи последнего прогона (`state.run.order`) в памяти страницы: пакет показан на «Реестре» и «Проверках», журнал — в шапке, результат последнего прогона — на «Проверках», дашборде «Обзора» и в карточке записи.

**Tech Stack:** Node.js 24+ (ESM), HTML, CSS (grid, flex, медиазапросы), JavaScript без библиотек, Google Chrome (проверяющий скрипт ведёт его по протоколу отладки).

## Global Constraints

- Спека: [2026-11-27-nw-tz-demo-package-runs-design.md](2026-11-27-nw-tz-demo-package-runs-design.md). При расхождении плана со спекой верна спека. Отпечаток файла спеки на момент написания плана — `git hash-object` даёт `867ee4676edf1aaa21641b5484224677c134fc23`; перед каждой задачей сверить: другой отпечаток значит, что спека дописана, — перечитать её и сверить план.
- Объём — весь проект, разделы 1–9 спеки, в порядке её рисков: сначала ревизии ТЗ (разделы 5–9, задачи 2–4), затем пакет и журнал (разделы 1–4, задачи 5–8).
- Разделение труда — решение пользователя 27.11.2026. Другой сеанс исполняет в этом рабочем дереве (начал в 15:36) [план предусловия](2026-11-27-nw-tz-demo-package-runs-revision-prereq-plan.md): задачи 2–3 этого плана и часть задачи 4 — разделы 5–7 и 9 спеки (манифест, `loadManifest()`, поле `rev`, сборки, список «ТЗ», числа выбранной ревизии, `state.tz`, `state.package`, `state.filters.packageOnly`). Из этого плана задачи 2–4 не исполняются. Этот сеанс вносит раздел 8 спеки (метки ревизии, надписи экранов, адрес окна «Оригинал в ТЗ») — задача 4b — и разделы 1–4 — задачи 5–8. После сообщения «готово» задача 4а сверяет результат другого сеанса. До сверки файлы `tz-demo/` не меняются.
- Имена для следующего плана — [план ревизий ТЗ](2026-11-27-nw-tz-demo-tz-revisions-plan.md), ограничение «Предусловие»: `loadManifest` в `tz-demo/tools/lib.mjs` — объявленная функцийей `export function`, возвращает массив ревизий и не опирается на помощников уровня модуля (тот план переносит её в новый файл целиком); в данных страницы `tzRevisions` — тот же массив; в шаблоне `state.tz`, `state.package`, `state.filters.packageOnly`; список «ТЗ» — идентификатор `tz-select`; поле записи `rev`.
- Числа реестра ревизии 5: 1063 записей, идентификаторы `ТЗ5-0001`…`ТЗ5-1063` в порядке номеров, `rev` 5 у всех. Класс A — 230 записей: ✓ 125 · ✗ 11 · – 6 · ∅ 88, выполнено 142; по разделам проекта АР ✓ 90 · ✗ 8 · – 4, ОВ ✓ 12 · ✗ 1 · – 2, ВК ✓ 11 · ✗ 1 · – 0, КР ✓ 12 · ✗ 1 · – 0. Класс B — 541. Полный прогон: плитки 614 / 597 / 11 / 6 / 282 / 167 (согласований 126 · экспертиза 41), «Не для машины · 167», АР «370 / 370» и «✓ 358 · ✗ 8 · – 4». Записи сценария: `ТЗ5-0002` (класс A, «Общие», нет данных), `ТЗ5-0019` (класс A, АР, соответствует), `ТЗ5-0029` (класс B, АР, соответствует), `ТЗ5-0001` (класс C, «Общие», нет данных).
- Строки сборки: `Реестр: 1063 записей из 6 файлов; отклонено 0; предупреждений по числам 0` — без изменений; новая строка сборки страницы — `Ревизии ТЗ: 1; текущая — ревизия 5 от 06.08.2026, 292 страницы; записи с rev 5: 1063`.
- `tz-demo/data/registry.json` меняется только вставкой строк `"rev": 5,`: `git diff --numstat -- tz-demo/data/registry.json` даёт `1063	0`; `tz-demo/data/orig.json`, `demo-facts.json`, `approvals.json`, `buildings.json` и `data/raw` не меняются.
- Меняются только `tz-demo/data/tz-revisions.json` (новый), `tz-demo/data/registry.json`, `tz-demo/tools/lib.mjs`, `tz-demo/tools/build-registry.mjs`, `tz-demo/tools/build.mjs`, `tz-demo/src/index.html` и пересобранный `tz-demo/NW-ТЗ-автопроверка.html`; собранная страница руками не правится.
- Коммит, индекс и push — только по отдельному указанию пользователя.
- Концы строк — LF; каждый файл заканчивается ровно одним переводом строки.
- Проверяющие скрипты живут вне репозитория, в `$SCRATCH`. `$SCRATCH` не сохраняется между вызовами оболочки: перед командами задач задать `SCRATCH="$(cygpath -u "$TEMP")/nw-tz-package"`. Путь для инструментов записи файлов — `$(cygpath -w "$TEMP")\nw-tz-package`.
- Все команды выполняются в Git Bash из корня репозитория `Harness`.
- Другие сеансы работают в `.agents/plans/` параллельно (проекты ревизий ТЗ и картинок ТЗ); их файлы не читаются и не меняются. Их планы ждут этот проект: после задачи 9 команда из задачи 0 плана ревизий должна пройти.
- Между задачей 3 и задачей 4 собранная страница не открывается: сборка уже не передаёт `meta`, а шаблон ещё его читает.

## Файлы

| Файл | Роль |
|---|---|
| `$SCRATCH/check-package.mjs` | Приёмка страницы по протоколу отладки — 15 сценариев таблицы приёмки спеки (задача 1, приложение А) |
| `$SCRATCH/check-rules.mjs` | Правила манифеста и `rev` на испорченных копиях данных (задача 1, приложение Б) |
| `tz-demo/data/tz-revisions.json` | Манифест ревизий ТЗ (задача 2) |
| `tz-demo/tools/lib.mjs` | `loadManifest()` — чтение и проверка манифеста (задача 2) |
| `tz-demo/tools/build-registry.mjs` | Номер текущей ревизии: префикс идентификатора и поле `rev` записи (задача 2) |
| `tz-demo/tools/build.mjs` | Манифест, проверка `rev`, `tzRevisions` вместо `meta`, строка итога (задача 3) |
| `tz-demo/src/index.html` | Ревизии ТЗ (задача 4); пакет на «Реестре» (задача 5); пакет и два запуска на «Проверках» (задача 6); результат последнего прогона (задача 7); шапка и журнал (задача 8) |
| `tz-demo/NW-ТЗ-автопроверка.html` | Собранная страница, пересборка в задачах 4–8 |

---

### Task 1: Проверяющие скрипты

**Files:**
- Create: `$SCRATCH/check-package.mjs` (приложение А)
- Create: `$SCRATCH/check-rules.mjs` (приложение Б)
- Inspect: `$SCRATCH/run.log`, `$SCRATCH/shots`

Сценарии `check-package.mjs` идут в порядке зависимостей; номер сценария — номер строки таблицы приёмки спеки. Отсутствие элемента — ошибка: сценарий останавливается на первом ещё не реализованном элементе, поэтому после каждой задачи проверка останавливается на известном месте.

- [ ] **Step 1: Записать `check-package.mjs`**

Создать каталог и записать в `$(cygpath -w "$TEMP")\nw-tz-package\check-package.mjs` код приложения А. Файл с тем же кодом записан при составлении плана; существующий файл перед записью читается.

- [ ] **Step 2: Записать `check-rules.mjs`**

Записать в тот же каталог код приложения Б.

- [ ] **Step 3: Оба скрипта синтаксически верны**

```bash
SCRATCH="$(cygpath -u "$TEMP")/nw-tz-package"
node --check "$SCRATCH/check-package.mjs" && node --check "$SCRATCH/check-rules.mjs" && echo "syntax ok"
```

Expected: `syntax ok`.

- [ ] **Step 4: Приёмка страницы красная**

```bash
node "$SCRATCH/check-package.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots" > "$SCRATCH/run.log" 2>&1; echo "exit code: $?"; grep -c "^  ок:" "$SCRATCH/run.log"; grep "НАРУШЕНИЕ\|ОШИБКА\|Итог" "$SCRATCH/run.log"
```

Expected: `exit code: 1`, `0`, затем строки

```
  НАРУШЕНИЕ 11: подписи списков объекта — получено ["Квартал","Здание"], ожидалось ["Квартал","Здание","ТЗ"]
  НАРУШЕНИЕ 11: варианты списка «ТЗ» — получено [], ожидалось ["Ревизия 5 от 06.08.2026"]

ОШИБКА в сценарии 11: Error: нет элемента #tz-select
Итог: проверок 2, нарушений 3
```

---

### Task 2: Манифест ревизий и поле `rev` у записи

> **Исполняет другой сеанс — из этого плана не исполнять.** Шаги ниже остались как описание решения спеки; фактический код — в рабочем дереве, результат сверяет задача 4а.

**Files:**
- Create: `tz-demo/data/tz-revisions.json`
- Modify: `tz-demo/tools/lib.mjs` (после `loadTitles()`, перед `const FIELDS`), `tz-demo/tools/build-registry.mjs`
- Test: `$SCRATCH/check-rules.mjs registry`
- Inspect: `tz-demo/data/registry.json`, `tz-demo/data/orig.json`

**Interfaces:**
- Consumes: ничего из предыдущих задач.
- Produces: `loadManifest()` из `tz-demo/tools/lib.mjs` — массив ревизий `[{ n, name, date, pages, firstTextPage, textPages, appendices }]` от ранней к поздней; при нарушении бросает `Error` с сообщением вида `tz-revisions.json: ревизия 5: …`. Запись реестра получает поле `rev` — целое число, номер ревизии.

- [ ] **Step 1: Пересборка реестра нынешними инструментами ничего не меняет**

```bash
node tz-demo/tools/build-registry.mjs > "$SCRATCH/registry-before.log" 2>&1; echo "exit code: $?"; head -1 "$SCRATCH/registry-before.log"; git status --short -- tz-demo/data/registry.json tz-demo/data/orig.json; git diff --numstat -- tz-demo/data/
```

Expected: `exit code: 0`; первая строка `Реестр: 1063 записей из 6 файлов; отклонено 0; предупреждений по числам 0`; `git status` и `git diff --numstat` ничего не печатают. Если файлы изменились — остановиться: пересборка реестра невоспроизводима, и задача испортила бы данные.

- [ ] **Step 2: Записать манифест**

`tz-demo/data/tz-revisions.json`:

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

- [ ] **Step 3: Проверка правил красная**

```bash
node "$SCRATCH/check-rules.mjs" registry > "$SCRATCH/rules-registry.log" 2>&1; echo "exit code: $?"; grep -c "^НАРУШЕНИЕ" "$SCRATCH/rules-registry.log"; tail -1 "$SCRATCH/rules-registry.log"
```

Expected: `exit code: 1`, `8`, `Итог: нарушений 8`: сборка реестра ещё не читает манифест и не останавливается.

- [ ] **Step 4: `loadManifest()` в `lib.mjs`**

После функции `loadTitles()` добавить:

```js
/** Читает и проверяет манифест ревизий ТЗ — data/tz-revisions.json: массив от ранней к поздней, последняя ревизия текущая. Ревизия: n, name, date, pages, firstTextPage, textPages, appendices. При нарушении бросает ошибку с сообщением, называющим ревизию. */
export function loadManifest() {
  const fail = (message, revision) => {
    throw new Error(`tz-revisions.json: ${revision ? `ревизия ${revision}: ` : ''}${message}`);
  };
  let raw;
  try {
    raw = JSON.parse(readFileSync(resolve(ROOT, 'tz-demo', 'data', 'tz-revisions.json'), 'utf8'));
  } catch (error) {
    throw new Error(`tz-revisions.json: файл не читается как JSON — ${error.message}`);
  }
  if (!Array.isArray(raw) || !raw.length) fail('файл должен быть непустым массивом ревизий');
  return raw.map((item, i) => {
    const revision = item?.n ?? `№${i + 1}`;
    if (!Number.isInteger(item?.n) || item.n <= 0 || (i > 0 && item.n <= raw[i - 1].n)) fail('n — не целое положительное число или не больше номера предыдущей ревизии', revision);
    if (typeof item.name !== 'string' || !item.name.trim() || !/^\d{2}\.\d{2}\.\d{4}$/.test(item.date)) fail('пустая name или date не в виде ДД.ММ.ГГГГ', revision);
    for (const field of ['pages', 'firstTextPage', 'textPages', 'appendices']) {
      if (!Number.isInteger(item[field]) || item[field] <= 0) fail(`${field} — не целое положительное число`, revision);
    }
    if (item.firstTextPage + item.textPages - 1 > item.pages) fail('страницы основного текста выходят за пределы документа', revision);
    return { n: item.n, name: item.name, date: item.date, pages: item.pages, firstTextPage: item.firstTextPage, textPages: item.textPages, appendices: item.appendices };
  });
}
```

- [ ] **Step 5: Сборка реестра берёт текущую ревизию из манифеста**

`tz-demo/tools/build-registry.mjs`.

Строка импорта: `import { CLASSES, PARTS, ROOT, loadManifest, loadSource, loadTitles, normalize, validateFile } from './lib.mjs';`.

После `const titles = loadTitles();`:

```js
// Текущая ревизия ТЗ — последняя в манифесте: её номер задаёт префикс идентификатора и поле rev записи.
const currentRevision = loadManifest().at(-1);
```

В `records` первые поля:

```js
  id: `ТЗ${currentRevision.n}-${String(i + 1).padStart(4, '0')}`,
  // Ревизия последнего изменения формулировки: пока реестр собран из текста одной ревизии — текущая.
  rev: currentRevision.n,
```

Строки 2–3 комментария в начале файла: `// Собирает реестр из data/raw: проверяет цитаты по тексту ТЗ, отбраковывает ошибки, ставит страницы, ID и ревизию.`

- [ ] **Step 6: Пересобрать реестр и сверить объём изменений**

```bash
node tz-demo/tools/build-registry.mjs > "$SCRATCH/registry-after.log" 2>&1; echo "exit code: $?"; head -1 "$SCRATCH/registry-after.log"; git diff --numstat -- tz-demo/data/; git diff -- tz-demo/data/registry.json | grep "^[-+]" | grep -v "^+++\|^---" | sort | uniq -c
```

Expected: `exit code: 0`; `Реестр: 1063 записей из 6 файлов; отклонено 0; предупреждений по числам 0`; `1063	0	tz-demo/data/registry.json` и больше ничего; последняя команда печатает одну строку — `   1063 +  "rev": 5,`.

- [ ] **Step 7: Проверка правил зелёная**

```bash
node "$SCRATCH/check-rules.mjs" registry > "$SCRATCH/rules-registry.log" 2>&1; echo "exit code: $?"; grep -c "^ок" "$SCRATCH/rules-registry.log"; grep "НАРУШЕНИЕ\|Итог" "$SCRATCH/rules-registry.log"
```

Expected: `exit code: 0`, `11`, `Итог: нарушений 0`.

---

### Task 3: Сборка страницы — манифест, проверка `rev`, `tzRevisions`

> **Исполняет другой сеанс — из этого плана не исполнять.** Результат сверяет задача 4а.

**Files:**
- Modify: `tz-demo/tools/build.mjs`
- Test: `$SCRATCH/check-rules.mjs page`

**Interfaces:**
- Consumes: `loadManifest()` (задача 2), поле `rev` записей `tz-demo/data/registry.json` (задача 2).
- Produces: в данных страницы `DATA.tzRevisions` — массив ревизий манифеста; `DATA.meta` нет. Строка итога в stdout.

- [ ] **Step 1: Проверка правил красная**

```bash
node "$SCRATCH/check-rules.mjs" page > "$SCRATCH/rules-page.log" 2>&1; echo "exit code: $?"; tail -1 "$SCRATCH/rules-page.log"
```

Expected: `exit code: 1`, `Итог: нарушений 9`.

- [ ] **Step 2: Правки `build.mjs`**

Строки 2–3 комментария в начале файла:

```js
// Внедряет реестр, дерево оглавления, фрагменты оригинала, данные здания, демонстрационные результаты, согласования и манифест ревизий ТЗ в шаблон → автономный HTML-файл.
// Вход: data/registry.json и data/orig.json (build-registry.mjs), data/demo-facts.json (make-demo-facts.mjs), data/approvals.json, data/buildings.json, data/tz-revisions.json.
```

Строка импорта: `import { DOMAINS, PARTS, ROOT, loadManifest } from './lib.mjs';`.

После блока проверки `buildings.json` — перед комментарием `// Демонстрационные результаты присоединяются к записям классов A–C по идентификатору.`:

```js
// Манифест ревизий ТЗ: правила проверки — в loadManifest; rev записи — номер ревизии из манифеста.
const manifest = loadManifest();
const revisionNumbers = new Set(manifest.map((revision) => revision.n));
const stranger = records.find((record) => !revisionNumbers.has(record.rev));
if (stranger) {
  console.error(`registry.json: у записи ${stranger.id} rev ${JSON.stringify(stranger.rev)} — нет такой ревизии в манифесте (есть: ${[...revisionNumbers].join(', ')})`);
  process.exit(1);
}
```

В `payload` заменить строку `meta` вместе с её комментарием на `tzRevisions: manifest,`:

```js
const payload = {
  // textPages — страницы основного текста с требованиями; остальные страницы занимают приложения. Числа документа — в ревизии манифеста.
  tzRevisions: manifest,
  parts: PARTS.map((part) => ({ id: part.id, name: part.name, ...splitPartName(part) })),
```

Строка итога — после строки `Квартал 7 → 7.3 — …` (последнего `console.log` дома):

```js
const latest = manifest.at(-1);
const withRev = records.filter((record) => record.rev === latest.n).length;
console.log(`Ревизии ТЗ: ${manifest.length}; текущая — ревизия ${latest.n} от ${latest.date}, ${latest.pages} ${plural(latest.pages, 'страница', 'страницы', 'страниц')}; записи с rev ${latest.n}: ${withRev}`);
```

- [ ] **Step 3: Проверка правил зелёная**

```bash
node "$SCRATCH/check-rules.mjs" page > "$SCRATCH/rules-page.log" 2>&1; echo "exit code: $?"; grep -c "^ок" "$SCRATCH/rules-page.log"; grep "НАРУШЕНИЕ\|Итог" "$SCRATCH/rules-page.log"
```

Expected: `exit code: 0`, `12`, `Итог: нарушений 0`.

- [ ] **Step 4: Сборка печатает строку ревизий**

```bash
node tz-demo/tools/build.mjs > "$SCRATCH/build.log" 2>&1; echo "exit code: $?"; grep "Реестр:\|Ревизии ТЗ\|Квартал\|Собрано" "$SCRATCH/build.log"
```

Expected: `exit code: 0` и строки

```
Реестр: 1063 записей; демо-результаты: 896 (соответствует 872, отклонений 15, неприменимо 9)
Ревизии ТЗ: 1; текущая — ревизия 5 от 06.08.2026, 292 страницы; записи с rev 5: 1063
Квартал 7 → 7.3 — 10 разделов, 15 файлов, 872 страницы; обеспечено 614 машинных проверок из 896, без комплектов 282
Собрано: …\NW-ТЗ-автопроверка.html (… КБ)
```

Собранная страница сейчас не работает: шаблон читает `meta`, которого больше нет. Это ожидаемо до задачи 4.

---

### Task 4: Шаблон — ревизии ТЗ

> **Другой сеанс — шаги 1–2 (список «ТЗ»), 3 (`state.tz`), 4; этот сеанс — задача 4b.** Шаги ниже остались как описание решения спеки; из этого плана шаги 1–4 не исполняются. Имена помощников и разметка берутся из фактического шаблона (задача 4а, шаг 5).

**Files:**
- Modify: `tz-demo/src/index.html`, пересобранная страница

**Interfaces:**
- Consumes: `DATA.tzRevisions` (задача 3), поле `rev` записи (задача 2).
- Produces: `tzRevisions`, `state.tz` (индекс выбранной ревизии), `tzOf()`, `tzName(revision)`, `tzLabel()`, `revOf(record)`, `revTag(record)` — метка `<span class="rev-tag">REV5</span>`; элементы `#tz-select`, `#overview-eyebrow`, `#source-line`, `#approach-tz-text`, `#registry-eyebrow`, `#trace-eyebrow`, `#approvals-eyebrow`.

- [ ] **Step 1: CSS**

После `.tag { … }`:

```css
/* Метка ревизии у записи: нейтральная, меньше метки раздела проекта, — 38 × 16 px. */
.rev-tag { display: inline-flex; align-items: center; padding: 0 5px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg); color: var(--ink-2); font-family: var(--font); font-size: 11px; font-weight: 600; line-height: 14px; white-space: nowrap; }
```

Заменить `.reg-id { … }`:

```css
/* Колонка идентификатора — две строки: идентификатор и под ним метка ревизии у левого края. */
.reg-id { display: grid; justify-items: start; row-gap: 2px; font-family: var(--mono); font-size: 12px; color: var(--ink-3); }
.reg-id-line { display: flex; align-items: center; gap: 6px; }
```

Заменить `.detail-id { … }`:

```css
.detail-id { display: flex; align-items: center; gap: 6px; font-family: var(--mono); font-size: 13px; color: var(--ink-3); }
```

Заменить `.res-verdict small { … }`:

```css
.res-verdict small { display: flex; align-items: center; gap: 6px; font-family: var(--mono); font-size: 12px; color: var(--ink-3); }
```

- [ ] **Step 2: Разметка**

«Обзор»:

```html
        <p class="eyebrow" id="overview-eyebrow"></p>
```

В `.object-picks` после списка «Здание»:

```html
            <label>ТЗ <select id="tz-select" aria-label="Ревизия ТЗ"></select></label>
```

```html
        <p class="source-line" id="source-line"></p>
```

«Подход», карточка «ТЗ»: `<p id="approach-tz-text"></p>` вместо абзаца «292 страницы текста, таблиц и 38 приложений. …».

Надписи экранов: `<p class="eyebrow" id="registry-eyebrow"></p>`, `<p class="eyebrow" id="trace-eyebrow"></p>`, `<p class="eyebrow" id="approvals-eyebrow"></p>`.

- [ ] **Step 3: Скрипт — данные и помощники**

Деструктуризация: `const { parts, outline, records, approvals, orig, buildings, tzRevisions } = DATA;`.

В `state` после `house: 0,`:

```js
    // Выбранная ревизия ТЗ: индекс в DATA.tzRevisions; по умолчанию последняя.
    tz: tzRevisions.length - 1,
```

После функции `applyHouse()`:

```js
  // Ревизия ТЗ: выбранная на «Обзоре». tzName — полное имя ревизии, tzLabel — надпись экрана.
  const tzOf = () => tzRevisions[state.tz];
  const tzName = (revision) => `Ревизия ${revision.n} от ${revision.date}`;
  const tzLabel = () => `ТЗ ревизия ${tzOf().n}`;
  // Ревизия последнего изменения формулировки записи; revTag — метка ревизии у идентификатора.
  const revOf = (record) => tzRevisions.find((item) => item.n === record.rev);
  const revTag = (record) => `<span class="rev-tag" title="${esc(tzName(revOf(record)))}: формулировка действует с этой ревизии">REV${record.rev}</span>`;
```

- [ ] **Step 4: Скрипт — «Обзор» и «Подход»**

Заменить `renderOverview()`:

```js
  function renderOverview() {
    const tz = tzOf();
    $('#overview-eyebrow').textContent = `${tz.name} · ревизия ${tz.n} от ${tz.date}`;
    $('#kpis').innerHTML = [
      { value: tz.pages, label: 'страниц в ТЗ' },
      { value: tz.textPages, label: 'страниц текста с требованиями' },
      { value: stats.total, label: 'требований в реестре', accent: true },
      { value: stats.approvals, label: 'из них требуют согласования' },
      { value: tz.appendices, label: 'приложений с типовыми решениями' },
    ].map((kpi) => `<div class="panel kpi${kpi.accent ? ' accent' : ''}"><b>${kpi.value}</b><span>${kpi.label}</span></div>`).join('');
    // Страницы основного текста и приложений — из выбранной ревизии.
    const lastTextPage = tz.firstTextPage + tz.textPages - 1;
    $('#source-line').textContent = `Основной текст с требованиями — страницы ${tz.firstTextPage}–${lastTextPage}, приложения 1–${tz.appendices} — страницы ${lastTextPage + 1}–${tz.pages}. Требования в реестре приведены дословно.`;
    renderObjectPanel();
    renderDashboard();
  }
```

В `renderObjectPanel()` после строки `$('#house-select').innerHTML = …;`:

```js
    $('#tz-select').innerHTML = tzRevisions.map((revision, i) => `<option value="${i}"${i === state.tz ? ' selected' : ''}>${tzName(revision)}</option>`).join('');
```

В `renderApproach()` первым оператором:

```js
    const tz = tzOf();
    $('#approach-tz-text').textContent = `${tz.pages} ${plural(tz.pages, 'страница', 'страницы', 'страниц')} текста, таблиц и ${tz.appendices} ${plural(tz.appendices, 'приложение', 'приложения', 'приложений')}. Вручную их читают выборочно, и следа проверки не остаётся.`;
```

В шаблоне `#example` строку образца заменить на:

```js
        <div class="example-head"><code>${esc(r.id)}</code>${revTag(r)}${clsBadge(r.cls)}<span class="tag">${esc(r.domain)}</span></div>
```

- [ ] **Step 5: Скрипт — надписи экранов и окно «Оригинал в ТЗ»**

`renderRegistry()` — первым оператором: `$('#registry-eyebrow').textContent = \`Реестр требований · ${tzLabel()}\`;`.

`renderTrace()` — первым оператором: `$('#trace-eyebrow').textContent = \`Трассировка · ${tzLabel()}\`;`.

`renderApprovals()` — первым оператором: `$('#approvals-eyebrow').textContent = \`Согласования · ${tzLabel()}\`;`.

`renderChecks()` — строку подписи экрана заменить на:

```js
    $('#checks-eyebrow').textContent = `Автопроверки · дом ${houseOf().name} · ${tzLabel()}`;
```

`openOriginal()` — строку адреса заменить на:

```js
    $('#orig-place').textContent = `${record.id} · ${tzLabel()} · ${placeLabel(record)}`;
```

- [ ] **Step 6: Скрипт — метки у записей**

`renderRegistryList()`, колонка идентификатора строки:

```js
          <span class="reg-id"><span class="reg-id-line">${esc(r.id)}</span>${revTag(r)}</span>
```

`renderRegistryDetail()`, шапка карточки: `<div class="detail-id">${esc(r.id)} ${revTag(r)}</div>`.

`renderRegistryDetail()`, после строки свойств «Результат прогона» — последняя строка:

```js
        <div><dt>Ревизия ТЗ</dt><dd>${tzName(revOf(r))}<br><span class="note">Формулировка действует с этой ревизии</span></dd></div>
```

`resultRow()`: `<small>${esc(r.id)} ${revTag(r)}</small>`.

- [ ] **Step 7: Скрипт — смена ревизии**

Рядом с обработчиками списков квартала и здания:

```js
  // Смена ревизии ТЗ перерисовывает «Обзор»; остальные экраны называют её при открытии.
  $('#tz-select').addEventListener('change', (event) => {
    state.tz = Number(event.target.value);
    renderOverview();
  });
```

- [ ] **Step 8: Пересобрать и прогнать приёмку**

```bash
node tz-demo/tools/build.mjs | tail -1
node "$SCRATCH/check-package.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots" > "$SCRATCH/run.log" 2>&1; echo "exit code: $?"; grep -c "^  ок:" "$SCRATCH/run.log"; grep "Сценарий\|НАРУШЕНИЕ\|ОШИБКА\|Итог" "$SCRATCH/run.log"
```

Expected: строка `Собрано: …`; `exit code: 1`; сценарии 11, 14 и 12 без нарушений; последний `Сценарий 1`, в нём `ок: счётчик списка`; далее

```
ОШИБКА в сценарии 1: Error: нет элемента #package-add
```

---

### Task 4a: Сверка результата другого сеанса

**Files:**
- Inspect: `tz-demo/data/tz-revisions.json`, `tz-demo/data/registry.json`, `tz-demo/tools/lib.mjs`, `tz-demo/tools/build-registry.mjs`, `tz-demo/tools/build.mjs`, `tz-demo/src/index.html`, пересобранная страница
- Modify: `$SCRATCH/check-rules.mjs` (тексты сообщений правил), этот план (имена в задачах 5–8)

**Interfaces:**
- Consumes: работу другого сеанса по разделам 5–9 спеки.
- Produces: подтверждённые для задач 5–9 интерфейсы шаблона — `tzRevisions`, `state.tz`, функция метки ревизии у записи, функция надписи «ТЗ ревизия N», разметка колонки идентификатора строки реестра; тексты сообщений правил в `check-rules.mjs`.

- [ ] **Step 1: Другой сеанс закончил**

```bash
find tz-demo -type f -mmin -10 -not -path "*/runs/*"
```

Expected: пусто — ни один файл демо не менялся 10 минут. Если список не пуст — другой сеанс ещё работает; задачи 4а и 5 не начинаются.

- [ ] **Step 2: Данные и сборки — разделы 5 и 9 спеки**

```bash
git status --short -- tz-demo/; git diff --numstat -- tz-demo/data/
node tz-demo/tools/build-registry.mjs > "$SCRATCH/registry-check.log" 2>&1; echo "registry exit code: $?"; head -1 "$SCRATCH/registry-check.log"
node tz-demo/tools/build.mjs > "$SCRATCH/build.log" 2>&1; echo "page exit code: $?"; grep "Реестр:\|Ревизии ТЗ\|Квартал\|Собрано" "$SCRATCH/build.log"
git diff --numstat -- tz-demo/data/
```

Expected: `registry.json` — `1063	0`, строки `orig.json` в `numstat` нет; `registry exit code: 0` и `Реестр: 1063 записей из 6 файлов; отклонено 0; предупреждений по числам 0`; `page exit code: 0`; `Ревизии ТЗ: 1; текущая — ревизия 5 от 06.08.2026, 292 страницы; записи с rev 5: 1063`; пересборки не меняют `numstat`.

- [ ] **Step 3: Правила манифеста и `rev`**

Тексты `MANIFEST_RULES` и правила `rev` в `check-rules.mjs` — сообщения `loadManifest()` другого сеанса. Сверить их с `tz-demo/tools/lib.mjs` и `tz-demo/tools/build.mjs` на момент сверки: если сообщения изменились — внести фактические. Требование спеки одно: сборка останавливается с сообщением, называющим ревизию (для правила 1 и нечитаемого файла — называющим файл).

```bash
node "$SCRATCH/check-rules.mjs" registry > "$SCRATCH/rules-registry.log" 2>&1; echo "registry exit code: $?"; tail -1 "$SCRATCH/rules-registry.log"
node "$SCRATCH/check-rules.mjs" page > "$SCRATCH/rules-page.log" 2>&1; echo "page exit code: $?"; tail -1 "$SCRATCH/rules-page.log"
```

Expected: оба кода `0`, обе строки `Итог: нарушений 0`.

- [ ] **Step 4: Шаблон — разделы 6–8 спеки**

```bash
node "$SCRATCH/check-package.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots" > "$SCRATCH/run.log" 2>&1; echo "exit code: $?"; grep "Сценарий\|НАРУШЕНИЕ\|ОШИБКА\|Итог" "$SCRATCH/run.log"
```

Expected: сценарии 11, 14 и 12 без нарушений; `ОШИБКА в сценарии 1: Error: нет элемента #package-add`.

- [ ] **Step 5: Что уже есть в шаблоне для задач 4b и 5–8**

Прочитать правки другого сеанса в `tz-demo/src/index.html` (`git diff -- tz-demo/src/index.html`) и записать в задачи 4b и 5–8: имя функции полного имени ревизии (в плане — `tzName(revision)`), если она уже есть; идентификаторы или классы надписи над заголовком «Обзора», строки об источнике и карточки «ТЗ» на «Подходе» (приложение А читает `#overview-eyebrow`, `#source-line`, `#approach-tz-text`: если идентификаторов нет — задача 4b, шаг 2 добавляет их к элементам другого сеанса); наличие `state.package` и `packageOnly` (если они уже добавлены — задача 5 эти строки не дублирует). Разметка колонки идентификатора строки, метки ревизии и надписи экранов — задача 4b; ожидаемые числа 67,5, 74 и 88,5 px — из замеров спеки и не меняются.

---

### Task 4b: Шаблон — метки ревизии и надписи экранов

**Files:**
- Modify: `tz-demo/src/index.html`, пересобранная страница

**Interfaces:**
- Consumes: `tzRevisions`, `state.tz` и список «ТЗ» другого сеанса (задача 4а); поле `rev` записи.
- Produces: `tzName(revision)` — «Ревизия 5 от 06.08.2026», `tzLabel()` — «ТЗ ревизия 5», `revOf(record)`, `revTag(record)` — метка `<span class="rev-tag">REV5</span>`; элементы `#registry-eyebrow`, `#trace-eyebrow`, `#approvals-eyebrow`; колонка идентификатора строки — `.reg-id > .reg-id-line` и `.rev-tag` второй строкой. Если функция того же назначения уже заведена другим сеансом — используется её имя, новая не добавляется.

- [ ] **Step 1: CSS**

После `.tag { … }`:

```css
/* Метка ревизии у записи: нейтральная, меньше метки раздела проекта, — 38 × 16 px. */
.rev-tag { display: inline-flex; align-items: center; padding: 0 5px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg); color: var(--ink-2); font-family: var(--font); font-size: 11px; font-weight: 600; line-height: 14px; white-space: nowrap; }
```

Заменить `.reg-id { … }`:

```css
/* Колонка идентификатора — две строки: идентификатор и под ним метка ревизии у левого края. */
.reg-id { display: grid; justify-items: start; row-gap: 2px; font-family: var(--mono); font-size: 12px; color: var(--ink-3); }
.reg-id-line { display: flex; align-items: center; gap: 6px; }
```

Заменить `.detail-id { … }`:

```css
.detail-id { display: flex; align-items: center; gap: 6px; font-family: var(--mono); font-size: 13px; color: var(--ink-3); }
```

Заменить `.res-verdict small { … }`:

```css
.res-verdict small { display: flex; align-items: center; gap: 6px; font-family: var(--mono); font-size: 12px; color: var(--ink-3); }
```

- [ ] **Step 2: Разметка**

Надписи экранов: `<p class="eyebrow" id="registry-eyebrow"></p>`, `<p class="eyebrow" id="trace-eyebrow"></p>`, `<p class="eyebrow" id="approvals-eyebrow"></p>`. Идентификаторы `#overview-eyebrow`, `#source-line`, `#approach-tz-text` — по результату задачи 4а, шаг 5.

- [ ] **Step 3: Помощники**

Недостающие из четырёх функций — рядом с помощниками ревизии другого сеанса:

```js
  const tzName = (revision) => `Ревизия ${revision.n} от ${revision.date}`;
  const tzLabel = () => `ТЗ ревизия ${tzRevisions[state.tz].n}`;
  // Ревизия последнего изменения формулировки записи; revTag — метка ревизии у идентификатора.
  const revOf = (record) => tzRevisions.find((item) => item.n === record.rev);
  const revTag = (record) => `<span class="rev-tag" title="${esc(tzName(revOf(record)))}: формулировка действует с этой ревизии">REV${record.rev}</span>`;
```

- [ ] **Step 4: Надписи экранов и окно «Оригинал в ТЗ»**

`renderRegistry()` — первым оператором: `$('#registry-eyebrow').textContent = \`Реестр требований · ${tzLabel()}\`;`.

`renderTrace()` — первым оператором: `$('#trace-eyebrow').textContent = \`Трассировка · ${tzLabel()}\`;`.

`renderApprovals()` — первым оператором: `$('#approvals-eyebrow').textContent = \`Согласования · ${tzLabel()}\`;`.

`renderChecks()` — строку подписи экрана заменить на:

```js
    $('#checks-eyebrow').textContent = `Автопроверки · дом ${houseOf().name} · ${tzLabel()}`;
```

`openOriginal()` — строку адреса заменить на:

```js
    $('#orig-place').textContent = `${record.id} · ${tzLabel()} · ${placeLabel(record)}`;
```

- [ ] **Step 5: Метки у записей**

`renderRegistryList()`, колонка идентификатора строки:

```js
          <span class="reg-id"><span class="reg-id-line">${esc(r.id)}</span>${revTag(r)}</span>
```

`renderRegistryDetail()`, шапка карточки: `<div class="detail-id">${esc(r.id)} ${revTag(r)}</div>`.

`renderRegistryDetail()`, после строки свойств «Результат прогона» — последняя строка:

```js
        <div><dt>Ревизия ТЗ</dt><dd>${tzName(revOf(r))}<br><span class="note">Формулировка действует с этой ревизии</span></dd></div>
```

`resultRow()`: `<small>${esc(r.id)} ${revTag(r)}</small>`.

`renderApproach()`, строка образца:

```js
        <div class="example-head"><code>${esc(r.id)}</code>${revTag(r)}${clsBadge(r.cls)}<span class="tag">${esc(r.domain)}</span></div>
```

- [ ] **Step 6: Пересобрать и прогнать приёмку**

```bash
node tz-demo/tools/build.mjs | tail -1
node "$SCRATCH/check-package.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots" > "$SCRATCH/run.log" 2>&1; echo "exit code: $?"; grep -c "^  ок:" "$SCRATCH/run.log"; grep "Сценарий\|НАРУШЕНИЕ\|ОШИБКА\|Итог" "$SCRATCH/run.log"
```

Expected: сценарии 11, 14 и 12 без нарушений; последний `Сценарий 1`, в нём `ок: счётчик списка`; далее

```
ОШИБКА в сценарии 1: Error: нет элемента #package-add
```

---

### Task 5: «Реестр» — формирование пакета

**Files:**
- Modify: `tz-demo/src/index.html`, пересобранная страница

**Interfaces:**
- Consumes: `revTag()` (задача 4).
- Produces: `state.package` — множество идентификаторов; `state.filters.packageOnly`; `#package-add` — кнопка шапки «Реестра» с действием `add-shown`; `#filter-package` — контейнер чипа-фильтра; действие `toggle-package` с `data-id`; класс строки `in-package`, маркер `.reg-mark`; `renderPackage()`, `addShown()`, `togglePackage(id)`, `syncPackageFilter()`.

- [ ] **Step 1: CSS**

После `.chip[aria-pressed="true"] small { … }`:

```css
/* Контейнер чипа пакета при пустом пакете не участвует в раскладке: пустой элемент добавил бы зазор между «Сбросить» и соседними чипами. */
.filter-group[hidden] { display: none; }
```

После `.reg-id-line { … }`:

```css
/* Маркер записи в пакете проверки — точка перед идентификатором; вместе они занимают 74 px из 84 px колонки. */
.reg-mark { flex: none; width: 12px; height: 12px; border-radius: 50%; background: var(--accent); }
```

После `.detail-quote-head { … }`:

```css
/* Кнопки карточки записи — действие с пакетом и «Посмотреть оригинал»; в узкой карточке переносятся. */
.detail-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--s1); }
```

- [ ] **Step 2: Разметка**

В шапке экрана «Реестр» после блока с заголовком:

```html
      <button type="button" class="btn btn-primary" id="package-add" data-action="add-shown">Добавить показанные (0) для проверки</button>
```

В панели фильтров между кнопкой «Сбросить» и `#filter-extra`:

```html
          <div class="filter-group" id="filter-package" hidden></div>
```

- [ ] **Step 3: Скрипт — состояние и фильтр**

`emptyFilters()` и `facetPredicate()`:

```js
  // nodes — выбранные узлы оглавления; packageOnly — нажатый чип пакета. Пустой набор и ложные флаги — все записи.
  function emptyFilters() {
    return { nodes: new Set(), cls: new Set(), domain: new Set(), approvalOnly: false, packageOnly: false, query: '' };
  }

  // Признак «запись проходит по поиску, классу, разделу проекта, согласованию и пакету», без учёта выделения в оглавлении.
  function facetPredicate() {
    const { cls, domain, approvalOnly, packageOnly, query } = state.filters;
    const needle = fold(query.trim());
    return (index) => (!cls.size || cls.has(records[index].cls))
      && (!domain.size || domain.has(records[index].domain))
      && (!approvalOnly || records[index].approval)
      && (!packageOnly || state.package.has(records[index].id))
      && (!needle || SEARCH_TEXT[index].includes(needle));
  }
```

В `state` после `assigned: new Set(),` — если другой сеанс ещё не добавил это поле (задача 4а, шаг 5):

```js
    // Пакет проверки: идентификаторы записей, добавленных в «Реестре».
    package: new Set(),
```

Заменить `renderFilters()`:

```js
  function renderFilters() {
    chipGroup('#filter-cls', 'Класс', 'cls', CLASS_ORDER.map((cls) => ({ value: cls, label: `${cls} · ${CLASSES[cls].short}`, count: stats.byClass[cls] ?? 0 })));
    chipGroup('#filter-domain', 'Раздел проекта', 'domain', Object.entries(stats.byDomain).sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, count, label: value })));
    $('#filter-extra').innerHTML = `<button type="button" class="chip" aria-pressed="${state.filters.approvalOnly}" data-filter="approvalOnly" data-value="true">Требует согласования<small>${stats.approvals}</small></button>`;
    // Чип пакета — фильтр списка по записям пакета; виден при непустом пакете.
    const size = state.package.size;
    const packageGroup = $('#filter-package');
    packageGroup.hidden = !size;
    packageGroup.innerHTML = size ? `<button type="button" class="chip" aria-pressed="${state.filters.packageOnly}" data-filter="packageOnly" data-value="true">В пакете<small>${size}</small></button>` : '';
  }
```

В обработчике кликов строку `if (filter === 'approvalOnly') state.filters.approvalOnly = !state.filters.approvalOnly;` заменить на:

```js
      if (filter === 'approvalOnly' || filter === 'packageOnly') state.filters[filter] = !state.filters[filter];
```

- [ ] **Step 4: Скрипт — кнопка, строка списка, карточка**

`renderRegistryList()` — после строки `$('#reg-count').textContent = …;`:

```js
    // Кнопка шапки считает показанные записи, которых в пакете ещё нет.
    const fresh = view.filter((r) => !state.package.has(r.id)).length;
    const add = $('#package-add');
    add.textContent = `Добавить показанные (${fresh}) для проверки`;
    add.disabled = !fresh;
    add.title = fresh ? 'Добавить в пакет все записи, показанные в списке' : view.length ? 'Все показанные записи уже в пакете' : 'Нет показанных записей';
```

В шаблоне строки — открывающий тег кнопки и колонка идентификатора:

```js
        <button type="button" class="reg-row${state.package.has(r.id) ? ' in-package' : ''}" role="option" aria-selected="${r.id === state.selectedId}" data-id="${r.id}">
          <span class="reg-id"><span class="reg-id-line">${state.package.has(r.id) ? '<i class="reg-mark" title="В пакете проверки" aria-hidden="true"></i>' : ''}${esc(r.id)}</span>${revTag(r)}</span>
```

`renderRegistryDetail()` — блок `.detail-quote-head`:

```js
        <div class="detail-quote-head">
          <span class="example-label">Дословно в ТЗ</span>
          <span class="detail-actions">
            <button type="button" class="btn btn-sm" data-action="toggle-package" data-id="${r.id}">${state.package.has(r.id) ? 'Убрать из пакета' : 'Добавить в пакет'}</button>
            <button type="button" class="btn btn-ghost btn-sm" data-action="show-original" data-id="${r.id}">Посмотреть оригинал</button>
          </span>
        </div>
```

- [ ] **Step 5: Скрипт — действия с пакетом**

После `resetFilters()`:

```js
  // Пакет показан на «Реестре»; после изменения перерисовывается активный экран «Реестра».
  function renderPackage() {
    if (state.screen === 'registry') renderRegistry();
  }

  // Фильтр чипа пакета снимается с опустевшим пакетом: иначе список «Реестра» остался бы пустым.
  const syncPackageFilter = () => {
    if (!state.package.size) state.filters.packageOnly = false;
  };

  // Кнопка шапки «Реестра»: в пакет идут записи текущего представления, которых в пакете ещё нет.
  function addShown() {
    for (const record of registryView()) state.package.add(record.id);
    renderPackage();
  }

  // Кнопка карточки записи: запись входит в пакет или выходит из него.
  function togglePackage(id) {
    if (state.package.has(id)) state.package.delete(id);
    else state.package.add(id);
    syncPackageFilter();
    renderPackage();
  }
```

В карту действий добавить: `'add-shown': addShown, 'toggle-package': () => togglePackage(id),`.

- [ ] **Step 6: Пересобрать и прогнать приёмку**

```bash
node tz-demo/tools/build.mjs | tail -1
node "$SCRATCH/check-package.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots" > "$SCRATCH/run.log" 2>&1; echo "exit code: $?"; grep -c "^  ок:" "$SCRATCH/run.log"; grep "Сценарий\|НАРУШЕНИЕ\|ОШИБКА\|Итог" "$SCRATCH/run.log"
```

Expected: сценарии 11, 14, 12, 1, 12, 2, 3 без нарушений; последний `Сценарий 4`; `ОШИБКА в сценарии 4: Error: нет элемента #package-run-button`.

---

### Task 6: «Проверки» — пакет и два запуска

**Files:**
- Modify: `tz-demo/src/index.html`, пересобранная страница

**Interfaces:**
- Consumes: `state.package` (задача 5).
- Produces: `state.run` — `{ status, kind: 'full' | 'package', order, ids, startedAt, shown, started, duration, feedRendered }` (после задачи 8 — ещё `house`, `tz`); `state.runs` — журнал; `startRun(kind)`; `renderRunButtons()`, `renderPackageStrip()`, `clearPackage()`; `#run-button` («Проверить всё»), `#package-run-button`, `#package-strip`, `.results-toolbar`; действия `run-package`, `show-package`, `clear-package`.

- [ ] **Step 1: CSS**

Заменить `.btn[disabled] { … }`:

```css
/* Неактивная кнопка либо занята (идёт прогон, класс is-busy), либо недоступна (пустой пакет, пустой журнал). */
.btn[disabled] { opacity: .65; cursor: default; }
.btn.is-busy[disabled] { cursor: progress; }
```

После `.keyhint { … }`:

```css
.head-actions { display: flex; flex: none; gap: var(--s2); }
```

После `.tab[aria-selected="true"] { … }`:

```css
/* Ряд над результатами: слева вкладки, справа полоса пакета. На 1536 px полоса встаёт в ряд с вкладками (786 + 497 из 1472 px), и экран после прогона не прокручивается. */
.results-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--s2) var(--s4); min-height: 34px; }
.package-strip { display: inline-flex; align-items: center; gap: var(--s2); margin-left: auto; white-space: nowrap; }
.package-strip[hidden] { display: none; }
```

В блок `@media (max-width: 1400px) { … }` — последней строкой:

```css
  /* Уже 1400 px разбивка по классам уходит в подсказку метки: на 1280 px свободно 414 px, полоса с разбивкой — 497 px. */
  .package-breakdown { display: none; }
```

- [ ] **Step 2: Разметка экрана «Проверки»**

```html
      <div class="screen-head">
        <div>
          <p class="eyebrow" id="checks-eyebrow">Автопроверки</p>
          <h2>Прогон по всему реестру или по пакету</h2>
          <p class="desc">Полный прогон идёт по всему реестру, пакетный — по записям, отмеченным в «Реестре». Список и сводка показывают последний прогон.</p>
        </div>
        <div class="head-actions">
          <button type="button" class="btn" id="package-run-button" data-action="run-package">Проверить пакет (0)</button>
          <button type="button" class="btn btn-primary" id="run-button" data-action="run">Проверить всё</button>
        </div>
      </div>
      <div class="panel run-status" id="run-status"></div>
      <div class="results-toolbar">
        <div class="tabs" id="result-tabs" role="tablist" aria-label="Фильтр результатов"></div>
        <div class="package-strip" id="package-strip" hidden></div>
      </div>
      <div class="results" id="results"></div>
```

- [ ] **Step 3: Скрипт — состояние**

Заменить строку `run` в `state` и после `package: new Set(),` добавить журнал:

```js
    run: { status: 'idle', kind: null, order: [], ids: new Set(), shown: 0, started: 0, duration: 0, feedRendered: 0 },
```

```js
    // Журнал сеанса: завершённые прогоны, новые добавляются в конец.
    runs: [],
```

- [ ] **Step 4: Скрипт — кнопки запуска и полоса пакета**

Перед `renderChecks()`:

```js
  // Кнопки запуска: подписи постоянны; пока прогон идёт, обе неактивны и запустившая показывает «Идёт проверка…».
  function renderRunButtons() {
    const running = state.run.status === 'running';
    const full = $('#run-button');
    const packet = $('#package-run-button');
    full.textContent = running && state.run.kind === 'full' ? 'Идёт проверка…' : 'Проверить всё';
    full.disabled = running;
    packet.textContent = running && state.run.kind === 'package' ? 'Идёт проверка…' : `Проверить пакет (${state.package.size})`;
    packet.disabled = running || !state.package.size;
    for (const button of [full, packet]) button.classList.toggle('is-busy', running);
  }

  // Полоса пакета в ряду вкладок: размер, разбивка по классам и действия с пакетом; скрыта при пустом пакете.
  function renderPackageStrip() {
    const size = state.package.size;
    const strip = $('#package-strip');
    strip.hidden = !size;
    if (!size) return;
    const byCls = countBy(records.filter((r) => state.package.has(r.id)), (r) => r.cls);
    const breakdown = CLASS_ORDER.filter((cls) => byCls[cls]).map((cls) => `${cls} ${byCls[cls]}`).join(' · ');
    strip.innerHTML = `
      <span class="tag" title="${esc(breakdown)}">В пакете ${size}</span>
      <span class="note package-breakdown">${esc(breakdown)}</span>
      <button type="button" class="btn btn-sm" data-action="show-package">Показать в реестре</button>
      <button type="button" class="btn btn-sm" data-action="clear-package">Очистить пакет</button>`;
  }
```

- [ ] **Step 5: Скрипт — `renderChecks()`**

Первые три строки функции (`const button = $('#run-button');` и две строки с ним) заменить на:

```js
    renderRunButtons();
    renderPackageStrip();
```

В блоке `idle` текст кнопки `Запустить` заменить на `Запустить всё`.

- [ ] **Step 6: Скрипт — прогоны и результаты последнего прогона**

Заменить `startRun()`:

```js
  // kind: 'full' — весь реестр, 'package' — записи пакета в том же перемешанном порядке.
  function startRun(kind) {
    if (state.run.status === 'running') return;
    const order = kind === 'package' ? runOrder.filter((r) => state.package.has(r.id)) : runOrder;
    if (!order.length) return;
    show('checks');
    // Полный прогон длится 6,5 с; пакетный — пропорционально числу записей и не короче 1,5 с; при reduced motion — 0,4 с.
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 400 : kind === 'full' ? 6500 : Math.max(1500, Math.round((6500 * order.length) / runOrder.length));
    state.run = { status: 'running', kind, order, ids: new Set(order.map((r) => r.id)), startedAt: Date.now(), shown: 0, started: performance.now(), duration, feedRendered: 0 };
    state.resultFilter = 'all';
    state.assigned.clear();
    renderChecks();
    const frame = (now) => {
      const t = Math.min(1, (now - state.run.started) / state.run.duration);
      state.run.shown = Math.round(state.run.order.length * (1 - (1 - t) ** 3));
      updateRunLive();
      if (t < 1) requestAnimationFrame(frame);
      else {
        state.run.status = 'done';
        // Журнал: номер, время запуска, вид, записи прогона и счётчики по ним.
        state.runs.push({ n: state.runs.length + 1, at: state.run.startedAt, kind, ids: order.map((r) => r.id), counts: runCounts(order) });
        renderChecks();
        // Дашборд «Обзора» обновляется и тогда, когда пользователь открыл его во время прогона.
        if (state.screen === 'overview') renderOverview();
      }
    };
    requestAnimationFrame(frame);
  }
```

`resultView()` — первое слово тела `records` заменить на `state.run.order`; перед функцией комментарий:

```js
  // Результаты последнего прогона: полный прогон даёт все записи, пакетный — записи пакета.
```

`renderResults()`: `const counts = runCounts();` → `const counts = runCounts(state.run.order);`; `tab.id === 'all' ? records.length` → `tab.id === 'all' ? state.run.order.length`.

`summaryTiles()`: `const counts = runCounts();` → `const counts = runCounts(state.run.order);`.

`updateRunLive()`: `runOrder.slice(0, state.run.shown)` → `state.run.order.slice(0, state.run.shown)`; `из ${runOrder.length}` → `из ${state.run.order.length}`; `pct(state.run.shown, runOrder.length)` → `pct(state.run.shown, state.run.order.length)`.

- [ ] **Step 7: Скрипт — пакет на «Проверках»**

Заменить `renderPackage()`:

```js
  // Пакет показан на «Реестре» и «Проверках»: после изменения перерисовываются активный экран «Реестра», кнопки запуска и полоса пакета.
  function renderPackage() {
    if (state.screen === 'registry') renderRegistry();
    renderRunButtons();
    renderPackageStrip();
  }
```

После `togglePackage()`:

```js
  // «Очистить пакет» на «Проверках»: результаты и журнал прогона от пакета не зависят.
  function clearPackage() {
    state.package.clear();
    syncPackageFilter();
    renderPackage();
  }
```

В карте действий: `run: () => startRun('full'),` вместо `run: startRun,`; добавить `'run-package': () => startRun('package'), 'show-package': () => openInRegistry({ packageOnly: true }), 'clear-package': clearPackage,`.

- [ ] **Step 8: Пересобрать и прогнать приёмку**

```bash
node tz-demo/tools/build.mjs | tail -1
node "$SCRATCH/check-package.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots" > "$SCRATCH/run.log" 2>&1; echo "exit code: $?"; grep "Сценарий\|НАРУШЕНИЕ\|ОШИБКА\|Итог" "$SCRATCH/run.log"
```

Expected: сценарии 11, 14, 12, 1, 12, 2, 3, 4, 6, 13, 7, 5 без нарушений; нарушения только внутри `Сценарий 10` (дашборд и карточка ещё показывают прежние тексты); `ОШИБКА в сценарии 9: Error: нет элемента #log-button`.

---

### Task 7: «Обзор» и карточка записи — результат последнего прогона

**Files:**
- Modify: `tz-demo/src/index.html`, пересобранная страница

**Interfaces:**
- Consumes: `state.run.kind`, `state.run.ids`, `state.run.order` (задача 6).
- Produces: дашборд и карточка показывают результат последнего прогона.

- [ ] **Step 1: Скрипт — дашборд**

Заменить `renderDashboard()`:

```js
  function renderDashboard() {
    const done = state.run.status === 'done';
    const machineRecs = records.filter(isMachineRecord);
    const providedRecs = machineRecs.filter((record) => houseDomainSet.has(record.domain));
    const missingCount = machineRecs.length - providedRecs.length;
    // Считаются записи последнего прогона: после пакетного — только записи пакета, до прогона и после полного — все.
    const scoped = (record) => state.run.kind !== 'package' || state.run.ids.has(record.id);
    const countedRecs = providedRecs.filter(scoped);
    const passCount = countedRecs.filter((record) => record.demo?.verdict === 'pass').length;
    const failCount = countedRecs.filter((record) => record.demo?.verdict === 'fail').length;
    const naCount = countedRecs.filter((record) => record.demo?.verdict === 'na').length;
    const readyCount = providedRecs.length - countedRecs.length;
    const dRecs = records.filter((record) => record.cls === 'D');
    const statusOfD = (record) => approvals.items.find((item) => `4.${item.n}` === record.section)?.status;
    const dDone = dRecs.filter((record) => statusOfD(record) === 'done').length;
    const dProgress = dRecs.filter((record) => statusOfD(record) === 'progress').length;
    const dPending = dRecs.filter((record) => statusOfD(record) === 'pending').length;
    const dOut = dRecs.length - dDone - dProgress - dPending;
    const eRecs = records.filter((record) => record.cls === 'E');
    const machineText = !done
      ? `выполнено 0; осталось ${machineRecs.length}: ${providedRecs.length} готовы к проверке, ${missingCount} без комплектов`
      : state.run.kind === 'package'
        ? `выполнено ${countedRecs.length} (✓ ${passCount} · ✗ ${failCount} · – ${naCount}); осталось ${machineRecs.length - countedRecs.length}: ${readyCount} готовы к проверке, ${missingCount} без комплектов`
        : `выполнено ${providedRecs.length} (✓ ${passCount} · ✗ ${failCount} · – ${naCount}); осталось ${missingCount} без комплектов`;
    const routes = [
      { label: 'Машина · классы A–C', total: machineRecs.length, text: machineText, attrs: 'data-go="checks"' },
      { label: 'Согласования · класс D', total: dRecs.length, text: `выполнено ${dDone}; осталось ${dRecs.length - dDone}: ${dProgress} в работе, ${dPending} ожидают, ${dOut} вне чек-листа`, attrs: 'data-go="approvals"' },
      { label: 'Экспертиза · класс E', total: eRecs.length, text: `выполнено 0; осталось ${eRecs.length}`, attrs: 'data-action="filter-class" data-value="E"' },
    ];
    const byDomain = new Map();
    for (const record of machineRecs) {
      const row = byDomain.get(record.domain) ?? { total: 0, checked: 0, pass: 0, fail: 0, na: 0 };
      row.total += 1;
      if (record.demo && houseDomainSet.has(record.domain) && scoped(record)) {
        row.checked += 1;
        row[record.demo.verdict] += 1;
      }
      byDomain.set(record.domain, row);
    }
    // Строки идут по убыванию числа проверок, при равенстве — по имени; название строки — значение из DOMAINS.
    const domainRows = [...byDomain.entries()].sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0])).map(([domain, row]) => {
      const provided = houseDomainSet.has(domain);
      const bar = !provided
        ? '<i class="bar-hatch" style="width:100%"></i>'
        : ['pass', 'fail', 'na'].map((verdict) => (row[verdict] ? `<i class="seg-${verdict}" style="width:${pct(row[verdict], row.total)}%"></i>` : '')).join('');
      const checked = done && provided ? row.checked : 0;
      const note = !provided ? 'нет комплектов' : done ? (row.checked ? `✓ ${row.pass} · ✗ ${row.fail} · – ${row.na}` : 'готова к проверке') : 'готова к проверке';
      return `<button type="button" class="dash-row" data-action="open-domain" data-value="${esc(domain)}" title="Открыть раздел ${esc(domain)} в реестре">
        <b>${esc(domain)}</b><span class="bar">${bar}</span><span class="dash-num">${checked} / ${row.total}</span><span class="dash-note">${note}</span>
      </button>`;
    }).join('');
    const runState = state.run.status === 'running' ? 'Идёт проверка…'
      : !done ? 'Прогон ещё не запускался'
      : state.run.kind === 'package' ? `Прогон завершён · пакет из ${state.run.order.length} ${state.run.order.length === 1 ? 'записи' : 'записей'}`
      : 'Прогон завершён · полный';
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

- [ ] **Step 2: Скрипт — карточка записи**

`renderRegistryDetail()`, строка свойств «Результат прогона» — условие и тексты:

```js
        <div><dt>Результат прогона</dt><dd>${outcome === 'nd'
          ? `${verdictChip(outcome)}<p class="note" style="margin-top: var(--s1)">Комплекты раздела ${esc(r.domain)} не загружены</p>`
          : state.run.status === 'done' && state.run.ids.has(r.id)
            ? (r.demo ? `${verdictChip(outcome)}<p class="note" style="margin-top: var(--s1)"><b>${esc(r.demo.fact)}</b> · ${esc(r.demo.evidence)}${r.demo.note ? ` · ${esc(r.demo.note)}` : ''}</p>` : verdictChip(outcome))
            : `<span class="note">${state.run.status === 'done' ? 'В последнем прогоне не проверялась' : 'Прогон ещё не запускался'}</span>`}</dd></div>
```

- [ ] **Step 3: Пересобрать и прогнать приёмку**

```bash
node tz-demo/tools/build.mjs | tail -1
node "$SCRATCH/check-package.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots" > "$SCRATCH/run.log" 2>&1; echo "exit code: $?"; grep -c "НАРУШЕНИЕ" "$SCRATCH/run.log"; grep "Сценарий\|ОШИБКА\|Итог" "$SCRATCH/run.log"
```

Expected: `0`; последний `Сценарий 9`; `ОШИБКА в сценарии 9: Error: нет элемента #log-button`.

---

### Task 8: Шапка сайта и журнал прогонов

**Files:**
- Modify: `tz-demo/src/index.html`, пересобранная страница

**Interfaces:**
- Consumes: `state.runs` (задача 6), `runCounts()` (существующая).
- Produces: `#log-button`, `#log-dialog`, `#log-list`; запись журнала `{ n, at, kind, house, tz, ids, counts }`; `state.logOpen`; действия `show-log`, `close-log`, `toggle-log-run`.

- [ ] **Step 1: CSS — кнопка журнала и пороги шапки**

После `.demo-badge { … }`:

```css
/* Кнопка журнала прогонов: от 1320 px — «Журнал · N», уже 1320 px — значок со счётчиком. */
.log-button { flex: none; }
.log-long, .log-short { display: inline-flex; align-items: center; gap: 6px; }
.log-button svg { width: 16px; height: 16px; }
@media (max-width: 1319px) { .log-long { display: none; } }
@media (min-width: 1320px) { .log-short { display: none; } }
```

Заменить блок порогов шапки (комментарий «Порог измерен…» и два `@media` под ним):

```css
/* Пороги шапки — проект .agents/plans/2026-11-27-nw-tz-demo-package-runs-design.md, раздел 3. Полный вариант без кнопки журнала помещается от 1762 px;
   с кнопкой «Журнал · N» подсказка клавиш скрыта уже 1900 px (иначе кнопка накладывается на шаги на окнах 1801–1878 px), значок со счётчиком — уже 1320 px. */
@media (min-width: 1801px) { .demo-badge-short { display: none; } }
@media (max-width: 1900px) { .keyhint { display: none; } }
@media (max-width: 1800px) {
  .brand-product, .brand-sep { display: none; }
  .demo-badge-long { display: none; }
}
/* Подписи шагов скрыты уже 1259 px: иначе значок журнала накладывается на шаги на окнах 1181–1224 px. */
@media (max-width: 1259px) { .step-label { display: none; } }
```

В блоке `@media (max-width: 1180px) { … }` строку `.step-label { display: none; }` удалить.

- [ ] **Step 2: CSS — окно журнала**

После блока окна «Посмотреть оригинал» (после `.orig-foot { … }`):

```css
/* Окно журнала прогонов собрано из классов окна «оригинала»: та же рамка, шапка и подвал; оно шире — в строке прогона три значения. */
.log-modal { width: min(880px, calc(100vw - 48px)); }
.log-list { flex: 1; min-height: 0; padding: var(--s3) var(--s5); overflow: auto; display: grid; gap: var(--s2); align-content: start; }
.log-empty { display: grid; gap: var(--s3); padding: var(--s6); text-align: center; color: var(--ink-2); }
.log-item { border: 1px solid var(--line); border-radius: var(--radius-sm); }
.log-head { display: flex; align-items: center; justify-content: space-between; gap: var(--s4); width: 100%; padding: var(--s2) var(--s3); border: 0; border-radius: var(--radius-sm); background: transparent; text-align: left; cursor: pointer; }
.log-head:hover, .log-head[aria-expanded="true"] { background: var(--bg); }
.log-when, .log-what { display: block; }
.log-when { font-weight: 600; }
.log-what { font-size: 13px; color: var(--ink-2); }
.log-total { flex: none; font-size: 13px; color: var(--ink-2); font-variant-numeric: tabular-nums; white-space: nowrap; }
/* Детали прогона: до 1063 строк, прокручиваются внутри окна. */
.log-details { max-height: 280px; overflow: auto; border-top: 1px solid var(--line); }
.log-row { display: grid; grid-template-columns: 150px 110px minmax(0, 1fr); gap: var(--s3); align-items: center; padding: var(--s1) var(--s3); border-bottom: 1px solid var(--line); font-size: 13px; }
.log-row:last-child { border-bottom: 0; }
.log-row .verdict { justify-self: start; }
.log-id { display: flex; align-items: center; gap: 6px; font-family: var(--mono); font-size: 12px; color: var(--ink-3); }
.log-short { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
```

- [ ] **Step 3: Разметка — кнопка в шапке и окно журнала**

В `.topbar` после `<nav class="stepper" …></nav>`:

```html
  <button type="button" class="btn btn-sm log-button" id="log-button" data-action="show-log" aria-haspopup="dialog"></button>
```

После диалога `#orig-dialog`:

```html
<dialog class="orig-modal log-modal" id="log-dialog" aria-labelledby="log-title">
  <div class="orig-head">
    <div>
      <h3 id="log-title">Журнал прогонов</h3>
      <div class="detail-place" id="log-place"></div>
    </div>
    <button type="button" class="btn btn-sm" data-action="close-log">Закрыть</button>
  </div>
  <div class="log-list" id="log-list"></div>
  <div class="orig-foot"><span>Прогон — полный по реестру или по пакету из «Реестра». Клик по строке показывает записи прогона.</span><span>Esc — закрыть</span></div>
</dialog>
```

- [ ] **Step 4: Скрипт — журнал**

После `ROUTE_TEXT`:

```js
  const RUN_KIND = { full: 'Полный прогон', package: 'Пакет' };
```

В `state` после `runs: [],`:

```js
    // Номер раскрытого прогона в окне журнала; null — все свёрнуты.
    logOpen: null,
```

Перед `/* ---------- Трассировка ---------- */`:

```js
  /* ---------- Журнал прогонов ---------- */

  const LOG_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3 4h10M3 8h10M3 12h6"/></svg>';

  // Кнопка журнала в шапке: число прогонов сеанса; до первого прогона неактивна.
  function renderLogButton() {
    const n = state.runs.length;
    const button = $('#log-button');
    button.innerHTML = `<span class="log-long" aria-hidden="true">Журнал · ${n}</span><span class="log-short" aria-hidden="true">${LOG_ICON}${n}</span>`;
    button.setAttribute('aria-label', `Журнал прогонов: ${n}`);
    button.title = n ? 'Журнал прогонов' : 'Журнал прогонов — прогонов ещё не было';
    button.disabled = !n;
  }

  const runTime = (ms) => {
    const date = new Date(ms);
    const pad = (value) => String(value).padStart(2, '0');
    return `${pad(date.getDate())}.${pad(date.getMonth() + 1)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };

  // Итог прогона ненулевыми сегментами; «!» — согласования и экспертиза вместе.
  const runTotal = (counts) => {
    const parts = ['pass', 'fail', 'na', 'nd'].filter((verdict) => counts[verdict]).map((verdict) => `${SYMBOL[verdict]} ${counts[verdict]}`);
    const routed = (counts.approval ?? 0) + (counts.manual ?? 0);
    if (routed) parts.push(`! ${routed}`);
    return parts.join(' · ');
  };

  function renderLog() {
    $('#log-place').textContent = `${state.runs.length} ${plural(state.runs.length, 'прогон', 'прогона', 'прогонов')} за сеанс`;
    $('#log-list').innerHTML = state.runs.length
      ? state.runs.slice().reverse().map((run) => {
        // Детали рисуются только у раскрытого прогона: у полного прогона список занимает до 1063 строк.
        const shown = state.logOpen === run.n ? new Set(run.ids) : null;
        const rows = shown ? records.filter((r) => shown.has(r.id)).map((r) => `
          <div class="log-row">${verdictChip(outcomeOf(r))}<span class="log-id">${esc(r.id)} ${revTag(r)}</span><span class="log-short" title="${esc(r.short)}">${esc(r.short)}</span></div>`).join('') : '';
        return `
        <div class="log-item">
          <button type="button" class="log-head" aria-expanded="${Boolean(shown)}" data-action="toggle-log-run" data-value="${run.n}">
            <span><span class="log-when">Прогон ${run.n} · ${runTime(run.at)}</span><span class="log-what">${RUN_KIND[run.kind]} — ${run.ids.length} ${plural(run.ids.length, 'запись', 'записи', 'записей')} · ${esc(run.house)} · ${esc(run.tz)}</span></span>
            <span class="log-total">${runTotal(run.counts)}</span>
          </button>
          ${rows ? `<div class="log-details">${rows}</div>` : ''}
        </div>`;
      }).join('')
      : '<div class="log-empty"><b>Прогонов ещё не было</b><span>Запустите полный прогон или пакет на экране «Проверки».</span></div>';
  }
```

- [ ] **Step 5: Скрипт — прогон запоминает дом и ревизию**

В `startRun()` объект `state.run` получает поля дома и ревизии, а запись журнала — их значения:

```js
    state.run = { status: 'running', kind, order, ids: new Set(order.map((r) => r.id)), house: houseOf().name, tz: tzLabel(), startedAt: Date.now(), shown: 0, started: performance.now(), duration, feedRendered: 0 };
```

```js
        // Журнал: номер, время запуска, вид, дом и ревизия ТЗ на момент запуска, записи прогона и счётчики по ним.
        state.runs.push({ n: state.runs.length + 1, at: state.run.startedAt, kind, house: state.run.house, tz: state.run.tz, ids: order.map((r) => r.id), counts: runCounts(order) });
        renderLogButton();
```

- [ ] **Step 6: Скрипт — действия, подложка, клавиши, запуск страницы**

В карте действий добавить: `'show-log': () => { renderLog(); $('#log-dialog').showModal(); }, 'close-log': () => $('#log-dialog').close(), 'toggle-log-run': () => { state.logOpen = state.logOpen === Number(value) ? null : Number(value); renderLog(); },`.

Заменить обработчик клика по подложке окна «оригинала» (комментарий и три строки `addEventListener`):

```js
  // Клик по подложке закрывает окна «оригинала» и журнала; Esc и кнопки «Закрыть» работают сами.
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('click', (event) => {
      if (event.target === event.currentTarget) event.currentTarget.close();
    });
  }
```

В обработчике клавиш заменить комментарий и строку под ним:

```js
    // Пока открыто окно «оригинала» или журнала, клавиши не управляют страницей: окно закрывается само по Esc.
    if (document.querySelector('dialog[open]')) return;
```

Перед `show(location.hash.slice(1));` — `renderLogButton();`.

- [ ] **Step 7: Пересобрать и прогнать приёмку**

```bash
node tz-demo/tools/build.mjs | tail -1
node "$SCRATCH/check-package.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots" > "$SCRATCH/run.log" 2>&1; echo "exit code: $?"; grep -c "НАРУШЕНИЕ\|ОШИБКА" "$SCRATCH/run.log"; tail -1 "$SCRATCH/run.log"
```

Expected: `exit code: 0`, `0`, `Итог: проверок … нарушений 0`.

---

### Task 9: Полная приёмка

**Files:**
- Inspect: `$SCRATCH/shots`, `$SCRATCH/run.log`, `git status`

- [ ] **Step 1: Приёмка страницы**

```bash
node "$SCRATCH/check-package.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots" > "$SCRATCH/final.log" 2>&1; echo "exit code: $?"; grep -c "^  ок:" "$SCRATCH/final.log"; tail -1 "$SCRATCH/final.log"
```

Expected: `exit code: 0`, в конце `Итог: проверок … нарушений 0`; строк `НАРУШЕНИЕ` и `ОШИБКА` — ноль.

- [ ] **Step 2: Правила на испорченных данных — обе сборки**

```bash
node "$SCRATCH/check-rules.mjs" registry > "$SCRATCH/rules-registry.log" 2>&1; echo "registry exit code: $?"; tail -1 "$SCRATCH/rules-registry.log"
node "$SCRATCH/check-rules.mjs" page > "$SCRATCH/rules-page.log" 2>&1; echo "page exit code: $?"; tail -1 "$SCRATCH/rules-page.log"
git status --short -- tz-demo/data/
```

Expected: оба кода `0`, обе строки `Итог: нарушений 0`; в статусе `tz-demo/data/` — только ` M tz-demo/data/registry.json` и `?? tz-demo/data/tz-revisions.json`.

- [ ] **Step 3: Просмотреть снимки**

| Снимок | Что должно быть видно |
|---|---|
| `overview-1536x740.png` | третий список «ТЗ: Ревизия 5 от 06.08.2026», над заголовком «ТЗ по жилым домам · ревизия 5 от 06.08.2026», строка выбора в одну строку |
| `registry-package-1536x740.png` | «Реестр требований · ТЗ ревизия 5»; у строк метки REV5 под идентификатором, у записей класса A — точки-маркеры; чип «В пакете 230»; кнопка шапки неактивна |
| `checks-package-run-1536x740.png` | «Проверить всё» и «Проверить пакет (230)»; плитки 142 / 125 / 11 / 6 / 88 / 0; полоса пакета справа от вкладок |
| `overview-package-run-1536x740.png` | «Прогон завершён · пакет из 230 записей», АР «102 / 370» |
| `log-dialog-1536x740.png` | окно журнала: два прогона, пакетный раскрыт, у записей метки REV5 |
| `screen-registry-1280x650.png`, `screen-checks-1280x650.png`, `screen-overview-1280x650.png` | те же экраны на узком окне: значок журнала в шапке, полоса пакета без разбивки, итог комплекта на второй строке |
| остальные `screen-*-1536x740.png` | семь экранов после очистки пакета и полного прогона, без наложений |

- [ ] **Step 4: Объём изменений и предусловие следующего плана**

```bash
git diff --check -- tz-demo; git status --short -- tz-demo .agents/plans/2026-11-27-nw-tz-demo-package-runs-*
git diff --numstat -- tz-demo
test -f tz-demo/data/tz-revisions.json && echo "манифест есть"; grep -c '"rev": 5' tz-demo/data/registry.json; grep -n "^export function loadManifest" tz-demo/tools/lib.mjs; grep -c 'id="tz-select"' tz-demo/src/index.html; grep -c "state\.tz\|state\.package\|packageOnly" tz-demo/src/index.html
```

Expected: `git diff --check` ничего не печатает; `numstat` для `tz-demo/data/registry.json` — `1063 0`, для `orig.json` строки нет; затем `манифест есть`, `1063`, строка с `export function loadManifest()`, `1`, число не меньше `3`.

---

### Task 10: Статус проекта и отчёт

- [ ] **Step 1: Статус в спеке**

В [2026-11-27-nw-tz-demo-package-runs-design.md](2026-11-27-nw-tz-demo-package-runs-design.md) строку «Статус» заменить на внесённую с датой, числом проверок приёмки и ссылкой на план (как в проекте дашборда «Обзора»).

- [ ] **Step 2: Отчёт пользователю**

Что изменено, результат проверки (числа, коды выхода), где снимки, замеченное и не исправленное; порядок с планами ревизий ТЗ и картинок ТЗ — предусловие выполнено. Коммит — только по отдельному указанию.

---

## Приложение А. `$SCRATCH/check-package.mjs`

```js
// Приёмка проекта «пакет проверок, журнал прогонов и ревизии ТЗ» демо проверки ТЗ — таблица приёмки
// .agents/plans/2026-11-27-nw-tz-demo-package-runs-design.md. Номер сценария — номер строки таблицы.
// Ведёт безголовый Chrome по сценариям в порядке зависимостей и выходит с кодом 1 при любом нарушении
// или отсутствии элемента. Файлы репозитория не меняет: снимки пишет в каталог третьего аргумента.
// Использование: node check-package.mjs <chrome.exe> <page.html> <shots-dir>
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [chromePath, pagePath, shotsDir] = process.argv.slice(2);
const SIZES = [[1280, 650], [1536, 740], [1920, 950]];
const HEADER_WIDTHS = [1181, 1259, 1260, 1280, 1319, 1320, 1800, 1801, 1810, 1878, 1879, 1900, 1901, 1920];
const SCREENS = ['overview', 'approach', 'registry', 'trace', 'checks', 'approvals', 'roadmap'];
const FULL_TABS = ['Все · 1063', 'Отклонения · 11', 'Нет данных · 282', 'Соответствует · 597', 'Неприменимо · 6', 'Не для машины · 167'];
const FULL_TILES = ['614 проверено машиной (A–C)', '597 соответствует', '11 отклонений', '6 неприменимо', '282 нет данных', '167 согласований 126 · экспертиза 41'];
// Контейнеры, прямые потомки которых не пересекаются: шапка сайта, шапки экранов, фильтры, ряд вкладок, КПИ, заголовок дашборда, кнопки карточки.
const CONTAINERS = ['.topbar', '.screen.active .screen-head', '.screen.active .filters', '.screen.active .results-toolbar', '.screen.active .kpis', '.screen.active .dash-head', '.screen.active .detail-quote-head', '.screen.active .object-picks'];

const port = 9400 + Math.floor(Math.random() * 400);
const profile = mkdtempSync(join(tmpdir(), 'nw-tz-package-'));
mkdirSync(shotsDir, { recursive: true });
const browser = spawn(chromePath, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--force-device-scale-factor=1', 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let checks = 0;
let failures = 0;
let current = 0;

// Удаляет временные профили этого запуска: Chrome освобождает папку позже завершения процесса.
function removeProfiles() {
  for (const name of readdirSync(tmpdir())) {
    if (!name.startsWith('nw-tz-package-')) continue;
    try {
      rmSync(join(tmpdir(), name), { recursive: true, force: true, maxRetries: 20, retryDelay: 400 });
    } catch {
      // Профиль занят завершающимся процессом Chrome: папка удалится следующим запуском.
    }
  }
}

let socket;
try {
  let target;
  for (let attempt = 0; attempt < 60 && !target; attempt += 1) {
    await sleep(250);
    try {
      target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((item) => item.type === 'page');
    } catch {
      // Порт отладки открывается позже списка целей; повторяем.
    }
  }
  if (!target) throw new Error('Chrome не открыл порт отладки');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }));
  let seq = 0;
  const pending = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  });
  const send = (method, params = {}) => new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const reply = await send('Runtime.evaluate', { expression, returnByValue: true });
    if (reply.result.exceptionDetails) throw new Error(reply.result.exceptionDetails.exception?.description ?? 'ошибка вычисления');
    return reply.result.result.value;
  };
  // Чтения бросают ошибку с селектором, если элемента нет: отсутствие элемента — нарушение, а не пустая строка.
  const node = (selector, body) => evaluate(`(() => { const node = document.querySelector(${JSON.stringify(selector)}); if (!node) throw new Error('нет элемента ${selector}'); return ${body}; })()`);
  const text = (selector) => node(selector, `node.textContent.replace(/\\s+/g, ' ').trim()`);
  const texts = (selector) => evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].map((item) => item.textContent.replace(/\\s+/g, ' ').trim())`);
  const click = (selector) => node(selector, 'node.click(); true');
  const count = (selector) => evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
  const matches = (selector, source) => node(selector, `new RegExp(${JSON.stringify(source)}).test(node.textContent.replace(/\\s+/g, ' ').trim())`);
  const shown = (selector) => node(selector, `getComputedStyle(node).display !== 'none'`);
  const heightOf = (selector) => node(selector, 'Math.round(node.getBoundingClientRect().height)');
  const buttonState = (selector) => node(selector, `node.textContent.replace(/\\s+/g, ' ').trim() + ' | ' + node.disabled`);
  // В кнопке журнала два варианта подписи, скрытый тоже входит в textContent: читается полный вариант.
  const logState = () => node('#log-button', `[node.querySelector('.log-long').textContent.trim(), node.disabled]`);
  const screen = () => evaluate(`document.querySelector('.screen.active').dataset.screen`);
  const scroll = () => evaluate(`(() => { const box = document.querySelector('.screen.active'); return box.scrollHeight - box.clientHeight; })()`);
  const tiles = () => evaluate(`[...document.querySelectorAll('.summary-tile')].map((tile) => tile.querySelector('b').textContent + ' ' + tile.querySelector('span').textContent)`);
  // Высота элемента отличается от ожидаемой не больше чем на 1 px.
  const near = (selector, wanted) => node(selector, `Math.abs(node.getBoundingClientRect().height - ${wanted}) <= 1`);
  // Центры двух элементов по вертикали совпадают: элементы стоят в одной строке.
  const withinLine = (a, b) => evaluate(`(() => { const p = document.querySelector(${JSON.stringify(a)}).getBoundingClientRect(); const q = document.querySelector(${JSON.stringify(b)}).getBoundingClientRect(); return Math.abs(p.top + p.height / 2 - (q.top + q.height / 2)) <= 3; })()`);
  const dashRow = (domain) => evaluate(`(() => { const row = [...document.querySelectorAll('#dash-panel .dash-row')].find((item) => item.dataset.value === ${JSON.stringify(domain)}); return row ? [row.querySelector('.dash-num').textContent, row.querySelector('.dash-note').textContent] : null; })()`);
  // Колонка идентификатора строки реестра: высота строки, ширина первой строки, отступ метки ревизии от левого края, метка ниже первой строки.
  const idColumn = (id) => evaluate(`(() => {
    const rect = (item) => item.getBoundingClientRect();
    const row = document.querySelector('.reg-row[data-id="${id}"]');
    const column = row.querySelector('.reg-id');
    const line = row.querySelector('.reg-id-line');
    const tag = row.querySelector('.rev-tag');
    return { rowH: rect(row).height, lineW: Math.round(rect(line).width), tagLeft: Math.round(rect(tag).left - rect(column).left), below: rect(tag).top >= rect(line).bottom - 1 };
  })()`);
  const runButtons = () => evaluate(`['#run-button', '#package-run-button'].map((selector) => document.querySelector(selector).textContent.trim() + ' | ' + document.querySelector(selector).disabled)`);
  const viewport = async ([width, heightPx]) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height: heightPx, deviceScaleFactor: 1, mobile: false });
    await sleep(250);
  };
  const motion = (value) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  const key = async (name, code) => {
    const base = { key: name, code: name, windowsVirtualKeyCode: code };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  };
  const shot = async (name) => {
    const reply = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(shotsDir, name), Buffer.from(reply.result.data, 'base64'));
  };
  // Ждёт завершения прогона: кнопки запуска снова активны, вкладки результатов нарисованы.
  const waitRun = async () => {
    for (let attempt = 0; attempt < 300; attempt += 1) {
      await sleep(50);
      if (await evaluate(`Boolean(document.querySelector('#run-button')) && !document.querySelector('#run-button').disabled && Boolean(document.querySelector('#result-tabs .tab'))`)) return;
    }
    throw new Error('прогон не завершился за 15 с');
  };

  function expect(name, actual, wanted) {
    checks += 1;
    if (JSON.stringify(actual) === JSON.stringify(wanted)) {
      console.log(`  ок: ${name}`);
      return;
    }
    failures += 1;
    console.log(`  НАРУШЕНИЕ ${current}: ${name} — получено ${JSON.stringify(actual)}, ожидалось ${JSON.stringify(wanted)}`);
  }
  async function scenario(n, name, body) {
    current = n;
    console.log(`\nСценарий ${n}: ${name}`);
    await body();
    expect('ошибки выполнения пусты', await evaluate('window.__demoErrors ?? []'), []);
  }

  const HEADER = `(() => {
    const rect = (item) => item.getBoundingClientRect();
    const visible = (selector) => getComputedStyle(document.querySelector(selector)).display !== 'none';
    const steps = [...document.querySelectorAll('#stepper .step')];
    const log = rect(document.querySelector('#log-button'));
    return { long: visible('#log-button .log-long'), short: visible('#log-button .log-short'), keyhint: visible('.keyhint'), labels: visible('.step-label'), gapBadge: Math.round(log.left - rect(steps.at(-1)).right), gapBrand: Math.round(rect(steps[0]).left - rect(document.querySelector('.brand')).right) };
  })()`;
  const LOG_ROWS = `[...document.querySelectorAll('#log-list .log-item')].map((item) => [item.querySelector('.log-when').textContent, item.querySelector('.log-what').textContent, item.querySelector('.log-total').textContent, item.querySelector('.log-head').getAttribute('aria-expanded')])`;
  const SAME_TAG = `[...new Set([...document.querySelectorAll(%SELECTOR%)].map((tag) => tag.textContent))]`;
  // Прямые видимые потомки контейнера попарно не пересекаются.
  const OVERLAPS = `((selector) => {
    const rects = [...document.querySelector(selector).children].map((item) => item.getBoundingClientRect()).filter((item) => item.width > 0 && item.height > 0);
    const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    return rects.some((a, i) => rects.slice(i + 1).some((b) => hit(a, b)));
  })`;
  const withDate = (title) => title.replace(/\d{2}\.\d{2} \d{2}:\d{2}/, 'ДАТА');

  await send('Page.enable');
  await viewport([1536, 740]);
  await motion('reduce');
  await send('Page.navigate', { url: pathToFileURL(resolve(pagePath)).href });
  await sleep(1500);

  await scenario(11, '«Обзор», список «ТЗ» и надписи из выбранной ревизии', async () => {
    expect('подписи списков объекта', await evaluate(`[...document.querySelectorAll('.object-picks label')].map((label) => label.childNodes[0].textContent.trim())`), ['Квартал', 'Здание', 'ТЗ']);
    expect('варианты списка «ТЗ»', await texts('#tz-select option'), ['Ревизия 5 от 06.08.2026']);
    expect('выбранная ревизия', await node('#tz-select', 'node.selectedOptions[0].textContent'), 'Ревизия 5 от 06.08.2026');
    expect('надпись над заголовком', await text('#overview-eyebrow'), 'ТЗ по жилым домам · ревизия 5 от 06.08.2026');
    expect('КПИ', await evaluate(`[...document.querySelectorAll('#kpis .kpi')].map((kpi) => kpi.querySelector('b').textContent + ' ' + kpi.querySelector('span').textContent)`), ['292 страниц в ТЗ', '47 страниц текста с требованиями', '1063 требований в реестре', '140 из них требуют согласования', '38 приложений с типовыми решениями']);
    expect('строка об источнике', await text('#source-line'), 'Основной текст с требованиями — страницы 6–52, приложения 1–38 — страницы 53–292. Требования в реестре приведены дословно.');
    expect('строка выбора в одну строку, 1536×740', await withinLine('#tz-select', '#object-total'), true);
    expect('прокрутка «Обзора» до прогона, 1536×740', await scroll(), 0);
    expect('панель объекта и таблица маршрутов видны без прокрутки, 1536×740', await evaluate(`(() => { const visible = (selector) => document.querySelector(selector).getBoundingClientRect().bottom <= innerHeight; return visible('.object-panel') && visible('#dash-panel .dash-table'); })()`), true);
    await viewport([1920, 950]);
    expect('строка выбора в одну строку, 1920×950', await withinLine('#tz-select', '#object-total'), true);
    await viewport([1280, 650]);
    expect('итог комплекта на второй строке, 1280×650', await withinLine('#tz-select', '#object-total'), false);
    expect('прокрутка «Обзора» до прогона, 1280×650', await scroll(), 89);
    await viewport([1536, 740]);
    await shot('overview-1536x740.png');
  });

  await scenario(14, '«Подход», «Трассировка», «Согласования», окно «Оригинал в ТЗ»', async () => {
    await click('.step[data-go="approach"]');
    expect('карточка «ТЗ» на «Подходе»', await text('#approach-tz-text'), '292 страницы текста, таблиц и 38 приложений. Вручную их читают выборочно, и следа проверки не остаётся.');
    expect('метка ревизии у образца', await text('.example-head .rev-tag'), 'REV5');
    expect('подсказка метки', await node('.example-head .rev-tag', 'node.title'), 'Ревизия 5 от 06.08.2026: формулировка действует с этой ревизии');
    expect('строка образца 26 px', await near('.example-head', 26), true);
    await click('.step[data-go="trace"]');
    expect('надпись «Трассировки»', await text('#trace-eyebrow'), 'Трассировка · ТЗ ревизия 5');
    await click('.step[data-go="approvals"]');
    expect('надпись «Согласований»', await text('#approvals-eyebrow'), 'Согласования · ТЗ ревизия 5');
    await click('.step[data-go="registry"]');
    await click('.reg-row[data-id="ТЗ5-0019"]');
    await click('#reg-detail [data-action="show-original"]');
    expect('адрес записи в окне «Оригинал в ТЗ»', await matches('#orig-place', '^ТЗ5-0019 · ТЗ ревизия 5 · '), true);
    await key('Escape', 27);
    await sleep(200);
    expect('окно «Оригинал в ТЗ» закрыто', await node('#orig-dialog', 'node.open'), false);
  });

  await scenario(12, '«Реестр», метки ревизии', async () => {
    expect('надпись «Реестра»', await text('#registry-eyebrow'), 'Реестр требований · ТЗ ревизия 5');
    expect('заголовочная часть 73,5 px', await near('.registry-screen .screen-head', 73.5), true);
    expect('строк в списке', await count('#reg-list .reg-row'), 1063);
    expect('меток в списке', await count('#reg-list .reg-row .rev-tag'), 1063);
    expect('текст меток одинаков', await evaluate(SAME_TAG.replace('%SELECTOR%', JSON.stringify('#reg-list .rev-tag'))), ['REV5']);
    for (const id of ['ТЗ5-0001', 'ТЗ5-0532', 'ТЗ5-1063']) {
      const column = await idColumn(id);
      expect(`строка ${id}: высота 67,5 px`, column.rowH > 66.5 && column.rowH < 68.5, true);
      expect(`строка ${id}: метка второй строкой у левого края`, [column.tagLeft, column.below], [0, true]);
    }
    expect('метка в шапке карточки', await text('#reg-detail .detail-id .rev-tag'), 'REV5');
    expect('шапка карточки 42,5 px', await near('#reg-detail .detail-head', 42.5), true);
    expect('последняя строка свойств — «Ревизия ТЗ»', await text('#reg-detail .props > div:last-child dt'), 'Ревизия ТЗ');
    expect('значение строки ревизии', await matches('#reg-detail .props > div:last-child dd', '^Ревизия 5 от 06\\.08\\.2026\\s*Формулировка действует с этой ревизии$'), true);
  });

  await scenario(1, '«Реестр», добавление пачкой', async () => {
    await click('[data-filter="cls"][data-value="A"]');
    expect('счётчик списка', await text('#reg-count'), 'Показано 230 из 1063');
    expect('кнопка до добавления', await buttonState('#package-add'), 'Добавить показанные (230) для проверки | false');
    expect('чипа пакета нет', await count('#filter-package .chip'), 0);
    await click('#package-add');
    expect('чип пакета', await text('#filter-package .chip'), 'В пакете230');
    expect('строки с маркером', await count('.reg-row.in-package .reg-mark'), 230);
    expect('маркер виден', await shown('.reg-row[data-id="ТЗ5-0002"] .reg-mark'), true);
    expect('кнопка после добавления', await buttonState('#package-add'), 'Добавить показанные (0) для проверки | true');
    expect('подсказка неактивной кнопки', await node('#package-add', 'node.title'), 'Все показанные записи уже в пакете');
    expect('курсор недоступной кнопки', await node('#package-add', 'getComputedStyle(node).cursor'), 'default');
    expect('кнопка карточки', await text('#reg-detail [data-action="toggle-package"]'), 'Убрать из пакета');
  });

  await scenario(12, '«Реестр», строка в пакете: маркер и метка', async () => {
    const column = await idColumn('ТЗ5-0002');
    expect('маркер и идентификатор в первой строке — 74 px из 84 px', column.lineW, 74);
    expect('метка — второй строкой у левого края', [column.tagLeft, column.below], [0, true]);
  });

  await scenario(2, '«Реестр», поштучно и множество', async () => {
    await click('#reg-detail [data-action="toggle-package"]');
    expect('кнопка карточки после удаления', await text('#reg-detail [data-action="toggle-package"]'), 'Добавить в пакет');
    expect('чип пакета', await text('#filter-package .chip'), 'В пакете229');
    expect('маркер строки снят', await count('.reg-row[data-id="ТЗ5-0002"].in-package'), 0);
    await click('#reg-detail [data-action="toggle-package"]');
    expect('кнопка карточки после добавления', await text('#reg-detail [data-action="toggle-package"]'), 'Убрать из пакета');
    expect('маркер строки возвращён', await count('.reg-row[data-id="ТЗ5-0002"].in-package'), 1);
    await click('#package-add');
    expect('повторное добавление не дублирует', await text('#filter-package .chip'), 'В пакете230');
    await click('[data-filter="cls"][data-value="A"]');
    await click('[data-filter="cls"][data-value="B"]');
    expect('кнопка для класса B', await buttonState('#package-add'), 'Добавить показанные (541) для проверки | false');
    await click('[data-action="reset-filters"]');
    expect('фильтры сброшены', await text('#reg-count'), 'Показано 1063 из 1063');
    expect('пакет сохранён', await text('#filter-package .chip'), 'В пакете230');
  });

  await scenario(3, '«Реестр», высоты при непустом пакете', async () => {
    for (const [size, filtersHeight, firstLine] of [[[1536, 740], 104, true], [[1920, 950], 104, true], [[1280, 650], 147, false]]) {
      await viewport(size);
      expect(`панель фильтров, ${size.join('x')}`, await heightOf('.filters'), filtersHeight);
      expect(`шапка экрана, ${size.join('x')}`, await heightOf('.registry-screen .screen-head'), 74);
      expect(`чип пакета в первой строке, ${size.join('x')}`, await withinLine('#filter-package .chip', '#filter-cls'), firstLine);
    }
    await viewport([1536, 740]);
    await shot('registry-package-1536x740.png');
  });

  await scenario(4, '«Проверки», пакетный прогон', async () => {
    expect('кнопка пакетного прогона', await buttonState('#package-run-button'), 'Проверить пакет (230) | false');
    await click('.step[data-go="checks"]');
    expect('заголовок экрана', await text('.screen[data-screen="checks"] h2'), 'Прогон по всему реестру или по пакету');
    expect('кнопка полного прогона', await buttonState('#run-button'), 'Проверить всё | false');
    expect('кнопка в блоке до запуска', await text('#run-status [data-action="run"]'), 'Запустить всё');
    // Без reduced motion пакетный прогон длится 1,5 с; состояние хода читается одним обращением к странице.
    await motion('no-preference');
    await click('#package-run-button');
    const live = await evaluate(`(() => { const counter = document.querySelector('#run-live-counts'); return { counter: counter ? /^Проверено \\d+ из 230 /.test(counter.textContent.replace(/\\s+/g, ' ').trim()) : null, buttons: ['#run-button', '#package-run-button'].map((selector) => { const item = document.querySelector(selector); return item.disabled + ' ' + getComputedStyle(item).cursor + ' | ' + item.textContent.trim(); }) }; })()`);
    expect('счётчик хода', live.counter, true);
    expect('занятые кнопки и подпись запустившей', live.buttons, ['true progress | Проверить всё', 'true progress | Идёт проверка…']);
    await waitRun();
    await motion('reduce');
    expect('вкладки', await texts('#result-tabs .tab'), ['Все · 230', 'Отклонения · 11', 'Нет данных · 88', 'Соответствует · 125', 'Неприменимо · 6', 'Не для машины · 0']);
    expect('плитки', await tiles(), ['142 проверено машиной (A–C)', '125 соответствует', '11 отклонений', '6 неприменимо', '88 нет данных', '0 согласований 0 · экспертиза 0']);
    expect('строк результатов', await count('#results .res-row'), 230);
    expect('кнопки после прогона', await runButtons(), ['Проверить всё | false', 'Проверить пакет (230) | false']);
  });

  await scenario(6, '«Проверки», высоты с пакетом', async () => {
    expect('ряд вкладок, 1536×740', await heightOf('.results-toolbar'), 34);
    expect('прокрутка экрана, 1536×740', await scroll(), 0);
    expect('список результатов, 1536×740', await heightOf('#results'), 315);
    await viewport([1280, 650]);
    expect('полоса в ряду с вкладками, 1280×650', await withinLine('#result-tabs', '#package-strip'), true);
    expect('разбивка по классам скрыта, 1280×650', await shown('.package-breakdown'), false);
    expect('прокрутка экрана, 1280×650', await scroll(), 52);
    await viewport([1920, 950]);
    expect('полоса в ряду с вкладками, 1920×950', await withinLine('#result-tabs', '#package-strip'), true);
    expect('прокрутка экрана, 1920×950', await scroll(), 0);
    await viewport([1536, 740]);
    await shot('checks-package-run-1536x740.png');
  });

  await scenario(13, '«Проверки», ревизия в надписи и строках результата', async () => {
    expect('надпись «Проверок»', await text('#checks-eyebrow'), 'Автопроверки · дом 7.3 · ТЗ ревизия 5');
    expect('меток в строках результата', await count('#results .res-row .rev-tag'), 230);
    expect('текст меток одинаков', await evaluate(SAME_TAG.replace('%SELECTOR%', JSON.stringify('#results .res-row .rev-tag'))), ['REV5']);
    expect('метка в одной строке с идентификатором', await withinLine('#results .res-row .res-verdict small', '#results .res-row .rev-tag'), true);
    expect('высота строки результата 88,5 px, 1536×740', await near('#results .res-row', 88.5), true);
  });

  await scenario(10, '«Обзор» и карточка записи после пакетного прогона', async () => {
    await click('.step[data-go="overview"]');
    expect('состояние прогона', await text('#dash-panel .dash-state'), 'Прогон завершён · пакет из 230 записей');
    expect('маршрут «Машина»', await text('#dash-panel .dash-table tbody tr:first-child td:last-child'), 'выполнено 142 (✓ 125 · ✗ 11 · – 6); осталось 754: 472 готовы к проверке, 282 без комплектов');
    expect('строка АР', await dashRow('АР'), ['102 / 370', '✓ 90 · ✗ 8 · – 4']);
    expect('строка ЭОМ', await dashRow('ЭОМ'), ['0 / 144', 'готова к проверке']);
    expect('строка ГО', await dashRow('ГО'), ['0 / 2', 'нет комплектов']);
    expect('дашборд не выше 628 px, 1536×740', await heightOf('#dash-panel') <= 628, true);
    await shot('overview-package-run-1536x740.png');
    await click('.step[data-go="registry"]');
    await click('.reg-row[data-id="ТЗ5-0019"]');
    expect('запись пакета — вердикт', await matches('#reg-detail .props > div:nth-last-child(2) dd', '^✓Соответствует'), true);
    await click('.reg-row[data-id="ТЗ5-0029"]');
    expect('запись вне пакета', await text('#reg-detail .props > div:nth-last-child(2) dd'), 'В последнем прогоне не проверялась');
    await click('.reg-row[data-id="ТЗ5-0001"]');
    expect('запись без комплектов', await matches('#reg-detail .props > div:nth-last-child(2) dd', '^∅Нет данных\\s*Комплекты раздела Общие не загружены$'), true);
  });

  await scenario(7, 'Полоса пакета: «Показать в реестре»', async () => {
    await click('.step[data-go="checks"]');
    expect('метка пакета', await text('#package-strip .tag'), 'В пакете 230');
    expect('подсказка метки — разбивка по классам', await node('#package-strip .tag', 'node.title'), 'A 230');
    expect('разбивка по классам', await text('#package-strip .package-breakdown'), 'A 230');
    await click('#package-strip [data-action="show-package"]');
    expect('открыт «Реестр»', await screen(), 'registry');
    expect('чип пакета нажат', await node('#filter-package .chip', `node.getAttribute('aria-pressed')`), 'true');
    expect('список пакета', await text('#reg-count'), 'Показано 230 из 1063');
    expect('строк в списке', await count('#reg-list .reg-row'), 230);
    await click('[data-action="reset-filters"]');
    expect('фильтр пакета снят', await node('#filter-package .chip', `node.getAttribute('aria-pressed')`), 'false');
    expect('весь реестр', await text('#reg-count'), 'Показано 1063 из 1063');
  });

  await scenario(5, '«Проверки», полный прогон', async () => {
    await click('.step[data-go="checks"]');
    await click('#run-button');
    await waitRun();
    expect('вкладки', await texts('#result-tabs .tab'), FULL_TABS);
    expect('плитки', await tiles(), FULL_TILES);
    expect('строк результатов', await count('#results .res-row'), 1063);
    expect('кнопки после прогона', await runButtons(), ['Проверить всё | false', 'Проверить пакет (230) | false']);
  });

  await scenario(10, '«Обзор» и карточка записи после полного прогона', async () => {
    await click('.step[data-go="overview"]');
    expect('состояние прогона', await text('#dash-panel .dash-state'), 'Прогон завершён · полный');
    expect('маршрут «Машина»', await text('#dash-panel .dash-table tbody tr:first-child td:last-child'), 'выполнено 614 (✓ 597 · ✗ 11 · – 6); осталось 282 без комплектов');
    expect('строка АР', await dashRow('АР'), ['370 / 370', '✓ 358 · ✗ 8 · – 4']);
    expect('строка ЭОМ', await dashRow('ЭОМ'), ['0 / 144', 'нет комплектов']);
    await click('.step[data-go="registry"]');
    await click('.reg-row[data-id="ТЗ5-0029"]');
    expect('запись вне пакета — вердикт полного прогона', await matches('#reg-detail .props > div:nth-last-child(2) dd', '^✓Соответствует'), true);
  });

  await scenario(9, 'Журнал прогонов', async () => {
    expect('кнопка журнала', await logState(), ['Журнал · 2', false]);
    await click('#log-button');
    expect('окно журнала открыто', await node('#log-dialog', 'node.open'), true);
    expect('подзаголовок окна', await text('#log-place'), '2 прогона за сеанс');
    const rows = await evaluate(LOG_ROWS);
    expect('прогонов в журнале', rows.length, 2);
    expect('полный прогон — сверху', [withDate(rows[0][0]), rows[0][1], rows[0][2], rows[0][3]], ['Прогон 2 · ДАТА', 'Полный прогон — 1063 записи · дом 7.3 · ТЗ ревизия 5', '✓ 597 · ✗ 11 · – 6 · ∅ 282 · ! 167', 'false']);
    expect('пакетный прогон — вторым', [withDate(rows[1][0]), rows[1][1], rows[1][2], rows[1][3]], ['Прогон 1 · ДАТА', 'Пакет — 230 записей · дом 7.3 · ТЗ ревизия 5', '✓ 125 · ✗ 11 · – 6 · ∅ 88', 'false']);
    await click('#log-list .log-head[data-value="2"]');
    expect('полный прогон раскрыт', await count('#log-list .log-details .log-row'), 1063);
    await click('#log-list .log-head[data-value="2"]');
    expect('полный прогон свёрнут', await count('#log-list .log-details .log-row'), 0);
    await key('ArrowRight', 39);
    expect('стрелки при открытом журнале не переключают экран', await screen(), 'checks');
    await key('Escape', 27);
    await sleep(200);
    expect('Esc закрывает журнал', await node('#log-dialog', 'node.open'), false);
    await key('ArrowRight', 39);
    expect('после закрытия стрелки работают', await screen(), 'trace');
    await key('ArrowLeft', 37);
    expect('возврат на «Проверки»', await screen(), 'checks');
  });

  await scenario(13, 'Журнал: дом и ревизия ТЗ в строках и деталях прогона', async () => {
    await click('#log-button');
    expect('состав прогонов', await texts('#log-list .log-what'), ['Полный прогон — 1063 записи · дом 7.3 · ТЗ ревизия 5', 'Пакет — 230 записей · дом 7.3 · ТЗ ревизия 5']);
    await click('#log-list .log-head[data-value="1"]');
    expect('меток в деталях пакетного прогона', await count('#log-list .log-details .log-row .rev-tag'), 230);
    expect('метка в одной строке с идентификатором', await withinLine('#log-list .log-row .log-id', '#log-list .log-row .rev-tag'), true);
    await shot('log-dialog-1536x740.png');
    await key('Escape', 27);
    await sleep(200);
    expect('Esc закрывает журнал', await node('#log-dialog', 'node.open'), false);
  });

  await scenario(7, 'Очистка пакета', async () => {
    await click('#package-strip [data-action="show-package"]');
    await click('.step[data-go="checks"]');
    await click('#package-strip [data-action="clear-package"]');
    expect('полоса пакета скрыта', await node('#package-strip', 'node.hidden'), true);
    expect('кнопка пакетного прогона', await buttonState('#package-run-button'), 'Проверить пакет (0) | true');
    expect('курсор недоступной кнопки', await node('#package-run-button', 'getComputedStyle(node).cursor'), 'default');
    expect('результаты не изменились', await texts('#result-tabs .tab'), FULL_TABS);
    expect('строк результатов', await count('#results .res-row'), 1063);
    expect('журнал не изменился', await logState(), ['Журнал · 2', false]);
    await click('.step[data-go="registry"]');
    expect('фильтр пакета снят с опустевшим пакетом', await text('#reg-count'), 'Показано 1063 из 1063');
    expect('маркеров нет', await count('.reg-row.in-package'), 0);
    expect('чипа пакета нет', await count('#filter-package .chip'), 0);
    expect('кнопка добавления', await buttonState('#package-add'), 'Добавить показанные (1063) для проверки | false');
  });

  await scenario(8, 'Шапка сайта', async () => {
    for (const width of HEADER_WIDTHS) {
      await viewport([width, 740]);
      const row = await evaluate(HEADER);
      expect(`вариант кнопки журнала, ${width}`, [row.long, row.short], width >= 1320 ? [true, false] : [false, true]);
      expect(`наименьший зазор между шагами и соседями не меньше 10 px, ${width}`, Math.min(row.gapBadge, row.gapBrand) >= 10, true);
      expect(`подписи шагов, ${width}`, row.labels, width >= 1260);
    }
    for (const [width, keyhint] of [[1810, false], [1900, false], [1901, true], [1920, true]]) {
      await viewport([width, 740]);
      expect(`подсказка клавиш, ${width}`, (await evaluate(HEADER)).keyhint, keyhint);
    }
  });

  await scenario(15, 'Все семь экранов на трёх размерах', async () => {
    for (const size of SIZES) {
      await viewport(size);
      for (const id of SCREENS) {
        await click(`.step[data-go="${id}"]`);
        await sleep(120);
        expect(`горизонтальной прокрутки нет: ${id}, ${size.join('x')}`, await evaluate(`(() => { const box = document.querySelector('.screen.active'); return box.scrollWidth - box.clientWidth; })()`) <= 1, true);
        for (const container of CONTAINERS) {
          if (!(await count(container))) continue;
          expect(`наложений нет: ${container}, ${id}, ${size.join('x')}`, await evaluate(`${OVERLAPS}(${JSON.stringify(container)})`), false);
        }
        // «Обзор», «Реестр» и «Проверки» снимаются на каждом размере: на них добавлены элементы проекта.
        if (id === 'overview' || id === 'registry' || id === 'checks') await shot(`screen-${id}-${size.join('x')}.png`);
      }
    }
    await viewport([1536, 740]);
    for (const id of SCREENS) {
      await click(`.step[data-go="${id}"]`);
      await sleep(120);
      await shot(`screen-${id}-1536x740.png`);
    }
  });
} catch (error) {
  failures += 1;
  console.log(`\nОШИБКА в сценарии ${current}: ${error.message}`);
} finally {
  console.log(`\nИтог: проверок ${checks}, нарушений ${failures}`);
  socket?.close();
  browser.kill();
  await sleep(1500);
  removeProfiles();
  process.exitCode = failures ? 1 : 0;
}
```

## Приложение Б. `$SCRATCH/check-rules.mjs`

```js
// Правила манифеста ревизий ТЗ (раздел 5 проекта) и поле rev (раздел 9) на испорченных копиях данных:
// сборка останавливается с ожидаемым сообщением, файл восстанавливается, после проверки все файлы данных
// байт в байт прежние. Сообщения — фактические сообщения loadManifest() в tz-demo/tools/lib.mjs и сборки страницы.
// Запуск из корня репозитория, когда другие сеансы файлы демо не меняют.
// Использование: node check-rules.mjs registry   — правила 1–5 для сборки реестра
//                 node check-rules.mjs page      — правила 1–5 и правило rev для сборки страницы
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const stage = process.argv[2];
const DATA = resolve('tz-demo', 'data');
const FILES = { manifest: resolve(DATA, 'tz-revisions.json'), registry: resolve(DATA, 'registry.json'), orig: resolve(DATA, 'orig.json') };
const BUILDS = { registry: 'tz-demo/tools/build-registry.mjs', page: 'tz-demo/tools/build.mjs' };
if (!BUILDS[stage]) {
  console.log('Укажите сборку: registry или page.');
  process.exit(2);
}
const original = Object.fromEntries(Object.entries(FILES).map(([key, path]) => [key, readFileSync(path, 'utf8')]));
const good = JSON.parse(original.manifest)[0];
const withPatch = (patch) => `${JSON.stringify([{ ...good, ...patch }], null, 1)}\n`;
const MANIFEST_RULES = [
  ['правило 1 — не JSON', '{\n', 'Манифест ревизий ТЗ: файл не читается как JSON'],
  ['правило 1 — пустой массив', '[]\n', 'Манифест ревизий ТЗ: должен быть непустой массив ревизий'],
  ['правило 2 — n не целое положительное число', withPatch({ n: 0 }), 'Ревизия 0: n — не целое положительное число'],
  ['правило 2 — n не больше номера предыдущей', `${JSON.stringify([{ ...good, n: 6 }, good], null, 1)}\n`, 'Ревизия 5: n — не больше номера предыдущей ревизии (6)'],
  ['правило 3 — пустая name', withPatch({ name: '  ' }), 'Ревизия 5: name — пустая строка'],
  ['правило 3 — date не в виде ДД.ММ.ГГГГ', withPatch({ date: '6.08.2026' }), 'Ревизия 5: date — не в виде ДД.ММ.ГГГГ'],
  ['правило 4 — pages не целое положительное число', withPatch({ pages: 0 }), 'Ревизия 5: pages — не целое положительное число'],
  ['правило 5 — основной текст вне документа', withPatch({ textPages: 300 }), 'Ревизия 5: страницы основного текста выходят за пределы документа'],
];
const cases = MANIFEST_RULES.map(([name, content, message]) => ({ name, file: 'manifest', content, message }));
// Правило rev: у первой записи реестра стоит ревизия, которой нет в манифесте.
if (stage === 'page') {
  const records = JSON.parse(original.registry).map((record, i) => (i ? record : { ...record, rev: 4 }));
  cases.push({ name: 'правило rev — ревизии записи нет в манифесте', file: 'registry', content: `${JSON.stringify(records, null, 1)}\n`, message: 'Реестр: у записи ТЗ5-0001 поле rev «4» — такого номера ревизии нет в манифесте' });
}

let failures = 0;
for (const item of cases) {
  writeFileSync(FILES[item.file], item.content);
  let result;
  try {
    result = spawnSync('node', [BUILDS[stage]], { encoding: 'utf8' });
  } finally {
    writeFileSync(FILES[item.file], original[item.file]);
  }
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  const ok = result.status === 1 && output.includes(item.message);
  console.log(`${ok ? 'ок' : 'НАРУШЕНИЕ'}: ${item.name}${ok ? '' : ` — код выхода ${result.status}, вывод: ${output.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}
for (const [key, path] of Object.entries(FILES)) {
  const same = readFileSync(path, 'utf8') === original[key];
  console.log(`${same ? 'ок' : 'НАРУШЕНИЕ'}: файл ${path} ${same ? 'байт в байт прежний' : 'ОТЛИЧАЕТСЯ от исходного'}`);
  if (!same) failures += 1;
}
console.log(`\nИтог: нарушений ${failures}`);
process.exitCode = failures ? 1 : 0;
```

---

## Самопроверка плана

| Раздел спеки | Строка приёмки | Где реализован |
|---|---|---|
| 5. Манифест ревизий и поле `rev` | правила 1–5, `rev` | Задачи 2–3 — другой сеанс; сверка — задача 4а, шаги 2–3 |
| 6. Выбор ТЗ на «Обзоре» | 11 | Другой сеанс (план предусловия); сверка — задача 4а, шаг 4 |
| 7. Числа документа ТЗ | 11, 14 | Другой сеанс (план предусловия); сверка — задача 4а, шаг 4 |
| 8. Метка ревизии и надписи экранов | 12, 13, 14 | Задача 4b; журнал — задача 8 |
| 9. Сборка страницы | строка итога | Задача 3 — другой сеанс; сверка — задача 4а, шаг 2 |
| 1. «Реестр» — пакет | 1, 2, 3 | Задача 5 |
| 2. «Проверки» — пакет и два запуска | 4, 6, 13 | Задача 6 |
| 3. Журнал прогонов в шапке | 8, 9, 13 | Задача 8 |
| 4. «Обзор», карточка, модель данных | 10 | Задачи 6–8 |
| Все семь экранов | 15 | Задачи 8–9 |

## Состояние

**27.11.2026 — план написан; исполнение разделено между сеансами.** Проверяющие скрипты прогнаны на неизменённой странице: `check-package.mjs` останавливается в сценарии 11 на `#tz-select` (код выхода 1), пересборка реестра нынешними инструментами оставляет `registry.json` и `orig.json` без изменений. Спека дописана другим сеансом 27.11.2026 в 14:25 (разделы 5–9); план написан по этому тексту. В 15:36 тот же сеанс начал исполнять разделы 5–9 в рабочем дереве; по решению пользователя задачи 2–4 остаются за ним, задача 4а сверяет его результат, задачи 5–9 вносит этот сеанс после сообщения «готово». Задача 1 выполнена: оба скрипта в `%TEMP%\nw-tz-package`.

**27.11.2026 (вечер) — план выполнен полностью: задачи 4а, 4b, 5–10 приняты проверкой.** Исполнял третий сеанс последовательно после закрытия планов предусловия и ревизий ТЗ. Приёмка страницы `check-package.mjs`: 281 проверка, нарушений 0, код выхода 0. Правила `check-rules.mjs` для обеих сборок — 0 нарушений; пересборки реестра и страницы побайтно стабильны. Снимки — в `%TEMP%\nw-tz-package\shots`.

**Адаптация к раскладке ревизий ТЗ (по таблице плана предусловия).** `check-rules.mjs` читает `revisions/5/registry.json` и `revisions/5/orig.json`; текст отказа по `rev` — «Ревизия 5: у записи ТЗ5-0001 rev 4 — не номер ревизии из манифеста не позже 5». В `check-package.mjs` селектор `#approach-tz-text` заменён на `#approach-tz`; помощники шаблона — `revisionOption`/`revisionLabel` (в плане — `tzName`).

**Отступления от ожиданий задач (ожидания исправлены, поведение — по спеке).**
1. Задача 4а, шаг 4: остановка приёмки до задачи 4b — «нет элемента `.example-head .rev-tag`» в сценарии 14, а не `#package-add` в сценарии 1: план предусловия не добавлял метки ревизии.
2. Задача 5/строка списка: у `.reg-row:last-child` нижняя граница сделана прозрачной вместо нулевой — иначе последняя строка на 1 px ниже и не проходит «высота 67,5 px».
3. Задача 6, сценарий 2: перед поштучным переключением добавлен клик по строке `ТЗ5-0002` — карточка показывала выбранную в сценарии 12 запись `ТЗ5-0019`.
4. Задача 6, сценарий 6: высота списка результатов — 337 px, не 315: строка сводки после прогона устойчиво 113,5 px. Спека требует минимум 300 px и отсутствие прокрутки — выполнено.
5. Задача 7, сценарий 10: строка ЭОМ после пакетного прогона — «нет комплектов», не «готова к проверке»: ЭОМ вне разделов дома 7.3, как и после полного прогона; ожидание плана противоречило его же дашборду.
6. Задача 8, сценарий 9: строка журнала — «· дом 7.3 ·» (по таблице приёмки спеки); ожидания стрелок пересчитаны на фактический порядок экранов (реестр → проверки → трассировка) и старт сценария с «Реестра».
7. Задача 9, шаг 2: статус `tz-demo/data/` соответствует раскладке ревизий (удалённые плоские файлы, `?? revisions/`, `?? tz-revisions.json`), а не «только ` M registry.json`».
