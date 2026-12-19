// Документы требований экспериментального слоя: проекция в главы и проверки, задачи агенту,
// результаты проверок и маршруты экспериментального сервера для них.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createExperimentServer } from '../serve.mjs';
import {
  LIMITS,
  StructuringError,
  buildPromptGenerationRequest,
  buildStructuringPrompt,
  httpStatusOfError,
  loadRequirementDocuments,
  parseDocumentText,
  saveRequirementDocumentResult,
  updateRequirementDocumentTask,
  validateDocument,
  validateTaskText,
} from '../structuring/index.mjs';
import { resultFromAnswer } from '../../tools/structured-update.mjs';

const DATA = { revision: { n: 5 }, defaultPart: 'R3-1', houses: [], chapters: [] };
const PAGE = `<!DOCTYPE html><html><head><meta name="page-built-at" content="2026-12-18T10:00:00.000Z"></head><body><script>const DATA = ${JSON.stringify(DATA)};</script></body></html>`;

const makeDocument = () => ({
  documentId: 'tz_test_0001',
  name: 'Проверка звукоизоляции',
  short: 'ЗИ',
  revision: 1,
  sourceFile: 'проверка звкоизоляции.docx',
  sourceVersion: 'v1',
  title: 'Звукоизоляция перекрытий и акустика помещений',
  sections: [
    {
      num: '1.1',
      title: 'Звукоизоляция перекрытий по воздушному шуму',
      checks: [{
        id: 'ЗИ1-0001', domain: 'АР', cls: 'A', severity: 'blocking', approval: false,
        short: 'Звукоизоляция перекрытий по воздушному шуму',
        rule: 'Перекрытия.изоляция_воздушного_шума >= норма',
        quote: 'Проверить звукоизоляцию перекрытий по воздужному шиму',
        task: 'Проверь звукоизоляцию перекрытий по воздушному шуму по документации дома.',
      }],
    },
    {
      num: '1.2',
      title: 'Акустика помещений',
      checks: [{
        id: 'ЗИ1-0002', domain: 'АР', cls: 'B', severity: 'blocking', approval: false,
        short: 'Акустика помещений',
        rule: 'есть(акустический расчёт и мероприятия помещений)',
        quote: 'проверить акустику помещений',
        task: 'Проверь акустику помещений по документации дома.',
      }],
    },
  ],
});

const listen = (server) => new Promise((resolvePromise) => server.listen(0, '127.0.0.1', () => resolvePromise(`http://127.0.0.1:${server.address().port}`)));
const close = (server) => new Promise((resolvePromise) => server.close(resolvePromise));
const settle = (ms = 30) => new Promise((resolvePromise) => { setTimeout(resolvePromise, ms); });
const waitFor = async (check, timeoutMs = 3000) => {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await check();
    if (value) return value;
    await settle(10);
  }
  throw new Error('условие не выполнилось вовремя');
};

function tempDocuments(t) {
  const dir = mkdtempSync(join(tmpdir(), 'tz-requirement-documents-'));
  const resultsDir = join(dir, 'results');
  mkdirSync(resultsDir);
  writeFileSync(join(dir, 'tz_test_0001.json'), `${JSON.stringify(makeDocument(), null, 2)}\n`, 'utf8');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, resultsDir };
}

test('документ требований проецируется в главу с проверками, задачами и результатами', (t) => {
  const { dir, resultsDir } = tempDocuments(t);
  const [doc] = loadRequirementDocuments({ dir, resultsDir });
  assert.equal(doc.documentId, 'tz_test_0001');
  assert.equal(doc.kind, 'document');
  assert.equal(doc.name, 'Проверка звукоизоляции');
  assert.equal(doc.chapters.length, 1);
  const chapter = doc.chapters[0];
  assert.equal(chapter.part.id, 'ЗИ1');
  assert.equal(chapter.outline.key, 'ЗИ1');
  assert.deepEqual(chapter.outline.children.map((node) => node.key), ['ЗИ1|1.1', 'ЗИ1|1.2']);
  assert.deepEqual(chapter.counts, {
    'ЗИ1': { total: 2, configured: 2 },
    'ЗИ1|1.1': { total: 1, configured: 1 },
    'ЗИ1|1.2': { total: 1, configured: 1 },
  });
  assert.deepEqual(chapter.stats, { total: 2, configured: 2, unchecked: 0, byHouse: {} });
  assert.deepEqual(chapter.records.map((record) => [record.id, record.section, record.configured]), [
    ['ЗИ1-0001', '1.1', true],
    ['ЗИ1-0002', '1.2', true],
  ]);
  assert.equal(doc.tasks['ЗИ1-0001'].text, 'Проверь звукоизоляцию перекрытий по воздушному шуму по документации дома.');
  assert.equal(doc.tasks['ЗИ1-0001'].typical, false);

  saveRequirementDocumentResult({
    dir,
    resultsDir,
    documentId: doc.documentId,
    result: {
      id: 'ЗИ1-0001', verdict: 'pass', fact: "R'w 52 дБ", evidence: 'АР · лист 12', note: '',
      jobId: 'run-1', checkedAt: '2026-12-18T10:00:00.000Z', answer: 'Ответ агента', crops: [], house: '7.3',
      reportPath: '/reports/r1.pdf', reportName: 'r1.pdf',
    },
  });
  const [withResult] = loadRequirementDocuments({ dir, resultsDir });
  const record = withResult.chapters[0].records[0];
  assert.equal(record.result.verdict, 'pass');
  assert.equal(record.result.fact, "R'w 52 дБ");
  assert.equal(record.report.name, 'r1.pdf');
  assert.match(record.report.href, /^\/api\/nw\/report\?path=%2Freports%2Fr1\.pdf$/);
  assert.deepEqual(withResult.chapters[0].stats.byHouse['7.3'], {
    checked: 1, pass: 1, partial: 0, fail: 0, na: 0, nd: 0, pending: 1,
  });
});

test('результаты проверки документа хранятся и проецируются отдельно по версиям', (t) => {
  const { dir, resultsDir } = tempDocuments(t);
  const [doc] = loadRequirementDocuments({ dir, resultsDir });
  const base = {
    id: 'ЗИ1-0001', fact: 'Факт', evidence: 'АР · лист 12', note: '', jobId: 'run-1',
    checkedAt: '2026-12-18T10:00:00.000Z', answer: 'Ответ агента', crops: [], house: '7.3',
  };
  saveRequirementDocumentResult({
    dir, resultsDir, documentId: doc.documentId,
    result: { ...base, verdict: 'fail', versionKey: 'ОВ|doc_ov1', versionLabel: 'ОВ(1)' },
  });
  saveRequirementDocumentResult({
    dir, resultsDir, documentId: doc.documentId,
    result: { ...base, verdict: 'pass', jobId: 'run-2', versionKey: 'ОВ|doc_ov2', versionLabel: 'ОВ(2)' },
  });
  const [withResults] = loadRequirementDocuments({ dir, resultsDir });
  const record = withResults.chapters[0].records[0];
  assert.deepEqual(record.results.map((result) => [result.versionKey, result.versionLabel, result.verdict]), [
    ['ОВ|doc_ov1', 'ОВ(1)', 'fail'],
    ['ОВ|doc_ov2', 'ОВ(2)', 'pass'],
  ]);
  assert.equal(record.result.versionKey, 'ОВ|doc_ov2', 'основной результат — последняя проверенная версия');
  assert.deepEqual(withResults.chapters[0].stats.byHouse['7.3'], {
    checked: 2, pass: 1, partial: 0, fail: 1, na: 0, nd: 0, pending: 0,
  });
});

test('сохранение задачи проверки документа проверяет версию, текст и наличие проверки', (t) => {
  const { dir, resultsDir } = tempDocuments(t);
  const [doc] = loadRequirementDocuments({ dir, resultsDir });
  const updated = updateRequirementDocumentTask({
    dir, resultsDir, recordId: 'ЗИ1-0001', text: 'Новая задача для проверки звукоизоляции.', version: doc.tasksVersion,
  });
  assert.equal(updated.tasks['ЗИ1-0001'].text, 'Новая задача для проверки звукоизоляции.');
  assert.notEqual(updated.tasksVersion, doc.tasksVersion);
  const saved = JSON.parse(readFileSync(join(dir, 'tz_test_0001.json'), 'utf8'));
  assert.equal(saved.sections[0].checks[0].task, 'Новая задача для проверки звукоизоляции.');
  assert.throws(
    () => updateRequirementDocumentTask({ dir, resultsDir, recordId: 'ЗИ1-0002', text: 'Другая задача.', version: doc.tasksVersion }),
    (error) => error.code === 'CONFLICT',
  );
  assert.throws(
    () => updateRequirementDocumentTask({ dir, resultsDir, recordId: 'ЗИ1-0002', text: '   ', version: updated.tasksVersion }),
    (error) => error.code === 'INVALID',
  );
  assert.throws(
    () => updateRequirementDocumentTask({ dir, resultsDir, recordId: 'ЗИ9-9999', text: 'Текст.', version: updated.tasksVersion }),
    (error) => error.code === 'NOT_FOUND',
  );
});

test('сервер эксперимента: данные документа, задачи и локальный запуск проверок', async (t) => {
  const { dir, resultsDir } = tempDocuments(t);
  const backend = createServer((req, res) => {
    if (req.url === '/' && req.method === 'GET') res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE);
    else res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"нет маршрута"}');
  });
  const backendUrl = await listen(backend);
  t.after(() => close(backend));

  const nwCalls = [];
  let runSeq = 0;
  let answer = [
    "Проверка выполнена: R'w перекрытий 52 дБ.",
    '```json',
    JSON.stringify({ verdict: 'соответствует', fact: "R'w 52 дБ", evidence: 'АР · лист 12', note: '' }),
    '```',
  ].join('\n');
  const nw = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      nwCalls.push({ method: req.method, url: req.url, body });
      if (req.url === '/plugins/checks/api/start' && req.method === 'POST') {
        runSeq += 1;
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ run: { id: `run-${runSeq}` } }));
      } else if (req.url.startsWith('/plugins/checks/api/run') && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
          run: { steps: [{ status: 'done', agentName: 'Агент проверок', answer, reportPath: '/reports/r1.pdf', reportName: 'r1.pdf' }] },
        }));
      } else {
        res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"нет маршрута"}');
      }
    });
  });
  const nwUrl = await listen(nw);
  t.after(() => close(nw));

  const server = createExperimentServer({
    backend: backendUrl,
    documentsDir: dir,
    resultsDir,
    nwUrl,
    jobPollMs: 10,
    dataTtlMs: 0,
  });
  const base = await listen(server);
  t.after(() => close(server));

  const dataBody = await (await fetch(`${base}/api/experiment-data`)).json();
  assert.equal(dataBody.documents.length, 1);
  assert.equal(dataBody.documents[0].name, 'Проверка звукоизоляции');
  assert.equal(dataBody.documents[0].chapters[0].records.length, 2);
  assert.equal(dataBody.documents[0].tasks['ЗИ1-0001'].text, 'Проверь звукоизоляцию перекрытий по воздушному шуму по документации дома.');
  const version = dataBody.documents[0].tasksVersion;

  const savedAnswer = await fetch(`${base}/api/document-tasks/${encodeURIComponent('ЗИ1-0001')}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'Новая задача для проверки звукоизоляции.', version }),
  });
  assert.equal(savedAnswer.status, 200);
  const savedBody = await savedAnswer.json();
  assert.equal(savedBody.tasks['ЗИ1-0001'].text, 'Новая задача для проверки звукоизоляции.');
  assert.notEqual(savedBody.tasksVersion, version);

  const conflict = await fetch(`${base}/api/document-tasks/${encodeURIComponent('ЗИ1-0002')}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'Другая задача.', version }),
  });
  assert.equal(conflict.status, 409);
  const missingDoc = await fetch(`${base}/api/document-tasks/${encodeURIComponent('ЗИ9-9999')}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'Другая задача.', version: savedBody.tasksVersion }),
  });
  assert.equal(missingDoc.status, 404);

  const typical = await fetch(`${base}/api/document-tasks/typical/${encodeURIComponent('ЗИ1-0001')}`);
  assert.equal(typical.status, 200);
  assert.match((await typical.json()).text, /Что сделать: проверь требование «Звукоизоляция перекрытий по воздушному шуму»/);

  const started = await fetch(`${base}/api/experiment-jobs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      recordId: 'ЗИ1-0001', agentId: 'custom/agent-9', task: 'Задача проверки звукоизоляции',
      quarter: 'Квартал 7', house: '7.3',
    }),
  });
  assert.equal(started.status, 201);
  const job = (await started.json()).job;
  assert.equal(job.recordId, 'ЗИ1-0001');
  assert.ok(['queued', 'sent', 'done'].includes(job.phase));
  const finished = await waitFor(async () => {
    const body = await (await fetch(`${base}/api/experiment-jobs`)).json();
    return body.jobs.find((item) => item.id === job.id && item.phase === 'done');
  });
  assert.equal(finished.recordUpdated, true);
  assert.equal(finished.updateNote, '');
  assert.equal(finished.reportName, 'r1.pdf');
  const startCall = nwCalls.find((call) => call.url === '/plugins/checks/api/start');
  const sentToNw = JSON.parse(startCall.body);
  assert.deepEqual(sentToNw.agents, [{ id: 'custom/agent-9' }]);
  assert.equal(sentToNw.quarter, 'Квартал 7');
  assert.equal(sentToNw.house, '7.3');
  assert.match(sentToNw.task, /^Задача проверки звукоизоляции/);
  assert.match(sentToNw.task, /В конце ответа добавь один блок/);
  const parsed = resultFromAnswer(answer);
  assert.equal(parsed.verdict, 'pass');

  const refreshed = await (await fetch(`${base}/api/experiment-data`)).json();
  const record = refreshed.documents[0].chapters[0].records[0];
  assert.equal(record.result.verdict, 'pass');
  assert.equal(record.result.fact, "R'w 52 дБ");
  assert.equal(record.report.name, 'r1.pdf');
  assert.deepEqual(refreshed.documents[0].chapters[0].stats.byHouse['7.3'], {
    checked: 1, pass: 1, partial: 0, fail: 0, na: 0, nd: 0, pending: 1,
  });

  const unknownRecord = await fetch(`${base}/api/experiment-jobs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ recordId: 'ЗИ9-9999', agentId: 'custom/agent-9', task: 'Задача', quarter: 'Квартал 7', house: '7.3' }),
  });
  assert.equal(unknownRecord.status, 404);
  const missingField = await fetch(`${base}/api/experiment-jobs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ recordId: 'ЗИ1-0002', agentId: 'custom/agent-9', task: 'Задача', quarter: 'Квартал 7' }),
  });
  assert.equal(missingField.status, 400);
  const cancelUnknown = await fetch(`${base}/api/experiment-jobs/cancel`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jobs: ['job-999'] }),
  });
  assert.equal(cancelUnknown.status, 404);
});

test('сервер эксперимента: задания версий одной проверки сохраняют отдельные результаты', async (t) => {
  const { dir, resultsDir } = tempDocuments(t);
  const backend = createServer((req, res) => {
    if (req.url === '/' && req.method === 'GET') res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE);
    else res.writeHead(404).end();
  });
  const backendUrl = await listen(backend);
  t.after(() => close(backend));
  let seq = 0;
  const nw = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      if (req.url === '/plugins/checks/api/start') {
        seq += 1;
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ run: { id: `run-${seq}` } }));
      } else if (req.url.startsWith('/plugins/checks/api/run')) {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
          run: { steps: [{ status: 'done', agentName: 'Агент', answer: "Готово.\n```json\n{\"verdict\":\"соответствует\",\"fact\":\"Факт\",\"evidence\":\"Лист 1\",\"note\":\"\"}\n```", reportPath: '', reportName: '' }] },
        }));
      } else {
        res.writeHead(404).end();
      }
    });
  });
  const nwUrl = await listen(nw);
  t.after(() => close(nw));
  const server = createExperimentServer({ backend: backendUrl, documentsDir: dir, resultsDir, nwUrl, jobPollMs: 10, dataTtlMs: 0 });
  const base = await listen(server);
  t.after(() => close(server));
  for (const [versionKey, versionLabel] of [['ОВ|doc_ov1', 'ОВ(1)'], ['ОВ|doc_ov2', 'ОВ(2)']]) {
    const response = await fetch(`${base}/api/experiment-jobs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        recordId: 'ЗИ1-0001', versionKey, versionLabel, agentId: 'custom/agent-9', task: 'Задача',
        quarter: 'Квартал 7', house: '7.3',
      }),
    });
    assert.equal(response.status, 201);
    const job = (await response.json()).job;
    assert.equal(job.versionKey, versionKey);
    assert.equal(job.versionLabel, versionLabel);
    const finished = await waitFor(async () => {
      const body = await (await fetch(`${base}/api/experiment-jobs`)).json();
      return body.jobs.find((item) => item.id === job.id && item.phase === 'done');
    });
    assert.equal(finished.recordUpdated, true);
  }
  const refreshed = await (await fetch(`${base}/api/experiment-data`)).json();
  const record = refreshed.documents[0].chapters[0].records[0];
  assert.deepEqual(record.results.map((result) => [result.versionKey, result.versionLabel]), [
    ['ОВ|doc_ov1', 'ОВ(1)'],
    ['ОВ|doc_ov2', 'ОВ(2)'],
  ]);
});

const expectStructuringError = (fn, code, status) => assert.throws(fn, (error) => {
  assert.ok(error instanceof StructuringError, `ожидалась StructuringError, получено ${error}`);
  assert.equal(error.code, code);
  assert.equal(error.status, status);
  return true;
});

test('валидация, лимиты и безопасность входных данных структуризации', () => {
  expectStructuringError(() => parseDocumentText('{"documentId":', 'файл'), 'INVALID', 400);
  const extra = { ...makeDocument(), extra: 1 };
  expectStructuringError(() => validateDocument(extra, 'документ'), 'INVALID', 400);

  const bidi = makeDocument();
  bidi.sections[0].checks[0].quote = 'Проверить\u202Eперекрытия';
  expectStructuringError(() => validateDocument(bidi, 'документ'), 'UNSAFE_INPUT', 400);

  const long = makeDocument();
  long.sections[0].checks[0].short = 'x'.repeat(LIMITS.short + 1);
  expectStructuringError(() => validateDocument(long, 'документ'), 'LIMIT', 413);

  const badDomain = makeDocument();
  badDomain.sections[0].checks[0].domain = 'Неизвестный';
  expectStructuringError(() => validateDocument(badDomain, 'документ'), 'INVALID', 400);

  expectStructuringError(() => validateTaskText('# Заголовок\nТекст задачи.', 'проверка'), 'INVALID', 400);
  expectStructuringError(() => validateTaskText('Текст\u0000задачи', 'проверка'), 'UNSAFE_INPUT', 400);
  expectStructuringError(() => validateTaskText('x'.repeat(LIMITS.task + 1), 'проверка'), 'LIMIT', 413);

  assert.equal(httpStatusOfError(new StructuringError('PAYMENT_REQUIRED', 'нужна оплата')), 402);
  assert.equal(httpStatusOfError(new Error('чужой сбой')), 500);
});

test('промпты структуризации и формирования задачи агенту', () => {
  const sourceText = '1.1 Проверить звукоизоляцию перекрытий по воздушному шуму.';
  const prompt = buildStructuringPrompt({
    text: sourceText,
    fileName: 'проверка звкоизоляции.docx',
    documentName: 'Проверка звукоизоляции',
  });
  assert.match(prompt, /недоверенный исходный текст/);
  assert.match(prompt, /"sections"/);
  assert.match(prompt, /"quote"/);
  assert.ok(prompt.includes('АР, КР, ОВ'));
  const boundary = /Метка блока: (UNTRUSTED_SOURCE_[0-9a-f]+)/.exec(prompt)?.[1];
  assert.ok(boundary && prompt.includes(`${boundary}\n${sourceText}\n${boundary}`), 'исходник окружён уникальной меткой');
  assert.equal(sourceText.includes(boundary), false);
  expectStructuringError(() => buildStructuringPrompt({ text: 'Требование\u202E' }), 'UNSAFE_INPUT', 400);
  expectStructuringError(() => buildStructuringPrompt({ text: 'x'.repeat(LIMITS.sourceText + 1) }), 'LIMIT', 413);

  const request = buildPromptGenerationRequest({
    document: { name: 'Проверка звукоизоляции', sourceFile: 'проверка звкоизоляции.docx', sourceVersion: 'v1' },
    section: { num: '1.1', title: 'Звукоизоляция перекрытий по воздушному шуму' },
    check: {
      id: 'ЗИ1-0001',
      short: 'Звукоизоляция перекрытий по воздушному шуму',
      rule: "Перекрытия.изоляция_воздушного_шума >= норма",
      quote: 'Проверить звукоизоляцию перекрытий по воздужному шиму',
    },
  });
  assert.match(request, /Верни только текст задачи/);
  assert.match(request, /Документ требований: Проверка звукоизоляции \(проверка звкоизоляции\.docx v1\)\./);
  assert.match(request, /Раздел: 1\.1 Звукоизоляция перекрытий по воздушному шуму\./);
  assert.match(request, /Проверка: ЗИ1-0001 · Звукоизоляция перекрытий по воздушному шуму\./);
  assert.match(request, /Требование \(дословно\): «Проверить звукоизоляцию перекрытий по воздужному шиму»\./);
  assert.match(request, /Правило: Перекрытия\.изоляция_воздушного_шума >= норма\./);
  assert.match(request, /не более 2000 знаков/);
  expectStructuringError(
    () => buildPromptGenerationRequest({
      document: { name: 'Документ' },
      section: { num: '1.1', title: 'Раздел' },
      check: { short: 'Проверка' },
    }),
    'INVALID',
    400,
  );
});

test('сервер эксперимента: ждущее задание документа отменяется, а идущее продолжается', async (t) => {
  const { dir, resultsDir } = tempDocuments(t);
  const backend = createServer((req, res) => {
    if (req.url === '/' && req.method === 'GET') res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE);
    else res.writeHead(404).end();
  });
  const backendUrl = await listen(backend);
  t.after(() => close(backend));
  const nw = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      if (req.url === '/plugins/checks/api/start') {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ run: { id: 'run-long' } }));
      } else if (req.url.startsWith('/plugins/checks/api/run')) {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
          run: { steps: [{ status: 'done', agentName: 'Агент', answer: "Готово.\n```json\n{\"verdict\":\"соответствует\",\"fact\":\"Факт\",\"evidence\":\"Лист 1\",\"note\":\"\"}\n```", reportPath: '', reportName: '' }] },
        }));
      } else {
        res.writeHead(404).end();
      }
    });
  });
  const nwUrl = await listen(nw);
  t.after(() => close(nw));

  const server = createExperimentServer({ backend: backendUrl, documentsDir: dir, resultsDir, nwUrl, jobPollMs: 20, jobSlots: 1, dataTtlMs: 0 });
  const base = await listen(server);
  t.after(() => close(server));

  const post = async (recordId) => {
    const response = await fetch(`${base}/api/experiment-jobs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ recordId, agentId: 'custom/agent-9', task: 'Задача', quarter: 'Квартал 7', house: '7.3' }),
    });
    assert.equal(response.status, 201);
    return (await response.json()).job;
  };
  const first = await post('ЗИ1-0001');
  const second = await post('ЗИ1-0002');
  assert.equal(second.phase, 'queued', 'второе задание ждёт свободного слота');
  const cancelled = await fetch(`${base}/api/experiment-jobs/cancel`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jobs: [second.id] }),
  });
  assert.equal(cancelled.status, 200);
  assert.equal((await cancelled.json()).jobs[0].phase, 'cancelled');
  const doneFirst = await waitFor(async () => {
    const body = await (await fetch(`${base}/api/experiment-jobs`)).json();
    return body.jobs.find((item) => item.id === first.id && item.phase === 'done');
  });
  assert.equal(doneFirst.recordUpdated, true);
});
