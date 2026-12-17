import test from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoServer } from '../serve.mjs';

const PUBLIC = 'tz-control2.dev-bim.com';
const PASSWORD = '1111';

// Запрос с заданными Host/cookie/origin: fetch подменить Host не даёт.
const raw = (base, { method = 'GET', path = '/', host, cookie, origin, body, contentType } = {}) =>
  new Promise((resolvePromise, rejectPromise) => {
    const { hostname, port } = new URL(base);
    const headers = {};
    if (host !== undefined) headers.host = host;
    if (cookie !== undefined) headers.cookie = cookie;
    if (origin !== undefined) headers.origin = origin;
    if (contentType !== undefined) headers['content-type'] = contentType;
    const req = httpRequest({ hostname, port, path, method, headers, setHost: false }, (res) => {
      let text = '';
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolvePromise({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', rejectPromise);
    req.end(body);
  });

// Сервер демо на свободном порту с паролем публичного доступа и настройкой во временном каталоге.
async function startDemo(t, { password = PASSWORD } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tz-public-'));
  const server = createDemoServer({ password, settingsPath: join(dir, 'agent-settings.json') });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => {
    server.close(() => {
      rmSync(dir, { recursive: true, force: true });
      resolvePromise();
    });
  }));
  return { base: `http://127.0.0.1:${server.address().port}` };
}

test('замок: под публичным именем без сессии любой путь ведёт на /login', async (t) => {
  const { base } = await startDemo(t);
  const root = await raw(base, { host: PUBLIC });
  assert.equal(root.status, 303);
  assert.equal(root.headers.location, '/login');
  const api = await raw(base, { path: '/api/agent-settings', host: PUBLIC });
  assert.equal(api.status, 303);
  const login = await raw(base, { path: '/login', host: PUBLIC });
  assert.equal(login.status, 200);
  assert.match(login.headers['content-type'], /^text\/html/);
  assert.ok(login.text.includes('Закрытый доступ'));
  const head = await raw(base, { method: 'HEAD', path: '/login', host: PUBLIC });
  assert.equal(head.status, 200);
});

test('замок: петля работает без пароля', async (t) => {
  const { base } = await startDemo(t);
  const response = await fetch(`${base}/`);
  assert.equal(response.status, 200);
  const settings = await fetch(`${base}/api/agent-settings`);
  assert.equal(settings.status, 200);
});

test('вход: неверный пароль — 401 со страницей ошибки, чужой метод и тип тела отсекаются', async (t) => {
  const { base } = await startDemo(t);
  const wrong = await raw(base, {
    method: 'POST',
    path: '/login',
    host: PUBLIC,
    body: 'password=0000',
    contentType: 'application/x-www-form-urlencoded',
    origin: `https://${PUBLIC}`,
  });
  assert.equal(wrong.status, 401);
  assert.ok(wrong.text.includes('Неверный пароль'));
  const badType = await raw(base, { method: 'POST', path: '/login', host: PUBLIC, body: 'password=1111', contentType: 'application/json' });
  assert.equal(badType.status, 415);
  const badMethod = await raw(base, { method: 'PUT', path: '/login', host: PUBLIC });
  assert.equal(badMethod.status, 405);
  const crossSite = await raw(base, {
    method: 'POST',
    path: '/login',
    host: PUBLIC,
    body: 'password=1111',
    contentType: 'application/x-www-form-urlencoded',
    origin: 'https://evil.example',
  });
  assert.equal(crossSite.status, 403);
});

test('вход: верный пароль ставит сессию и открывает страницу и api', async (t) => {
  const { base } = await startDemo(t);
  const login = await raw(base, {
    method: 'POST',
    path: '/login',
    host: PUBLIC,
    body: `password=${PASSWORD}`,
    contentType: 'application/x-www-form-urlencoded',
    origin: `https://${PUBLIC}`,
  });
  assert.equal(login.status, 303);
  assert.equal(login.headers.location, '/');
  const cookie = login.headers['set-cookie'][0];
  assert.match(cookie, /^tz_demo_session=[0-9a-f]{64}/);
  assert.ok(cookie.includes('HttpOnly'));
  assert.ok(cookie.includes('SameSite=Lax'));
  assert.ok(cookie.includes('Secure'));
  assert.ok(cookie.includes('Max-Age='));
  assert.ok(!cookie.includes(PASSWORD), 'cookie не несёт сам пароль');
  const page = await raw(base, { host: PUBLIC, cookie });
  assert.equal(page.status, 200);
  assert.ok(!page.text.includes('Закрытый доступ'), 'это страница демо, а не вход');
  const settings = await raw(base, { path: '/api/agent-settings', host: PUBLIC, cookie });
  assert.equal(settings.status, 200);
  assert.equal(typeof JSON.parse(settings.text).agentId, 'string');
});

test('сессия: неверное значение cookie не пускает, сохранение идёт только со своим origin', async (t) => {
  const { base } = await startDemo(t);
  const badCookie = await raw(base, { host: PUBLIC, cookie: 'tz_demo_session=bad' });
  assert.equal(badCookie.status, 303);
  const login = await raw(base, {
    method: 'POST',
    path: '/login',
    host: PUBLIC,
    body: `password=${PASSWORD}`,
    contentType: 'application/x-www-form-urlencoded',
    origin: `https://${PUBLIC}`,
  });
  const cookie = login.headers['set-cookie'][0].split(';')[0];
  const agentId = 'custom/proverka-tz';
  const crossOrigin = await raw(base, {
    method: 'PUT',
    path: '/api/agent-settings',
    host: PUBLIC,
    cookie,
    origin: 'https://evil.example',
    body: JSON.stringify({ agentId }),
    contentType: 'application/json',
  });
  assert.equal(crossOrigin.status, 403);
  assert.equal(JSON.parse(crossOrigin.text).error, 'запрос с другого origin запрещён');
  const ownOrigin = await raw(base, {
    method: 'PUT',
    path: '/api/agent-settings',
    host: PUBLIC,
    cookie,
    origin: `https://${PUBLIC}`,
    body: JSON.stringify({ agentId }),
    contentType: 'application/json',
  });
  assert.equal(ownOrigin.status, 200);
  assert.equal(JSON.parse(ownOrigin.text).agentId, agentId);
});

test('без пароля публичный хост отвечает отказом с подсказкой, петля не меняется', async (t) => {
  const { base } = await startDemo(t, { password: '' });
  const gate = await raw(base, { host: PUBLIC });
  assert.equal(gate.status, 500);
  assert.ok(gate.text.includes('TZ_DEMO_PASSWORD'));
  const loopback = await fetch(`${base}/`);
  assert.equal(loopback.status, 200);
});

test('чужое имя хоста проходит мимо замка и отсекается как раньше', async (t) => {
  const { base } = await startDemo(t);
  const { port } = new URL(base);
  const api = await raw(base, { path: '/api/agent-settings', host: `evil.example:${port}` });
  assert.equal(api.status, 403);
  const page = await raw(base, { host: `evil.example:${port}` });
  assert.equal(page.status, 200);
});

test('статический PDF прогона отдаётся для просмотра и сохраняет сигнатуру', async (t) => {
  const { base } = await startDemo(t);
  const directory = '2026-11-26-7.3-demo';
  const name = '01_Протокол_прогона_Дом-7.3.pdf';
  const path = `/runs/${encodeURIComponent(directory)}/${encodeURIComponent(name)}`;
  const response = await fetch(`${base}${path}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  const body = Buffer.from(await response.arrayBuffer());
  assert.equal(body.subarray(0, 4).toString('latin1'), '%PDF');
});

test('корень — страница structured, uploads раздаётся, адрес старой страницы ведёт на корень', async (t) => {
  const { base } = await startDemo(t);
  const root = await fetch(`${base}/`);
  assert.equal(root.status, 200);
  const rootText = await root.text();
  assert.match(rootText, /Структурированное ТЗ/, 'корень отдаёт собранную TZ-structured.html');
  const uploads = await fetch(`${base}/TZ-uploads.html`);
  assert.equal(uploads.status, 200);
  // fetch с manual не следует редирект сам — проверяем ответ сервера, а не страницу корня.
  const old = await fetch(`${base}/TZ-control.html`, { redirect: 'manual' });
  assert.equal(old.status, 303);
  assert.equal(old.headers.get('location'), '/');
});
