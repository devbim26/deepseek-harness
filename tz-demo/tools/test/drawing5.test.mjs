// Клиент «Чертежей NW» для сервера демо: удаление идёт роутом плагина, а если плагин
// старый и маршрута нет (405) — fallback на прямой REST drawing5 с токеном из окружения.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createDrawing5 } from '../drawing5.mjs';

const listen = async (t, handler) => {
  const calls = [];
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      calls.push({ method: req.method, url: req.url, headers: req.headers, body });
      handler(req, res, body);
    });
  });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));
  return { calls, url: `http://127.0.0.1:${server.address().port}` };
};

test('удаление: старый плагин без маршрута (405) — fallback на REST drawing5 с Bearer', async (t) => {
  const savedUrl = process.env.DRAWING5_SERVER_URL;
  const savedKey = process.env.DRAWING5_API_KEY;
  t.after(() => {
    if (savedUrl === undefined) delete process.env.DRAWING5_SERVER_URL; else process.env.DRAWING5_SERVER_URL = savedUrl;
    if (savedKey === undefined) delete process.env.DRAWING5_API_KEY; else process.env.DRAWING5_API_KEY = savedKey;
  });
  const plugin = await listen(t, (req, res) => { res.writeHead(405).end(); });
  const rest = await listen(t, (req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ deleted: true, development_id: 'dev_1' }));
  });
  process.env.DRAWING5_SERVER_URL = rest.url;
  process.env.DRAWING5_API_KEY = 'tok-rest';
  const drawing5 = createDrawing5({ baseUrl: `${plugin.url}/plugins/drawing5/api` });
  const result = await drawing5.deleteDevelopment('dev_1');
  assert.deepEqual(result, { deleted: true, development_id: 'dev_1' });
  assert.equal(plugin.calls.length, 1);
  assert.equal(plugin.calls[0].url, '/plugins/drawing5/api/delete-development');
  assert.equal(rest.calls.length, 1);
  assert.equal(rest.calls[0].method, 'DELETE');
  assert.equal(rest.calls[0].url, '/developments/dev_1');
  assert.equal(rest.calls[0].headers.authorization, 'Bearer tok-rest');
});

test('удаление: новый плагин отвечает сам — REST не вызывается', async (t) => {
  const savedUrl = process.env.DRAWING5_SERVER_URL;
  const savedKey = process.env.DRAWING5_API_KEY;
  t.after(() => {
    if (savedUrl === undefined) delete process.env.DRAWING5_SERVER_URL; else process.env.DRAWING5_SERVER_URL = savedUrl;
    if (savedKey === undefined) delete process.env.DRAWING5_API_KEY; else process.env.DRAWING5_API_KEY = savedKey;
  });
  const plugin = await listen(t, (req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ deleted: true, development_id: 'dev_1', house_id: 'house_1' }));
  });
  const rest = await listen(t, (req, res) => { res.writeHead(500).end(); });
  process.env.DRAWING5_SERVER_URL = rest.url;
  process.env.DRAWING5_API_KEY = 'tok-rest';
  const drawing5 = createDrawing5({ baseUrl: `${plugin.url}/plugins/drawing5/api` });
  const result = await drawing5.deleteHouse('dev_1', 'house_1');
  assert.equal(result.house_id, 'house_1');
  assert.equal(plugin.calls.length, 1);
  assert.deepEqual(JSON.parse(plugin.calls[0].body), { development_id: 'dev_1', house_id: 'house_1' });
  assert.equal(plugin.calls[0].url, '/plugins/drawing5/api/delete-house');
  assert.equal(rest.calls.length, 0);
});

test('удаление: ошибка плагина с текстом (409) не подменяется REST и сохраняет статус', async (t) => {
  const plugin = await listen(t, (req, res) => {
    res.writeHead(409, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'документ ещё обрабатывается' }));
  });
  const drawing5 = createDrawing5({ baseUrl: `${plugin.url}/plugins/drawing5/api` });
  await assert.rejects(
    () => drawing5.deleteDocument('doc_1'),
    (error) => error.status === 409 && /обрабатывается/.test(error.message),
  );
});
