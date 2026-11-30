import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoServer } from '../serve.mjs';

const AGENT = 'custom/proverki-tz';
const REPORT_PATH = 'NW/Квартал 7/отчёт.pdf';

// Подставной сайт NW: каталог агентов, прогон со статусами по опросам и файл отчёта.
// Плагинные сообщения об ошибках воспроизводятся дословно — демо передаёт их без изменений.
async function startFakeNw(t) {
  const state = { started: [], runs: new Map(), hits: { run: 0, start: 0 }, breakFirst: new Set() };
  const json = (res, status, payload) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(payload));
  };
  // Сброс соединения вместо ответа — как сайт, закрывший соединение keep-alive под запросом.
  const breaks = (req, route) => {
    state.hits[route] += 1;
    if (!state.breakFirst.delete(route)) return false;
    req.socket.resetAndDestroy();
    return true;
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/plugins/checks/api/agents') {
      json(res, 200, { agents: [{ id: AGENT, name: 'Проверки ТЗ', description: 'проверка пунктов ТЗ', isOrchestrator: false }] });
    } else if (req.method === 'POST' && url.pathname === '/plugins/checks/api/start') {
      let raw = '';
      req.on('data', (chunk) => { raw += chunk; });
      req.on('end', () => {
        if (breaks(req, 'start')) return;
        const body = JSON.parse(raw);
        state.started.push(body);
        if (body.agents?.[0]?.id !== AGENT) {
          json(res, 400, { error: `агент «${body.agents?.[0]?.id ?? ''}» не найден в каталоге сайта` });
          return;
        }
        if (typeof body.task !== 'string' || body.task.trim() === '') {
          json(res, 400, { error: 'поле «задача» не должно быть пустым' });
          return;
        }
        const id = `run-test-${state.runs.size + 1}`;
        state.runs.set(id, { polls: 0, run: { id, status: 'running', steps: [{ agentId: body.agents[0].id, agentName: 'Проверки ТЗ', status: 'pending' }] } });
        json(res, 201, { run: state.runs.get(id).run });
      });
    } else if (req.method === 'GET' && url.pathname === '/plugins/checks/api/run') {
      if (breaks(req, 'run')) return;
      const entry = state.runs.get(url.searchParams.get('id') ?? '');
      if (entry === undefined) {
        json(res, 404, { error: 'прогон не найден' });
        return;
      }
      entry.polls += 1;
      const step = entry.run.steps[0];
      if (entry.polls === 1) step.status = 'running';
      else if (entry.polls >= 2) {
        step.status = 'done';
        step.answer = 'Соответствует: ширина 1,8 м — лист 7.';
        step.reportPath = REPORT_PATH;
        step.reportName = 'отчёт.pdf';
        entry.run.status = 'done';
      }
      json(res, 200, { run: entry.run });
    } else if (req.method === 'GET' && (url.pathname === '/plugins/reports/api/file' || url.pathname === '/plugins/reports/api/download')) {
      if (url.searchParams.get('path') !== REPORT_PATH) {
        json(res, 404, { error: 'файл отчёта не найден' });
        return;
      }
      const download = url.pathname.endsWith('/download');
      res.writeHead(200, {
        'content-type': download ? 'application/octet-stream' : 'application/pdf',
        'content-disposition': `${download ? 'attachment' : 'inline'}; filename="otchet.pdf"`,
      }).end('%PDF-1.4 подставной отчёт');
    } else {
      json(res, 404, { error: 'нет маршрута' });
    }
  });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));
  return { base: `http://127.0.0.1:${server.address().port}`, state };
}

// Сервер демо на свободном порту с настройкой во временном каталоге; сайт — подставной.
async function startDemo(t, nwBase) {
  const dir = mkdtempSync(join(tmpdir(), 'tz-nw-proxy-'));
  const settingsPath = join(dir, 'agent-settings.json');
  const server = createDemoServer({ nwUrl: nwBase, settingsPath });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => {
    server.close(() => {
      rmSync(dir, { recursive: true, force: true });
      resolvePromise();
    });
  }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, headers) => {
    const response = await fetch(base + path, {
      method,
      headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      /* не JSON — тест смотрит на статус, текст и заголовки */
    }
    return { status: response.status, json: parsed, text, headers: response.headers };
  };
  return { base, call, dir };
}

test('прокси: список агентов приходит с сайта без изменений', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  const { status, json } = await call('GET', '/api/nw/agents');
  assert.equal(status, 200);
  assert.deepEqual(json, { agents: [{ id: AGENT, name: 'Проверки ТЗ', description: 'проверка пунктов ТЗ', isOrchestrator: false }] });
});

test('прокси: запуск прогона переводит тело демо в тело плагина', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  const { status, json } = await call('POST', '/api/nw/runs', { agentId: AGENT, task: 'Задача: ТЗ5-0001', quarter: '7', house: '7.3' });
  assert.equal(status, 201);
  assert.equal(json.run.id, 'run-test-1');
  assert.equal(nw.state.started.length, 1);
  assert.deepEqual(nw.state.started[0].agents, [{ id: AGENT }]);
  assert.equal(nw.state.started[0].task, 'Задача: ТЗ5-0001');
  assert.equal(nw.state.started[0].quarter, '7');
  assert.equal(nw.state.started[0].house, '7.3');
});

test('прокси: опрос прогона пробрасывает статусы шага и ответ агента', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  const started = await call('POST', '/api/nw/runs', { agentId: AGENT, task: 'Задача', quarter: '7', house: '7.3' });
  const first = await call('GET', `/api/nw/runs?id=${started.json.run.id}`);
  assert.equal(first.status, 200);
  assert.equal(first.json.run.steps[0].status, 'running');
  const second = await call('GET', `/api/nw/runs?id=${started.json.run.id}`);
  assert.equal(second.json.run.status, 'done');
  assert.equal(second.json.run.steps[0].answer, 'Соответствует: ширина 1,8 м — лист 7.');
  assert.equal(second.json.run.steps[0].reportPath, REPORT_PATH);
});

test('прокси: отчёт отдаётся с заголовками плагина, download переключает вложение', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  const path = `/api/nw/report?path=${encodeURIComponent(REPORT_PATH)}`;
  const open = await call('GET', path);
  assert.equal(open.status, 200);
  assert.equal(open.text, '%PDF-1.4 подставной отчёт');
  assert.equal(open.headers.get('content-type'), 'application/pdf');
  assert.match(open.headers.get('content-disposition'), /^inline/);
  const download = await call('GET', `${path}&download=1`);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('content-type'), 'application/octet-stream');
  assert.match(download.headers.get('content-disposition'), /^attachment/);
});

test('прокси: сброс соединения при чтении переживается одним повтором', async (t) => {
  // Занятый сайт закрывает соединение keep-alive под запросом опроса: чтение повторяется, ответ доходит.
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  const started = await call('POST', '/api/nw/runs', { agentId: AGENT, task: 'Задача', quarter: '7', house: '7.3' });
  nw.state.breakFirst.add('run');
  const poll = await call('GET', `/api/nw/runs?id=${started.json.run.id}`);
  assert.equal(poll.status, 200);
  assert.equal(poll.json.run.steps[0].status, 'running');
  assert.equal(nw.state.hits.run, 2);
});

test('прокси: запуск прогона не повторяется после сброса соединения', async (t) => {
  // Запуск не идемпотентен: повтор мог бы создать на сайте второй прогон.
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  nw.state.breakFirst.add('start');
  const start = await call('POST', '/api/nw/runs', { agentId: AGENT, task: 'Задача', quarter: '7', house: '7.3' });
  assert.equal(start.status, 502);
  assert.match(start.json.error, /^Сайт NW недоступен: /);
  assert.equal(nw.state.hits.start, 1);
  assert.equal(nw.state.started.length, 0);
});

test('прокси: ошибки плагина проходят со своим статусом и сообщением', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  const missing = await call('GET', '/api/nw/runs?id=run-no-such');
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error, 'прогон не найден');
  const badAgent = await call('POST', '/api/nw/runs', { agentId: 'custom/чужой', task: 'Задача', quarter: '7', house: '7.3' });
  assert.equal(badAgent.status, 400);
  assert.match(badAgent.json.error, /не найден в каталоге сайта/);
  const badReport = await call('GET', `/api/nw/report?path=${encodeURIComponent('NW/нет/файла.pdf')}`);
  assert.equal(badReport.status, 404);
  assert.equal(badReport.json.error, 'файл отчёта не найден');
});

test('прокси: выключенный сайт — 502 с причиной на всех маршрутах', async (t) => {
  const { call } = await startDemo(t, 'http://127.0.0.1:1');
  for (const [name, method, path, body] of [
    ['агенты', 'GET', '/api/nw/agents', undefined],
    ['запуск', 'POST', '/api/nw/runs', { agentId: AGENT, task: 'Задача', quarter: '7', house: '7.3' }],
    ['опрос', 'GET', '/api/nw/runs?id=run-x', undefined],
    ['отчёт', 'GET', `/api/nw/report?path=${encodeURIComponent(REPORT_PATH)}`, undefined],
  ]) {
    const { status, json } = await call(method, path, body);
    assert.equal(status, 502, name);
    assert.match(json.error, /Сайт NW недоступен: /, name);
  }
});

test('настройка: GET без файла пуст, PUT сохраняет и перечитывает, запись атомарна', async (t) => {
  const nw = await startFakeNw(t);
  const { call, dir } = await startDemo(t, nw.base);
  const empty = await call('GET', '/api/agent-settings');
  assert.equal(empty.status, 200);
  assert.equal(empty.json.agentId, '');
  assert.ok(empty.json.file.endsWith('agent-settings.json'));
  const saved = await call('PUT', '/api/agent-settings', { agentId: AGENT });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.agentId, AGENT);
  assert.ok(saved.json.file.endsWith('agent-settings.json'));
  assert.equal(readFileSync(join(dir, 'agent-settings.json'), 'utf8'), `${JSON.stringify({ agentId: AGENT }, null, 2)}\n`);
  assert.deepEqual(readdirSync(dir).filter((name) => name.includes('.tmp')), []);
  const reread = await call('GET', '/api/agent-settings');
  assert.equal(reread.json.agentId, AGENT);
});

test('настройка и прокси: мусор и неверные методы отклоняются', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  const cases = [
    ['настройка без поля', 'PUT', '/api/agent-settings', {}, undefined, 400],
    ['настройка без префикса', 'PUT', '/api/agent-settings', { agentId: 'proverki-tz' }, undefined, 400],
    ['настройка только префикс', 'PUT', '/api/agent-settings', { agentId: 'custom/' }, undefined, 400],
    ['настройка длиннее 128', 'PUT', '/api/agent-settings', { agentId: `custom/${'x'.repeat(130)}` }, undefined, 400],
    ['настройка не JSON', 'PUT', '/api/agent-settings', '{not json', undefined, 400],
    ['настройка DELETE', 'DELETE', '/api/agent-settings', undefined, undefined, 405],
    ['агенты POST', 'POST', '/api/nw/agents', undefined, undefined, 405],
    ['запуск PUT', 'PUT', '/api/nw/runs', undefined, undefined, 405],
    ['запуск без content-type', 'POST', '/api/nw/runs', 'x', { 'content-type': 'text/plain' }, 415],
    ['запуск телом больше 16 КБ', 'POST', '/api/nw/runs', { task: 'а'.repeat(17 * 1024) }, undefined, 413],
    ['запуск не объектом', 'POST', '/api/nw/runs', '[1]', undefined, 400],
    ['неизвестный маршрут сайта', 'GET', '/api/nw/other', undefined, undefined, 404],
  ];
  for (const [name, method, path, body, headers, expected] of cases) {
    const { status, json } = await call(method, path, body, headers);
    assert.equal(status, expected, name);
    assert.equal(typeof json.error, 'string', name);
  }
});

// Запрос с заданным заголовком Host: fetch подменить его не даёт.
const rawStatus = (base, path, host) => new Promise((resolvePromise, reject) => {
  const { hostname, port } = new URL(base);
  const req = httpRequest({ hostname, port, path, headers: host === null ? {} : { host }, setHost: false }, (res) => {
    res.resume();
    res.on('end', () => resolvePromise(res.statusCode));
  });
  req.on('error', reject);
  req.end();
});

test('прокси и настройка: чужое имя хоста и чужой origin не проходят', async (t) => {
  const nw = await startFakeNw(t);
  const { base, call } = await startDemo(t, nw.base);
  const { port } = new URL(base);
  assert.equal(await rawStatus(base, '/api/nw/agents', `evil.example:${port}`), 403);
  assert.equal(await rawStatus(base, '/api/agent-settings', `evil.example:${port}`), 403);
  const crossOrigin = await call('POST', '/api/nw/runs', { agentId: AGENT, task: 'Задача', quarter: '7', house: '7.3' }, { origin: 'http://evil.example' });
  assert.equal(crossOrigin.status, 403);
  assert.equal(await rawStatus(base, '/', `evil.example:${port}`), 200);
});
