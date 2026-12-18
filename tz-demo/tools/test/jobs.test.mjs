// Задания агента на сервере демо: создание, очередь с пределом параллельности, фоновый опрос
// прогона на подставном сайте NW, живучесть при сбоях чтения, таймаут, отмена ждущих и проверка полей маршрутов.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoServer } from '../serve.mjs';
import { AGENT, REPORT_PATH, startFakeNw } from './fake-nw.mjs';

const RECORDS = [{ id: 'ТЗ5-0001', short: 'Первая запись' }, { id: 'ТЗ5-0002', short: 'Вторая запись' }, { id: 'ТЗ5-0003', short: 'Третья запись' }];
const TASK = { recordId: 'ТЗ5-0001', agentId: AGENT, task: 'Задача: ТЗ5-0001', quarter: '7', house: '7.3' };
// Файл задач для тестов: настроены две записи из трёх — третья проверяет отказ обновления результата.
const TASKS = [
  '# Задачи агенту по записям реестра', '',
  '1. Проверяй по документации выбранного дома.', '',
  '## ТЗ5-0001 · Первая запись', '', 'Проверь первую запись.', '',
  '## ТЗ5-0002 · Вторая запись', '', 'Проверь вторую запись.', '',
].join('\n');
// Ответ с итог-блоком: сервер обновляет результат записи и убирает блок из текста ответа.
const ANSWER_WITH_RESULT = [
  '**Вердикт: соответствует частично.** Ширина прохода 1,8 м подтверждена, порог не закрыт.',
  '',
  '| ID | Лист | Установлено | Статус |',
  '|---|---|---|---|',
  '| W-1 | АР, л. 7 | Ширина прохода 1,8 м. | OK |',
  '',
  'Запросить: размерный узел порога.',
  '',
  '```json',
  '{"verdict":"соответствует частично","fact":"Ширина прохода 1,8 м подтверждена","evidence":"7.3-АР · лист 7","note":"Порог не закрыт; запрошен размерный узел."}',
  '```',
].join('\n');

// Сервер демо с быстрым опросом заданий, записями реестра и хранилищем кастомных проверок во временном
// каталоге — файл репозитория data/custom-checks.json тесты не трогают; сайт — подставной.
async function startDemo(t, nwBase, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tz-jobs-'));
  const settingsPath = join(dir, 'agent-settings.json');
  const tasksPath = join(dir, 'agent-tasks.md');
  const customChecksPath = join(dir, 'custom-checks.json');
  writeFileSync(tasksPath, TASKS);
  const server = createDemoServer({
    nwUrl: nwBase, settingsPath, records: RECORDS, tasksPath,
    lastAnalysisPath: join(dir, 'last-analysis.json'), analysesPath: join(dir, 'analyses.json'),
    structuredResultsPath: join(dir, 'structured-results.json'), customChecksPath,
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
  return { base, call, dir, customChecksPath };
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
  assert.ok(nw.state.started[0].task.startsWith('Задача: ТЗ5-0001\n\n'));
  assert.match(nw.state.started[0].task, /"verdict"/);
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

test('состояние страниц: завершённый анализ записан на диск и отдан вкладкам', async (t) => {
  const nw = await startFakeNw(t);
  const { call, dir } = await startDemo(t, nw.base);
  await call('POST', '/api/nw/jobs', TASK);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'done'));
  // Файл пишется до ответа странице: пересборка по /api/restart встраивает его дату.
  const saved = JSON.parse(readFileSync(join(dir, 'last-analysis.json'), 'utf8'));
  assert.equal(saved.recordId, 'ТЗ5-0001');
  assert.equal(saved.agentName, 'Проверки ТЗ');
  assert.ok(Number.isFinite(Date.parse(saved.doneAt)));
  const state = await call('GET', '/api/page-state');
  assert.equal(state.status, 200);
  assert.ok(state.json.builtAt > 0);
  assert.equal(state.json.lastAnalysis.recordId, 'ТЗ5-0001');
  assert.equal(state.json.lastAnalysis.doneAt, saved.doneAt);
  assert.equal((await call('POST', '/api/page-state')).status, 405);
});

test('состояние страниц: builtAt — встроенный штамп сборки, а не время изменения файла', async (t) => {
  const nw = await startFakeNw(t);
  const dir = mkdtempSync(join(tmpdir(), 'tz-page-stamp-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const page = join(dir, 'page.html');
  const stamp = '2026-12-17T14:41:06.772Z';
  writeFileSync(page, `<!DOCTYPE html><html><head><meta name="page-built-at" content="${stamp}"></head><body></body></html>`);
  // Файл записан на секунды позже штампа — страница со сверкой по времени файла перезагружалась бы сама.
  const later = (Date.parse(stamp) + 5000) / 1000;
  utimesSync(page, later, later);
  const { call } = await startDemo(t, nw.base, { pages: [page] });
  const state = await call('GET', '/api/page-state');
  assert.equal(state.status, 200);
  assert.equal(state.json.builtAt, Date.parse(stamp));
  // Без метки в странице остаётся время изменения файла.
  const bare = join(dir, 'bare.html');
  writeFileSync(bare, '<!DOCTYPE html><html><head></head><body></body></html>');
  const bareMtime = (Date.parse(stamp) + 6000) / 1000;
  utimesSync(bare, bareMtime, bareMtime);
  const bareDemo = await startDemo(t, nw.base, { pages: [bare] });
  const bareState = await bareDemo.call('GET', '/api/page-state');
  assert.ok(Math.abs(bareState.json.builtAt - bareMtime * 1000) < 1);
});

test('анализ: ответ записи сохраняется и возвращается странице после перезагрузки', async (t) => {
  const nw = await startFakeNw(t);
  const { call, dir } = await startDemo(t, nw.base);
  await call('POST', '/api/nw/jobs', TASK);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'done'));
  // Ответ пишется до ответа странице: перезагрузка и пересборка возвращают его в карточку из файла.
  const saved = JSON.parse(readFileSync(join(dir, 'analyses.json'), 'utf8'));
  assert.equal(saved['ТЗ5-0001'].recordId, 'ТЗ5-0001');
  assert.equal(saved['ТЗ5-0001'].jobId, 'job-1');
  assert.equal(saved['ТЗ5-0001'].answer, 'Соответствует: ширина 1,8 м — лист 7.');
  assert.equal(saved['ТЗ5-0001'].reportPath, REPORT_PATH);
  assert.equal(saved['ТЗ5-0001'].reportName, 'отчёт.pdf');
  assert.equal(saved['ТЗ5-0001'].agentName, 'Проверки ТЗ');
  const list = await call('GET', '/api/nw/analyses');
  assert.equal(list.status, 200);
  assert.equal(list.json.analyses.length, 1);
  assert.equal(list.json.analyses[0].recordId, 'ТЗ5-0001');
  assert.equal(list.json.analyses[0].answer, saved['ТЗ5-0001'].answer);
  assert.equal((await call('POST', '/api/nw/analyses')).status, 405);
});

test('анализ: неудачное задание не заменяет сохранённый ответ', async (t) => {
  const nw = await startFakeNw(t);
  const { call, dir } = await startDemo(t, nw.base);
  await call('POST', '/api/nw/jobs', TASK);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'done'));
  await call('POST', '/api/nw/jobs', { ...TASK, agentId: 'custom/чужой' });
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'failed'));
  const saved = JSON.parse(readFileSync(join(dir, 'analyses.json'), 'utf8'));
  assert.equal(saved['ТЗ5-0001'].jobId, 'job-1');
  assert.equal(saved['ТЗ5-0001'].answer, 'Соответствует: ширина 1,8 м — лист 7.');
});

test('результат: итог-блок обновляет запись и убирается из ответа', async (t) => {
  const nw = await startFakeNw(t);
  const { call, dir } = await startDemo(t, nw.base);
  nw.state.runResult = { answer: ANSWER_WITH_RESULT };
  await call('POST', '/api/nw/jobs', TASK);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'done'));
  const job = jobOf(await jobsOf(call), 'ТЗ5-0001');
  assert.equal(job.recordUpdated, true);
  assert.equal(job.updateNote, '');
  assert.doesNotMatch(job.answer, /```json|"verdict"/);
  assert.match(job.answer, /Ширина прохода 1,8 м подтверждена, порог не закрыт/);
  const results = JSON.parse(readFileSync(join(dir, 'structured-results.json'), 'utf8'));
  assert.equal(results.length, 1);
  const [result] = results;
  assert.ok(Number.isFinite(Date.parse(result.checkedAt)), 'время проверки записано');
  const { checkedAt, ...rest } = result;
  assert.deepEqual(rest, {
    id: 'ТЗ5-0001', verdict: 'partial', fact: 'Ширина прохода 1,8 м подтверждена',
    evidence: '7.3-АР · лист 7', note: 'Порог не закрыт; запрошен размерный узел.',
    jobId: 'run-test-1', answer: job.answer, crops: [],
  });
  // Тот же ответ видит страница «Итоги»: технического блока в нём нет.
  const saved = JSON.parse(readFileSync(join(dir, 'analyses.json'), 'utf8'));
  assert.equal(saved['ТЗ5-0001'].answer, job.answer);
});

test('результат: версии одной записи сохраняются отдельно', async (t) => {
  const nw = await startFakeNw(t);
  const { call, dir } = await startDemo(t, nw.base);
  nw.state.runResult = { answer: ANSWER_WITH_RESULT };
  const firstTask = { ...TASK, versionKey: 'ОВ|doc_ov1', versionLabel: 'ОВ(1)' };
  await call('POST', '/api/nw/jobs', firstTask);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'done'));
  const secondTask = { ...TASK, versionKey: 'ОВ|doc_ov2', versionLabel: 'ОВ(2)' };
  assert.equal((await call('POST', '/api/nw/jobs', secondTask)).status, 201);
  assert.ok(await waitFor(async () => (await jobsOf(call)).filter((job) => job.versionKey).every((job) => job.phase === 'done')));
  const results = JSON.parse(readFileSync(join(dir, 'structured-results.json'), 'utf8'));
  assert.deepEqual(results.map((result) => [result.id, result.versionKey, result.versionLabel]), [
    ['ТЗ5-0001', 'ОВ|doc_ov1', 'ОВ(1)'],
    ['ТЗ5-0001', 'ОВ|doc_ov2', 'ОВ(2)'],
  ]);
  const analyses = JSON.parse(readFileSync(join(dir, 'analyses.json'), 'utf8'));
  assert.deepEqual(Object.keys(analyses).sort(), ['ТЗ5-0001|ОВ|doc_ov1', 'ТЗ5-0001|ОВ|doc_ov2']);
});

test('задание: та же запись другой версии не считается повторной, та же версия — 409', async (t) => {
  const nw = await startFakeNw(t);
  nw.state.holdRun = true;
  const { call } = await startDemo(t, nw.base);
  const task = { ...TASK, versionKey: 'ОВ|doc_ov1', versionLabel: 'ОВ(1)' };
  assert.equal((await call('POST', '/api/nw/jobs', task)).status, 201);
  assert.equal((await call('POST', '/api/nw/jobs', task)).status, 409);
  assert.equal((await call('POST', '/api/nw/jobs', { ...task, versionKey: 'ОВ|doc_ov2', versionLabel: 'ОВ(2)' })).status, 201);
});

test('результат: без вердикта запись не меняется, причина видна в статусе', async (t) => {
  const nw = await startFakeNw(t);
  const { call, dir } = await startDemo(t, nw.base);
  const previous = [{ id: 'ТЗ5-0001', verdict: 'fail', fact: 'Старый факт', evidence: '7.3-АР · лист 1', note: '', jobId: 'run-old', answer: 'Старый ответ', crops: [] }];
  writeFileSync(join(dir, 'structured-results.json'), `${JSON.stringify(previous, null, 2)}\n`);
  nw.state.runResult = { answer: 'Просто текст без вердикта.' };
  await call('POST', '/api/nw/jobs', TASK);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'done'));
  const job = jobOf(await jobsOf(call), 'ТЗ5-0001');
  assert.equal(job.recordUpdated, false);
  assert.match(job.updateNote, /вердикт не распознан/);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'structured-results.json'), 'utf8')), previous);
});

test('результат: ответ без итог-блока собирает поля из текста', async (t) => {
  const nw = await startFakeNw(t);
  const { call, dir } = await startDemo(t, nw.base);
  nw.state.runResult = {
    answer: [
      '**Итог: отклонение.** Проверены высоты потолков и проёмов МОП по АР дома 7.3.',
      '',
      '- Лист 94: потолки двух тамбуров — 2,480 м, ниже требования на 20 мм.',
      '- Лист 17: проём П3 — 2,100 м от чистого пола, ниже требования на 400 мм.',
      '- Высоты под всеми балками с окончательной отделкой не подтверждены; нужны дополнительные разрезы и узлы.',
    ].join('\n'),
  };
  await call('POST', '/api/nw/jobs', TASK);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'done'));
  const job = jobOf(await jobsOf(call), 'ТЗ5-0001');
  assert.equal(job.recordUpdated, true);
  assert.match(job.updateNote, /поля собраны из ответа/);
  const results = JSON.parse(readFileSync(join(dir, 'structured-results.json'), 'utf8'));
  assert.equal(results[0].verdict, 'fail');
  assert.equal(results[0].fact, 'Лист 94: потолки двух тамбуров — 2,480 м, ниже требования на 20 мм.');
  assert.equal(results[0].evidence, 'Лист 94; Лист 17');
  assert.match(results[0].note, /нужны дополнительные разрезы/);
  assert.equal(results[0].answer, job.answer);
});

test('результат: у ненастроенной записи результат не обновляется', async (t) => {
  const nw = await startFakeNw(t);
  const { call, dir } = await startDemo(t, nw.base);
  nw.state.runResult = { answer: ANSWER_WITH_RESULT };
  await call('POST', '/api/nw/jobs', { ...TASK, recordId: 'ТЗ5-0003' });
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0003')?.phase === 'done'));
  const job = jobOf(await jobsOf(call), 'ТЗ5-0003');
  assert.equal(job.recordUpdated, false);
  assert.match(job.updateNote, /не настроена/);
  assert.equal(existsSync(join(dir, 'structured-results.json')), false);
});

test('результат: обновление записи не теряет остальные результаты', async (t) => {
  const nw = await startFakeNw(t);
  const { call, dir } = await startDemo(t, nw.base);
  const other = { id: 'ТЗ5-0002', verdict: 'pass', fact: 'Другой факт', evidence: '7.3-АР · лист 2', note: '', jobId: 'run-other', answer: 'Другой ответ', crops: [] };
  writeFileSync(join(dir, 'structured-results.json'), `${JSON.stringify([other], null, 2)}\n`);
  nw.state.runResult = { answer: ANSWER_WITH_RESULT };
  await call('POST', '/api/nw/jobs', TASK);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'done'));
  const results = JSON.parse(readFileSync(join(dir, 'structured-results.json'), 'utf8'));
  assert.equal(results.length, 2);
  assert.deepEqual(results.find((item) => item.id === 'ТЗ5-0002'), other);
  assert.equal(results.find((item) => item.id === 'ТЗ5-0001').verdict, 'partial');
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

test('отмена: ждущее задание уходит из очереди и не запускается на сайте', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base, { jobSlots: 1 });
  nw.state.holdRun = true;
  await call('POST', '/api/nw/jobs', TASK);
  const second = await call('POST', '/api/nw/jobs', { ...TASK, recordId: 'ТЗ5-0002', task: 'Задача: ТЗ5-0002' });
  assert.ok(await waitFor(() => nw.state.started.length === 1));
  const cancelled = await call('POST', '/api/nw/jobs/cancel', { jobs: [second.json.job.id] });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.json.jobs.length, 1);
  assert.equal(cancelled.json.jobs[0].phase, 'cancelled');
  assert.equal(jobOf(await jobsOf(call), 'ТЗ5-0002').phase, 'cancelled');
  // Слот первого задания освобождается — следующее занимает его; отменённое на сайт не уходит.
  nw.state.holdRun = false;
  assert.equal((await call('POST', '/api/nw/jobs', { ...TASK, recordId: 'ТЗ5-0003', task: 'Задача: ТЗ5-0003' })).status, 201);
  assert.ok(await waitFor(() => nw.state.started.length === 2));
  assert.deepEqual(nw.state.started.map((item) => item.task.split('\n')[0]), ['Задача: ТЗ5-0001', 'Задача: ТЗ5-0003']);
});

test('отмена: идущее и завершённое задания возвращаются без изменений', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  nw.state.holdRun = true;
  const created = await call('POST', '/api/nw/jobs', TASK);
  const id = created.json.job.id;
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'running'));
  const whileRunning = await call('POST', '/api/nw/jobs/cancel', { jobs: [id] });
  assert.equal(whileRunning.status, 200);
  assert.equal(whileRunning.json.jobs[0].phase, 'running');
  // Идущий прогон отмена не прерывает: он доходит до ответа агента.
  nw.state.holdRun = false;
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), 'ТЗ5-0001')?.phase === 'done'));
  const whenDone = await call('POST', '/api/nw/jobs/cancel', { jobs: [id] });
  assert.equal(whenDone.status, 200);
  assert.equal(whenDone.json.jobs[0].phase, 'done');
  assert.equal(nw.state.started.length, 1);
});

test('отмена: неизвестный идентификатор — 404, ни одно задание не отменено', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base, { jobSlots: 1 });
  nw.state.holdRun = true;
  await call('POST', '/api/nw/jobs', TASK);
  const second = await call('POST', '/api/nw/jobs', { ...TASK, recordId: 'ТЗ5-0002' });
  const answer = await call('POST', '/api/nw/jobs/cancel', { jobs: [second.json.job.id, 'job-999'] });
  assert.equal(answer.status, 404);
  assert.match(answer.json.error, /не найдено/);
  assert.equal(jobOf(await jobsOf(call), 'ТЗ5-0002').phase, 'queued');
});

test('отмена: отменённая запись принимает новое задание без 409', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base, { jobSlots: 1 });
  nw.state.holdRun = true;
  await call('POST', '/api/nw/jobs', TASK);
  const second = await call('POST', '/api/nw/jobs', { ...TASK, recordId: 'ТЗ5-0002' });
  assert.equal((await call('POST', '/api/nw/jobs/cancel', { jobs: [second.json.job.id] })).status, 200);
  assert.equal((await call('POST', '/api/nw/jobs', { ...TASK, recordId: 'ТЗ5-0002' })).status, 201);
});

test('отмена: поля и методы маршрута проверяются', async (t) => {
  const nw = await startFakeNw(t);
  const { call } = await startDemo(t, nw.base);
  const cases = [
    ['пустой массив', { jobs: [] }, 400],
    ['не массив', { jobs: 'job-1' }, 400],
    ['не строка', { jobs: [1] }, 400],
    ['пустая строка', { jobs: [' '] }, 400],
    ['длинный идентификатор', { jobs: ['z'.repeat(65)] }, 400],
    ['больше 500 идентификаторов', { jobs: Array.from({ length: 501 }, (_, index) => `job-${index}`) }, 400],
  ];
  for (const [name, body, expected] of cases) {
    const { status, json } = await call('POST', '/api/nw/jobs/cancel', body);
    assert.equal(status, expected, name);
    assert.equal(typeof json.error, 'string', name);
  }
  assert.equal((await call('POST', '/api/nw/jobs/cancel', 'x', { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await call('GET', '/api/nw/jobs/cancel')).status, 405);
});

test('кастомное задание: промпт доходит до NW, сырой ответ возвращается без файлов реестра', async (t) => {
  const nw = await startFakeNw(t);
  nw.state.runResult = { answer: ANSWER_WITH_RESULT };
  const { call, dir } = await startDemo(t, nw.base);
  const empty = await call('GET', '/api/custom-checks');
  const created = await call('POST', '/api/custom-checks', {
    title: 'Двери МОП', task: 'Проверь каждую дверь.', version: empty.json.version,
  });
  const customId = created.json.checks[0].id;
  const customPrompt = 'Задача: Двери МОП\n\nОбщая инструкция: тест';
  const job = await call('POST', '/api/nw/jobs', {
    recordId: customId, agentId: AGENT, task: customPrompt, quarter: 'Квартал 7', house: '7.3',
  });
  assert.equal(job.status, 201);
  assert.equal(job.json.job.recordId, customId);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), customId)?.phase === 'done'));
  assert.equal(jobOf(await jobsOf(call), customId).answer, ANSWER_WITH_RESULT);
  assert.equal(nw.state.started[0].task, customPrompt);
  for (const name of ['structured-results.json', 'analyses.json', 'last-analysis.json']) {
    assert.equal(existsSync(join(dir, name)), false, name);
  }
});

test('кастомное задание: неизвестный ID — 404, повтор идущей проверки — 409', async (t) => {
  const nw = await startFakeNw(t);
  nw.state.holdRun = true;
  const { call } = await startDemo(t, nw.base);
  const unknown = await call('POST', '/api/nw/jobs', {
    recordId: 'custom-1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d', agentId: AGENT, task: 'Задача: Двери МОП', quarter: 'Квартал 7', house: '7.3',
  });
  assert.equal(unknown.status, 404);
  assert.match(unknown.json.error, /кастомной проверки/);
  assert.equal((await jobsOf(call)).length, 0);
  const empty = await call('GET', '/api/custom-checks');
  const created = await call('POST', '/api/custom-checks', {
    title: 'Двери МОП', task: 'Проверь каждую дверь.', version: empty.json.version,
  });
  const customId = created.json.checks[0].id;
  const body = { recordId: customId, agentId: AGENT, task: 'Задача: Двери МОП', quarter: 'Квартал 7', house: '7.3' };
  assert.equal((await call('POST', '/api/nw/jobs', body)).status, 201);
  const again = await call('POST', '/api/nw/jobs', body);
  assert.equal(again.status, 409);
  assert.match(again.json.error, /уже проверяется/);
});

test('кастомное задание: ошибка агента не трогает файлы реестра, признак источника странице не виден', async (t) => {
  const nw = await startFakeNw(t);
  nw.state.runResult = { error: 'инструмент чертежей недоступен' };
  const { call, dir } = await startDemo(t, nw.base);
  const empty = await call('GET', '/api/custom-checks');
  const created = await call('POST', '/api/custom-checks', {
    title: 'Двери МОП', task: 'Проверь каждую дверь.', version: empty.json.version,
  });
  const customId = created.json.checks[0].id;
  const job = await call('POST', '/api/nw/jobs', {
    recordId: customId, agentId: AGENT, task: 'Задача: Двери МОП', quarter: 'Квартал 7', house: '7.3',
  });
  assert.equal(job.status, 201);
  assert.equal('custom' in job.json.job, false);
  assert.ok(await waitFor(async () => jobOf(await jobsOf(call), customId)?.phase === 'failed'));
  const failed = jobOf(await jobsOf(call), customId);
  assert.equal(failed.error, 'инструмент чертежей недоступен');
  assert.equal('custom' in failed, false);
  for (const name of ['structured-results.json', 'analyses.json', 'last-analysis.json']) {
    assert.equal(existsSync(join(dir, name)), false, name);
  }
});
