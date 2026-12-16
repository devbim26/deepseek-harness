// Клиент Bot API: опрос апдейтов, сообщение, документ, ответ на нажатие; отказ Telegram — ошибка.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createTelegram } from '../bot/telegram.mjs';

const server = async (t, handler) => {
  const calls = [];
  const http = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, body: Buffer.concat(chunks).toString('utf8') });
      handler(req, res);
    });
  });
  await new Promise((resolvePromise) => http.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => http.close(resolvePromise)));
  return { calls, baseUrl: `http://127.0.0.1:${http.address().port}` };
};

test('опрос апдейтов: смещение и ожидание уходят в адрес', async (t) => {
  const { calls, baseUrl } = await server(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: [{ update_id: 7 }] }));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  const updates = await telegram.getUpdates({ offset: 7, timeout: 25 });
  assert.deepEqual(updates, [{ update_id: 7 }]);
  assert.match(calls[0].url, /\/botTOKEN\/getUpdates\?offset=7&timeout=25$/);
});

test('сообщение: текст и разметка уходят в JSON', async (t) => {
  const { calls, baseUrl } = await server(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: 3 } }));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  await telegram.sendMessage({ chatId: 42, text: 'Привет', replyMarkup: { inline_keyboard: [] } });
  const payload = JSON.parse(calls[0].body);
  assert.equal(payload.chat_id, 42);
  assert.equal(payload.text, 'Привет');
  assert.deepEqual(payload.reply_markup, { inline_keyboard: [] });
});

test('сообщение: HTML-разметка передаётся в parse_mode', async (t) => {
  const { calls, baseUrl } = await server(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: 3 } }));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  await telegram.sendMessage({ chatId: 42, text: '<b>Ответ</b>', parseMode: 'HTML' });
  assert.equal(JSON.parse(calls[0].body).parse_mode, 'HTML');
});

test('документ: файл уходит multipart с подписью', async (t) => {
  const { calls, baseUrl } = await server(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: 4 } }));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  await telegram.sendDocument({ chatId: 42, bytes: new Uint8Array([1, 2, 3]), fileName: 'отчёт.pdf', caption: 'ТЗ5-0001' });
  assert.match(calls[0].body, /name="document"/);
  assert.match(calls[0].body, /filename="отчёт.pdf"/);
  assert.match(calls[0].body, /name="caption"/);
});

test('фотография: файл уходит multipart с подписью', async (t) => {
  const { calls, baseUrl } = await server(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: 5 } }));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  await telegram.sendPhoto({ chatId: 42, bytes: new Uint8Array([1, 2, 3]), fileName: 'image.png', caption: 'схема' });
  assert.match(calls[0].url, /\/botTOKEN\/sendPhoto$/);
  assert.match(calls[0].body, /name="photo"/);
  assert.match(calls[0].body, /filename="image\.png"/);
  assert.match(calls[0].body, /name="caption"/);
});

test('документ: вид содержимого передаётся в multipart', async (t) => {
  const { calls, baseUrl } = await server(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: 6 } }));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  await telegram.sendDocument({ chatId: 42, bytes: new Uint8Array([1, 2, 3]), fileName: 'image.png', contentType: 'image/png' });
  assert.match(calls[0].body, /name="document"/);
  assert.match(calls[0].body, /filename="image\.png"/);
  assert.match(calls[0].body, /content-type: image\/png/i);
});

test('ответ на нажатие: идентификатор уходит в JSON', async (t) => {
  const { calls, baseUrl } = await server(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: true }));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  await telegram.answerCallbackQuery({ id: 'cb-1', text: 'Готово' });
  assert.deepEqual(JSON.parse(calls[0].body), { callback_query_id: 'cb-1', text: 'Готово' });
});

test('файл: getFile возвращает путь, downloadFile скачивает байты', async (t) => {
  const { calls, baseUrl } = await server(t, (req, res) => {
    if (req.url.includes('/getFile')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: { file_id: 'f1', file_path: 'documents/file_1.pdf', file_size: 3 } }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/pdf' });
    res.end(Buffer.from([37, 80, 68]));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl: `${baseUrl}/` });
  const info = await telegram.getFile({ fileId: 'f1' });
  assert.equal(info.file_path, 'documents/file_1.pdf');
  assert.deepEqual(JSON.parse(calls[0].body), { file_id: 'f1' });
  const bytes = await telegram.downloadFile({ filePath: info.file_path });
  assert.deepEqual([...bytes], [37, 80, 68]);
  assert.match(calls[1].url, /\/file\/botTOKEN\/documents\/file_1\.pdf$/);
});

test('файл: ошибка скачивания — ошибка с описанием', async (t) => {
  const { baseUrl } = await server(t, (req, res) => {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false, description: 'file not found' }));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  await assert.rejects(() => telegram.downloadFile({ filePath: 'documents/missing.pdf' }), /file not found/);
});

test('отказ Telegram: ok не true — ошибка с описанием', async (t) => {
  const { baseUrl } = await server(t, (req, res) => {
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false, description: 'chat not found' }));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  await assert.rejects(() => telegram.sendMessage({ chatId: 42, text: 'Привет' }), /chat not found/);
});
