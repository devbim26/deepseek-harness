import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LIMITS, versionOf } from '../agent-tasks.mjs';
import { CUSTOM_TITLE_LIMIT, renderCustomChecks } from '../custom-checks.mjs';
import { createDemoServer } from '../serve.mjs';

const API = '/api/custom-checks';
// Учебная запись: идентификатор создаёт сервер, поэтому в проверках отказа он задан вручную.
const ENTRY = { id: 'custom-0f3c9a51-2b7d-4e6a-9c1f-5d8e2a4b7c30', title: 'Двери', task: 'Проверь двери.' };
const ABSENT_ID = 'custom-1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

// Сервер на свободном порту с хранилищем кастомных проверок во временном каталоге: проверки сохранения
// не касаются файла репозитория. Файла нет, пока его не создаст первый успешный POST или не задаст fileText.
async function startServer(t, { fileText } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tz-custom-checks-api-'));
  const path = join(dir, 'custom-checks.json');
  if (fileText !== undefined) writeFileSync(path, fileText, 'utf8');
  const server = createDemoServer({ customChecksPath: path });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => {
    server.close(() => {
      rmSync(dir, { recursive: true, force: true });
      resolvePromise();
    });
  }));
  const base = `http://127.0.0.1:${server.address().port}`;
  // Запрос к серверу; тело уходит как JSON, если заголовки не заданы иначе.
  const call = async (method, url, body, headers) => {
    const response = await fetch(base + url, {
      method,
      headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const responseText = await response.text();
    let json = null;
    try {
      json = JSON.parse(responseText);
    } catch (error) {
      /* ответ не JSON (статический файл, пустое тело) — тест смотрит на статус и текст */
    }
    return { status: response.status, json, text: responseText };
  };
  return { base, call, path, read: () => readFileSync(path, 'utf8') };
}

test('API: пустой список, создание, перечитывание и редактирование', async (t) => {
  const { call, path } = await startServer(t);
  const empty = await call('GET', '/api/custom-checks');
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.json.checks, []);
  assert.equal(existsSync(path), false);
  const created = await call('POST', '/api/custom-checks', { title: 'Двери', task: 'Проверь двери.', version: empty.json.version });
  assert.equal(created.status, 201);
  assert.equal(created.json.checks.length, 1);
  const check = created.json.checks[0];
  assert.match(check.id, /^custom-/);
  assert.notEqual(created.json.version, empty.json.version);
  const updated = await call('PUT', `/api/custom-checks/${encodeURIComponent(check.id)}`, { title: 'Двери МОП', task: 'Проверь каждую дверь.', version: created.json.version });
  assert.equal(updated.status, 200);
  assert.deepEqual(updated.json.checks, [{ id: check.id, title: 'Двери МОП', task: 'Проверь каждую дверь.' }]);
  assert.deepEqual((await call('GET', '/api/custom-checks')).json, updated.json);
});

test('API: отказы не меняют файл', async (t) => {
  const { call, read } = await startServer(t, { fileText: renderCustomChecks([ENTRY]) });
  const before = read();
  const version = versionOf(before);
  const item = `${API}/${encodeURIComponent(ENTRY.id)}`;
  const absent = `${API}/${encodeURIComponent(ABSENT_ID)}`;
  const body = { title: 'Пандусы', task: 'Проверь уклоны.', version };
  const cases = [
    ['чужой origin', 'POST', API, body, { origin: 'http://evil.example' }, 403],
    ['не URL в origin', 'POST', API, body, { origin: 'null' }, 403],
    ['не JSON content-type', 'POST', API, 'text=1', { 'content-type': 'text/plain' }, 415],
    ['без content-type', 'POST', API, 'x', { 'content-type': '' }, 415],
    ['тело не JSON', 'POST', API, '{not json', undefined, 400],
    ['тело не объект', 'POST', API, '[]', undefined, 400],
    ['нет title', 'POST', API, { task: 'Проверь уклоны.', version }, undefined, 400],
    ['пустой title', 'POST', API, { ...body, title: '  ' }, undefined, 400],
    ['нет task', 'POST', API, { title: 'Пандусы', version }, undefined, 400],
    ['пустой task', 'POST', API, { ...body, task: '\n ' }, undefined, 400],
    ['нет version', 'POST', API, { title: 'Пандусы', task: 'Проверь уклоны.' }, undefined, 400],
    ['пустой version', 'POST', API, { ...body, version: ' ' }, undefined, 400],
    ['название длиннее предела', 'POST', API, { ...body, title: 'а'.repeat(CUSTOM_TITLE_LIMIT + 1) }, undefined, 400],
    ['задача длиннее предела', 'POST', API, { ...body, task: 'а'.repeat(LIMITS.task + 1) }, undefined, 400],
    ['неизвестный ID', 'PUT', absent, body, undefined, 404],
    ['устаревшая версия', 'PUT', item, { ...body, version: '000000000000' }, undefined, 409],
    ['DELETE записи', 'DELETE', item, undefined, undefined, 405],
    ['PUT коллекции', 'PUT', API, body, undefined, 405],
    ['GET записи', 'GET', item, undefined, undefined, 405],
  ];
  for (const [name, method, url, requestBody, headers, expected] of cases) {
    const { status, json } = await call(method, url, requestBody, headers);
    assert.equal(status, expected, name);
    assert.equal(typeof json.error, 'string', name);
    assert.ok(json.error.length > 0, name);
    assert.equal(read(), before, name);
  }
});

test('API: испорченный существующий файл — 500 с сообщением, файл не меняется', async (t) => {
  const broken = '{"checks":[]';
  const { call, read } = await startServer(t, { fileText: broken });
  const first = await call('GET', API);
  assert.equal(first.status, 500);
  assert.match(first.json.error, /не разбирается/);
  const second = await call('POST', API, { title: 'Двери', task: 'Проверь двери.', version: '000000000000' });
  assert.equal(second.status, 500);
  assert.match(second.json.error, /не разбирается/);
  assert.equal(read(), broken);
});
