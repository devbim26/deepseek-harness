// Клиент DOC6.0, клиент консультанта NW и маршруты /api/assistant/* сервера эксперимента:
// запросы к локальным фейковым серверам, белый список полей, ключ, ошибки и таймауты.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createDoc6Client } from '../assistant-doc6.mjs';
import { TASK_LIMIT, composeConsultantTask, createConsultantClient } from '../assistant-consultant.mjs';
import { createAssistantRoutes } from '../assistant.mjs';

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
