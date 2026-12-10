// Клиент сервера демо: задачи, настройка агента, задание проверки, список заданий и файл отчёта.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

test('отчёт: файл приходит байтами', async (t) => {
  const demo = await startDemo(t);
  const report = await demo.report(REPORT_PATH);
  assert.ok(report.bytes.length > 0);
  assert.match(report.name, /\.pdf$/);
});
