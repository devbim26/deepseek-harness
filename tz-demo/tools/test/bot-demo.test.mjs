// Клиент сервера демо: задачи, настройка агента, задание проверки, список заданий, файл отчёта и вложение.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoServer } from '../serve.mjs';
import { AGENT, REPORT_PATH, startFakeNw } from './fake-nw.mjs';
import { createDemo } from '../bot/demo.mjs';

// Запись несёт класс и раздел: по ним сервер считает типовую задачу снимка файла задач.
const RECORDS = [{ id: 'ТЗ5-0001', short: 'Первая запись', cls: 'C', domain: 'Общие' }];

async function startDemo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-demo-'));
  const settingsPath = join(dir, 'agent-settings.json');
  writeFileSync(settingsPath, JSON.stringify({ agentId: AGENT }));
  const nw = await startFakeNw(t);
  const server = createDemoServer({
    nwUrl: nw.base, settingsPath, records: RECORDS, jobPollMs: 20, jobTimeoutMs: 5000,
  });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => {
    server.close(() => {
      rmSync(dir, { recursive: true, force: true });
      resolvePromise();
    });
  }));
  return createDemo({ baseUrl: `http://127.0.0.1:${server.address().port}` });
}

test('задачи: общая инструкция и тексты задач', async (t) => {
  const demo = await startDemo(t);
  const tasks = await demo.agentTasks();
  assert.equal(typeof tasks.common, 'string');
  assert.equal(typeof tasks.tasks, 'object');
});

test('настройка агента: идентификатор из файла', async (t) => {
  const demo = await startDemo(t);
  assert.equal((await demo.agentSettings()).agentId, AGENT);
});

test('задание: создаётся и доходит до готового', async (t) => {
  const demo = await startDemo(t);
  const created = await demo.createJob({ recordId: 'ТЗ5-0001', agentId: AGENT, task: 'Задача: ТЗ5-0001', quarter: 'Квартал 7', house: '7.3' });
  assert.equal(created.job.recordId, 'ТЗ5-0001');
  const deadline = Date.now() + 10000;
  let job = created.job;
  while (job.phase !== 'done' && job.phase !== 'failed' && Date.now() < deadline) {
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
    const jobs = await demo.jobs();
    job = jobs.find((item) => item.id === created.job.id) ?? job;
  }
  assert.equal(job.phase, 'done');
  assert.equal(job.reportPath, REPORT_PATH);
});

test('запрос: задание создаётся без записи реестра и доходит до готового', async (t) => {
  const demo = await startDemo(t);
  const created = await demo.createQuery({ agentId: AGENT, task: 'Запрос: найди все лючки', quarter: 'Квартал 7', house: '7.3' });
  assert.equal(created.job.recordId, '');
  const deadline = Date.now() + 10000;
  let job = created.job;
  while (job.phase !== 'done' && job.phase !== 'failed' && Date.now() < deadline) {
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
    const jobs = await demo.jobs();
    job = jobs.find((item) => item.id === created.job.id) ?? job;
  }
  assert.equal(job.phase, 'done');
  assert.equal(job.reportPath, REPORT_PATH);
});

test('отчёт: файл приходит байтами', async (t) => {
  const demo = await startDemo(t);
  const report = await demo.report(REPORT_PATH);
  assert.ok(report.bytes.length > 0);
  assert.match(report.name, /\.pdf$/);
});

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03]);

test('вложение: файл приходит байтами с видом содержимого', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-demo-att-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'attachments', 'v1', 'objects', 'ab'), { recursive: true });
  const file = join(dir, 'attachments', 'v1', 'objects', 'ab', 'cd');
  writeFileSync(file, PNG);
  const demo = await startDemo(t);
  const got = await demo.attachment(file);
  assert.deepEqual(Buffer.from(got.bytes), PNG);
  assert.equal(got.contentType, 'image/png');
  assert.equal(got.name, 'cd');
});

test('вложение: отсутствующий файл — ошибка со статусом демо', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-demo-att-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'attachments', 'v1', 'objects', 'ab', 'нет');
  const demo = await startDemo(t);
  await assert.rejects(() => demo.attachment(file), /HTTP 404/);
});
