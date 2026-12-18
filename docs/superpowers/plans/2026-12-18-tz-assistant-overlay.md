# Ассистент по проектной и нормативной документации — план реализации

> **Для исполнителя:** обязательный навык — `superpowers:executing-plans` (или `superpowers:subagent-driven-development`). Шаги отмечаются чекбоксами.

**Цель:** добавить в `tz-demo/experimental` плавающую кнопку и правую выдвижную панель ассистента с режимами «Документация» (агент-консультант на сайте NW через «Чертежи») и «Нормативная база» (DOC6.0 через серверный прокси, форматирование как в DOC6).

**Архитектура:** общий клиентский модуль `assistant.js` + `assistant.css` + `assistant-render.js` подключается во все три страницы эксперимента; серверные модули `assistant-doc6.mjs`, `assistant-consultant.mjs`, `assistant.mjs` добавляют same-origin маршруты `/api/assistant/*` до общего прокси `/api/*` и раздают статику. Ключ DOC6 хранится только в окружении/`.env` сервера; консультант запускается прямым вызовом NW checks API; история чатов — в `localStorage`.

**Стек:** Node.js >= 24.9, ESM, `node:test`, `jsdom`, ванильные HTML/CSS/JS без сборки и внешних зависимостей (KaTeX подключается с CDN только при наличии формул с мягкой деградацией).

**Спецификация:** [2026-12-18-tz-assistant-overlay-design.md](../specs/2026-12-18-tz-assistant-overlay-design.md).

## Global Constraints

- Работать в `tz-demo/experimental/` (абсолютный путь корня репозитория — `C:\Users\Lenovo\Desktop\проект SOFT_2\Models FIN\Harness`); не трогать `packages/`, `apps/`, `vendor/`.
- В рабочем дереве уже есть незакоммиченные изменения других задач (`standards.mjs`, `standards.test.mjs`, правки `serve.mjs`, `index.html`, `README.md`, `page.test.mjs`); сохранять их, не откатывать и не перезаписывать.
- Коммиты в план не входят: система запрещает коммитить без явной просьбы пользователя. После задач оставлять изменения в рабочем дереве.
- Все новые файлы заканчиваются ровно одним переводом строки; стиль кода — как в соседних файлах эксперимента (русские комментарии/сообщения об ошибках, отступ 2 пробела, одинарные кавычки).
- Никаких эмодзи в интерфейсе и иконках: только SVG и текстовые подписи.
- Внешние сервисы в автоматических тестах не вызываются: DOC6 и NW подменяются локальными HTTP-серверами на `127.0.0.1:0`.
- `DOCEXP_CHAT_KEY` никогда не попадает в браузер, ответ `/api/assistant/config` и логи; сервер логирует только факт «задан/не задан».
- Пределы: тело запроса 64 КБ; `question` до 4000 знаков; `quarter`/`house` до 128; `history` — последние 6 записей (для сервера DOC6) и до 4 реплик в задаче консультанта общим размером до 6000 знаков; `run`/`id` прогона — `^[A-Za-z0-9_-]{1,64}$`; чат в `localStorage` — до 300 КБ.
- Маршруты ассистента монтируются в `serve.mjs` до общего прокси `/api/*`; статика ассистента отдаётся с `cache-control: no-store` и `charset=utf-8`.
- Сервер эксперимента слушает только `127.0.0.1`; авторизация/публикация вне объёма.
- Тесты запускаются командой `node --test tz-demo/experimental/test/*.test.mjs` (или отдельным файлом); среда — Node 24, `jsdom` уже установлен в корне репозитория.

## Карта файлов

- `tz-demo/experimental/assistant-doc6.mjs` (создать) — прокси-клиент DOC6.0: `ask`, `deepState`, `docs`, `state`, `figure`; статусы ошибок и русские сообщения.
- `tz-demo/experimental/assistant-consultant.mjs` (создать) — сборка задачи консультанта и клиент NW checks API: `start`, `run`, `composeConsultantTask`.
- `tz-demo/experimental/assistant.mjs` (создать) — маршруты `/api/assistant/*`, валидация, хранение времени старта прогонов в памяти.
- `tz-demo/experimental/assistant-render.js` (создать) — чистый рендерер markdown, цитат, источников, галереи и ответов (`window.TZAssistantRender`).
- `tz-demo/experimental/assistant.css` (создать) — стили кнопки, панели, ленты, инструментов, каталога и истории.
- `tz-demo/experimental/assistant.js` (создать) — состояние, localStorage-история, запросы обоих режимов, события панели.
- `tz-demo/experimental/serve.mjs` (изменить) — импорт ассистента, опции, маршрут до прокси, статика, лог при старте.
- `tz-demo/experimental/index.html`, `uploads.html`, `reports.html` (изменить) — подключение `assistant.css`, `assistant-render.js`, `assistant.js`.
- `tz-demo/experimental/test/assistant.test.mjs` (создать) — тесты клиентов DOC6, консультанта и маршрутов.
- `tz-demo/experimental/test/assistant-render.test.mjs` (создать) — тесты рендерера.
- `tz-demo/experimental/test/assistant-page.test.mjs` (создать) — JSDOM-тесты панели, режимов, запросов, истории, ошибок.
- `tz-demo/experimental/test/serve.test.mjs` (изменить) — статика ассистента и приоритет маршрутов над прокси.
- `tz-demo/tools/ensure-consultant-agent.mjs` (создать) — установка пресета `custom/agent-11` в хранилище NW с резервной копией.
- `tz-demo/experimental/README.md`, `tz-demo/README.md` (изменить) — раздел «Ассистент», маршруты, конфигурация, тесты.
- `~/.dsh-north-waterfront/storages/custom_agent_presets.json` (изменить вне репозитория) — пресет `custom/agent-11` «Консультант по документации» с резервной копией.

---

### Task 1: Прокси-клиент DOC6.0

**Files:**
- Create: `tz-demo/experimental/assistant-doc6.mjs`
- Test: `tz-demo/experimental/test/assistant.test.mjs`

**Interfaces:**
- Produces: `createDoc6Client({ baseUrl, apiKey, timeoutMs, fetchImpl })` → `{ keyConfigured, baseUrl, ask(body), deepState(runId), docs(), state(), figure({ doc, file }) }`; ошибки — `Error` с числовым `.status` (`400/401/429/502/504`); `figure` возвращает `{ contentType, cacheControl, bytes: Buffer }`.

- [ ] **Step 1: Написать падающий тест клиента DOC6**

Создать `tz-demo/experimental/test/assistant.test.mjs`:

```js
// Клиент DOC6.0, клиент консультанта NW и маршруты /api/assistant/* сервера эксперимента:
// запросы к локальным фейковым серверам, белый список полей, ключ, ошибки и таймауты.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createDoc6Client } from '../assistant-doc6.mjs';

const listen = (server) => new Promise((resolvePromise) => server.listen(0, '127.0.0.1', () => resolvePromise(`http://127.0.0.1:${server.address().port}`)));
const close = (server) => new Promise((resolvePromise) => { server.closeAllConnections?.(); server.close(resolvePromise); });

test('DOC6-клиент: ask, deep, docs, state, figure, ключ и ошибки', async (t) => {
  const seen = [];
  let mode = 'ok';
  const upstream = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      seen.push({ method: req.method, url: req.url, key: req.headers['x-api-key'], body: raw ? JSON.parse(raw) : null });
      const json = (status, payload) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(payload)); };
      if (req.url === '/api/ask') {
        if (mode === '401') return json(401, { error: 'нужен ключ доступа' });
        if (mode === '429') return json(429, { error: 'лимит бесплатного доступа: 30/час' });
        return json(200, { answer: 'ответ', sources: [] });
      }
      if (req.url === '/api/deep?run=abc') return json(200, { running: false, result: { answer: 'дип' } });
      if (req.url === '/api/docs') return json(200, { docs: [{ code: 'СН 2.04.01-2020', title: 'Защита от шума' }] });
      if (req.url === '/api/state') return json(200, { docs: [['СН 2.04.01-2020', 10]] });
      if (req.url.startsWith('/figure?')) { res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'max-age=60' }).end(Buffer.from('PNG')); return; }
      return json(404, { error: 'not found' });
    });
  });
  const upstreamUrl = await listen(upstream);
  t.after(() => close(upstream));

  const client = createDoc6Client({ baseUrl: upstreamUrl, apiKey: 'secret-key', timeoutMs: 1000 });
  assert.equal(client.keyConfigured, true);

  assert.equal((await client.ask({ question: 'шум', deep: false })).answer, 'ответ');
  assert.equal(seen.at(-1).key, 'secret-key');
  assert.deepEqual(seen.at(-1).body, { question: 'шум', deep: false });

  assert.deepEqual(await client.deepState('abc'), { running: false, result: { answer: 'дип' } });
  assert.equal(seen.at(-1).url, '/api/deep?run=abc');
  assert.equal((await client.docs()).docs[0].code, 'СН 2.04.01-2020');
  assert.equal((await client.state()).docs[0][0], 'СН 2.04.01-2020');

  const image = await client.figure({ doc: 'cn_20401', file: 'figures/img_1.png' });
  assert.equal(image.contentType, 'image/png');
  assert.equal(image.cacheControl, 'max-age=60');
  assert.equal(Buffer.from(image.bytes).toString(), 'PNG');
  assert.equal(seen.at(-1).url, '/figure?doc=cn_20401&file=figures%2Fimg_1.png');
  assert.equal(seen.at(-1).key, 'secret-key');

  mode = '401';
  await assert.rejects(() => client.ask({ question: 'x' }), (error) => error.status === 401 && /DOCEXP_CHAT_KEY/.test(error.message));
  mode = '429';
  await assert.rejects(() => client.ask({ question: 'x' }), (error) => error.status === 429 && /лимит/.test(error.message));

  const withoutKey = createDoc6Client({ baseUrl: upstreamUrl, apiKey: '', timeoutMs: 1000 });
  assert.equal(withoutKey.keyConfigured, false);
  await assert.rejects(() => withoutKey.ask({ question: 'x' }), (error) => error.status === 429);
  assert.equal(seen.at(-1).key, undefined);
});

test('DOC6-клиент: недоступный сервер и таймаут — 502/504', async (t) => {
  const dead = createServer();
  const deadUrl = await listen(dead);
  await close(dead);
  const deadClient = createDoc6Client({ baseUrl: deadUrl, timeoutMs: 200 });
  await assert.rejects(() => deadClient.ask({ question: 'x' }), (error) => error.status === 502 && /недоступен/.test(error.message));

  const silent = createServer(() => {});
  const silentUrl = await listen(silent);
  t.after(() => close(silent));
  const slowClient = createDoc6Client({ baseUrl: silentUrl, timeoutMs: 30 });
  await assert.rejects(() => slowClient.ask({ question: 'x' }), (error) => error.status === 504 && /не ответил вовремя/.test(error.message));
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node --test tz-demo/experimental/test/assistant.test.mjs`
Expected: FAIL — `Cannot find module`/`ERR_MODULE_NOT_FOUND` для `../assistant-doc6.mjs`.

- [ ] **Step 3: Реализовать `assistant-doc6.mjs`**

```js
// Прокси-клиент DOC6.0 для ассистента: /api/ask, /api/deep, /api/docs, /api/state и /figure.
// Ключ DOCEXP_CHAT_KEY уходит заголовком X-Api-Key только из процесса сервера.
const fail = (status, message) => Object.assign(new Error(message), { status });

const readPayload = async (response) => {
  const type = response.headers.get('content-type') || '';
  if (type.includes('application/json')) return response.json().catch(() => null);
  const text = await response.text().catch(() => '');
  if (!text) return null;
  try { return JSON.parse(text); } catch { return text; }
};

const upstreamMessage = (payload, status) => {
  if (payload && typeof payload === 'object' && typeof payload.error === 'string' && payload.error.trim()) return payload.error.trim();
  if (typeof payload === 'string' && payload.trim()) return payload.trim().slice(0, 300);
  return `сервер ответил ${status}`;
};

const mapStatus = (status, message) => {
  if (status === 401) return fail(401, `DOC6.0: неверный ключ доступа — проверьте DOCEXP_CHAT_KEY (${message})`);
  if (status === 429) return fail(429, `DOC6.0: ${message}`);
  if (status === 400) return fail(400, `DOC6.0: ${message}`);
  return fail(502, `DOC6.0 ответил ${status}: ${message}`);
};

const timeoutError = (error) => error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');

/**
 * @param {{baseUrl: string, apiKey?: string, timeoutMs?: number, fetchImpl?: typeof fetch}} options
 * @returns {{keyConfigured: boolean, baseUrl: string, ask: Function, deepState: Function, docs: Function, state: Function, figure: Function}}
 */
export function createDoc6Client({ baseUrl, apiKey = '', timeoutMs = 120_000, fetchImpl = fetch } = {}) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  let root;
  try { root = new URL(base); } catch { throw new Error(`адрес DOC6.0 не разобран: ${baseUrl}`); }
  if (!/^https?:$/.test(root.protocol)) throw new Error(`адрес DOC6.0 должен быть http(s): ${baseUrl}`);
  const key = String(apiKey || '').trim();
  const headers = (json) => ({
    accept: 'application/json',
    ...(json ? { 'content-type': 'application/json' } : {}),
    ...(key ? { 'x-api-key': key } : {}),
  });

  async function requestJson(path, { method = 'GET', body } = {}) {
    let response;
    try {
      response = await fetchImpl(`${base}${path}`, {
        method,
        headers: headers(body !== undefined),
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timeout = timeoutError(error);
      throw fail(timeout ? 504 : 502, timeout ? 'DOC6.0 не ответил вовремя' : `DOC6.0 недоступен: ${error?.message ?? String(error)}`);
    }
    const payload = await readPayload(response);
    if (!response.ok) throw mapStatus(response.status, upstreamMessage(payload, response.status));
    if (payload === null || typeof payload !== 'object') throw fail(502, 'DOC6.0 вернул пустой ответ');
    return payload;
  }

  return {
    keyConfigured: key !== '',
    baseUrl: base,
    ask: (body) => requestJson('/api/ask', { method: 'POST', body }),
    deepState: (runId) => requestJson(`/api/deep?run=${encodeURIComponent(runId)}`),
    docs: () => requestJson('/api/docs'),
    state: () => requestJson('/api/state'),
    async figure({ doc, file }) {
      const query = new URLSearchParams();
      if (doc) query.set('doc', doc);
      if (file) query.set('file', file);
      let response;
      try {
        response = await fetchImpl(`${base}/figure?${query.toString()}`, {
          headers: { accept: 'image/*', ...(key ? { 'x-api-key': key } : {}) },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        const timeout = timeoutError(error);
        throw fail(timeout ? 504 : 502, timeout ? 'DOC6.0 не ответил вовремя' : `DOC6.0 недоступен: ${error?.message ?? String(error)}`);
      }
      if (!response.ok) {
        const payload = await readPayload(response);
        throw mapStatus(response.status, upstreamMessage(payload, response.status));
      }
      const contentType = response.headers.get('content-type') || '';
      if (!/^image\//i.test(contentType)) throw fail(502, 'DOC6.0 вернул не картинку');
      const bytes = Buffer.from(await response.arrayBuffer());
      return { contentType, cacheControl: response.headers.get('cache-control') || 'private, max-age=3600', bytes };
    },
  };
}
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `node --test tz-demo/experimental/test/assistant.test.mjs`
Expected: PASS — 2 теста.

---

### Task 2: Клиент агента-консультанта сайта NW

**Files:**
- Create: `tz-demo/experimental/assistant-consultant.mjs`
- Modify: `tz-demo/experimental/test/assistant.test.mjs` (импорт и новые тесты)

**Interfaces:**
- Consumes: ничего из Task 1 (модули независимы).
- Produces: `TASK_LIMIT = 6000`; `composeConsultantTask(question, history)` → строка задачи; `createConsultantClient({ nwUrl, agentId, timeoutMs, fetchImpl })` → `{ agentId, start({ question, history, quarter, house }), run(runId) }`; `start` возвращает `{ runId }`, `run` — `{ status: 'queued'|'running'|'done'|'failed', agentName, answer?, error? }`.

- [ ] **Step 1: Дописать падающие тесты консультанта**

В `tz-demo/experimental/test/assistant.test.mjs` изменить строку импорта:

```js
import { createDoc6Client } from '../assistant-doc6.mjs';
```

на:

```js
import { createDoc6Client } from '../assistant-doc6.mjs';
import { TASK_LIMIT, composeConsultantTask, createConsultantClient } from '../assistant-consultant.mjs';
```

и дописать в конец файла:

```js
test('composeConsultantTask: вопрос, последние 4 реплики и лимит 6000 знаков', () => {
  assert.equal(composeConsultantTask('Где утепление?', []), 'Вопрос по проектной документации: Где утепление?');
  const history = Array.from({ length: 6 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', text: `сообщение ${index + 1}` }));
  const task = composeConsultantTask('вопрос', history);
  assert.match(task, /Пользователь: сообщение 3/);
  assert.match(task, /Ассистент: сообщение 6/);
  assert.doesNotMatch(task, /сообщение 1/);
  assert.doesNotMatch(task, /сообщение 2/);
  const long = composeConsultantTask('в'.repeat(100), [{ role: 'user', text: 'я'.repeat(9000) }]);
  assert.ok(long.length <= TASK_LIMIT, `длина задачи ${long.length}`);
  assert.match(long, /^Вопрос по проектной документации: в{100}/);
  assert.match(long, /Пользователь:/);
});

test('клиент консультанта: start/run, контекст и подсказка про агента', async (t) => {
  const seen = [];
  let mode = 'ok';
  let step = 'queued';
  const nw = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      seen.push({ method: req.method, url: req.url, body: raw ? JSON.parse(raw) : null });
      const json = (status, payload) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(payload)); };
      if (req.url === '/plugins/checks/api/start' && req.method === 'POST') {
        if (mode === 'missing') return json(400, { error: 'агент custom/agent-11 не найден' });
        return json(200, { run: { id: 'run-1' } });
      }
      if (req.url === '/plugins/checks/api/run?id=run-1') {
        if (step === 'done') return json(200, { run: { steps: [{ status: 'done', answer: 'Ответ по документации', agentName: 'Консультант по документации' }] } });
        if (step === 'failed') return json(200, { run: { steps: [{ status: 'failed', error: 'нет данных', agentName: 'Консультант' }] } });
        return json(200, { run: { steps: [{ status: step, agentName: 'Консультант' }] } });
      }
      return json(404, { error: 'нет маршрута' });
    });
  });
  const nwUrl = await listen(nw);
  t.after(() => close(nw));

  const client = createConsultantClient({ nwUrl, agentId: 'custom/agent-11', timeoutMs: 1000 });
  assert.equal(client.agentId, 'custom/agent-11');
  const started = await client.start({
    question: 'Где утепление?',
    history: [{ role: 'user', text: 'Привет' }, { role: 'assistant', text: 'Здравствуйте' }],
    quarter: 'Квартал 7', house: '7.3',
  });
  assert.deepEqual(started, { runId: 'run-1' });
  const body = seen.at(-1).body;
  assert.deepEqual(body.agents, [{ id: 'custom/agent-11' }]);
  assert.equal(body.quarter, 'Квартал 7');
  assert.equal(body.house, '7.3');
  assert.match(body.task, /^Вопрос по проектной документации: Где утепление\?/);
  assert.match(body.task, /Ассистент: Здравствуйте/);

  assert.deepEqual(await client.run('run-1'), { status: 'queued', agentName: 'Консультант' });
  step = 'running';
  assert.equal((await client.run('run-1')).status, 'running');
  step = 'done';
  assert.deepEqual(await client.run('run-1'), { status: 'done', agentName: 'Консультант по документации', answer: 'Ответ по документации' });
  step = 'failed';
  assert.deepEqual(await client.run('run-1'), { status: 'failed', agentName: 'Консультант', error: 'нет данных' });

  mode = 'missing';
  await assert.rejects(() => client.start({ question: 'x', quarter: 'Квартал 7', house: '7.3' }), (error) => error.status === 502 && /custom\/agent-11/.test(error.message));
});
```

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `node --test tz-demo/experimental/test/assistant.test.mjs`
Expected: FAIL — `ERR_MODULE_NOT_FOUND` для `../assistant-consultant.mjs`.

- [ ] **Step 3: Реализовать `assistant-consultant.mjs`**

```js
// Клиент сайта «Чертежей NW» для режима «Документация»: запуск кастомного агента
// через /plugins/checks/api/start и опрос /plugins/checks/api/run?id=.
const fail = (status, message) => Object.assign(new Error(message), { status });

export const TASK_LIMIT = 6000;
const HISTORY_ENTRIES = 4;

/**
 * Собирает задачу агенту: вопрос и последние реплики диалога в пределах TASK_LIMIT.
 * @param {string} question вопрос пользователя.
 * @param {{role?: string, text?: string}[]} [history] предыдущие реплики.
 * @returns {string} текст задачи для сайта NW.
 */
export function composeConsultantTask(question, history = []) {
  const base = `Вопрос по проектной документации: ${String(question ?? '').trim()}`;
  const entries = (Array.isArray(history) ? history : [])
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const role = item.role === 'assistant' ? 'Ассистент' : item.role === 'user' ? 'Пользователь' : '';
      const text = typeof item.text === 'string' ? item.text.replace(/\s+/g, ' ').trim() : '';
      return role && text ? { role, text } : null;
    })
    .filter(Boolean)
    .slice(-HISTORY_ENTRIES);
  if (!entries.length) return base;
  const header = '\n\nКонтекст предыдущих сообщений:\n';
  let budget = TASK_LIMIT - base.length - header.length;
  const kept = [];
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    const line = `${entry.role}: ${entry.text}`;
    const allowance = budget - (kept.length ? 1 : 0);
    if (line.length > allowance) {
      if (!kept.length && allowance > 60) kept.push(`${line.slice(0, allowance - 1)}…`);
      break;
    }
    kept.push(line);
    budget -= line.length + (kept.length > 1 ? 1 : 0);
  }
  if (!kept.length) return base;
  kept.reverse();
  return `${base}${header}${kept.join('\n')}`;
}

/**
 * @param {{nwUrl: string, agentId?: string, timeoutMs?: number, fetchImpl?: typeof fetch}} options
 * @returns {{agentId: string, start: Function, run: Function}}
 */
export function createConsultantClient({ nwUrl, agentId = 'custom/agent-11', timeoutMs = 15_000, fetchImpl = fetch } = {}) {
  let root;
  try { root = new URL(String(nwUrl || '')); } catch { throw new Error(`адрес сайта NW не разобран: ${nwUrl}`); }
  if (!/^https?:$/.test(root.protocol)) throw new Error(`адрес сайта NW должен быть http(s): ${nwUrl}`);
  const apiRoot = new URL('/plugins/checks/api/', root).href;

  async function request(path, { method = 'GET', body } = {}) {
    let response;
    try {
      response = await fetchImpl(`${apiRoot}${path}`, {
        method,
        headers: { accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timeout = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      throw fail(timeout ? 504 : 502, timeout ? 'Сайт NW не ответил вовремя' : `Сайт NW недоступен: ${error?.message ?? String(error)}`);
    }
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const message = typeof payload?.error === 'string' && payload.error.trim() ? payload.error.trim() : `сайт NW ответил ${response.status}`;
      const suffix = path === 'start' ? ` Проверьте кастомного агента ${agentId} на сайте NW (/plugins/checks/api/agents).` : '';
      throw fail(502, `Сайт NW: ${message}.${suffix}`);
    }
    if (!payload || typeof payload !== 'object') throw fail(502, 'Сайт NW вернул пустой ответ');
    return payload;
  }

  return {
    agentId,
    async start({ question, history = [], quarter, house }) {
      const task = composeConsultantTask(question, history);
      const payload = await request('start', { method: 'POST', body: { agents: [{ id: agentId }], task, quarter, house } });
      const runId = payload?.run?.id;
      if (typeof runId !== 'string' || !runId) throw fail(502, 'Сайт NW не вернул идентификатор прогона');
      return { runId };
    },
    async run(runId) {
      const payload = await request(`run?id=${encodeURIComponent(runId)}`);
      const step = payload?.run?.steps?.[0];
      if (!step || typeof step !== 'object') throw fail(404, `Прогон ${runId} не найден на сайте NW`);
      const agentName = typeof step.agentName === 'string' ? step.agentName : '';
      if (step.status === 'done') return { status: 'done', agentName, answer: typeof step.answer === 'string' ? step.answer : '' };
      if (step.status === 'failed') return { status: 'failed', agentName, error: typeof step.error === 'string' && step.error.trim() ? step.error : 'консультант не закончил работу' };
      if (step.status === 'running') return { status: 'running', agentName };
      return { status: 'queued', agentName };
    },
  };
}
```

- [ ] **Step 4: Запустить тест**

Run: `node --test tz-demo/experimental/test/assistant.test.mjs`
Expected: PASS — 4 теста.

---

### Task 3: Маршруты `/api/assistant/*`

**Files:**
- Create: `tz-demo/experimental/assistant.mjs`
- Modify: `tz-demo/experimental/test/assistant.test.mjs` (импорт и тесты маршрутов)

**Interfaces:**
- Consumes: `doc6`-объект вида `createDoc6Client(...)` (Task 1) и `consultant`-объект вида `createConsultantClient(...)` (Task 2).
- Produces: `createAssistantRoutes({ doc6, consultant, pollMs, runTimeoutMs, now })` → `async (req, res, pathname, search) => boolean`; маршруты `GET /api/assistant/config`, `POST /api/assistant/norm/ask`, `GET /api/assistant/norm/deep|docs|state|figure`, `POST /api/assistant/doc/ask`, `GET /api/assistant/doc/run`; JSON `{ error }` при ошибках.

- [ ] **Step 1: Дописать падающие тесты маршрутов**

В `tz-demo/experimental/test/assistant.test.mjs` добавить импорт после строки консультанта:

```js
import { createDoc6Client } from '../assistant-doc6.mjs';
import { TASK_LIMIT, composeConsultantTask, createConsultantClient } from '../assistant-consultant.mjs';
```

→

```js
import { createDoc6Client } from '../assistant-doc6.mjs';
import { TASK_LIMIT, composeConsultantTask, createConsultantClient } from '../assistant-consultant.mjs';
import { createAssistantRoutes } from '../assistant.mjs';
```

и дописать в конец файла:

```js
async function request(base, path, { method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let payload = null;
  try { payload = JSON.parse(text); } catch { payload = text; }
  return { status: response.status, headers: response.headers, payload, text };
}

function fakeAssistant(options = {}) {
  const calls = [];
  const doc6 = {
    keyConfigured: true,
    async ask(body) { calls.push({ kind: 'ask', body }); return { answer: 'ответ', echo: body }; },
    async deepState(runId) { calls.push({ kind: 'deep', runId }); return { running: false, result: { answer: 'дип' } }; },
    async docs() { calls.push({ kind: 'docs' }); return { docs: [{ code: 'СН 2.04.01-2020' }] }; },
    async state() { calls.push({ kind: 'state' }); return { docs: [['СН 2.04.01-2020', 10]] }; },
    async figure(params) { calls.push({ kind: 'figure', params }); return { contentType: 'image/png', cacheControl: 'max-age=60', bytes: Buffer.from('IMG') }; },
    ...(options.doc6 ?? {}),
  };
  const consultant = {
    agentId: 'custom/agent-11',
    async start(args) { calls.push({ kind: 'start', args }); return { runId: 'run-1' }; },
    async run(runId) { calls.push({ kind: 'run', runId }); return { status: 'done', agentName: 'Консультант по документации', answer: 'Ответ' }; },
    ...(options.consultant ?? {}),
  };
  let clock = options.clock ?? 1000;
  const routes = createAssistantRoutes({ doc6, consultant, pollMs: 15, runTimeoutMs: options.runTimeoutMs ?? 5000, now: () => clock });
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const handled = await routes(req, res, decodeURIComponent(url.pathname), url.search);
    if (!handled) res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"нет маршрута"}');
  });
  return { server, calls, doc6, consultant, advance: (ms) => { clock += ms; } };
}

test('маршруты ассистента: конфигурация, нормативный запрос, deep, docs, state, figure', async (t) => {
  const fixture = fakeAssistant();
  const base = await listen(fixture.server);
  t.after(() => close(fixture.server));

  const config = await request(base, '/api/assistant/config');
  assert.equal(config.status, 200);
  assert.deepEqual(config.payload, { norm: { keyConfigured: true }, docs: { agentId: 'custom/agent-11' }, pollMs: 15 });
  assert.doesNotMatch(config.text, /secret|key"/);

  const history = Array.from({ length: 9 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', text: `р${index + 1}` }));
  const asked = await request(base, '/api/assistant/norm/ask', {
    method: 'POST',
    body: {
      question: '  какой шум?  ', doc_types: ['СН', ' ', 'ГОСТ'], doc: '', deep: false, tree: false,
      use_history: true, history, ignored: 'лишнее',
    },
  });
  assert.equal(asked.status, 200);
  assert.equal(asked.payload.answer, 'ответ');
  const forwarded = fixture.calls.at(-1).body;
  assert.deepEqual(Object.keys(forwarded).sort(), ['deep', 'doc', 'doc_types', 'history', 'question', 'tree', 'use_history']);
  assert.equal(forwarded.question, 'какой шум?');
  assert.deepEqual(forwarded.doc_types, ['СН', 'ГОСТ']);
  assert.equal(forwarded.doc, null);
  assert.equal(forwarded.ignored, undefined);
  assert.equal(forwarded.history.length, 6);
  assert.deepEqual(forwarded.history.map((item) => item.text), ['р4', 'р5', 'р6', 'р7', 'р8', 'р9']);

  assert.equal((await request(base, '/api/assistant/norm/ask', { method: 'POST', body: { question: 'x', deep: true, tree: true } })).status, 400);
  assert.equal((await request(base, '/api/assistant/norm/ask', { method: 'POST', body: { question: '   ' } })).status, 400);
  assert.equal((await request(base, '/api/assistant/norm/ask', { method: 'GET' })).status, 405);
  assert.equal((await request(base, '/api/assistant/norm/ask', { method: 'POST', body: { question: 'x' }, headers: { 'content-type': 'text/plain' } })).status, 415);

  assert.deepEqual((await request(base, '/api/assistant/norm/deep?run=abc-1')).payload, { running: false, result: { answer: 'дип' } });
  assert.equal(fixture.calls.at(-1).runId, 'abc-1');
  assert.equal((await request(base, '/api/assistant/norm/deep?run=../x')).status, 400);
  assert.equal((await request(base, '/api/assistant/norm/deep')).status, 400);
  assert.deepEqual((await request(base, '/api/assistant/norm/docs')).payload, { docs: [{ code: 'СН 2.04.01-2020' }] });
  assert.deepEqual((await request(base, '/api/assistant/norm/state')).payload, { docs: [['СН 2.04.01-2020', 10]] });

  const figure = await request(base, '/api/assistant/norm/figure?doc=cn_20401&file=figures%2Fimg_1.png&key=secret&other=1');
  assert.equal(figure.status, 200);
  assert.equal(figure.headers.get('content-type'), 'image/png');
  assert.equal(figure.headers.get('cache-control'), 'max-age=60');
  assert.equal(figure.text, 'IMG');
  assert.deepEqual(fixture.calls.at(-1).params, { doc: 'cn_20401', file: 'figures/img_1.png' });
  assert.equal((await request(base, '/api/assistant/norm/figure?doc=cn&file=../secret.png')).status, 400);
  assert.equal((await request(base, '/api/assistant/norm/figure?file=figures/img_1.png')).status, 400);
  assert.equal((await request(base, '/api/assistant/unknown')).status, 404);
});

test('маршруты ассистента: запуск консультанта, фазы, таймаут и ошибки', async (t) => {
  const fixture = fakeAssistant();
  const base = await listen(fixture.server);
  t.after(() => close(fixture.server));

  const start = await request(base, '/api/assistant/doc/ask', {
    method: 'POST',
    body: { question: 'Где утепление?', history: [{ role: 'user', text: 'привет' }], quarter: 'Квартал 7', house: '7.3' },
  });
  assert.equal(start.status, 201);
  assert.deepEqual(start.payload, { runId: 'run-1' });
  const args = fixture.calls.at(-1).args;
  assert.equal(args.quarter, 'Квартал 7');
  assert.equal(args.house, '7.3');
  assert.equal(args.question, 'Где утепление?');
  assert.deepEqual(args.history, [{ role: 'user', text: 'привет' }]);
  assert.equal((await request(base, '/api/assistant/doc/ask', { method: 'POST', body: { question: 'x', quarter: '', house: '7.3' } })).status, 400);

  const run = await request(base, '/api/assistant/doc/run?id=run-1');
  assert.equal(run.status, 200);
  assert.deepEqual(run.payload, { status: 'done', agentName: 'Консультант по документации', answer: 'Ответ' });
  assert.equal((await request(base, '/api/assistant/doc/run?id=run-1')).status, 404, 'терминальный прогон убран из памяти');
  assert.equal((await request(base, '/api/assistant/doc/run?id=bad%20id')).status, 400);

  const timeoutFixture = fakeAssistant({ runTimeoutMs: 50 });
  const timeoutBase = await listen(timeoutFixture.server);
  t.after(() => close(timeoutFixture.server));
  await request(timeoutBase, '/api/assistant/doc/ask', { method: 'POST', body: { question: 'x', quarter: 'Квартал 7', house: '7.3' } });
  timeoutFixture.advance(100);
  const timedOut = await request(timeoutBase, '/api/assistant/doc/run?id=run-1');
  assert.equal(timedOut.status, 200);
  assert.equal(timedOut.payload.status, 'failed');
  assert.match(timedOut.payload.error, /не закончил/);

  const failing = fakeAssistant({ doc6: { async ask() { throw Object.assign(new Error('DOC6.0: ключ'), { status: 401 }); } } });
  const failingBase = await listen(failing.server);
  t.after(() => close(failing.server));
  const failed = await request(failingBase, '/api/assistant/norm/ask', { method: 'POST', body: { question: 'x' } });
  assert.equal(failed.status, 401);
  assert.match(failed.payload.error, /DOC6\.0/);
});
```

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `node --test tz-demo/experimental/test/assistant.test.mjs`
Expected: FAIL — `ERR_MODULE_NOT_FOUND` для `../assistant.mjs`.

- [ ] **Step 3: Реализовать `assistant.mjs`**

```js
// Маршруты ассистента /api/assistant/*: конфигурация, прокси DOC6.0 и запуск/опрос
// агента-консультанта на сайте NW. Модуль самодостаточен и не зависит от serve.mjs.
const BODY_LIMIT = 64 * 1024;
const RUN_ID = /^[A-Za-z0-9_-]{1,64}$/;
const FIGURE_FILE = /^figures\/[A-Za-z0-9_.-]+\.(?:png|jpe?g)$/i;
const HISTORY_LIMIT = 6;

const fail = (status, message) => Object.assign(new Error(message), { status });
const statusOf = (error) => (Number.isInteger(error?.status) && error.status >= 400 && error.status < 600 ? error.status : 500);

const sendJson = (res, status, payload) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(payload));
};

function readJsonBody(req) {
  return new Promise((resolvePromise, reject) => {
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
      reject(fail(415, 'нужен content-type: application/json'));
      return;
    }
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > BODY_LIMIT) chunks.length = 0;
      else chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > BODY_LIMIT) { reject(fail(413, `тело запроса больше ${BODY_LIMIT / 1024} КБ`)); return; }
      try { resolvePromise(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (error) { reject(fail(400, `тело запроса — не JSON: ${error.message}`)); }
    });
    req.on('error', (error) => reject(fail(400, `запрос не прочитан: ${error.message}`)));
  });
}

const requiredString = (body, name, max) => {
  const value = body[name];
  if (typeof value !== 'string' || value.trim() === '' || value.length > max) {
    throw fail(400, `поле «${name}» — непустая строка до ${max} знаков`);
  }
  return value.trim();
};

const optionalBool = (body, name) => {
  const value = body[name];
  if (value === undefined || value === null) return false;
  if (typeof value !== 'boolean') throw fail(400, `поле «${name}» должно быть логическим`);
  return value;
};

function normalizeDocTypes(value) {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.length > 16) throw fail(400, 'поле «doc_types» — массив до 16 типов ТНПА');
  const types = [];
  for (const item of value) {
    if (typeof item !== 'string') throw fail(400, 'типы ТНПА в «doc_types» — строки');
    const type = item.trim();
    if (!type) continue;
    if (type.length > 40) throw fail(400, 'тип ТНПА в «doc_types» длиннее 40 знаков');
    if (!types.includes(type)) types.push(type);
  }
  return types.length ? types : null;
}

function normalizeDoc(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw fail(400, 'поле «doc» — строка с шифром документа или null');
  const doc = value.trim();
  if (!doc) return null;
  if (doc.length > 160) throw fail(400, 'поле «doc» длиннее 160 знаков');
  return doc;
}

function normalizeHistory(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw fail(400, 'поле «history» — массив реплик');
  const rows = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const role = item.role === 'user' || item.role === 'assistant' ? item.role : '';
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    if (!role || !text) continue;
    rows.push({ role, text: text.slice(0, 4000) });
  }
  return rows.slice(-HISTORY_LIMIT);
}

/**
 * @param {{doc6: object, consultant: object, pollMs?: number, runTimeoutMs?: number, now?: () => number}} options
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, pathname: string, search: string) => Promise<boolean>}
 */
export function createAssistantRoutes({ doc6, consultant, pollMs = 2000, runTimeoutMs = 900_000, now = () => Date.now() }) {
  const runs = new Map();

  return async function assistantRoutes(req, res, pathname, search) {
    if (!pathname.startsWith('/api/assistant/')) return false;
    try {
      const method = req.method ?? 'GET';
      if (pathname === '/api/assistant/config') {
        if (method !== 'GET') throw fail(405, `метод ${method} не поддерживается`);
        sendJson(res, 200, { norm: { keyConfigured: doc6.keyConfigured === true }, docs: { agentId: consultant.agentId }, pollMs });
        return true;
      }
      if (pathname === '/api/assistant/norm/ask') {
        if (method !== 'POST') throw fail(405, `метод ${method} не поддерживается`);
        const body = await readJsonBody(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'ожидается JSON с полем question');
        const question = requiredString(body, 'question', 4000);
        const docTypes = normalizeDocTypes(body.doc_types);
        const doc = normalizeDoc(body.doc);
        const deep = optionalBool(body, 'deep');
        const tree = optionalBool(body, 'tree');
        const useHistory = optionalBool(body, 'use_history');
        if (deep && tree) throw fail(400, 'режимы «дип-ресерч» и «древо решений» несовместимы');
        const history = normalizeHistory(body.history);
        const payload = { question, doc_types: docTypes, doc, deep, tree, use_history: useHistory, history };
        sendJson(res, 200, await doc6.ask(payload));
        return true;
      }
      if (pathname === '/api/assistant/norm/deep') {
        if (method !== 'GET') throw fail(405, `метод ${method} не поддерживается`);
        const runId = new URLSearchParams(search).get('run') ?? '';
        if (!RUN_ID.test(runId)) throw fail(400, 'параметр run — идентификатор до 64 знаков');
        sendJson(res, 200, await doc6.deepState(runId));
        return true;
      }
      if (pathname === '/api/assistant/norm/docs') {
        if (method !== 'GET') throw fail(405, `метод ${method} не поддерживается`);
        sendJson(res, 200, await doc6.docs());
        return true;
      }
      if (pathname === '/api/assistant/norm/state') {
        if (method !== 'GET') throw fail(405, `метод ${method} не поддерживается`);
        sendJson(res, 200, await doc6.state());
        return true;
      }
      if (pathname === '/api/assistant/norm/figure') {
        if (method !== 'GET') throw fail(405, `метод ${method} не поддерживается`);
        const params = new URLSearchParams(search);
        const doc = params.get('doc') ?? '';
        const file = params.get('file') ?? '';
        if (!doc || doc.length > 160 || /[\\/\u0000-\u001f]/.test(doc) || doc.includes('..')) throw fail(400, 'параметр doc недопустим');
        if (!FIGURE_FILE.test(file)) throw fail(400, 'параметр file должен быть путём figures/<имя>.png|jpg');
        const image = await doc6.figure({ doc, file });
        res.writeHead(200, {
          'content-type': image.contentType,
          'content-length': String(image.bytes.length),
          'cache-control': image.cacheControl || 'private, max-age=3600',
        });
        res.end(image.bytes);
        return true;
      }
      if (pathname === '/api/assistant/doc/ask') {
        if (method !== 'POST') throw fail(405, `метод ${method} не поддерживается`);
        const body = await readJsonBody(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'ожидается JSON с полями question, quarter, house');
        const question = requiredString(body, 'question', 4000);
        const quarter = requiredString(body, 'quarter', 128);
        const house = requiredString(body, 'house', 128);
        const history = normalizeHistory(body.history);
        const { runId } = await consultant.start({ question, history, quarter, house });
        runs.set(runId, now());
        for (const key of runs.keys()) { if (runs.size <= 500) break; runs.delete(key); }
        sendJson(res, 201, { runId });
        return true;
      }
      if (pathname === '/api/assistant/doc/run') {
        if (method !== 'GET') throw fail(405, `метод ${method} не поддерживается`);
        const runId = new URLSearchParams(search).get('id') ?? '';
        if (!RUN_ID.test(runId)) throw fail(400, 'параметр id — идентификатор до 64 знаков');
        if (!runs.has(runId)) throw fail(404, `прогон ${runId} не найден — сервер эксперимента мог перезапускаться`);
        const startedAt = runs.get(runId);
        if (now() - startedAt > runTimeoutMs) {
          runs.delete(runId);
          const minutes = Math.max(1, Math.round(runTimeoutMs / 60000));
          sendJson(res, 200, { status: 'failed', error: `консультант не закончил за ${minutes} мин` });
          return true;
        }
        const state = await consultant.run(runId);
        if (state.status === 'done' || state.status === 'failed') runs.delete(runId);
        sendJson(res, 200, state);
        return true;
      }
      throw fail(404, 'маршрут ассистента не найден');
    } catch (error) {
      sendJson(res, statusOf(error), { error: error?.message || 'ошибка маршрута ассистента' });
      return true;
    }
  };
}
```

- [ ] **Step 4: Запустить тесты**

Run: `node --test tz-demo/experimental/test/assistant.test.mjs`
Expected: PASS — 6 тестов.

---

### Task 4: Рендерер ответов `assistant-render.js`

**Files:**
- Create: `tz-demo/experimental/assistant-render.js`
- Test: `tz-demo/experimental/test/assistant-render.test.mjs`

**Interfaces:**
- Produces: `window.TZAssistantRender = { esc, att, md, normAnswerHtml, docsAnswerHtml, errorHtml, citationQuery, srcQuery }`.
- `md(src, { mode: 'norm'|'docs', sources })` → HTML; `normAnswerHtml(response)` → HTML ответа DOC6 (цитаты, источники, фрагменты, галерея, предупреждения, подвал); `docsAnswerHtml(answer)` → HTML ответа консультанта; `citationQuery(el)` → строка прямого запроса или `null`.

- [ ] **Step 1: Написать падающий тест рендерера**

Создать `tz-demo/experimental/test/assistant-render.test.mjs`:

```js
// Рендерер ответов ассистента: markdown, подсветка, цитаты DOC6, источники, галерея,
// переписывание URL картинок на прокси и экранирование недоверенного текста.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const RENDER = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'assistant-render.js'), 'utf8');

function openRender(url = 'http://127.0.0.1:8770/index.html') {
  const dom = new JSDOM(`<!DOCTYPE html><html><body><script>${RENDER}</script></body></html>`, {
    url,
    runScripts: 'dangerously',
  });
  return { window: dom.window, R: dom.window.TZAssistantRender };
}

test('md: заголовки, списки, таблицы, код, ссылки, mark и экранирование', () => {
  const { R } = openRender();
  const html = R.md('## Заголовок\n\n- один\n- два\n\n| Ключ | Значение |\n|---|---|\n| A | **1** |\n\n```js\nconst a = 1 < 2;\n```\n\n[сайт](https://example.com) <script>alert(1)</script> !важно!', { mode: 'docs' });
  assert.match(html, /<h4>Заголовок<\/h4>/);
  assert.match(html, /<ul><li>один<\/li><li>два<\/li><\/ul>/);
  assert.match(html, /<table>.*<th>Ключ<\/th>.*<td>A<\/td><td><b>1<\/b><\/td>/s);
  assert.match(html, /<div class="as-cb">.*<code>const a = 1 &lt; 2;<\/code>/s);
  assert.match(html, /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer">сайт<\/a>/);
  assert.match(html, /<mark>важно<\/mark>/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /data-copy="const a = 1 &lt; 2;"/);
});

test('normAnswerHtml: цитаты, mark, источники, галерея и переписывание ссылок', () => {
  const { R } = openRender();
  const response = {
    answer: 'См. *(СН 2.04.01-2020, п.15.1, стр.36)* [1] и [1]. !Жёсткое требование!',
    found: true,
    sources: [
      { code: 'СН 2.04.01-2020', title: 'Защита от шума', prefix: 'п.', num: '15.1', page: 36 },
      { code: 'ТКП 45-2.04-153-2009', prefix: 'п.', num: '5.2', page: 8, cancelled: '01.11.2018', replaced_by: 'СН 2.04.01-2020' },
    ],
    figures: [{ token: 'рис. 7.1', image: '/figure?doc=cn_20401&file=figures/img_1.png' }],
    hits: [{ token: '[СН 2.04.01-2020, п.15.1, стр.36]', kind: 'point', page_printed: 36, snippet: 'Допускаемый уровень шума' }],
    meta: { total_s: 4.2, retrieve_s: 0.4, llm_s: 3.1, usage: { total_tokens: 950 } },
    dropped_citations: ['СН 9.99.99-2020, п.1'],
  };
  const html = R.normAnswerHtml(response);
  assert.match(html, /class="as-cite as-citelink"[^>]*data-q="СН 2\.04\.01-2020, п\.15\.1, стр\.36"/);
  assert.match(html, /<i>\(СН 2\.04\.01-2020, п\.15\.1, стр\.36\)<\/i> <b>\[1\]<\/b>/);
  assert.match(html, /<mark>Жёсткое требование<\/mark>/);
  assert.match(html, /<div class="as-srcs"><div class="as-srcs-h">Источники<\/div>/);
  assert.match(html, /data-q="ТКП 45-2\.04-153-2009, п\.5\.2"/);
  assert.match(html, /отменён с 01\.11\.2018/);
  assert.match(html, /src="\/api\/assistant\/norm\/figure\?doc=cn_20401&amp;file=figures%2Fimg_1\.png"/);
  assert.match(html, /Отброшены цитаты вне контекста: СН 9\.99\.99-2020, п\.1/);
  assert.match(html, /всего 4\.2 с \(поиск 0\.4 с · LLM 3\.1 с\)/);
  assert.match(html, /950 токенов/);
  assert.match(html, /Найденные фрагменты \(1\)/);
  const dom = new JSDOM(`<div class="as-bubble">${html}</div>`);
  const first = dom.window.document.querySelector('.as-citelink');
  assert.equal(R.citationQuery(first), 'СН 2.04.01-2020, п.15.1, стр.36');
});

test('docsAnswerHtml: markdown, вложения NW через прокси и ссылки', () => {
  const { R } = openRender('http://127.0.0.1:8770/index.html?quarter=7');
  const html = R.docsAnswerHtml('**Ответ:** толщина 150 мм (АР, лист 14).\n\n![Схема](/api/nw/attachment?path=img/1.png)\n\n[лист](https://example.com/a?x=1&y=2)');
  assert.match(html, /<div class="as-md">/);
  assert.match(html, /<b>Ответ:<\/b> толщина 150 мм/);
  assert.match(html, /<img class="as-embed" src="\/api\/nw\/attachment\?path=img%2F1\.png"/);
  assert.match(html, /href="https:\/\/example\.com\/a\?x=1&amp;y=2" target="_blank" rel="noopener noreferrer"/);
  assert.equal(R.errorHtml('<bad>').includes('&lt;bad&gt;'), true);
  assert.equal(R.srcQuery({ code: 'СН 2.04.01-2020', prefix: 'титул' }), 'СН 2.04.01-2020');
  assert.equal(R.srcQuery({ code: 'СН 2.04.01-2020', prefix: 'п.', num: '15.1' }), 'СН 2.04.01-2020, п.15.1');
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node --test tz-demo/experimental/test/assistant-render.test.mjs`
Expected: FAIL — `ENOENT` для `assistant-render.js`.

- [ ] **Step 3: Реализовать `assistant-render.js`**

```js
// Рендерер ответов ассистента: markdown, цитаты DOC6, источники, фрагменты, галерея и графики.
// Классический скрипт: выставляет window.TZAssistantRender и не зависит от сборки и фреймворков.
(function (global) {
  'use strict';

  const WARN_ICON = '<svg class="as-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 1.8 14.4 13H1.6Z"/><path d="M8 6v3.2"/><path d="M8 11.4h.01"/></svg>';
  const COPY_ICON = '<svg class="as-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5.2" y="5.2" width="8.3" height="8.3" rx="1.4"/><path d="M10.8 5.2V3.6a1.2 1.2 0 0 0-1.2-1.2H3.6a1.2 1.2 0 0 0-1.2 1.2v6a1.2 1.2 0 0 0 1.2 1.2h1.6"/></svg>';
  const DEEP_STEP_NAMES = {
    plan: 'план', direct: 'прямые ссылки', search: 'поиск', reflect: 'оценка полноты',
    search2: 'дозапрос', compute: 'расчёт (код)', synthesize: 'синтез ответа', done: 'готово', error: 'ошибка',
  };
  const TOKEN_RE = /!\[([^\]]*)\]\(([^)\s]+)\)|\[([^\]\n]{1,160})\]\(([^)\s]+)\)|\*\*([^*\n]+)\*\*|`([^`\n]+)`|!([^!\n]{2,300})!|\*\(([^)\n]{2,200})\)\s*\*\s*\[(\d+)\]|\[(\d+)\]/g;

  const esc = (value) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const att = (value) => esc(value).replace(/"/g, '&quot;');
  const baseHref = () => (typeof location !== 'undefined' && location.href ? location.href : 'http://127.0.0.1:8770/');

  function safeLinkUrl(raw) {
    const value = String(raw ?? '').trim();
    if (!value) return '';
    if (/^https?:\/\//i.test(value)) return value;
    if (value.startsWith('/') && !value.startsWith('//')) return value;
    if (value.startsWith('#')) return value;
    return '';
  }

  function rewriteImageUrl(raw, mode) {
    const value = String(raw ?? '').trim();
    if (!value) return '';
    if (/^data:image\//i.test(value)) return value;
    let parsed;
    const base = baseHref();
    try { parsed = new URL(value, base); } catch { return ''; }
    if (mode === 'norm') {
      if (parsed.pathname === '/figure' || parsed.pathname === '/api/assistant/norm/figure') {
        const query = new URLSearchParams();
        for (const key of ['doc', 'file']) {
          const item = parsed.searchParams.get(key);
          if (item) query.set(key, item);
        }
        return `/api/assistant/norm/figure?${query.toString()}`;
      }
      if (parsed.origin === new URL(base).origin) return parsed.pathname + parsed.search;
      return /^https?:\/\//i.test(value) ? value : '';
    }
    if (mode === 'docs') {
      if (/\/api\/nw\/attachment$/.test(parsed.pathname)) {
        const path = parsed.searchParams.get('path');
        if (path) return `/api/nw/attachment?path=${encodeURIComponent(path)}`;
      }
      if (parsed.origin === new URL(base).origin) return parsed.pathname + parsed.search + parsed.hash;
      return /^https?:\/\//i.test(value) ? value : '';
    }
    return /^(https?:\/\/|\/)/i.test(value) ? value : '';
  }

  function srcQuery(source) {
    if (!source || !source.code) return null;
    if (source.num) return `${source.code}, ${source.prefix || ''}${source.num}`;
    return source.prefix === 'титул' ? source.code : `${source.code}, ${source.prefix || ''}`;
  }

  function inline(source, sources, mode) {
    const text = String(source ?? '');
    let out = '';
    let last = 0;
    TOKEN_RE.lastIndex = 0;
    let match;
    while ((match = TOKEN_RE.exec(text))) {
      out += esc(text.slice(last, match.index));
      last = match.index + match[0].length;
      if (match[2] !== undefined) {
        const url = rewriteImageUrl(match[2], mode);
        out += url
          ? `<img class="as-embed" src="${att(url)}" alt="${att(match[1])}" loading="lazy">`
          : esc(match[0]);
      } else if (match[4] !== undefined) {
        const url = safeLinkUrl(match[4]);
        out += url
          ? `<a href="${att(url)}" target="_blank" rel="noopener noreferrer">${esc(match[3])}</a>`
          : esc(match[0]);
      } else if (match[5] !== undefined) {
        out += `<b>${esc(match[5])}</b>`;
      } else if (match[6] !== undefined) {
        out += `<code>${esc(match[6])}</code>`;
      } else if (match[7] !== undefined) {
        out += `<mark>${esc(match[7])}</mark>`;
      } else if (match[8] !== undefined) {
        if (mode !== 'norm') { out += esc(match[0]); continue; }
        out += `<span class="as-cite as-citelink" role="button" tabindex="0" data-q="${att(match[8])}" title="Открыть ссылку напрямую (без LLM)"><i>(${esc(match[8])})</i> <b>[${esc(match[9])}]</b></span>`;
      } else if (match[10] !== undefined) {
        if (mode !== 'norm') { out += esc(match[0]); continue; }
        const sourceRow = Array.isArray(sources) ? sources[Number(match[10]) - 1] : null;
        const query = sourceRow ? srcQuery(sourceRow) : null;
        out += `<span class="as-cite as-citelink" role="button" tabindex="0"${query ? ` data-q="${att(query)}"` : ''} title="Открыть источник напрямую (без LLM)">[${esc(match[10])}]</span>`;
      }
    }
    out += esc(text.slice(last));
    return out;
  }

  function mdTable(rows, sources, mode) {
    const split = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, '|').trim());
    const cells = rows.map(split);
    let html = '<div class="as-table-wrap"><table><tr>' + cells[0].map((cell) => `<th>${inline(cell, sources, mode)}</th>`).join('') + '</tr>';
    for (let index = 1; index < cells.length; index += 1) {
      if (cells[index].every((cell) => /^:?-{2,}:?$/.test(cell.trim()))) continue;
      html += '<tr>' + cells[index].map((cell) => `<td>${inline(cell, sources, mode)}</td>`).join('') + '</tr>';
    }
    return `${html}</table></div>`;
  }

  function codeBlockHtml(fence) {
    const code = fence.lines.join('\n');
    return `<div class="as-cb"><div class="as-cb-head"><span>${fence.lang ? esc(fence.lang) : 'код'}</span><button type="button" class="as-cb-copy" data-copy="${att(code)}" title="Скопировать код">${COPY_ICON}Копировать</button></div><pre><code>${esc(code)}</code></pre></div>`;
  }

  function md(source, options = {}) {
    const text = String(source ?? '');
    const mode = options.mode === 'docs' ? 'docs' : 'norm';
    const sources = Array.isArray(options.sources) ? options.sources : [];
    const out = [];
    let listTag = null;
    let table = [];
    let fence = null;
    const flushList = () => { if (listTag) { out.push(`</${listTag}>`); listTag = null; } };
    const flushTable = () => { if (table.length) { out.push(mdTable(table, sources, mode)); table = []; } };
    const renderInline = (value) => inline(value, sources, mode);
    for (const line of text.split(/\r?\n/)) {
      const fenceLine = line.match(/^\s*```(\w*)\s*$/);
      if (fenceLine) {
        if (fence) { out.push(codeBlockHtml(fence)); fence = null; }
        else { flushList(); flushTable(); fence = { lang: fenceLine[1], lines: [] }; }
        continue;
      }
      if (fence) { fence.lines.push(line); continue; }
      if (/^\s*\$\$.+\$\$\s*$/.test(line)) {
        flushList(); flushTable();
        out.push(`<div class="as-math">${esc(line.trim())}</div>`);
        continue;
      }
      if (/^\s*\|.*\|\s*$/.test(line)) { flushList(); table.push(line); continue; }
      flushTable();
      const heading = line.match(/^\s*(#{1,4})\s+(.*)$/);
      if (heading) {
        flushList();
        const level = Math.min(5, heading[1].length + 2);
        out.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
        continue;
      }
      const quote = line.match(/^\s*>\s?(.*)$/);
      if (quote) { flushList(); out.push(`<blockquote>${renderInline(quote[1])}</blockquote>`); continue; }
      const item = line.match(/^\s*(?:([-*])|(\d+)[.)])\s+(.*)$/);
      if (item) {
        const tag = item[1] ? 'ul' : 'ol';
        if (listTag !== tag) { flushList(); out.push(`<${tag}>`); listTag = tag; }
        out.push(`<li>${renderInline(item[3])}</li>`);
        continue;
      }
      flushList();
      if (line.trim()) out.push(`<p>${renderInline(line)}</p>`);
    }
    if (fence) out.push(codeBlockHtml(fence));
    flushList(); flushTable();
    return out.join('') || '<p></p>';
  }

  function deepReportHtml(meta) {
    const rows = [];
    if (Array.isArray(meta.subqueries) && meta.subqueries.length) rows.push(`<div><b>План поиска:</b> ${esc(meta.subqueries.join(' · '))}</div>`);
    if (Array.isArray(meta.direct) && meta.direct.length) rows.push(`<div><b>Прямые ссылки:</b> ${esc(meta.direct.join(' · '))}</div>`);
    if (Array.isArray(meta.followups) && meta.followups.length) rows.push(`<div><b>Дозапрос:</b> ${esc(meta.followups.join(' · '))}</div>`);
    if (meta.compute) rows.push(`<div><b>Расчёт:</b> ${meta.compute.ok ? esc(meta.compute.summary || 'готово') + (meta.compute.chart ? ' · график приложен' : '') : 'не получился — ' + esc(meta.compute.error || '?')} (${esc(meta.compute.seconds ?? '?')} с)</div>`);
    const steps = (Array.isArray(meta.steps) ? meta.steps : []).map((step) => `<li><span>${esc(DEEP_STEP_NAMES[step?.name] || step?.name || '')}</span> ${esc(step?.detail || '')}${step?.seconds != null ? ` · ${esc(step.seconds)} с` : ''}</li>`).join('');
    return `<div class="as-meta"><details><summary>Как исследовалось (${esc(meta.llm_calls ?? '?')} вызова LLM · поиск ${esc(meta.retrieve_s ?? '?')} с · LLM ${esc(meta.llm_s ?? '?')} с)</summary>${rows.join('')}<ul class="as-dsteps">${steps}</ul></details></div>`;
  }

  function normAnswerHtml(response) {
    if (!response || typeof response !== 'object') return '';
    if (response.error) return errorHtml(response.error);
    const sources = Array.isArray(response.sources) ? response.sources : [];
    let html = response.answer === null
      ? '<p class="as-thinking">Режим «только поиск» — LLM не вызывался, показаны найденные фрагменты.</p>'
      : `<div class="as-md">${md(response.answer || 'Не нашёл в корпусе.', { mode: 'norm', sources })}</div>`;
    const warnings = [];
    if (Array.isArray(response.dropped_citations) && response.dropped_citations.length) {
      warnings.push('Отброшены цитаты вне контекста: ' + response.dropped_citations.join('; '));
    }
    if (Array.isArray(response.grounding_issues) && response.grounding_issues.length) {
      warnings.push('Замечания к опоре на источники: ' + response.grounding_issues.map((item) => (typeof item === 'string' ? item : JSON.stringify(item))).join('; '));
    }
    if (warnings.length) html += `<p class="as-warn">${WARN_ICON}<span>${esc(warnings.join(' '))}</span></p>`;
    if (typeof response.chart_png === 'string' && response.chart_png) {
      html += `<div class="as-figrow"><a href="${att(response.chart_png)}" target="_blank" rel="noopener noreferrer"><img src="${att(response.chart_png)}" alt="График расчёта" loading="lazy"></a><div class="as-figcap">График расчёта — открыть в полном размере</div></div>`;
    }
    if (response.found !== false) {
      for (const figure of Array.isArray(response.figures) ? response.figures : []) {
        const src = rewriteImageUrl(figure?.image, 'norm');
        if (!src) continue;
        html += `<div class="as-figrow"><a href="${att(src)}" target="_blank" rel="noopener noreferrer"><img src="${att(src)}" alt="${att(figure.token || 'рисунок')}" loading="lazy"></a><div class="as-figcap">${esc(figure.token || 'рисунок')} — открыть в полном размере</div></div>`;
      }
    }
    if (sources.length) {
      const items = sources.map((source) => {
        const query = srcQuery(source);
        let text = `<span class="as-tok">${esc(source.code)}</span>`;
        if (source.title) text += ` <span class="as-ttl">«${esc(source.title)}»</span>`;
        text += `, ${esc(source.prefix || '')}${esc(source.num || '')}`;
        if (source.page) text += `, стр.${esc(source.page)}`;
        if (source.archive) text += ` <span class="as-arch">ред. ${esc(source.archive)} · архив</span>`;
        if (source.cancelled) {
          const title = 'документ не действует' + (source.replaced_by ? ' — заменён: ' + source.replaced_by : '');
          text += ` <span class="as-cnl" title="${att(title)}">отменён с ${esc(source.cancelled)}</span>`;
        }
        return query
          ? `<li class="as-citelink" role="button" tabindex="0" data-q="${att(query)}" title="Открыть напрямую (без LLM)">${text}</li>`
          : `<li>${text}</li>`;
      }).join('');
      html += `<div class="as-srcs"><div class="as-srcs-h">Источники</div><ol>${items}</ol></div>`;
    }
    const meta = response.meta && typeof response.meta === 'object' ? response.meta : {};
    if (meta.route === 'deep') html += deepReportHtml(meta);
    const bits = [];
    if (meta.total_s != null) {
      const parts = [];
      if (meta.retrieve_s != null) parts.push(`поиск ${meta.retrieve_s} с`);
      if (meta.llm_s != null) parts.push(`LLM ${meta.llm_s} с`);
      bits.push(`всего ${meta.total_s} с` + (parts.length ? ` (${parts.join(' · ')})` : ''));
    }
    if (meta.usage && meta.usage.total_tokens != null) bits.push(`${esc(meta.usage.total_tokens)} токенов`);
    if (Array.isArray(meta.doc_types) && meta.doc_types.length) bits.push(`типы: ${esc(meta.doc_types.join(', '))}`);
    if (meta.doc) bits.push(`документ: ${esc(meta.doc)}`);
    const hitsList = Array.isArray(response.hits) ? response.hits : [];
    const hits = hitsList.map((hit) => {
      const token = String(hit?.token || '');
      const direct = /^\[(.+)\]$/.test(token) ? token.slice(1, -1).trim() : null;
      const image = hit?.image ? rewriteImageUrl(hit.image, 'norm') : '';
      const kind = `· ${esc(hit?.kind || '')}${hit?.page_printed != null ? ` · стр.${esc(hit.page_printed)}` : ''}${hit?.status ? ` <span class="as-cnl" title="документ не действует — требования не применяются">${esc(hit.status)}</span>` : ''}`;
      return `<li>${direct
        ? `<span class="as-tok as-citelink" role="button" tabindex="0" data-q="${att(direct)}" title="Открыть напрямую (без LLM)">${esc(token)}</span>`
        : `<span class="as-tok">${esc(token)}</span>`} <span class="as-kind">${kind}</span><br><span class="as-hit-snippet">${esc(hit?.snippet || '')}</span>${image ? `<a href="${att(image)}" target="_blank" rel="noopener noreferrer"><img class="as-figthumb" src="${att(image)}" loading="lazy" alt="рисунок"></a>` : ''}</li>`;
    }).join('');
    if (bits.length || hitsList.length) {
      html += `<div class="as-meta"><div>${bits.join(' · ')}</div><details><summary>Найденные фрагменты (${hitsList.length})</summary><ul class="as-hits">${hits}</ul></details></div>`;
    }
    return html;
  }

  function docsAnswerHtml(answer) {
    return `<div class="as-md">${md(answer || '', { mode: 'docs' })}</div>`;
  }

  function errorHtml(message) {
    return `<p class="as-warn">${WARN_ICON}<span>${esc(message)}</span></p>`;
  }

  function citationQuery(element) {
    if (!element) return null;
    const attr = typeof element.getAttribute === 'function' ? element.getAttribute('data-q') : '';
    if (attr && attr.trim()) return attr.trim();
    const text = String(element.textContent || '').trim();
    let match = text.match(/^\((.+)\)\s*\[\d+\]$/);
    if (match) return match[1].trim();
    match = text.match(/^\((.+)\)$/);
    return match ? match[1].trim() : null;
  }

  global.TZAssistantRender = { esc, att, md, normAnswerHtml, docsAnswerHtml, errorHtml, citationQuery, srcQuery };
})(window);
```

- [ ] **Step 4: Запустить тест**

Run: `node --test tz-demo/experimental/test/assistant-render.test.mjs`
Expected: PASS — 3 теста.

---

### Task 5: Интерфейс ассистента (`assistant.css`, `assistant.js`) и JSDOM-тесты

**Files:**
- Create: `tz-demo/experimental/assistant.css`
- Create: `tz-demo/experimental/assistant.js`
- Test: `tz-demo/experimental/test/assistant-page.test.mjs`

**Interfaces:**
- Consumes: `window.TZAssistantRender` из Task 4 (`normAnswerHtml`, `docsAnswerHtml`, `errorHtml`, `citationQuery`), маршруты `/api/assistant/*` из Task 3 и существующий прокси `/api/uploads/houses`, `/api/upload`-ответы и `/api/nw/attachment`.
- Produces: глобальный авто-монтируемый оверлей (`#tz-assistant-root`, `#as-fab`, `#as-panel`), хранилище `localStorage['tz-assistant-v1']`, интерфейс двух режимов, запросы и история.

- [ ] **Step 1: Создать стили `assistant.css`**

```css
/* Стили ассистента: плавающая кнопка, правая выдвижная панель, лента, инструменты, каталог и история. */
.as-root { position: relative; z-index: 1000; font-family: var(--font, "Segoe UI Variable Text", "Segoe UI", Roboto, Arial, sans-serif); color: var(--ink, #0f1b2d); }
.as-root [hidden] { display: none !important; }
body.as-assistant-locked { overflow: hidden; }

.as-fab { position: fixed; right: 20px; bottom: 20px; z-index: 1000; display: grid; place-items: center; width: 56px; height: 56px; padding: 0; border: 0; border-radius: 50%; background: linear-gradient(135deg, var(--accent-strong, #1565c0), var(--accent, #1e88e5)); color: #fff; box-shadow: 0 10px 24px rgba(21, 101, 192, .34), 0 2px 6px rgba(15, 27, 45, .16); cursor: pointer; transition: transform .16s ease, box-shadow .16s ease; }
.as-fab:hover { transform: translateY(-1px); box-shadow: 0 14px 28px rgba(21, 101, 192, .38), 0 3px 8px rgba(15, 27, 45, .18); }
.as-fab:active { transform: translateY(0); }
.as-fab svg { width: 27px; height: 27px; }
.as-fab:focus-visible, .as-panel :focus-visible { outline: 2px solid var(--accent, #1e88e5); outline-offset: 2px; }

.as-backdrop { position: fixed; inset: 0; z-index: 1001; background: rgba(15, 27, 45, .34); animation: as-fade .16s ease; }
.as-panel { position: fixed; top: 0; right: 0; bottom: 0; z-index: 1002; display: flex; flex-direction: column; width: min(480px, 100vw); background: #fff; box-shadow: -10px 0 34px rgba(15, 27, 45, .2); animation: as-slide-in .2s ease; outline: none; }
@keyframes as-fade { from { opacity: 0; } }
@keyframes as-slide-in { from { transform: translateX(100%); } }

.as-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 14px 16px 12px; border-bottom: 1px solid var(--line, #dfe5ec); background: linear-gradient(180deg, #f7fbff 0%, #fff 100%); }
.as-brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
.as-mark { display: inline-grid; flex: none; place-items: center; width: 36px; height: 36px; border-radius: 12px; background: linear-gradient(135deg, var(--accent-strong, #1565c0), var(--accent, #1e88e5)); color: #fff; box-shadow: 0 4px 12px rgba(21, 101, 192, .25); }
.as-mark svg { width: 20px; height: 20px; }
.as-title { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.2; }
.as-sub { margin: 2px 0 0; color: var(--ink-3, #66768c); font-size: 11.5px; line-height: 1.3; }
.as-head-actions { display: flex; flex: none; align-items: center; gap: 4px; }
.as-headbtn, .as-iconbtn { display: inline-flex; align-items: center; gap: 5px; min-height: 30px; padding: 0 8px; border: 1px solid transparent; border-radius: 7px; background: transparent; color: var(--ink-2, #3b4a60); font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap; }
.as-headbtn:hover, .as-iconbtn:hover { border-color: var(--line-strong, #c6d0dc); background: var(--surface, #fff); color: var(--accent-strong, #1565c0); }
.as-iconbtn { width: 30px; padding: 0; justify-content: center; }
.as-headbtn svg, .as-iconbtn svg { width: 15px; height: 15px; }

.as-tabs { display: flex; gap: 4px; padding: 8px 12px; border-bottom: 1px solid var(--line, #dfe5ec); background: var(--bg, #f4f6f9); }
.as-tab { flex: 1 1 0; min-height: 34px; padding: 0 10px; border: 0; border-radius: 8px; background: transparent; color: var(--ink-3, #66768c); font-size: 13px; font-weight: 600; cursor: pointer; }
.as-tab:hover { color: var(--accent-strong, #1565c0); }
.as-tab[aria-selected="true"] { background: #fff; color: var(--accent-strong, #1565c0); box-shadow: 0 1px 3px rgba(15, 27, 45, .12); }

.as-history { flex: none; max-height: 220px; overflow: auto; padding: 8px 12px; border-bottom: 1px solid var(--line, #dfe5ec); background: #f8fafc; }
.as-history-head { margin: 0 0 6px; color: var(--ink-3, #66768c); font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; }
.as-history-row { display: flex; align-items: center; gap: 4px; border-radius: 7px; }
.as-history-row.is-active { background: var(--accent-tint, #e6f2fd); }
.as-history-open { display: flex; flex: 1; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; padding: 5px 8px; border: 0; background: transparent; color: inherit; text-align: left; cursor: pointer; }
.as-history-title { overflow: hidden; font-size: 12.5px; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
.as-history-date { flex: none; color: var(--ink-3, #66768c); font-size: 11px; }
.as-history-del { display: inline-grid; flex: none; place-items: center; width: 26px; height: 26px; border: 0; border-radius: 6px; background: transparent; color: var(--ink-3, #66768c); cursor: pointer; }
.as-history-del:hover { background: var(--fail-bg, #fbe8e8); color: var(--fail-ink, #b12f2f); }
.as-history-del svg { width: 14px; height: 14px; }
.as-history-empty { margin: 4px 0; color: var(--ink-3, #66768c); font-size: 12.5px; }

.as-toolbar { flex: none; display: grid; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--line, #dfe5ec); background: #f8fafc; font-size: 12.5px; }
.as-tool-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.as-tool-label { color: var(--ink-3, #66768c); font-size: 11.5px; white-space: nowrap; }
.as-field { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.as-field span { color: var(--ink-3, #66768c); font-size: 11.5px; white-space: nowrap; }
.as-field select { min-width: 0; max-width: 150px; min-height: 30px; padding: 2px 6px; border: 1px solid var(--line-strong, #c6d0dc); border-radius: 6px; background: #fff; color: var(--ink, #0f1b2d); font-size: 12.5px; }
.as-chips, .as-seg-group { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.as-chip { min-height: 26px; padding: 0 10px; border: 1px solid var(--line-strong, #c6d0dc); border-radius: 999px; background: #fff; color: var(--ink-2, #3b4a60); font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap; }
.as-chip:hover { border-color: var(--accent, #1e88e5); color: var(--accent-strong, #1565c0); }
.as-chip.is-on { border-color: var(--accent-strong, #1565c0); background: var(--accent-strong, #1565c0); color: #fff; }
.as-chip-n { margin-left: 4px; font-weight: 400; opacity: .75; }
.as-seg { min-height: 28px; padding: 0 9px; border: 1px solid var(--line-strong, #c6d0dc); border-radius: 6px; background: #fff; color: var(--ink-2, #3b4a60); font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap; }
.as-seg.is-on { border-color: var(--accent-strong, #1565c0); background: var(--accent-tint, #e6f2fd); color: var(--accent-strong, #1565c0); }
.as-toggle { display: inline-flex; align-items: center; gap: 5px; color: var(--ink-2, #3b4a60); font-size: 12px; white-space: nowrap; cursor: pointer; }
.as-toggle input { accent-color: var(--accent, #1e88e5); }
.as-toolbtn { display: inline-flex; align-items: center; gap: 5px; min-height: 28px; padding: 0 10px; border: 1px solid var(--line-strong, #c6d0dc); border-radius: 6px; background: #fff; color: var(--ink, #0f1b2d); font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap; }
.as-toolbtn:hover { border-color: var(--accent, #1e88e5); color: var(--accent-strong, #1565c0); }
.as-toolbtn svg { width: 14px; height: 14px; }
.as-docchip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 4px 2px 9px; border: 1px solid var(--accent, #1e88e5); border-radius: 999px; background: var(--accent-tint, #e6f2fd); color: var(--accent-strong, #1565c0); font-family: var(--mono, Consolas, monospace); font-size: 11.5px; font-weight: 600; }
.as-docchip button { width: 18px; height: 18px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: inherit; cursor: pointer; line-height: 1; }
.as-docchip button:hover { color: var(--fail-ink, #b12f2f); }
.as-hint { padding: 1px 7px; border-radius: 999px; background: var(--manual-bg, #fbf0da); color: var(--manual-ink, #8a5714); font-size: 11px; }
.as-toolbar-err { color: var(--fail-ink, #b12f2f); font-size: 12px; }
.as-linkbtn { padding: 0; border: 0; background: transparent; color: var(--accent-strong, #1565c0); font-size: inherit; font-weight: 600; cursor: pointer; text-decoration: underline; }

.as-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; background: var(--bg, #f4f6f9); }
.as-messages { display: flex; flex-direction: column; gap: 12px; padding: 14px; }
.as-msg { display: flex; gap: 8px; animation: as-rise .16s ease; }
@keyframes as-rise { from { opacity: 0; transform: translateY(4px); } }
.as-msg.as-user { justify-content: flex-end; }
.as-ava { display: inline-grid; flex: none; place-items: center; width: 28px; height: 28px; margin-top: 1px; border-radius: 50%; color: #fff; }
.as-ava-bot { background: linear-gradient(135deg, var(--accent-strong, #1565c0), var(--accent, #1e88e5)); }
.as-ava svg { width: 15px; height: 15px; }
.as-mbody { display: flex; flex-direction: column; min-width: 0; max-width: 90%; }
.as-bubble { padding: 9px 12px; border-radius: 13px; font-size: 13.5px; line-height: 1.48; overflow-wrap: anywhere; }
.as-bubble-user { border-bottom-right-radius: 4px; background: linear-gradient(135deg, var(--accent-strong, #1565c0), var(--accent, #1e88e5)); color: #fff; box-shadow: 0 1px 3px rgba(15, 27, 45, .12); }
.as-user-text { white-space: pre-wrap; }
.as-user-object { display: block; margin-top: 4px; color: rgba(255, 255, 255, .78); font-size: 11px; }
.as-bubble-bot { max-width: 100%; border: 1px solid var(--line, #dfe5ec); border-bottom-left-radius: 4px; background: #fff; box-shadow: 0 1px 2px rgba(15, 27, 45, .05); }
.as-bubble-user, .as-bubble-bot { min-width: 0; }

.as-md p { margin: .35em 0; }
.as-md h3, .as-md h4, .as-md h5 { margin: .6em 0 .25em; font-weight: 600; line-height: 1.25; }
.as-md h3 { font-size: 15px; } .as-md h4 { font-size: 14px; } .as-md h5 { font-size: 13px; }
.as-md ul, .as-md ol { margin: .3em 0; padding-left: 1.35em; }
.as-md li { margin: .15em 0; }
.as-md blockquote { margin: .45em 0; padding: 4px 10px; border-left: 3px solid var(--accent, #1e88e5); background: #f8fafc; color: var(--ink-2, #3b4a60); }
.as-md code { padding: 0 4px; border-radius: 4px; background: #edf2f8; font-family: var(--mono, Consolas, monospace); font-size: 12.5px; }
.as-md mark { padding: 0 3px; border-radius: 4px; background: #ffe08a; color: var(--ink, #0f1b2d); font-weight: 600; }
.as-md a { color: var(--accent-strong, #1565c0); text-decoration: underline; }
.as-md img.as-embed { display: block; max-width: 100%; height: auto; margin: .45em 0; border: 1px solid var(--line, #dfe5ec); border-radius: 7px; background: #fff; padding: 3px; }
.as-math { margin: .45em 0; overflow-x: auto; font-family: var(--mono, Consolas, monospace); }
.as-table-wrap { max-width: 100%; overflow-x: auto; margin: .5em 0; }
.as-md table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.as-md th, .as-md td { padding: 4px 7px; border: 1px solid var(--line, #dfe5ec); text-align: left; vertical-align: top; }
.as-md th { background: var(--accent-tint, #e6f2fd); font-weight: 600; }
.as-cb { margin: .5em 0; overflow: hidden; border: 1px solid var(--line, #dfe5ec); border-radius: 8px; background: #f3f6fa; }
.as-cb-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 3px 6px 3px 9px; border-bottom: 1px solid var(--line, #dfe5ec); color: var(--ink-3, #66768c); font-size: 11px; }
.as-cb-copy { display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border: 0; border-radius: 5px; background: transparent; color: var(--ink-3, #66768c); font-size: 11px; cursor: pointer; }
.as-cb-copy:hover { background: #fff; color: var(--accent-strong, #1565c0); }
.as-cb-copy .as-icon { width: 12px; height: 12px; }
.as-cb pre { margin: 0; padding: 8px 10px; overflow-x: auto; }
.as-cb code { padding: 0; background: transparent; font-size: 12px; line-height: 1.5; }

.as-cite { padding: 0 3px; border-radius: 4px; background: #fff3c2; font-family: var(--mono, Consolas, monospace); font-size: 11.5px; white-space: nowrap; }
.as-citelink { cursor: pointer; }
.as-cite.as-citelink, .as-srcs li.as-citelink, .as-hits .as-tok.as-citelink { border-bottom: 1px dotted currentColor; }
.as-cite.as-citelink:hover, .as-srcs li.as-citelink:hover, .as-hits .as-tok.as-citelink:hover { text-decoration: underline; }
.as-srcs { margin-top: 8px; }
.as-srcs-h { margin-bottom: 3px; color: var(--ink-3, #66768c); font-size: 10.5px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; }
.as-srcs ol { margin: 0; padding: 0; list-style: none; counter-reset: as-src; }
.as-srcs li { position: relative; margin: 4px 0; padding-left: 25px; font-size: 12.5px; }
.as-srcs li::before { content: counter(as-src); counter-increment: as-src; position: absolute; left: 0; top: 1px; padding: 0 5px; border-radius: 4px; background: var(--accent-tint, #e6f2fd); color: var(--accent-strong, #1565c0); font-size: 10.5px; font-weight: 700; }
.as-tok { font-family: var(--mono, Consolas, monospace); font-size: 12px; }
.as-ttl { font-style: italic; }
.as-arch { margin-left: 4px; padding: 0 4px; border: 1px solid var(--accent-tint, #e6f2fd); border-radius: 4px; color: var(--accent-strong, #1565c0); font-size: 10px; font-weight: 700; white-space: nowrap; }
.as-cnl { display: inline-block; margin-left: 4px; padding: 0 5px; border-radius: 4px; background: var(--fail-bg, #fbe8e8); color: var(--fail-ink, #b12f2f); font-size: 10px; font-weight: 700; white-space: nowrap; cursor: help; }
.as-meta { margin-top: 8px; padding-top: 6px; border-top: 1px dashed var(--line, #dfe5ec); color: var(--ink-3, #66768c); font-size: 11.5px; }
.as-meta details { margin-top: 4px; }
.as-meta summary { color: var(--accent-strong, #1565c0); cursor: pointer; }
.as-hits { margin: 6px 0 0; padding: 0; list-style: none; counter-reset: as-hit; }
.as-hits li { position: relative; margin: 6px 0; padding-left: 21px; font-size: 12px; color: var(--ink-2, #3b4a60); }
.as-hits li::before { content: counter(as-hit); counter-increment: as-hit; position: absolute; left: 0; top: 1px; padding: 0 5px; border-radius: 4px; background: var(--accent-tint, #e6f2fd); color: var(--accent-strong, #1565c0); font-size: 10.5px; font-weight: 600; }
.as-hit-snippet { color: var(--ink-3, #66768c); font-size: 11.5px; }
.as-dsteps { margin: 4px 0 0; padding-left: 18px; }
.as-figrow { margin: 7px 0 2px; }
.as-figrow img { display: block; max-width: min(100%, 420px); max-height: 300px; padding: 3px; border: 1px solid var(--line, #dfe5ec); border-radius: 7px; background: #fff; }
.as-figcap { margin-top: 2px; color: var(--ink-3, #66768c); font-size: 11px; }
.as-figthumb { display: block; max-width: 100%; max-height: 180px; margin-top: 4px; padding: 2px; border: 1px solid var(--line, #dfe5ec); border-radius: 6px; background: #fff; }
.as-warn { display: flex; align-items: flex-start; gap: 6px; margin: .35em 0; color: var(--fail-ink, #b12f2f); font-size: 12.5px; }
.as-warn .as-icon { flex: none; width: 14px; height: 14px; margin-top: 1px; }
.as-thinking { color: var(--ink-3, #66768c); font-style: italic; }
.as-acts { display: flex; flex-wrap: wrap; gap: 3px; padding: 3px 1px 0; }
.as-actbtn { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border: 0; border-radius: 6px; background: transparent; color: var(--ink-3, #66768c); font-size: 11px; cursor: pointer; }
.as-actbtn:hover { background: #e9f1fb; color: var(--accent-strong, #1565c0); }
.as-actbtn svg { width: 12px; height: 12px; }
.as-pending { display: flex; align-items: center; gap: 7px; color: var(--ink-3, #66768c); font-size: 12.5px; }
.as-spinner { width: 13px; height: 13px; border: 2px solid var(--line-strong, #c6d0dc); border-top-color: var(--accent, #1e88e5); border-radius: 50%; animation: as-spin .8s linear infinite; }
@keyframes as-spin { to { transform: rotate(360deg); } }
.as-elapsed { color: var(--ink-3, #66768c); font-size: 11px; font-variant-numeric: tabular-nums; }
.as-empty { display: grid; justify-items: center; gap: 6px; padding: 30px 18px; color: var(--ink-3, #66768c); text-align: center; }
.as-empty-mark { display: grid; place-items: center; width: 42px; height: 42px; border-radius: 14px; background: var(--accent-tint, #e6f2fd); color: var(--accent-strong, #1565c0); }
.as-empty-mark svg { width: 22px; height: 22px; }
.as-empty-title { margin: 4px 0 0; color: var(--ink, #0f1b2d); font-size: 14px; font-weight: 600; }
.as-empty-text { margin: 0; max-width: 34ch; font-size: 12.5px; line-height: 1.45; }

.as-form { flex: none; display: flex; align-items: flex-end; gap: 8px; padding: 10px 12px 12px; border-top: 1px solid var(--line, #dfe5ec); background: #fff; }
.as-input { flex: 1 1 auto; min-height: 40px; max-height: 140px; padding: 9px 11px; border: 1px solid var(--line-strong, #c6d0dc); border-radius: 10px; background: #fff; color: var(--ink, #0f1b2d); font: inherit; font-size: 13.5px; line-height: 1.4; resize: none; }
.as-input:focus { border-color: var(--accent, #1e88e5); outline: none; box-shadow: 0 0 0 3px rgba(30, 136, 229, .14); }
.as-send { display: inline-flex; flex: none; align-items: center; gap: 5px; min-height: 40px; padding: 0 12px; border: 0; border-radius: 10px; background: linear-gradient(135deg, var(--accent-strong, #1565c0), var(--accent, #1e88e5)); color: #fff; font-size: 12.5px; font-weight: 600; cursor: pointer; white-space: nowrap; }
.as-send:hover { filter: brightness(1.05); }
.as-send svg { width: 15px; height: 15px; }
.as-send.is-stop { background: var(--fail-ink, #b12f2f); }

.as-toast { position: absolute; left: 50%; bottom: 78px; z-index: 8; max-width: calc(100% - 32px); padding: 7px 12px; border-radius: 8px; background: #0f1b2d; color: #fff; font-size: 12px; box-shadow: 0 6px 18px rgba(15, 27, 45, .25); transform: translateX(-50%); }

.as-catalog { position: absolute; inset: 0; z-index: 6; display: flex; flex-direction: column; background: #fff; }
.as-catalog-head { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-bottom: 1px solid var(--line, #dfe5ec); }
.as-catalog-head h3 { margin: 0; font-size: 14px; font-weight: 600; }
.as-catalog-search { padding: 10px 14px 0; }
.as-catalog-search input { width: 100%; min-height: 34px; padding: 4px 9px; border: 1px solid var(--line-strong, #c6d0dc); border-radius: 8px; font: inherit; font-size: 13px; }
.as-catalog-list { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 14px 16px; }
.as-catalog-empty { margin: 12px 0; color: var(--ink-3, #66768c); font-size: 13px; }
.as-doc-card { margin-top: 8px; overflow: hidden; border: 1px solid var(--line, #dfe5ec); border-radius: 9px; background: #fff; }
.as-doc-card.is-open { border-color: var(--accent, #1e88e5); }
.as-doc-card-head { display: grid; grid-template-columns: minmax(0, 1fr); gap: 3px; width: 100%; padding: 9px 11px; border: 0; background: transparent; color: inherit; text-align: left; cursor: pointer; }
.as-doc-code { color: var(--accent-strong, #1565c0); font-family: var(--mono, Consolas, monospace); font-size: 12px; font-weight: 700; }
.as-doc-title { font-size: 13px; font-weight: 600; line-height: 1.3; }
.as-doc-meta { color: var(--ink-3, #66768c); font-size: 11.5px; }
.as-doc-body { padding: 0 11px 11px; color: var(--ink-2, #3b4a60); font-size: 12.5px; }
.as-doc-body p { margin: 0 0 8px; }

@media (max-width: 520px) {
  .as-fab { right: 14px; bottom: 14px; width: 52px; height: 52px; }
  .as-panel { width: 100vw; }
  .as-head { padding: 12px; }
  .as-headbtn span { display: none; }
  .as-headbtn { padding: 0 7px; }
  .as-messages { padding: 12px; }
  .as-bubble { font-size: 13px; }
  .as-field select { max-width: 132px; }
}
@media (prefers-reduced-motion: reduce) {
  .as-fab, .as-backdrop, .as-panel, .as-msg { animation: none; transition: none; }
  .as-spinner { animation-duration: 1.8s; }
}
```

- [ ] **Step 2: Создать `assistant.js`**

```js
// Интерфейс ассистента: плавающая кнопка, выдвижная панель, режимы «Документация» и «Нормативная база»,
// запросы к /api/assistant/*, рендер ответов через TZAssistantRender и история чатов в localStorage.
(function () {
  'use strict';
  const R = window.TZAssistantRender;
  if (!R || window.__tzAssistantMounted) return;
  window.__tzAssistantMounted = true;

  const STORAGE_KEY = 'tz-assistant-v1';
  const MODE_KEY = 'tz-assistant-mode-v1';
  const MAX_CHAT_CHARS = 300 * 1024;
  const DEEP_STAGES = {
    plan: 'план', direct: 'прямые ссылки', search: 'поиск', reflect: 'оценка полноты',
    search2: 'дозапрос', compute: 'расчёт (код)', synthesize: 'синтез ответа', done: 'готово', error: 'ошибка',
  };
  const ICON = {
    spark: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.4 13.8 8.7 19.1 10.5 13.8 12.3 12 17.6 10.2 12.3 4.9 10.5 10.2 8.7Z"/><path d="M18.4 16.6v3M16.9 18.1h3"/></svg>',
    close: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="m4 4 8 8M12 4l-8 8"/></svg>',
    plus: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M8 3.2v9.6M3.2 8h9.6"/></svg>',
    history: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 8a4.8 4.8 0 1 0 1.4-3.4"/><path d="M3.2 3.2v2.6h2.6"/><path d="M8 5.4v2.8l1.8 1.1"/></svg>',
    send: '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.4 10 16.6 3.8 13.3 16.2 10.1 11.2Z"/><path d="m10.1 11.2 6.5-7.4"/></svg>',
    copy: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5.2" y="5.2" width="8.3" height="8.3" rx="1.4"/><path d="M10.8 5.2V3.6a1.2 1.2 0 0 0-1.2-1.2H3.6a1.2 1.2 0 0 0-1.2 1.2v6a1.2 1.2 0 0 0 1.2 1.2h1.6"/></svg>',
    refresh: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13.2 8a5.2 5.2 0 1 1-1.5-3.7"/><path d="M13.2 3.3v3h-3"/></svg>',
    book: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.8 3.2h3.4A1.8 1.8 0 0 1 8 5v7.8a1.8 1.8 0 0 0-1.8-1.8H2.8Z"/><path d="M13.2 3.2H9.8A1.8 1.8 0 0 0 8 5v7.8a1.8 1.8 0 0 1 1.8-1.8h3.4Z"/></svg>',
    back: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.6 3.4 5 8l4.6 4.6"/></svg>',
    trash: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 4.4h9.6M6.2 4.4V3h3.6v1.4M4.4 4.4l.6 8.2h6l.6-8.2"/></svg>',
  };

  const esc = R.esc;
  const att = R.att;
  const emptyStore = () => ({ active: { docs: null, norm: null }, chats: {} });

  function normalizeChat(chat) {
    return {
      id: String(chat.id),
      mode: chat.mode === 'norm' ? 'norm' : 'docs',
      title: typeof chat.title === 'string' && chat.title ? chat.title : 'Новый чат',
      createdAt: Number(chat.createdAt) || Date.now(),
      updatedAt: Number(chat.updatedAt) || Date.now(),
      quarter: typeof chat.quarter === 'string' && chat.quarter ? chat.quarter : null,
      house: typeof chat.house === 'string' && chat.house ? chat.house : null,
      docTypes: Array.isArray(chat.docTypes) ? chat.docTypes.filter((item) => typeof item === 'string') : [],
      doc: typeof chat.doc === 'string' && chat.doc ? chat.doc : null,
      answerMode: ['standard', 'deep', 'tree'].includes(chat.answerMode) ? chat.answerMode : 'standard',
      useContext: chat.useContext === true,
      draft: typeof chat.draft === 'string' ? chat.draft : '',
      messages: Array.isArray(chat.messages) ? chat.messages.filter((item) => item && typeof item === 'object' && (item.role === 'user' || item.role === 'assistant')) : [],
    };
  }

  function loadStore() {
    const store = emptyStore();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return store;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.chats || typeof parsed.chats !== 'object') return store;
      for (const [id, chat] of Object.entries(parsed.chats)) {
        if (!chat || typeof chat !== 'object' || (chat.mode !== 'docs' && chat.mode !== 'norm')) continue;
        store.chats[id] = normalizeChat({ ...chat, id });
      }
      for (const mode of ['docs', 'norm']) {
        const active = parsed.active?.[mode];
        if (typeof active === 'string' && store.chats[active]?.mode === mode) store.active[mode] = active;
      }
    } catch (error) {
      void error;
    }
    return store;
  }

  function trimResponse(response) {
    if (!response || typeof response !== 'object') return response;
    const out = {};
    for (const key of ['question', 'answer', 'found', 'sources', 'figures', 'citations', 'dropped_citations', 'grounded', 'grounding_issues', 'meta']) {
      if (response[key] !== undefined) out[key] = response[key];
    }
    if (Array.isArray(response.hits)) {
      out.hits = response.hits.slice(0, 40).map((hit) => ({ ...hit, snippet: typeof hit?.snippet === 'string' ? hit.snippet.slice(0, 600) : hit?.snippet }));
    }
    if (typeof response.chart_png === 'string' && response.chart_png.length <= 60000) out.chart_png = response.chart_png;
    return out;
  }

  function trimChat(chat) {
    const copy = { ...chat, messages: chat.messages.map((message) => (message.response ? { ...message, response: trimResponse(message.response) } : message)) };
    while (JSON.stringify(copy).length > MAX_CHAT_CHARS && copy.messages.length > 2) copy.messages = copy.messages.slice(1);
    return copy;
  }

  const store = loadStore();
  let activeMode = (() => { try { return localStorage.getItem(MODE_KEY) === 'norm' ? 'norm' : 'docs'; } catch { return 'docs'; } })();
  let panelOpen = false;
  let historyOpen = false;
  let catalogOpen = false;
  let catalogOpenCode = null;
  let catalogQuery = '';
  const pending = new Map();
  const loading = { config: false, houses: false, state: false, catalog: false };
  const status = { config: null, houses: null, housesError: '', typeCounts: null, typeError: '', catalogDocs: null, catalogError: '' };
  let saveTimer = null;
  let elapsedTimer = null;
  let toastTimer = null;
  let katexPromise = null;

  const api = async (path, { method = 'GET', body, signal } = {}) => {
    const headers = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    let response;
    try {
      response = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal });
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      throw new Error(`Сервер эксперимента недоступен: ${error?.message || String(error)}`);
    }
    let payload = null;
    try { payload = await response.json(); } catch { payload = null; }
    if (!response.ok) throw new Error(payload?.error || `Сервер ответил ${response.status}`);
    return payload ?? {};
  };

  function abortError() {
    const error = new Error('остановлено');
    error.name = 'AbortError';
    return error;
  }
  function sleep(ms, signal) {
    return new Promise((resolvePromise, reject) => {
      if (signal?.aborted) { reject(abortError()); return; }
      const timer = setTimeout(() => { cleanup(); resolvePromise(); }, ms);
      const onAbort = () => { clearTimeout(timer); cleanup(); reject(abortError()); };
      const cleanup = () => signal?.removeEventListener('abort', onAbort);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  function saveNow() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    const build = () => {
      const chats = {};
      for (const [id, chat] of Object.entries(store.chats)) chats[id] = trimChat(chat);
      return { active: { ...store.active }, chats };
    };
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(build())); return; } catch (error) {
        void error;
        const candidates = Object.values(store.chats)
          .filter((chat) => chat.id !== store.active.docs && chat.id !== store.active.norm)
          .sort((a, b) => a.updatedAt - b.updatedAt);
        if (!candidates.length) return;
        const oldest = candidates[0];
        delete store.chats[oldest.id];
        if (store.active[oldest.mode] === oldest.id) store.active[oldest.mode] = null;
      }
    }
  }
  function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => { saveTimer = null; saveNow(); }, 150);
  }

  const newId = () => `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const titleFrom = (text) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Новый чат';
  const touch = (chat) => { chat.updatedAt = Date.now(); };
  const isActiveChat = (chat) => store.active[chat.mode] === chat.id && activeMode === chat.mode;
  const refreshActive = (chat) => {
    if (!isActiveChat(chat)) return;
    renderMessages();
    updateComposer();
  };

  function ensureObject(chat) {
    const quarters = Array.isArray(status.houses?.quarters) ? status.houses.quarters : [];
    const flat = [];
    for (const quarter of quarters) {
      for (const house of Array.isArray(quarter?.houses) ? quarter.houses : []) flat.push({ quarter: quarter.name, house });
    }
    if (!flat.length) return;
    const sameQuarter = quarters.find((quarter) => quarter.name === chat.quarter);
    if (sameQuarter && Array.isArray(sameQuarter.houses) && sameQuarter.houses.length) {
      if (!sameQuarter.houses.includes(chat.house)) chat.house = sameQuarter.houses[0];
    } else {
      chat.quarter = flat[0].quarter;
      chat.house = flat[0].house;
    }
  }

  function createChat(mode, { activate = true } = {}) {
    const params = new URLSearchParams(location.search);
    const chat = normalizeChat({
      id: newId(), mode, title: 'Новый чат', createdAt: Date.now(), updatedAt: Date.now(),
      quarter: mode === 'docs' ? (params.get('quarter') || null) : null,
      house: mode === 'docs' ? (params.get('house') || null) : null,
    });
    store.chats[chat.id] = chat;
    if (activate) store.active[mode] = chat.id;
    if (mode === 'docs' && status.houses) ensureObject(chat);
    return chat;
  }

  function ensureActiveChat(mode = activeMode) {
    let id = store.active[mode];
    if (!id || !store.chats[id] || store.chats[id].mode !== mode) {
      const existing = Object.values(store.chats).filter((chat) => chat.mode === mode).sort((a, b) => b.updatedAt - a.updatedAt);
      if (existing.length) id = existing[0].id;
      else id = createChat(mode).id;
      store.active[mode] = id;
    }
    return store.chats[id];
  }
  const getActiveChat = () => ensureActiveChat(activeMode);

  const docTypeOf = (code) => { const match = String(code || '').match(/^[^\d]+(?=\d)/); return match ? match[0].trim() : null; };
  function typeCountsFromState(state) {
    const counts = {};
    for (const row of Array.isArray(state?.docs) ? state.docs : []) {
      const code = Array.isArray(row) ? row[0] : row?.code;
      const type = docTypeOf(code);
      if (type) counts[type] = (counts[type] || 0) + 1;
    }
    return counts;
  }

  function historyOf(chat, question) {
    const rows = [];
    for (const message of chat.messages) {
      if (message.role === 'user' && typeof message.text === 'string') rows.push({ role: 'user', text: message.text });
      else if (message.kind === 'norm' && typeof message.response?.answer === 'string') rows.push({ role: 'assistant', text: message.response.answer });
      else if (message.kind === 'docs' && typeof message.answer === 'string') rows.push({ role: 'assistant', text: message.answer });
    }
    if (question !== undefined && rows.length && rows[rows.length - 1].role === 'user' && rows[rows.length - 1].text === question) rows.pop();
    return rows.slice(-6);
  }

  function formatDate(timestamp) {
    try { return new Date(timestamp).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); }
    catch { return ''; }
  }

  async function loadConfig() {
    if (loading.config || status.config) return;
    loading.config = true;
    try { status.config = await api('/api/assistant/config'); }
    catch { status.config = { norm: { keyConfigured: true }, docs: { agentId: '' }, pollMs: 2000 }; }
    finally { loading.config = false; if (panelOpen) renderToolbar(); }
  }
  async function loadHouses() {
    if (loading.houses || status.houses) return;
    loading.houses = true;
    try {
      status.houses = await api('/api/uploads/houses');
      status.housesError = '';
      for (const chat of Object.values(store.chats)) if (chat.mode === 'docs') ensureObject(chat);
      saveNow();
    } catch (error) {
      status.housesError = error?.message || 'Не удалось загрузить объекты';
    } finally {
      loading.houses = false;
      if (panelOpen) { renderToolbar(); updateComposer(); }
    }
  }
  async function loadState() {
    if (loading.state || status.typeCounts) return;
    loading.state = true;
    try { status.typeCounts = typeCountsFromState(await api('/api/assistant/norm/state')); status.typeError = ''; }
    catch (error) { status.typeCounts = {}; status.typeError = error?.message || 'Не удалось загрузить типы ТНПА'; }
    finally { loading.state = false; if (panelOpen) renderToolbar(); }
  }
  async function loadCatalog() {
    if (loading.catalog || status.catalogDocs) return;
    loading.catalog = true;
    try { const body = await api('/api/assistant/norm/docs'); status.catalogDocs = Array.isArray(body?.docs) ? body.docs : []; status.catalogError = ''; }
    catch (error) { status.catalogError = error?.message || 'Каталог недоступен'; }
    finally { loading.catalog = false; if (panelOpen && catalogOpen) renderCatalog(); }
  }

  function ensureKatex() {
    if (window.renderMathInElement) return Promise.resolve();
    if (katexPromise) return katexPromise;
    katexPromise = new Promise((resolvePromise) => {
      const finish = () => resolvePromise();
      if (!document.querySelector('link[data-tz-katex]')) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css';
        link.dataset.tzKatex = '1';
        document.head.appendChild(link);
      }
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js';
      script.onload = () => {
        const auto = document.createElement('script');
        auto.src = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js';
        auto.onload = finish;
        auto.onerror = finish;
        document.head.appendChild(auto);
      };
      script.onerror = finish;
      document.head.appendChild(script);
    });
    return katexPromise;
  }
  function applyMath(root) {
    if (!root || !root.innerHTML.includes('as-math')) return;
    ensureKatex().then(() => {
      try {
        window.renderMathInElement?.(root, {
          delimiters: [{ left: '$$', right: '$$', display: true }, { left: '$', right: '$', display: false }],
          throwOnError: false,
        });
      } catch (error) { void error; }
    });
  }
```

> Продолжение `assistant.js` — в следующем шаге (тот же файл, один IIFE, без повторного заголовка).

- [ ] **Step 3: Дописать `assistant.js` (продолжение того же IIFE)**

Дописать в `assistant.js` после функции `applyMath` (закрыть IIFE в конце блока):

```js
  function byId(id) { return document.getElementById(id); }

  function growInput(input) {
    input.style.height = 'auto';
    input.style.height = `${Math.min(Math.max(40, input.scrollHeight || 0), 140)}px`;
  }

  function toast(message) {
    const element = byId('as-toast');
    if (!element) return;
    element.textContent = message;
    element.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { element.hidden = true; toastTimer = null; }, 2200);
  }

  function fallbackCopy(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try { document.execCommand('copy'); } catch (error) { void error; }
    area.remove();
  }
  async function copyText(text) {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(String(text));
      else fallbackCopy(String(text));
    } catch (error) {
      void error;
      fallbackCopy(String(text));
    }
    toast('Скопировано');
  }

  function updatePendingText(chatId) {
    const entry = pending.get(chatId);
    const chat = store.chats[chatId];
    if (!entry || !chat || !isActiveChat(chat)) return;
    const element = document.querySelector('#as-messages .as-pending-text');
    if (element) element.textContent = entry.text;
  }
  function updateElapsed() {
    const chat = getActiveChat();
    const entry = pending.get(chat.id);
    const element = document.querySelector('#as-messages .as-elapsed');
    if (entry && element) element.textContent = `${Math.max(0, Math.floor((Date.now() - entry.startedAt) / 1000))} с`;
  }
  function ensureElapsedTimer() {
    if (pending.size && !elapsedTimer) elapsedTimer = setInterval(updateElapsed, 250);
    if (!pending.size && elapsedTimer) { clearInterval(elapsedTimer); elapsedTimer = null; }
  }

  function renderTabs() {
    for (const button of document.querySelectorAll('#tz-assistant-root .as-tab')) {
      const selected = button.getAttribute('data-mode') === activeMode;
      button.setAttribute('aria-selected', String(selected));
      button.classList.toggle('is-active', selected);
    }
  }
  function renderHistory() {
    const box = byId('as-history');
    if (!box) return;
    box.hidden = !historyOpen;
    const toggle = document.querySelector('#tz-assistant-root [data-action="toggle-history"]');
    if (toggle) toggle.setAttribute('aria-expanded', String(historyOpen));
    if (!historyOpen) return;
    const chats = Object.values(store.chats).filter((chat) => chat.mode === activeMode).sort((a, b) => b.updatedAt - a.updatedAt);
    if (!chats.length) { box.innerHTML = '<p class="as-history-empty">Сохранённых чатов пока нет.</p>'; return; }
    const label = activeMode === 'docs' ? 'Документация' : 'Нормативная база';
    box.innerHTML = `<div class="as-history-head">История — ${label}</div>` + chats.map((chat) => `
      <div class="as-history-row${chat.id === store.active[activeMode] ? ' is-active' : ''}">
        <button type="button" class="as-history-open" data-action="history-open" data-id="${att(chat.id)}"><span class="as-history-title">${esc(chat.title || 'Новый чат')}</span><span class="as-history-date">${esc(formatDate(chat.updatedAt))}</span></button>
        <button type="button" class="as-history-del" data-action="history-delete" data-id="${att(chat.id)}" title="Удалить чат" aria-label="Удалить чат ${att(chat.title || '')}">${ICON.trash}</button>
      </div>`).join('');
  }
  function renderToolbar() {
    const box = byId('as-toolbar');
    if (!box) return;
    const chat = getActiveChat();
    if (activeMode === 'docs') {
      if (status.houses) ensureObject(chat);
      const quarters = Array.isArray(status.houses?.quarters) ? status.houses.quarters : [];
      const objects = quarters.map((quarter) => `<option value="${att(quarter.name)}"${quarter.name === chat.quarter ? ' selected' : ''}>${esc(quarter.name)}</option>`).join('');
      const current = quarters.find((quarter) => quarter.name === chat.quarter);
      const houses = (Array.isArray(current?.houses) ? current.houses : []).map((house) => `<option value="${att(house)}"${house === chat.house ? ' selected' : ''}>${esc(house)}</option>`).join('');
      const error = status.housesError ? `<span class="as-toolbar-err">${esc(status.housesError)} <button type="button" class="as-linkbtn" data-action="retry-houses">Повторить</button></span>` : '';
      const note = !status.houses && !status.housesError ? '<span class="as-tool-label">Загружаю объекты…</span>' : '';
      box.innerHTML = `<div class="as-tool-row"><label class="as-field"><span>Квартал</span><select data-field="quarter"${quarters.length ? '' : ' disabled'}>${objects || '<option value="">…</option>'}</select></label><label class="as-field"><span>Дом</span><select data-field="house"${current ? '' : ' disabled'}>${houses || '<option value="">…</option>'}</select></label>${note}${error}</div>`;
      return;
    }
    const counts = status.typeCounts && typeof status.typeCounts === 'object' ? status.typeCounts : {};
    const types = Object.keys(counts).sort((a, b) => a.localeCompare(b, 'ru'));
    const chips = `<button type="button" class="as-chip${chat.docTypes.length === 0 ? ' is-on' : ''}" data-action="type-chip" data-type="">все</button>` + types.map((type) => `<button type="button" class="as-chip${chat.docTypes.includes(type) ? ' is-on' : ''}" data-action="type-chip" data-type="${att(type)}">${esc(type)}<span class="as-chip-n">${esc(counts[type])}</span></button>`).join('');
    const modes = [['standard', 'Обычный'], ['deep', 'Дип-ресерч'], ['tree', 'Древо решений']].map(([value, label]) => `<button type="button" class="as-seg${chat.answerMode === value ? ' is-on' : ''}" data-action="answer-mode" data-mode-value="${value}" aria-pressed="${chat.answerMode === value}">${label}</button>`).join('');
    const docChip = chat.doc ? `<span class="as-docchip" title="Вопросы идут только по этому документу">${esc(chat.doc)}<button type="button" data-action="clear-doc" title="Снять фильтр документа" aria-label="Снять фильтр документа">×</button></span>` : '';
    const hint = status.config?.norm?.keyConfigured === false ? '<span class="as-hint" title="DOCEXP_CHAT_KEY не задан на сервере — DOC6 работает в гостевом режиме с лимитами">гостевой доступ</span>' : '';
    const error = status.typeError ? `<span class="as-toolbar-err">${esc(status.typeError)} <button type="button" class="as-linkbtn" data-action="retry-state">Повторить</button></span>` : '';
    box.innerHTML = `<div class="as-tool-row"><span class="as-tool-label">Типы ТНПА</span><div class="as-chips">${chips}</div></div><div class="as-tool-row"><span class="as-tool-label">Ответ</span><div class="as-seg-group" role="group" aria-label="Режим ответа">${modes}</div><label class="as-toggle"><input type="checkbox" data-field="use-context"${chat.useContext ? ' checked' : ''}><span>Учитывать контекст</span></label></div><div class="as-tool-row"><button type="button" class="as-toolbtn" data-action="catalog-open">${ICON.book}База документов</button>${docChip}${hint}${error}</div>`;
  }
  function docMatchesFilters(doc, docTypes, query) {
    const type = docTypeOf(doc.code);
    if (docTypes.length && !docTypes.includes(type)) return false;
    if (!query) return true;
    return `${doc.code || ''} ${doc.title || ''}`.toLowerCase().includes(query);
  }
  function catalogListHtml() {
    const chat = getActiveChat();
    if (status.catalogError) return `<p class="as-catalog-empty">Каталог недоступен: ${esc(status.catalogError)}</p>`;
    if (!status.catalogDocs) return '<p class="as-catalog-empty">Загружаю каталог…</p>';
    const query = catalogQuery.trim().toLowerCase();
    const docs = status.catalogDocs.filter((doc) => docMatchesFilters(doc, chat.docTypes, query));
    if (!docs.length) return '<p class="as-catalog-empty">Документы не найдены.</p>';
    return docs.map((doc) => {
      const open = catalogOpenCode === doc.code;
      const badges = doc.cancelled ? ` <span class="as-cnl" title="${att('документ не действует' + (doc.replaced_by ? ' — заменён: ' + doc.replaced_by : ''))}">отменён с ${esc(doc.cancelled)}</span>` : '';
      const head = `<button type="button" class="as-doc-card-head" data-action="catalog-card" data-code="${att(doc.code)}" aria-expanded="${open}"><span class="as-doc-code">${esc(doc.code)}</span><span class="as-doc-title">${esc(doc.title || '')}</span><span class="as-doc-meta">${doc.pages != null ? `стр. ${esc(doc.pages)} · ` : ''}${esc(doc.version_label || '')}${badges}</span></button>`;
      const body = open ? `<div class="as-doc-body"><p>${esc(doc.summary || 'Краткое содержание недоступно.')}</p><button type="button" class="as-linkbtn as-doc-ask" data-action="catalog-ask" data-code="${att(doc.code)}">Спросить по документу</button></div>` : '';
      return `<article class="as-doc-card${open ? ' is-open' : ''}">${head}${body}</article>`;
    }).join('');
  }
  function updateCatalogList() {
    const list = document.querySelector('#as-catalog .as-catalog-list');
    if (list) list.innerHTML = catalogListHtml();
  }
  function renderCatalog() {
    const box = byId('as-catalog');
    if (!box) return;
    box.hidden = !catalogOpen;
    if (!catalogOpen) return;
    box.innerHTML = `<div class="as-catalog-head"><button type="button" class="as-headbtn" data-action="catalog-close">${ICON.back}Назад</button><h3>База документов</h3></div><div class="as-catalog-search"><input type="search" data-field="catalog-search" placeholder="Поиск по шифру или названию" aria-label="Поиск по документам" value="${att(catalogQuery)}"></div><div class="as-catalog-list">${catalogListHtml()}</div>`;
  }
  function messageHtml(message, index, chat) {
    if (message.role === 'user') {
      const object = message.object ? `<span class="as-user-object">${esc(message.object.quarter)} · ${esc(message.object.house)}</span>` : '';
      return `<div class="as-msg as-user" data-role="user"><div class="as-bubble as-bubble-user"><div class="as-user-text">${esc(message.text || '')}</div>${object}</div></div>`;
    }
    let body;
    if (message.kind === 'docs') body = R.docsAnswerHtml(message.answer || '');
    else if (message.kind === 'norm') body = R.normAnswerHtml(message.response || {});
    else body = R.errorHtml(message.error || 'Ошибка');
    const last = index === chat.messages.length - 1;
    let actions = '';
    if (message.kind === 'norm') {
      actions = `<div class="as-acts"><button type="button" class="as-actbtn" data-action="copy-answer" data-index="${index}">${ICON.copy}Копировать</button>${last ? `<button type="button" class="as-actbtn" data-action="regen-answer" data-index="${index}">${ICON.refresh}Обновить</button>` : ''}</div>`;
    } else if (message.kind === 'docs') {
      actions = `<div class="as-acts"><button type="button" class="as-actbtn" data-action="copy-answer" data-index="${index}">${ICON.copy}Копировать</button></div>`;
    } else if (message.kind === 'error' && message.retry && last) {
      actions = `<div class="as-acts"><button type="button" class="as-actbtn" data-action="retry" data-index="${index}">${ICON.refresh}Повторить</button></div>`;
    }
    return `<div class="as-msg as-bot" data-role="assistant"><div class="as-ava as-ava-bot" aria-hidden="true">${ICON.spark}</div><div class="as-mbody"><div class="as-bubble as-bubble-bot">${body}</div>${actions}</div></div>`;
  }
  function renderMessages() {
    const box = byId('as-messages');
    if (!box) return;
    const chat = getActiveChat();
    const scroll = byId('as-scroll');
    const nearBottom = !scroll || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80;
    if (!chat.messages.length && !pending.has(chat.id)) {
      const title = activeMode === 'docs' ? 'Консультант по проектной документации' : 'Консультант по нормативной базе';
      const text = activeMode === 'docs'
        ? 'Спросите о документации выбранного дома — ассистент ответит со ссылками на файлы и листы.'
        : 'Спросите о строительных нормах — ответ придёт с цитатами, источниками и найденными фрагментами.';
      box.innerHTML = `<div class="as-empty"><div class="as-empty-mark" aria-hidden="true">${ICON.spark}</div><p class="as-empty-title">${title}</p><p class="as-empty-text">${text}</p></div>`;
    } else {
      const parts = chat.messages.map((message, index) => messageHtml(message, index, chat));
      const entry = pending.get(chat.id);
      if (entry) {
        parts.push(`<div class="as-msg as-bot as-pending-msg"><div class="as-ava as-ava-bot" aria-hidden="true">${ICON.spark}</div><div class="as-mbody"><div class="as-bubble as-bubble-bot"><div class="as-pending"><span class="as-spinner" aria-hidden="true"></span><span class="as-pending-text">${esc(entry.text)}</span><span class="as-elapsed" data-elapsed>0 с</span></div></div></div></div>`);
      }
      box.innerHTML = parts.join('');
    }
    if (nearBottom && scroll) scroll.scrollTop = scroll.scrollHeight;
    applyMath(box);
  }
  function updateComposer() {
    const chat = getActiveChat();
    const input = byId('as-input');
    const send = byId('as-send');
    if (!input || !send) return;
    if (input.value !== chat.draft) input.value = chat.draft;
    input.placeholder = activeMode === 'docs' ? 'Вопрос по проектной документации…' : 'Вопрос по нормам и нормативам…';
    const busy = pending.has(chat.id);
    send.classList.toggle('is-stop', busy);
    const label = send.querySelector('.as-send-label');
    if (label) label.textContent = busy ? 'Остановить' : 'Спросить';
    send.setAttribute('aria-label', busy ? 'Остановить ответ' : 'Спросить');
    growInput(input);
  }
  function renderAll() {
    if (!panelOpen) return;
    renderTabs();
    renderHistory();
    renderToolbar();
    renderCatalog();
    renderMessages();
    updateComposer();
    ensureElapsedTimer();
  }

  function setMode(mode) {
    if (mode !== 'docs' && mode !== 'norm') return;
    activeMode = mode;
    try { localStorage.setItem(MODE_KEY, mode); } catch (error) { void error; }
    historyOpen = false;
    catalogOpen = false;
    catalogOpenCode = null;
    ensureActiveChat(mode);
    if (mode === 'docs' && !status.houses) void loadHouses();
    if (mode === 'norm' && !status.typeCounts) void loadState();
    if (panelOpen) renderAll();
  }

  function toggleType(chat, type) {
    if (!type) chat.docTypes = [];
    else {
      const index = chat.docTypes.indexOf(type);
      if (index >= 0) chat.docTypes.splice(index, 1);
      else chat.docTypes.push(type);
    }
    touch(chat);
    saveNow();
    renderToolbar();
  }

  function stopRequest(chatId) {
    const entry = pending.get(chatId);
    if (!entry) return;
    pending.delete(chatId);
    try { entry.controller.abort(); } catch (error) { void error; }
    ensureElapsedTimer();
    const chat = store.chats[chatId];
    if (chat) {
      chat.messages.push({ role: 'assistant', kind: 'error', at: Date.now(), error: 'Остановлено вами — ответ не получен (запрос на сервере может дообрабатываться).' });
      touch(chat);
      saveNow();
      refreshActive(chat);
    }
    toast('Ответ остановлен');
  }

  function deleteChat(id) {
    const chat = store.chats[id];
    if (!chat) return;
    delete store.chats[id];
    if (pending.has(id)) {
      const entry = pending.get(id);
      pending.delete(id);
      try { entry.controller.abort(); } catch (error) { void error; }
    }
    if (store.active[chat.mode] === id) {
      const remaining = Object.values(store.chats).filter((item) => item.mode === chat.mode).sort((a, b) => b.updatedAt - a.updatedAt);
      if (remaining.length) store.active[chat.mode] = remaining[0].id;
      else { store.active[chat.mode] = null; ensureActiveChat(chat.mode); }
    }
    ensureElapsedTimer();
    saveNow();
    if (panelOpen) renderAll();
  }

  async function pollNormDeep(chat, runId, controller) {
    const pollMs = Math.max(1, Number(status.config?.pollMs) || 1200);
    for (;;) {
      const state = await api(`/api/assistant/norm/deep?run=${encodeURIComponent(runId)}`, { signal: controller.signal });
      if (!state) return null;
      if (state.running) {
        const entry = pending.get(chat.id);
        if (entry) {
          entry.text = 'Дип-ресерч: ' + (DEEP_STAGES[state.stage] || state.stage || 'поиск') + (state.stage_detail ? ' — ' + state.stage_detail : '');
          updatePendingText(chat.id);
        }
        await sleep(pollMs, controller.signal);
        continue;
      }
      if (state.result) return state.result;
      throw new Error(state.error || 'Дип-ресерч прервался без ответа');
    }
  }
  async function pollDocRun(chat, runId, controller) {
    const pollMs = Math.max(1, Number(status.config?.pollMs) || 2000);
    for (;;) {
      const state = await api(`/api/assistant/doc/run?id=${encodeURIComponent(runId)}`, { signal: controller.signal });
      if (state.status === 'done') return state.answer || '';
      if (state.status === 'failed') throw new Error(state.error || 'Консультант не закончил работу');
      const entry = pending.get(chat.id);
      if (entry) {
        entry.text = state.status === 'queued' ? 'Консультант в очереди…' : 'Консультант ищет по документации…';
        updatePendingText(chat.id);
      }
      await sleep(pollMs, controller.signal);
    }
  }

  async function runNormRequest(chat, question, { direct = false } = {}) {
    if (pending.has(chat.id)) return;
    const controller = new AbortController();
    pending.set(chat.id, {
      controller, mode: 'norm', startedAt: Date.now(),
      text: direct ? 'Открываю ссылку…' : chat.answerMode === 'deep' ? 'Дип-ресерч: план поиска…' : 'Ищу в корпусе…',
    });
    ensureElapsedTimer();
    refreshActive(chat);
    try {
      const history = !direct && chat.useContext ? historyOf(chat, question) : [];
      const payload = direct
        ? { question, doc: null }
        : {
            question,
            doc_types: chat.docTypes.length ? chat.docTypes : null,
            doc: chat.doc || null,
            deep: chat.answerMode === 'deep',
            tree: chat.answerMode === 'tree',
            use_history: chat.useContext,
            history,
          };
      let result = await api('/api/assistant/norm/ask', { method: 'POST', body: payload, signal: controller.signal });
      if (result && typeof result.run_id === 'string' && result.answer === undefined) {
        result = await pollNormDeep(chat, result.run_id, controller);
      }
      if (!result) return;
      if (result.error) throw new Error(String(result.error));
      chat.messages.push({ role: 'assistant', kind: 'norm', at: Date.now(), response: trimResponse(result) });
      touch(chat);
    } catch (error) {
      if (error?.name === 'AbortError' || controller.signal.aborted) return;
      chat.messages.push({ role: 'assistant', kind: 'error', at: Date.now(), error: error?.message || 'Не удалось получить ответ', retry: question, retryKind: direct ? 'direct' : 'norm' });
      touch(chat);
    } finally {
      if (pending.get(chat.id)?.controller === controller) pending.delete(chat.id);
      ensureElapsedTimer();
      saveNow();
      refreshActive(chat);
    }
  }
  async function runDocsRequest(chat, question) {
    if (pending.has(chat.id)) return;
    const controller = new AbortController();
    pending.set(chat.id, { controller, mode: 'docs', startedAt: Date.now(), text: 'Консультант ищет по документации…' });
    ensureElapsedTimer();
    refreshActive(chat);
    try {
      const history = historyOf(chat, question);
      const started = await api('/api/assistant/doc/ask', {
        method: 'POST',
        body: { question, history, quarter: chat.quarter, house: chat.house },
        signal: controller.signal,
      });
      const runId = started?.runId;
      if (typeof runId !== 'string' || !runId) throw new Error('Сервер не вернул идентификатор прогона');
      const answer = await pollDocRun(chat, runId, controller);
      if (answer === null) return;
      if (!String(answer).trim()) throw new Error('Консультант не вернул ответ');
      chat.messages.push({ role: 'assistant', kind: 'docs', at: Date.now(), answer: String(answer) });
      touch(chat);
    } catch (error) {
      if (error?.name === 'AbortError' || controller.signal.aborted) return;
      chat.messages.push({ role: 'assistant', kind: 'error', at: Date.now(), error: error?.message || 'Консультант не ответил', retry: question, retryKind: 'docs' });
      touch(chat);
    } finally {
      if (pending.get(chat.id)?.controller === controller) pending.delete(chat.id);
      ensureElapsedTimer();
      saveNow();
      refreshActive(chat);
    }
  }

  function askDocs(chat, question) {
    if (pending.has(chat.id)) { toast('Дождитесь завершения ответа'); return; }
    ensureObject(chat);
    if (!chat.quarter || !chat.house) { toast('Выберите квартал и дом'); return; }
    chat.messages.push({ role: 'user', text: question, at: Date.now(), object: { quarter: chat.quarter, house: chat.house } });
    if (!chat.title || chat.title === 'Новый чат') chat.title = titleFrom(question);
    chat.draft = '';
    touch(chat);
    saveNow();
    refreshActive(chat);
    void runDocsRequest(chat, question);
  }
  function askNorm(chat, question, { direct = false, pushUser = true } = {}) {
    if (pending.has(chat.id)) { toast('Дождитесь завершения ответа'); return; }
    if (pushUser) {
      chat.messages.push({ role: 'user', text: question, at: Date.now() });
      if (!chat.title || chat.title === 'Новый чат') chat.title = titleFrom(question);
      chat.draft = '';
      touch(chat);
      saveNow();
      refreshActive(chat);
    }
    void runNormRequest(chat, question, { direct });
  }
  function followCitation(query) {
    if (activeMode !== 'norm') return;
    const chat = getActiveChat();
    if (pending.has(chat.id)) { toast('Дождитесь завершения ответа'); return; }
    chat.messages.push({ role: 'user', text: query, at: Date.now() });
    if (!chat.title || chat.title === 'Новый чат') chat.title = titleFrom(query);
    touch(chat);
    saveNow();
    refreshActive(chat);
    void runNormRequest(chat, query, { direct: true });
  }
  function retryMessage(index, chat) {
    if (pending.has(chat.id)) { toast('Дождитесь завершения ответа'); return; }
    const message = chat.messages[index];
    if (!message || message.kind !== 'error' || !message.retry || index !== chat.messages.length - 1) return;
    chat.messages.splice(index, 1);
    const previous = chat.messages[index - 1];
    const hasUser = previous && previous.role === 'user' && previous.text === message.retry;
    if (!hasUser) chat.messages.push({ role: 'user', text: message.retry, at: Date.now() });
    touch(chat);
    saveNow();
    refreshActive(chat);
    if (message.retryKind === 'docs') void runDocsRequest(chat, message.retry);
    else void runNormRequest(chat, message.retry, { direct: message.retryKind === 'direct' });
  }
  function regenMessage(index, chat) {
    if (pending.has(chat.id)) { toast('Дождитесь завершения ответа'); return; }
    if (index !== chat.messages.length - 1) return;
    const message = chat.messages[index];
    const user = chat.messages[index - 1];
    if (!message || message.kind !== 'norm' || !user || user.role !== 'user') return;
    chat.messages.splice(index, 1);
    touch(chat);
    saveNow();
    refreshActive(chat);
    void runNormRequest(chat, user.text, { direct: false });
  }

  function onPanelClick(event) {
    const target = event.target;
    if (!target || !target.closest) return;
    const citation = target.closest('.as-citelink');
    if (citation) {
      const query = R.citationQuery(citation);
      if (query) { event.preventDefault(); followCitation(query); }
      return;
    }
    const codeCopy = target.closest('.as-cb-copy');
    if (codeCopy) { copyText(codeCopy.getAttribute('data-copy') || ''); return; }
    const node = target.closest('[data-action]');
    if (!node) return;
    const action = node.getAttribute('data-action');
    const chat = getActiveChat();
    if (action === 'close') { closePanel(); return; }
    if (action === 'new-chat') { createChat(activeMode); historyOpen = false; catalogOpen = false; saveNow(); if (panelOpen) renderAll(); byId('as-input')?.focus(); return; }
    if (action === 'toggle-history') { historyOpen = !historyOpen; renderHistory(); return; }
    if (action === 'mode') { setMode(node.getAttribute('data-mode')); return; }
    if (action === 'history-open') {
      const id = node.getAttribute('data-id');
      if (store.chats[id] && store.chats[id].mode === activeMode) {
        store.active[activeMode] = id; historyOpen = false; catalogOpen = false; saveNow(); if (panelOpen) renderAll();
      }
      return;
    }
    if (action === 'history-delete') { event.stopPropagation(); deleteChat(node.getAttribute('data-id')); return; }
    if (action === 'type-chip') { toggleType(chat, node.getAttribute('data-type') || ''); return; }
    if (action === 'answer-mode') { chat.answerMode = node.getAttribute('data-mode-value'); touch(chat); saveNow(); renderToolbar(); return; }
    if (action === 'clear-doc') { chat.doc = null; touch(chat); saveNow(); renderToolbar(); return; }
    if (action === 'catalog-open') { catalogOpen = true; catalogOpenCode = null; renderCatalog(); if (!status.catalogDocs) void loadCatalog(); return; }
    if (action === 'catalog-close') { catalogOpen = false; renderCatalog(); return; }
    if (action === 'catalog-card') {
      const code = node.getAttribute('data-code');
      catalogOpenCode = catalogOpenCode === code ? null : code;
      updateCatalogList();
      return;
    }
    if (action === 'catalog-ask') {
      chat.doc = node.getAttribute('data-code');
      touch(chat);
      catalogOpen = false;
      saveNow();
      renderCatalog();
      renderToolbar();
      byId('as-input')?.focus();
      return;
    }
    if (action === 'copy-answer') {
      const message = chat.messages[Number(node.getAttribute('data-index'))];
      copyText(message?.kind === 'norm' ? (message.response?.answer || '') : (message?.answer || ''));
      return;
    }
    if (action === 'regen-answer') { regenMessage(Number(node.getAttribute('data-index')), chat); return; }
    if (action === 'retry') { retryMessage(Number(node.getAttribute('data-index')), chat); return; }
    if (action === 'retry-houses') { status.housesError = ''; void loadHouses(); return; }
    if (action === 'retry-state') { status.typeError = ''; void loadState(); }
  }

  function onPanelChange(event) {
    const target = event.target;
    if (!target || !target.getAttribute) return;
    const field = target.getAttribute('data-field');
    if (!field || field === 'catalog-search') return;
    const chat = getActiveChat();
    if (field === 'quarter') {
      chat.quarter = target.value;
      chat.house = null;
      ensureObject(chat);
      touch(chat);
      saveNow();
      renderToolbar();
      updateComposer();
    } else if (field === 'house') {
      chat.house = target.value;
      touch(chat);
      saveNow();
      updateComposer();
    } else if (field === 'use-context') {
      chat.useContext = target.checked === true;
      touch(chat);
      saveNow();
    }
  }
  function onPanelInput(event) {
    const target = event.target;
    if (!target) return;
    if (target.id === 'as-input') {
      const chat = getActiveChat();
      chat.draft = target.value;
      scheduleSave();
      growInput(target);
      return;
    }
    if (target.getAttribute && target.getAttribute('data-field') === 'catalog-search') {
      catalogQuery = target.value;
      updateCatalogList();
    }
  }
  function onPanelKeydown(event) {
    const target = event.target;
    if (!target) return;
    if (target.id === 'as-input' && event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      byId('as-form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      return;
    }
    const citation = target.closest && target.closest('.as-citelink');
    if (citation && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      const query = R.citationQuery(citation);
      if (query) followCitation(query);
    }
  }
  function onFormSubmit(event) {
    event.preventDefault();
    const chat = getActiveChat();
    if (pending.has(chat.id)) { stopRequest(chat.id); return; }
    const question = chat.draft.trim();
    if (!question) return;
    if (activeMode === 'docs') askDocs(chat, question);
    else askNorm(chat, question);
  }

  function openPanel() {
    if (panelOpen) return;
    panelOpen = true;
    const fab = byId('as-fab');
    byId('as-panel').hidden = false;
    byId('as-backdrop').hidden = false;
    fab.setAttribute('aria-expanded', 'true');
    document.body.classList.add('as-assistant-locked');
    ensureActiveChat(activeMode);
    if (!status.config) void loadConfig();
    if (!status.houses) void loadHouses();
    if (!status.typeCounts) void loadState();
    document.addEventListener('keydown', onDocumentKeydown, true);
    renderAll();
    byId('as-input')?.focus();
  }
  function closePanel() {
    if (!panelOpen) return;
    panelOpen = false;
    byId('as-panel').hidden = true;
    byId('as-backdrop').hidden = true;
    const fab = byId('as-fab');
    fab.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('as-assistant-locked');
    document.removeEventListener('keydown', onDocumentKeydown, true);
    saveNow();
    fab.focus();
  }
  function onDocumentKeydown(event) {
    if (!panelOpen) return;
    if (event.key === 'Escape') {
      if (catalogOpen) { event.preventDefault(); catalogOpen = false; renderCatalog(); }
      else if (historyOpen) { event.preventDefault(); historyOpen = false; renderHistory(); }
      else { event.preventDefault(); closePanel(); }
      return;
    }
    if (event.key !== 'Tab') return;
    const panel = byId('as-panel');
    if (!panel) return;
    const focusables = [...panel.querySelectorAll('button:not([disabled]), select:not([disabled]), textarea:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')]
      .filter((element) => !element.closest('[hidden]') && !element.hidden);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  function mount() {
    if (byId('tz-assistant-root')) return;
    const root = document.createElement('div');
    root.id = 'tz-assistant-root';
    root.className = 'as-root';
    root.innerHTML = `
      <button type="button" class="as-fab" id="as-fab" aria-label="Ассистент по документации" aria-controls="as-panel" aria-expanded="false" title="Ассистент по документации">${ICON.spark}</button>
      <div class="as-backdrop" id="as-backdrop" hidden></div>
      <aside class="as-panel" id="as-panel" role="dialog" aria-modal="true" aria-labelledby="as-title" hidden>
        <header class="as-head">
          <div class="as-brand">
            <span class="as-mark" aria-hidden="true">${ICON.spark}</span>
            <div><h2 class="as-title" id="as-title">Ассистент</h2><p class="as-sub">проектная и нормативная документация</p></div>
          </div>
          <div class="as-head-actions">
            <button type="button" class="as-headbtn" data-action="new-chat" title="Новый чат">${ICON.plus}<span>Новый чат</span></button>
            <button type="button" class="as-headbtn" data-action="toggle-history" title="История чатов" aria-expanded="false" aria-controls="as-history">${ICON.history}<span>История</span></button>
            <button type="button" class="as-iconbtn" data-action="close" title="Закрыть" aria-label="Закрыть ассистента">${ICON.close}</button>
          </div>
        </header>
        <div class="as-tabs" role="tablist" aria-label="Режим ассистента">
          <button type="button" class="as-tab" role="tab" data-action="mode" data-mode="docs" aria-selected="true">Документация</button>
          <button type="button" class="as-tab" role="tab" data-action="mode" data-mode="norm" aria-selected="false">Нормативная база</button>
        </div>
        <div class="as-history" id="as-history" hidden></div>
        <div class="as-toolbar" id="as-toolbar"></div>
        <div class="as-scroll" id="as-scroll"><div class="as-messages" id="as-messages" role="log" aria-live="polite"></div></div>
        <form class="as-form" id="as-form">
          <textarea class="as-input" id="as-input" rows="1" placeholder="Задайте вопрос…" aria-label="Вопрос ассистенту"></textarea>
          <button type="submit" class="as-send" id="as-send"><span class="as-send-label">Спросить</span>${ICON.send}</button>
        </form>
        <div class="as-catalog" id="as-catalog" hidden></div>
        <div class="as-toast" id="as-toast" role="status" hidden></div>
      </aside>`;
    document.body.appendChild(root);
    byId('as-fab').addEventListener('click', openPanel);
    byId('as-backdrop').addEventListener('click', closePanel);
    const panel = byId('as-panel');
    panel.addEventListener('click', onPanelClick);
    panel.addEventListener('change', onPanelChange);
    panel.addEventListener('input', onPanelInput);
    panel.addEventListener('keydown', onPanelKeydown);
    byId('as-form').addEventListener('submit', onFormSubmit);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();
```

- [ ] **Step 4: Написать JSDOM-тесты панели**

Создать `tz-demo/experimental/test/assistant-page.test.mjs`:

```js
// Панель ассистента: кнопка и закрытие, режимы, запросы с фильтрами и объектом, рендер ответов,
// клик по цитате, история и удаление чатов, каталог, ошибка с повтором и остановка запроса.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RENDER = readFileSync(resolve(DIR, 'assistant-render.js'), 'utf8');
const APP = readFileSync(resolve(DIR, 'assistant.js'), 'utf8');
const FIXTURE = `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"></head><body><main id="page"><h1>Проверки ТЗ</h1></main><script>${RENDER}</script><script>${APP}</script></body></html>`;

const sampleNorm = () => ({
  answer: 'См. *(СН 2.04.01-2020, п.15.1, стр.36)* [1]. !Важное требование!',
  found: true,
  sources: [{ code: 'СН 2.04.01-2020', title: 'Защита от шума', prefix: 'п.', num: '15.1', page: 36 }],
  figures: [{ token: 'рис. 7.1', image: '/figure?doc=cn_20401&file=figures/img_1.png' }],
  hits: [{ token: '[СН 2.04.01-2020, п.15.1, стр.36]', kind: 'point', page_printed: 36, snippet: 'Допускаемый уровень шума' }],
  meta: { total_s: 4.2, retrieve_s: 0.4, llm_s: 3.1, usage: { total_tokens: 950 } },
  dropped_citations: [],
  grounding_issues: [],
});

function responseOf(status, payload) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload, text: async () => JSON.stringify(payload) };
}
const settle = (ms = 25) => new Promise((resolvePromise) => { setTimeout(resolvePromise, ms); });
async function waitFor(check, timeoutMs = 1500) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await check();
    if (value) return value;
    await settle(10);
  }
  throw new Error('условие не выполнилось вовремя');
}
const click = (window, node) => node.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
const submit = (window, form) => form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));

function openAssistant(t, { onFetch, search = '', stored } = {}) {
  const calls = [];
  const dom = new JSDOM(FIXTURE, {
    url: `http://127.0.0.1:8770/index.html${search}`,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      if (stored !== undefined) window.localStorage.setItem('tz-assistant-v1', JSON.stringify(stored));
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === 'string' ? input : input.url, 'http://127.0.0.1:8770');
        const method = (init.method || 'GET').toUpperCase();
        const body = init.body ? JSON.parse(init.body) : null;
        calls.push({ method, path: url.pathname, search: url.search, body, signal: init.signal });
        if (onFetch) {
          const custom = await onFetch({ url, method, body, init, calls });
          if (custom) return custom;
        }
        if (url.pathname === '/api/assistant/config') return responseOf(200, { norm: { keyConfigured: true }, docs: { agentId: 'custom/agent-11' }, pollMs: 10 });
        if (url.pathname === '/api/uploads/houses') return responseOf(200, { quarters: [{ name: 'Квартал 7', short: '7', houses: ['7.3', '7.4'] }, { name: 'Квартал 3', short: '3', houses: ['3.3'] }] });
        if (url.pathname === '/api/assistant/norm/state') return responseOf(200, { docs: [['СН 2.04.01-2020', 10], ['СН 3.01.01-2020', 5], ['ГОСТ 30108-94', 2]] });
        if (url.pathname === '/api/assistant/norm/docs') return responseOf(200, { docs: [{ code: 'СН 2.04.01-2020', title: 'Защита от шума', pages: 113, summary: 'Нормы проектирования защиты от шума.', version_label: 'Базовая редакция', cancelled: null, replaced_by: null }] });
        if (url.pathname === '/api/assistant/norm/ask' && method === 'POST') {
          if (body.question.startsWith('СН 2.04.01-2020')) return responseOf(200, { answer: 'Пункт 15.1: допустимые уровни шума.', sources: [], hits: [], figures: [], meta: {} });
          return responseOf(200, sampleNorm());
        }
        if (url.pathname === '/api/assistant/doc/ask' && method === 'POST') return responseOf(201, { runId: 'run-1' });
        if (url.pathname === '/api/assistant/doc/run') return responseOf(200, { status: 'done', agentName: 'Консультант по документации', answer: '**Ответ:** толщина 150 мм (АР, лист 14).\n\n| Лист | Значение |\n|---|---|\n| 14 | 150 |\n\n![Схема](/api/nw/attachment?path=img/1.png)' });
        throw new TypeError(`неожиданный запрос ${method} ${url.pathname}`);
      };
    },
  });
  t.after(() => dom.window.close());
  return { window: dom.window, document: dom.window.document, calls };
}

test('кнопка открывает панель, Esc и клик по фону закрывают, фокус возвращается', async (t) => {
  const { window, document } = openAssistant(t);
  await waitFor(() => document.getElementById('as-fab'));
  const fab = document.getElementById('as-fab');
  assert.ok(fab, 'кнопка ассистента смонтирована');
  assert.equal(document.getElementById('as-panel').hidden, true);
  click(window, fab);
  assert.equal(document.getElementById('as-panel').hidden, false);
  assert.equal(fab.getAttribute('aria-expanded'), 'true');
  assert.equal(document.getElementById('as-backdrop').hidden, false);
  await waitFor(() => document.querySelectorAll('#as-toolbar select').length === 2);
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(document.getElementById('as-panel').hidden, true);
  assert.equal(fab.getAttribute('aria-expanded'), 'false');
  assert.equal(document.activeElement, fab);
  click(window, fab);
  click(window, document.getElementById('as-backdrop'));
  assert.equal(document.getElementById('as-panel').hidden, true);
});

test('нормативный режим: фильтр типов, ответ с цитатами, источником и галереей, клик по цитате', async (t) => {
  const { window, document, calls } = openAssistant(t);
  await waitFor(() => document.getElementById('as-fab'));
  click(window, document.getElementById('as-fab'));
  await waitFor(() => document.querySelectorAll('#as-toolbar select').length === 2);
  click(window, document.querySelector('.as-tab[data-mode="norm"]'));
  await waitFor(() => document.querySelectorAll('.as-chip').length >= 3);
  const sn = [...document.querySelectorAll('.as-chip')].find((chip) => chip.dataset.type === 'СН');
  assert.ok(sn, 'есть чип СН');
  assert.match(sn.textContent, /СН.*2/);
  click(window, sn);
  assert.equal(document.querySelector('.as-chip[data-type="СН"]').classList.contains('is-on'), true);
  const input = document.getElementById('as-input');
  input.value = 'Какая звукоизоляция перекрытий?';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  submit(window, document.getElementById('as-form'));
  await waitFor(() => document.querySelector('#as-messages .as-srcs'));
  const ask = calls.filter((call) => call.path === '/api/assistant/norm/ask').at(-1);
  assert.equal(ask.body.question, 'Какая звукоизоляция перекрытий?');
  assert.deepEqual(ask.body.doc_types, ['СН']);
  assert.equal(ask.body.doc, null);
  assert.equal(ask.body.deep, false);
  assert.equal(ask.body.tree, false);
  assert.equal(ask.body.use_history, false);
  assert.equal(document.querySelector('.as-md mark').textContent, 'Важное требование');
  assert.match(document.querySelector('.as-citelink').textContent, /СН 2\.04\.01-2020/);
  assert.match(document.querySelector('.as-srcs li').textContent, /Защита от шума/);
  assert.match(document.querySelector('.as-figrow img').getAttribute('src'), /^\/api\/assistant\/norm\/figure\?doc=cn_20401&file=figures%2Fimg_1\.png$/);
  click(window, document.querySelector('.as-citelink'));
  await waitFor(() => calls.filter((call) => call.path === '/api/assistant/norm/ask').length === 2);
  await waitFor(() => document.querySelectorAll('#as-messages .as-msg.as-bot:not(.as-pending-msg)').length >= 2);
  const direct = calls.filter((call) => call.path === '/api/assistant/norm/ask').at(-1);
  assert.deepEqual(direct.body, { question: 'СН 2.04.01-2020, п.15.1, стр.36', doc: null });
  const stored = JSON.parse(window.localStorage.getItem('tz-assistant-v1'));
  const normChat = Object.values(stored.chats).find((chat) => chat.mode === 'norm');
  assert.equal(normChat.messages.length, 4);
  assert.equal(normChat.messages[0].text, 'Какая звукоизоляция перекрытий?');
  assert.equal(normChat.messages[1].kind, 'norm');
  assert.equal(normChat.docTypes[0], 'СН');
});

test('документация: объект из адреса, селекты, запрос с кварталом и домом, markdown-ответ', async (t) => {
  const { window, document, calls } = openAssistant(t, { search: `?quarter=${encodeURIComponent('Квартал 7')}&house=7.4` });
  await waitFor(() => document.getElementById('as-fab'));
  click(window, document.getElementById('as-fab'));
  await waitFor(() => document.querySelector('#as-toolbar select[data-field="quarter"]')?.value === 'Квартал 7');
  assert.equal(document.querySelector('#as-toolbar select[data-field="house"]').value, '7.4');
  const input = document.getElementById('as-input');
  input.value = 'Какая толщина утепления?';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  submit(window, document.getElementById('as-form'));
  await waitFor(() => document.querySelector('#as-messages .as-md table'));
  const ask = calls.find((call) => call.path === '/api/assistant/doc/ask');
  assert.equal(ask.body.question, 'Какая толщина утепления?');
  assert.equal(ask.body.quarter, 'Квартал 7');
  assert.equal(ask.body.house, '7.4');
  assert.equal(ask.body.history.length, 0);
  const userMessage = document.querySelector('.as-msg.as-user');
  assert.match(userMessage.textContent, /Квартал 7/);
  assert.match(userMessage.textContent, /7\.4/);
  const bubble = document.querySelector('.as-msg.as-bot .as-md');
  assert.match(bubble.textContent, /толщина 150/);
  assert.equal(bubble.querySelector('img').getAttribute('src'), '/api/nw/attachment?path=img%2F1.png');
  const stored = JSON.parse(window.localStorage.getItem('tz-assistant-v1'));
  const docsChat = Object.values(stored.chats).find((chat) => chat.mode === 'docs');
  assert.equal(docsChat.quarter, 'Квартал 7');
  assert.equal(docsChat.house, '7.4');
  assert.equal(docsChat.messages.length, 2);
  assert.equal(docsChat.messages[1].kind, 'docs');
});

test('история чатов: список, переключение, удаление и черновик', async (t) => {
  const stored = {
    active: { docs: null, norm: 'c1' },
    chats: {
      c1: { id: 'c1', mode: 'norm', title: 'Старый чат', createdAt: 1, updatedAt: 2, docTypes: [], doc: null, answerMode: 'standard', useContext: false, draft: '', messages: [{ role: 'user', text: 'вопрос 1', at: 1 }] },
      c2: { id: 'c2', mode: 'norm', title: 'Второй чат', createdAt: 3, updatedAt: 4, docTypes: ['СН'], doc: null, answerMode: 'standard', useContext: false, draft: 'черновик', messages: [{ role: 'user', text: 'вопрос 2', at: 3 }, { role: 'assistant', kind: 'norm', at: 4, response: sampleNorm() }] },
    },
  };
  const { window, document } = openAssistant(t, { stored });
  await waitFor(() => document.getElementById('as-fab'));
  click(window, document.getElementById('as-fab'));
  click(window, document.querySelector('.as-tab[data-mode="norm"]'));
  await waitFor(() => document.querySelectorAll('.as-chip').length >= 3);
  click(window, document.querySelector('[data-action="toggle-history"]'));
  assert.equal(document.getElementById('as-history').hidden, false);
  const rows = [...document.querySelectorAll('.as-history-row')];
  assert.equal(rows.length, 2);
  click(window, document.querySelector('.as-history-open[data-id="c2"]'));
  await waitFor(() => document.querySelector('#as-messages .as-srcs'));
  assert.equal(document.getElementById('as-history').hidden, true);
  assert.equal(document.getElementById('as-input').value, 'черновик');
  assert.match(document.querySelector('.as-msg.as-user').textContent, /вопрос 2/);
  click(window, document.querySelector('[data-action="toggle-history"]'));
  click(window, document.querySelector('.as-history-del[data-id="c1"]'));
  const saved = JSON.parse(window.localStorage.getItem('tz-assistant-v1'));
  assert.equal(saved.chats.c1, undefined);
  assert.ok(saved.chats.c2);
  assert.equal(saved.active.norm, 'c2');
});

test('каталог документов задаёт фильтр, ошибка предлагает повтор без дубля вопроса, дип-ресерч и остановка', async (t) => {
  const { window, document, calls } = openAssistant(t, {
    onFetch: async ({ url, body, init, calls: list }) => {
      if (url.pathname === '/api/assistant/norm/ask' && body?.question === 'Висит?') {
        return new Promise((resolve, reject) => {
          const abort = () => { const error = new Error('aborted'); error.name = 'AbortError'; reject(error); };
          if (init.signal.aborted) abort(); else init.signal.addEventListener('abort', abort, { once: true });
        });
      }
      if (url.pathname === '/api/assistant/norm/ask' && body?.question === 'Какая ошибка?'
        && list.filter((call) => call.path === '/api/assistant/norm/ask' && call.body?.question === 'Какая ошибка?').length === 1) {
        return responseOf(500, { error: 'DOC6.0 недоступен: timeout' });
      }
      if (url.pathname === '/api/assistant/norm/ask' && body?.deep) return responseOf(200, { run_id: 'deep-1' });
      if (url.pathname === '/api/assistant/norm/deep') {
        const count = list.filter((call) => call.path === '/api/assistant/norm/deep').length;
        if (count <= 1) return responseOf(200, { running: true, stage: 'search', stage_detail: 'ищу', steps: [] });
        return responseOf(200, { running: false, result: sampleNorm() });
      }
      return null;
    },
  });
  await waitFor(() => document.getElementById('as-fab'));
  click(window, document.getElementById('as-fab'));
  click(window, document.querySelector('.as-tab[data-mode="norm"]'));
  await waitFor(() => document.querySelectorAll('.as-chip').length >= 3);

  click(window, document.querySelector('[data-action="catalog-open"]'));
  await waitFor(() => document.querySelector('.as-doc-card'));
  const search = document.querySelector('[data-field="catalog-search"]');
  search.value = 'шум';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(document.querySelectorAll('.as-doc-card').length, 1);
  click(window, document.querySelector('.as-doc-card-head'));
  await waitFor(() => document.querySelector('.as-doc-body'));
  assert.match(document.querySelector('.as-doc-body p').textContent, /защиты от шума/);
  click(window, document.querySelector('[data-action="catalog-ask"]'));
  assert.match(document.querySelector('.as-docchip').textContent, /СН 2\.04\.01-2020/);
  assert.equal(document.getElementById('as-catalog').hidden, true);

  const input = document.getElementById('as-input');
  input.value = 'Какая ошибка?';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  submit(window, document.getElementById('as-form'));
  await waitFor(() => document.querySelector('#as-messages .as-warn'));
  const normalAsk = calls.filter((call) => call.path === '/api/assistant/norm/ask').at(-1);
  assert.equal(normalAsk.body.doc, 'СН 2.04.01-2020');
  click(window, document.querySelector('[data-action="retry"]'));
  await waitFor(() => document.querySelector('#as-messages .as-srcs'));
  assert.equal(document.querySelectorAll('#as-messages .as-msg.as-user').length, 1, 'вопрос не задублирован');
  assert.equal(document.querySelectorAll('#as-messages .as-warn').length, 0);

  click(window, document.querySelector('[data-action="answer-mode"][data-mode-value="deep"]'));
  input.value = 'Сложный вопрос';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  submit(window, document.getElementById('as-form'));
  await waitFor(() => calls.filter((call) => call.path === '/api/assistant/norm/deep').length >= 2 && document.querySelectorAll('#as-messages .as-srcs').length >= 2);
  const deepAsk = calls.filter((call) => call.path === '/api/assistant/norm/ask').at(-1);
  assert.equal(deepAsk.body.deep, true);
  assert.equal(deepAsk.body.tree, false);

  input.value = 'Висит?';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  submit(window, document.getElementById('as-form'));
  await waitFor(() => document.querySelector('.as-pending-msg'));
  assert.equal(document.querySelector('.as-send-label').textContent, 'Остановить');
  submit(window, document.getElementById('as-form'));
  await waitFor(() => document.querySelector('#as-messages .as-warn'));
  assert.match([...document.querySelectorAll('#as-messages .as-warn')].at(-1).textContent, /Остановлено/);
  assert.equal(document.querySelector('.as-pending-msg'), null);
});
```

- [ ] **Step 5: Запустить тесты интерфейса**

Run: `node --test tz-demo/experimental/test/assistant-page.test.mjs`
Expected: PASS — 5 тестов.

- [ ] **Step 6: Запустить все тесты эксперимента**

Run: `node --test tz-demo/experimental/test/*.test.mjs`
Expected: PASS — все существующие тесты и 3 новых файла (`assistant.test.mjs`, `assistant-render.test.mjs`, `assistant-page.test.mjs`), без регрессий.

---

### Task 6: Интеграция в `serve.mjs` и страницы эксперимента

**Files:**
- Modify: `tz-demo/experimental/serve.mjs` (импорты, опции, маршрут, статика, лог при старте)
- Modify: `tz-demo/experimental/index.html`, `tz-demo/experimental/uploads.html`, `tz-demo/experimental/reports.html` (подключение ассетов)
- Modify: `tz-demo/experimental/test/serve.test.mjs`

**Interfaces:**
- Consumes: `createDoc6Client` (Task 1), `createConsultantClient` (Task 2), `createAssistantRoutes` (Task 3), файлы `assistant.js`, `assistant.css`, `assistant-render.js` (Tasks 4–5).
- Produces: `createExperimentServer` с опциями `doc6Url`, `doc6Key`, `docAgentId`, `assistantTimeoutMs`, `assistantPollMs`, `assistantRunTimeoutMs`; статические маршруты `/assistant.js`, `/assistant.css`, `/assistant-render.js`; диспетчеризация `/api/assistant/*` до общего прокси.

- [ ] **Step 1: Дописать падающий тест в `test/serve.test.mjs`**

Дописать в конец `tz-demo/experimental/test/serve.test.mjs`:

```js
test('сервер: статика ассистента, маршрут /api/assistant/config до прокси и подключение в страницах', async (t) => {
  const backendSeen = [];
  const backend = createServer((req, res) => {
    backendSeen.push(req.url);
    if (req.url === '/') res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE);
    else res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' }).end('{"error":"нет маршрута"}');
  });
  const backendUrl = await listen(backend);
  t.after(() => new Promise((resolvePromise) => backend.close(resolvePromise)));

  const server = createExperimentServer({
    backend: backendUrl,
    doc6Url: 'http://127.0.0.1:1',
    doc6Key: 'secret-key',
    docAgentId: 'custom/agent-11',
    assistantPollMs: 15,
  });
  const base = await listen(server);
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));

  const config = await fetch(`${base}/api/assistant/config`);
  assert.equal(config.status, 200);
  const body = await config.json();
  assert.deepEqual(body, { norm: { keyConfigured: true }, docs: { agentId: 'custom/agent-11' }, pollMs: 15 });
  assert.equal(backendSeen.some((url) => url.startsWith('/api/assistant/')), false, 'маршрут ассистента не уходит в прокси');

  const js = await fetch(`${base}/assistant.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type') || '', /text\/javascript/);
  assert.match(await js.text(), /tz-assistant-root/);
  const css = await fetch(`${base}/assistant.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type') || '', /text\/css/);
  assert.match(await css.text(), /\.as-panel/);
  const renderJs = await fetch(`${base}/assistant-render.js`);
  assert.equal(renderJs.status, 200);
  assert.match(await renderJs.text(), /TZAssistantRender/);

  for (const page of ['/', '/uploads.html', '/reports.html']) {
    const html = await (await fetch(`${base}${page}`)).text();
    assert.match(html, /<link rel="stylesheet" href="\/assistant\.css">/, `${page}: стили ассистента`);
    assert.match(html, /<script src="\/assistant-render\.js"><\/script>/, `${page}: рендерер ассистента`);
    assert.match(html, /<script src="\/assistant\.js"><\/script>/, `${page}: скрипт ассистента`);
  }
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node --test tz-demo/experimental/test/serve.test.mjs`
Expected: FAIL — `/api/assistant/config` возвращает 404/проксируется, `/assistant.js` отсутствует.

- [ ] **Step 3: Изменить `serve.mjs`**

1. Импорты после строки `import { createStandardsChecks } from './standards.mjs';`:

```js
import { createStandardsChecks } from './standards.mjs';
import { createDoc6Client } from './assistant-doc6.mjs';
import { createConsultantClient } from './assistant-consultant.mjs';
import { createAssistantRoutes } from './assistant.mjs';
```

2. Константы после `const STANDARDS_RUN_API = '/api/standards/run';`:

```js
const STANDARDS_RUN_API = '/api/standards/run';
// Ассистент: DOC6.0, агент-консультант сайта NW и статика оверлея.
const DEFAULT_DOC6_URL = 'https://doc6.dev-bim.com';
const DEFAULT_DOC_AGENT = 'custom/agent-11';
const ASSISTANT_STATIC = {
  '/assistant.js': { file: 'assistant.js', type: 'text/javascript; charset=utf-8' },
  '/assistant.css': { file: 'assistant.css', type: 'text/css; charset=utf-8' },
  '/assistant-render.js': { file: 'assistant-render.js', type: 'text/javascript; charset=utf-8' },
};
```

3. В JSDoc `createExperimentServer` после строки `@param {typeof fetch} [options.standardsFetch] ...` добавить:

```js
 * @param {string} [options.doc6Url] Адрес DOC6.0 для нормативного режима ассистента.
 * @param {string} [options.doc6Key] Ключ DOC6 (DOCEXP_CHAT_KEY); пусто — гостевой доступ.
 * @param {string} [options.docAgentId] Идентификатор агента-консультанта на сайте NW.
 * @param {number} [options.assistantTimeoutMs] Таймаут запроса ассистента к DOC6/NW.
 * @param {number} [options.assistantPollMs] Интервал опроса дип-ресерча и прогона консультанта.
 * @param {number} [options.assistantRunTimeoutMs] Предел ожидания прогона консультанта.
```

4. В деструктуризацию параметров после `standardsFetch = fetch,` добавить:

```js
  doc6Url = process.env.TZ_ASSISTANT_DOC6_URL ?? DEFAULT_DOC6_URL,
  doc6Key = process.env.DOCEXP_CHAT_KEY ?? '',
  docAgentId = process.env.TZ_ASSISTANT_DOC_AGENT ?? DEFAULT_DOC_AGENT,
  assistantTimeoutMs = Number.parseInt(process.env.TZ_ASSISTANT_REQUEST_TIMEOUT_MS ?? '', 10) || 120_000,
  assistantPollMs = Number.parseInt(process.env.TZ_ASSISTANT_POLL_MS ?? '', 10) || 2000,
  assistantRunTimeoutMs = Number.parseInt(process.env.TZ_ASSISTANT_RUN_TIMEOUT_MS ?? '', 10) || 900_000,
```

5. После создания `standards` (после блока `const standards = createStandardsChecks({...});`) добавить:

```js
  const doc6 = createDoc6Client({ baseUrl: doc6Url, apiKey: doc6Key, timeoutMs: assistantTimeoutMs });
  const consultant = createConsultantClient({ nwUrl, agentId: docAgentId, timeoutMs: assistantTimeoutMs });
  const assistantRoute = createAssistantRoutes({ doc6, consultant, pollMs: assistantPollMs, runTimeoutMs: assistantRunTimeoutMs });
```

6. В `staticRoute` заменить блок выбора файла и заголовка:

```js
    const name = STATIC_PAGES[pathname];
    if (!name) {
      sendText(res, 404, 'Не найдено');
      return;
    }
    const file = resolve(root, name);
    if (file !== root && !file.startsWith(root + sep)) {
      sendText(res, 403, 'Запрещено');
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      sendText(res, 404, 'Не найдено');
    }
```

на:

```js
    const asset = ASSISTANT_STATIC[pathname];
    const name = STATIC_PAGES[pathname] ?? asset?.file;
    if (!name) {
      sendText(res, 404, 'Не найдено');
      return;
    }
    const file = resolve(root, name);
    if (file !== root && !file.startsWith(root + sep)) {
      sendText(res, 403, 'Запрещено');
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': asset?.type ?? TYPES['.html'], 'cache-control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      sendText(res, 404, 'Не найдено');
    }
```

7. В диспетчере запросов после строки `if (await standardsRoute(req, res, pathname, search)) return;` добавить:

```js
    if (await assistantRoute(req, res, pathname, search)) return;
```

8. В блоке `if (isMain)` после строки лога про проверку актуальности норм добавить:

```js
    const assistantDoc6 = process.env.TZ_ASSISTANT_DOC6_URL ?? DEFAULT_DOC6_URL;
    const assistantKey = Boolean((process.env.DOCEXP_CHAT_KEY ?? '').trim());
    const assistantAgent = process.env.TZ_ASSISTANT_DOC_AGENT ?? DEFAULT_DOC_AGENT;
    console.log(`Ассистент: DOC6 ${assistantDoc6}; ключ ${assistantKey ? 'задан' : 'не задан (гостевой доступ)'}; агент ${assistantAgent}`);
```

- [ ] **Step 4: Подключить ассеты в трёх страницах**

В `tz-demo/experimental/index.html` заменить уникальный фрагмент:

```html
  .selected-actions { margin-left: 0; }
}
</style>
</head>
```

на:

```html
  .selected-actions { margin-left: 0; }
}
</style>
<link rel="stylesheet" href="/assistant.css">
</head>
```

и в конце файла заменить:

```html
  setInterval(pollPageState, 15_000);
})();
</script>
</body>
</html>
```

на:

```html
  setInterval(pollPageState, 15_000);
})();
</script>
<script src="/assistant-render.js"></script>
<script src="/assistant.js"></script>
</body>
</html>
```

В `tz-demo/experimental/uploads.html` заменить:

```html
@media (max-width: 520px) {
  .page-nav a { padding: 0 10px; }
  .page-nav a svg { display: none; }
}
</style>
</head>
```

на:

```html
@media (max-width: 520px) {
  .page-nav a { padding: 0 10px; }
  .page-nav a svg { display: none; }
}
</style>
<link rel="stylesheet" href="/assistant.css">
</head>
```

и в конце:

```html
  applySelection(wanted.get('quarter') ?? '', wanted.get('house') ?? '');
  renderAll();
})();
</script>
</body>
</html>
```

на:

```html
  applySelection(wanted.get('quarter') ?? '', wanted.get('house') ?? '');
  renderAll();
})();
</script>
<script src="/assistant-render.js"></script>
<script src="/assistant.js"></script>
</body>
</html>
```

В `tz-demo/experimental/reports.html` заменить:

```html
</style>
</head>
```

на:

```html
</style>
<link rel="stylesheet" href="/assistant.css">
</head>
```

и в конце:

```html
  </section>
</main>
</body>
</html>
```

на:

```html
  </section>
</main>
<script src="/assistant-render.js"></script>
<script src="/assistant.js"></script>
</body>
</html>
```

- [ ] **Step 5: Запустить тесты сервера и страниц**

Run: `node --test tz-demo/experimental/test/serve.test.mjs tz-demo/experimental/test/page.test.mjs tz-demo/experimental/test/uploads.test.mjs`
Expected: PASS — новые проверки статики/маршрута и существующие тесты страниц (внешние скрипты в JSDOM не исполняются, разметка страниц не ломается).

---

### Task 7: Агент-консультант на сайте NW, документация и финальная проверка

**Files:**
- Create: `tz-demo/tools/ensure-consultant-agent.mjs`
- Modify (вне репозитория): `~/.dsh-north-waterfront/storages/custom_agent_presets.json`
- Modify: `tz-demo/experimental/README.md`
- Modify: `tz-demo/README.md`

**Interfaces:**
- Consumes: сервер эксперимента из Tasks 1–6; `GET http://127.0.0.1:3081/plugins/checks/api/agents`.
- Produces: пресет `custom/agent-11` «Консультант по документации» с инструментами `drawing5`, `todo`; документацию ассистента; результат полного прогона тестов.

- [ ] **Step 1: Создать скрипт установки пресета агента**

Создать `tz-demo/tools/ensure-consultant-agent.mjs`:

```js
// Добавляет кастомного агента «Консультант по документации» (custom/agent-11) в хранилище пресетов
// сайта NW с резервной копией файла. Запуск: node tz-demo/tools/ensure-consultant-agent.mjs [путь]
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const file = process.argv[2] ?? join(homedir(), '.dsh-north-waterfront', 'storages', 'custom_agent_presets.json');
const data = JSON.parse(readFileSync(file, 'utf8'));
const agents = data?.tables?.agents;
if (!agents || typeof agents !== 'object') throw new Error(`в ${file} нет tables.agents`);
const entry = {
  id: 'custom/agent-11',
  slug: 'agent-11',
  name: 'Консультант по документации',
  description: 'ответы на вопросы по проектной документации дома',
  instructions: 'Ты — консультант по проектной документации выбранного дома. Отвечай на вопросы пользователя инструментами работы с чертежами и ТЗ дома. Каждое значение подкрепляй адресом: файл, лист, раздел, таблица, ось. Если данных в документации нет — честно скажи, что не найдено. Требование задания о PDF-отчёте не выполняй, если пользователь прямо не просит отчёт: ответь текстом по существу вопроса.',
  tools: ['drawing5', 'todo'],
  isOrchestrator: false,
  delegates: [],
  orchestratorMaxIterations: 3,
  orchestratorMaxParallel: 3,
  orchestratorAutoReport: true,
  hidden: false,
  version: 1,
  updatedAt: new Date().toISOString(),
};
const existing = agents['custom/agent-11'];
if (existing && existing.name !== entry.name) throw new Error('идентификатор custom/agent-11 занят другим агентом');
if (!existing) {
  copyFileSync(file, `${file}.bak-assistant-${Date.now()}`);
  agents['custom/agent-11'] = entry;
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  console.log('Добавлен custom/agent-11 «Консультант по документации»');
} else {
  console.log('custom/agent-11 уже настроен');
}
```

- [ ] **Step 2: Установить пресет и проверить каталог агентов NW**

Run: `node tz-demo/tools/ensure-consultant-agent.mjs`
Expected: `Добавлен custom/agent-11 «Консультант по документации»` (или `уже настроен` при повторе).

Run: `curl -s http://127.0.0.1:3081/plugins/checks/api/agents`
Expected: JSON содержит объект `{"id":"custom/agent-11","name":"Консультант по документации",...}`. Если сайт NW ещё не запущен или не перечитал хранилище — запустить/перезапустить сайт NW штатным лаунчером (`dsh-web-north-waterfront.cmd restart`) и повторить проверку.

- [ ] **Step 3: Обновить `tz-demo/experimental/README.md`**

Перед заголовком `## Сервер` вставить раздел:

```md
## Ассистент по проектной и нормативной документации

На всех страницах эксперимента в правом нижнем углу есть круглая кнопка «Ассистент по документации»; она открывает правую выдвижную панель поверх страницы. Панель работает в двух режимах:

- **Документация** — вопросы по проектной документации выбранного дома через агента-консультанта на сайте NW (`custom/agent-11`, инструменты `drawing5`/`todo`, запуск и опрос через `/plugins/checks/api/start` и `/plugins/checks/api/run`). Квартал и дом выбираются в панели (по умолчанию из `?quarter=&house=` адреса страницы) и уходят в каждый вопрос вместе со сжатым контекстом последних реплик; ответ рендерится как markdown.
- **Нормативная база** — ассистент DOC6.0 через серверный прокси `/api/assistant/norm/*`: типы ТНПА (СН/СП/ГОСТ/ТКП/СТБ), режимы «Обычный»/«Дип-ресерч»/«Древо решений», галочка контекста диалога, каталог документов «База документов» с фильтром по документу. Форматирование ответов повторяет DOC6: markdown, `!важное!` → жёлтая подсветка, кликабельные цитаты `*(код, п.N, стр.K)* [n]` и источники с прямым запросом по пункту, сворачиваемые «найденные фрагменты», галерея рисунков через прокси `/api/assistant/norm/figure`, график расчёта, формулы KaTeX (с мягкой деградацией без сети), подвал со временем и токенами.

Чаты хранятся в `localStorage` (`tz-assistant-v1`) раздельно по режимам: список истории, переключение, удаление, «Новый чат» и черновик ввода. Во время ответа кнопка ввода становится «Остановить»; ошибка показывается в ленте с кнопкой «Повторить». Ключ DOC6 в браузер не передаётся: прокси держит `DOCEXP_CHAT_KEY` в окружении сервера.

Сборка ассетов не нужна: `assistant-doc6.mjs`, `assistant-consultant.mjs`, `assistant.mjs` — серверные модули; `assistant.js`, `assistant.css`, `assistant-render.js` раздаёт `serve.mjs`.
```

В таблицу маршрутов раздела `## Сервер` после строки с `/api/standards/run` добавить строки:

```md
| `GET /api/assistant/config` | конфигурация ассистента: `{ norm: { keyConfigured }, docs: { agentId }, pollMs }` без секретов |
| `POST /api/assistant/norm/ask`, `GET /api/assistant/norm/deep\|docs\|state`, `GET /api/assistant/norm/figure` | прокси DOC6.0 (`TZ_ASSISTANT_DOC6_URL`, ключ `DOCEXP_CHAT_KEY`): вопросы, дип-ресерч, каталог, счётчики типов и картинки |
| `POST /api/assistant/doc/ask`, `GET /api/assistant/doc/run?id=` | запуск и опрос агента-консультанта на сайте NW (`TZ_ASSISTANT_DOC_AGENT`, по умолчанию `custom/agent-11`) |
```

После абзаца про `.env` и `TZ_STANDARDS_*` добавить:

```md
Для ассистента сервер также читает `TZ_ASSISTANT_DOC6_URL` (по умолчанию `https://doc6.dev-bim.com`), `DOCEXP_CHAT_KEY` (без ключа DOC6 работает в гостевом режиме с лимитами), `TZ_ASSISTANT_DOC_AGENT` (по умолчанию `custom/agent-11`), `TZ_ASSISTANT_REQUEST_TIMEOUT_MS` (по умолчанию 120000), `TZ_ASSISTANT_POLL_MS` (по умолчанию 2000) и `TZ_ASSISTANT_RUN_TIMEOUT_MS` (по умолчанию 900000). Пресет агента-консультанта устанавливается командой `node tz-demo/tools/ensure-consultant-agent.mjs` (с резервной копией `custom_agent_presets.json`); без него консультант отвечает ошибкой с подсказкой проверить агента на сайте NW.
```

В раздел `## Тесты` после строки с `test/serve.test.mjs` добавить:

```md
- `test/assistant.test.mjs` — клиент DOC6.0 (ключ, ошибки, таймауты), сборка задачи и клиент консультанта NW, маршруты `/api/assistant/*`: конфигурация, белый список полей, deep, docs/state/figure, запуск/фазы/таймаут прогона.
- `test/assistant-render.test.mjs` — рендерер: markdown, `!подсветка!`, цитаты DOC6, источники, галерея и переписывание URL на прокси, экранирование.
- `test/assistant-page.test.mjs` — JSDOM: кнопка и закрытие панели, режимы и фильтры, запросы обоих режимов, клик по цитате, история/удаление чатов, каталог, ошибка с повтором, дип-ресерч и остановка.
```

- [ ] **Step 4: Обновить `tz-demo/README.md`**

Заменить уникальный фрагмент:

```md
Подробности и тесты — в `tz-demo/experimental/README.md`.

## Тесты
```

на:

```md
Подробности и тесты — в `tz-demo/experimental/README.md`.

На всех страницах эксперимента есть плавающая кнопка ассистента: панель работает в режимах «Документация» (агент-консультант по проектной документации дома на сайте NW через «Чертежи») и «Нормативная база» (DOC6.0 через серверный прокси, форматирование ответов как в DOC6, каталог документов, дип-ресерч и древо решений). История чатов хранится в `localStorage`; ключ DOC6 остаётся на сервере. Настройка и маршруты — в `tz-demo/experimental/README.md`.

## Тесты
```

- [ ] **Step 5: Финальный прогон всех тестов эксперимента**

Run: `node --test tz-demo/experimental/test/*.test.mjs`
Expected: PASS — `assistant.test.mjs`, `assistant-render.test.mjs`, `assistant-page.test.mjs`, `serve.test.mjs`, `page.test.mjs`, `documents.test.mjs`, `standards.test.mjs`, `uploads.test.mjs` без падений.

- [ ] **Step 6: Живая проверка (вручную, при запущенных сервисах)**

1. Убедиться, что живое демо на `8766` и сайт NW на `3081` запущены; запустить `node tz-demo/experimental/serve.mjs` и открыть `http://127.0.0.1:8770/`.
2. Нажать круглую кнопку ассистента: открывается правая панель, в шапке видны режимы «Документация» и «Нормативная база».
3. В «Нормативной базе» убедиться, что пришёл `/api/assistant/norm/state` (чипы типов), задать вопрос, например «Какие требования к звукоизоляции перекрытий между квартирами?» — проверить markdown, кликабельную цитату (клик открывает пункт), блок «Источники», сворачиваемые фрагменты; при наличии ключа в `.env` убедиться, что `/api/assistant/config` показывает `keyConfigured: true`.
4. В «Документации» проверить селекты квартала и дома, задать вопрос по проектной документации выбранного дома — убедиться, что прогон создаётся в журнале NW и ответ приходит с адресами листов; при `TZ_ASSISTANT_DOC_AGENT=custom/agent-11` проверить, что агент виден в `/plugins/checks/api/agents`.
5. Закрыть панель Esc, перезагрузить страницу, открыть снова: история чатов и черновик на месте.
```

Этот шаг не входит в автоматические тесты: внешние DOC6/NW требуют ключа и запущенных сервисов.
