# Telegram-бот «Сметы» — план реализации

> **Для агентных исполнителей:** обязательный под-скилл: `superpowers:subagent-driven-development` (рекомендуется) или `superpowers:executing-plans` — выполнять план по задачам, шаг за шагом. Шаги отмечаются галочками `- [ ]`.

**Цель:** Telegram-бот, который собирает сметные позиции (код расценки и объём, поиск по названию или разбор ведомости объёмов из фото/PDF), считает их через сервер смет и присылает в чат книгу XLSX и PDF.

**Архитектура:** отдельный проект `C:\Users\Lenovo\Desktop\SOFT_4\Smeta_bot` с процессом Node в `bot/`. Нормы, спецификация и книга считаются существующими скриптами каркаса смет (`build_spec.py`, `build_estimate.py`), к которым бот обращается по пути `SMETA_KIT_DIR`; расценки и поиск идут в MCP-сервер смет по JSON-RPC (`tools/call`). Ведомость объёмов разбирается `pymupdf.find_tables` для PDF и PaddleOCR для фото; при сомнительном разборе — vision-модель через OpenRouter. Каждое значение из файла требует подтверждения пользователя.

**Стек:** Node ≥ 24.9 (ESM, `.mjs`, без новых зависимостей), Python 3.11 с `openpyxl`, `reportlab`, `pymupdf`, `paddleocr` (для сборки и распознавания), Telegram Bot API, MCP-сервер смет, OpenRouter для vision.

## Ограничения задачи

- Ветка `smeta`; код бота — `bot/`, тесты — `test/`, запуск — `node --test "test/bot-*.test.mjs"`.
- Без новых зависимостей npm и без новых пакетов Python: используются уже установленные `openpyxl`, `reportlab`, `pymupdf`, `paddleocr`.
- Telegram, MCP-сервер смет, python-скрипты и vision-модель в тестах не вызываются: они подменяются подделками.
- Токен бота не логируется; белый список чатов обязателен: пустой `TELEGRAM_ALLOWED_CHATS` запрещает запуск.
- Позиция из ведомости объёмов попадает в смету только после подтверждения пользователя.
- Объём в смете задаётся в единицах расценки; пересчёт из единиц ведомости показывается пользователю и правится текстом.
- Объёмы, названия и коды берутся из существующих наработок; расчётная логика в боте не дублируется.
- Комментарии и JSDoc по-русски, объясняют контракт; каждый шаг завершается коммитом в Conventional Commits.
- Вторая часть (задачи 9–13): агент поиска выполняется от имени чата — только read-only профиль, только сервер смет и Apify, таймаут 10 минут, никаких записей агентом в файловую систему.
- Токены и ключи агента (`OPENROUTER_API_KEY`, `APIFY_TOKEN`) приходят из `.env` или окружения и в репозиторий не идут; белый список чатов не меняется.
- Настоящий harness, Apify и модель агента в тестах не вызываются: исполнитель агента подменяется.

## Карта файлов

| Файл | Ответственность |
|---|---|
| `bot/telegram.mjs` | Клиент Bot API: опрос апдейтов, сообщения, документы, ответы на нажатия. |
| `bot/state.mjs` | Состояние чатов в JSON-файле: объект, позиции, отсылки на сборки. |
| `bot/objects.mjs` | Чтение объектов и норм из `objects.json`. |
| `bot/mcp.mjs` | Клиент MCP-сервера смет: `tools/call` и обёртки `search`, `card`, `position`. |
| `bot/agent.mjs` | Агентный канал: маршрут вопроса, задача агенту, запуск harness-процесса, разбор ответа и ошибки. |
| `agent/smeta-agent.patch.yml` | Профиль агента: оверлей поверх `headless` — только чтение, сервер смет и Apify. |
| `bot/estimate.mjs` | Запуск `build_spec.py` и `build_estimate.py`, чтение результата сборки. |
| `bot/readings.mjs` | Приём ведомости объёмов, распознавание строк, запасной путь через vision. |
| `bot/vision.mjs` | Клиент vision-модели OpenRouter. |
| `bot/format.mjs` | Разметка карточек и отчётов в HTML Telegram. |
| `bot/keyboard.mjs` | Клавиатуры: меню, объекты, позиции, карточки, поиск, сметы. |
| `bot/bot.mjs` | Навигация, позиции, подтверждение, сборка, доставка. |
| `bot/main.mjs` | Точка входа: окружение, клиенты, опрос Telegram. |
| `bot/run.mjs` | Запуск бота из командной строки. |
| `objects.json` | Объекты и нормы по умолчанию. |
| `extract_table.py` | Строки ведомости из PDF и фото: JSON на входе, JSON строк на выходе. |
| `TZ-smeta.bat` | Лаунчер в корне репозитория. |

---

### Задача 1: Клиент Telegram и состояние чатов

**Файлы:**
- Создать: `bot/telegram.mjs`
- Создать: `bot/state.mjs`
- Создать: `test/bot-telegram.test.mjs`
- Создать: `test/bot-state.test.mjs`

**Интерфейсы:**
- Производит: `createTelegram({ token, baseUrl = 'https://api.telegram.org' })` → `{ getUpdates({ offset, timeout }), sendMessage({ chatId, text, replyMarkup, parseMode }), sendDocument({ chatId, bytes, fileName, caption, contentType }), answerCallbackQuery({ id }) }`.
- Производит: `createSessions({ path })` → `{ get(chatId), patch(chatId, patch) }`; состояние чата: `{ object: string, positions: Array<{ code, volume, title }>, lastBuild: string }`.

- [ ] **Шаг 1: Написать падающие тесты клиента Telegram**

`test/bot-telegram.test.mjs`:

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

`test/bot-state.test.mjs`:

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

Выполнить: `node --test "test/bot-telegram.test.mjs" "test/bot-state.test.mjs"`
Ожидается: `Cannot find module '.../bot/telegram.mjs'`.

- [ ] **Шаг 4: Реализовать клиент Telegram**

`bot/telegram.mjs`:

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

`bot/state.mjs`:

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

Выполнить: `node --test "test/bot-telegram.test.mjs" "test/bot-state.test.mjs"`
Ожидается: 7 тестов, `fail 0`.

- [ ] **Шаг 7: Закоммитить**

```bash
git add bot/telegram.mjs bot/state.mjs test/bot-telegram.test.mjs test/bot-state.test.mjs
git commit -m "feat(smeta): клиент Telegram и состояние чатов бота смет"
```

---

### Задача 2: Клавиатуры и разметка

**Файлы:**
- Создать: `bot/keyboard.mjs`
- Создать: `bot/format.mjs`
- Создать: `test/bot-keyboard.test.mjs`
- Создать: `test/bot-format.test.mjs`

**Интерфейсы:**
- Производит: `mainKeyboard()` → `{ keyboard, resize_keyboard: true, is_persistent: true }` с кнопками «🏢 Объект», «📋 Позиции», «🔍 Поиск», «🧮 Собрать смету», «📂 Сметы».
- Производит: `objectsKeyboard(objects)`, `positionsKeyboard(positions)`, `positionCardKeyboard({ code, volume })`, `searchKeyboard(results)`, `estimatesKeyboard(estimates)`.
- Производит: `escapeHtml(text)`, `positionCard(position)`, `estimateSummary(text)`.

- [ ] **Шаг 1: Написать падающие тесты клавиатур**

`test/bot-keyboard.test.mjs`:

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

`test/bot-format.test.mjs`:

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

Выполнить: `node --test "test/bot-keyboard.test.mjs" "test/bot-format.test.mjs"`
Ожидается: `Cannot find module '.../bot/keyboard.mjs'`.

- [ ] **Шаг 4: Реализовать клавиатуры**

`bot/keyboard.mjs`:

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

`bot/format.mjs`:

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

Выполнить: `node --test "test/bot-keyboard.test.mjs" "test/bot-format.test.mjs"`
Ожидается: 10 тестов, `fail 0`.

- [ ] **Шаг 7: Закоммитить**

```bash
git add bot/keyboard.mjs bot/format.mjs test/bot-keyboard.test.mjs test/bot-format.test.mjs
git commit -m "feat(smeta): клавиатуры и разметка бота смет"
```

---

### Задача 3: Объекты и нормы

**Файлы:**
- Создать: `bot/objects.mjs`
- Создать: `objects.json`
- Создать: `test/bot-objects.test.mjs`

**Интерфейсы:**
- Производит: `createObjects({ path })` → `{ list(), get(code), norms() }`; объект: `{ code, name, address, basis, customer, contractor, fileStem }`; нормы: `{ ohr_opr, plan_profit, vzis, winter, contingency }` — значения из наборов `norms.py`.
- Потребляет: формат спецификации `example.spec.json` (поля `object` и `norms`).

- [ ] **Шаг 1: Написать падающие тесты**

`test/bot-objects.test.mjs`:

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

Выполнить: `node --test "test/bot-objects.test.mjs"`
Ожидается: `Cannot find module '.../bot/objects.mjs'`.

- [ ] **Шаг 3: Реализовать модуль объектов**

`bot/objects.mjs`:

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

`objects.json`:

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

Выполнить: `node --test "test/bot-objects.test.mjs"`
Ожидается: 4 теста, `fail 0`.

- [ ] **Шаг 6: Закоммитить**

```bash
git add bot/objects.mjs objects.json test/bot-objects.test.mjs
git commit -m "feat(smeta): объекты смет и нормы в конфигурации бота"
```

---

### Задача 4: Клиент MCP-сервера смет

**Файлы:**
- Создать: `bot/mcp.mjs`
- Создать: `test/bot-mcp.test.mjs`

**Интерфейсы:**
- Производит: `createMcp({ url, fetchImpl = fetch, timeoutMs = 120000 })` → `{ call(name, args), search(query), card(code), position(code, volume), stats(), health() }`.
- `search(query)` → `Array<{ code, title, glava, unit }>`; `position(code, volume)` → `{ code, title, unit, total, price_date, rows, warnings }`; `card(code)` → карточка расценки с `zarplata`, `ekspl_mashin`, `v_tch_zp_mashin`, `materialy`.
- Протокол — как в `.agents/smeta/smeta_client.py`: POST JSON-RPC `tools/call`, заголовки `Content-Type: application/json`, `Accept: application/json, text/event-stream`; ответ — `result.content[]` с `type: 'text'`, внутри — JSON.

- [ ] **Шаг 1: Написать падающие тесты**

`test/bot-mcp.test.mjs`:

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

Выполнить: `node --test "test/bot-mcp.test.mjs"`
Ожидается: `Cannot find module '.../bot/mcp.mjs'`.

- [ ] **Шаг 3: Реализовать клиент**

`bot/mcp.mjs`:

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

Выполнить: `node --test "test/bot-mcp.test.mjs"`
Ожидается: 5 тестов, `fail 0`.

- [ ] **Шаг 5: Закоммитить**

```bash
git add bot/mcp.mjs test/bot-mcp.test.mjs
git commit -m "feat(smeta): клиент MCP-сервера смет"
```

---

### Задача 5: Позиции, поиск и карточка расценки

**Файлы:**
- Создать: `bot/bot.mjs`
- Создать: `test/bot-run.test.mjs`

**Интерфейсы:**
- Потребляет: `createTelegram` (задача 1), `createSessions` (задача 1), клавиатуры и разметка (задача 2), `createObjects` (задача 3), `createMcp` (задача 4).
- Производит: `createBot({ telegram, mcp, objects, sessions, allowedChats })` → `{ handleUpdate(update) }`. Конструктор дополняется в следующих задачах: `estimator` и `outDirRoot` (задача 6), `readings` (задача 7) — новые параметры обязательны, ключи состояния чата расширяются полями `norms` и `drafts`.
- Команды: `/start`, `/поиск <запрос>`, текст `КОД=ОБЪЁМ`, кнопки `o:<код объекта>`, `c:<код расценки>`, `x:<код расценки>`, `v:<код расценки>`.

- [ ] **Шаг 1: Написать падающие тесты бота**

`test/bot-run.test.mjs`:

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

Выполнить: `node --test "test/bot-run.test.mjs"`
Ожидается: `Cannot find module '.../bot/bot.mjs'`.

- [ ] **Шаг 3: Реализовать бота**

`bot/bot.mjs`:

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

Выполнить: `node --test "test/bot-run.test.mjs"`
Ожидается: 8 тестов, `fail 0`.

- [ ] **Шаг 5: Закоммитить**

```bash
git add bot/bot.mjs test/bot-run.test.mjs
git commit -m "feat(smeta): позиции сметы, поиск расценок и меню бота"
```

---

### Задача 6: Сборка сметы и доставка файлов

**Файлы:**
- Создать: `bot/estimate.mjs`
- Создать: `test/bot-estimate.test.mjs`
- Изменить: `bot/bot.mjs` — сборка книги и доставка сохранённых смет.

**Интерфейсы:**
- Потребляет: `build_spec.py --name <имя> --out <путь> [--ohr|--profit|--vzis|--winter|--contingency <набор>] КОД=ОБЪЁМ…`; `build_estimate.py <spec.json> --out-dir <папка>`; книга пишется как `<file_stem>.xlsx` и `<file_stem>.pdf`.
- Производит: `createEstimator({ kitDir, python = 'python', run })` → `{ build({ name, positions, norms, object, outDir }) → { specPath, xlsxPath, pdfPath, spec }, list(outDir) → Array<{ id, title }>, read(path) → Buffer }`; `run(command, args, options)` — подменяемый исполнитель; `kitDir` — каталог каркаса смет (`SMETA_KIT_DIR`), из него берутся `build_spec.py` и `build_estimate.py`.
- Бот дополняет `spec.object` реквизитами объекта из `objects.json` и записывает `spec.assumptions` о подтверждении объёмов.

- [ ] **Шаг 1: Написать падающие тесты сборки**

`test/bot-estimate.test.mjs`:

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

Выполнить: `node --test "test/bot-estimate.test.mjs"`
Ожидается: `Cannot find module '.../bot/estimate.mjs'`.

- [ ] **Шаг 3: Реализовать сборщик**

`bot/estimate.mjs`:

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
export const createEstimator = ({ kitDir, python = 'python', run = spawnProcess }) => {
  const build = async ({ name, positions, norms, object, outDir }) => {
    mkdirSync(outDir, { recursive: true });
    const specPath = join(outDir, 'spec.json');
    const args = [
      join(kitDir, 'build_spec.py'),
      '--name', name,
      '--out', specPath,
      ...Object.entries(norms).flatMap(([key, value]) => (value ? [NORM_FLAGS[key], value] : [])),
      ...positions.map((position) => `${position.code}=${position.volume}`),
    ];
    const spec = await run(python, args, { cwd: kitDir });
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
    const book = await run(python, [join(kitDir, 'build_estimate.py'), specPath, '--out-dir', outDir], { cwd: kitDir });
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

В `bot/bot.mjs` добавить в конструктор параметры `estimator` и `outDirRoot` (корень каталога сборок, по умолчанию `join(ROOT, 'out')`), импорты `existsSync` и `join` из `node:fs` и `node:path`, а в `handleUpdate` — команды `build` и `f`:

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

Выполнить: `node --test "test/bot-*.test.mjs"`
Ожидается: все тесты зелёные.

- [ ] **Шаг 6: Добавить команду `/нормы` и отказ при сбое сервера**

Команда переопределяет нормы на время чата: в `bot/bot.mjs` состояние чата получает поле `norms` (объект переопределений), а `buildEstimate` передаёт `objects.norms(session.norms ?? {})`.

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
git add bot/estimate.mjs bot/bot.mjs test/bot-estimate.test.mjs
git commit -m "feat(smeta): сборка сметы и доставка книги XLSX и PDF"
```

---

### Задача 7: Ведомость объёмов из фото или PDF

**Файлы:**
- Создать: `extract_table.py`
- Создать: `bot/readings.mjs`
- Создать: `bot/vision.mjs`
- Создать: `test/bot-readings.test.mjs`
- Изменить: `bot/bot.mjs` — приём ведомости, подтверждение строк, подбор расценки.

**Интерфейсы:**
- Производит: `extract_table.py <путь> --json` — печатает JSON `{ rows: [{ title, volume, unit }] }`; PDF — `pymupdf.find_tables`, фото — PaddleOCR.
- Производит: `createVision({ apiKey, model, fetchImpl = fetch })` → `{ read(bytes, mime) → Array<{ title, volume, unit }> }`; запрос — `POST https://openrouter.ai/api/v1/chat/completions`, модель из `SMETA_VISION_MODEL`.
- Производит: `createReadings({ extractor, vision })` → `{ fromImage(bytes, mime), fromPdf(bytes) }`; `extractor(bytes, kind)` — подменяемый распознаватель, `vision.read` — запасной путь.
- Команды бота: фото или PDF-документ в чате → черновик строк с кнопками `y:<индекс>` (подтвердить), `e:<индекс>` (править), `d:<индекс>` (убрать); подтверждённая строка получает расценку кнопками `v:<код>`.

- [ ] **Шаг 1: Написать падающие тесты чтения ведомости**

`test/bot-readings.test.mjs`:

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

Выполнить: `node --test "test/bot-readings.test.mjs"`
Ожидается: `Cannot find module '.../bot/readings.mjs'`.

- [ ] **Шаг 3: Реализовать распознаватель ведомости**

`extract_table.py`:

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

`bot/vision.mjs`:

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

`bot/readings.mjs`:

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

Выполнить: `node --test "test/bot-readings.test.mjs"`
Ожидается: 5 тестов, `fail 0`.

- [ ] **Шаг 6: Подключить распознаватель к точке входа**

В `bot/readings.mjs` добавить `createExtractor({ root, python = 'python', run })`: файл ведомости записывается во временный каталог, `extract_table.py` запускается с `--json`, строки читаются из stdout.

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
export const createExtractor = ({ dir, python = 'python', run = spawn }) => async (bytes, kind) => {
  const dir = mkdtempSync(join(tmpdir(), 'smeta-bot-vedomost-'));
  const path = join(dir, kind === 'pdf' ? 'ведомость.pdf' : 'ведомость.png');
  writeFileSync(path, bytes);
  const result = await new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(python, [join(dir, 'extract_table.py'), path, '--json'], { cwd: dir, windowsHide: true });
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

В `bot/main.mjs` распознаватель подключается вместо заглушки:

```js
    readings: createReadings({
      extractor: createExtractor({ dir: ROOT }),
      vision: env.OPENROUTER_API_KEY ? createVision({ apiKey: env.OPENROUTER_API_KEY, model: env.SMETA_VISION_MODEL ?? 'google/gemini-2.5-flash' }) : null,
    }),
```

- [ ] **Шаг 7: Подключить ведомость к боту**

В `bot/bot.mjs` добавить параметр `readings`; в `handleUpdate` для `update.message.photo` и `update.message.document` — приём файла, разбор и черновик строк:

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
node --test "test/bot-*.test.mjs"
git add extract_table.py bot/readings.mjs bot/vision.mjs bot/bot.mjs test/bot-readings.test.mjs
git commit -m "feat(smeta): разбор ведомости объёмов из фото или PDF"
```

---

### Задача 8: Точка входа, лаунчер, документация и приёмка

**Файлы:**
- Создать: `bot/main.mjs`
- Создать: `bot/run.mjs`
- Создать: `bot/README.md`
- Создать: `TZ-smeta.bat`
- Изменить: `README.md` — раздел о боте.

**Интерфейсы:**
- Производит: `main({ env })` — читает `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_CHATS`, `SMETA_SERVER_URL`, `SMETA_VISION_MODEL`, `OPENROUTER_API_KEY`, `SMETA_STATE_PATH`, `SMETA_OUT_DIR`; при отсутствии токена или пустом белом списке бросает ошибку.

- [ ] **Шаг 1: Написать падающий тест точки входа**

`test/bot-main.test.mjs`:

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

`bot/main.mjs`:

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

const ROOT = resolve(import.meta.dirname, '..');

/** Каталог каркаса смет: скрипты сборки спецификации и книги. */
const KIT_DIR = process.env.SMETA_KIT_DIR ?? '';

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
    estimator: createEstimator({ kitDir: env.SMETA_KIT_DIR ?? KIT_DIR }),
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

`bot/run.mjs`:

```js
// Запуск бота смет из командной строки.
import { main } from './main.mjs';

await main({ env: process.env });
```

`TZ-smeta.bat` в корне репозитория — по образцу `TZ-bot.bat`: остановка прошлых экземпляров бота смет по командной строке, ожидание освобождения порта, чтение токена и белого списка из `.env.north-waterfront`, запуск `node .agents\smeta\bot\run.mjs`.

- [ ] **Шаг 4: Написать README бота и дополнить README каркаса**

`README.md` проекта: назначение, модули, переменные окружения, команды запуска, тесты, каталоги сборок.

- [ ] **Шаг 5: Прогнать все тесты и убедиться в зелени**

Выполнить: `node --test "test/bot-*.test.mjs"`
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
git add bot test extract_table.py objects.json README.md TZ-smeta.bat .env.example .gitignore
git commit -m "feat(smeta): точка входа, лаунчер и документация бота смет"
```

---

### Задача 9: Агентный канал — профиль агента и `bot/agent.mjs`

Вторая часть плана: поиск расценок делится на быстрый канал (задачи 4–5) и агентный. Агентный канал — одноразовый процесс `dsh --profile headless` с оверлеем `agent/smeta-agent.patch.yml`: агент сам делает несколько запросов к серверу смет и веб-поиску Apify и возвращает пояснение с позициями. Разведка от 12.12.2026: профиль `headless` на машине уже содержит `dsh-plugin-smeta` и `dsh-plugin-drawing5` (пользовательский слой `~/.dsh/profiles/headless`), по умолчанию не read-only; исходный запуск работает только из корня Harness; старт профиля около 70 с, вопрос с веб-поиском — 4 мин 25 с; `DEEPSEEK_API_KEY` из `Harness/.env` без баланса, поэтому маршрут — OpenRouter.

**Файлы:**
- Создать: `agent/smeta-agent.patch.yml`
- Создать: `bot/agent.mjs`
- Изменить: `bot/estimate.mjs` — `spawnProcess` принимает `env` и `input`
- Создать: `test/bot-agent.test.mjs`
- Изменить: `test/bot-estimate.test.mjs`

**Интерфейсы:**
- Производит: `spawnProcess(command, args, { cwd, timeoutMs, env, input })` — окружение процесса и текст задачи на stdin.
- Производит: `isAgentQuestion(text) → boolean` — свободный текст уходит агенту, а не быстрому поиску.
- Производит: `agentPrompt(question) → string` — задача агенту с планом работы и контрактом ответа.
- Производит: `parseAgentStream(stdout) → { final, error, askedSmeta, usage }` — разбор потока событий `--json`.
- Производит: `parseAgentAnswer(text) → { summary, positions, reference, text }`; строка позиции: `{ code, title, unit, price, volume, url, note }`.
- Производит: `createAgent({ harnessDir, patchPath, serverUrl, model, timeoutMs, run, env }) → { ask(question) }`; `ask` возвращает `{ summary, positions, reference, text, usage, warning }` и отклоняет ошибкой с понятной причиной.
- Потребляют: задача 11 (`isAgentQuestion`, `createAgent`, поле ответа), задача 12 (`createAgent`).

- [x] **Шаг 1: Написать падающие тесты запуска процесса**

В `test/bot-estimate.test.mjs` импортировать `spawnProcess` и добавить два теста:

```js
test('запуск процесса: задача уходит на stdin, окружение дополняется', async () => {
  const result = await spawnProcess(process.execPath, ['-e', "process.stdin.setEncoding('utf8');let text='';process.stdin.on('data',(chunk)=>{text+=chunk;});process.stdin.on('end',()=>{console.log(text+'|'+process.env.SMETA_PROBE);});"], {
    env: { ...process.env, SMETA_PROBE: 'да' },
    input: 'вопрос агенту',
  });
  assert.equal(result.code, 0);
  assert.equal(result.stdout.trim(), 'вопрос агенту|да');
});

test('запуск процесса: не завершившаяся команда снимается по таймауту', async () => {
  await assert.rejects(
    () => spawnProcess(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { timeoutMs: 500 }),
    /не завершилась за 500 мс/,
  );
});
```

- [x] **Шаг 2: Написать падающие тесты агента**

**Полный файл `test/bot-agent.test.mjs`:**

````
// Агентный канал поиска: маршрут вопроса, задача агенту, разбор ответа harness, таймаут и ошибки.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AGENT_MODEL, agentPrompt, createAgent, isAgentQuestion, parseAgentAnswer, parseAgentStream } from '../bot/agent.mjs';

// Каталог с видом Harness и оверлей: агент проверяет их наличие до запуска.
const harnessDouble = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'smeta-bot-agent-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'apps', 'cli', 'src'), { recursive: true });
  writeFileSync(join(dir, 'apps', 'cli', 'src', 'bin.ts'), '');
  writeFileSync(join(dir, 'smeta-agent.patch.yml'), '');
  return { harnessDir: dir, patchPath: join(dir, 'smeta-agent.patch.yml') };
};

const event = (value) => `${JSON.stringify(value)}\n`;
const finalEvent = (text, reason = { kind: 'completed' }) => event({ type: 'final', sessionId: 'session-1', reason, text });
const searchCall = (query) => event({ type: 'tool_call', callId: 'c1', tool: 'mcp__smeta__search_rascenki', input: { query } });

const CONTRACT = [
  'Кладка 100 мм — это Е8-64-1.',
  '```json',
  '{"summary": "Для кладки 100 мм подходит Е8-64-1.",',
  ' "positions": [{"code": "Е8-64-1", "title": "Кладка перегородок 100 мм", "unit": "100 м2", "price": 1241.39, "volume": null, "note": "материалы по проекту"}],',
  ' "reference": [{"title": "Кладка газоблоков", "price": "40 р./м2", "url": "https://remm.by/kladka", "note": "работа"}]}',
  '```',
].join('\n');

// Исполнитель harness: возвращает заготовленный поток событий и запоминает запуск.
const runnerDouble = (stdout, extra = {}) => {
  const runs = [];
  const run = async (command, args, options) => {
    runs.push({ command, args, options });
    return { code: 0, stdout, stderr: '', ...extra };
  };
  return { runs, run };
};

test('маршрут: широкий и рыночный вопрос уходит агенту', () => {
  assert.equal(isAgentQuestion('сколько стоит кладка из газобетона 100 мм'), true);
  assert.equal(isAgentQuestion('сколько стоит стяжка?'), true);
  assert.equal(isAgentQuestion('цены на газобетон'), true);
  assert.equal(isAgentQuestion('где купить блоки'), true);
  assert.equal(isAgentQuestion('кладка стен из газобетона в каркасном доме минск'), true);
});

test('маршрут: простой поисковый запрос остаётся быстрому каналу', () => {
  assert.equal(isAgentQuestion('устройство стяжки'), false);
  assert.equal(isAgentQuestion('кладка перегородок'), false);
  assert.equal(isAgentQuestion('расценки на стяжку'), false);
  assert.equal(isAgentQuestion('кладка блоков 125мм'), false);
  assert.equal(isAgentQuestion('кладка из газобетона 100 мм'), false);
});

test('задача: вопрос и контракт JSON уходят агенту через stdin', async (t) => {
  const { harnessDir, patchPath } = harnessDouble(t);
  const { runs, run } = runnerDouble(finalEvent(CONTRACT));
  await createAgent({ harnessDir, patchPath, run, env: { PATH: 'x' } }).ask('сколько стоит кладка?');
  const { options, args } = runs[0];
  assert.match(options.input, /сколько стоит кладка\?$/);
  assert.match(options.input, /"positions"/);
  assert.match(options.input, /mcp__smeta__search_rascenki/);
  assert.equal(options.cwd, harnessDir);
  // Адрес сервера смет — как у быстрого канала, без суффикса /mcp; модель задаёт бот.
  assert.equal(options.env.SMETA_SERVER_URL, 'http://127.0.0.1:8021');
  assert.equal(options.env.SMETA_AGENT_MODEL, AGENT_MODEL);
  assert.equal(options.env.PATH, 'x');
});

test('запуск агента: read-only профиль, оверлей и запрет подтверждений', async (t) => {
  const { harnessDir, patchPath } = harnessDouble(t);
  const { runs, run } = runnerDouble(finalEvent(CONTRACT));
  await createAgent({ harnessDir, patchPath, run }).ask('вопрос');
  const { command, args } = runs[0];
  // Агент запускается тем же Node, что и бот: harness требует Node 24.9 или новее, а node из PATH может быть старее.
  assert.equal(command, process.execPath);
  assert.deepEqual(args, [
    '--import', 'tsx/esm', 'apps/cli/src/bin.ts',
    '--profile', 'headless',
    '--patch', patchPath,
    '--json', '--permission-mode', 'read-only', '--approval-policy', 'never',
  ]);
});

test('ответ: расценки НРР и рынок разбираются из блока JSON', () => {
  const answer = parseAgentAnswer(CONTRACT);
  assert.equal(answer.summary, 'Для кладки 100 мм подходит Е8-64-1.');
  assert.equal(answer.text, '');
  assert.deepEqual(answer.positions, [{
    code: 'Е8-64-1', title: 'Кладка перегородок 100 мм', unit: '100 м2', price: '1241.39', volume: null, url: '', note: 'материалы по проекту',
  }]);
  assert.equal(answer.reference[0].url, 'https://remm.by/kladka');
  assert.equal(answer.reference[0].price, '40 р./м2');
});

test('ответ: строка рынка или без кода не становится позицией сметы', () => {
  const answer = parseAgentAnswer('```json\n{"summary": "", "positions": [{"code": "Р-1", "title": "Блок 100 мм", "source": "рынок", "price": "3,5 р./шт"}, {"title": "Без кода"}]}\n```');
  assert.deepEqual(answer.positions, []);
  assert.deepEqual(answer.reference.map((item) => item.title), ['Блок 100 мм', 'Без кода']);
});

test('ответ: объём из ответа читается числом', () => {
  const answer = parseAgentAnswer('{"positions": [{"code": "Е8-64-1", "title": "Кладка", "volume": "0,51"}, {"code": "Е8-64-2", "title": "Кладка", "volume": "abc"}]}');
  assert.equal(answer.positions[0].volume, 0.51);
  assert.equal(answer.positions[1].volume, null);
});

test('ответ: JSON с лишними запятыми разбирается', () => {
  const answer = parseAgentAnswer('```json\n{"summary": "Пояснение", "positions": [{"code": "Е8-64-1", "title": "Кладка",},],}\n```');
  assert.equal(answer.summary, 'Пояснение');
  assert.equal(answer.positions.length, 1);
});

test('ответ: без контракта показывается текст без ограждений', () => {
  const answer = parseAgentAnswer('Сначала текст.\n```json\n{не json}\n```');
  assert.equal(answer.summary, '');
  assert.deepEqual(answer.positions, []);
  assert.equal(answer.text, 'Сначала текст.\n{не json}');
});

test('поток: берётся последнее финальное событие, токены суммируются, посторонние строки пропускаются', () => {
  const stream = parseAgentStream([
    'not json\n',
    event({ type: 'status', phase: 'step_end', usage: { inputTokens: 10, outputTokens: 2, cacheReadTokens: 100 } }),
    event({ type: 'status', phase: 'step_end', usage: { inputTokens: 5, outputTokens: 1, cacheReadTokens: 7 } }),
    finalEvent('первый'),
    finalEvent('последний'),
  ].join(''));
  assert.equal(stream.final.text, 'последний');
  assert.equal(stream.error, undefined);
  assert.deepEqual(stream.usage, { inputTokens: 15, outputTokens: 3, cacheReadTokens: 107 });
});

test('агент: готовый ответ — позиции и токены', async (t) => {
  const { harnessDir, patchPath } = harnessDouble(t);
  const { run } = runnerDouble(`${searchCall('кладка')}${finalEvent(CONTRACT)}`);
  const answer = await createAgent({ harnessDir, patchPath, run }).ask('вопрос');
  assert.equal(answer.positions[0].code, 'Е8-64-1');
  assert.equal(answer.warning, '');
  assert.deepEqual(answer.usage, { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 });
});

test('агент: сервер смет недоступен — пустой ответ приходит с предупреждением', async (t) => {
  const { harnessDir, patchPath } = harnessDouble(t);
  const { run } = runnerDouble(finalEvent('Не могу обратиться к базе расценок.'));
  const answer = await createAgent({ harnessDir, patchPath, run }).ask('вопрос');
  assert.deepEqual(answer.positions, []);
  assert.match(answer.warning, /не обратился к серверу смет/);
});

test('ошибка агента: баланс ключа — понятное сообщение', async (t) => {
  const { harnessDir, patchPath } = harnessDouble(t);
  const reason = { kind: 'error', error: { message: 'Insufficient Balance (request_id: 1)', code: 'QUOTA', status: 402 } };
  const { run } = runnerDouble(finalEvent('', reason), { code: 1 });
  await assert.rejects(
    () => createAgent({ harnessDir, patchPath, run }).ask('вопрос'),
    /закончился баланс/,
  );
});

test('ошибка агента: сбой модели показывается сообщением сервера', async (t) => {
  const { harnessDir, patchPath } = harnessDouble(t);
  const { run } = runnerDouble(finalEvent('', { kind: 'error', error: { message: 'model overloaded', code: 'SERVER', status: 503 } }), { code: 1 });
  await assert.rejects(() => createAgent({ harnessDir, patchPath, run }).ask('вопрос'), /ошибка модели \(model overloaded\)/);
});

test('ошибка агента: аварийный выход harness — последняя строка диагностики', async (t) => {
  const { harnessDir, patchPath } = harnessDouble(t);
  const { run } = runnerDouble('', { code: 1, stderr: 'dsh: warning: 1 entry did not activate\ndsh: PROFILE_STARTUP: boom\n' });
  await assert.rejects(() => createAgent({ harnessDir, patchPath, run }).ask('вопрос'), /ошибка запуска \(PROFILE_STARTUP: boom\)/);
});

test('ошибка агента: harness не выдал ни одного события — подсказка про версию Node', async (t) => {
  const { harnessDir, patchPath } = harnessDouble(t);
  // Так выходит harness на Node старее 24.9: код 0 и пустой вывод.
  const { run } = runnerDouble('', { code: 0, stderr: '' });
  await assert.rejects(() => createAgent({ harnessDir, patchPath, run }).ask('вопрос'), /harness не запустился.*Node 24/);
});

test('ошибка агента: harness не найден — запуск не начинается', async (t) => {
  const { harnessDir, patchPath } = harnessDouble(t);
  const { runs, run } = runnerDouble(finalEvent(CONTRACT));
  const agent = createAgent({ harnessDir: join(harnessDir, 'нет'), patchPath, run });
  await assert.rejects(() => agent.ask('вопрос'), /не настроен.*SMETA_HARNESS_DIR/);
  const agentWithoutPatch = createAgent({ harnessDir, patchPath: join(harnessDir, 'нет.yml'), run });
  await assert.rejects(() => agentWithoutPatch.ask('вопрос'), /не настроен.*оверлей/);
  assert.equal(runs.length, 0);
});

test('ошибка агента: таймаут и незапущенный процесс — понятные сообщения', async (t) => {
  const { harnessDir, patchPath } = harnessDouble(t);
  const slow = async () => { throw new Error('команда node не завершилась за 600000 мс'); };
  await assert.rejects(() => createAgent({ harnessDir, patchPath, run: slow }).ask('вопрос'), /не успел ответить за 600 с/);
  const lost = async () => { throw new Error('spawn node ENOENT'); };
  await assert.rejects(() => createAgent({ harnessDir, patchPath, run: lost }).ask('вопрос'), /не запущен: spawn node ENOENT/);
});
````

- [x] **Шаг 3: Запустить тесты и убедиться, что они падают**

Запуск в `C:\Users\Lenovo\Desktop\SOFT_4\Smeta_bot`:

```sh
node --test test/bot-agent.test.mjs test/bot-estimate.test.mjs
```

Ожидаемо: FAIL — `bot/agent.mjs` не найден, `spawnProcess` игнорирует `env` и `input`.

- [x] **Шаг 4: Написать профиль агента**

**Полный файл `agent/smeta-agent.patch.yml`:**

````
# Профиль агента поиска расценок: оверлей поверх профиля headless.
# Запуск (из корня Harness, задача читается из stdin):
#   node --import tsx/esm apps/cli/src/bin.ts --profile headless --patch <этот файл> \
#     --json --permission-mode read-only --approval-policy never
# Агент работает от имени чата Telegram: только чтение, только сервер смет и Apify.
# Строка без insert: заменяет строку бандла целиком (вторая строка с тем же serverName
# откатила бы все инструменты агента). Состав проверяется без запуска модели:
#   node --import tsx/esm apps/cli/src/bin.ts --profile headless --patch <этот файл> --dump-config

# --- чужие MCP-соединения ---
- id: drawing5-mcp
  disabled: true
- id: drawing5-skill
  disabled: true

# --- справочник плагина смет ждёт веб-сервер, которого в headless нет ---
- id: smeta-skill
  disabled: true

# --- команды, файлы, веб harness и прочее, чем агент не пользуется ---
# На Windows песочница частичная, поэтому инструменты выключены, а не оставлены режиму read-only.
- id: tool-pwsh
  disabled: true
- id: tool-fs
  disabled: true
- id: tool-fs-search
  disabled: true
- id: tool-working-directory
  disabled: true
- id: tool-skill
  disabled: true
- id: tool-web
  disabled: true
- id: tool-jobs
  disabled: true
- id: tool-todo
  disabled: true
- id: tool-goal
  disabled: true
- id: tool-agent-team
  disabled: true
- id: tool-subagent
  disabled: true
- id: tool-subagent-fork
  disabled: true
- id: tool-subagent-control
  disabled: true
- id: tool-workflow
  disabled: true
- id: tool-office
  disabled: true
- id: present
  disabled: true
- id: office-kit
  disabled: true
- id: skill-office
  disabled: true
- id: user-questions
  disabled: true

# --- лишние промпты и лишний вызов модели ---
- id: agent-instructions
  disabled: true
- id: session-title-llm
  disabled: true

# --- маршрут модели: OpenRouter; модель задаёт бот переменной SMETA_AGENT_MODEL.
# DEEPSEEK_API_KEY из Harness/.env баланса не несёт.
- id: llm-pi-ai
  name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      openrouter:
        apiKeyEnv: OPENROUTER_API_KEY
- id: agent-default-model
  name: '@deepseek-ai/dsh-agent-default-model'
  config:
    provider: openrouter
    model: !!js process.env.SMETA_AGENT_MODEL ?? 'deepseek/deepseek-v4.1-flash'

# --- сервер смет: адрес передаёт бот (в Harness/.env может быть другой), старт ограничен по времени ---
- id: smeta-mcp
  name: '@deepseek-ai/dsh-mcp-client'
  config:
    serverName: smeta
    transport: streamable-http
    url: !!js (process.env.SMETA_SERVER_URL ?? "http://127.0.0.1:8021") + "/mcp"
    toolCallTimeoutMs: 120000
    startupTimeoutMs: 20000

# --- Apify: только поиск и чтение страниц. Набор по умолчанию даёт call-actor —
# запуск любых актёров за счёт аккаунта, поэтому инструменты перечислены явно.
# Токен приходит из переменной окружения APIFY_TOKEN и в оверлей не входит.
- insert:
    - id: apify-mcp
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: apify
        transport: streamable-http
        url: 'https://mcp.apify.com?tools=apify/web-search,apify/web-fetch'
        headers:
          Authorization: !!js '`Bearer ${process.env.APIFY_TOKEN ?? ""}`'
        toolCallTimeoutMs: 60000
        startupTimeoutMs: 20000
````

- [x] **Шаг 5: Расширить `spawnProcess`**

В `bot/estimate.mjs` заменить сигнатуру и строку запуска:

```js
/**
 * Запуск команды: код возврата, stdout и stderr.
 * @param {string} command исполняемая программа.
 * @param {string[]} args аргументы.
 * @param {{cwd?: string, timeoutMs?: number, env?: object, input?: string}} options рабочий каталог, предел времени, окружение и текст на stdin.
 * @returns {Promise<{code: number, stdout: string, stderr: string}>} результат запуска.
 */
export const spawnProcess = (command, args, { cwd, timeoutMs = 300000, env, input } = {}) => new Promise((resolvePromise, rejectPromise) => {
  const child = spawn(command, args, { cwd, windowsHide: true, ...(env ? { env } : {}) });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  // Задача на stdin: процесс может закончиться, не дочитав её, — ошибка канала сбоем не считается.
  child.stdin.on('error', () => {});
  if (input !== undefined) child.stdin.end(input);
```

Остальное тело `spawnProcess` без изменений.

- [x] **Шаг 6: Написать `bot/agent.mjs`**

**Полный файл `bot/agent.mjs`:**

````
// Агентный канал поиска: harness-агент (dsh headless) сам делает несколько запросов к серверу смет
// и в веб через Apify и возвращает пояснение с позициями. Профиль агента — agent/smeta-agent.patch.yml.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnProcess } from './estimate.mjs';

/** Предел времени на один вопрос агенту, мс: замер — 4,5 минуты на вопрос с веб-поиском. */
export const AGENT_TIMEOUT_MS = 600000;

/** Модель агента по умолчанию: маршрут OpenRouter, ключ OPENROUTER_API_KEY. */
export const AGENT_MODEL = 'deepseek/deepseek-v4.1-flash';

/** Начала слов, отличающие широкий или рыночный вопрос от простого поискового запроса. */
const AGENT_WORDS = [
  'скольк', 'наскольк', 'стоит', 'стоимост', 'почем', 'дорог', 'дешев', 'цена', 'цены', 'цену', 'цене', 'цено',
  'рынок', 'рыночн', 'купи', 'поставщик', 'производител', 'сравн', 'отличи', 'посоветуй', 'подскажи', 'вариант',
  'подбер', 'подходит', 'где', 'как', 'чем', 'лучше', 'лучш',
];

/**
 * Свободный текст — широкий или рыночный вопрос: такой уходит агенту, а не быстрому поиску.
 * @param {string} text сообщение.
 * @returns {boolean} true, если вопрос агенту.
 */
export const isAgentQuestion = (text) => {
  const source = String(text).trim();
  if (source.includes('?')) return true;
  const words = source.toLowerCase().replaceAll('ё', 'е').split(/[^a-zа-я0-9]+/).filter(Boolean);
  return words.length > 5 || words.some((word) => AGENT_WORDS.some((start) => word.startsWith(start)));
};

/**
 * Задача агенту: план работы и контракт ответа.
 * @param {string} question вопрос пользователя.
 * @returns {string} текст задачи.
 */
export const agentPrompt = (question) => [
  'Ты — помощник сметчика. Ответь на вопрос, используя только инструменты mcp__smeta__* (база расценок НРР на сервере смет) и mcp__apify__* (поиск и чтение страниц в интернете).',
  'План: 1) сделай 2–4 разных запроса к mcp__smeta__search_rascenki (синонимы, разная формулировка); 2) при необходимости сделай 1–2 запроса в интернет для рыночных цен; 3) сверь лучших кандидатов через mcp__smeta__get_rascenka.',
  'Не выдумывай коды расценок: приводи только коды, которые вернул сервер смет.',
  'Пиши по-русски и кратко: перед JSON не больше двух предложений.',
  'Заверши ответ одним блоком JSON в Markdown-ограждении ```json строго такого вида:',
  '{',
  '  "summary": "пояснение в 1–3 предложения",',
  '  "positions": [',
  '    {"code": "Е8-63-1", "title": "наименование", "unit": "м3", "price": 123.45, "volume": null, "note": ""}',
  '  ],',
  '  "reference": [',
  '    {"title": "наименование", "price": "1 200 р./м3", "url": "https://...", "note": ""}',
  '  ]',
  '}',
  'positions — расценки из базы: code, title, unit и price строго из ответа сервера смет; volume — объём в единицах расценки, если он задан в вопросе, иначе null.',
  'reference — цены рынка: в positions их не ставить.',
  'Если ничего не найдено — пустые массивы.',
  '',
  `Вопрос: ${question}`,
].join('\n');

/**
 * Разбор потока событий `--json` harness: посторонние строки пропускаются.
 * @param {string} stdout вывод harness.
 * @returns {{final?: object, error?: object, askedSmeta: boolean, started: boolean, usage: object}} последнее финальное событие, ошибка запуска, обращение к серверу смет, факт старта harness и сумма токенов.
 */
export const parseAgentStream = (stdout) => {
  const events = String(stdout).split(/\r?\n/).flatMap((line) => {
    try {
      const event = JSON.parse(line);
      return event && typeof event === 'object' ? [event] : [];
    } catch {
      return [];
    }
  });
  const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
  for (const event of events) {
    if (event.type !== 'status' || event.phase !== 'step_end' || !event.usage) continue;
    usage.inputTokens += Number(event.usage.inputTokens ?? 0);
    usage.outputTokens += Number(event.usage.outputTokens ?? 0);
    usage.cacheReadTokens += Number(event.usage.cacheReadTokens ?? 0);
  }
  return {
    final: events.findLast((event) => event.type === 'final'),
    error: events.findLast((event) => event.type === 'error'),
    askedSmeta: events.some((event) => event.type === 'tool_call' && String(event.tool ?? '').startsWith('mcp__smeta__')),
    started: events.some((event) => event.type === 'session'),
    usage,
  };
};

/** Текст поля: строка или число без краевых пробелов, иначе пустая строка. */
const text = (value) => (typeof value === 'string' || typeof value === 'number') && String(value).trim() ? String(value).trim() : '';

/** Положительное число: «0,51» → 0.51; всё остальное — null. */
const positive = (value) => {
  const number = Number(String(value ?? '').trim().replace(',', '.'));
  return Number.isFinite(number) && number > 0 ? number : null;
};

/** JSON контракта: последний блок ```json … ```; без блока — текст от первой «{» до последней «}». */
const contractOf = (source) => {
  const blocks = [...source.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)];
  const body = blocks.at(-1)?.[1] ?? source.slice(source.indexOf('{'), source.lastIndexOf('}') + 1);
  for (const candidate of [body, body.replace(/,\s*([}\]])/g, '$1')]) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Вторая попытка — с убранными лишними запятыми.
    }
  }
  return undefined;
};

const rowOf = (item) => {
  const source = typeof item === 'string' ? { title: item } : (item ?? {});
  const url = text(source.url);
  return {
    code: text(source.code),
    title: text(source.title),
    unit: text(source.unit),
    price: source.price === null || source.price === undefined ? '' : text(source.price),
    volume: positive(source.volume),
    // Ссылкой считается только http(s)-адрес; кавычка не должна разорвать атрибут HTML.
    url: /^https?:\/\//i.test(url) ? url.replace(/"/g, '%22') : '',
    note: text(source.note),
  };
};

/** Источник строки — рынок, а не база НРР. */
const isMarket = (item) => /^(?:рынок|market|web|интернет)$/i.test(text(item?.source));

/**
 * Разбор ответа агента: пояснение, расценки НРР и цены рынка «справочно».
 * Строка без кода или с источником «рынок» в `positions` уходит в справочный блок: в смету по НРР она не попадает.
 * @param {string} source последний ответ агента.
 * @returns {{summary: string, positions: object[], reference: object[], text: string}} ответ по контракту; `text` — ответ без контракта, без Markdown-ограждений.
 */
export const parseAgentAnswer = (source) => {
  const document = contractOf(source);
  const shaped = document && typeof document === 'object'
    && (text(document.summary) || Array.isArray(document.positions) || Array.isArray(document.reference));
  const rows = (list) => (Array.isArray(list) ? list : []);
  const positions = [];
  const reference = rows(document?.reference).map(rowOf);
  for (const item of rows(document?.positions)) {
    const row = rowOf(item);
    if (row.code && !isMarket(item)) positions.push(row);
    else reference.push(row);
  }
  return {
    summary: shaped ? text(document.summary) : '',
    positions,
    reference: reference.filter((row) => row.title),
    text: shaped ? '' : String(source ?? '').replace(/```(?:json)?/g, '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean).join('\n'),
  };
};

/** Последняя непустая строка текста без префикса диагностики harness. */
const lastDiagnostic = (source) => (String(source ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean).at(-1) ?? '').replace(/^dsh: /, '');

/**
 * Сбой агента одной фразой — продолжение «Агент не ответил — …».
 * @param {object} stream разбор потока событий.
 * @param {{stderr: string}} result результат запуска.
 * @returns {string} причина сбоя.
 */
const describeFailure = ({ final, error, started }, result) => {
  const failure = final?.reason?.error;
  if (failure?.code === 'QUOTA' || failure?.status === 402) return 'у ключа модели закончился баланс — пополните счёт OpenRouter';
  if (failure?.message) return `ошибка модели (${String(failure.message).trim()})`;
  const diagnostic = error?.message ?? lastDiagnostic(result?.stderr);
  if (diagnostic) return `ошибка запуска (${String(diagnostic).trim().replace(/^dsh: /, '')})`;
  // Ни одного события с пустым выводом даёт harness на Node старее 24.9: он молча выходит с кодом 0.
  return started ? 'пустой ответ' : `harness не запустился — пустой вывод; нужен Node 24.9 или новее, бот работает на ${process.versions.node}`;
};

/**
 * Агентный канал: запуск harness-процесса, разбор ответа и понятные ошибки.
 * Процессу передаются `--permission-mode read-only --approval-policy never`; инструменты ограничивает оверлей.
 * @param {{harnessDir: string, patchPath: string, serverUrl?: string, model?: string, timeoutMs?: number, run?: Function, env?: object}} options каталог Harness, оверлей, адрес сервера смет без `/mcp` и подменяемый исполнитель.
 * @returns {{ask: Function}} вопрос агенту; ошибка отклоняется фразой-причиной — продолжением «Агент не ответил: …».
 */
export const createAgent = ({ harnessDir, patchPath, serverUrl = 'http://127.0.0.1:8021', model = AGENT_MODEL, timeoutMs = AGENT_TIMEOUT_MS, run = spawnProcess, env = process.env }) => ({
  async ask(question) {
    // Исходный запуск dsh работает только из корня репозитория Harness.
    if (!existsSync(join(harnessDir, 'apps', 'cli', 'src', 'bin.ts'))) throw new Error(`не настроен: каталог Harness не найден: ${harnessDir} — задайте SMETA_HARNESS_DIR`);
    if (!existsSync(patchPath)) throw new Error(`не настроен: оверлей агента не найден: ${patchPath}`);
    let result;
    try {
      // Тем же Node, что и бот: harness требует Node 24.9 или новее, а node из PATH может быть старее.
      result = await run(process.execPath, [
        '--import', 'tsx/esm', 'apps/cli/src/bin.ts',
        '--profile', 'headless',
        '--patch', resolve(patchPath),
        '--json', '--permission-mode', 'read-only', '--approval-policy', 'never',
      ], {
        cwd: harnessDir,
        timeoutMs,
        // Адрес сервера смет — тот же, что у быстрого канала: Harness/.env может указывать на другой.
        env: { ...env, SMETA_SERVER_URL: serverUrl.replace(/\/mcp\/?$/, ''), SMETA_AGENT_MODEL: model },
        input: agentPrompt(question),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(reason.includes('не завершилась')
        ? `не успел ответить за ${Math.round(timeoutMs / 1000)} с`
        : `не запущен: ${reason}`);
    }
    const stream = parseAgentStream(result.stdout);
    if (stream.final?.reason?.kind !== 'completed') throw new Error(describeFailure(stream, result));
    const answer = parseAgentAnswer(stream.final.text);
    // Без обращения к серверу смет пустой ответ не значит, что расценок нет.
    const warning = !stream.askedSmeta && !answer.positions.length
      ? 'Агент не обратился к серверу смет — проверьте, что тот запущен.'
      : '';
    return { ...answer, usage: stream.usage, warning };
  },
});
````

- [x] **Шаг 7: Запустить тесты и убедиться, что они проходят**

```sh
node --test test/bot-agent.test.mjs test/bot-estimate.test.mjs
node --test "test/bot-*.test.mjs"
```

Ожидаемо: PASS, все тесты зелёные.

- [x] **Шаг 8: Проверить профиль агента без запуска модели**

```sh
cd "C:\Users\Lenovo\Desktop\проект SOFT_2\Models FIN\Harness"
node --import tsx/esm apps/cli/src/bin.ts --profile headless --patch "C:\Users\Lenovo\Desktop\SOFT_4\Smeta_bot\agent\smeta-agent.patch.yml" --dump-config
```

Ожидаемо: код выхода 0; строки `drawing5-mcp`, `tool-pwsh`, `smeta-skill` помечены `disabled: true`; строка `apify-mcp` добавлена.

Проверено 12.12.2026: код выхода 0, stderr пуст — все строки оверлея нашли свои строки бандла; 110 строк профиля, 31 выключена, `smeta-skill` среди них; `smeta-mcp` заменён одной строкой, `apify-mcp` добавлен.

- [x] **Шаг 9: Закоммитить**

```sh
git add agent bot/agent.mjs bot/estimate.mjs test/bot-agent.test.mjs test/bot-estimate.test.mjs
git commit -m "feat: агентный канал поиска — профиль агента и запуск harness"
```

---

### Задача 10: Разметка ответа агента и кнопка меню

**Файлы:**
- Изменить: `bot/format.mjs` — функция `agentAnswer`
- Изменить: `bot/keyboard.mjs` — `mainKeyboard` с кнопкой «🧠 Спросить агента»
- Изменить: `test/bot-format.test.mjs`
- Изменить: `test/bot-keyboard.test.mjs`
- Изменить: `test/bot-run.test.mjs` — ожидание меню на шесть кнопок

**Интерфейсы:**
- Производит: `agentAnswer(answer) → string` в HTML Telegram, не длиннее 3800 знаков; текст агента экранируется, ссылкой становится только http(s)-адрес; `answer` — результат `ask` из задачи 9 (`summary`, `text`, `positions`, `reference`, `warning`).
- Потребляет: задача 11.

- [x] **Шаг 1: Написать падающие тесты разметки**

В `test/bot-format.test.mjs` дополнить импорт (`agentAnswer`) и добавить тесты:

```js
test('агент: пояснение, расценки НРР и рынок справочно', () => {
  const html = spaces(agentAnswer({
    summary: 'Подходит Е8-64-1.',
    positions: [{ code: 'Е8-64-1', title: 'Кладка перегородок 100 мм', unit: '100 м2', volume: 0.51, note: 'материалы по проекту' }],
    // Цена агента уже называет единицу: строка рынка не повторяет её полем unit.
    reference: [{ title: 'Кладка газоблоков', price: '40 р./м2', unit: 'м2', url: 'https://remm.by/kladka', note: 'работа' }],
  }));
  assert.match(html, /<b>🧠 Ответ агента<\/b>/);
  assert.match(html, /Подходит Е8-64-1\./);
  assert.match(html, /<b>Е8-64-1<\/b> · Кладка перегородок 100 мм · 100 м2 · объём по вопросу ≈ 0,51 100 м2 — материалы по проекту/);
  assert.match(html, /<b>Справочно: рынок<\/b>/);
  assert.match(html, /<a href="https:\/\/remm.by\/kladka">Кладка газоблоков<\/a> — 40 р\.\/м2 \(работа\)/);
  assert.doesNotMatch(html, /м2 м2/);
});

test('агент: экранирование, ссылка только для http(s)-адреса', () => {
  const html = agentAnswer({ summary: '<b>жирный</b>', positions: [], reference: [{ title: '<i>блок</i>', url: 'javascript:alert(1)' }] });
  assert.match(html, /&lt;b&gt;жирный&lt;\/b&gt;/);
  assert.match(html, /&lt;i&gt;блок&lt;\/i&gt;/);
  assert.doesNotMatch(html, /<a href/);
});

test('агент: ответ без контракта показывается текстом', () => {
  assert.match(spaces(agentAnswer({ summary: '', text: 'Просто ответ без JSON', positions: [], reference: [] })), /Просто ответ без JSON/);
});

test('агент: пустой ответ — подсказка', () => {
  assert.match(agentAnswer({ summary: '', positions: [], reference: [] }), /Ничего не найдено/);
});

test('агент: предупреждение показывается с пояснением', () => {
  const html = agentAnswer({ summary: 'Не могу обратиться к базе.', positions: [], reference: [], warning: 'Агент не обратился к серверу смет — проверьте, что тот запущен.' });
  assert.match(html, /Не могу обратиться к базе\./);
  assert.match(html, /не обратился к серверу смет/);
});

test('агент: длинный ответ укладывается в предел Telegram', () => {
  const html = agentAnswer({
    summary: 'а'.repeat(5000),
    positions: Array.from({ length: 30 }, (_, index) => ({ code: `Е8-64-${index}`, title: 'Кладка перегородок из блоков ячеистого бетона на клею однослойных толщиной 100 мм в каркасных зданиях', unit: '100 м2', note: 'n'.repeat(400) })),
    reference: Array.from({ length: 40 }, (_, index) => ({ title: `Строка рынка ${index}`, price: '40 р./м2', url: 'https://example.com/x', note: 'r'.repeat(300) })),
  });
  assert.ok(html.length <= 3800);
  assert.match(html, /<b>🧠 Ответ агента<\/b>/);
  assert.doesNotMatch(html, /Строка рынка 39/);
});
```

- [x] **Шаг 2: Написать падающий тест клавиатуры**

В `test/bot-keyboard.test.mjs` заменить тест меню:

```js
test('меню: постоянная клавиатура с шестью действиями', () => {
  const keyboard = mainKeyboard();
  assert.deepEqual(keyboard.keyboard.flat().map((button) => button.text), ['🏢 Объект', '📋 Позиции', '🔍 Поиск', '🧠 Спросить агента', '🧮 Собрать смету', '📂 Сметы']);
  assert.equal(keyboard.is_persistent, true);
});
```

В `test/bot-run.test.mjs` заменить ожидание в тесте «меню: /start присылает постоянную клавиатуру» на шесть кнопок — «🧠 Спросить агента» после «🔍 Поиск»: так коммит задачи остаётся зелёным.

- [x] **Шаг 3: Запустить тесты и убедиться, что они падают**

```sh
node --test test/bot-format.test.mjs test/bot-keyboard.test.mjs test/bot-run.test.mjs
```

Ожидаемо: FAIL — `agentAnswer` не экспортируется, тесты меню ждут шесть кнопок.

- [x] **Шаг 4: Написать разметку ответа**

Добавить в конец `bot/format.mjs`:

```js
/** Предел ответа агента в знаках: с запасом на разметку до лимита Telegram в 4096. */
const AGENT_LIMIT = 3800;

/** Текст не длиннее предела: лишнее заменяется многоточием. */
const clip = (value, max) => {
  const source = String(value ?? '').trim();
  return source.length > max ? `${source.slice(0, max - 1).trimEnd()}…` : source;
};

/** Строка рынка: ссылкой становится только http(s)-адрес; цену агент называет вместе с единицей. */
const marketLine = (item) => {
  const url = /^https?:\/\//i.test(item.url ?? '') ? item.url : '';
  return [
    '- ',
    url ? `<a href="${escapeHtml(url)}">${escapeHtml(clip(item.title, 160))}</a>` : escapeHtml(clip(item.title, 160)),
    item.price ? ` — ${escapeHtml(clip(item.price, 80))}` : '',
    item.note ? ` (${escapeHtml(clip(item.note, 160))})` : '',
  ].join('');
};

/**
 * Ответ агента: пояснение, расценки НРР и цены рынка «справочно».
 * Объём в строке расценки — подсказка из вопроса: в смету позиция попадает только после ввода объёма пользователем.
 * @param {{summary?: string, text?: string, positions?: Array<{code: string, title: string, unit?: string, volume?: number|null, note?: string}>, reference?: Array<{title: string, price?: string, url?: string, note?: string}>, warning?: string}} answer разбор ответа агента.
 * @returns {string} текст в HTML Telegram.
 */
export const agentAnswer = (answer) => {
  // Текст агента — внешние данные: экранируется до обрезки, чтобы ограждение не разрослось за предел.
  const head = clip(escapeHtml(answer.summary || answer.text || ''), 1200);
  const positions = (answer.positions ?? []).slice(0, 15).map((item) => [
    `- <b>${escapeHtml(item.code)}</b>`,
    item.title ? ` · ${escapeHtml(clip(item.title, 200))}` : '',
    item.unit ? ` · ${escapeHtml(clip(item.unit, 20))}` : '',
    item.volume ? ` · объём по вопросу ≈ ${number(item.volume)} ${escapeHtml(clip(item.unit, 20) || 'ед.')}` : '',
    item.note ? ` — ${escapeHtml(clip(item.note, 200))}` : '',
  ].join(''));
  const lines = [
    '<b>🧠 Ответ агента</b>',
    ...(head ? ['', head] : []),
    ...(answer.warning ? ['', escapeHtml(answer.warning)] : []),
    ...(positions.length ? ['', '<b>Расценки НРР</b> — нажмите код, чтобы добавить в смету:', ...positions] : []),
    ...(answer.reference?.length ? ['', '<b>Справочно: рынок</b> (в смету по НРР не входит):', ...answer.reference.slice(0, 10).map(marketLine)] : []),
  ];
  if (lines.length === 1) lines.push('', 'Ничего не найдено: уточните вопрос или добавьте позицию кодом — «Е8-63-1=50,92».');
  // Длинный ответ обрезается с конца: сначала строки рынка, затем лишние расценки; заголовок и пояснение остаются.
  let text = lines.join('\n');
  for (let index = lines.length - 1; text.length > AGENT_LIMIT && index > 2; index -= 1) {
    lines.splice(index, 1);
    text = lines.join('\n');
  }
  return text;
};
```

- [x] **Шаг 5: Добавить кнопку в меню**

Заменить `mainKeyboard` в `bot/keyboard.mjs`:

```js
/**
 * Постоянная клавиатура внизу чата: объект, позиции, поиск, агент, сборка и сохранённые сметы.
 * @returns {object} клавиатура.
 */
export const mainKeyboard = () => ({
  keyboard: [
    [{ text: '🏢 Объект' }, { text: '📋 Позиции' }],
    [{ text: '🔍 Поиск' }, { text: '🧠 Спросить агента' }],
    [{ text: '🧮 Собрать смету' }, { text: '📂 Сметы' }],
  ],
  resize_keyboard: true,
  is_persistent: true,
});
```

- [x] **Шаг 6: Запустить тесты и убедиться, что они проходят**

```sh
node --test test/bot-format.test.mjs test/bot-keyboard.test.mjs
node --test "test/bot-*.test.mjs"
```

Ожидаемо: все тесты PASS.

- [x] **Шаг 7: Закоммитить**

```sh
git add bot/format.mjs bot/keyboard.mjs test/bot-format.test.mjs test/bot-keyboard.test.mjs test/bot-run.test.mjs
git commit -m "feat: показ ответа агента и кнопка «Спросить агента» в меню"
```

---

### Задача 11: Маршрутизация и фоновый запуск агента

**Файлы:**
- Изменить: `bot/bot.mjs`
- Изменить: `test/bot-run.test.mjs`

**Интерфейсы:**
- Потребляет: `isAgentQuestion` (задача 9), `createAgent` (задача 9), `agentAnswer` (задача 10).
- Производит: `createBot({ …, agent }) → { handleUpdate, pending }`; `pending()` выполняется, когда все запуски агента завершены.
- Состояние чата дополняется `pendingAgent: boolean` — режим кнопки на одно сообщение.

- [x] **Шаг 1: Написать падающие тесты маршрутизации**

В `test/bot-run.test.mjs` заменить `startBot` и добавить тесты. Подделка агента и новый `startBot`:

```js
// Ответ агента по контракту: harness, Apify и модель в тестах не запускаются.
const ANSWER = {
  summary: 'Для кладки 100 мм подходит Е8-64-1.',
  positions: [{ code: 'Е8-64-1', title: 'Кладка перегородок 100 мм', unit: '100 м2', volume: null, note: 'материалы по проекту' }],
  reference: [{ title: 'Кладка газоблоков', price: '40 р./м2', unit: 'м2', url: 'https://remm.by/kladka', note: 'работа' }],
  text: '',
  usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0 },
  warning: '',
};

const startBot = (t, { saved = [], build, rows = [], search, ask, agentEnabled = true } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'smeta-bot-run-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const telegram = telegramDouble();
  const sessions = createSessions({ path: join(dir, 'state.json') });
  const estimator = estimatorDouble(saved);
  if (build) estimator.build = build;
  const mcp = mcpDouble();
  if (search) mcp.search = search;
  const agent = { ask: async () => structuredClone(ANSWER) };
  if (ask) agent.ask = ask;
  const bot = createBot({
    telegram,
    mcp,
    objects: OBJECTS,
    sessions,
    allowedChats: ['42', '43'],
    estimator,
    outDirRoot: join(dir, 'out'),
    readings: readingsDouble(rows),
    ...(agentEnabled ? { agent } : {}),
  });
  return { bot, telegram, sessions, dir };
};
```

Тест меню уже заменён в задаче 10. Добавить:

```js
test('агент: вопрос свободным текстом уходит агенту, а не быстрому поиску', async (t) => {
  const { bot, telegram } = startBot(t, { search: async () => { assert.fail('вопрос ушёл быстрому поиску'); } });
  await say(bot, 'сколько стоит кладка из газобетона 100 мм');
  assert.match(telegram.sent[0].text, /Агент думает/);
  await bot.pending();
  const last = telegram.sent.at(-1);
  assert.match(last.text, /Е8-64-1/);
  assert.match(last.text, /Справочно/);
  assert.deepEqual(last.replyMarkup.inline_keyboard.flat().map((button) => button.callback_data), ['v:Е8-64-1']);
});

test('агент: расценка из ответа добавляется в смету через ввод объёма', async (t) => {
  const { bot, telegram, sessions } = startBot(t);
  await say(bot, 'сколько стоит кладка из газобетона 100 мм');
  await bot.pending();
  await press(bot, 'v:Е8-64-1');
  assert.match(telegram.sent.at(-1).text, /объём/i);
  await say(bot, '0,5');
  assert.equal(sessions.get(42).positions[0].code, 'Е8-64-1');
  assert.equal(sessions.get(42).positions[0].volume, 0.5);
});

test('агент: кнопка «🧠 Спросить агента» ждёт вопрос одним сообщением', async (t) => {
  const asked = [];
  const { bot, telegram } = startBot(t, {
    search: async () => { assert.fail('вопрос ушёл быстрому поиску'); },
    ask: async (question) => { asked.push(question); return structuredClone(ANSWER); },
  });
  await say(bot, '🧠 Спросить агента');
  assert.match(telegram.sent.at(-1).text, /Напишите вопрос/);
  assert.deepEqual(asked, []);
  await say(bot, 'кладка перегородок');
  await bot.pending();
  assert.deepEqual(asked, ['кладка перегородок']);
});

test('агент: режим кнопки снимается следующей командой', async (t) => {
  const asked = [];
  const { bot, telegram, sessions } = startBot(t, { ask: async (question) => { asked.push(question); } });
  await say(bot, '🧠 Спросить агента');
  await say(bot, '/поиск кладка перегородок');
  assert.match(telegram.sent.at(-1).text, /Найдено: 1/);
  assert.deepEqual(asked, []);
  assert.equal(sessions.get(42).pendingAgent, false);
});

test('агент: занятый чат не запускает второй вопрос, другие чаты работают', async (t) => {
  let release;
  let calls = 0;
  const { bot, telegram } = startBot(t, {
    ask: () => { calls += 1; return new Promise((resolve) => { release = resolve; }); },
  });
  await say(bot, 'сколько стоит кладка из газобетона 100 мм');
  await say(bot, 'сколько стоит стяжка?');
  assert.equal(calls, 1);
  assert.match(telegram.sent.at(-1).text, /ещё отвечает/);
  await bot.handleUpdate({ update_id: 4, message: { chat: { id: 43 }, text: '/start' } });
  assert.equal(telegram.sent.at(-1).text, 'Сметы', 'другой чат заблокирован');
  release(structuredClone(ANSWER));
  await bot.pending();
  assert.match(telegram.sent.at(-1).text, /Е8-64-1/);
  await say(bot, 'сколько стоит стяжка?');
  assert.equal(calls, 2);
  release(structuredClone(ANSWER));
  await bot.pending();
});

test('агент: сбой агента — понятное сообщение, позиции сохранены', async (t) => {
  const { bot, telegram, sessions } = startBot(t, { ask: async () => { throw new Error('у ключа модели закончился баланс — пополните счёт OpenRouter'); } });
  await say(bot, 'Е8-63-1=50,92');
  await say(bot, 'сколько стоит кладка из газобетона 100 мм');
  await bot.pending();
  assert.match(telegram.sent.at(-1).text, /баланс/);
  assert.equal(sessions.get(42).positions.length, 1);
});

test('агент: без настроенного канала — сообщение о настройке', async (t) => {
  const { bot, telegram } = startBot(t, { agentEnabled: false });
  await say(bot, 'сколько стоит кладка из газобетона 100 мм');
  assert.match(telegram.sent.at(-1).text, /не настроен.*SMETA_HARNESS_DIR/s);
});

test('маршрут: простой текст ищется быстрым каналом', async (t) => {
  const asked = [];
  const { bot, telegram } = startBot(t, { ask: async (question) => { asked.push(question); } });
  await say(bot, 'устройство стяжки');
  assert.match(telegram.sent.at(-1).text, /Найдено: 1/);
  assert.deepEqual(asked, []);
});

test('маршрут: пустой быстрый поиск передаёт вопрос агенту', async (t) => {
  const asked = [];
  const { bot, telegram } = startBot(t, {
    search: async () => [],
    ask: async (question) => { asked.push(question); return structuredClone(ANSWER); },
  });
  await say(bot, '/поиск кладка из газобетона');
  assert.match(telegram.sent[0].text, /ничего не нашёл.*Агент думает/s);
  await bot.pending();
  assert.deepEqual(asked, ['кладка из газобетона']);
});

test('маршрут: код с неверным объёмом — подсказка без поиска и агента', async (t) => {
  const asked = [];
  const { bot, telegram, sessions } = startBot(t, {
    search: async () => { assert.fail('поиск для неверного объёма'); },
    ask: async (question) => { asked.push(question); },
  });
  await say(bot, 'Е8-63-1=abc');
  assert.match(telegram.sent.at(-1).text, /объём/i);
  assert.equal(sessions.get(42).positions.length, 0);
  assert.deepEqual(asked, []);
});
```

- [x] **Шаг 2: Запустить тесты и убедиться, что они падают**

```sh
node --test test/bot-run.test.mjs
```

Ожидаемо: FAIL — `bot.pending` не функция, вопрос свободным текстом получает подсказку вместо запуска агента.

- [x] **Шаг 3: Добавить маршрутизацию в `bot/bot.mjs`**

Импорт:

```js
import { agentAnswer, estimateSummary, number, positionCard } from './format.mjs';
import { isAgentQuestion } from './agent.mjs';
```

После `parsePositionToken`:

```js
/** Ответ на текст, который не является ни командой, ни запросом поиска. */
const HINT = 'Не понимаю команду. Позиция добавляется кодом расценки с объёмом: «Е8-63-1=50,92». Расценку ищут командой «/поиск кладка перегородок», а широкий вопрос задают агенту кнопкой «🧠 Спросить агента».';

/**
 * Похоже на позицию «КОД=ОБЪЁМ», но объём не разбирается: «Е8-63-1=abc».
 * @param {string} text текст сообщения.
 * @returns {boolean} true, если слева от «=» код с цифрой.
 */
const looksLikePosition = (text) => {
  const [code] = String(text).split('=', 2);
  return /=/.test(text) && /^[0-9A-Za-zА-Яа-яЁё.-]*\d[0-9A-Za-zА-Яа-яЁё.-]*$/.test(code.trim());
};
```

Сигнатура `createBot` и состояние фоновых запусков:

```js
/**
 * Бот смет: состояние чатов, навигация, позиции и доставка.
 * @param {{telegram: object, mcp: object, objects: object, sessions: object, allowedChats: string[], agent?: object}} options клиенты, состояние и агент поиска.
 * @returns {{handleUpdate: Function, pending: Function}} обработчик апдейтов и ожидание ответов агента.
 */
export const createBot = ({ telegram, mcp, objects, sessions, allowedChats, estimator, outDirRoot, readings, agent }) => {
  const allowed = new Set(allowedChats.map(String));
  const chatOf = (update) => update.message?.chat?.id ?? update.callback_query?.message?.chat?.id;
  // Чаты, где агент уже отвечает, и незавершённые запуски — для ожидания в тестах.
  const busy = new Set();
  const jobs = new Set();
```

`showSearch` заменить и добавить режим кнопки и фоновый запуск:

```js
  // Поиск по названию — быстрый канал; пустой результат передаёт вопрос агенту.
  const showSearch = async (chatId, query, fallbackToAgent = true) => {
    const results = await mcp.search(query);
    if (results.length) {
      await reply(chatId, `Найдено: ${results.length}`, searchKeyboard(results));
      return;
    }
    if (fallbackToAgent && agent) {
      await askAgent(chatId, query, 'Быстрый поиск ничего не нашёл.');
      return;
    }
    await reply(chatId, 'Ничего не найдено: уточните запрос из двух-четырёх слов.');
  };

  // Кнопка «🧠 Спросить агента»: следующее сообщение уходит агенту независимо от маршрута.
  const expectAgentQuestion = async (chatId) => {
    if (!agent) {
      await reply(chatId, 'Канал агента не настроен: задайте SMETA_HARNESS_DIR в .env и перезапустите бота.');
      return;
    }
    sessions.patch(chatId, { pendingAgent: true });
    await reply(chatId, 'Напишите вопрос агенту одним сообщением — например: «сколько стоит кладка из газобетона 100 мм». Ответ придёт через несколько минут.');
  };

  // Агент отвечает минутами: запуск уходит в фон, цикл опроса Telegram его не ждёт.
  // Второй вопрос из того же чата не запускается, пока агент занят.
  const askAgent = async (chatId, question, note = '') => {
    if (!agent) {
      await reply(chatId, 'Канал агента не настроен: задайте SMETA_HARNESS_DIR в .env и перезапустите бота.');
      return;
    }
    if (busy.has(chatId)) {
      await reply(chatId, 'Агент ещё отвечает на прошлый вопрос — дождитесь результата.');
      return;
    }
    busy.add(chatId);
    await reply(chatId, [note, '🧠 Агент думает — обычно 4–5 минут. Ответ придёт следующим сообщением.'].filter(Boolean).join(' '));
    const running = (async () => agent.ask(question))();
    const job = running.then(
      async (answer) => {
        await reply(chatId, agentAnswer(answer), answer.positions.length ? searchKeyboard(answer.positions) : undefined, 'HTML');
      },
      async (error) => {
        await reply(chatId, `🧠 Агент не ответил: ${error instanceof Error ? error.message : String(error)}`);
      },
    ).catch(() => {}).finally(() => {
      // Сбой доставки ответа в чат не должен ронять бота.
      busy.delete(chatId);
      jobs.delete(job);
    });
    jobs.add(job);
  };
```

Ветки текстового сообщения в `handleUpdate` заменить:

```js
      const text = String(update.message.text ?? '').trim();
      const { pendingCode, pendingEdit, pendingAgent } = sessions.get(chatId);
      // Режим агента действует на одно сообщение: любая команда его снимает.
      if (pendingAgent) sessions.patch(chatId, { pendingAgent: false });
      if (pendingEdit !== '' && pendingEdit !== undefined) {
        await applyEdit(chatId, Number(pendingEdit), text);
      } else if (pendingCode && /^\d+([.,]\d+)?$/.test(text)) {
        await addPositionSafe(chatId, pendingCode, Number(text.replace(',', '.')));
      } else if (text === '/start' || text === '/menu') await showMenu(chatId);
      else if (text === '🏢 Объект') await showObjects(chatId);
      else if (text === '📋 Позиции') await showPositions(chatId);
      else if (text === '🔍 Поиск') await reply(chatId, 'Поиск: напишите «/поиск кладка перегородок».');
      else if (text === '🧠 Спросить агента') await expectAgentQuestion(chatId);
      else if (text === '🧮 Собрать смету') await buildEstimate(chatId);
      else if (text === '📂 Сметы') await showEstimates(chatId);
      else if (text.startsWith('/нормы ')) await setNorms(chatId, text.slice('/нормы '.length).trim());
      else if (text.startsWith('/поиск ')) await showSearch(chatId, text.slice('/поиск '.length).trim());
      else {
        const parsed = parsePositionToken(text);
        if (parsed) await addPositionSafe(chatId, parsed.code, parsed.volume);
        else if (looksLikePosition(text)) await reply(chatId, `${text.split('=')[0].trim()}: объём задаётся числом больше нуля — например «${text.split('=')[0].trim()}=50,92».`);
        else if (pendingAgent || isAgentQuestion(text)) await askAgent(chatId, text);
        else if (text.split(/\s+/).length < 2) await reply(chatId, HINT);
        else await showSearch(chatId, text);
      }
      return;
```

`askAgent` и `expectAgentQuestion` объявлены после `showSearch`, которая их вызывает: вызовы идут только во время обработки сообщений, когда обе `const` уже определены.

Возврат модуля заменить:

```js
  return { handleUpdate, pending: () => Promise.allSettled([...jobs]) };
```

- [x] **Шаг 4: Запустить тесты и убедиться, что они проходят**

```sh
node --test test/bot-run.test.mjs
node --test "test/bot-*.test.mjs"
```

Ожидаемо: PASS, все тесты зелёные.

- [x] **Шаг 5: Закоммитить**

```sh
git add bot/bot.mjs test/bot-run.test.mjs
git commit -m "feat: маршрутизация вопросов между быстрым поиском и агентом"
```

---

### Задача 12: Подключение агента в точке входа и лаунчере

**Файлы:**
- Изменить: `bot/main.mjs`
- Изменить: `.env.example`
- Изменить: `TZ-smeta.bat`
- Изменить: `tools/smoke.mjs`

**Интерфейсы:**
- Потребляет: `createAgent`, `AGENT_MODEL`, `AGENT_TIMEOUT_MS` (задача 9).
- Производит: переменные окружения `SMETA_HARNESS_DIR`, `SMETA_AGENT_MODEL`, `SMETA_AGENT_TIMEOUT_MS`, `APIFY_TOKEN`, `SMETA_NODE`; `node tools/smoke.mjs --агент` — один настоящий вопрос агенту.

- [x] **Шаг 1: Подключить агента в `bot/main.mjs`**

Импорт:

```js
import { dirname, resolve } from 'node:path';
import { AGENT_MODEL, AGENT_TIMEOUT_MS, createAgent } from './agent.mjs';
```

В `main` после проверки `kitDir`:

```js
  // Каталог Harness — на два уровня выше каркаса смет (<Harness>\.agents\smeta), если не задан явно.
  const harnessDir = env.SMETA_HARNESS_DIR ?? dirname(dirname(kitDir));
  const serverUrl = env.SMETA_SERVER_URL ?? 'http://127.0.0.1:8021/mcp';
```

Клиенты в `createBot`:

```js
    mcp: createMcp({ url: serverUrl }),
    // Агент ищет расценки тем же сервером смет, что и быстрый канал.
    agent: createAgent({
      harnessDir,
      patchPath: resolve(ROOT, 'agent', 'smeta-agent.patch.yml'),
      serverUrl,
      model: env.SMETA_AGENT_MODEL ?? AGENT_MODEL,
      timeoutMs: Number(env.SMETA_AGENT_TIMEOUT_MS) || AGENT_TIMEOUT_MS,
    }),
```

- [x] **Шаг 2: Добавить настройки в `.env.example`**

Добавить перед блоком vision:

```
# Node для бота и агента: harness агента требует Node 24.9 или новее.
# Без значения берётся node из PATH; если он старее, канал агента не работает.
SMETA_NODE=C:\Users\Lenovo\AppData\Local\Programs\nodejs-v24\node.exe

# Агентный канал поиска: harness-агент с моделью OpenRouter и веб-поиском Apify.
# Каталог репозитория Harness; по умолчанию — на два уровня выше SMETA_KIT_DIR.
SMETA_HARNESS_DIR=C:\Users\Lenovo\Desktop\проект SOFT_2\Models FIN\Harness
# Модель агента в OpenRouter и предел времени на один вопрос (мс).
SMETA_AGENT_MODEL=deepseek/deepseek-v4.1-flash
SMETA_AGENT_TIMEOUT_MS=600000
# Токен Apify для веб-поиска агента; если задан в переменных пользователя Windows, здесь не нужен.
APIFY_TOKEN=
```

- [x] **Шаг 3: Добавить переменные в `TZ-smeta.bat`**

После строки чтения `SMETA_OUT_DIR`:

```
for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "SMETA_HARNESS_DIR=" "%~dp0.env"`) do set "SMETA_HARNESS_DIR=%%B"
for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "SMETA_AGENT_MODEL=" "%~dp0.env"`) do set "SMETA_AGENT_MODEL=%%B"
for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "SMETA_AGENT_TIMEOUT_MS=" "%~dp0.env"`) do set "SMETA_AGENT_TIMEOUT_MS=%%B"
rem Токен Apify агенту поиска: пустое значение в .env не перекрывает переменную окружения пользователя.
for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "APIFY_TOKEN=" "%~dp0.env"`) do if not "%%B"=="" set "APIFY_TOKEN=%%B"
rem Node для бота и агента: harness агента требует Node 24.9 или новее. Без значения берётся node из PATH.
for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "SMETA_NODE=" "%~dp0.env"`) do set "SMETA_NODE=%%B"
```

Файл хранится с концами строк CRLF — после правки сохранить CRLF.

После выполнения найдено при перезапуске бота лаунчером (12.12.2026), исправлено отдельными коммитами вне шагов плана:

- Лаунчер не находил прошлый экземпляр: фильтр искал подстроку `Smeta_bot\bot\run.mjs`, а экземпляр запускается относительным путём `node bot\run.mjs`; второй экземпляр получал от Telegram 409. Коммит `7cb0f55`: экземпляр ищется и по относительной форме, сначала останавливается окно лаунчера, которое его запустило. Проверено тенью батника: находятся экземпляр бота и его окно, бот проверок ТЗ не затрагивается.
- Под двойным щелчком `node` на PATH — v22.17.1 (`C:\Program Files\nodejs`); Node 24 в PATH Windows нет, он есть только в оболочке сессий ZCode. На Node старее 24.9 harness выходит с кодом 0 и пустым выводом — агентный канал не работает. Коммит `a94cb2b`: чат получает причину («harness не запустился — нужен Node 24.9 или новее») вместо «пустой ответ». Проверки плана (`--dump-config`, живой прогон, `tools/smoke.mjs`) шли на v24.22.3. Решение владельца (12.12.2026): Node задаётся в `.env` ключом `SMETA_NODE`, лаунчер запускает бота им, агент идёт на том же Node. Коммит `21ae7f7`: агент стартует исполняемым файлом самого бота (`process.execPath`). Коммит `6e45101`: лаунчер читает `SMETA_NODE` из `.env`, проверяет путь до остановки прошлого экземпляра (при неверном пути выходит с кодом 1, не трогая работающий бот) и запускает бота командой `"%NODE%" bot\run.mjs`; блок выбора Node стоит перед строками остановки прошлого экземпляра. Проверено: тень лаунчера в четырёх случаях (Node задан — v24.22.3; не задан или пуст — `node` из PATH; неверный путь — код 1); в окружении двойного щелчка harness на Node бота стартует и выгружает 491 строку профиля, на `node` из PATH — пустой вывод.

- [x] **Шаг 4: Добавить проверку агента в `tools/smoke.mjs`**

Заголовок и импорты заменить:

```js
// Проверка ядра без Telegram: поиск расценки, расчёт позиции и сборка книги настоящим каркасом.
// Запуск: node tools/smoke.mjs — ядро; node tools/smoke.mjs --агент — канал агента (около 5 минут).
import { join, resolve } from 'node:path';
import { createAgent } from '../bot/agent.mjs';
import { createEstimator } from '../bot/estimate.mjs';
import { createMcp } from '../bot/mcp.mjs';

const kitDir = process.env.SMETA_KIT_DIR ?? '';
const serverUrl = process.env.SMETA_SERVER_URL ?? 'http://127.0.0.1:8021/mcp';

if (process.argv.includes('--агент')) {
  const agent = createAgent({
    harnessDir: process.env.SMETA_HARNESS_DIR ?? join(kitDir, '..', '..'),
    patchPath: resolve(import.meta.dirname, '..', 'agent', 'smeta-agent.patch.yml'),
    serverUrl,
  });
  const started = Date.now();
  const answer = await agent.ask('сколько стоит кладка из газобетона 100 мм');
  console.log(`агент: ${Math.round((Date.now() - started) / 1000)} с · токены: вход ${answer.usage.inputTokens}, кэш ${answer.usage.cacheReadTokens}, выход ${answer.usage.outputTokens}`);
  console.log('пояснение:', answer.summary || answer.text || '(нет)');
  for (const item of answer.positions) console.log('расценка:', item.code, '·', item.title, '·', item.unit);
  for (const item of answer.reference) console.log('рынок:', item.title, '·', item.price, item.url ? `· ${item.url}` : '');
  if (answer.warning) console.log('внимание:', answer.warning);
  process.exit(0);
}
```

Ниже блока убрать прежние строки `const kitDir …` и `const serverUrl …`: обе уже объявлены в заголовке, повторное объявление падает с `SyntaxError: Identifier 'kitDir' has already been declared`.

- [x] **Шаг 5: Запустить тесты и проверку настройки**

```sh
node --test "test/bot-*.test.mjs"
node --check bot/main.mjs tools/smoke.mjs
file TZ-smeta.bat
```

Ожидаемо: все тесты PASS; синтаксис без ошибок — эти файлы в тесты не входят; `file` показывает `with CRLF line terminators`.

- [x] **Шаг 6: Закоммитить**

```sh
git add bot/main.mjs .env.example TZ-smeta.bat tools/smoke.mjs
git commit -m "feat: подключение агента поиска в точке входа и лаунчере"
```

---

### Задача 13: Документация и живая проверка

**Файлы:**
- Изменить: `README.md`

**Интерфейсы:**
- Потребляет: всё, что сделано в задачах 9–12.

- [x] **Шаг 1: Описать два канала в `README.md`**

После раздела «Команды чата» добавить раздел «Два канала поиска»: таблица «сообщение → канал» (код; `/поиск`; 2–5 слов без вопросительных и рыночных слов; вопрос — знак «?», слова «сколько», «стоит», «цена», «рынок», «где», «чем» или больше пяти слов; пустой результат быстрого канала; кнопка «🧠 Спросить агента»). Далее абзацы: быстрый канал; агентный канал (оверлей, кнопки расценок как у быстрого поиска, рынок «справочно», работа в фоне и отказ при занятом чате, ответ без JSON текстом); режим только чтения и ограничение набора Apify (`call-actor` по умолчанию); таблица времени и цены (старт около 70 с, работа около 3,5 мин, всего 4 мин 25 с; токены 20 787 вход, 38 912 кэш, 1 774 выход; около $0,004 за вопрос для `deepseek/deepseek-v4.1-flash`; Apify — $0,005 поиск, $0,0015 чтение, около $0,01 за вопрос); ключи агенту (из окружения процесса, иначе harness дочитывает `Harness/.env`; `DEEPSEEK_API_KEY` из `Harness/.env` баланса не несёт — маршрут OpenRouter); проверка без Telegram — `node tools/smoke.mjs --агент`.

В таблицы добавить строки: команды — кнопка «🧠 Спросить агента»; настройки — `SMETA_HARNESS_DIR`, `SMETA_AGENT_MODEL`, `SMETA_AGENT_TIMEOUT_MS`, `APIFY_TOKEN`, назначение `OPENROUTER_API_KEY` дополнить моделью агента; файлы — `bot/agent.mjs`, `agent/smeta-agent.patch.yml`. В «Тесты» дописать, что harness, Apify и модель агента подменяются. В «Ограничения» добавить: агентный канал медленный; оверлей выключает инструменты по именам строк, новый бандл профиля `headless` выключается вручную, состав проверяется `--dump-config`; журнал сессии ведёт сам harness в `~/.dsh/sessions`; исходный запуск `dsh` работает только из корня Harness; перезапуск бота до ответа агента теряет ответ.

- [x] **Шаг 2: Живая проверка канала агента**

```sh
node tools/smoke.mjs --агент
```

Ожидаемо: код выхода 0; строки «расценка: Е8-…» с наименованием и единицей, «рынок: …» со ссылкой; время 4–6 минут. Состав профиля — командой `--dump-config` из задачи 9.

Проверено 12.12.2026: код выхода 0 за 107 с (профиль был прогрет), расценка Е8-64-1 и три строки рынка со ссылками; stderr harness пуст — предупреждения «smeta-skill … waiting for service» нет; в журнале сессии семь инструментов (`mcp__smeta__*` и два Apify), пресет `read-only`, политика подтверждений `never`. Прогон показал повтор единицы в строке рынка («12 р./м² м2»): исправлен отдельным коммитом `fix: строка рынка не повторяет единицу цены` — поле `unit` убрано из строки рынка и из примера контракта, тест дополнен.

- [x] **Шаг 3: Запустить все тесты и закоммитить**

```sh
node --test "test/bot-*.test.mjs"
git add README.md
git commit -m "docs: два канала поиска расценок"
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
| Два канала поиска: быстрый и агентный | 9, 11 |
| Профиль агента read-only, только сервер смет и Apify | 9 |
| Контракт ответа: расценки НРР и рынок «справочно» | 9, 10 |
| Кнопка «🧠 Спросить агента» и добавление расценки в смету | 10, 11 |
| Агент в фоне, отказ при занятом чате | 11 |
| Таймаут и понятные ошибки агента | 9, 11 |
| Настройки, ключи и лаунчер агента | 12 |
| Два канала, время и цена в README | 13 |
