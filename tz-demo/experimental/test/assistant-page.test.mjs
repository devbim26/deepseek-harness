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
const CSS = readFileSync(resolve(DIR, 'assistant.css'), 'utf8');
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

function openAssistant(t, { onFetch, search = '', stored, onWindow } = {}) {
  const calls = [];
  const dom = new JSDOM(FIXTURE, {
    url: `http://127.0.0.1:8770/index.html${search}`,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      if (onWindow) onWindow(window);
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
        if (url.pathname === '/api/assistant/health') return responseOf(200, { ok: true, mode: url.searchParams.get('mode') });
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

test('окно ассистента открывается на половину экрана и регулирует ширину', async (t) => {
  assert.match(CSS, /\.as-panel\s*\{[^}]*width:\s*min\(100vw,\s*max\(360px,\s*50vw\)\)/);
  const { window, document } = openAssistant(t, {
    onWindow(window) {
      window.innerWidth = 1024;
    },
  });
  await waitFor(() => document.getElementById('as-fab'));
  const panel = document.getElementById('as-panel');
  const resizer = document.getElementById('as-resizer');
  assert.equal(resizer.getAttribute('role'), 'separator');
  assert.equal(resizer.getAttribute('aria-orientation'), 'vertical');
  assert.equal(resizer.getAttribute('aria-controls'), 'as-panel');
  panel.getBoundingClientRect = () => ({ width: Number.parseFloat(panel.style.width) || 512 });
  click(window, document.getElementById('as-fab'));
  assert.equal(panel.hidden, false);
  assert.equal(resizer.getAttribute('aria-valuemin'), '360');
  assert.equal(resizer.getAttribute('aria-valuemax'), '1024');
  assert.equal(resizer.getAttribute('aria-valuenow'), '512');

  resizer.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 600 }));
  assert.equal(document.body.classList.contains('as-resizing'), true);
  window.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientX: 520 }));
  window.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, clientX: 520 }));
  assert.equal(document.body.classList.contains('as-resizing'), false);
  assert.equal(panel.style.width, '592px');
  assert.equal(resizer.getAttribute('aria-valuenow'), '592');
  assert.equal(window.localStorage.getItem('tz-assistant-width-v1'), '592');

  resizer.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 592 }));
  window.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientX: 2400 }));
  window.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, clientX: 2400 }));
  assert.equal(panel.style.width, '360px');
  resizer.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 360 }));
  window.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientX: -1200 }));
  window.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, clientX: -1200 }));
  assert.equal(panel.style.width, '1024px');

  resizer.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
  assert.equal(panel.style.width, '1024px');
  resizer.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }));
  assert.equal(panel.style.width, '');
  assert.equal(window.localStorage.getItem('tz-assistant-width-v1'), null);
  resizer.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
  assert.equal(panel.style.width, '536px');
  resizer.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  assert.equal(panel.style.width, '512px');
  resizer.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
  assert.equal(panel.style.width, '1024px');
  resizer.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
  assert.equal(panel.style.width, '');

  resizer.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 512 }));
  window.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientX: 437 }));
  window.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, clientX: 437 }));
  assert.equal(window.localStorage.getItem('tz-assistant-width-v1'), '587');
  await settle(50);
});

test('окно ассистента восстанавливает сохранённую ширину и зажимает её по экрану', async (t) => {
  const { window, document } = openAssistant(t, {
    onWindow(window) {
      window.innerWidth = 1024;
      window.localStorage.setItem('tz-assistant-width-v1', '700');
    },
  });
  await waitFor(() => document.getElementById('as-fab'));
  const panel = document.getElementById('as-panel');
  panel.getBoundingClientRect = () => ({ width: Number.parseFloat(panel.style.width) || 512 });
  click(window, document.getElementById('as-fab'));
  assert.equal(panel.style.width, '700px');
  assert.equal(document.getElementById('as-resizer').getAttribute('aria-valuenow'), '700');

  window.innerWidth = 640;
  window.dispatchEvent(new window.Event('resize'));
  assert.equal(panel.style.width, '640px');
  window.innerWidth = 1200;
  window.dispatchEvent(new window.Event('resize'));
  assert.equal(panel.style.width, '700px');
  await settle(50);
});

test('на узком экране окно ассистента занимает всю ширину без перегородки', async (t) => {
  const { window, document } = openAssistant(t, {
    onWindow(window) {
      window.innerWidth = 500;
      window.localStorage.setItem('tz-assistant-width-v1', '400');
    },
  });
  await waitFor(() => document.getElementById('as-fab'));
  const panel = document.getElementById('as-panel');
  panel.getBoundingClientRect = () => ({ width: Number.parseFloat(panel.style.width) || 500 });
  click(window, document.getElementById('as-fab'));
  assert.equal(panel.style.width, '500px');
  assert.equal(document.getElementById('as-resizer').getAttribute('aria-valuemin'), '500');
  assert.equal(document.getElementById('as-resizer').getAttribute('aria-valuemax'), '500');
  await settle(50);
});

test('нормативный режим: без панели кнопок, ответ с цитатами, источником и галереей, клик по цитате', async (t) => {
  const { window, document, calls } = openAssistant(t);
  await waitFor(() => document.getElementById('as-fab'));
  click(window, document.getElementById('as-fab'));
  await waitFor(() => document.querySelectorAll('#as-toolbar select').length === 2);
  click(window, document.querySelector('.as-tab[data-mode="norm"]'));
  await waitFor(() => document.getElementById('as-toolbar').hidden);
  assert.equal(document.getElementById('as-toolbar').textContent, '');
  assert.equal(document.getElementById('as-catalog'), null);
  const input = document.getElementById('as-input');
  input.value = 'Какая звукоизоляция перекрытий?';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  submit(window, document.getElementById('as-form'));
  await waitFor(() => document.querySelector('#as-messages .as-srcs'));
  const ask = calls.filter((call) => call.path === '/api/assistant/norm/ask').at(-1);
  assert.equal(ask.body.question, 'Какая звукоизоляция перекрытий?');
  assert.equal(ask.body.doc_types, null);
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
});

test('нормативный ответ: инлайн-формулы запускают KaTeX без блочных формул', async (t) => {
  const mathCalls = [];
  const stored = {
    active: { docs: null, norm: 'cm' },
    chats: {
      cm: {
        id: 'cm', mode: 'norm', title: 'Формулы', createdAt: 1, updatedAt: 2, docTypes: [], doc: null,
        answerMode: 'standard', useContext: false, draft: '',
        messages: [
          { role: 'user', text: 'Какие индексы нормируются?', at: 1 },
          {
            role: 'assistant', kind: 'norm', at: 2,
            response: {
              answer: 'Индекс изоляции воздушного шума конструкции $R_w$, дБ и $R_{A,тран}$, дБА.',
              found: true, sources: [], figures: [], hits: [], meta: {},
            },
          },
        ],
      },
    },
  };
  const { window, document } = openAssistant(t, {
    stored,
    onWindow(window) {
      window.renderMathInElement = (root, options) => mathCalls.push({ root, options });
    },
  });
  await waitFor(() => document.getElementById('as-fab'));
  click(window, document.getElementById('as-fab'));
  click(window, document.querySelector('.as-tab[data-mode="norm"]'));
  await waitFor(() => mathCalls.length === 1);
  assert.equal(mathCalls[0].root.id, 'as-messages');
  assert.match(mathCalls[0].root.textContent, /\$R_w\$.*\$R_\{A,тран\}\$/);
  assert.equal(JSON.stringify(mathCalls[0].options.delimiters), JSON.stringify([
    { left: '$$', right: '$$', display: true },
    { left: '$', right: '$', display: false },
  ]));
  assert.equal(mathCalls[0].options.throwOnError, false);
});

test('документация: объект из адреса, селекты, запрос с кварталом и домом, markdown-ответ', async (t) => {
  const { window, document, calls } = openAssistant(t, { search: `?quarter=${encodeURIComponent('Квартал 7')}&house=7.4&document=tz_20261218093922_9e1990` });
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
  assert.equal(ask.body.document, 'tz_20261218093922_9e1990');
  assert.equal('history' in ask.body, false);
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

test('доступность сервера: кружок и надпись, проверка по активному режиму', async (t) => {
  assert.match(CSS, /\.as-server\[data-state="online"\] \.as-server-dot\s*\{[^}]*background:\s*#1f9d55/);
  assert.match(CSS, /\.as-server\[data-state="offline"\] \.as-server-dot\s*\{[^}]*background:\s*#d64545/);
  const { window, document, calls } = openAssistant(t, {
    onFetch: async ({ url }) => {
      if (url.pathname === '/api/assistant/health') {
        const mode = url.searchParams.get('mode');
        return mode === 'norm' ? responseOf(200, { ok: true, mode }) : responseOf(503, { ok: false, mode });
      }
      return null;
    },
  });
  await waitFor(() => document.getElementById('as-fab'));
  click(window, document.getElementById('as-fab'));
  const badge = document.getElementById('as-server');
  assert.ok(badge, 'индикатор доступности смонтирован');
  assert.equal(badge.getAttribute('role'), 'status');
  assert.equal(badge.getAttribute('title'), 'Доступность сервера');
  assert.ok(badge.querySelector('.as-server-dot'));
  await waitFor(() => badge.dataset.state === 'offline');
  assert.equal(badge.querySelector('.as-server-text').textContent, 'Сервер недоступен');
  click(window, document.querySelector('.as-tab[data-mode="norm"]'));
  await waitFor(() => badge.dataset.state === 'online');
  assert.equal(badge.querySelector('.as-server-text').textContent, 'Сервер доступен');
  const modes = calls.filter((call) => call.path === '/api/assistant/health').map((call) => new URLSearchParams(call.search).get('mode'));
  assert.ok(modes.includes('docs'));
  assert.ok(modes.includes('norm'));
});

test('каждый новый вопрос — новая сессия без истории прошлых реплик', async (t) => {
  const { window, document, calls } = openAssistant(t, { search: `?quarter=${encodeURIComponent('Квартал 7')}&house=7.4` });
  await waitFor(() => document.getElementById('as-fab'));
  click(window, document.getElementById('as-fab'));
  await waitFor(() => document.querySelector('#as-toolbar select[data-field="quarter"]')?.value === 'Квартал 7');
  const input = document.getElementById('as-input');
  const questions = ['Первый вопрос?', 'Уточняющий вопрос?'];
  for (const [index, question] of questions.entries()) {
    input.value = question;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    submit(window, document.getElementById('as-form'));
    await waitFor(() => calls.filter((call) => call.path === '/api/assistant/doc/ask').length === index + 1);
    await waitFor(() => document.querySelectorAll('#as-messages .as-msg.as-bot:not(.as-pending-msg)').length === index + 1);
  }
  const asks = calls.filter((call) => call.path === '/api/assistant/doc/ask');
  assert.deepEqual(asks.map((ask) => ask.body.question), questions);
  for (const ask of asks) assert.equal('history' in ask.body, false);
  assert.equal(document.querySelectorAll('#as-messages .as-msg.as-user').length, 2);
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
  await waitFor(() => document.getElementById('as-toolbar').hidden);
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

test('ошибка предлагает повтор без дубля вопроса и остановка', async (t) => {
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
      return null;
    },
  });
  await waitFor(() => document.getElementById('as-fab'));
  click(window, document.getElementById('as-fab'));
  click(window, document.querySelector('.as-tab[data-mode="norm"]'));
  await waitFor(() => document.getElementById('as-toolbar').hidden);

  const input = document.getElementById('as-input');
  input.value = 'Какая ошибка?';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  submit(window, document.getElementById('as-form'));
  await waitFor(() => document.querySelector('#as-messages .as-warn'));
  const normalAsk = calls.filter((call) => call.path === '/api/assistant/norm/ask').at(-1);
  assert.equal(normalAsk.body.doc, null);
  assert.equal(normalAsk.body.deep, false);
  click(window, document.querySelector('[data-action="retry"]'));
  await waitFor(() => document.querySelector('#as-messages .as-srcs'));
  assert.equal(document.querySelectorAll('#as-messages .as-msg.as-user').length, 1, 'вопрос не задублирован');
  assert.equal(document.querySelectorAll('#as-messages .as-warn').length, 0);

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
