// Задания агента на сервере демо: создание, очередь с пределом параллельности, фоновый опрос
// прогона на подставном сайте NW, живучесть при сбоях чтения, таймаут и проверка полей маршрутов.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoServer } from '../serve.mjs';
import { AGENT, REPORT_PATH, startFakeNw } from './fake-nw.mjs';

const RECORDS = [{ id: 'ТЗ5-0001', short: 'Первая запись' }, { id: 'ТЗ5-0002', short: 'Вторая запись' }, { id: 'ТЗ5-0003', short: 'Третья запись' }];
const TASK = { recordId: 'ТЗ5-0001', agentId: AGENT, task: 'Задача: ТЗ5-0001', quarter: '7', house: '7.3' };

// Сервер демо с быстрым опросом заданий и записями реестра; сайт — подставной.
async function startDemo(t, nwBase, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tz-jobs-'));
  const settingsPath = join(dir, 'agent-settings.json');
  const server = createDemoServer({
    nwUrl: nwBase, settingsPath, records: RECORDS,
    jobPollMs: 20, jobTimeoutMs: 2000, ...options,
  });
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
      /* не JSON — тест смотрит на статус и текст */
    }
    return { status: response.status, json: parsed, text };
  };
  return { base, call };
}

// Ожидание условия: фоновый опрос заданий асинхронен.
const waitFor = async (check, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await new Promise((resolvePromise) => { setTimeout(resolvePromise, 10); });
  }
  return false;
};
const jobsOf = async (call) => (await call('GET', '/api/nw/jobs')).json.jobs;
const jobOf = (jobs, recordId) => jobs.find((job) => job.recordId === recordId);

test('задание: создание занимает слот, тело страницы переводится в тело плагина', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  const created = await call('POST', '/api/nw/jobs', TASK);
  assert.equal(created.status, 201);
  assert.equal(created.json.job.recordId, 'ТЗ5-0001');
  assert.ok(['queued', 'sent'].includes(created.json.job.phase));
  assert.equal('task' in created.json.job, false);
  assert.ok(await waitFor(() => nw.state.started.length === 1));
  assert.deepEqual(nw.state.started[0].agents, [{ id: AGENT }]);
  assert.equal(nw.state.started[0].task, 'Задача: ТЗ5-0001');
  assert.equal(nw.state.started[0].quarter, '7');
  assert.equal(nw.state.started[0].house, '7.3');
});

test('задание: фазы доходят до ответа агента и отчёта, список без текста задачи', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  await call('POST', '/api/nw/jobs', TASK);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'done'));
  const job = jobOf(await jobsOf(call), 'ТЗ5-0001');
  assert.equal(job.phase, 'done');
  assert.equal(job.answer, 'Соответствует: ширина 1,8 м — лист 7.');
  assert.equal(job.reportPath, REPORT_PATH);
  assert.equal(job.reportName, 'отчёт.pdf');
  assert.equal(job.agentName, 'Проверки ТЗ');
  assert.equal('task' in job, false);
  assert.ok(job.doneAt >= job.startedAt);
});

test('задание: повторная проверка идущей записи — 409, завершённой — новое задание', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  assert.equal((await call('POST', '/api/nw/jobs', TASK)).status, 201);
  const again = await call('POST', '/api/nw/jobs', TASK);
  assert.equal(again.status, 409);
  assert.match(again.json.error, /уже проверяется/);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'done'));
  assert.equal((await call('POST', '/api/nw/jobs', TASK)).status, 201);
});

test('задание: ошибка плагина при запуске завершает задание с сообщением плагина', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  await call('POST', '/api/nw/jobs', { ...TASK, agentId: 'custom/чужой' });
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'failed'));
  assert.match(jobOf(await jobsOf(call), 'ТЗ5-0001').error, /не найден в каталоге сайта/);
});

test('задание: сайт недоступен при запуске — failed с причиной', async (t) => {
  const { call } = await startDemo(t, 'http://127.0.0.1:1');
  const created = await call('POST', '/api/nw/jobs', TASK);
  assert.equal(created.status, 201);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'failed'));
  assert.match(jobOf(await jobsOf(call), 'ТЗ5-0001').error, /^Сайт NW недоступен: /);
});

test('задание: запуск не повторяется после сброса соединения', async (t) => {
  // Запуск не идемпотентен: повтор мог бы создать на сайте второй прогон.
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  nw.state.breakFirst.add('start');
  await call('POST', '/api/nw/jobs', TASK);
  assert.ok(await waitFor(() => nw.state.hits.start >= 1));
  assert.equal(nw.state.hits.start, 1);
  assert.equal(nw.state.started.length, 0);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'failed'));
});

test('задание: сброс соединения при опросе переживается повтором чтения', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  await call('POST', '/api/nw/jobs', TASK);
  nw.state.breakFirst.add('run');
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'done'));
  assert.ok(nw.state.hits.run >= 2);
});

test('задание: длительный сбой опроса не валит задание — сайт возвращается', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  await call('POST', '/api/nw/jobs', TASK);
  nw.state.breakRuns = 4;
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'done', 5000));
});

test('задание: ответ плагина с ошибкой опроса завершает задание', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  await call('POST', '/api/nw/jobs', TASK);
  nw.state.vanishRun = true;
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'failed'));
  assert.equal(jobOf(await jobsOf(call), 'ТЗ5-0001').error, 'прогон не найден');
});

test('задание: шаг failed завершает задание с ошибкой агента', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  nw.state.runResult = { error: 'инструмент чертежей недоступен' };
  await call('POST', '/api/nw/jobs', TASK);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'failed'));
  assert.equal(jobOf(await jobsOf(call), 'ТЗ5-0001').error, 'инструмент чертежей недоступен');
});

test('задание: не завершившийся прогон признаётся негодным по сроку', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base, { jobTimeoutMs: 120 });
  nw.state.holdRun = true;
  await call('POST', '/api/nw/jobs', TASK);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'failed'));
  assert.match(jobOf(await jobsOf(call), 'ТЗ5-0001').error, /прогон не завершился за 1 мин/);
});

test('задание: предел параллельности — вторая запись ждёт слота', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base, { jobSlots: 1 });
  nw.state.holdRun = true;
  await call('POST', '/api/nw/jobs', TASK);
  await call('POST', '/api/nw/jobs', { ...TASK, recordId: 'ТЗ5-0002' });
  assert.ok(await waitFor(() => nw.state.started.length === 1));
  await new Promise((resolvePromise) => { setTimeout(resolvePromise, 100); });
  assert.equal(nw.state.started.length, 1);
  const jobs = await jobsOf(call);
  assert.equal(jobOf(jobs, 'ТЗ5-0001').phase, 'running');
  assert.equal(jobOf(jobs, 'ТЗ5-0002').phase, 'queued');
});

test('запрос: POST /api/nw/query создаёт задание без записи реестра и доходит до ответа', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  const created = await call('POST', '/api/nw/query', { agentId: AGENT, task: 'Запрос: найди все лючки', quarter: 'Квартал 7', house: '7.3' });
  assert.equal(created.status, 201);
  assert.equal(created.json.job.recordId, '');
  assert.ok(['queued', 'sent'].includes(created.json.job.phase));
  assert.ok(await waitFor(() => nw.state.started.length === 1));
  assert.deepEqual(nw.state.started[0].agents, [{ id: AGENT }]);
  assert.equal(nw.state.started[0].task, 'Запрос: найди все лючки');
  assert.equal(nw.state.started[0].quarter, 'Квартал 7');
  assert.equal(nw.state.started[0].house, '7.3');
  assert.ok(await waitFor(async () => (await jobsOf(call)).find((job) => job.id === created.json.job.id)?.phase === 'done'));
  const job = (await jobsOf(call)).find((item) => item.id === created.json.job.id);
  assert.equal(job.answer, 'Соответствует: ширина 1,8 м — лист 7.');
  assert.equal(job.reportPath, REPORT_PATH);
});

test('запрос: маршрут принимает только POST и проверяет поля', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  const body = { agentId: AGENT, task: 'Запрос: найди все лючки', quarter: 'Квартал 7', house: '7.3' };
  const cases = [
    ['не объект', '[1]', 400],
    ['без задачи', { ...body, task: '' }, 400],
    ['без агента', { ...body, agentId: '' }, 400],
    ['без дома', { ...body, house: '' }, 400],
    ['задача длиннее предела', { ...body, task: 'z'.repeat(8500) }, 400],
    ['тело больше 16 КБ', { ...body, task: 'а'.repeat(17 * 1024) }, 413],
  ];
  for (const [name, payload, expected] of cases) {
    const { status, json } = await call('POST', '/api/nw/query', payload);
    assert.equal(status, expected, name);
    assert.equal(typeof json.error, 'string', name);
  }
  assert.equal((await call('GET', '/api/nw/query')).status, 405);
  assert.equal((await call('DELETE', '/api/nw/query')).status, 405);
});

test('задание: поля и методы маршрутов проверяются', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  const cases = [
    ['запись вне реестра', { ...TASK, recordId: 'ТЗ5-9999' }, 404],
    ['не объект', '[1]', 400],
    ['без задачи', { ...TASK, task: '' }, 400],
    ['без агента', { ...TASK, agentId: '' }, 400],
    ['без записи', { ...TASK, recordId: '' }, 400],
    ['без дома', { ...TASK, house: '' }, 400],
    ['задача длиннее предела', { ...TASK, task: 'z'.repeat(8500) }, 400],
    ['тело больше 16 КБ', { ...TASK, task: 'а'.repeat(17 * 1024) }, 413],
  ];
  for (const [name, body, expected] of cases) {
    const { status, json } = await call('POST', '/api/nw/jobs', body);
    assert.equal(status, expected, name);
    assert.equal(typeof json.error, 'string', name);
  }
  assert.equal((await call('POST', '/api/nw/jobs', 'x', { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await call('DELETE', '/api/nw/jobs')).status, 405);
});
