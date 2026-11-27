# Исправление вёрстки демо проверки ТЗ — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Состояние на 27.11.2026:** план уже выполнен в другой сессии и повторно его не выполнять. Все пять правок CSS внесены в `tz-demo/src/index.html` дословно по этому плану одним применением, страница пересобрана, итоговая проверка — 42 из 42 состояния, код выхода 0. Поверх внесено оглавление реестра ([2026-11-26-nw-tz-demo-registry-outline-plan.md](2026-11-26-nw-tz-demo-registry-outline-plan.md)). Промежуточные прогоны после каждой задачи не выполнялись, поэтому флажки ниже не отмечены.

**Goal:** демо-страница `tz-demo/NW-ТЗ-автопроверка.html` работает без наездов в шапке и без обрезанных блоков на любом размере рабочего стола.

**Architecture:** страница переходит на рамку приложения: шапка неподвижна, активный экран занимает высоту под ней и сам прокручивается, рабочие экраны держат списки в панелях высотой не ниже 300 px. Правки — только CSS шаблона `tz-demo/src/index.html`; собранная страница получается пересборкой.

**Tech Stack:** HTML, CSS (grid, media queries), Node.js 24+, Google Chrome (проверяющий скрипт управляет им по протоколу отладки).

## Global Constraints

- Спека: [2026-11-26-nw-tz-demo-layout-fix-design.md](2026-11-26-nw-tz-demo-layout-fix-design.md). При расхождении плана со спекой верна спека.
- Меняются только CSS в `tz-demo/src/index.html` и пересобранный `tz-demo/NW-ТЗ-автопроверка.html`. Скрипты страницы не меняются.
- Коммит и push — только по отдельному указанию пользователя: в индексе уже лежат его проиндексированные файлы `tz-demo`.
- Концы строк в обоих файлах — LF; каждый файл заканчивается ровно одним переводом строки.
- Проверяющий скрипт создаётся вне репозитория, в папке `$SCRATCH` из задачи 1, и в репозиторий не попадает.
- Все команды выполняются в Git Bash из корня репозитория `Harness`. Переменная `$SCRATCH` не сохраняется между вызовами оболочки: перед командами задач 2–6 задать её строкой `SCRATCH="$(cygpath -u "$TEMP")/nw-tz-layout-check"`.
- Числа в ожидаемых результатах получены на машине пользователя (Windows, шрифт Segoe UI). На другой машине количество нарушений может отличаться; состав категорий нарушений тот же.

## Файлы

- `tz-demo/src/index.html` — шаблон демо; весь CSS находится в одном блоке `<style>` (строки 8–315 до правок). Номера строк в задачах указаны до правок и сдвигаются по мере изменений; правки заданы точными строками «было — стало».
- `tz-demo/NW-ТЗ-автопроверка.html` — собранная страница; руками не правится, получается только пересборкой `node tz-demo/tools/build.mjs`.
- `$SCRATCH/check-layout.mjs` — проверяющий скрипт по критериям приёмки спеки.

Проверка снимает все семь экранов в шести размерах окна (42 состояния) и выходит с кодом 1 при любом нарушении:

| Критерий спеки | Строка в отчёте проверки |
|---|---|
| шаги навигации не перекрывают название продукта и плашку «Демо», все семь шаги видимы | `шаг «N. Название» перекрыт` |
| высота документа равна высоте окна | `документ ШxВ больше окна ШxВ` |
| ни один блок не обрезан | `обрезаны блоки: …` |
| экран прокручивается до последнего блока | `экран не прокручивается до конца` |
| список на рабочем экране не ниже 300 px | `список N px ниже 300 px` |
| в узком реестре список и карточка записи не накладываются и делят высоту 3:2 | `список накладывается на карточку записи`, `… делят высоту не 3:2: …` |
| массив `window.__demoErrors` пуст | `ошибка выполнения: …` |

---

### Task 1: Проверяющий скрипт (красный на текущей странице)

**Files:**
- Create: `$SCRATCH/check-layout.mjs` (вне репозитория)
- Read: `tz-demo/NW-ТЗ-автопроверка.html`

**Interfaces:**
- Consumes: собранная страница, путь к `chrome.exe`, папка для снимков, необязательные размеры `ШxВ`.
- Produces: код выхода `0` — нарушений нет, `1` — есть нарушения, `2` — неверные аргументы; снимки `<экран>-<ШxВ>.png` в папке снимков. Задачи 2–5 запускают скрипт после каждой пересборки.

- [ ] **Step 1: Создать папку и скрипт**

```bash
SCRATCH="$(cygpath -u "$TEMP")/nw-tz-layout-check"
mkdir -p "$SCRATCH"
echo "$SCRATCH"
```

Записать в `$SCRATCH/check-layout.mjs`:

```js
#!/usr/bin/env node
// Проверка вёрстки демо «NW · От ТЗ к автопроверке» по критериям приёмки из
// .agents/plans/2026-11-26-nw-tz-demo-layout-fix-design.md: снимает все экраны в безголовом Chrome
// на заданных размерах окна и выходит с кодом 1, если есть нарушения.
// Использование: node check-layout.mjs <chrome.exe> <страница.html> <папка снимков> [<ШxВ> ...]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_SIZES = Object.freeze(['1536x740', '1920x950', '1280x650', '1024x740', '1024x950', '1536x430']);
const SCREENS = Object.freeze(['overview', 'approach', 'registry', 'checks', 'trace', 'approvals', 'roadmap']);
const LIST_PANE = Object.freeze({ registry: '.reg-list', checks: '.results', approvals: '.appr-list' });
const PANES = '.reg-list, .reg-detail, .results, .appr-list';
const MIN_LIST_HEIGHT = 300;
const TOLERANCE = 1;

const [chrome, page, shotDir, ...sizes] = process.argv.slice(2);
if (!chrome || !page || !shotDir) {
  console.error('Использование: node check-layout.mjs <chrome.exe> <страница.html> <папка снимков> [<ШxВ> ...]');
  process.exit(2);
}
const url = pathToFileURL(resolve(page)).href;
const port = 9833 + Math.floor(Math.random() * 100);
mkdirSync(shotDir, { recursive: true });
const browser = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${port}`, `--user-data-dir=${resolve(shotDir, '.profile')}`, 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function pageTarget() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const target = targets.find((item) => item.type === 'page');
      if (target) return target;
    } catch (error) {
      if (attempt === 59) throw new Error(`браузер не открыл порт отладки: ${error.message}`);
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
    return (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  } catch {
    return undefined; // контекст выполнения заменяется, пока идёт навигация
  }
};
const waitFor = async (expression, timeout) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await evaluate(expression)) return true;
    await sleep(150);
  }
  return false;
};

// Замеры активного экрана; возвращают список нарушений.
const PROBE = `(() => {
  const problems = [];
  const rectOf = (selector) => { const r = document.querySelector(selector)?.getBoundingClientRect(); return r && r.width ? r : null; };
  const nameOf = (el) => (typeof el.className === 'string' && el.className ? el.className.split(' ')[0] : el.tagName);
  const screen = document.querySelector('.screen.active');

  // 1. Шапка: каждый шаг целиком между названием и соседями справа, внутри окна.
  const brand = rectOf('.brand');
  const rightLimit = Math.min(innerWidth, ...['.demo-badge', '.keyhint'].map(rectOf).filter(Boolean).map((r) => r.left));
  for (const step of document.querySelectorAll('.step')) {
    const r = step.getBoundingClientRect();
    if (r.left < brand.right - ${TOLERANCE} || r.right > rightLimit + ${TOLERANCE}) problems.push('шаг «' + step.title + '» перекрыт');
  }
  if (document.querySelectorAll('.step').length !== 7) problems.push('в шапке не семь шагов');

  // 2. Документ не больше окна.
  const root = document.documentElement;
  if (root.scrollHeight > innerHeight + ${TOLERANCE} || root.scrollWidth > innerWidth + ${TOLERANCE}) {
    problems.push('документ ' + root.scrollWidth + 'x' + root.scrollHeight + ' больше окна ' + innerWidth + 'x' + innerHeight);
  }

  // 3. Ни один блок за пределами прокручиваемой высоты экрана; содержимое панелей прокручивается внутри них.
  const box = screen.getBoundingClientRect();
  const scrollable = ['auto', 'scroll'].includes(getComputedStyle(screen).overflowY);
  const reach = box.top + (scrollable ? screen.scrollHeight : screen.clientHeight);
  const clipped = new Set();
  for (const el of screen.querySelectorAll('*')) {
    if (el.closest('${PANES}')) continue;
    const r = el.getBoundingClientRect();
    if (r.width && r.height && (r.bottom > reach + ${TOLERANCE} || r.top < box.top - ${TOLERANCE})) clipped.add(nameOf(el));
  }
  if (clipped.size) problems.push('обрезаны блоки: ' + [...clipped].slice(0, 6).join(', '));
  // Если содержимое выше видимого места, прокрутка доводит до последнего блока экрана.
  if (screen.scrollHeight > screen.clientHeight + ${TOLERANCE}) {
    screen.scrollTop = screen.scrollHeight;
    if (screen.lastElementChild.getBoundingClientRect().bottom > box.bottom + ${TOLERANCE} || screen.scrollTop + screen.clientHeight < screen.scrollHeight - ${TOLERANCE}) {
      problems.push('экран не прокручивается до конца');
    }
    screen.scrollTop = 0;
  }

  // 4. Список на рабочем экране не ниже минимума (высота панели вместе с рамкой).
  const paneSelector = ${JSON.stringify(LIST_PANE)}[screen.dataset.screen];
  const pane = paneSelector ? document.querySelector(paneSelector).getBoundingClientRect().height : Infinity;
  if (pane < ${MIN_LIST_HEIGHT} - ${TOLERANCE}) problems.push('список ' + Math.round(pane) + ' px ниже ${MIN_LIST_HEIGHT} px');

  // 5. В узком реестре список и карточка записи друг под другом: без наложения и в пропорции 3:2.
  if (screen.dataset.screen === 'registry') {
    const list = rectOf('.reg-list');
    const detail = rectOf('.reg-detail');
    if (detail.left < list.right - ${TOLERANCE} && list.bottom > detail.top + ${TOLERANCE}) problems.push('список накладывается на карточку записи');
    if (detail.top >= list.bottom - ${TOLERANCE} && Math.abs(list.height / detail.height - 1.5) > 0.05) {
      problems.push('список и карточка записи делят высоту не 3:2: ' + Math.round(list.height) + ' px и ' + Math.round(detail.height) + ' px');
    }
  }

  // 6. Ошибки выполнения скрипта.
  for (const message of window.__demoErrors ?? []) problems.push('ошибка выполнения: ' + message);
  return JSON.stringify(problems);
})()`;

let failures = 0;
// Уменьшенное движение сокращает прогон демо с 6,5 секунд до 0,4 секунды.
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
for (const size of sizes.length ? sizes : DEFAULT_SIZES) {
  const [width, height] = size.split('x').map(Number);
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const lines = [];
  for (const screen of SCREENS) {
    // Якорь меняется без перезагрузки документа, поэтому каждый экран получает свой адрес запроса.
    await send('Page.navigate', { url: `${url}?v=${size}-${screen}#${screen}` });
    const ready = `document.readyState === 'complete' && document.querySelector('.screen.active')?.dataset.screen === '${screen}'`;
    if (!await waitFor(ready, 10000)) {
      failures += 1;
      lines.push(`${screen} — НЕ ЗАГРУЗИЛСЯ`);
      continue;
    }
    if (screen === 'checks') {
      await evaluate(`document.querySelector('#run-button').click()`);
      await waitFor(`document.querySelector('#run-status .summary')`, 20000);
    }
    const problems = JSON.parse(await evaluate(PROBE));
    failures += problems.length;
    lines.push(problems.length ? `${screen} — НАРУШЕНО: ${problems.join('; ')}` : `${screen} — порядок`);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(resolve(shotDir, `${screen}-${size}.png`), Buffer.from(shot.data, 'base64'));
  }
  console.log(`${size}\n  ${lines.join('\n  ')}`);
}
console.log(failures ? `Итог: нарушений ${failures}` : 'Итог: нарушений нет');

await Promise.race([send('Browser.close'), sleep(3000)]);
ws.close();
browser.kill();
process.exitCode = failures ? 1 : 0;
```

- [ ] **Step 2: Убедиться, что пересборка воспроизводит текущую страницу**

```bash
node tz-demo/tools/build.mjs
git status --short -- tz-demo/NW-ТЗ-автопроверка.html
```

Expected: сборка печатает `Собрано: …\NW-ТЗ-автопроверка.html (854 КБ)`; `git status` не печатает ничего — собранная страница совпадает с проиндексированной. Если `git status` печатает `AM`, остановиться: пересборка меняет страницу по причинам вне этого плана.

- [ ] **Step 3: Запустить проверку и убедиться, что она красная**

```bash
node "$SCRATCH/check-layout.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots-before" > "$SCRATCH/before.log" 2>&1; echo "exit code: $?"; tail -1 "$SCRATCH/before.log"
```

Expected: `exit code: 1` и `Итог: нарушений 93`. В отчёте 9 состояний из 42 в порядке; нарушения покрывают все категории таблицы выше, например при `1536x740` все семь экранов `НАРУШЕНО` со строками `шаг «1. Обзор» перекрыт` и `документ 1536x72075 больше окна 1536x740`.

---

### Task 2: Порог шапки 1800 px

**Files:**
- Modify: `tz-demo/src/index.html` (блок медиазапросов в конце CSS, строки 289–290)
- Test: `$SCRATCH/check-layout.mjs`

**Interfaces:**
- Consumes: `check-layout.mjs` из задачи 1.
- Produces: полный вариант шапки показывается от 1801 px, компактный — до 1800 px. Задачи 3–5 на это не опираются.

- [ ] **Step 1: Перенести порог полного варианта шапки**

Было:

```css
@media (min-width: 1501px) { .demo-badge-short { display: none; } }
@media (max-width: 1500px) {
```

Стало:

```css
/* Порог измерен: полный вариант шапки помещается от 1762 px. */
@media (min-width: 1801px) { .demo-badge-short { display: none; } }
@media (max-width: 1800px) {
```

- [ ] **Step 2: Пересобрать и проверить**

```bash
node tz-demo/tools/build.mjs
node "$SCRATCH/check-layout.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots-task2" > "$SCRATCH/task2.log" 2>&1; echo "exit code: $?"; tail -1 "$SCRATCH/task2.log"
grep -c "перекрыт" "$SCRATCH/task2.log"
```

Expected: `exit code: 1`, `Итог: нарушений 37` (12 состояний из 42 в порядке), `grep -c` печатает `0` — наездов в шапке больше нет. Остались нарушения категорий «документ больше окна», «обрезаны блоки», «экран не прокручивается до конца», «список ниже 300 px» и «не 3:2» — их закрывают задачи 3–5.

---

### Task 3: Рамка приложения

**Files:**
- Modify: `tz-demo/src/index.html` (строки 72–74, 109, 138, 228, 278, 306–314)
- Test: `$SCRATCH/check-layout.mjs`

**Interfaces:**
- Consumes: `check-layout.mjs` из задачи 1.
- Produces: `.screen.active` — прокручиваемый контейнер с внутренними отступами; экраны-презентации (`.overview`, `.approach-screen`, `.trace-screen`, `.roadmap-screen`) имеют `min-height: 100%`; рабочего экрана это не касается: `.registry-screen`, `.checks-screen`, `.approvals-screen` сохраняют `height: 100%`. Задачи 4 и 5 опираются на то, что документ не прокручивается.

- [ ] **Step 1: Перенести отступы с `main` на активный экран**

Было:

```css
main { flex: 1; min-height: 0; padding: var(--s5) var(--s6); overflow: hidden; }
.screen { display: none; height: 100%; }
.screen.active { display: block; }
```

Стало:

```css
main { flex: 1; min-height: 0; overflow: hidden; }
.screen { display: none; height: 100%; }
/* Отступы внутри экрана: прокрутка идёт в экране, и полоса остаётся у края окна. */
.screen.active { display: block; padding: var(--s5) var(--s6); overflow: hidden auto; }
```

- [ ] **Step 2: Разрешить экранам-презентациям расти выше видимого места**

Четыре замены, каждая строка встречается в файле один раз.

`.overview` — было `gap: var(--s6); height: 100%; align-items: center; }`, стало `gap: var(--s6); min-height: 100%; align-items: center; }`.

`.approach-screen` — было `gap: var(--s5); align-content: center; height: 100%; }`, стало `gap: var(--s5); align-content: center; min-height: 100%; }`.

`.trace-screen` — было `align-content: start; gap: var(--s4); height: 100%; }`, стало `align-content: start; gap: var(--s4); min-height: 100%; }`.

`.roadmap-screen` — было `gap: var(--s5); height: 100%; align-content: start; }`, стало `gap: var(--s5); min-height: 100%; align-content: start; }`.

- [ ] **Step 3: Удалить режим длинного документа**

Удалить блок вместе с переводом строки перед ним, чтобы перед `</style>` не осталось пустой строки:

```css
@media (max-height: 820px) {
  body { height: auto; min-height: 100%; }
  main { overflow: visible; }
  .screen.active { height: auto; }
  .registry { min-height: 640px; }
  .checks-screen { min-height: 700px; }
  .trace-screen { min-height: 560px; }
  .approvals-screen { min-height: 560px; }
}
```

После удаления закрывающая скобка блока `@media (max-width: 1180px)` — последняя строка CSS перед `</style>`.

- [ ] **Step 4: Пересобрать и проверить**

```bash
node tz-demo/tools/build.mjs
node "$SCRATCH/check-layout.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots-task3" > "$SCRATCH/task3.log" 2>&1; echo "exit code: $?"; tail -1 "$SCRATCH/task3.log"
grep -c "больше окна\|обрезаны блоки\|не прокручивается" "$SCRATCH/task3.log"
```

Expected: `exit code: 1`, `Итог: нарушений 10` (34 состояния из 42 в порядке), `grep -c` печатает `0`. Остались десять нарушений двух категорий: восемь `список N px ниже 300 px` и два `список и карточка записи делят высоту не 3:2`.

---

### Task 4: Минимальная высота списка 300 px

**Files:**
- Modify: `tz-demo/src/index.html` (строки 267 и 275)
- Test: `$SCRATCH/check-layout.mjs`

**Interfaces:**
- Consumes: рамка приложения из задачи 3 — экран прокручивается, когда список с минимальной высотой не помещается.
- Produces: `.reg-list`, `.results`, `.appr-list` имеют `min-height: 300px`. Задача 5 сохраняет этот минимум в узком реестре.

- [ ] **Step 1: Убрать прежнее обнуление минимума у списка согласований**

Было:

```css
.appr-list { overflow: auto; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); box-shadow: var(--shadow); min-height: 0; }
```

Стало:

```css
.appr-list { overflow: auto; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); box-shadow: var(--shadow); }
```

- [ ] **Step 2: Задать общий минимум трём спискам**

Правило ставится после всех трёх правил списков — в конце раздела «Экран „Согласования“», перед комментарием `/* Экран «План» */`. Было:

```css
.appr-status small { font-size: 12px; color: var(--ink-3); }
```

Стало (добавлены пустая строка, комментарий и правило):

```css
.appr-status small { font-size: 12px; color: var(--ink-3); }

/* Список не ниже 300 px: если он не помещается, прокручивается экран целиком. */
.reg-list, .results, .appr-list { min-height: 300px; }
```

- [ ] **Step 3: Пересобрать и проверить**

```bash
node tz-demo/tools/build.mjs
node "$SCRATCH/check-layout.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots-task4" > "$SCRATCH/task4.log" 2>&1; echo "exit code: $?"; tail -1 "$SCRATCH/task4.log"
grep "НАРУШЕНО" "$SCRATCH/task4.log"
```

Expected: `exit code: 1`, `Итог: нарушений 2` (40 состояний из 42 в порядке) и ровно две строки нарушений: в `1024x740` — `registry — НАРУШЕНО: список и карточка записи делят высоту не 3:2: 300 px и 50 px`, в `1024x950` — `registry — НАРУШЕНО: список и карточка записи делят высоту не 3:2: 394 px и 144 px`.

---

### Task 5: Узкий реестр — список и карточка записи 3:2

**Files:**
- Modify: `tz-demo/src/index.html` (блок `@media (max-width: 1180px)`, строка 297)
- Test: `$SCRATCH/check-layout.mjs`

**Interfaces:**
- Consumes: `min-height: 300px` списка из задачи 4; правило `min-height` блока `.registry` держит список на этом минимуме (300 px составляют 3/5 высоты блока без промежутка).
- Produces: в окнах уже 1180 px `.registry` делит высоту между списком и карточкой записи в пропорции 3:2. На «Согласованиях» сводка уже стоит над списком — правка не нужна.

- [ ] **Step 1: Задать строки узкого реестра**

Внутри блока `@media (max-width: 1180px)` после строки с `grid-template-columns: 1fr` добавить комментарий и правило. Было:

```css
  .overview, .flow, .example, .registry, .approvals-screen, .stages, .benefits, .chain { grid-template-columns: 1fr; }
```

Стало:

```css
  .overview, .flow, .example, .registry, .approvals-screen, .stages, .benefits, .chain { grid-template-columns: 1fr; }
  /* Список и карточка записи друг под другом делят высоту 3:2; список остаётся не ниже 300 px. */
  .registry { grid-template-rows: minmax(0, 3fr) minmax(0, 2fr); min-height: calc(300px / 0.6 + var(--s4)); }
```

- [ ] **Step 2: Пересобрать и проверить**

```bash
node tz-demo/tools/build.mjs
node "$SCRATCH/check-layout.mjs" "/c/Program Files/Google/Chrome/Application/chrome.exe" "tz-demo/NW-ТЗ-автопроверка.html" "$SCRATCH/shots-final" > "$SCRATCH/final.log" 2>&1; echo "exit code: $?"; tail -1 "$SCRATCH/final.log"
```

Expected: `exit code: 0` и `Итог: нарушений нет`; все 42 строки экранов заканчиваются на `— порядок`.

---

### Task 6: Визуальная приёмка и отчёт

**Files:**
- Inspect: снимки в `$SCRATCH/shots-final`, `git status`, `git diff`

**Interfaces:**
- Consumes: результат задачи 5.
- Produces: отчёт пользователю; изменения остаются в рабочем дереве.

- [ ] **Step 1: Просмотреть снимки**

Открыть перечисленные снимки из `$SCRATCH/shots-final` и сверить с описанием:

| Снимок | Что должно быть видно |
|---|---|
| `overview-1536x740.png` | компактная шапка, все семь шагов с подписями, между названием и плашкой «Демо» нет наездов |
| `registry-1536x740.png` | фильтры на месте; список и карточка записи рядом; список срезан по границе панели — прокручивается внутри неё |
| `checks-1536x740.png` | сводка и вкладки на месте; список результатов срезан по границе панели |
| `trace-1536x740.png` | матрица целиком; цепочка ниже видимого места — экран прокручивается |
| `registry-1536x430.png` | экран прокручивается; список начинается ниже фильтров и имеет высоту не меньше 300 px |
| `registry-1024x950.png` | список и карточка записи друг под другом, список выше карточки в полтора раза |
| `approvals-1536x740.png` | сводка слева, список справа прокручивается внутри панели |
| `overview-1920x950.png` | полный вариант шапки; компоновка экрана не изменилась |

Снимки делаются без полос прокрутки. Сам факт прокрутки экрана проверен скриптом (строка `экран не прокручивается до конца` отсутствует).

- [ ] **Step 2: Проверить объём изменений**

```bash
git status --short
git diff --stat -- tz-demo/src/index.html "tz-demo/NW-ТЗ-автопроверка.html"
git diff --check -- tz-demo/src/index.html
```

Expected: в `git status` у `tz-demo/src/index.html` и `tz-demo/NW-ТЗ-автопроверка.html` статус `AM` (проиндексированы пользователем и изменены); два файла плана и спеки в `.agents/plans/` — `??`; остальные строки — те же, что были до работы. `git diff --stat` показывает одинаковые числа добавленных и удалённых строк для обоих файлов. `git diff --check` не печатает ничего.

- [ ] **Step 3: Отчитаться пользователю**

В отчёте: что изменено (пять правок CSS), результат проверки (42 из 42 состояний, код выхода 0), где лежат снимки и журналы, остаточный риск шрифтового порога 1800 px из спеки, замеченное и не исправленное: в окнах уже 1180 px у строк «Согласований» статус и примечание переносится в узкую первую колонку.

- [ ] **Step 4: Коммит — только если пользователь попросил**

Команда фиксирует только файлы этого изменения и не трогает остальные проиндексированные файлы:

```bash
git add tz-demo/src/index.html "tz-demo/NW-ТЗ-автопроверка.html" .agents/plans/2026-11-26-nw-tz-demo-layout-fix-design.md .agents/plans/2026-11-26-nw-tz-demo-layout-fix-plan.md
git commit -m "fix(tz-demo): рамка приложения и порог шапки демо проверки ТЗ" -- tz-demo/src/index.html "tz-demo/NW-ТЗ-автопроверка.html" .agents/plans/2026-11-26-nw-tz-demo-layout-fix-design.md .agents/plans/2026-11-26-nw-tz-demo-layout-fix-plan.md
```

Expected: `git status --short` показывает эти четыре файла как закоммиченные; остальные проиндексированные файлы остаются в индексе.
