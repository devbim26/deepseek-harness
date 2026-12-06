import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as httpRequest } from 'node:http';
import { createDemoServer } from '../serve.mjs';

const PUBLIC = 'tz-control2.dev-bim.com';

// Запрос с заданным Host/origin: fetch подменить Host не даёт.
const raw = (base, { method = 'GET', path = '/', host } = {}) =>
  new Promise((resolvePromise, rejectPromise) => {
    const { hostname, port } = new URL(base);
    const req = httpRequest({ hostname, port, path, method, headers: host === undefined ? {} : { host }, setHost: false }, (res) => {
      let text = '';
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolvePromise({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', rejectPromise);
    req.end();
  });

// Сервер демо на свободном порту: файл перезапуска во временном каталоге, выход процесса подменён записью.
async function startDemo(t, { password = '', onRestart = () => {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tz-restart-'));
  const restartPath = join(dir, 'restart.flag');
  const server = createDemoServer({ password, restartPath, onRestart, records: [] });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => {
    server.close(() => {
      rmSync(dir, { recursive: true, force: true });
      resolvePromise();
    });
  }));
  return { base: `http://127.0.0.1:${server.address().port}`, restartPath };
}

test('перезапуск: POST пишет файл и завершает процесс после ответа', async (t) => {
  let restarted = false;
  const { base, restartPath } = await startDemo(t, { onRestart: () => { restarted = true; } });
  const response = await fetch(`${base}/api/restart`, { method: 'POST' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { restarting: true });
  assert.ok(existsSync(restartPath), 'файл перезапуска должен быть написан');
  // Завершение процесса назначается по finish — после отдачи ответа странице.
  await new Promise((resolvePromise) => {
    const check = () => (restarted ? resolvePromise() : setTimeout(check, 10));
    check();
  });
});

test('перезапуск: только POST — GET отвергается и файл не пишется', async (t) => {
  const { base, restartPath } = await startDemo(t);
  const response = await fetch(`${base}/api/restart`);
  assert.equal(response.status, 405);
  assert.equal(existsSync(restartPath), false);
});

test('замок: перезапуск под публичным именем без сессии ведёт на /login', async (t) => {
  const { base } = await startDemo(t, { password: '1111' });
  const response = await raw(base, { method: 'POST', path: '/api/restart', host: PUBLIC });
  assert.equal(response.status, 303);
  assert.equal(response.headers.location, '/login');
});
