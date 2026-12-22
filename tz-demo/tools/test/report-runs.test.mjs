import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createReportRuns } from '../report-runs.mjs';

const RUN_ID = '2026-12-05-7.3-fixture';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch (error) {
    void error;
    return false;
  }
}

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));

function runData(oneCheck) {
  const checks = [{
    id: 'П-01',
    status: 'не соответствует',
    title: 'Высота потолков',
    registry: [{ id: 'ТЗ5-0133', quote: 'Не ниже 2,5 м' }],
    facts: [{ sheet: '7.3-АР.17', text: 'Показано 2,2 м', crops: [{ id: 'C-shared' }, { id: 'C-only' }] }],
  }];
  if (!oneCheck) {
    checks.push({
      id: 'П-02',
      status: 'соответствует',
      title: 'Нумерация квартир',
      registry: [{ id: 'ТЗ5-0144', quote: 'Слева направо' }],
      facts: [{ sheet: '7.3-АР.7', text: 'Ряды возрастают', crops: [{ id: 'C-shared' }] }],
    });
  }
  return {
    run: {
      id: RUN_ID, date: '05.12.2026', rev: 5,
      object: 'Дом 7.3', complex: 'Квартал 7', tz: 'ТЗ, ревизия 5',
      protocol_title: 'Протокол', appendix_title: 'Приложение',
      outputs: { protocol: '01.md', appendix: '02.md' },
      statuses: ['соответствует', 'не соответствует', 'частично', 'не проверено'],
    },
    checks,
    findings_summary: [
      { priority: 'Высокий', checks: ['П-01', 'П-02'], text: 'Общее замечание' },
      { priority: 'Средний', checks: ['П-01'], text: 'Замечание только по П-01' },
      { priority: 'Низкий', checks: ['П-02'], text: 'Замечание только по П-02' },
    ],
  };
}

async function makeFixture(t, { oneCheck = false, failAt = '', failAlways = false, delayPages = false, failCleanup = false, noResults = false } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'tz-report-runs-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const runsDir = join(root, 'runs');
  const runDir = join(runsDir, RUN_ID);
  const checksPath = join(runDir, 'checks.json');
  const resultsPath = noResults
    ? join(root, 'data', 'revisions', '5', 'structured-results.json')
    : join(root, 'structured-results.json');
  const tempRoot = join(root, 'work');
  const data = runData(oneCheck);
  const results = [
    { id: 'ТЗ5-0133', verdict: 'fail', fact: 'первая версия' },
    { id: 'ТЗ5-0133', versionKey: 'v2', verdict: 'fail', fact: 'вторая версия' },
    { id: 'ТЗ5-0144', verdict: 'pass', fact: 'остаётся у П-02' },
    { id: 'ТЗ5-9999', verdict: 'fail', fact: 'несвязанная запись' },
  ];
  await mkdir(join(runDir, 'crops'), { recursive: true });
  await mkdir(join(runDir, 'checks'), { recursive: true });
  await writeFile(checksPath, `${JSON.stringify(data, null, 2)}\n`);
  if (!noResults) await writeFile(resultsPath, `${JSON.stringify(results, null, 2)}\n`);
  await writeFile(join(runDir, '01.pdf'), '%PDF-1.4');
  await writeFile(join(runDir, '02.pdf'), '%PDF-1.4');
  for (const crop of ['C-shared', 'C-only']) {
    await writeFile(join(runDir, 'crops', `${crop}.png`), PNG);
  }
  await writeFile(join(runDir, 'crops', '_index.json'), `${JSON.stringify({
    'C-shared': { page: 4 },
    'C-only': { page: 5 },
  }, null, 2)}\n`);
  await writeFile(join(runDir, 'crops.json'), `${JSON.stringify({
    spec: [{ id: 'C-shared' }, { id: 'C-only' }],
  }, null, 2)}\n`);
  for (const check of data.checks) {
    await writeFile(join(runDir, 'checks', `${check.id}.pdf`), '%PDF-1.4');
  }
  await writeFile(join(runDir, 'checks', '_index.json'), `${JSON.stringify(Object.fromEntries(
    data.checks.map((check, index) => [check.id, { file: `${check.id}.pdf`, pages: [index + 2, index + 2] }]),
  ), null, 2)}\n`);
  const calls = [];
  let pagesCalls = 0;
  const options = {
    runsDir,
    resultsPath: () => resultsPath,
    tempRoot,
    context: () => ({}),
    rebuildRun: async (dir) => {
      calls.push('run');
      if (failAt === 'run') throw new Error('сборка run не удалась');
      void dir;
    },
    rebuildPages: async () => {
      calls.push('pages');
      if (delayPages) await new Promise((resolve) => setTimeout(resolve, 20));
      const shouldFail = failAt === 'pages' && (failAlways || pagesCalls === 0);
      pagesCalls += 1;
      if (shouldFail) throw new Error('сборка pages не удалась');
    },
  };
  if (failCleanup) {
    options.removeWorkDir = async () => {
      throw new Error('очистка рабочей папки не удалась');
    };
  }
  return { runId: RUN_ID, runDir, checksPath, resultsPath, tempRoot, calls, options };
}

test('deleteCheck удаляет проверку, все её результаты и только личную вырезку, затем меняет прогон', async (t) => {
  const fixture = await makeFixture(t);
  const service = createReportRuns(fixture.options);
  const result = await service.deleteCheck(fixture.runId, 'П-01');
  assert.deepEqual(result, { deleted: 'check', runId: fixture.runId, checkId: 'П-01', recordIds: ['ТЗ5-0133'] });
  const checks = await readJson(fixture.checksPath);
  assert.deepEqual(checks.checks.map((check) => check.id), ['П-02']);
  assert.deepEqual(checks.findings_summary, [
    { priority: 'Высокий', checks: ['П-02'], text: 'Общее замечание' },
    { priority: 'Низкий', checks: ['П-02'], text: 'Замечание только по П-02' },
  ]);
  const results = await readJson(fixture.resultsPath);
  // П-02 остаётся в прогоне, поэтому результат её записи ТЗ5-0144 сохраняется.
  assert.deepEqual(results.map((item) => item.id), ['ТЗ5-0144', 'ТЗ5-9999']);
  assert.equal(await exists(join(fixture.runDir, 'crops', 'C-only.png')), false);
  assert.equal(await exists(join(fixture.runDir, 'crops', 'C-shared.png')), true);
  assert.deepEqual(Object.keys(await readJson(join(fixture.runDir, 'crops', '_index.json'))), ['C-shared']);
  assert.deepEqual((await readJson(join(fixture.runDir, 'crops.json'))).spec.map((crop) => crop.id), ['C-shared']);
  assert.equal(await exists(join(fixture.runDir, 'checks', 'П-01.pdf')), false);
  assert.deepEqual(Object.keys(await readJson(join(fixture.runDir, 'checks', '_index.json'))), ['П-02']);
  assert.deepEqual(fixture.calls, ['run', 'pages']);
  assert.equal((await service.listRuns())[0].checks, 1);
  assert.deepEqual(await readdir(fixture.tempRoot), []);
});

test('deleteRun удаляет каталог и связанные результаты всех версий', async (t) => {
  const fixture = await makeFixture(t);
  const result = await createReportRuns(fixture.options).deleteRun(fixture.runId);
  assert.deepEqual(result, { deleted: 'run', runId: fixture.runId, recordIds: ['ТЗ5-0133', 'ТЗ5-0144'] });
  assert.equal(await exists(fixture.runDir), false);
  assert.deepEqual((await readJson(fixture.resultsPath)).map((item) => item.id), ['ТЗ5-9999']);
  assert.deepEqual(fixture.calls, ['pages']);
  assert.deepEqual(await readdir(fixture.tempRoot), []);
});

test('ошибка buildPages восстанавливает каталог и результаты', async (t) => {
  const fixture = await makeFixture(t, { failAt: 'pages' });
  const beforeChecks = await readFile(fixture.checksPath, 'utf8');
  const beforeResults = await readFile(fixture.resultsPath, 'utf8');
  const beforeCropsIndex = await readFile(join(fixture.runDir, 'crops', '_index.json'), 'utf8');
  await assert.rejects(createReportRuns(fixture.options).deleteCheck(fixture.runId, 'П-01'), /сборка pages/);
  assert.equal(await readFile(fixture.checksPath, 'utf8'), beforeChecks);
  assert.equal(await readFile(fixture.resultsPath, 'utf8'), beforeResults);
  assert.equal(await readFile(join(fixture.runDir, 'crops', '_index.json'), 'utf8'), beforeCropsIndex);
  assert.equal(await exists(join(fixture.runDir, 'crops', 'C-only.png')), true);
  assert.equal(await exists(join(fixture.runDir, 'checks', 'П-01.pdf')), true);
  assert.deepEqual(fixture.calls, ['run', 'pages', 'pages']);
  assert.deepEqual(await readdir(fixture.tempRoot), []);
});

test('ошибка buildPages при удалении прогона восстанавливает каталог и результаты', async (t) => {
  const fixture = await makeFixture(t, { failAt: 'pages' });
  const beforeChecks = await readFile(fixture.checksPath, 'utf8');
  const beforeResults = await readFile(fixture.resultsPath, 'utf8');
  await assert.rejects(createReportRuns(fixture.options).deleteRun(fixture.runId), /сборка pages/);
  assert.equal(await exists(fixture.runDir), true);
  assert.equal(await readFile(fixture.checksPath, 'utf8'), beforeChecks);
  assert.equal(await readFile(fixture.resultsPath, 'utf8'), beforeResults);
  assert.deepEqual(fixture.calls, ['pages', 'pages']);
  assert.deepEqual(await readdir(fixture.tempRoot), []);
});

test('ошибка очистки после успешного восстановления не отменяет исходную ошибку', async (t) => {
  const fixture = await makeFixture(t, { failAt: 'pages', failCleanup: true });
  const beforeChecks = await readFile(fixture.checksPath, 'utf8');
  const beforeResults = await readFile(fixture.resultsPath, 'utf8');
  let failure;
  try {
    await createReportRuns(fixture.options).deleteCheck(fixture.runId, 'П-01');
  } catch (error) {
    failure = error;
  }
  assert.ok(failure, 'исходная ошибка выброшена');
  assert.match(failure.message, /сборка pages/);
  assert.equal(failure.status, undefined);
  assert.equal(failure.recoveryPath, undefined);
  assert.equal(await readFile(fixture.checksPath, 'utf8'), beforeChecks);
  assert.equal(await readFile(fixture.resultsPath, 'utf8'), beforeResults);
  assert.deepEqual(fixture.calls, ['run', 'pages', 'pages']);
  assert.equal((await readdir(fixture.tempRoot)).length, 1, 'резервная папка осталась из-за ошибки очистки');
});

test('без structured-results.json удаление не создаёт файл результатов', async (t) => {
  const fixture = await makeFixture(t, { noResults: true });
  const result = await createReportRuns(fixture.options).deleteCheck(fixture.runId, 'П-01');
  assert.deepEqual(result, { deleted: 'check', runId: fixture.runId, checkId: 'П-01', recordIds: ['ТЗ5-0133'] });
  assert.equal(await exists(fixture.resultsPath), false);
  assert.equal(await exists(dirname(fixture.resultsPath)), false);
  assert.equal(await exists(fixture.runDir), true);
  assert.deepEqual(await readdir(fixture.tempRoot), []);
});

test('ошибка buildPages без structured-results.json не создаёт и не удаляет файл результатов', async (t) => {
  const fixture = await makeFixture(t, { noResults: true, failAt: 'pages' });
  const beforeChecks = await readFile(fixture.checksPath, 'utf8');
  await assert.rejects(createReportRuns(fixture.options).deleteCheck(fixture.runId, 'П-01'), /сборка pages/);
  assert.equal(await readFile(fixture.checksPath, 'utf8'), beforeChecks);
  assert.equal(await exists(fixture.resultsPath), false);
  assert.equal(await exists(dirname(fixture.resultsPath)), false);
  assert.deepEqual(fixture.calls, ['run', 'pages', 'pages']);
  assert.deepEqual(await readdir(fixture.tempRoot), []);
});

test('ошибка очистки после успешной пересборки не откатывает удаление', async (t) => {
  const fixture = await makeFixture(t, { failCleanup: true });
  const service = createReportRuns(fixture.options);
  const result = await service.deleteCheck(fixture.runId, 'П-01');
  assert.deepEqual(result, { deleted: 'check', runId: fixture.runId, checkId: 'П-01', recordIds: ['ТЗ5-0133'] });
  const checks = await readJson(fixture.checksPath);
  assert.deepEqual(checks.checks.map((check) => check.id), ['П-02']);
  const results = await readJson(fixture.resultsPath);
  assert.deepEqual(results.map((item) => item.id), ['ТЗ5-0144', 'ТЗ5-9999']);
  assert.equal(await exists(join(fixture.runDir, 'crops', 'C-only.png')), false);
  assert.equal(await exists(join(fixture.runDir, 'crops', 'C-shared.png')), true);
  assert.deepEqual(fixture.calls, ['run', 'pages']);
  assert.equal((await service.listRuns())[0].checks, 1);
  assert.equal((await readdir(fixture.tempRoot)).length, 1);
});

test('ошибка buildRun не меняет прогон и результаты', async (t) => {
  const fixture = await makeFixture(t, { failAt: 'run' });
  const beforeChecks = await readFile(fixture.checksPath, 'utf8');
  const beforeResults = await readFile(fixture.resultsPath, 'utf8');
  await assert.rejects(createReportRuns(fixture.options).deleteCheck(fixture.runId, 'П-01'), /сборка run/);
  assert.equal(await readFile(fixture.checksPath, 'utf8'), beforeChecks);
  assert.equal(await readFile(fixture.resultsPath, 'utf8'), beforeResults);
  assert.deepEqual(fixture.calls, ['run']);
  assert.deepEqual(await readdir(fixture.tempRoot), []);
});

test('deleteCheck последней проверки удаляет весь прогон; чтение ждёт операцию', async (t) => {
  const fixture = await makeFixture(t, { oneCheck: true, delayPages: true });
  const service = createReportRuns(fixture.options);
  const deletion = service.deleteCheck(fixture.runId, 'П-01');
  const reading = service.listRuns();
  const result = await deletion;
  assert.deepEqual(result, { deleted: 'run', runId: fixture.runId, recordIds: ['ТЗ5-0133'] });
  assert.deepEqual(await reading, []);
  assert.deepEqual(fixture.calls, ['pages']);
  assert.equal(await exists(fixture.runDir), false);
});

test('некорректные идентификаторы отклоняются с кодом 400', async (t) => {
  const fixture = await makeFixture(t);
  const service = createReportRuns(fixture.options);
  await assert.rejects(service.deleteRun('../outside'), (error) => error.status === 400 && /идентификатор прогона/.test(error.message));
  await assert.rejects(service.deleteRun('bad/id'), (error) => error.status === 400);
  await assert.rejects(service.deleteRun('..'), (error) => error.status === 400);
  await assert.rejects(service.deleteCheck('../outside', 'П-01'), (error) => error.status === 400 && /идентификатор прогона/.test(error.message));
  await assert.rejects(service.deleteCheck(fixture.runId, '../outside'), (error) => error.status === 400 && /идентификатор проверки/.test(error.message));
  await assert.rejects(service.deleteCheck(fixture.runId, ''), (error) => error.status === 400);
  await assert.rejects(service.deleteCheck(fixture.runId, '..'), (error) => error.status === 400);
  await assert.rejects(service.deleteCheck(fixture.runId, 'a/b'), (error) => error.status === 400);
  assert.equal(await exists(fixture.checksPath), true);
  assert.deepEqual(fixture.calls, []);
});

test('неизвестные прогон и проверка получают 404', async (t) => {
  const fixture = await makeFixture(t);
  const service = createReportRuns(fixture.options);
  await assert.rejects(service.deleteRun('2026-01-01-missing'), (error) => error.status === 404 && /не найден/.test(error.message));
  await assert.rejects(service.deleteCheck(fixture.runId, 'П-99'), (error) => error.status === 404 && /не найдена/.test(error.message));
  await assert.rejects(service.deleteCheck('2026-01-01-missing', 'П-01'), (error) => error.status === 404);
  assert.equal(await exists(fixture.runDir), true);
  assert.deepEqual(fixture.calls, []);
});

test('неудачное восстановление сохраняет резервную копию и сообщает recoveryPath', async (t) => {
  const fixture = await makeFixture(t, { failAt: 'pages', failAlways: true });
  const beforeChecks = await readFile(fixture.checksPath, 'utf8');
  const beforeResults = await readFile(fixture.resultsPath, 'utf8');
  let failure;
  try {
    await createReportRuns(fixture.options).deleteCheck(fixture.runId, 'П-01');
  } catch (error) {
    failure = error;
  }
  assert.ok(failure, 'ошибка восстановления выброшена');
  assert.equal(failure.status, 500);
  assert.match(failure.message, /не удалось восстановить данные; резервная копия: /);
  assert.equal(typeof failure.recoveryPath, 'string');
  assert.ok(existsSync(failure.recoveryPath), 'рабочая папка с копией не удалена');
  assert.equal(await readFile(join(failure.recoveryPath, 'structured-results.json'), 'utf8'), beforeResults);
  assert.equal((await readdir(fixture.tempRoot)).length, 1);
  assert.equal(await readFile(fixture.checksPath, 'utf8'), beforeChecks);
  assert.equal(await readFile(fixture.resultsPath, 'utf8'), beforeResults);
});
