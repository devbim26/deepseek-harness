// Клиент «Чертежей» NW: кварталы, здания, загрузка PDF multipart и состояние разбора.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createDrawing5 } from '../bot/drawing5.mjs';

const server = async (t, handler) => {
  const calls = [];
  const http = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const call = { method: req.method, url: req.url, headers: req.headers, body };
      calls.push(call);
      handler(call, res);
    });
  });
  await new Promise((resolvePromise) => http.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => http.close(resolvePromise)));
  return { calls, baseUrl: `http://127.0.0.1:${http.address().port}/plugins/drawing5/api` };
};

test('кварталы, дома и разделы: read-only инструменты идут через /tool', async (t) => {
  const { calls, baseUrl } = await server(t, (call, res) => {
    const body = JSON.parse(call.body.toString('utf8'));
    res.writeHead(200, { 'content-type': 'application/json' });
    if (body.tool === 'list_developments') {
      res.end(JSON.stringify({ result: { json: { developments: [{ development_id: 'dev_7', name: 'Квартал 7' }] } } }));
    } else if (body.tool === 'list_houses') {
      res.end(JSON.stringify({ result: { json: { houses: [{ house_id: 'house_73', name: 'Здание 7.3' }] } } }));
    } else if (body.tool === 'list_sections') {
      res.end(JSON.stringify({ result: { json: { sections: [{ section_id: 'ar', name: 'АР', versions: [{ document_id: 'doc_1', version: 'v1', name: 'АР.pdf', status: 'ready', sheets_total: 3 }] }] } } }));
    } else {
      res.end(JSON.stringify({ result: { json: { document_id: 'doc_1', status: 'ready', section_name: 'АР', sheets_total: 3 } } }));
    }
  });
  const drawing5 = createDrawing5({ baseUrl });
  assert.deepEqual(await drawing5.listDevelopments(), [{ development_id: 'dev_7', name: 'Квартал 7' }]);
  assert.deepEqual(await drawing5.listHouses('dev_7'), [{ house_id: 'house_73', name: 'Здание 7.3' }]);
  assert.equal((await drawing5.listSections('house_73'))[0].name, 'АР');
  assert.equal((await drawing5.documentState('doc_1')).status, 'ready');
  assert.deepEqual(JSON.parse(calls[0].body.toString('utf8')), { tool: 'list_developments', args: {} });
  assert.deepEqual(JSON.parse(calls[1].body.toString('utf8')), { tool: 'list_houses', args: { development_id: 'dev_7' } });
  assert.deepEqual(JSON.parse(calls[2].body.toString('utf8')), { tool: 'list_sections', args: { house_id: 'house_73' } });
  assert.deepEqual(JSON.parse(calls[3].body.toString('utf8')), { tool: 'get_document', args: { document_id: 'doc_1' } });
});

test('создание квартала и дома: JSON уходит на роуты плагина', async (t) => {
  const { calls, baseUrl } = await server(t, (call, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    if (call.url.endsWith('/create-development')) res.end(JSON.stringify({ development_id: 'dev_8', name: 'Квартал 8' }));
    else res.end(JSON.stringify({ house_id: 'house_81', name: 'Здание 8.1' }));
  });
  const drawing5 = createDrawing5({ baseUrl });
  assert.equal((await drawing5.createDevelopment('Квартал 8')).development_id, 'dev_8');
  assert.equal((await drawing5.createHouse('dev_8', 'Здание 8.1')).house_id, 'house_81');
  assert.equal(calls[0].url, '/plugins/drawing5/api/create-development');
  assert.deepEqual(JSON.parse(calls[0].body.toString('utf8')), { name: 'Квартал 8' });
  assert.equal(calls[1].url, '/plugins/drawing5/api/create-house');
  assert.deepEqual(JSON.parse(calls[1].body.toString('utf8')), { development_id: 'dev_8', name: 'Здание 8.1' });
});

test('загрузка PDF: multipart с полем file и параметрами раздела', async (t) => {
  const { calls, baseUrl } = await server(t, (call, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ document_id: 'doc_9', status: 'processing', section: 'ОВ', version: 'v1' }));
  });
  const drawing5 = createDrawing5({ baseUrl });
  const bytes = new TextEncoder().encode('%PDF-1.7 test');
  const result = await drawing5.uploadPdf({
    developmentId: 'dev_8', houseId: 'house_81', section: 'ОВ', bytes, fileName: 'scan.pdf',
  });
  assert.equal(result.document_id, 'doc_9');
  assert.match(calls[0].url, /\/plugins\/drawing5\/api\/upload\?development_id=dev_8&house_id=house_81&section=%D0%9E%D0%92$/);
  const body = calls[0].body.toString('latin1');
  assert.match(body, /name="file"/);
  assert.match(body, /filename="scan\.pdf"/);
  assert.match(body, /%PDF-1\.7 test/);
});

test('ошибка сервера: сообщение роута попадает в ошибку клиента', async (t) => {
  const { baseUrl } = await server(t, (call, res) => {
    res.writeHead(409, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'здание с таким именем уже есть' }));
  });
  const drawing5 = createDrawing5({ baseUrl });
  await assert.rejects(() => drawing5.createHouse('dev_8', 'Здание 8.1'), /Чертежи NW: создание дома — здание с таким именем уже есть/);
});
