# Telegram-бот «Сметы» — план реализации

> **Для агентных исполнителей:** обязательный под-скилл: `superpowers:subagent-driven-development` (рекомендуется) или `superpowers:executing-plans` — выполнять план по задачам, шаг за шагом. Шаги отмечаются галочками `- [ ]`.

**Цель:** Telegram-бот, который собирает сметные позиции (код расценки и объём, поиск по названию или разбор ведомости объёмов из фото/PDF), считает их через сервер смет и присылает в чат книгу XLSX и PDF.

**Архитектура:** отдельный процесс Node в `.agents/smeta/bot/`, рядом с каркасом смет. Нормы, спецификация и книга считаются существующими скриптами `.agents/smeta` (`build_spec.py`, `build_estimate.py`), расценки и поиск — MCP-сервером смет по JSON-RPC (`tools/call`). Ведомость объёмов разбирается `pymupdf.find_tables` для PDF и PaddleOCR для фото; при сомнительном разборе — vision-модель через OpenRouter. Каждое значение из файла требует подтверждения пользователя.

**Стек:** Node ≥ 24.9 (ESM, `.mjs`, без новых зависимостей), Python 3.11 с `openpyxl`, `reportlab`, `pymupdf`, `paddleocr` (для сборки и распознавания), Telegram Bot API, MCP-сервер смет, OpenRouter для vision.

## Ограничения задачи

- Ветка `smeta`; код бота — `.agents/smeta/bot/`, тесты — `.agents/smeta/test/`, запуск — `node --test ".agents/smeta/test/bot-*.test.mjs"`.
- Без новых зависимостей npm и без новых пакетов Python: используются уже установленные `openpyxl`, `reportlab`, `pymupdf`, `paddleocr`.
- Telegram, MCP-сервер смет, python-скрипты и vision-модель в тестах не вызываются: они подменяются подделками.
- Токен бота не логируется; белый список чатов обязателен: пустой `TELEGRAM_ALLOWED_CHATS` запрещает запуск.
- Позиция из ведомости объёмов попадает в смету только после подтверждения пользователя.
- Объём в смете задаётся в единицах расценки; пересчёт из единиц ведомости показывается пользователю и правится текстом.
- Объёмы, названия и коды берутся из существующих наработок; расчётная логика в боте не дублируется.
- Комментарии и JSDoc по-русски, объясняют контракт; каждый шаг завершается коммитом в Conventional Commits.

## Карта файлов

| Файл | Ответственность |
|---|---|
| `.agents/smeta/bot/telegram.mjs` | Клиент Bot API: опрос апдейтов, сообщения, документы, ответы на нажатия. |
| `.agents/smeta/bot/state.mjs` | Состояние чатов в JSON-файле: объект, позиции, отсылки на сборки. |
| `.agents/smeta/bot/objects.mjs` | Чтение объектов и норм из `objects.json`. |
| `.agents/smeta/bot/mcp.mjs` | Клиент MCP-сервера смет: `tools/call` и обёртки `search`, `card`, `position`. |
| `.agents/smeta/bot/estimate.mjs` | Запуск `build_spec.py` и `build_estimate.py`, чтение результата сборки. |
| `.agents/smeta/bot/readings.mjs` | Приём ведомости объёмов, распознавание строк, запасной путь через vision. |
| `.agents/smeta/bot/vision.mjs` | Клиент vision-модели OpenRouter. |
| `.agents/smeta/bot/format.mjs` | Разметка карточек и отчётов в HTML Telegram. |
| `.agents/smeta/bot/keyboard.mjs` | Клавиатуры: меню, объекты, позиции, карточки, поиск, сметы. |
| `.agents/smeta/bot/bot.mjs` | Навигация, позиции, подтверждение, сборка, доставка. |
| `.agents/smeta/bot/main.mjs` | Точка входа: окружение, клиенты, опрос Telegram. |
| `.agents/smeta/bot/run.mjs` | Запуск бота из командной строки. |
| `.agents/smeta/bot/objects.json` | Объекты и нормы по умолчанию. |
| `.agents/smeta/extract_table.py` | Строки ведомости из PDF и фото: JSON на входе, JSON строк на выходе. |
| `TZ-smeta.bat` | Лаунчер в корне репозитория. |

---

### Задача 1: Клиент Telegram и состояние чатов

**Файлы:**
- Создать: `.agents/smeta/bot/telegram.mjs`
- Создать: `.agents/smeta/bot/state.mjs`
- Создать: `.agents/smeta/test/bot-telegram.test.mjs`
- Создать: `.agents/smeta/test/bot-state.test.mjs`

**Интерфейсы:**
- Производит: `createTelegram({ token, baseUrl = 'https://api.telegram.org' })` → `{ getUpdates({ offset, timeout }), sendMessage({ chatId, text, replyMarkup, parseMode }), sendDocument({ chatId, bytes, fileName, caption, contentType }), answerCallbackQuery({ id }) }`.
- Производит: `createSessions({ path })` → `{ get(chatId), patch(chatId, patch) }`; состояние чата: `{ object: string, positions: Array<{ code, volume, title }>, lastBuild: string }`.

- [ ] **Шаг 1: Написать падающие тесты клиента Telegram**

`.agents/smeta/test/bot-telegram.test.mjs`:

```js
// Клиент Bot API: опрос апдейтов, сообщение, документ, ответ на нажатие; отказ Telegram — ошибка.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createTelegram } from '../bot/telegram.mjs';

const server = async (t, handler) => {
  const calls = [];
  const http = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, body: Buffer.concat(chunks).toString('utf8') });
      handler(req, res);
    });
  });
  await new Promise((resolvePromise) => http.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => http.close(resolvePromise)));
  return { calls, baseUrl: `http://127.0.0.1:${http.address().port}` };
};

const ok = (res, result) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: true, result }));
};

test('опрос апдейтов: смещение и ожидание уходят в адрес', async (t) => {
  const { calls, baseUrl } = await server(t, (req, res) => ok(res, [{ update_id: 7 }]));
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  const updates = await telegram.getUpdates({ offset: 7, timeout: 25 });
  assert.deepEqual(updates, [{ update_id: 7 }]);
  assert.match(calls[0].url, /\/botTOKEN\/getUpdates\?offset=7&timeout=25$/);
});

test('сообщение: разметка уходит в parse_mode', async (t) => {
  const { calls, baseUrl } = await server(t, (req, res) => ok(res, { message_id: 3 }));
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  await telegram.sendMessage({ chatId: 42, text: '<b>Смета</b>', parseMode: 'HTML', replyMarkup: { keyboard: [[{ text: '📂 Сметы' }]] } });
  const payload = JSON.parse(calls[0].body);
  assert.equal(payload.chat_id, 42);
  assert.equal(payload.parse_mode, 'HTML');
  assert.deepEqual(payload.reply_markup.keyboard, [[{ text: '📂 Сметы' }]]);
});

test('документ: файл уходит multipart с подписью и видом содержимого', async (t) => {
  const { calls, baseUrl } = await server(t, (req, res) => ok(res, { message_id: 4 }));
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  await telegram.sendDocument({ chatId: 42, bytes: new Uint8Array([1, 2, 3]), fileName: 'смета.pdf', caption: '7.3', contentType: 'application/pdf' });
  assert.match(calls[0].body, /name="document"/);
  assert.match(calls[0].body, /filename="смета\.pdf"/);
  assert.match(calls[0].body, /content-type: application\/pdf/i);
});

test('отказ Telegram: ok не true — ошибка с описанием', async (t) => {
  const { baseUrl } = await server(t, (req, res) => {
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false, description: 'chat not found' }));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  await assert.rejects(() => telegram.sendMessage({ chatId: 42, text: 'Смета' }), /chat not found/);
});
```

- [ ] **Шаг 2: Написать падающие тесты состояния**

`.agents/smeta/test/bot-state.test.mjs`:

```js
// Состояние чатов: объект, позиции и отсылка на последнюю сборку переживают перезапуск.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSessions } from '../bot/state.mjs';

const store = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'smeta-bot-state-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'state.json');
};

test('состояние: пустой чат отдаёт пустые значения', () => {
  const sessions = createSessions({ path: join(tmpdir(), 'smeta-none.json') });
  assert.deepEqual(sessions.get(42), { object: '', positions: [], lastBuild: '' });
});

test('состояние: объект и позиции переживают перезапуск', (t) => {
  const path = store(t);
  const sessions = createSessions({ path });
  sessions.patch(42, { object: '7.3', positions: [{ code: 'Е8-63-1', volume: 50.92, title: 'Кладка перегородок' }] });
  const again = createSessions({ path });
  assert.equal(again.get(42).object, '7.3');
  assert.equal(again.get(42).positions[0].code, 'Е8-63-1');
});

test('состояние: другой чат не видит чужих позиций', (t) => {
  const sessions = createSessions({ path: store(t) });
  sessions.patch(42, { object: '7.3' });
  assert.equal(sessions.get(43).object, '');
});
```

- [ ] **Шаг 3: Прогнать тесты и убедиться в падении**

Выполнить: `node --test ".agents/smeta/test/bot-telegram.test.mjs" ".agents/smeta/test/bot-state.test.mjs"`
Ожидается: `Cannot find module '.../bot/telegram.mjs'`.

- [ ] **Шаг 4: Реализовать клиент Telegram**

`.agents/smeta/bot/telegram.mjs`:

```js
// Клиент Telegram Bot API: опрос апдейтов, сообщения, документы, ответы на нажатия.
// Модуль знает только Bot API; сервер смет и каркас он не касается.

/** Предел длины текста сообщения в знаках. */
export const MESSAGE_LIMIT = 4096;

/** Ошибка ответа Telegram: описание из тела ответа, иначе — код статуса. */
const failure = (payload, status) => {
  const description = typeof payload?.description === 'string' ? payload.description : `HTTP ${String(status)}`;
  const error = new Error(`Telegram: ${description}`);
  error.status = status;
  return error;
};

/**
 * Клиент Bot API.
 * @param {{token: string, baseUrl?: string}} options токен бота и адрес Bot API.
 * @returns {object} методы Bot API.
 */
export const createTelegram = ({ token, baseUrl = 'https://api.telegram.org' }) => {
  const post = async (method, body) => {
    const response = await fetch(`${baseUrl}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => undefined);
    if (!response.ok || payload?.ok !== true) throw failure(payload, response.status);
    return payload.result;
  };

  return {
    async getUpdates({ offset = 0, timeout = 25 } = {}) {
      const url = new URL(`${baseUrl}/bot${token}/getUpdates`);
      url.searchParams.set('offset', String(offset));
      url.searchParams.set('timeout', String(timeout));
      const response = await fetch(url);
      const payload = await response.json().catch(() => undefined);
      if (!response.ok || payload?.ok !== true) throw failure(payload, response.status);
      return Array.isArray(payload.result) ? payload.result : [];
    },
    async sendMessage({ chatId, text, replyMarkup, parseMode }) {
      return post('sendMessage', {
        chat_id: chatId,
        text,
        ...(parseMode ? { parse_mode: parseMode } : {}),
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    },
    async sendDocument({ chatId, bytes, fileName, caption, contentType = 'application/pdf' }) {
      const form = new FormData();
      form.set('chat_id', String(chatId));
      if (caption) form.set('caption', caption);
      form.set('document', new Blob([bytes], { type: contentType }), fileName);
      const response = await fetch(`${baseUrl}/bot${token}/sendDocument`, { method: 'POST', body: form });
      const payload = await response.json().catch(() => undefined);
      if (!response.ok || payload?.ok !== true) throw failure(payload, response.status);
      return payload.result;
    },
    async answerCallbackQuery({ id, text }) {
      return post('answerCallbackQuery', { callback_query_id: id, ...(text ? { text } : {}) });
    },
  };
};
```

- [ ] **Шаг 5: Реализовать состояние чатов**

`.agents/smeta/bot/state.mjs`:

```js
// Состояние чатов: объект, позиции и отсылка на последнюю сборку. Хранится в JSON-файле рядом с ботом.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Пустое состояние чата. */
const empty = () => ({ object: '', positions: [], lastBuild: '' });

/**
 * Состояние чатов в файле: чтение при старте, запись после каждого изменения.
 * @param {{path: string}} options путь к файлу состояния.
 * @returns {{get: Function, patch: Function}} чтение и изменение состояния чата.
 */
export const createSessions = ({ path }) => {
  let data = {};
  try {
    data = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    data = {};
  }
  const write = () => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(data, null, 2), 'utf8');
  };
  return {
    get(chatId) {
      return { ...empty(), ...(data[String(chatId)] ?? {}) };
    },
    patch(chatId, patch) {
      const key = String(chatId);
      data[key] = { ...empty(), ...(data[key] ?? {}), ...patch };
      write();
    },
  };
};
```

- [ ] **Шаг 6: Прогнать тесты и убедиться в зелени**

Выполнить: `node --test ".agents/smeta/test/bot-telegram.test.mjs" ".agents/smeta/test/bot-state.test.mjs"`
Ожидается: 7 тестов, `fail 0`.

- [ ] **Шаг 7: Закоммитить**

```bash
git add .agents/smeta/bot/telegram.mjs .agents/smeta/bot/state.mjs .agents/smeta/test/bot-telegram.test.mjs .agents/smeta/test/bot-state.test.mjs
git commit -m "feat(smeta): клиент Telegram и состояние чатов бота смет"
```

---

### Задача 2: Клавиатуры и разметка

**Файлы:**
- Создать: `.agents/smeta/bot/keyboard.mjs`
- Создать: `.agents/smeta/bot/format.mjs`
- Создать: `.agents/smeta/test/bot-keyboard.test.mjs`
- Создать: `.agents/smeta/test/bot-format.test.mjs`

**Интерфейсы:**
- Производит: `mainKeyboard()` → `{ keyboard, resize_keyboard: true, is_persistent: true }` с кнопками «🏢 Объект», «📋 Позиции», «🔍 Поиск», «🧮 Собрать смету», «📂 Сметы».
- Производит: `objectsKeyboard(objects)`, `positionsKeyboard(positions)`, `positionCardKeyboard({ code, volume })`, `searchKeyboard(results)`, `estimatesKeyboard(estimates)`.
- Производит: `escapeHtml(text)`, `positionCard(position)`, `estimateSummary(text)`.

- [ ] **Шаг 1: Написать падающие тесты клавиатур**

`.agents/smeta/test/bot-keyboard.test.mjs`:

```js
// Клавиатуры бота смет: меню внизу, объекты, позиции, карточка позиции, поиск, сметы.
import test from 'node:test';
import assert from 'node:assert/strict';
import { callbackOf, estimatesKeyboard, mainKeyboard, objectsKeyboard, positionCardKeyboard, positionsKeyboard, searchKeyboard } from '../bot/keyboard.mjs';

test('меню: постоянная клавиатура с пятью действиями', () => {
  const keyboard = mainKeyboard();
  assert.deepEqual(keyboard.keyboard.flat().map((button) => button.text), ['🏢 Объект', '📋 Позиции', '🔍 Поиск', '🧮 Собрать смету', '📂 Сметы']);
  assert.equal(keyboard.is_persistent, true);
});

test('объекты: кнопка на каждый объект', () => {
  const keyboard = objectsKeyboard([{ code: '7.3', name: 'Жилой дом 7.3' }]);
  const button = keyboard.inline_keyboard.flat()[0];
  assert.equal(button.text, 'Жилой дом 7.3');
  assert.equal(callbackOf(button), 'o:7.3');
});

test('позиции: кнопка позиции и удаление', () => {
  const keyboard = positionsKeyboard([{ code: 'Е8-63-1', volume: 50.92, title: 'Кладка перегородок' }]);
  const buttons = keyboard.inline_keyboard.flat();
  assert.equal(buttons[0].text, 'Е8-63-1 · Кладка перегородок · 50,92');
  assert.equal(callbackOf(buttons[0]), 'c:Е8-63-1');
  assert.equal(callbackOf(buttons[1]), 'x:Е8-63-1');
});

test('карточка позиции: удалить и собрать смету', () => {
  const keyboard = positionCardKeyboard({ code: 'Е8-63-1', volume: 50.92 });
  const buttons = keyboard.inline_keyboard.flat();
  assert.ok(buttons.some((button) => button.text === '🗑 Убрать' && callbackOf(button) === 'x:Е8-63-1'));
  assert.ok(buttons.some((button) => button.text === '🧮 Собрать смету' && callbackOf(button) === 'build'));
});

test('поиск: кнопка на найденную расценку', () => {
  const keyboard = searchKeyboard([{ code: 'Е8-63-1', title: 'Кладка перегородок', unit: 'м2' }]);
  const button = keyboard.inline_keyboard.flat()[0];
  assert.equal(button.text, 'Е8-63-1 · Кладка перегородок · м2');
  assert.equal(callbackOf(button), 'v:Е8-63-1');
});

test('сметы: кнопки файлов и пересчёта', () => {
  const keyboard = estimatesKeyboard([{ id: '7.3/2026-12-12', title: '7.3 · 12.12.2026' }]);
  const buttons = keyboard.inline_keyboard.flat();
  assert.equal(callbackOf(buttons[0]), 'f:7.3/2026-12-12|xlsx');
  assert.equal(callbackOf(buttons[1]), 'f:7.3/2026-12-12|pdf');
  assert.equal(callbackOf(buttons[2]), 'f:7.3/2026-12-12|rebuild');
});
```

- [ ] **Шаг 2: Написать падающие тесты разметки**

`.agents/smeta/test/bot-format.test.mjs`:

```js
// Разметка карточек сметы для Telegram: экранирование, позиция, сводка.
import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, estimateSummary, positionCard } from '../bot/format.mjs';

test('экранирование: спецсимволы HTML становятся текстом', () => {
  assert.equal(escapeHtml('a < b & c > d'), 'a &lt; b &amp; c &gt; d');
});

test('карточка позиции: цена, зарплата и стоимость', () => {
  const html = positionCard({
    code: 'Е8-63-1', title: 'Кладка перегородок', unit: 'м2', volume: 50.92,
    price: 1245.3, zp: 18940.98, total: 63136.6,
  });
  assert.match(html, /Е8-63-1 · Кладка перегородок/);
  assert.match(html, /1 245,30/);
  assert.match(html, /63 136,60/);
});

test('карточка позиции: HTML в названии экранируется', () => {
  const html = positionCard({ code: 'Е8-63-1', title: '<b>кладка</b>', unit: 'м2', volume: 1, price: 1, zp: 0, total: 1 });
  assert.match(html, /&lt;b&gt;кладка&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>/);
});

test('сводка: перечисление позиций и итог', () => {
  const html = estimateSummary({ title: 'Жилой дом 7.3', rows: [{ code: 'Е8-63-1', total: 63136.6 }], total: 63136.6 });
  assert.match(html, /Жилой дом 7.3/);
  assert.match(html, /Е8-63-1/);
  assert.match(html, /63 136,60/);
});
```

- [ ] **Шаг 3: Прогнать тесты и убедиться в падении**

Выполнить: `node --test ".agents/smeta/test/bot-keyboard.test.mjs" ".agents/smeta/test/bot-format.test.mjs"`
Ожидается: `Cannot find module '.../bot/keyboard.mjs'`.

- [ ] **Шаг 4: Реализовать клавиатуры**

`.agents/smeta/bot/keyboard.mjs`:

```js
// Клавиатуры бота смет: меню внизу чата, объекты, позиции, карточка позиции, поиск, сметы.
// Адрес кнопки короткий и разбираемый: команда, «|», аргументы.

/** Кнопка с адресом. */
const button = (text, data) => ({ text, ...(data ? { callback_data: data } : {}) });

/**
 * Постоянная клавиатура внизу чата: объект, позиции, поиск, сборка и сохранённые сметы.
 * @returns {object} клавиатура.
 */
export const mainKeyboard = () => ({
  keyboard: [
    [{ text: '🏢 Объект' }, { text: '📋 Позиции' }],
    [{ text: '🔍 Поиск' }, { text: '🧮 Собрать смету' }],
    [{ text: '📂 Сметы' }],
  ],
  resize_keyboard: true,
  is_persistent: true,
});

/**
 * Клавиатура объектов сметы.
 * @param {Array<{code: string, name: string}>} objects объекты конфигурации.
 * @returns {object} клавиатура.
 */
export const objectsKeyboard = (objects) => ({
  inline_keyboard: objects.map((object) => [button(object.name, `o:${object.code}`)]),
});

/**
 * Клавиатура позиций текущей сметы: карточка позиции и её удаление.
 * @param {Array<{code: string, volume: number, title: string}>} positions позиции сметы.
 * @returns {object} клавиатура.
 */
export const positionsKeyboard = (positions) => ({
  inline_keyboard: positions.map((position) => [
    button(`${position.code} · ${position.title} · ${String(position.volume).replace('.', ',')}`, `c:${position.code}`),
    button('🗑', `x:${position.code}`),
  ]),
});

/**
 * Клавиатура карточки позиции.
 * @param {{code: string, volume: number}} options позиция сметы.
 * @returns {object} клавиатура.
 */
export const positionCardKeyboard = ({ code }) => ({
  inline_keyboard: [
    [button('🗑 Убрать', `x:${code}`)],
    [button('🧮 Собрать смету', 'build')],
  ],
});

/**
 * Клавиатура результатов поиска расценок.
 * @param {Array<{code: string, title: string, unit: string}>} results найденные расценки.
 * @returns {object} клавиатура.
 */
export const searchKeyboard = (results) => ({
  inline_keyboard: results.map((item) => [button(`${item.code} · ${item.title} · ${item.unit ?? ''}`.trim(), `v:${item.code}`)]),
});

/**
 * Клавиатура сохранённых смет: файлы и пересчёт.
 * @param {Array<{id: string, title: string}>} estimates сохранённые сборки.
 * @returns {object} клавиатура.
 */
export const estimatesKeyboard = (estimates) => ({
  inline_keyboard: estimates.flatMap((estimate) => [
    [button(`${estimate.title} · XLSX`, `f:${estimate.id}|xlsx`)],
    [button(`${estimate.title} · PDF`, `f:${estimate.id}|pdf`), button('🔄 Пересчитать', `f:${estimate.id}|rebuild`)],
  ]),
});
```

- [ ] **Шаг 5: Реализовать разметку**

`.agents/smeta/bot/format.mjs`:

```js
// Разметка карточек сметы и сводок для Telegram: экранирование, числа, текст.

/**
 * Экранирование текста для HTML Telegram.
 * @param {string} text исходный текст.
 * @returns {string} текст без управляющих символов HTML.
 */
export const escapeHtml = (text) => String(text)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

/** Число в денежном виде: 63136.6 → «63 136,60». */
export const money = (value) => {
  const number = Number(value ?? 0);
  return number.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

/**
 * Карточка позиции сметы: код, наименование, объём, цена, зарплата и стоимость.
 * @param {{code: string, title: string, unit: string, volume: number, price: number, zp: number, total: number}} position позиция.
 * @returns {string} текст карточки в HTML Telegram.
 */
export const positionCard = (position) => [
  `<b>${escapeHtml(position.code)}</b> · ${escapeHtml(position.title ?? '')}`,
  `Объём: ${String(position.volume ?? 0).replace('.', ',')} ${escapeHtml(position.unit ?? '')}`,
  `Цена: ${money(position.price)} р. · ЗП: ${money(position.zp)} р.`,
  `Итого: <b>${money(position.total)} р.</b>`,
].join('\n');

/**
 * Сводка собранной сметы: объект, позиции и итог.
 * @param {{title: string, rows: Array<{code: string, total: number}>, total: number}} estimate сводка.
 * @returns {string} текст сводки в HTML Telegram.
 */
export const estimateSummary = (estimate) => [
  `<b>${escapeHtml(estimate.title ?? '')}</b>`,
  ...estimate.rows.map((row) => `${escapeHtml(row.code)} — ${money(row.total)} р.`),
  `Итого: <b>${money(estimate.total)} р.</b>`,
].join('\n');
```

- [ ] **Шаг 6: Прогнать тесты и убедиться в зелени**

Выполнить: `node --test ".agents/smeta/test/bot-keyboard.test.mjs" ".agents/smeta/test/bot-format.test.mjs"`
Ожидается: 10 тестов, `fail 0`.

- [ ] **Шаг 7: Закоммитить**

```bash
git add .agents/smeta/bot/keyboard.mjs .agents/smeta/bot/format.mjs .agents/smeta/test/bot-keyboard.test.mjs .agents/smeta/test/bot-format.test.mjs
git commit -m "feat(smeta): клавиатуры и разметка бота смет"
```

---

### Задача 3: Объекты и нормы

**Файлы:**
- Создать: `.agents/smeta/bot/objects.mjs`
- Создать: `.agents/smeta/bot/objects.json`
- Создать: `.agents/smeta/test/bot-objects.test.mjs`

**Интерфейсы:**
- Производит: `createObjects({ path })` → `{ list(), get(code), norms() }`; объект: `{ code, name, address, basis, customer, contractor, fileStem }`; нормы: `{ ohr_opr, plan_profit, vzis, winter, contingency }` — значения из наборов `norms.py`.
- Потребляет: формат спецификации `example.spec.json` (поля `object` и `norms`).

- [ ] **Шаг 1: Написать падающие тесты**

`.agents/smeta/test/bot-objects.test.mjs`:

```js
// Объекты и нормы: чтение конфигурации, поиск по коду, отказ по неизвестному коду.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createObjects } from '../bot/objects.mjs';

const config = (t, data) => {
  const dir = mkdtempSync(join(tmpdir(), 'smeta-bot-objects-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'objects.json');
  writeFileSync(path, JSON.stringify(data));
  return path;
};

const sample = {
  objects: [{ code: '7.3', name: 'Жилой дом 7.3', address: 'г. Минск', basis: 'Решение Мингорисполкома от 24.06.2021 № 1833', customer: 'УК «Северный Берег»', contractor: 'ООО «Строй»', fileStem: 'Жилой дом 7.3_смета' }],
  norms: { ohr_opr: 'construction_city', plan_profit: 'construction_city', vzis: 'housing', winter: 'housing_masonry', contingency: 'housing_individual' },
};

test('объекты: список и поиск по коду', (t) => {
  const objects = createObjects({ path: config(t, sample) });
  assert.equal(objects.list().length, 1);
  assert.equal(objects.get('7.3').name, 'Жилой дом 7.3');
});

test('объекты: неизвестный код — пустой объект', (t) => {
  const objects = createObjects({ path: config(t, sample) });
  assert.equal(objects.get('9.9').name, '');
});

test('нормы: значения по умолчанию из конфигурации', (t) => {
  const objects = createObjects({ path: config(t, sample) });
  assert.deepEqual(objects.norms(), sample.norms);
});

test('нормы: переопределение неизвестного ключа отклоняется', (t) => {
  const objects = createObjects({ path: config(t, sample) });
  assert.throws(() => objects.norms({ winter: 'housing' }), /winter/);
  assert.equal(objects.norms({ winter: 'housing' }).winter, 'housing');
});
```

- [ ] **Шаг 2: Прогнать тест и убедиться в падении**

Выполнить: `node --test ".agents/smeta/test/bot-objects.test.mjs"`
Ожидается: `Cannot find module '.../bot/objects.mjs'`.

- [ ] **Шаг 3: Реализовать модуль объектов**

`.agents/smeta/bot/objects.mjs`:

```js
// Объекты смет и нормы: чтение конфигурации бота. Значения норм — наборы из norms.py.
import { readFileSync } from 'node:fs';

/** Ключи норм: значения — имена наборов norms.py. */
export const NORM_KEYS = ['ohr_opr', 'plan_profit', 'vzis', 'winter', 'contingency'];

/**
 * Конфигурация объектов и норм.
 * @param {{path: string}} options путь к JSON-конфигурации.
 * @returns {{list: Function, get: Function, norms: Function}} доступ к объектам и нормам.
 */
export const createObjects = ({ path }) => {
  let data = { objects: [], norms: {} };
  try {
    data = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    data = { objects: [], norms: {} };
  }
  const base = Object.fromEntries(NORM_KEYS.map((key) => [key, data.norms?.[key] ?? '']));
  return {
    list() {
      return data.objects ?? [];
    },
    get(code) {
      return (data.objects ?? []).find((object) => object.code === String(code)) ?? { code: '', name: '', address: '', basis: '', customer: '', contractor: '', fileStem: '' };
    },
    norms(overrides = {}) {
      const merged = { ...base };
      for (const [key, value] of Object.entries(overrides)) {
        if (!NORM_KEYS.includes(key)) throw new Error(`неизвестный ключ нормы: ${key} (допустимы ${NORM_KEYS.join(', ')})`);
        merged[key] = value;
      }
      return merged;
    },
  };
};
```

- [ ] **Шаг 4: Создать конфигурацию объектов**

`.agents/smeta/bot/objects.json`:

```json
{
  "objects": [
    {
      "code": "7.3",
      "name": "Жилой дом 7.3",
      "address": "г. Минск, микрорайон Северный Берег, квартал № 7",
      "basis": "Решение Мингорисполкома от 24.06.2021 № 1833",
      "customer": "УК «Северный Берег»",
      "contractor": "",
      "fileStem": "Жилой дом 7.3_смета"
    }
  ],
  "norms": {
    "ohr_opr": "construction_city",
    "plan_profit": "construction_city",
    "vzis": "housing",
    "winter": "housing_masonry",
    "contingency": "housing_individual"
  }
}
```

- [ ] **Шаг 5: Прогнать тесты и убедиться в зелени**

Выполнить: `node --test ".agents/smeta/test/bot-objects.test.mjs"`
Ожидается: 4 теста, `fail 0`.

- [ ] **Шаг 6: Закоммитить**

```bash
git add .agents/smeta/bot/objects.mjs .agents/smeta/bot/objects.json .agents/smeta/test/bot-objects.test.mjs
git commit -m "feat(smeta): объекты смет и нормы в конфигурации бота"
```

---

### Задача 4: Клиент MCP-сервера смет

**Файлы:**
- Создать: `.agents/smeta/bot/mcp.mjs`
- Создать: `.agents/smeta/test/bot-mcp.test.mjs`

**Интерфейсы:**
- Производит: `createMcp({ url, fetchImpl = fetch, timeoutMs = 120000 })` → `{ call(name, args), search(query), card(code), position(code, volume), stats(), health() }`.
- `search(query)` → `Array<{ code, title, glava, unit }>`; `position(code, volume)` → `{ code, title, unit, total, price_date, rows, warnings }`; `card(code)` → карточка расценки с `zarplata`, `ekspl_mashin`, `v_tch_zp_mashin`, `materialy`.
- Протокол — как в `.agents/smeta/smeta_client.py`: POST JSON-RPC `tools/call`, заголовки `Content-Type: application/json`, `Accept: application/json, text/event-stream`; ответ — `result.content[]` с `type: 'text'`, внутри — JSON.

- [ ] **Шаг 1: Написать падающие тесты**

`.agents/smeta/test/bot-mcp.test.mjs`:

```js
// Клиент MCP-сервера смет: вызов инструмента, разбор текстового содержимого, ошибка сервера.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMcp } from '../bot/mcp.mjs';

const toolResponse = (payload) => ({
  ok: true,
  json: async () => ({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(payload) }] } }),
});

const fakeFetch = (payload, seen) => async (url, init) => {
  seen.push({ url: String(url), body: JSON.parse(init.body) });
  return toolResponse(payload);
};

test('поиск: результаты каталога', async () => {
  const seen = [];
  const mcp = createMcp({ url: 'https://smeta.example/mcp', fetchImpl: fakeFetch({ results: [{ code: 'Е8-63-1', title: 'Кладка перегородок', unit: 'м2' }] }, seen) });
  const results = await mcp.search('кладка перегородок');
  assert.equal(results[0].code, 'Е8-63-1');
  assert.equal(seen[0].body.params.name, 'search_rascenki');
  assert.deepEqual(seen[0].body.params.arguments, { query: 'кладка перегородок' });
});

test('позиция: расчёт объёма', async () => {
  const seen = [];
  const mcp = createMcp({ url: 'https://smeta.example/mcp', fetchImpl: fakeFetch({ code: 'Е8-63-1', total: 63136.6 }, seen) });
  const calc = await mcp.position('Е8-63-1', 50.92);
  assert.equal(calc.total, 63136.6);
  assert.equal(seen[0].body.params.name, 'calc_position');
  assert.deepEqual(seen[0].body.params.arguments, { code: 'Е8-63-1', volume: 50.92 });
});

test('карточка: справка по расценке', async () => {
  const seen = [];
  const mcp = createMcp({ url: 'https://smeta.example/mcp', fetchImpl: fakeFetch({ zarplata: 18940.98 }, seen) });
  const card = await mcp.card('Е8-63-1');
  assert.equal(card.zarplata, 18940.98);
  assert.equal(seen[0].body.params.name, 'get_rascenka');
});

test('сервер: ошибка в ответе — исключение с описанием', async () => {
  const failing = async () => ({ ok: false, json: async () => ({ error: { message: 'каталог недоступен' } }) });
  const mcp = createMcp({ url: 'https://smeta.example/mcp', fetchImpl: failing });
  await assert.rejects(() => mcp.search('кладка'), /каталог недоступен/);
});

test('сервер: ответ без текстового содержимого — исключение', async () => {
  const empty = async () => ({ ok: true, json: async () => ({ result: { content: [] } }) });
  const mcp = createMcp({ url: 'https://smeta.example/mcp', fetchImpl: empty });
  await assert.rejects(() => mcp.search('кладка'), /текст/i);
});
```

- [ ] **Шаг 2: Прогнать тест и убедиться в падении**

Выполнить: `node --test ".agents/smeta/test/bot-mcp.test.mjs"`
Ожидается: `Cannot find module '.../bot/mcp.mjs'`.

- [ ] **Шаг 3: Реализовать клиент**

`.agents/smeta/bot/mcp.mjs`:

```js
// Клиент MCP-сервера смет: JSON-RPC tools/call поверх streamable HTTP, как в smeta_client.py.

/**
 * Клиент сервера смет.
 * @param {{url: string, fetchImpl?: Function, timeoutMs?: number}} options адрес MCP-сервера и подменяемый fetch.
 * @returns {object} вызовы инструментов сервера.
 */
export const createMcp = ({ url, fetchImpl = fetch, timeoutMs = 120000 }) => {
  const call = async (name, args = {}) => {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const document = await response.json().catch(() => undefined);
    if (document?.error) throw new Error(`сервер смет: ${document.error.message ?? 'ошибка'}`);
    const content = document?.result?.content ?? [];
    const text = content.find((item) => item.type === 'text');
    if (!text) throw new Error(`сервер смет: ответ ${name} без текстового содержимого`);
    return JSON.parse(text.text);
  };
  return {
    call,
    async search(query) {
      return (await call('search_rascenki', { query })).results ?? [];
    },
    card(code) {
      return call('get_rascenka', { code });
    },
    position(code, volume) {
      return call('calc_position', { code, volume });
    },
    stats() {
      return call('get_stats');
    },
    health() {
      return call('get_health');
    },
  };
};
```

- [ ] **Шаг 4: Прогнать тесты и убедиться в зелени**

Выполнить: `node --test ".agents/smeta/test/bot-mcp.test.mjs"`
Ожидается: 5 тестов, `fail 0`.

- [ ] **Шаг 5: Закоммитить**

```bash
git add .agents/smeta/bot/mcp.mjs .agents/smeta/test/bot-mcp.test.mjs
git commit -m "feat(smeta): клиент MCP-сервера смет"
```

---

### Задача 5: Позиции, поиск и карточка расценки

**Файлы:**
- Создать: `.agents/smeta/bot/bot.mjs`
- Создать: `.agents/smeta/test/bot-run.test.mjs`

**Интерфейсы:**
- Потребляет: `createTelegram` (задача 1), `createSessions` (задача 1), клавиатуры и разметка (задача 2), `createObjects` (задача 3), `createMcp` (задача 4).
- Производит: `createBot({ telegram, mcp, objects, sessions, allowedChats })` → `{ handleUpdate(update) }`. Конструктор дополняется в следующих задачах: `estimator` и `outDirRoot` (задача 6), `readings` (задача 7) — новые параметры обязательны, ключи состояния чата расширяются полями `norms` и `drafts`.
- Команды: `/start`, `/поиск <запрос>`, текст `КОД=ОБЪЁМ`, кнопки `o:<код объекта>`, `c:<код расценки>`, `x:<код расценки>`, `v:<код расценки>`.

- [ ] **Шаг 1: Написать падающие тесты бота**

`.agents/smeta/test/bot-run.test.mjs`:

```js
// Бот смет: меню, выбор объекта, добавление позиции, поиск расценки, белый список чатов.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBot } from '../bot/bot.mjs';
import { createSessions } from '../bot/state.mjs';

const OBJECTS = {
  list: () => [{ code: '7.3', name: 'Жилой дом 7.3' }],
  get: (code) => (code === '7.3' ? { code: '7.3', name: 'Жилой дом 7.3', address: 'г. Минск', basis: 'Решение № 1833', customer: 'УК', contractor: '', fileStem: 'смета' } : { code: '', name: '' }),
  norms: () => ({ ohr_opr: 'construction_city', plan_profit: 'construction_city', vzis: 'housing', winter: 'housing_masonry', contingency: 'housing_individual' }),
};

const telegramDouble = () => {
  const sent = [];
  return {
    sent,
    getUpdates: async () => [],
    sendMessage: async ({ chatId, text, replyMarkup }) => { sent.push({ kind: 'message', chatId, text, replyMarkup }); return {}; },
    sendDocument: async ({ chatId, fileName, caption }) => { sent.push({ kind: 'document', chatId, fileName, caption }); return {}; },
    answerCallbackQuery: async () => ({}),
  };
};

const mcpDouble = () => ({
  search: async () => [{ code: 'Е8-63-1', title: 'Кладка перегородок', unit: 'м2' }],
  card: async () => ({ zarplata: 18940.98 }),
  position: async (code, volume) => ({ code, title: 'Кладка перегородок', unit: 'м2', volume, price: 1245.3, zp: 18940.98, total: 63136.6 }),
  stats: async () => ({}),
  health: async () => ({}),
});

const startBot = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'smeta-bot-run-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const telegram = telegramDouble();
  const sessions = createSessions({ path: join(dir, 'state.json') });
  const bot = createBot({ telegram, mcp: mcpDouble(), objects: OBJECTS, sessions, allowedChats: ['42'] });
  return { bot, telegram, sessions };
};

const press = (bot, data) => bot.handleUpdate({ update_id: 1, callback_query: { id: 'cb', data, message: { chat: { id: 42 } } } });
const say = (bot, text) => bot.handleUpdate({ update_id: 2, message: { chat: { id: 42 }, text } });

test('меню: /start присылает постоянную клавиатуру', async (t) => {
  const { bot, telegram } = startBot(t);
  await say(bot, '/start');
  assert.equal(telegram.sent[0].text, 'Сметы');
  assert.deepEqual(telegram.sent[0].replyMarkup.keyboard.flat().map((button) => button.text), ['🏢 Объект', '📋 Позиции', '🔍 Поиск', '🧮 Собрать смету', '📂 Сметы']);
});

test('чат вне белого списка: отказ с идентификатором', async (t) => {
  const { bot, telegram } = startBot(t);
  await bot.handleUpdate({ update_id: 3, message: { chat: { id: 77 }, text: '/start' } });
  assert.match(telegram.sent[0].text, /77/);
});

test('объект: выбор кнопкой сохраняется в состоянии', async (t) => {
  const { bot, sessions } = startBot(t);
  await press(bot, 'o:7.3');
  assert.equal(sessions.get(42).object, '7.3');
});

test('позиция: код с объёмом считается и попадает в состояние', async (t) => {
  const { bot, telegram, sessions } = startBot(t);
  await say(bot, 'Е8-63-1=50,92');
  assert.equal(sessions.get(42).positions.length, 1);
  assert.equal(sessions.get(42).positions[0].code, 'Е8-63-1');
  assert.match(telegram.sent.at(-1).text, /63 136,60/);
});

test('позиция: неизвестный код — отказ без записи в состояние', async (t) => {
  const { bot, telegram, sessions } = startBot(t);
  await say(bot, 'Е8-63-1=abc');
  assert.equal(sessions.get(42).positions.length, 0);
  assert.match(telegram.sent.at(-1).text, /объём/i);
});

test('позиция: повторный код заменяет прежнюю позицию', async (t) => {
  const { bot, sessions } = startBot(t);
  await say(bot, 'Е8-63-1=50,92');
  await say(bot, 'Е8-63-1=60');
  assert.equal(sessions.get(42).positions.length, 1);
  assert.equal(sessions.get(42).positions[0].volume, 60);
});

test('поиск: результаты показываются кнопками', async (t) => {
  const { bot, telegram } = startBot(t);
  await say(bot, '/поиск кладка перегородок');
  const last = telegram.sent.at(-1);
  assert.match(last.text, /Е8-63-1/);
  assert.ok(last.replyMarkup.inline_keyboard.flat().some((button) => button.callback_data === 'v:Е8-63-1'));
});

test('позиции: список показывает добавленные позиции', async (t) => {
  const { bot, telegram } = startBot(t);
  await say(bot, 'Е8-63-1=50,92');
  await say(bot, '📋 Позиции');
  assert.match(telegram.sent.at(-1).replyMarkup.inline_keyboard.flat()[0].text, /Е8-63-1/);
});
```

- [ ] **Шаг 2: Прогнать тест и убедиться в падении**

Выполнить: `node --test ".agents/smeta/test/bot-run.test.mjs"`
Ожидается: `Cannot find module '.../bot/bot.mjs'`.

- [ ] **Шаг 3: Реализовать бота**

`.agents/smeta/bot/bot.mjs`:

```js
// Telegram-бот «Сметы»: меню, объект, позиции, поиск расценок и сборка сметы.
// Модуль связывает клиентов Telegram и сервера смет; расчёт выполняют скрипты каркаса.
import { positionCard } from './format.mjs';
import { mainKeyboard, objectsKeyboard, positionCardKeyboard, positionsKeyboard, searchKeyboard } from './keyboard.mjs';

/** Разбор пары «КОД=ОБЪЁМ». */
export const parsePositionToken = (text) => {
  const [code, raw] = String(text).split('=', 2);
  const volume = Number(String(raw ?? '').replace(',', '.'));
  if (!code?.trim() || !Number.isFinite(volume)) return null;
  return { code: code.trim(), volume };
};

/**
 * Бот смет: состояние чатов, навигация, позиции и доставка.
 * @param {{telegram: object, mcp: object, objects: object, sessions: object, allowedChats: string[]}} options клиенты и состояние.
 * @returns {{handleUpdate: Function}} обработчик апдейтов.
 */
export const createBot = ({ telegram, mcp, objects, sessions, allowedChats }) => {
  const allowed = new Set(allowedChats.map(String));
  const chatOf = (update) => update.message?.chat?.id ?? update.callback_query?.message?.chat?.id;
  const reply = async (chatId, text, replyMarkup, parseMode) => {
    await telegram.sendMessage({ chatId, text, ...(replyMarkup ? { replyMarkup } : {}), ...(parseMode ? { parseMode } : {}) });
  };

  const showMenu = async (chatId) => reply(chatId, 'Сметы', mainKeyboard());
  const showObjects = async (chatId) => reply(chatId, 'Выберите объект', objectsKeyboard(objects.list()));
  const showPositions = async (chatId) => {
    const { positions } = sessions.get(chatId);
    if (!positions.length) {
      await reply(chatId, 'Позиций нет: добавьте «КОД=ОБЪЁМ» или найдите расценку поиском.');
      return;
    }
    await reply(chatId, `Позиции: ${positions.length}`, positionsKeyboard(positions));
  };

  const addPosition = async (chatId, code, volume) => {
    const calc = await mcp.position(code, volume);
    const position = { code, volume, title: calc.title ?? '', total: Number(calc.total ?? 0) };
    const { positions } = sessions.get(chatId);
    const kept = positions.filter((item) => item.code !== code);
    sessions.patch(chatId, { positions: [...kept, position] });
    await reply(chatId, positionCard({
      code,
      title: calc.title ?? '',
      unit: calc.unit ?? '',
      volume,
      price: volume ? Number(calc.total ?? 0) / volume : 0,
      zp: Number(calc.zp ?? 0),
      total: Number(calc.total ?? 0),
    }), positionCardKeyboard({ code, volume }), 'HTML');
  };

  const showSearch = async (chatId, query) => {
    const results = await mcp.search(query);
    if (!results.length) {
      await reply(chatId, 'Ничего не найдено: уточните запрос из двух-четырёх слов.');
      return;
    }
    await reply(chatId, `Найдено: ${results.length}`, searchKeyboard(results));
  };

  const handleUpdate = async (update) => {
    const chatId = chatOf(update);
    if (chatId === undefined) return;
    if (!allowed.has(String(chatId))) {
      await reply(chatId, `Этот чат не в списке доступа. Ваш идентификатор: ${chatId}. Добавьте его в TELEGRAM_ALLOWED_CHATS.`);
      return;
    }
    if (update.message) {
      const text = String(update.message.text ?? '').trim();
      if (text === '/start' || text === '/menu') await showMenu(chatId);
      else if (text === '🏢 Объект') await showObjects(chatId);
      else if (text === '📋 Позиции') await showPositions(chatId);
      else if (text.startsWith('/поиск ')) await showSearch(chatId, text.slice('/поиск '.length).trim());
      else {
        const parsed = parsePositionToken(text);
        if (parsed) await addPosition(chatId, parsed.code, parsed.volume);
        else await reply(chatId, 'Не понимаю команду: добавьте позицию «КОД=ОБЪЁМ» или выберите пункт меню.');
      }
      return;
    }
    if (update.callback_query) {
      await telegram.answerCallbackQuery({ id: update.callback_query.id });
      const [command, argument] = String(update.callback_query.data ?? '').split(':', 2);
      if (command === 'o') {
        sessions.patch(chatId, { object: argument });
        await reply(chatId, `Объект: ${objects.get(argument).name || argument}`);
      } else if (command === 'c') {
        const { positions } = sessions.get(chatId);
        const position = positions.find((item) => item.code === argument);
        if (position) await reply(chatId, positionCard({ ...position, price: 0, zp: 0 }), positionCardKeyboard(position));
      } else if (command === 'x') {
        const { positions } = sessions.get(chatId);
        sessions.patch(chatId, { positions: positions.filter((item) => item.code !== argument) });
        await showPositions(chatId);
      } else if (command === 'v') {
        await reply(chatId, 'Введите объём в единицах расценки, например 50,92.');
      }
    }
  };

  return { handleUpdate };
};
```

- [ ] **Шаг 4: Прогнать тесты и убедиться в зелени**

Выполнить: `node --test ".agents/smeta/test/bot-run.test.mjs"`
Ожидается: 8 тестов, `fail 0`.

- [ ] **Шаг 5: Закоммитить**

```bash
git add .agents/smeta/bot/bot.mjs .agents/smeta/test/bot-run.test.mjs
git commit -m "feat(smeta): позиции сметы, поиск расценок и меню бота"
```

---

### Задача 6: Сборка сметы и доставка файлов

**Файлы:**
- Создать: `.agents/smeta/bot/estimate.mjs`
- Создать: `.agents/smeta/test/bot-estimate.test.mjs`
- Изменить: `.agents/smeta/bot/bot.mjs` — сборка книги и доставка сохранённых смет.

**Интерфейсы:**
- Потребляет: `build_spec.py --name <имя> --out <путь> [--ohr|--profit|--vzis|--winter|--contingency <набор>] КОД=ОБЪЁМ…`; `build_estimate.py <spec.json> --out-dir <папка>`; книга пишется как `<file_stem>.xlsx` и `<file_stem>.pdf`.
- Производит: `createEstimator({ root, python = 'python', run })` → `{ build({ name, positions, norms, object, outDir }) → { specPath, xlsxPath, pdfPath, spec }, list(outDir) → Array<{ id, title }>, read(path) → Buffer }`; `run(command, args, options)` — подменяемый исполнитель.
- Бот дополняет `spec.object` реквизитами объекта из `objects.json` и записывает `spec.assumptions` о подтверждении объёмов.

- [ ] **Шаг 1: Написать падающие тесты сборки**

`.agents/smeta/test/bot-estimate.test.mjs`:

```js
// Сборка сметы: запуск скриптов каркаса, чтение файлов книги, список сохранённых смет.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEstimator } from '../bot/estimate.mjs';

const store = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'smeta-bot-estimate-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const fakeRunner = (log) => async (command, args) => {
  log.push({ command, args });
  const out = args[args.indexOf('--out') + 1];
  if (out) {
    mkdirSync(join(out, '..'), { recursive: true });
    writeFileSync(out, JSON.stringify({ object: { name: 'Жилой дом 7.3' }, positions: [{ code: 'Е8-63-1' }] }));
  }
  const dir = args[args.indexOf('--out-dir') + 1];
  if (dir) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'смета.xlsx'), 'xlsx');
    writeFileSync(join(dir, 'смета.pdf'), 'pdf');
  }
  return { code: 0, stdout: 'записано', stderr: '' };
};

test('сборка: скрипты вызываются с позициями и нормами', async (t) => {
  const log = [];
  const dir = store(t);
  const estimator = createEstimator({ root: dir, run: fakeRunner(log) });
  const result = await estimator.build({
    name: 'Жилой дом 7.3',
    positions: [{ code: 'Е8-63-1', volume: 50.92 }],
    norms: { ohr_opr: 'construction_city' },
    object: { customer: 'УК', basis: 'Решение № 1833' },
    outDir: join(dir, 'out'),
  });
  assert.ok(log[0].args.includes('Е8-63-1=50.92'));
  assert.ok(log[0].args.includes('--ohr'));
  assert.ok(result.xlsxPath.endsWith('.xlsx'));
  assert.ok(result.pdfPath.endsWith('.pdf'));
});

test('сборка: ошибка скрипта — исключение с текстом вывода', async (t) => {
  const dir = store(t);
  const failing = async () => ({ code: 1, stdout: '', stderr: 'нет нормы' });
  const estimator = createEstimator({ root: dir, run: failing });
  await assert.rejects(() => estimator.build({ name: 'x', positions: [], norms: {}, object: {}, outDir: join(dir, 'out') }), /нет нормы/);
});

test('сметы: список сохранённых сборок по каталогам', async (t) => {
  const dir = store(t);
  mkdirSync(join(dir, 'out', '7.3', '2026-12-12'), { recursive: true });
  writeFileSync(join(dir, 'out', '7.3', '2026-12-12', 'смета.pdf'), 'pdf');
  const estimator = createEstimator({ root: dir, run: fakeRunner([]) });
  const list = estimator.list(join(dir, 'out'));
  assert.equal(list.length, 1);
  assert.equal(list[0].id, '7.3/2026-12-12');
});
```

- [ ] **Шаг 2: Прогнать тест и убедиться в падении**

Выполнить: `node --test ".agents/smeta/test/bot-estimate.test.mjs"`
Ожидается: `Cannot find module '.../bot/estimate.mjs'`.

- [ ] **Шаг 3: Реализовать сборщик**

`.agents/smeta/bot/estimate.mjs`:

```js
// Сборка сметы: запуск скриптов каркаса build_spec.py и build_estimate.py.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Запуск команды: код возврата, stdout и stderr. */
const spawnProcess = (command, args, { cwd, timeoutMs = 300000 } = {}) => new Promise((resolvePromise, rejectPromise) => {
  const child = spawn(command, args, { cwd, windowsHide: true });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const timer = setTimeout(() => { child.kill(); rejectPromise(new Error(`команда ${command} не завершилась за ${timeoutMs} мс`)); }, timeoutMs);
  child.on('error', (error) => { clearTimeout(timer); rejectPromise(error); });
  child.on('close', (code) => { clearTimeout(timer); resolvePromise({ code, stdout, stderr }); });
});

/** Ключ нормы и имя набора в ключе CLI build_spec.py. */
const NORM_FLAGS = { ohr_opr: '--ohr', plan_profit: '--profit', vzis: '--vzis', winter: '--winter', contingency: '--contingency' };

/**
 * Сборщик сметы: спецификация и книга собираются скриптами каркаса.
 * @param {{root: string, python?: string, run?: Function}} options корень каркаса, интерпретатор и подменяемый исполнитель.
 * @returns {{build: Function, list: Function, read: Function}} сборка, список смет и чтение файла.
 */
export const createEstimator = ({ root, python = 'python', run = spawnProcess }) => {
  const build = async ({ name, positions, norms, object, outDir }) => {
    mkdirSync(outDir, { recursive: true });
    const specPath = join(outDir, 'spec.json');
    const args = [
      join(root, 'build_spec.py'),
      '--name', name,
      '--out', specPath,
      ...Object.entries(norms).flatMap(([key, value]) => (value ? [NORM_FLAGS[key], value] : [])),
      ...positions.map((position) => `${position.code}=${position.volume}`),
    ];
    const spec = await run(python, args, { cwd: root });
    if (spec.code !== 0) throw new Error(spec.stderr.trim() || spec.stdout.trim() || `build_spec.py завершился с кодом ${spec.code}`);
    const document = JSON.parse(readFileSync(specPath, 'utf8'));
    document.object = {
      ...document.object,
      name: object.name ?? document.object.name,
      customer: object.customer ?? document.object.customer,
      contractor: object.contractor ?? document.object.contractor,
      basis: object.basis ?? document.object.basis,
      location: object.location ?? document.object.location,
      file_stem: object.fileStem ?? document.object.file_stem,
    };
    document.assumptions = [...(document.assumptions ?? []), 'Объёмы подтверждены пользователем в чате.'];
    writeFileSync(specPath, JSON.stringify(document, null, 2), 'utf8');
    const book = await run(python, [join(root, 'build_estimate.py'), specPath, '--out-dir', outDir], { cwd: root });
    if (book.code !== 0) throw new Error(book.stderr.trim() || book.stdout.trim() || `build_estimate.py завершился с кодом ${book.code}`);
    const stem = document.object.file_stem ?? 'смета';
    const xlsxPath = join(outDir, `${stem}.xlsx`);
    const pdfPath = join(outDir, `${stem}.pdf`);
    return { specPath, xlsxPath, pdfPath, spec: document };
  };

  const list = (outDir) => {
    if (!existsSync(outDir)) return [];
    const items = [];
    for (const object of readdirSync(outDir, { withFileTypes: true })) {
      if (!object.isDirectory()) continue;
      for (const build of readdirSync(join(outDir, object.name), { withFileTypes: true })) {
        if (!build.isDirectory()) continue;
        items.push({ id: `${object.name}/${build.name}`, title: `${object.name} · ${build.name}` });
      }
    }
    return items.sort((a, b) => b.id.localeCompare(a.id));
  };

  return {
    build,
    list,
    read(path) {
      return readFileSync(path);
    },
  };
};
```

- [ ] **Шаг 4: Дополнить бота сборкой и доставкой**

В `.agents/smeta/bot/bot.mjs` добавить в конструктор параметры `estimator` и `outDirRoot` (корень каталога сборок, по умолчанию `join(ROOT, 'out')`), импорты `existsSync` и `join` из `node:fs` и `node:path`, а в `handleUpdate` — команды `build` и `f`:

```js
  const buildEstimate = async (chatId) => {
    const { object, positions } = sessions.get(chatId);
    if (!positions.length) {
      await reply(chatId, 'Смета пуста: добавьте позиции «КОД=ОБЪЪМ».');
      return;
    }
    const target = objects.get(object);
    const stamp = new Date().toISOString().slice(0, 10);
    const outDir = join(outDirRoot, target.code || 'без-объекта', stamp);
    const result = await estimator.build({
      name: target.name || 'Смета',
      positions,
      norms: objects.norms(),
      object: {
        name: target.name ?? '',
        customer: target.customer ?? '',
        contractor: target.contractor ?? '',
        basis: target.basis ?? '',
        location: target.address ?? '',
        fileStem: target.fileStem ?? 'смета',
      },
      outDir,
    });
    sessions.patch(chatId, { lastBuild: `${target.code || 'без-объекта'}/${stamp}` });
    await telegram.sendDocument({ chatId, bytes: estimator.read(result.xlsxPath), fileName: 'смета.xlsx', caption: `${target.name} · XLSX`, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    await telegram.sendDocument({ chatId, bytes: estimator.read(result.pdfPath), fileName: 'смета.pdf', caption: `${target.name} · PDF`, contentType: 'application/pdf' });
    await reply(chatId, estimateSummary({ title: target.name ?? 'Смета', rows: positions, total: positions.reduce((sum, item) => sum + Number(item.total ?? 0), 0) }), undefined, 'HTML');
  };
```

Обработчики кнопок:

```js
      } else if (command === 'build') {
        await buildEstimate(chatId);
      } else if (command === 'f') {
        const [id, kind] = String(update.callback_query.data ?? '').split('|');
        if (kind === 'rebuild') {
          const specPath = join(outDirRoot, id, 'spec.json');
          if (existsSync(specPath)) {
            const result = await estimator.build({ name: id, positions: [], norms: objects.norms(), object: {}, outDir: join(outDirRoot, id) });
            await telegram.sendDocument({ chatId, bytes: estimator.read(result.pdfPath), fileName: 'смета.pdf', caption: `${id} · PDF`, contentType: 'application/pdf' });
          } else {
            await reply(chatId, `${id}: спецификация не найдена`);
          }
        } else {
          const [object, stamp] = id.split('/');
          const dir = join(outDirRoot, object, stamp);
          const name = kind === 'xlsx' ? 'смета.xlsx' : 'смета.pdf';
          const path = join(dir, name);
          if (existsSync(path)) {
            await telegram.sendDocument({ chatId, bytes: estimator.read(path), fileName: name, caption: `${object} · ${stamp}`, contentType: kind === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf' });
          } else {
            await reply(chatId, `${id}: файл не найден`);
          }
        }
      }
```

- [ ] **Шаг 5: Прогнать тесты и убедиться в зелени**

Выполнить: `node --test ".agents/smeta/test/bot-*.test.mjs"`
Ожидается: все тесты зелёные.

- [ ] **Шаг 6: Добавить команду `/нормы` и отказ при сбое сервера**

Команда переопределяет нормы на время чата: в `.agents/smeta/bot/bot.mjs` состояние чата получает поле `norms` (объект переопределений), а `buildEstimate` передаёт `objects.norms(session.norms ?? {})`.

```js
  const setNorms = async (chatId, text) => {
    const overrides = {};
    for (const pair of text.split(/\s+/).filter(Boolean)) {
      const [key, value] = pair.split('=');
      if (!key || value === undefined) {
        await reply(chatId, `Формат: /нормы winter=housing_masonry`);
        return;
      }
      try {
        objects.norms({ [key]: value });
      } catch (error) {
        await reply(chatId, error instanceof Error ? error.message : String(error));
        return;
      }
      overrides[key] = value;
    }
    sessions.patch(chatId, { norms: overrides });
    const applied = objects.norms(overrides);
    await reply(chatId, Object.entries(applied).map(([key, value]) => `${key}: ${value}`).join('\n'));
  };
```

Ошибки сервера смет и скриптов не теряют позиции: вызовы оборачиваются в `try/catch`, в чат уходит текст ошибки, состояние чата не меняется.

```js
  const addPositionSafe = async (chatId, code, volume) => {
    try {
      await addPosition(chatId, code, volume);
    } catch (error) {
      await reply(chatId, `${code}: сервер смет недоступен — ${error instanceof Error ? error.message : String(error)}`);
    }
  };
```

Аналогично `buildEstimate` оборачивается в `try/catch`: при сбое `build_spec.py` или `build_estimate.py` чат получает текст ошибки, позиции остаются в состоянии.

- [ ] **Шаг 7: Закоммитить**

```bash
git add .agents/smeta/bot/estimate.mjs .agents/smeta/bot/bot.mjs .agents/smeta/test/bot-estimate.test.mjs
git commit -m "feat(smeta): сборка сметы и доставка книги XLSX и PDF"
```

---

### Задача 7: Ведомость объёмов из фото или PDF

**Файлы:**
- Создать: `.agents/smeta/extract_table.py`
- Создать: `.agents/smeta/bot/readings.mjs`
- Создать: `.agents/smeta/bot/vision.mjs`
- Создать: `.agents/smeta/test/bot-readings.test.mjs`
- Изменить: `.agents/smeta/bot/bot.mjs` — приём ведомости, подтверждение строк, подбор расценки.

**Интерфейсы:**
- Производит: `extract_table.py <путь> --json` — печатает JSON `{ rows: [{ title, volume, unit }] }`; PDF — `pymupdf.find_tables`, фото — PaddleOCR.
- Производит: `createVision({ apiKey, model, fetchImpl = fetch })` → `{ read(bytes, mime) → Array<{ title, volume, unit }> }`; запрос — `POST https://openrouter.ai/api/v1/chat/completions`, модель из `SMETA_VISION_MODEL`.
- Производит: `createReadings({ extractor, vision })` → `{ fromImage(bytes, mime), fromPdf(bytes) }`; `extractor(bytes, kind)` — подменяемый распознаватель, `vision.read` — запасной путь.
- Команды бота: фото или PDF-документ в чате → черновик строк с кнопками `y:<индекс>` (подтвердить), `e:<индекс>` (править), `d:<индекс>` (убрать); подтверждённая строка получает расценку кнопками `v:<код>`.

- [ ] **Шаг 1: Написать падающие тесты чтения ведомости**

`.agents/smeta/test/bot-readings.test.mjs`:

```js
// Ведомость объёмов: разбор PDF и фото, запасной путь через vision-модель, отказ без строк.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createReadings } from '../bot/readings.mjs';
import { createVision } from '../bot/vision.mjs';

const rows = [{ title: 'Кладка перегородок', volume: 5092, unit: 'м2' }];

test('фото: строки из распознавателя', async () => {
  const readings = createReadings({ extractor: async () => rows, vision: { read: async () => [] } });
  assert.deepEqual(await readings.fromImage(new Uint8Array([1]), 'image/jpeg'), rows);
});

test('фото: пустой разбор идёт в vision-модель', async () => {
  const asked = [];
  const readings = createReadings({
    extractor: async () => [],
    vision: { read: async (bytes, mime) => { asked.push(mime); return rows; } },
  });
  assert.deepEqual(await readings.fromImage(new Uint8Array([1]), 'image/jpeg'), rows);
  assert.deepEqual(asked, ['image/jpeg']);
});

test('фото: без строк и без vision — пустой список', async () => {
  const readings = createReadings({ extractor: async () => [], vision: null });
  assert.deepEqual(await readings.fromImage(new Uint8Array([1]), 'image/jpeg'), []);
});

test('PDF: строки из распознавателя', async () => {
  const readings = createReadings({ extractor: async () => rows, vision: null });
  assert.deepEqual(await readings.fromPdf(new Uint8Array([1])), rows);
});

test('vision: запрос уходит в OpenRouter с изображением', async () => {
  const seen = [];
  const vision = createVision({
    apiKey: 'KEY',
    model: 'google/gemini-2.5-flash',
    fetchImpl: async (url, init) => {
      seen.push({ url: String(url), body: JSON.parse(init.body) });
      return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ rows }) } }] }) };
    },
  });
  const result = await vision.read(new Uint8Array([1]), 'image/jpeg');
  assert.equal(result[0].title, 'Кладка перегородок');
  assert.equal(seen[0].url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.ok(seen[0].body.messages[0].content.some((part) => part.type === 'image_url'));
});
```

- [ ] **Шаг 2: Прогнать тест и убедиться в падении**

Выполнить: `node --test ".agents/smeta/test/bot-readings.test.mjs"`
Ожидается: `Cannot find module '.../bot/readings.mjs'`.

- [ ] **Шаг 3: Реализовать распознаватель ведомости**

`.agents/smeta/extract_table.py`:

```python
"""Строки ведомости объёмов: PDF через табличную сетку, фото через PaddleOCR.

    python extract_table.py путь-к-файлу --json
"""

from __future__ import annotations

import argparse
import json
import pathlib
import re
from typing import Any

NUMBER = re.compile(r"(\d[\d\s]*[.,]?\d*)")


def rows_from_pdf(path: pathlib.Path) -> list[dict[str, Any]]:
    """Строки ведомости из PDF: табличная сетка страницы."""
    import pymupdf

    rows: list[dict[str, Any]] = []
    with pymupdf.open(path) as document:
        for page in document:
            for table in page.find_tables().tables:
                for cells in table.extract():
                    texts = [str(cell).strip() for cell in cells]
                    title = next((text for text in texts if text), "")
                    numbers = [text for text in texts if NUMBER.fullmatch(text)]
                    if not title or not numbers:
                        continue
                    rows.append({"title": title, "volume": float(NUMBER.sub("", numbers[-1]).replace(",", ".").replace(" ", "")), "unit": ""})
    return rows


def rows_from_image(path: pathlib.Path) -> list[dict[str, Any]]:
    """Строки ведомости из фотографии: распознавание текста и таблицы."""
    from paddleocr import PaddleOCR

    ocr = PaddleOCR(use_angle_cls=True, lang="ru", show_log=False)
    result = ocr.ocr(str(path), cls=True)
    rows: list[dict[str, Any]] = []
    for line in result[0] if result else []:
        text = line[1][0][0].strip()
        numbers = NUMBER.findall(text)
        if not numbers:
            continue
        title = NUMBER.sub("", text).strip(" -–:;,. ")
        if not title:
            continue
        rows.append({"title": title, "volume": float(numbers[-1].replace(",", ".").replace(" ", "")), "unit": ""})
    return rows


def main() -> None:
    """Печатает строки ведомости в JSON."""
    parser = argparse.ArgumentParser(description="строки ведомости объёмов")
    parser.add_argument("path", type=pathlib.Path)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    suffix = args.path.suffix.lower()
    rows = rows_from_pdf(args.path) if suffix == ".pdf" else rows_from_image(args.path)
    print(json.dumps({"rows": rows}, ensure_ascii=False))


if __name__ == "__main__":
    main()
```

- [ ] **Шаг 4: Реализовать клиент vision-модели и чтение ведомости**

`.agents/smeta/bot/vision.mjs`:

```js
// Клиент vision-модели через OpenRouter: изображение ведомости → строки.

/** Запрос к модели: строки ведомости в виде JSON. */
const PROMPT = 'Разбери ведомость объёмов на изображении. Верни JSON {"rows":[{"title":"наименование работ","volume":123.45,"unit":"м2"}]}. Строки без числового объёма пропусти.';

/**
 * Клиент vision-модели.
 * @param {{apiKey: string, model: string, fetchImpl?: Function}} options ключ, модель и подменяемый fetch.
 * @returns {{read: Function}} чтение строк из изображения.
 */
export const createVision = ({ apiKey, model, fetchImpl = fetch }) => ({
  async read(bytes, mime = 'image/jpeg') {
    const response = await fetchImpl('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: PROMPT },
            { type: 'image_url', image_url: { url: `data:${mime};base64,${Buffer.from(bytes).toString('base64')}` } },
          ],
        }],
        response_format: { type: 'json_object' },
      }),
    });
    const payload = await response.json().catch(() => undefined);
    const content = payload?.choices?.[0]?.message?.content ?? '';
    const match = /\{[\s\S]*\}/.exec(content);
    if (!match) throw new Error('vision-модель: ответ без JSON');
    const rows = JSON.parse(match[0]).rows ?? [];
    return rows.map((row) => ({ title: String(row.title ?? ''), volume: Number(row.volume ?? 0), unit: String(row.unit ?? '') }));
  },
});
```

`.agents/smeta/bot/readings.mjs`:

```js
// Ведомость объёмов: разбор PDF и фото; при пустом разборе фото — запасной путь через vision-модель.

/**
 * Чтение ведомости объёмов.
 * @param {{extractor: Function, vision: object | null}} options распознаватель и запасной путь.
 * @returns {{fromImage: Function, fromPdf: Function}} строки ведомости.
 */
export const createReadings = ({ extractor, vision }) => ({
  async fromImage(bytes, mime = 'image/jpeg') {
    const rows = await extractor(bytes, 'image');
    if (rows.length) return rows;
    if (!vision) return [];
    return vision.read(bytes, mime);
  },
  async fromPdf(bytes) {
    return extractor(bytes, 'pdf');
  },
});
```

- [ ] **Шаг 5: Прогнать тесты и убедиться в зелени**

Выполнить: `node --test ".agents/smeta/test/bot-readings.test.mjs"`
Ожидается: 5 тестов, `fail 0`.

- [ ] **Шаг 6: Подключить распознаватель к точке входа**

В `.agents/smeta/bot/readings.mjs` добавить `createExtractor({ root, python = 'python', run })`: файл ведомости записывается во временный каталог, `extract_table.py` запускается с `--json`, строки читаются из stdout.

```js
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

/**
 * Распознаватель ведомости: скрипт каркаса разбирает PDF или фото.
 * @param {{root: string, python?: string, run?: Function}} options корень каркаса, интерпретатор и подменяемый исполнитель.
 * @returns {Function} функция (bytes, kind) → строки ведомости.
 */
export const createExtractor = ({ root, python = 'python', run = spawn }) => async (bytes, kind) => {
  const dir = mkdtempSync(join(tmpdir(), 'smeta-bot-vedomost-'));
  const path = join(dir, kind === 'pdf' ? 'ведомость.pdf' : 'ведомость.png');
  writeFileSync(path, bytes);
  const result = await new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(python, [join(root, 'extract_table.py'), path, '--json'], { cwd: root, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', rejectPromise);
    child.on('close', (code) => resolvePromise({ code, stdout, stderr }));
  });
  if (result.code !== 0) throw new Error(result.stderr.trim() || `extract_table.py завершился с кодом ${result.code}`);
  const rows = JSON.parse(result.stdout).rows ?? [];
  return rows.map((row) => ({ title: String(row.title ?? ''), volume: Number(row.volume ?? 0), unit: String(row.unit ?? '') }));
};
```

В `.agents/smeta/bot/main.mjs` распознаватель подключается вместо заглушки:

```js
    readings: createReadings({
      extractor: createExtractor({ root: ROOT }),
      vision: env.OPENROUTER_API_KEY ? createVision({ apiKey: env.OPENROUTER_API_KEY, model: env.SMETA_VISION_MODEL ?? 'google/gemini-2.5-flash' }) : null,
    }),
```

- [ ] **Шаг 7: Подключить ведомость к боту**

В `.agents/smeta/bot/bot.mjs` добавить параметр `readings`; в `handleUpdate` для `update.message.photo` и `update.message.document` — приём файла, разбор и черновик строк:

```js
  const showDraft = async (chatId, rows) => {
    const drafts = rows.map((row, index) => ({ ...row, index }));
    sessions.patch(chatId, { drafts });
    const lines = drafts.map((row, index) => `${index + 1}. ${row.title} · ${String(row.volume).replace('.', ',')} ${row.unit ?? ''}`);
    await reply(chatId, ['Распознал строки ведомости — подтвердите каждую:', ...lines].join('\n'), {
      inline_keyboard: drafts.map((row) => [button('✅ ОК', `y:${row.index}`), button('✏️ Править', `e:${row.index}`), button('🗑 Убрать', `d:${row.index}`)]),
    });
  };
```

Обработка подтверждённой строки — подбор расценки по её наименованию:

```js
      } else if (command === 'y') {
        const { drafts } = sessions.get(chatId);
        const draft = drafts[Number(argument)];
        if (!draft) return;
        const results = await mcp.search(draft.title);
        if (!results.length) {
          await reply(chatId, `${draft.title}: расценка не найдена — введите код вручную, например Е8-63-1=50,92.`);
          return;
        }
        await reply(chatId, `${draft.title}: выберите расценку`, searchKeyboard(results));
      }
```

Правило пересчёта объёма: единица расценки берётся из карточки `get_rascenka` (поле `unit`), единица ведомости — из распознанной строки. Если единицы совпадают, объём переносится как есть. Если различаются, бот показывает исходный объём и единицу, спрашивает объём в единицах расценки текстом и не добавляет позицию без ответа: пересчёт по неоднозначным нормам расхода silently меняет деньги.

- [ ] **Шаг 8: Прогнать все тесты и закоммитить**

```bash
node --test ".agents/smeta/test/bot-*.test.mjs"
git add .agents/smeta/extract_table.py .agents/smeta/bot/readings.mjs .agents/smeta/bot/vision.mjs .agents/smeta/bot/bot.mjs .agents/smeta/test/bot-readings.test.mjs
git commit -m "feat(smeta): разбор ведомости объёмов из фото или PDF"
```

---

### Задача 8: Точка входа, лаунчер, документация и приёмка

**Файлы:**
- Создать: `.agents/smeta/bot/main.mjs`
- Создать: `.agents/smeta/bot/run.mjs`
- Создать: `.agents/smeta/bot/README.md`
- Создать: `TZ-smeta.bat`
- Изменить: `.agents/smeta/README.md` — раздел о боте.

**Интерфейсы:**
- Производит: `main({ env })` — читает `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_CHATS`, `SMETA_SERVER_URL`, `SMETA_VISION_MODEL`, `OPENROUTER_API_KEY`, `SMETA_STATE_PATH`, `SMETA_OUT_DIR`; при отсутствии токена или пустом белом списке бросает ошибку.

- [ ] **Шаг 1: Написать падающий тест точки входа**

`.agents/smeta/test/bot-main.test.mjs`:

```js
// Точка входа: без токена и без белого списка бот не запускается.
import test from 'node:test';
import assert from 'node:assert/strict';
import { main } from '../bot/main.mjs';

test('вход: без токена — отказ', async () => {
  await assert.rejects(() => main({ env: { TELEGRAM_ALLOWED_CHATS: '42' } }), /TELEGRAM_BOT_TOKEN/);
});

test('вход: пустой белый список — отказ', async () => {
  await assert.rejects(() => main({ env: { TELEGRAM_BOT_TOKEN: 'TOKEN' } }), /TELEGRAM_ALLOWED_CHATS/);
});
```

- [ ] **Шаг 2: Реализовать точку входа**

`.agents/smeta/bot/main.mjs`:

```js
// Точка входа бота смет: окружение, клиенты и опрос Telegram.
import { resolve } from 'node:path';
import { createBot } from './bot.mjs';
import { createEstimator } from './estimate.mjs';
import { createMcp } from './mcp.mjs';
import { createObjects } from './objects.mjs';
import { createReadings } from './readings.mjs';
import { createSessions } from './state.mjs';
import { createTelegram } from './telegram.mjs';
import { createVision } from './vision.mjs';

const ROOT = resolve(import.meta.dirname, '..', '..');

/**
 * Точка входа бота смет.
 * @param {{env: Record<string, string | undefined>}} options окружение процесса.
 * @returns {Promise<void>} выполняется, пока бот работает.
 */
export const main = async ({ env }) => {
  const token = env.TELEGRAM_BOT_TOKEN ?? '';
  const allowed = (env.TELEGRAM_ALLOWED_CHATS ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  if (!token) throw new Error('Нет TELEGRAM_BOT_TOKEN — бот не запускается');
  if (!allowed.length) throw new Error('Пустой TELEGRAM_ALLOWED_CHATS — бот не запускается: без белого списка он открыт любому');
  const telegram = createTelegram({ token });
  const bot = createBot({
    telegram,
    mcp: createMcp({ url: env.SMETA_SERVER_URL ?? 'https://smeta.dev-bim.com/mcp' }),
    objects: createObjects({ path: resolve(ROOT, 'bot', 'objects.json') }),
    sessions: createSessions({ path: resolve(ROOT, env.SMETA_STATE_PATH ?? 'bot/state.json') }),
    estimator: createEstimator({ root: ROOT }),
    readings: createReadings({
      extractor: async (bytes, kind) => [],
      vision: env.OPENROUTER_API_KEY ? createVision({ apiKey: env.OPENROUTER_API_KEY, model: env.SMETA_VISION_MODEL ?? 'google/gemini-2.5-flash' }) : null,
    }),
    allowedChats: allowed,
  });
  let offset = 0;
  for (;;) {
    const updates = await telegram.getUpdates({ offset, timeout: 2 });
    for (const update of updates) {
      offset = update.update_id + 1;
      await bot.handleUpdate(update);
    }
  }
};
```

Распознаватель в `main.mjs` вызывает `extract_table.py` через python — оформить его как `createExtractor({ root, python })` в `readings.mjs`: файл записывается во временный каталог, скрипт запускается с `--json`, из stdout читается JSON `{ rows }`.

- [ ] **Шаг 3: Создать `run.mjs` и лаунчер**

`.agents/smeta/bot/run.mjs`:

```js
// Запуск бота смет из командной строки.
import { main } from './main.mjs';

await main({ env: process.env });
```

`TZ-smeta.bat` в корне репозитория — по образцу `TZ-bot.bat`: остановка прошлых экземпляров бота смет по командной строке, ожидание освобождения порта, чтение токена и белого списка из `.env.north-waterfront`, запуск `node .agents\smeta\bot\run.mjs`.

- [ ] **Шаг 4: Написать README бота и дополнить README каркаса**

`.agents/smeta/bot/README.md`: назначение, модули, переменные окружения, команды запуска, тесты. В `.agents/smeta/README.md` добавить раздел «Бот в Telegram» со ссылкой на README бота и перечень команд чата.

- [ ] **Шаг 5: Прогнать все тесты и убедиться в зелени**

Выполнить: `node --test ".agents/smeta/test/bot-*.test.mjs"`
Ожидается: все тесты зелёные.

- [ ] **Шаг 6: Провести живую приёмку**

1. Запустить сайт NW (`http://127.0.0.1:3081`) и `TZ-smeta.bat`.
2. В Telegram: `/start` → «🏢 Объект» → выбрать объект → ввести `Е8-63-1=50,92` → карточка позиции с ценой и итого.
3. «🧮 Собрать смету» → в чат приходят XLSX и PDF, сводка показывает итог.
4. «📂 Сметы» → сохранённая смета отдаётся файлами, «🔄 Пересчитать» пересобирает книгу.
5. Прислать фото ведомости → черновик строк; без подтверждения смета не меняется; неподтверждённая строка в расчёт не идёт.
6. Ошибка MCP-сервера: сообщение в чат, позиции сохранены.

- [ ] **Шаг 7: Закоммитить**

```bash
git add .agents/smeta/bot .agents/smeta/README.md .agents/smeta/test TZ-smeta.bat
git commit -m "feat(smeta): точка входа, лаунчер и документация бота смет"
```

---

## Проверка плана по спецификации

| Требование спецификации | Задача |
|---|---|
| Выбор объекта, реквизиты, нормы | 3, 5 |
| Позиция кодом с объёмом, карточка позиции | 5 |
| Поиск расценки по названию | 4, 5 |
| Сборка книги XLSX и PDF, доставка в чат | 6 |
| Нормы из конфигурации и переопределение | 3 |
| Ведомость из фото или PDF, распознавание | 7 |
| Запасной путь через vision-модель | 7 |
| Обязательное подтверждение строк | 7 |
| Доставка сохранённых смет и пересчёт | 6 |
| Белый список чатов, токен не логируется | 1, 5, 8 |
| Тесты без реальных Telegram, MCP и python | 1–8 |
| Лаунчер и документация | 8 |
