import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoServer } from '../serve.mjs';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03]);
const HASH = 'c1f880c8368f2205441304ec9b77714d04551f00014b92ed475dff66c006e39d';

// Хранилище вложений сайта NW во временном каталоге: путь вложения из ответа агента.
function makeStore() {
  const dir = mkdtempSync(join(tmpdir(), 'tz-attachment-'));
  const objects = join(dir, 'attachments', 'v1', 'objects', 'c1');
  mkdirSync(objects, { recursive: true });
  writeFileSync(join(objects, HASH), PNG);
  return { dir, file: join(objects, HASH) };
}

async function startDemo(t) {
  const server = createDemoServer();
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));
  return `http://127.0.0.1:${server.address().port}`;
}

const call = async (base, path, options) => {
  const response = await fetch(base + path, options);
  const body = Buffer.from(await response.arrayBuffer());
  let json = null;
  try {
    json = JSON.parse(body.toString('utf8'));
  } catch (error) {
    /* не JSON — тест смотрит на статус, тело и заголовки */
  }
  return { status: response.status, json, body, headers: response.headers };
};

// Запрос с заданным заголовком Host: fetch подменить его не даёт.
const rawStatus = (base, path, host) => new Promise((resolvePromise, reject) => {
  const { hostname, port } = new URL(base);
  const req = httpRequest({ hostname, port, path, headers: { host }, setHost: false }, (res) => {
    res.resume();
    res.on('end', () => resolvePromise(res.statusCode));
  });
  req.on('error', reject);
  req.end();
});

test('вложение: файл хранилища отдаётся с видом по содержимому', async (t) => {
  const store = makeStore();
  t.after(() => rmSync(store.dir, { recursive: true, force: true }));
  const base = await startDemo(t);
  const response = await call(base, `/api/nw/attachment?path=${encodeURIComponent(store.file)}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.deepEqual(response.body, PNG);
});

test('вложение: чужой путь, отсутствующий файл и иной метод отклоняются', async (t) => {
  const store = makeStore();
  t.after(() => rmSync(store.dir, { recursive: true, force: true }));
  const base = await startDemo(t);
  const foreign = await call(base, `/api/nw/attachment?path=${encodeURIComponent(join(store.dir, 'secret.txt'))}`);
  assert.equal(foreign.status, 400);
  assert.match(foreign.json.error, /путь вложения не распознан/);
  const missing = await call(base, `/api/nw/attachment?path=${encodeURIComponent(join(store.dir, 'attachments', 'v1', 'objects', 'c1', 'нет-такого'))}`);
  assert.equal(missing.status, 404);
  const posted = await call(base, '/api/nw/attachment?path=x', { method: 'POST' });
  assert.equal(posted.status, 405);
});

test('вложение: чужое имя хоста и чужой origin не проходят', async (t) => {
  const store = makeStore();
  t.after(() => rmSync(store.dir, { recursive: true, force: true }));
  const base = await startDemo(t);
  const path = `/api/nw/attachment?path=${encodeURIComponent(store.file)}`;
  const origin = await call(base, path, { headers: { origin: 'http://evil.example' } });
  assert.equal(origin.status, 403);
  const { port } = new URL(base);
  assert.equal(await rawStatus(base, path, `evil.example:${port}`), 403);
});
