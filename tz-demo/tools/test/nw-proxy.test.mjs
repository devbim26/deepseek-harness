import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoServer } from '../serve.mjs';
import { AGENT, REPORT_PATH, startFakeNw } from './fake-nw.mjs';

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

test('прокси: ошибки плагина проходят со своим статусом и сообщением', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  const badReport = await call('GET', `/api/nw/report?path=${encodeURIComponent('NW/нет/файла.pdf')}`);
  assert.equal(badReport.status, 404);
  assert.equal(badReport.json.error, 'файл отчёта не найден');
});

test('прокси: выключенный сайт — 502 с причиной на маршрутах чтения', async (t) => {
  const { call } = await startDemo(t, 'http://127.0.0.1:1');
  for (const [name, method, path, body] of [
    ['агенты', 'GET', '/api/nw/agents', undefined],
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
  const crossOrigin = await call('POST', '/api/nw/jobs', { recordId: 'ТЗ5-0001', agentId: AGENT, task: 'Задача', quarter: '7', house: '7.3' }, { origin: 'http://evil.example' });
  assert.equal(crossOrigin.status, 403);
  assert.equal(await rawStatus(base, '/', `evil.example:${port}`), 200);
});
