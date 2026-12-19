// Страница «Загрузка документов» через «Чертежи NW» (drawing5): дерево всех кварталов, домов и разделов,
// создание объектов, план, загрузка PDF и ТЗ потоковым multipart в роуты плагина; подставной сайт NW.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import { createDemoServer } from '../serve.mjs';
import { COMMON_SECTION } from '../uploads.mjs';

const PDF = Buffer.from('%PDF-1.7\n% тест\n');
const JSON_TYPE = 'application/json';

const makeDrawing5 = () => {
  const developments = [
    { development_id: 'dev_12', name: 'Квартал 1' },
    { development_id: 'dev_7', name: 'Квартал 7' },
  ];
  const houses = {
    dev_12: [{ house_id: 'house_11', name: 'Здание 1.1' }],
    dev_7: [{ house_id: 'house_73', name: 'Здание 7.3' }],
  };
  const sections = new Map();
  sections.set('house_11', []);
  sections.set('house_73', [{
    section_id: 'ar', name: 'АР', current_document_id: 'doc_ar1',
    versions: [{ document_id: 'doc_ar1', version: 'v1', name: '21.08_2025-7.3-АР.pdf', status: 'ready', ready_at: '2025-08-21T12:00:00Z', sheets_total: 100 }],
  }]);
  const tzDocs = [
    {
      document_id: 'tz_1', level: 'company', category: 'tz', name: 'ТЗ по жилым домам. Ревизия 5 от 06.08.2026.pdf',
      status: 'ready', versions: [{ version: 'v1', file: 'ТЗ по жилым домам. Ревизия 5 от 06.08.2026.pdf', status: 'ready', created: '2026-11-25T15:25:06Z', pages: 292 }],
    },
    {
      document_id: 'tz_brief', level: 'company', category: 'briefs', name: 'Бриф.pdf',
      status: 'ready', versions: [{ version: 'v1', file: 'Бриф.pdf', status: 'ready', created: '2026-11-25T15:26:06Z', pages: 1 }],
    },
  ];
  return { developments, houses, sections, tzDocs, calls: [], uploads: [], created: [], deleted: [] };
};

// Подставной сайт NW с host-роутами плагина drawing5 (/plugins/drawing5/api/*).
async function startFakeNw(t, state) {
  let docSeq = 0;
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const send = (status, payload) => {
        res.writeHead(status, { 'content-type': JSON_TYPE });
        res.end(JSON.stringify(payload));
      };
      if (req.method === 'DELETE' && /^\/tz\/documents\/[^/]+\/versions\/[^/]+$/.test(url.pathname)) {
        if (req.headers.authorization !== 'Bearer tok-rest') {
          send(401, { error: 'токен не принят' });
          return;
        }
        const parts = url.pathname.split('/');
        const id = decodeURIComponent(parts[3]);
        const version = decodeURIComponent(parts[5]);
        const index = state.tzDocs.findIndex((item) => item.document_id === id);
        const doc = state.tzDocs[index];
        const at = doc?.versions.findIndex((item) => item.version === version) ?? -1;
        if (!doc || at < 0) {
          send(404, { error: `версия ${version} не найдена` });
          return;
        }
        state.deleted.push({ path: 'rest:/tz/documents/versions', request: { document_id: id, version } });
        doc.versions.splice(at, 1);
        const documentDeleted = doc.versions.length === 0;
        if (documentDeleted) state.tzDocs.splice(index, 1);
        else {
          const last = doc.versions.at(-1);
          doc.status = last.status;
          doc.file_type = last.file_type ?? doc.file_type;
        }
        send(200, { deleted: true, document_id: id, version, document_deleted: documentDeleted });
        return;
      }
      const api = '/plugins/drawing5/api';
      if (!url.pathname.startsWith(api)) {
        res.writeHead(404).end();
        return;
      }
      const path = url.pathname.slice(api.length);
      if (req.method === 'POST' && (path === '/tool' || path === '/tz/tool')) {
        const payload = JSON.parse(body.toString('utf8'));
        state.calls.push({ path, request: payload });
        if (path === '/tool') {
          const { tool, args } = payload;
          if (tool === 'list_developments') {
            send(200, { result: { json: { developments: state.developments } } });
          } else if (tool === 'list_houses') {
            send(200, { result: { json: { houses: state.houses[args.development_id] ?? [] } } });
          } else if (tool === 'list_sections') {
            send(200, { result: { json: { house_id: args.house_id, sections: state.sections.get(args.house_id) ?? [] } } });
          } else {
            send(200, { result: { json: {} } });
          }
        } else if (payload.tool === 'tz_list_documents') {
          send(200, { result: { json: { documents: state.tzDocs } } });
        } else {
          send(200, { result: { json: {} } });
        }
        return;
      }
      if (req.method === 'POST' && path === '/create-development') {
        const payload = JSON.parse(body.toString('utf8'));
        state.created.push({ path, request: payload });
        if (state.developments.some((item) => item.name === payload.name)) {
          send(409, { error: 'квартал с таким именем уже есть' });
          return;
        }
        const development = { development_id: `dev_new_${state.developments.length + 1}`, name: payload.name };
        state.developments.push(development);
        state.houses[development.development_id] = [];
        send(200, development);
        return;
      }
      if (req.method === 'POST' && path === '/create-house') {
        const payload = JSON.parse(body.toString('utf8'));
        state.created.push({ path, request: payload });
        if (!state.developments.some((item) => item.development_id === payload.development_id)) {
          send(404, { error: 'квартал не найден' });
          return;
        }
        state.houses[payload.development_id] ??= [];
        if (state.houses[payload.development_id].some((item) => item.name === payload.name)) {
          send(409, { error: 'здание с таким именем уже есть' });
          return;
        }
        const house = { house_id: `house_new_${Object.keys(state.houses).length + 1}`, name: payload.name };
        state.houses[payload.development_id].push(house);
        state.sections.set(house.house_id, []);
        send(200, house);
        return;
      }
      if (req.method === 'POST' && path === '/upload') {
        const fileName = /filename="([^"]+)"/.exec(body.toString('utf8'))?.[1] ?? 'document.pdf';
        const query = Object.fromEntries(url.searchParams.entries());
        state.uploads.push({ path, query, fileName, bytes: body });
        const list = state.sections.get(query.house_id) ?? [];
        const sectionName = query.section || 'Прочее';
        let section = list.find((item) => item.name === sectionName);
        if (!section) {
          section = { section_id: `s_${sectionName}`, name: sectionName, current_document_id: null, versions: [] };
          list.push(section);
          state.sections.set(query.house_id, list);
        }
        docSeq += 1;
        const documentId = `doc_${docSeq}`;
        const version = query.version || `v${section.versions.length + 1}`;
        section.versions.push({ document_id: documentId, version, name: fileName, status: 'processing', ready_at: null, sheets_total: null });
        section.current_document_id = documentId;
        send(200, { document_id: documentId, status: 'processing', section: sectionName, version });
        return;
      }
      if (req.method === 'POST' && path === '/tz/upload') {
        const fileName = /filename="([^"]+)"/.exec(body.toString('utf8'))?.[1] ?? 'document.pdf';
        const query = Object.fromEntries(url.searchParams.entries());
        state.uploads.push({ path, query, fileName, bytes: body });
        let doc = state.tzDocs.find((item) => item.level === query.level && item.category === query.category && item.name === fileName);
        docSeq += 1;
        if (doc) {
          const version = `v${doc.versions.length + 1}`;
          doc.versions.push({ version, file: fileName, status: 'processing', created: '2026-12-17T10:00:00Z', pages: null });
          send(200, { document_id: doc.document_id, name: doc.name, version, status: 'processing' });
        } else {
          const documentId = `tz_new_${docSeq}`;
          doc = {
            document_id: documentId, level: query.level, category: query.category, name: fileName, status: 'processing',
            versions: [{ version: 'v1', file: fileName, status: 'processing', created: '2026-12-17T10:00:00Z', pages: null }],
          };
          state.tzDocs.push(doc);
          send(200, { document_id: documentId, name: fileName, version: 'v1', status: 'processing' });
        }
        return;
      }
      if (req.method === 'POST' && path === '/tz/delete') {
        const payload = JSON.parse(body.toString('utf8'));
        state.deleted.push({ path, request: payload });
        const index = state.tzDocs.findIndex((item) => item.document_id === payload.document_id);
        if (index === -1) {
          send(404, { error: `документ ТЗ '${payload.document_id}' не найден` });
          return;
        }
        const [document] = state.tzDocs.splice(index, 1);
        send(200, { deleted: true, document_id: document.document_id });
        return;
      }
      if (req.method === 'POST' && path === '/delete') {
        const payload = JSON.parse(body.toString('utf8'));
        state.deleted.push({ path, request: payload });
        let found = null;
        for (const list of state.sections.values()) {
          for (const section of list) {
            const index = section.versions.findIndex((version) => version.document_id === payload.document_id);
            if (index === -1) continue;
            found = section.versions[index];
            if (found.status === 'processing') {
              send(409, { error: 'документ ещё обрабатывается — дождитесь статуса ready или failed и повторите удаление' });
              return;
            }
            section.versions.splice(index, 1);
            if (section.current_document_id === payload.document_id) section.current_document_id = section.versions.at(-1)?.document_id ?? null;
            if (!section.versions.length) list.splice(list.indexOf(section), 1);
            break;
          }
          if (found) break;
        }
        if (found) send(200, { deleted: true, document_id: payload.document_id });
        else send(404, { error: `документ '${payload.document_id}' не найден` });
        return;
      }
      if (req.method === 'POST' && path === '/delete-development') {
        const payload = JSON.parse(body.toString('utf8'));
        state.deleted.push({ path, request: payload });
        const index = state.developments.findIndex((item) => item.development_id === payload.development_id);
        if (index === -1) {
          send(404, { error: `квартал '${payload.development_id}' не найден` });
          return;
        }
        const [development] = state.developments.splice(index, 1);
        for (const house of state.houses[development.development_id] ?? []) state.sections.delete(house.house_id);
        delete state.houses[development.development_id];
        send(200, { deleted: true, development_id: development.development_id });
        return;
      }
      if (req.method === 'POST' && path === '/delete-house') {
        const payload = JSON.parse(body.toString('utf8'));
        state.deleted.push({ path, request: payload });
        const houses = state.houses[payload.development_id] ?? [];
        const index = houses.findIndex((item) => item.house_id === payload.house_id);
        if (index === -1) {
          send(404, { error: `здание '${payload.house_id}' не найдено в квартале '${payload.development_id}'` });
          return;
        }
        houses.splice(index, 1);
        state.sections.delete(payload.house_id);
        send(200, { deleted: true, development_id: payload.development_id, house_id: payload.house_id });
        return;
      }
      res.writeHead(404).end();
    });
  });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));
  return { base: `http://127.0.0.1:${server.address().port}`, state };
}

const call = async (base, path, options) => {
  const response = await fetch(base + path, options);
  const body = Buffer.from(await response.arrayBuffer());
  let json = null;
  try {
    json = JSON.parse(body.toString('utf8'));
  } catch (error) {
    /* не JSON — тест смотрит на статус и тело */
  }
  return { status: response.status, json, body, headers: response.headers };
};
const postJson = (base, path, payload) => call(base, path, { method: 'POST', headers: { 'content-type': JSON_TYPE }, body: JSON.stringify(payload) });
const formWith = (fileName = '21.08_2025-7.3-АР изм.2.pdf', bytes = PDF) => {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: 'application/pdf' }), fileName);
  return form;
};
const postForm = (base, path, form = formWith()) => call(base, path, { method: 'POST', body: form });
const fileQuery = (params) => `/api/uploads/file?${new URLSearchParams(params)}`;
const deleteCall = (base, path) => call(base, path, { method: 'DELETE' });

// Запрос с заданным заголовком Host: fetch подменить его не даёт.
const rawStatus = (base, path, host) => new Promise((resolvePromise, reject) => {
  const { hostname, port } = new URL(base);
  const req = httpRequest({ hostname, port, path, headers: { host }, setHost: false }, (res) => {
    res.resume();
    res.on('end', () => resolvePromise(res.statusCode));
  });
  req.on('error', reject);
  req.end();
});

async function startDemo(t, state = makeDrawing5()) {
  const nw = await startFakeNw(t, state);
  const server = createDemoServer({ nwUrl: nw.base });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));
  return { state, nw, base: `http://127.0.0.1:${server.address().port}` };
}

test('загрузки: дерево со всеми кварталами, домами и документами «Чертежей» и ТЗ', async (t) => {
  const { base } = await startDemo(t);
  const response = await call(base, '/api/uploads');
  assert.equal(response.status, 200);
  assert.deepEqual(response.json.tree.quarters.map((quarter) => quarter.name), ['Квартал 1', 'Квартал 7']);
  assert.deepEqual(response.json.tree.quarters[0].houses.map((house) => house.name), ['1.1']);
  assert.deepEqual(response.json.tree.quarters[0].houses[0].sections, []);
  const house = response.json.tree.quarters[1].houses[0];
  assert.equal(house.name, '7.3');
  assert.equal(house.houseId, 'house_73');
  assert.equal(house.developmentId, 'dev_7');
  const ar = house.sections[0];
  assert.equal(ar.code, 'АР');
  assert.equal(ar.domain, 'АР');
  assert.equal(ar.files[0].label, 'v1');
  assert.equal(ar.files[0].version, 1);
  assert.equal(ar.files[0].date, '21.08.2025');
  assert.equal(ar.files[0].uploadedAt, '21.08.2025 12:00');
  assert.equal(ar.files[0].sheets, 100);
  assert.equal(ar.files[0].status, 'ready');
  assert.equal(ar.files[0].href, null);
  assert.equal(response.json.tree.tz.name, 'ТЗ по жилым домам');
  assert.deepEqual(response.json.tree.tz.versions.map((version) => version.n), [5]);
  assert.equal(response.json.tree.tz.versions[0].file, 'ТЗ по жилым домам. Ревизия 5 от 06.08.2026.pdf');
  assert.equal(response.json.tree.tz.versions[0].date, '25.11.2026');
  assert.equal(response.json.tree.tz.versions[0].pages, 292);
  assert.equal((await call(base, '/api/uploads', { method: 'POST' })).status, 405);
  assert.equal((await call(base, '/api/uploads/нет')).status, 404);
});

test('выбор дома: список кварталов и домов drawing5 для шапки структурированного ТЗ', async (t) => {
  const { base } = await startDemo(t);
  const response = await call(base, '/api/uploads/houses');
  assert.equal(response.status, 200);
  assert.deepEqual(response.json.quarters, [
    { name: 'Квартал 1', short: '1', houses: ['1.1'] },
    { name: 'Квартал 7', short: '7', houses: ['7.3'] },
  ]);
  assert.equal((await call(base, '/api/uploads/houses', { method: 'POST' })).status, 405);
});

test('загрузки: квартал и дом создаются в «Чертежах», повтор и неверное имя отклоняются', async (t) => {
  const { base, state } = await startDemo(t);
  const quarter = await postJson(base, '/api/uploads/objects', { quarter: '8' });
  assert.equal(quarter.status, 201);
  assert.equal(quarter.json.created.quarter, 'Квартал 8');
  assert.equal(state.created.find((item) => item.path === '/create-development').request.name, 'Квартал 8');
  assert.deepEqual(quarter.json.tree.quarters.map((item) => item.name), ['Квартал 1', 'Квартал 7', 'Квартал 8']);
  const house = await postJson(base, '/api/uploads/objects', { quarter: 'Квартал 8', house: 'Здание 8.1' });
  assert.equal(house.status, 201);
  assert.equal(house.json.created.house, '8.1');
  const createdHouse = state.created.find((item) => item.path === '/create-house');
  assert.equal(createdHouse.request.name, 'Здание 8.1');
  assert.equal(createdHouse.request.development_id, state.developments.at(-1).development_id);
  assert.deepEqual(house.json.tree.quarters.at(-1).houses.map((item) => item.name), ['8.1']);

  assert.equal((await postJson(base, '/api/uploads/objects', { quarter: 'Квартал 8' })).status, 409);
  assert.equal((await postJson(base, '/api/uploads/objects', { quarter: 'Квартал 8', house: '8.1' })).status, 409);
  assert.equal((await postJson(base, '/api/uploads/objects', { quarter: 'Квартал 8', house: '7.3' })).status, 409);
  assert.equal((await postJson(base, '/api/uploads/objects', { quarter: 'Квартал 9', house: '9.1' })).status, 404);
  for (const name of ['', '../x', 'a/b', 'CON']) {
    assert.equal((await postJson(base, '/api/uploads/objects', { quarter: name })).status, 400, name);
  }
});

test('загрузки: план разбирает имена файлов и отклоняет чужой дом', async (t) => {
  const { base } = await startDemo(t);
  const plan = await postJson(base, '/api/uploads/plan', {
    quarter: 'Квартал 7', house: '7.3',
    files: [{ name: '21.08_2025-7.3-АР изм.1.pdf', size: 10 }, { name: 'скан.pdf', size: 10 }],
  });
  assert.equal(plan.status, 200);
  assert.deepEqual(plan.json.items.map((item) => item.target.section), ['АР', COMMON_SECTION]);
  assert.equal(plan.json.items[0].target.conflict, true);
  assert.equal(plan.json.items[0].target.suggestedVersion, 2);
  assert.equal(plan.json.items[1].target.section, 'Прочее');
  assert.equal((await postJson(base, '/api/uploads/plan', { quarter: 'Квартал 7', house: 'нет', files: [{ name: 'x.pdf', size: 1 }] })).status, 404);
  assert.equal((await postJson(base, '/api/uploads/plan', { quarter: 'Квартал 7', house: '7.3', files: [] })).status, 400);
  assert.equal((await postJson(base, '/api/uploads/plan', { quarter: 'Квартал 7', house: '7.3', files: [{ name: 'x.pdf' }] })).status, 400);
});

test('загрузки: файл уходит в «Чертежи» потоком, дерево и материалы обновляются', async (t) => {
  const { base, state } = await startDemo(t);
  const uploaded = await postForm(base, fileQuery({
    quarter: 'Квартал 7', house: '7.3', section: 'АР', version: '2',
  }), formWith('21.08_2025-7.3-АР изм.2.pdf'));
  assert.equal(uploaded.status, 201);
  assert.equal(uploaded.json.record.document_id, 'doc_1');
  assert.equal(uploaded.json.record.version, 'изм. 2');
  const forwarded = state.uploads.at(-1);
  assert.equal(forwarded.query.development_id, 'dev_7');
  assert.equal(forwarded.query.house_id, 'house_73');
  assert.equal(forwarded.query.section, 'АР');
  assert.equal(forwarded.query.version, 'изм. 2');
  assert.equal(forwarded.fileName, '21.08_2025-7.3-АР изм.2.pdf');
  assert.ok(forwarded.bytes.toString('latin1').includes('%PDF-1.7'));

  // Версия 0 — автонумерация drawing5: параметр version не передаётся; «Прочее» уходит своим разделом.
  const auto = await postForm(base, fileQuery({
    quarter: 'Квартал 7', house: '7.3', section: COMMON_SECTION, version: '0',
  }), formWith('скан.pdf'));
  assert.equal(auto.status, 201);
  const autoForward = state.uploads.at(-1);
  assert.equal('version' in autoForward.query, false);
  assert.equal(autoForward.query.section, 'Прочее');
  assert.equal(autoForward.fileName, 'скан.pdf');

  const tree = (await call(base, '/api/uploads')).json.tree;
  const sections = tree.quarters[1].houses[0].sections;
  assert.deepEqual(sections.map((section) => section.code), ['АР', COMMON_SECTION]);
  assert.deepEqual(sections[0].files.map((file) => file.label), ['v1', 'изм. 2']);
  assert.equal(sections[0].files[1].status, 'processing');
  assert.equal(sections[0].files[1].documentId, 'doc_1');
  assert.equal(sections[1].files[0].file, 'скан.pdf');

  const materials = await call(base, `/api/uploads/materials?${new URLSearchParams({ quarter: 'Квартал 7', house: '7.3' })}`);
  assert.equal(materials.status, 200);
  assert.equal(materials.json.materials.АР, 'v1 (100 л.), изм. 2');
  assert.equal(materials.json.materials.Прочее, 'v1');
  const documents = materials.json.documents;
  assert.deepEqual(documents.map((doc) => [doc.section, doc.domain, doc.version, doc.label, doc.status]), [
    ['АР', 'АР', 1, 'v1', 'ready'],
    ['АР', 'АР', 2, 'изм. 2', 'processing'],
    ['Прочее', 'Прочее', 1, 'v1', 'processing'],
  ]);
  assert.equal(documents[0].sheets, 100);
  assert.equal(new Set(documents.map((doc) => doc.key)).size, documents.length, 'у каждой версии свой ключ маркера');
});

test('загрузки: файл отклоняется при чужом доме, неверном разделе, запросе и методе', async (t) => {
  const { base, state } = await startDemo(t);
  const ok = { quarter: 'Квартал 7', house: '7.3', section: 'АР', version: '1' };
  assert.equal((await postForm(base, fileQuery({ ...ok, house: 'нет' }))).status, 404);
  assert.equal((await postForm(base, fileQuery({ ...ok, section: 'a/b' }))).status, 400);
  assert.equal((await postForm(base, fileQuery({ ...ok, version: '-1' }))).status, 400);
  assert.equal((await call(base, fileQuery(ok), { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: PDF })).status, 400);
  assert.equal((await call(base, fileQuery(ok))).status, 405);
  assert.equal(state.uploads.length, 0);
});

test('загрузки: документ ТЗ уходит в ТЗ «Чертежей» и получает следующий номер ревизии', async (t) => {
  const { base, state } = await startDemo(t);
  const uploaded = await postForm(base, '/api/uploads/tz', formWith('ТЗ по жилым домам. Ревизия 6.pdf'));
  assert.equal(uploaded.status, 201);
  assert.equal(uploaded.json.record.n, 6);
  const forwarded = state.uploads.at(-1);
  assert.equal(forwarded.path, '/tz/upload');
  assert.equal(forwarded.query.level, 'company');
  assert.equal(forwarded.query.category, 'tz');
  assert.equal(forwarded.fileName, 'ТЗ по жилым домам. Ревизия 6.pdf');
  const tree = (await call(base, '/api/uploads')).json.tree;
  assert.deepEqual(tree.tz.versions.map((version) => version.n), [5, 6]);
  assert.equal(tree.tz.versions[1].status, 'processing');
  assert.equal((await call(base, '/api/uploads/tz', { method: 'POST', headers: { 'content-type': JSON_TYPE }, body: '{}' })).status, 400);
});

test('загрузки: документ ТЗ удаляется со всеми версиями через «Чертежи», дерево обновляется', async (t) => {
  const { base, state } = await startDemo(t);
  const deleted = await deleteCall(base, '/api/uploads/tz/documents/tz_1');
  assert.equal(deleted.status, 200);
  assert.equal(deleted.json.deleted, true);
  assert.equal(deleted.json.document_id, 'tz_1');
  assert.equal(state.deleted.at(-1).path, '/tz/delete');
  assert.deepEqual(state.deleted.at(-1).request, { document_id: 'tz_1' });
  assert.deepEqual(deleted.json.tree.tz.versions, []);

  const missing = await deleteCall(base, '/api/uploads/tz/documents/tz_unknown');
  assert.equal(missing.status, 404);
  assert.match(missing.json.error, /не найден/);
  assert.equal((await call(base, '/api/uploads/tz/documents/tz_1')).status, 405);
  assert.equal((await deleteCall(base, '/api/uploads/tz/documents/bad%20id')).status, 400);
});

test('загрузки: версия требования удаляется через REST «Чертежей», остальные версии остаются', async (t) => {
  const state = makeDrawing5();
  const doc = state.tzDocs.find((item) => item.document_id === 'tz_1');
  doc.versions.push({ version: 'v2', file: doc.name, status: 'ready', created: '2026-12-18T10:00:00Z', pages: 10 });
  const savedUrl = process.env.DRAWING5_SERVER_URL;
  const savedKey = process.env.DRAWING5_API_KEY;
  const { base, nw } = await startDemo(t, state);
  process.env.DRAWING5_SERVER_URL = nw.base;
  process.env.DRAWING5_API_KEY = 'tok-rest';
  t.after(() => {
    if (savedUrl === undefined) delete process.env.DRAWING5_SERVER_URL; else process.env.DRAWING5_SERVER_URL = savedUrl;
    if (savedKey === undefined) delete process.env.DRAWING5_API_KEY; else process.env.DRAWING5_API_KEY = savedKey;
  });
  const deleted = await deleteCall(base, '/api/uploads/tz/documents/tz_1/versions/v1');
  assert.equal(deleted.status, 200);
  assert.equal(deleted.json.deleted, true);
  assert.equal(deleted.json.document_id, 'tz_1');
  assert.equal(deleted.json.version, 'v1');
  assert.equal(deleted.json.document_deleted, false);
  assert.deepEqual(state.deleted.at(-1), { path: 'rest:/tz/documents/versions', request: { document_id: 'tz_1', version: 'v1' } });
  assert.deepEqual(deleted.json.tree.tz.versions.map((version) => version.version), ['v2']);
  assert.equal((await deleteCall(base, '/api/uploads/tz/documents/tz_1/versions/v9')).status, 404);
  const last = await deleteCall(base, '/api/uploads/tz/documents/tz_1/versions/v2');
  assert.equal(last.status, 200);
  assert.equal(last.json.document_deleted, true);
  assert.deepEqual(last.json.tree.tz.versions, []);
  assert.equal((await deleteCall(base, '/api/uploads/tz/documents/tz_1/versions/bad')).status, 400);
  assert.equal((await call(base, '/api/uploads/tz/documents/tz_1/versions/v1')).status, 405);
});

test('загрузки: сбой «Чертежей» отдаётся понятной ошибкой, а не пустым деревом', async (t) => {
  const server = createServer((req, res) => {
    res.writeHead(503, { 'content-type': JSON_TYPE }).end(JSON.stringify({ error: 'сервис недоступен' }));
  });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));
  const demo = createDemoServer({ nwUrl: `http://127.0.0.1:${server.address().port}` });
  await new Promise((resolvePromise) => demo.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => demo.close(resolvePromise)));
  const response = await call(`http://127.0.0.1:${demo.address().port}`, '/api/uploads');
  assert.equal(response.status, 502);
  assert.match(response.json.error, /Чертежи NW/);
});

test('загрузки: документ дома удаляется через «Чертежи», дерево обновляется', async (t) => {
  const { base, state } = await startDemo(t);
  const deleted = await deleteCall(base, '/api/uploads/documents/doc_ar1');
  assert.equal(deleted.status, 200);
  assert.equal(deleted.json.deleted, true);
  assert.equal(deleted.json.document_id, 'doc_ar1');
  assert.equal(state.deleted.at(-1).path, '/delete');
  assert.deepEqual(state.deleted.at(-1).request, { document_id: 'doc_ar1' });
  const house = deleted.json.tree.quarters.find((quarter) => quarter.name === 'Квартал 7').houses[0];
  assert.deepEqual(house.sections, []);

  const missing = await deleteCall(base, '/api/uploads/documents/doc_unknown');
  assert.equal(missing.status, 404);
  assert.match(missing.json.error, /не найден/);

  const uploaded = await postForm(base, fileQuery({
    quarter: 'Квартал 7', house: '7.3', section: 'АР', version: '1',
  }), formWith('21.08_2025-7.3-АР изм.1.pdf'));
  const blocked = await deleteCall(base, `/api/uploads/documents/${uploaded.json.record.document_id}`);
  assert.equal(blocked.status, 409);
  assert.match(blocked.json.error, /обрабатывается/);
  assert.equal((await call(base, '/api/uploads/documents/doc_ar1')).status, 405);
});

test('загрузки: дом и квартал удаляются через «Чертежи» со всеми документами', async (t) => {
  const { base, state } = await startDemo(t);
  const house = await deleteCall(base, `/api/uploads/objects?${new URLSearchParams({ quarter: 'Квартал 7', house: '7.3' })}`);
  assert.equal(house.status, 200);
  assert.equal(house.json.kind, 'house');
  assert.equal(state.deleted.at(-1).path, '/delete-house');
  assert.deepEqual(state.deleted.at(-1).request, { development_id: 'dev_7', house_id: 'house_73' });
  assert.deepEqual(house.json.tree.quarters.find((quarter) => quarter.name === 'Квартал 7').houses, []);

  const missingHouse = await deleteCall(base, `/api/uploads/objects?${new URLSearchParams({ quarter: 'Квартал 7', house: 'нет' })}`);
  assert.equal(missingHouse.status, 404);

  const quarter = await deleteCall(base, `/api/uploads/objects?${new URLSearchParams({ quarter: 'Квартал 1' })}`);
  assert.equal(quarter.status, 200);
  assert.equal(quarter.json.kind, 'quarter');
  assert.equal(state.deleted.at(-1).path, '/delete-development');
  assert.deepEqual(state.deleted.at(-1).request, { development_id: 'dev_12' });
  assert.deepEqual(quarter.json.tree.quarters.map((item) => item.name), ['Квартал 7']);

  const missingQuarter = await deleteCall(base, `/api/uploads/objects?${new URLSearchParams({ quarter: 'Квартал 9' })}`);
  assert.equal(missingQuarter.status, 404);
  assert.equal((await call(base, `/api/uploads/objects?quarter=${encodeURIComponent('Квартал 7')}`)).status, 405);
});

test('документы: чужой путь и отсутствующий файл не отдаются, чужой хост не проходит', async (t) => {
  const { base } = await startDemo(t);
  const outside = await call(base, `/api/documents/${encodeURIComponent('Квартал 7')}/..%2f..%2fsecret.pdf`);
  assert.equal(outside.status, 400);
  assert.equal((await call(base, '/api/documents/drawings/нет.pdf')).status, 404);
  assert.equal((await call(base, '/api/documents/drawings', { method: 'POST' })).status, 405);
  const path = `/api/documents/drawings/${encodeURIComponent('21.08_2025-7.3-АР.pdf')}`;
  assert.equal((await call(base, path, { headers: { origin: 'http://evil.example' } })).status, 403);
  const { port } = new URL(base);
  assert.equal(await rawStatus(base, path, `evil.example:${port}`), 403);
  assert.equal(await rawStatus(base, '/api/uploads', `evil.example:${port}`), 403);
});
