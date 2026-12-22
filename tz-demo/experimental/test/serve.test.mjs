// Сервер экспериментального интерфейса: извлечение DATA из живой страницы, отдача страниц,
// прокси API и PDF на живое демо без передачи Origin/Cookie и понятные отказы при недоступном демо.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createExperimentServer, extractStructuredData } from '../serve.mjs';

const DATA = {
  revision: { n: 5, name: 'ТЗ по жилым домам', date: '06.08.2026' },
  defaultPart: 'R3-1',
  houses: [{ quarter: 'Квартал 7', short: '7', house: '7.3', materials: {} }],
  chapters: [{ part: { id: 'R3-1' }, outline: { key: 'R3-1', num: 'Глава 1', title: 'Архитектурные решения', children: [] }, records: [], counts: {}, stats: {} }],
};
const PAGE = `<!DOCTYPE html><html><head><meta name="page-built-at" content="2026-12-17T16:44:02.671Z"></head><body><script>const DATA = ${JSON.stringify(DATA)};\n(() => {})();</script></body></html>`;

const listen = (server) => new Promise((resolvePromise) => server.listen(0, '127.0.0.1', () => resolvePromise(`http://127.0.0.1:${server.address().port}`)));

// Запрос с произвольными заголовками: fetch не даёт выставить Origin так же предсказуемо, как http.request.
function rawRequest(url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolvePromise, reject) => {
    const target = new URL(url);
    const req = httpRequest({ hostname: target.hostname, port: target.port, path: `${target.pathname}${target.search}`, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolvePromise({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

test('extractStructuredData: строки с фигурными скобками и экранированием не ломают разбор', () => {
  const html = `<script>const DATA = ${JSON.stringify({ ...DATA, note: 'строка }; и {скобка}' })};\n(() => {})();</script>`;
  const parsed = extractStructuredData(html);
  assert.equal(parsed.revision.n, 5);
  assert.equal(parsed.note, 'строка }; и {скобка}');
});

test('extractStructuredData: страница без DATA и битый JSON — ошибки с причиной', () => {
  assert.throws(() => extractStructuredData('<html></html>'), /нет встроенного объекта DATA/);
  assert.throws(() => extractStructuredData('<script>const DATA = {"chapters": [};</script>'), /не закрывается|не разбирается/);
  assert.throws(() => extractStructuredData('<script>const DATA = {"revision":5};</script>'), /нет массива chapters/);
});

test('сервер: страницы эксперимента, данные живой страницы, прокси API и PDF', async (t) => {
  const backendSeen = [];
  const backend = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      backendSeen.push({ method: req.method, url: req.url, headers: req.headers, body });
      if (req.url === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE);
      } else if (req.url === '/api/echo') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ method: req.method, url: req.url, body, headers: req.headers }));
      } else if (req.url === '/runs/test.pdf') {
        res.writeHead(200, { 'content-type': 'application/pdf' }).end(Buffer.from('%PDF-1.4 test'));
      } else {
        res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' }).end('{"error":"нет маршрута"}');
      }
    });
  });
  const backendUrl = await listen(backend);
  t.after(() => new Promise((resolvePromise) => backend.close(resolvePromise)));

  const server = createExperimentServer({ backend: backendUrl, dataTtlMs: 0 });
  const base = await listen(server);
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));

  const index = await fetch(`${base}/`);
  assert.equal(index.status, 200);
  const indexHtml = await index.text();
  assert.match(indexHtml, /data-zcode-design/);
  assert.match(indexHtml, /Проверки/);
  assert.equal((await fetch(`${base}/reports.html`)).status, 200);
  assert.equal((await fetch(`${base}/uploads.html`)).status, 200);
  assert.equal((await fetch(`${base}/serve.mjs`)).status, 404, 'исходники сервера не раздаются');

  const iconSvg = await fetch(`${base}/favicon.svg`);
  assert.equal(iconSvg.status, 200);
  assert.equal(iconSvg.headers.get('content-type'), 'image/svg+xml');
  assert.match(await iconSvg.text(), /aria-label="NW"/, 'SVG-эмблема NW');
  const iconIco = await fetch(`${base}/favicon.ico`);
  assert.equal(iconIco.status, 200);
  assert.equal(iconIco.headers.get('content-type'), 'image/x-icon');
  assert.ok((await iconIco.arrayBuffer()).byteLength > 0, 'ICO-эмблема NW');
  const touchIcon = await fetch(`${base}/apple-touch-icon.png`);
  assert.equal(touchIcon.status, 200);
  assert.equal(touchIcon.headers.get('content-type'), 'image/png');

  const dataAnswer = await fetch(`${base}/api/experiment-data`);
  assert.equal(dataAnswer.status, 200);
  const dataBody = await dataAnswer.json();
  assert.equal(dataBody.data.revision.n, 5);
  assert.equal(dataBody.builtAt, Date.parse('2026-12-17T16:44:02.671Z'));
  assert.equal(dataBody.backend, backendUrl);

  // Прокси: POST с телом доходит до живого демо, но Origin и Cookie не передаются — петля 8766
  // принимает запрос как локальный, а не как межсайтовый.
  const proxied = await rawRequest(`${base}/api/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base, cookie: 'tz_demo_session=secret', 'x-forwarded-for': '1.2.3.4' },
    body: JSON.stringify({ recordId: 'ТЗ5-0133' }),
  });
  assert.equal(proxied.status, 200);
  const echoed = JSON.parse(proxied.body.toString('utf8'));
  assert.equal(echoed.method, 'POST');
  assert.equal(echoed.url, '/api/echo');
  assert.equal(echoed.body, '{"recordId":"ТЗ5-0133"}');
  assert.equal(echoed.headers.origin, undefined);
  assert.equal(echoed.headers.cookie, undefined);
  assert.equal(echoed.headers.host, new URL(backendUrl).host);

  const pdf = await fetch(`${base}/runs/test.pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.equal(Buffer.from(await pdf.arrayBuffer()).toString('latin1'), '%PDF-1.4 test');

  assert.equal((await fetch(`${base}/api/experiment-data`, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${base}/runs/test.pdf`, { method: 'POST' })).status, 405);
  assert.ok(backendSeen.some((entry) => entry.url === '/' && entry.method === 'GET'), 'данные страницы читаются с живого демо');
});

test('сервер: недоступное живое демо отвечает понятным 502 на данные и прокси', async (t) => {
  const dead = createServer();
  const deadUrl = await listen(dead);
  await new Promise((resolvePromise) => dead.close(resolvePromise));
  const server = createExperimentServer({ backend: deadUrl });
  const base = await listen(server);
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));

  const dataAnswer = await fetch(`${base}/api/experiment-data`);
  assert.equal(dataAnswer.status, 502);
  const dataBody = await dataAnswer.json();
  assert.match(dataBody.error, /не отвечает/);

  const proxied = await fetch(`${base}/api/agent-tasks`);
  assert.equal(proxied.status, 502);
  const proxiedBody = await proxied.json();
  assert.match(proxiedBody.error, /не отвечает/);
});

test('сервер: контекст консультанта собирается из загрузок живого демо и документа требований', async (t) => {
  const tree = {
    tz: {
      versions: [
        { n: 5, file: 'ТЗ по жилым домам. Ревизия 5 от 06.08.2026.pdf', version: 'v1', pages: 292, documentId: 'tz_20261125152506_e3d599', status: 'ready' },
        { n: 6, file: 'проверка звкоизоляции.docx', version: 'v1', pages: null, documentId: 'tz_20261218093922_9e1990', status: 'ready' },
      ],
    },
    quarters: [{
      name: 'Квартал 7', developmentId: 'dev_7',
      houses: [{
        name: '7.3', houseId: 'house_7_3', developmentId: 'dev_7',
        sections: [{ code: 'АР', files: [{ label: 'v1', file: '21.08_2025-7.3-АР.pdf', sheets: 100, documentId: 'doc_ap', status: 'ready' }] }],
      }],
    }],
  };
  const backend = createServer((req, res) => {
    if (req.url === '/') res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE);
    else if (req.url === '/api/uploads') res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ tree }));
    else res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' }).end('{"error":"нет маршрута"}');
  });
  const backendUrl = await listen(backend);
  t.after(() => new Promise((resolvePromise) => backend.close(resolvePromise)));

  let consultBody = null;
  const nw = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const json = (status, payload) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(payload)); };
      if (req.url === '/plugins/checks/api/agents' && req.method === 'GET') return json(200, { agents: [{ id: 'custom/agent-11' }] });
      if (req.url === '/plugins/checks/api/consult/start' && req.method === 'POST') {
        consultBody = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        return json(201, { runId: 'consult-1', agentName: 'Консультант по документации' });
      }
      if (req.url === '/plugins/checks/api/consult/run?id=consult-1') return json(200, { status: 'done', agentName: 'Консультант по документации', answer: 'Толщина 150 мм' });
      return json(404, { error: 'нет маршрута' });
    });
  });
  const nwUrl = await listen(nw);
  t.after(() => new Promise((resolvePromise) => nw.close(resolvePromise)));

  const server = createExperimentServer({ backend: backendUrl, nwUrl, doc6Url: 'http://127.0.0.1:1', assistantTimeoutMs: 2000 });
  const base = await listen(server);
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));

  const healthDocs = await fetch(`${base}/api/assistant/health?mode=docs`);
  assert.equal(healthDocs.status, 200);
  assert.deepEqual(await healthDocs.json(), { ok: true, mode: 'docs' });
  const healthNorm = await fetch(`${base}/api/assistant/health?mode=norm`);
  assert.equal(healthNorm.status, 503);
  assert.deepEqual(await healthNorm.json(), { ok: false, mode: 'norm' });

  const started = await fetch(`${base}/api/assistant/doc/ask`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question: 'Что загружено?', quarter: 'Квартал 7', house: '7.3', document: 'tz_20261218093922_9e1990' }),
  });
  assert.equal(started.status, 201);
  assert.deepEqual(await started.json(), { runId: 'consult-1' });
  assert.ok(consultBody, 'запрос ушёл на consult-маршрут');
  assert.match(consultBody.task, /Консультационный вопрос \(не проверка\): Что загружено\?/);
  assert.match(consultBody.task, /Объект: квартал «Квартал 7», дом «7\.3»/);
  assert.match(consultBody.task, /Загруженная проектная документация/);
  assert.match(consultBody.task, /АР: версия v1, файл «21\.08_2025-7\.3-АР\.pdf», 100 л\., documentId doc_ap/);
  assert.match(consultBody.task, /проверка звкоизоляции\.docx/);
  assert.match(consultBody.task, /Активный документ требований в интерфейсе/);
  assert.doesNotMatch(consultBody.task, /Контекст предыдущих сообщений/);

  const run = await fetch(`${base}/api/assistant/doc/run?id=consult-1`);
  assert.equal(run.status, 200);
  assert.deepEqual(await run.json(), { status: 'done', agentName: 'Консультант по документации', answer: 'Толщина 150 мм' });
});

test('сервер: статика ассистента, маршрут /api/assistant/config до прокси и подключение в страницах', async (t) => {
  const backendSeen = [];
  const backend = createServer((req, res) => {
    backendSeen.push(req.url);
    if (req.url === '/') res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE);
    else res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' }).end('{"error":"нет маршрута"}');
  });
  const backendUrl = await listen(backend);
  t.after(() => new Promise((resolvePromise) => backend.close(resolvePromise)));

  const server = createExperimentServer({
    backend: backendUrl,
    doc6Url: 'http://127.0.0.1:1',
    doc6Key: 'secret-key',
    docAgentId: 'custom/agent-11',
    assistantPollMs: 15,
  });
  const base = await listen(server);
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));

  const config = await fetch(`${base}/api/assistant/config`);
  assert.equal(config.status, 200);
  const body = await config.json();
  assert.deepEqual(body, { norm: { keyConfigured: true }, docs: { agentId: 'custom/agent-11' }, pollMs: 15 });
  assert.equal(backendSeen.some((url) => url.startsWith('/api/assistant/')), false, 'маршрут ассистента не уходит в прокси');

  const js = await fetch(`${base}/assistant.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type') || '', /text\/javascript/);
  assert.match(await js.text(), /tz-assistant-root/);
  const css = await fetch(`${base}/assistant.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type') || '', /text\/css/);
  assert.match(await css.text(), /\.as-panel/);
  const renderJs = await fetch(`${base}/assistant-render.js`);
  assert.equal(renderJs.status, 200);
  assert.match(await renderJs.text(), /TZAssistantRender/);

  for (const page of ['/', '/uploads.html', '/reports.html']) {
    const html = await (await fetch(`${base}${page}`)).text();
    assert.match(html, /<link rel="stylesheet" href="\/assistant\.css">/, `${page}: стили ассистента`);
    assert.match(html, /<script src="\/assistant-render\.js"><\/script>/, `${page}: рендерер ассистента`);
    assert.match(html, /<script src="\/assistant\.js"><\/script>/, `${page}: скрипт ассистента`);
    assert.match(html, /<link rel="icon" href="\/favicon\.ico" sizes="any">/, `${page}: ICO-иконка`);
    assert.match(html, /<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml">/, `${page}: SVG-эмблема NW`);
  }
});

test('сервер: маршрут размеченного PDF проверяет параметры и не уходит в прокси', async (t) => {
  const runsDir = await mkdtemp(join(tmpdir(), 'tz-annotated-test-'));
  t.after(() => rm(runsDir, { recursive: true, force: true }));
  const backendSeen = [];
  const backend = createServer((req, res) => {
    backendSeen.push(req.url);
    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' }).end('{"error":"нет маршрута"}');
  });
  const backendUrl = await listen(backend);
  t.after(() => new Promise((resolvePromise) => backend.close(resolvePromise)));

  const server = createExperimentServer({ backend: backendUrl, annotatedRunsDir: runsDir });
  const base = await listen(server);
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));

  const missing = await fetch(`${base}/api/annotated-pdf`);
  assert.equal(missing.status, 400);
  assert.match((await missing.json()).error, /record или пара run и check/);
  const unknownRecord = await fetch(`${base}/api/annotated-pdf?record=%D0%A2%D0%975-9999`);
  assert.equal(unknownRecord.status, 404);
  assert.match((await unknownRecord.json()).error, /не найден прогон с проверкой/);
  const unknownRun = await fetch(`${base}/api/annotated-pdf?run=missing&check=%D0%9F-01`);
  assert.equal(unknownRun.status, 404);
  const badPackage = await fetch(`${base}/api/annotated-pdf?package=abc`);
  assert.equal(badPackage.status, 404, 'пакет — идентификатор прогона, отсутствующий прогон даёт 404');
  const traversal = await fetch(`${base}/api/annotated-pdf?package=..%2Foutside`);
  assert.equal(traversal.status, 400, 'выход из каталога прогонов отклоняется');
  assert.match((await traversal.json()).error, /идентификатор прогона/);
  const dotPackage = await fetch(`${base}/api/annotated-pdf?package=..`);
  assert.equal(dotPackage.status, 400, 'идентификатор «..» отклоняется до чтения файлов');
  assert.match((await dotPackage.json()).error, /идентификатор прогона/);
  assert.equal((await fetch(`${base}/api/annotated-pdf?record=X`, { method: 'POST' })).status, 405);
  assert.equal(backendSeen.some((url) => url.startsWith('/api/annotated-pdf')), false, 'маршрут обрабатывается экспериментом, а не прокси');
});

test('сервер: API журнала прогонов обслуживается сервисом до прокси', async (t) => {
  const calls = [];
  const backendSeen = [];
  const backend = createServer((req, res) => {
    backendSeen.push(req.url);
    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' }).end('{"error":"нет маршрута"}');
  });
  const backendUrl = await listen(backend);
  t.after(() => new Promise((resolvePromise) => backend.close(resolvePromise)));

  const runId = '2026-12-05-7.3-first-batch';
  const checkId = 'П-01';
  const reportService = {
    listRuns: async () => [{ id: runId, checks: 1 }],
    deleteRun: async (id) => {
      calls.push(['run', id]);
      if (id === 'missing') throw Object.assign(new Error(`прогон ${id} не найден`), { status: 404 });
      if (id === 'broken') throw new Error('сбой без статуса');
      if (id === 'recovery') {
        throw Object.assign(new Error('не удалось восстановить данные; резервная копия: C:/tmp/work'), { status: 500, recoveryPath: 'C:/tmp/work' });
      }
      return { deleted: 'run', runId: id, recordIds: [] };
    },
    deleteCheck: async (id, check) => {
      calls.push(['check', id, check]);
      return { deleted: 'check', runId: id, checkId: check, recordIds: [] };
    },
  };
  const server = createExperimentServer({ backend: backendUrl, reportService });
  const base = await listen(server);
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));

  const list = await fetch(`${base}/api/report-runs`);
  assert.equal(list.status, 200);
  assert.deepEqual(await list.json(), { runs: [{ id: runId, checks: 1 }] });
  assert.equal((await fetch(`${base}/api/report-runs`, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${base}/api/report-runs/${runId}`)).status, 405, 'чтение одного прогона не поддерживается');

  const deletedRun = await fetch(`${base}/api/report-runs/${runId}`, { method: 'DELETE' });
  assert.equal(deletedRun.status, 200);
  assert.deepEqual(await deletedRun.json(), { deleted: 'run', runId, recordIds: [] });

  const deletedCheck = await fetch(`${base}/api/report-runs/${runId}/checks/${encodeURIComponent(checkId)}`, { method: 'DELETE' });
  assert.equal(deletedCheck.status, 200);
  assert.deepEqual(await deletedCheck.json(), { deleted: 'check', runId, checkId, recordIds: [] });
  assert.deepEqual(calls, [['run', runId], ['check', runId, checkId]]);

  const missing = await fetch(`${base}/api/report-runs/missing`, { method: 'DELETE' });
  assert.equal(missing.status, 404);
  assert.match((await missing.json()).error, /не найден/);
  const broken = await fetch(`${base}/api/report-runs/broken`, { method: 'DELETE' });
  assert.equal(broken.status, 500);
  assert.match((await broken.json()).error, /сбой без статуса/);
  const recovery = await fetch(`${base}/api/report-runs/recovery`, { method: 'DELETE' });
  assert.equal(recovery.status, 500);
  assert.deepEqual(await recovery.json(), {
    error: 'не удалось восстановить данные; резервная копия: C:/tmp/work',
    recoveryPath: 'C:/tmp/work',
  });

  // Неканонические пути под /api/report-runs отклоняются локально и не уходят в общий прокси.
  const callsBefore = calls.length;
  for (const path of [
    '/api/report-runs/%2e%2e%2Foutside',
    `/api/report-runs/${runId}/checks/`,
    `/api/report-runs/${runId}/checks/${encodeURIComponent(checkId)}%2Fextra`,
    '/api/report-runs/',
  ]) {
    const rejected = await rawRequest(`${base}${path}`, { method: 'DELETE' });
    assert.equal(rejected.status, 400, `${path}: неканонический путь отклонён`);
    assert.match(JSON.parse(rejected.body.toString('utf8')).error, /некорректный путь журнала прогонов/);
  }
  assert.equal(calls.length, callsBefore, 'неканонические пути не вызывают сервис удаления');
  assert.equal(backendSeen.some((url) => url.startsWith('/api/report-runs')), false, 'API журнала не уходит в прокси');
});

test('сервер: размеченный PDF пакета собирается по идентификатору прогона, а не по номеру', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tz-annotated-package-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const runId = '2026-12-05-7.3-first-batch';
  const runsDir = join(root, 'runs');
  const runDir = join(runsDir, runId);
  const repoRoot = join(root, 'repo');
  await mkdir(join(runDir, 'crops'), { recursive: true });
  await mkdir(join(repoRoot, 'docs'), { recursive: true });
  // checks.json вне каталога прогонов: не должен читаться через package=..
  await writeFile(join(root, 'checks.json'), `${JSON.stringify({
    run: { id: '..' },
    documents: [{ set: '7.3-АР', file: 'repo/docs/7.3-АР.pdf' }],
    checks: [{ id: 'П-01', status: 'соответствует', title: 'Внешний файл', facts: [] }],
  })}\n`);
  await writeFile(join(repoRoot, 'docs', '7.3-АР.pdf'), '%PDF-1.4 source');
  await writeFile(join(runDir, 'checks.json'), `${JSON.stringify({
    run: { id: runId },
    documents: [{ set: '7.3-АР', file: 'docs/7.3-АР.pdf' }],
    checks: [{ id: 'П-01', status: 'соответствует', title: 'Высота потолков', facts: [] }],
  }, null, 2)}\n`);
  const stub = join(root, 'plan-stub.mjs');
  await writeFile(stub, "import { readFileSync, writeFileSync } from 'node:fs';\nwriteFileSync(process.argv[3], readFileSync(process.argv[2], 'utf8'));\n");

  const backendSeen = [];
  const backend = createServer((req, res) => {
    backendSeen.push(req.url);
    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' }).end('{"error":"нет маршрута"}');
  });
  const backendUrl = await listen(backend);
  t.after(() => new Promise((resolvePromise) => backend.close(resolvePromise)));

  const server = createExperimentServer({
    backend: backendUrl,
    annotatedRunsDir: runsDir,
    annotatedRepoRoot: repoRoot,
    annotatedScript: stub,
    annotatedPython: process.execPath,
  });
  const base = await listen(server);
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));

  const answer = await fetch(`${base}/api/annotated-pdf?package=${encodeURIComponent(runId)}&inline=1`);
  assert.equal(answer.status, 200, 'идентификатор прогона не ограничен цифрами');
  assert.equal(answer.headers.get('content-type'), 'application/pdf');
  const disposition = answer.headers.get('content-disposition');
  assert.match(disposition, /^inline;/);
  assert.ok(disposition.includes(`filename*=UTF-8''${encodeURIComponent(`Размеченный_${runId}.pdf`)}`));
  const plan = JSON.parse(await answer.text());
  assert.equal(plan.title, `Размеченный PDF · ${runId}`);
  assert.equal(plan.subject, 'Проверок в пакете: 1');
  assert.equal(plan.documents.length, 0, 'проверка без вырезок не подключает исходный PDF');
  assert.equal(plan.notes.length, 1);
  assert.match(plan.notes[0].comment, /Проверка П-01/);
  assert.match(plan.notes[0].comment, /сводной странице/);
  assert.deepEqual(plan.checks.map((check) => check.id), ['П-01']);
  const dotPackage = await fetch(`${base}/api/annotated-pdf?package=..`);
  assert.equal(dotPackage.status, 400, 'checks.json вне каталога прогонов не читается через package=..');
  assert.match((await dotPackage.json()).error, /идентификатор прогона/);
  assert.equal(backendSeen.some((url) => url.startsWith('/api/annotated-pdf')), false, 'маршрут обрабатывается экспериментом, а не прокси');
});

test('сервер: публичный хост закрыт паролем, старые адреса ведут на новый интерфейс', async (t) => {
  const server = createExperimentServer({ backend: 'http://127.0.0.1:1', publicHost: 'tz-control2.dev-bim.com', password: 'secret' });
  const base = await listen(server);
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));
  const publicUrl = (path) => `${base}${path}`;
  const publicHeaders = { host: 'tz-control2.dev-bim.com' };
  const query = '?quarter=%D0%9A%D0%B2%D0%B0%D1%80%D1%82%D0%B0%D0%BB+7&house=7.3';

  const locked = await rawRequest(publicUrl(`/TZ-structured.html${query}`), { headers: publicHeaders });
  assert.equal(locked.status, 303);
  assert.equal(locked.headers.location, '/login');
  const lockedApi = await rawRequest(publicUrl('/api/experiment-data'), { headers: publicHeaders });
  assert.equal(lockedApi.status, 303, 'API под публичным хостом без сессии тоже закрыто');
  assert.equal(lockedApi.headers.location, '/login');

  const loginPage = await rawRequest(publicUrl('/login'), { headers: publicHeaders });
  assert.equal(loginPage.status, 200);
  assert.match(loginPage.body.toString('utf8'), /action="\/login"/);
  assert.match(loginPage.body.toString('utf8'), /<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml">/, 'эмблема NW на входе');
  const publicIcon = await rawRequest(publicUrl('/favicon.svg'), { headers: publicHeaders });
  assert.equal(publicIcon.status, 200, 'иконка сайта открыта до входа');
  assert.equal(publicIcon.headers['content-type'], 'image/svg+xml');

  const wrong = await rawRequest(publicUrl('/login'), {
    method: 'POST',
    headers: { ...publicHeaders, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'password=wrong',
  });
  assert.equal(wrong.status, 401);
  assert.match(wrong.body.toString('utf8'), /Неверный пароль/);

  const ok = await rawRequest(publicUrl('/login'), {
    method: 'POST',
    headers: { ...publicHeaders, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'password=secret',
  });
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.location, '/');
  const cookie = ok.headers['set-cookie'][0].split(';')[0];
  assert.match(cookie, /^tz_demo_session=[0-9a-f]{64}$/);

  const legacy = await rawRequest(publicUrl(`/TZ-structured.html${query}`), { headers: { ...publicHeaders, cookie } });
  assert.equal(legacy.status, 303);
  assert.equal(legacy.headers.location, `/${query}`, 'старый путь сохраняет квартал и дом');
  const reports = await rawRequest(publicUrl('/TZ-reports.html'), { headers: { ...publicHeaders, cookie } });
  assert.equal(reports.headers.location, '/reports.html');
  const uploads = await rawRequest(publicUrl('/TZ-uploads.html'), { headers: { ...publicHeaders, cookie } });
  assert.equal(uploads.headers.location, '/uploads.html');
  const root = await rawRequest(publicUrl('/'), { headers: { ...publicHeaders, cookie } });
  assert.equal(root.status, 200);
  assert.match(root.body.toString('utf8'), /data-zcode-design/);

  const foreign = await rawRequest(publicUrl('/'), { headers: { host: 'evil.example' } });
  assert.equal(foreign.status, 403);

  const localLegacy = await rawRequest(`${base}/TZ-structured.html${query}`);
  assert.equal(localLegacy.status, 303, 'локальная петля проходит без пароля');
  assert.equal(localLegacy.headers.location, `/${query}`);
});

test('сервер: стоп парсинга документа идёт REST-вызовом в drawing5 с токеном', async (t) => {
  const calls = [];
  const drawing5 = createServer((req, res) => {
    calls.push({ method: req.method, url: req.url, authorization: req.headers.authorization });
    if (req.url === '/documents/doc_1/cancel') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
        .end(JSON.stringify({ document_id: 'doc_1', status: 'processing', cancelled: true, stopping: true }));
    } else if (req.url === '/documents/doc_1/start') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
        .end(JSON.stringify({ document_id: 'doc_1', status: 'processing', started: true }));
    } else if (req.url === '/tz/documents/tz_1/versions/v2/cancel') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
        .end(JSON.stringify({ document_id: 'tz_1', version: 'v2', status: 'cancelled', cancelled: true, stopping: false }));
    } else if (req.url === '/tz/documents/tz_1/versions/v2/start') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
        .end(JSON.stringify({ document_id: 'tz_1', version: 'v2', status: 'processing', started: true }));
    } else if (req.url === '/documents/doc_busy/cancel') {
      res.writeHead(409, { 'content-type': 'application/json; charset=utf-8' })
        .end(JSON.stringify({ error: 'документ уже готов' }));
    } else {
      res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' }).end('{"error":"нет"}');
    }
  });
  const drawing5Url = await listen(drawing5);
  t.after(() => new Promise((resolvePromise) => drawing5.close(resolvePromise)));

  const server = createExperimentServer({ backend: 'http://127.0.0.1:1', drawing5Url, drawing5Token: 'tok' });
  const base = await listen(server);
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));

  const stopped = await fetch(`${base}/api/uploads/documents/doc_1/stop`, { method: 'POST' });
  assert.equal(stopped.status, 200);
  assert.deepEqual(await stopped.json(), { document_id: 'doc_1', status: 'processing', cancelled: true, stopping: true });
  assert.deepEqual(calls[0], { method: 'POST', url: '/documents/doc_1/cancel', authorization: 'Bearer tok' });
  const tzStopped = await fetch(`${base}/api/uploads/tz/documents/tz_1/versions/v2/stop`, { method: 'POST' });
  assert.equal(tzStopped.status, 200);
  assert.deepEqual(await tzStopped.json(), { document_id: 'tz_1', version: 'v2', status: 'cancelled', cancelled: true, stopping: false });
  assert.deepEqual(calls[1], { method: 'POST', url: '/tz/documents/tz_1/versions/v2/cancel', authorization: 'Bearer tok' });
  const started = await fetch(`${base}/api/uploads/documents/doc_1/start`, { method: 'POST' });
  assert.equal(started.status, 200);
  assert.deepEqual(await started.json(), { document_id: 'doc_1', status: 'processing', started: true });
  assert.deepEqual(calls[2], { method: 'POST', url: '/documents/doc_1/start', authorization: 'Bearer tok' });
  const tzStarted = await fetch(`${base}/api/uploads/tz/documents/tz_1/versions/v2/start`, { method: 'POST' });
  assert.equal(tzStarted.status, 200);
  assert.deepEqual(await tzStarted.json(), { document_id: 'tz_1', version: 'v2', status: 'processing', started: true });
  assert.deepEqual(calls[3], { method: 'POST', url: '/tz/documents/tz_1/versions/v2/start', authorization: 'Bearer tok' });
  assert.equal((await fetch(`${base}/api/uploads/tz/documents/tz_1/versions/bad/stop`, { method: 'POST' })).status, 400);
  assert.equal((await fetch(`${base}/api/uploads/documents/doc_1/stop`)).status, 405);
  assert.equal((await fetch(`${base}/api/uploads/documents/bad%20id/stop`, { method: 'POST' })).status, 400);
  const conflict = await fetch(`${base}/api/uploads/documents/doc_busy/stop`, { method: 'POST' });
  assert.equal(conflict.status, 409);
  assert.match((await conflict.json()).error, /уже готов/);

  const noTokenServer = createExperimentServer({ backend: 'http://127.0.0.1:1', drawing5Url, drawing5Token: '' });
  const noTokenBase = await listen(noTokenServer);
  t.after(() => new Promise((resolvePromise) => noTokenServer.close(resolvePromise)));
  const noToken = await fetch(`${noTokenBase}/api/uploads/documents/doc_1/stop`, { method: 'POST' });
  assert.equal(noToken.status, 503);
  assert.match((await noToken.json()).error, /DRAWING5_API_KEY/);
});
