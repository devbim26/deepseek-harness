// Системная проверка актуальности норм: свёртка ответа сервиса standards.dev-bim.com, список
// загруженных PDF дома, очередь /process → /result и маршруты /api/standards/* сервера эксперимента.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createExperimentServer } from '../serve.mjs';
import { STANDARDS_LIMITS, parseStandardsTextResult, summarizeStandards } from '../standards.mjs';

const DATA = { revision: { n: 5 }, defaultPart: 'R3-1', houses: [], chapters: [] };
const PAGE = `<!DOCTYPE html><html><head><meta name="page-built-at" content="2026-12-18T10:00:00.000Z"></head><body><script>const DATA = ${JSON.stringify(DATA)};</script></body></html>`;

const TREE = {
  tz: {
    name: 'ТЗ по жилым домам',
    versions: [{ n: 5, file: 'tz.pdf', version: 'v1', documentId: 'tz_doc', pages: 10, date: '25.11.2026', uploadedAt: '25.11.2026 15:25' }],
  },
  quarters: [{
    name: 'Квартал 7',
    houses: [{
      name: '7.3',
      sections: [
        { code: 'АР', files: [
          { file: 'a.pdf', version: 1, label: 'v1', documentId: 'doc_a', sheets: 3, uploadedAt: '18.12.2026 10:00' },
          { file: 'b.pdf', version: 2, label: 'v2', documentId: 'doc_b', sheets: 4, uploadedAt: '18.12.2026 11:00' },
        ] },
        { code: 'ОВ', files: [{ file: 'missing.pdf', version: 1, label: 'v1', documentId: 'doc_ov' }] },
      ],
    }],
  }],
};

const STANDARDS_RESULT = {
  task_id: 'task-1', status: 'completed', total_standards: 6,
  standards: [
    { code: 'СН 2.04.01-2020', name: 'Защита от шума', status: 'active', is_active: true, page: 1 },
    { code: 'СН 2.04.01-2020', name: 'Защита от шума', status: 'active', is_active: true, page: 2 },
    { code: 'ТКП 45-2.04-153-2009', name: 'Шум и вибрация', status: 'inactive', is_active: false, replacement_code: 'СН 2.04.01-2020', replacement_final: 'СН 2.04.01-2020', page: 3 },
    { code: 'ГОСТ 12345-2001', name: null, status: 'not_found', is_active: false, page: 4 },
  ],
};

const listen = (server) => new Promise((resolvePromise) => server.listen(0, '127.0.0.1', () => resolvePromise(`http://127.0.0.1:${server.address().port}`)));
const close = (server) => new Promise((resolvePromise) => server.close(resolvePromise));
const settle = (ms = 20) => new Promise((resolvePromise) => { setTimeout(resolvePromise, ms); });
const waitFor = async (check, timeoutMs = 3000) => {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await check();
    if (value) return value;
    await settle(10);
  }
  throw new Error('условие не выполнилось вовремя');
};

test('summarizeStandards сводит повторы по коду, страницы и статусы', () => {
  const summary = summarizeStandards(STANDARDS_RESULT);
  assert.equal(summary.mentions, 6);
  assert.equal(summary.total, 3);
  assert.deepEqual(summary.counts, { active: 1, inactive: 1, notFound: 1 });
  const sn = summary.standards.find((item) => item.code === 'СН 2.04.01-2020');
  assert.deepEqual(sn.pages, [1, 2]);
  assert.equal(sn.status, 'active');
  assert.equal(sn.is_active, true);
  const tkp = summary.standards.find((item) => item.code === 'ТКП 45-2.04-153-2009');
  assert.equal(tkp.status, 'inactive');
  assert.equal(tkp.replacement_final, 'СН 2.04.01-2020');
  const gost = summary.standards.find((item) => item.code === 'ГОСТ 12345-2001');
  assert.equal(gost.status, 'not_found');
  assert.equal(gost.name, '');
  assert.deepEqual(Object.keys(summary), ['mentions', 'total', 'standards', 'counts']);
});

test('parseStandardsTextResult: Markdown сервиса, пробелы в кодах, замены и страницы текста', () => {
  const markdown = [
    'Проверено стандартов: **4**.',
    '',
    '❌ **Недействующие:**',
    '- `СНИП 2.03.01-84` «Бетонные и железобетонные конструкции» — Отменён · отменён 16.11.2020 · заменён на `СП 5.03.01-2020` (через `СНБ 5.03.01-02`) · блок: 5.03',
    '',
    '❓ **Не найдены в базе:**',
    '- `СН 3.02.01- 2019`',
    '- `ГОСТ 1016-96`',
    '',
    '✅ **Действующие:**',
    '- `СН 3.02.01-2019` «Жилые здания» — Действует',
    '- `СН 2.04.01-2020` «Защита от шума» — Действует · введён 04.01.2021',
  ].join('\n');
  const text = `СН 3.02.01-2019 и СНИП 2.03.01-84\fСН 2.04.01-2020 и СН\n2.04.01-2020\f`;
  const parsed = parseStandardsTextResult(markdown, text);
  assert.equal(parsed.standards.length, 4);
  const sn301 = parsed.standards.find((item) => item.code === 'СН 3.02.01-2019');
  assert.equal(sn301.status, 'active', 'дубль с пробелом в коде сведён к действующей норме');
  assert.equal(sn301.name, 'Жилые здания');
  assert.deepEqual(sn301.pages, [1]);
  const snip = parsed.standards.find((item) => item.code === 'СНИП 2.03.01-84');
  assert.equal(snip.status, 'inactive');
  assert.equal(snip.replacement_code, 'СНБ 5.03.01-02');
  assert.equal(snip.replacement_final, 'СП 5.03.01-2020');
  assert.deepEqual(snip.pages, [1]);
  const sn204 = parsed.standards.find((item) => item.code === 'СН 2.04.01-2020');
  assert.equal(sn204.status, 'active');
  assert.deepEqual(sn204.pages, [2]);
  const gost = parsed.standards.find((item) => item.code === 'ГОСТ 1016-96');
  assert.equal(gost.status, 'not_found');
  assert.deepEqual(gost.pages, []);
  assert.equal(parsed.total_standards, 4, 'упоминания посчитаны по тексту документа');
  const summary = summarizeStandards(parsed);
  assert.deepEqual(summary.counts, { active: 2, inactive: 1, notFound: 1 });
  assert.equal(summary.total, 4);
  assert.equal(summary.mentions, 4);
  assert.deepEqual(summary.standards.find((item) => item.code === 'СН 2.04.01-2020').pages, [2]);
});

test('системная проверка: список PDF дома, запуск /process, опрос и сохранённые статусы', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-standards-'));
  const drawingsDir = join(dir, 'drawings');
  const tzDir = join(dir, 'TZ');
  mkdirSync(drawingsDir);
  mkdirSync(tzDir);
  writeFileSync(join(drawingsDir, 'a.pdf'), '%PDF-1.4 a');
  writeFileSync(join(drawingsDir, 'b.pdf'), '%PDF-1.4 b');
  writeFileSync(join(tzDir, 'tz.pdf'), '%PDF-1.4 tz');
  writeFileSync(join(tzDir, 'tz_full_text.txt'), 'СНИП 2.03.13-88\fСН 2.04.01-2020 и СН 2.04.01-2020');
  const resultsPath = join(dir, 'standards-checks.json');
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const backend = createServer((req, res) => {
    if (req.url === '/') res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE);
    else if (req.url === '/api/uploads') res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ tree: TREE }));
    else res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"нет маршрута"}');
  });
  const backendUrl = await listen(backend);
  t.after(() => close(backend));

  const calls = [];
  let pollCount = 0;
  const standardsFetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const headers = init.headers ?? {};
    const file = init.body instanceof FormData ? init.body.get('file') : null;
    calls.push({ path: url.pathname, method: init.method ?? 'GET', authorization: headers.authorization, fileName: file?.name ?? '' });
    if (url.pathname === '/process' && init.method === 'POST') {
      if (file?.name === 'tz.pdf') {
        return new Response('<html><head><title>413 Payload Too Large</title></head><body>cloudflare</body></html>', { status: 413, headers: { 'content-type': 'text/html' } });
      }
      const taskId = file?.name === 'b.pdf' ? 'task-fail' : 'task-1';
      return new Response(JSON.stringify({ task_id: taskId, status: 'processing' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.pathname === '/v1/chat/completions' && init.method === 'POST') {
      const body = JSON.parse(init.body);
      assert.equal(body.model, 'pdf-standards-parser');
      assert.match(body.messages[0].content, /СНИП 2\.03\.13-88/);
      const content = [
        'Проверено стандартов: **2**.',
        '',
        '❌ **Недействующие:**',
        '- `СНИП 2.03.13-88` «Полы» — Отменён · заменён на `СП 5.03.01-2020`',
        '',
        '✅ **Действующие:**',
        '- `СН 2.04.01-2020` «Защита от шума» — Действует',
      ].join('\n');
      return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.pathname === '/result/task-1') {
      pollCount += 1;
      if (pollCount === 1) {
        return new Response(JSON.stringify({ task_id: 'task-1', status: 'processing', current_page: 1, total_pages: 2, found_so_far: 1 }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify(STANDARDS_RESULT), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.pathname === '/result/task-fail') {
      return new Response(JSON.stringify({ task_id: 'task-fail', status: 'failed', error: 'не удалось разобрать PDF' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ detail: 'нет маршрута' }), { status: 404, headers: { 'content-type': 'application/json' } });
  };

  const server = createExperimentServer({
    backend: backendUrl,
    standardsUrl: 'https://standards.test',
    standardsApiKey: 'secret-key',
    drawingsDir,
    tzDir,
    standardsResultsPath: resultsPath,
    standardsFetch,
    standardsPollMs: 10,
    standardsJobSlots: 1,
    dataTtlMs: 0,
  });
  const base = await listen(server);
  t.after(() => close(server));

  const stateAnswer = await fetch(`${base}/api/standards/state?quarter=${encodeURIComponent('Квартал 7')}&house=7.3`);
  assert.equal(stateAnswer.status, 200);
  const state = await stateAnswer.json();
  assert.deepEqual(state.documents.map((doc) => [doc.group, doc.file, doc.available]), [
    ['ТЗ', 'tz.pdf', true],
    ['АР', 'a.pdf', true],
    ['АР', 'b.pdf', true],
    ['ОВ', 'missing.pdf', false],
  ]);
  assert.deepEqual(state.documents[0].versionLabel, 'ревизия 5');
  assert.deepEqual(state.jobs, []);
  assert.deepEqual(state.results, []);
  const keyA = state.documents.find((doc) => doc.file === 'a.pdf').key;
  const keyB = state.documents.find((doc) => doc.file === 'b.pdf').key;
  const keyMissing = state.documents.find((doc) => doc.file === 'missing.pdf').key;

  const started = await fetch(`${base}/api/standards/run`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ quarter: 'Квартал 7', house: '7.3', documents: [keyA] }),
  });
  assert.equal(started.status, 201);
  const startedBody = await started.json();
  assert.equal(startedBody.jobs.length, 1);
  assert.equal(startedBody.jobs[0].key, keyA);
  assert.ok(['queued', 'sent', 'running'].includes(startedBody.jobs[0].phase));

  const finished = await waitFor(async () => {
    const body = await (await fetch(`${base}/api/standards/state?quarter=${encodeURIComponent('Квартал 7')}&house=7.3`)).json();
    return body.results.find((item) => item.key === keyA);
  });
  assert.equal(finished.status, 'done');
  assert.equal(finished.total, 3);
  assert.equal(finished.mentions, 6);
  assert.deepEqual(finished.counts, { active: 1, inactive: 1, notFound: 1 });
  assert.deepEqual(finished.standards.map((item) => [item.code, item.status, item.pages]), [
    ['ГОСТ 12345-2001', 'not_found', [4]],
    ['СН 2.04.01-2020', 'active', [1, 2]],
    ['ТКП 45-2.04-153-2009', 'inactive', [3]],
  ]);
  assert.equal(calls.find((call) => call.path === '/process').authorization, 'Bearer secret-key');
  assert.equal(calls.find((call) => call.path === '/process').fileName, 'a.pdf');
  assert.ok(calls.find((call) => call.path === '/process').method === 'POST');
  const after = await (await fetch(`${base}/api/standards/state?quarter=${encodeURIComponent('Квартал 7')}&house=7.3`)).json();
  assert.deepEqual(after.jobs, []);
  const stored = JSON.parse(readFileSync(resultsPath, 'utf8'));
  assert.equal(stored.version, 1);
  assert.equal(stored.results.length, 1);
  assert.equal(stored.results[0].key, keyA);

  const failedStart = await fetch(`${base}/api/standards/run`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ quarter: 'Квартал 7', house: '7.3', documents: [keyB] }),
  });
  assert.equal(failedStart.status, 201);
  const failedResult = await waitFor(async () => {
    const body = await (await fetch(`${base}/api/standards/state?quarter=${encodeURIComponent('Квартал 7')}&house=7.3`)).json();
    return body.results.find((item) => item.key === keyB);
  });
  assert.equal(failedResult.status, 'failed');
  assert.match(failedResult.error, /не удалось разобрать PDF/);

  const keyTz = state.documents.find((doc) => doc.file === 'tz.pdf').key;
  const tzStarted = await fetch(`${base}/api/standards/run`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ quarter: 'Квартал 7', house: '7.3', documents: [keyTz] }),
  });
  assert.equal(tzStarted.status, 201);
  const tzResult = await waitFor(async () => {
    const body = await (await fetch(`${base}/api/standards/state?quarter=${encodeURIComponent('Квартал 7')}&house=7.3`)).json();
    return body.results.find((item) => item.key === keyTz);
  });
  assert.equal(tzResult.status, 'done', 'после 413 PDF проверяется по локальному тексту');
  assert.equal(tzResult.total, 2);
  assert.equal(tzResult.mentions, 3, 'упоминания посчитаны по тексту');
  assert.deepEqual(tzResult.counts, { active: 1, inactive: 1, notFound: 0 });
  assert.deepEqual(tzResult.standards.find((item) => item.code === 'СНИП 2.03.13-88'), {
    code: 'СНИП 2.03.13-88', name: 'Полы', status: 'inactive', is_active: false,
    replacement_code: 'СП 5.03.01-2020', replacement_final: 'СП 5.03.01-2020', type_group: '', pages: [1],
  });
  assert.deepEqual(tzResult.standards.find((item) => item.code === 'СН 2.04.01-2020').pages, [2]);
  const chatCall = calls.find((call) => call.path === '/v1/chat/completions');
  assert.ok(chatCall, 'вызван текстовый маршрут проверки норм');
  assert.equal(chatCall.authorization, 'Bearer secret-key');

  const unavailable = await fetch(`${base}/api/standards/run`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ quarter: 'Квартал 7', house: '7.3', documents: [keyMissing] }),
  });
  assert.equal(unavailable.status, 400);
  assert.match((await unavailable.json()).error, /не найден локально в NW_documents_raw/);

  const unknown = await fetch(`${base}/api/standards/run`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ quarter: 'Квартал 7', house: '7.3', documents: ['АР|doc_x|1'] }),
  });
  assert.equal(unknown.status, 404);

  const badBody = await fetch(`${base}/api/standards/run`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ quarter: 'Квартал 7', house: '7.3', documents: [] }),
  });
  assert.equal(badBody.status, 400);
  const missingHouse = await fetch(`${base}/api/standards/state?quarter=${encodeURIComponent('Квартал 7')}&house=9.9`);
  assert.equal(missingHouse.status, 404);
  const noParams = await fetch(`${base}/api/standards/state`);
  assert.equal(noParams.status, 400);
  const wrongMethod = await fetch(`${base}/api/standards/state?quarter=Квартал%207&house=7.3`, { method: 'POST' });
  assert.equal(wrongMethod.status, 405);
  assert.equal(STANDARDS_LIMITS.documents, 64);
});
