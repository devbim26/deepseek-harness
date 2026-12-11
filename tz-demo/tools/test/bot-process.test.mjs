// Собственный сервер демо бота: запуск дочерним процессом, готовность, остановка, путь настроек.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startDemoServer } from '../bot/demo-process.mjs';

const SCRIPT = resolve(import.meta.dirname, '..', 'bot', 'demo-server.mjs');

/** Свободный порт: сервер слушает и сразу закрывается. */
const freePort = async () => {
  const probe = createServer();
  await new Promise((resolvePromise) => probe.listen(0, '127.0.0.1', resolvePromise));
  const { port } = probe.address();
  await new Promise((resolvePromise) => probe.close(resolvePromise));
  return port;
};

test('сервер демо поднимается на свободном порту и отвечает', async (t) => {
  const port = await freePort();
  const server = await startDemoServer({ port, nwUrl: 'http://127.0.0.1:9', script: SCRIPT });
  t.after(() => server.stop());
  const response = await fetch(new URL('/api/agent-settings', server.baseUrl));
  assert.equal(response.status, 200);
});

test('порт занят — ошибка с номером порта', async (t) => {
  const port = await freePort();
  const first = await startDemoServer({ port, nwUrl: 'http://127.0.0.1:9', script: SCRIPT });
  t.after(() => first.stop());
  await assert.rejects(() => startDemoServer({ port, nwUrl: 'http://127.0.0.1:9', script: SCRIPT }), new RegExp(String(port)));
});

test('настройка агента: путь берётся из TZ_DEMO_SETTINGS_PATH', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-settings-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const settingsPath = join(dir, 'agent-settings.json');
  writeFileSync(settingsPath, JSON.stringify({ agentId: 'custom/agent-9' }));
  process.env.TZ_DEMO_SETTINGS_PATH = settingsPath;
  t.after(() => { delete process.env.TZ_DEMO_SETTINGS_PATH; });
  const port = await freePort();
  const server = await startDemoServer({ port, nwUrl: 'http://127.0.0.1:9', script: SCRIPT });
  t.after(() => server.stop());
  const payload = await (await fetch(new URL('/api/agent-settings', server.baseUrl))).json();
  assert.equal(payload.agentId, 'custom/agent-9');
});
