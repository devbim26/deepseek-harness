// Бот: добавление нового дома через «Чертежи» с загрузкой PDF, разбором и выбором дома для проверок.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBot } from '../bot/bot.mjs';
import { createLogger } from '../bot/logger.mjs';
import { createSessions } from '../bot/session.mjs';

const TREE = {
  revision: 5,
  parts: [{
    id: 'R1',
    name: 'Глава 1. Архитектурные решения',
    short: 'Глава 1',
    sections: [{
      key: 'R1|1.1',
      title: 'Основания',
      records: [{
        id: 'ТЗ5-0001', short: 'Проверка пола', part: 'R1', section: '1.1', page: 6,
        domain: 'АР', rule: 'правило', quote: 'цитата',
      }],
    }],
  }],
};

const HOUSES = [{ quarter: 'Квартал 7', houses: [{ name: '7.3', sections: [] }] }];

const PDF = new TextEncoder().encode('%PDF-1.7 test');

const fakeTelegram = () => {
  const sent = [];
  const files = new Map();
  const getFileCalls = [];
  return {
    sent,
    files,
    getFileCalls,
    sendMessage: async ({ chatId, text, replyMarkup, parseMode }) => {
      sent.push({ kind: 'message', chatId, text, replyMarkup, parseMode });
      return {};
    },
    sendPhoto: async () => ({}),
    sendDocument: async () => ({}),
    answerCallbackQuery: async () => ({}),
    getFile: async ({ fileId }) => {
      getFileCalls.push(fileId);
      return { file_id: fileId, file_path: `documents/${fileId}.pdf` };
    },
    downloadFile: async ({ filePath }) => {
      const bytes = files.get(filePath);
      if (!bytes) throw new Error(`файл ${filePath} не найден`);
      return bytes;
    },
  };
};

const fakeDrawing5 = ({
  developments = [{ development_id: 'dev_7', name: 'Квартал 7' }],
  houses = { dev_7: [{ house_id: 'house_73', name: 'Здание 7.3' }] },
  sectionsByHouse = {},
  states = ['processing', 'ready'],
  uploadError = null,
} = {}) => {
  const calls = [];
  const queue = [...states];
  const sections = new Map();
  const names = new Map();
  let docSeq = 0;
  const housesByDev = { ...houses };
  return {
    calls,
    async listDevelopments() {
      calls.push({ method: 'listDevelopments' });
      return developments.map((item) => ({ ...item }));
    },
    async listHouses(developmentId) {
      calls.push({ method: 'listHouses', developmentId });
      return (housesByDev[developmentId] ?? []).map((item) => ({ ...item }));
    },
    async listSections(houseId) {
      calls.push({ method: 'listSections', houseId });
      return (sectionsByHouse[houseId] ?? []).map((section) => ({ ...section }));
    },
    async createDevelopment(name) {
      calls.push({ method: 'createDevelopment', name });
      const created = { development_id: `dev_${developments.length + 1}`, name };
      developments.push(created);
      housesByDev[created.development_id] = [];
      return { ...created };
    },
    async createHouse(developmentId, name) {
      calls.push({ method: 'createHouse', developmentId, name });
      const created = { house_id: `house_${docSeq + 100}`, name };
      (housesByDev[developmentId] ??= []).push(created);
      return { ...created };
    },
    async uploadPdf(args) {
      calls.push({ method: 'uploadPdf', ...args });
      if (uploadError) throw new Error(uploadError);
      docSeq += 1;
      const documentId = `doc_${docSeq}`;
      const section = args.section ?? (args.fileName.includes('ОВ') ? 'ОВ' : 'АР');
      sections.set(documentId, section);
      names.set(documentId, args.fileName);
      return { document_id: documentId, status: 'processing', section, version: 'v1' };
    },
    async documentState(documentId) {
      calls.push({ method: 'documentState', documentId });
      const status = queue.shift() ?? 'ready';
      return {
        document_id: documentId,
        name: names.get(documentId) ?? 'document.pdf',
        section_name: sections.get(documentId) ?? 'АР',
        version_label: 'v1',
        sheets_total: 5,
        status,
        ...(status === 'processing' ? { progress: 'этап 2/3: страницы 43/45', pages_done: 43, pages_total: 45 } : {}),
        ...(status === 'failed' ? { error: 'битый PDF' } : {}),
      };
    },
  };
};

const fakeDemo = () => {
  const created = [];
  return {
    created,
    async agentTasks() {
      return { common: 'Общая инструкция', tasks: { 'ТЗ5-0001': { text: 'Проверь требование' } } };
    },
    async typicalTask() {
      return { text: 'Типовая задача' };
    },
    async createJob(options) {
      created.push(options);
      return { job: { id: `job-${created.length}` } };
    },
    async jobs() {
      return [];
    },
  };
};

async function startBot(t, { drawing5 = fakeDrawing5(), telegramLocal = false, logger } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-add-house-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sessions = createSessions({ path: join(dir, 'state.json') });
  const telegram = fakeTelegram();
  const demo = fakeDemo();
  const bot = createBot({
    telegram, demo, drawing5, tree: TREE, houses: HOUSES, sessions,
    agentId: 'agent-9', allowedChats: ['42'], runsDir: null, nwHistory: null, telegramLocal,
    ...(logger ? { logger } : {}),
  });
  return { bot, telegram, drawing5, sessions, demo };
}

const press = (bot, data, chatId = 42) => bot.handleUpdate({
  update_id: 1,
  callback_query: { id: 'cb', data, message: { chat: { id: chatId } } },
});

const sendText = (bot, text, chatId = 42) => bot.handleUpdate({
  update_id: 2,
  message: { chat: { id: chatId }, text },
});

const sendDocument = (bot, { fileName, caption, fileSize, fileId = 'f1' }, chatId = 42) => bot.handleUpdate({
  update_id: 3,
  message: {
    chat: { id: chatId },
    caption,
    document: {
      file_id: fileId,
      file_name: fileName,
      mime_type: /\.pdf$/i.test(fileName) ? 'application/pdf' : 'text/plain',
      ...(fileSize === undefined ? { file_size: PDF.length } : { file_size: fileSize }),
    },
  },
});

const toPdfStage = async (bot, telegram, { quarter = 'Квартал 8', name = '8.1' } = {}) => {
  telegram.files.set('documents/f1.pdf', PDF);
  await press(bot, 'addhouse');
  await press(bot, 'aq:new');
  await sendText(bot, quarter);
  await sendText(bot, name);
  assert.match(telegram.sent.at(-1).text, /Отправьте PDF-файл/);
};

test('новый дом: квартал и имя, PDF, разбор, выбор дома и запуск проверки', async (t) => {
  const drawing5 = fakeDrawing5({ states: ['processing', 'ready'] });
  const { bot, telegram, sessions, demo } = await startBot(t, { drawing5 });
  telegram.files.set('documents/f1.pdf', PDF);

  await sendText(bot, '🏠 Дом');
  assert.equal(telegram.sent.at(-1).text, 'Выберите дом');
  const addButton = telegram.sent.at(-1).replyMarkup.inline_keyboard.flat().find((item) => item.callback_data === 'addhouse');
  assert.equal(addButton.text, '➕ Добавить дом');

  await press(bot, 'addhouse');
  assert.equal(telegram.sent.at(-1).text, 'Выберите квартал');
  assert.ok(telegram.sent.at(-1).replyMarkup.inline_keyboard.flat().some((item) => item.callback_data === 'aq:dev_7'));

  await press(bot, 'aq:new');
  assert.match(telegram.sent.at(-1).text, /Введите название нового квартала/);
  await sendText(bot, 'Квартал 8');
  assert.match(telegram.sent.at(-1).text, /Введите имя нового дома/);
  await sendText(bot, '8.1');
  assert.match(telegram.sent.at(-1).text, /Здание 8\.1/);

  await sendDocument(bot, { fileName: '8.1-АР.pdf', fileId: 'f1' });
  assert.match(telegram.sent.at(-1).text, /PDF «8\.1-АР\.pdf» принят/);
  const upload = drawing5.calls.find((call) => call.method === 'uploadPdf');
  assert.equal(upload.fileName, '8.1-АР.pdf');
  assert.equal(upload.section, undefined);
  assert.equal(drawing5.calls.find((call) => call.method === 'createDevelopment').name, 'Квартал 8');
  assert.equal(drawing5.calls.find((call) => call.method === 'createHouse').name, 'Здание 8.1');

  await bot.jobs();
  assert.ok(!telegram.sent.some((item) => item.kind === 'message' && /добавлен/.test(item.text)));
  await bot.jobs();
  const added = telegram.sent.find((item) => item.kind === 'message' && /Дом 8\.1 добавлен/.test(item.text));
  assert.ok(added);
  assert.match(added.text, /раздел АР, 5 л\./);
  const list = telegram.sent.at(-1);
  assert.equal(list.text, 'Выберите дом');
  assert.ok(list.replyMarkup.inline_keyboard.flat().some((item) => item.text === '8.1' && item.callback_data === 'h:Квартал 8|8.1'));
  assert.deepEqual(sessions.houses.find('Квартал 8', '8.1').sections, [{
    mark: 'АР', domain: 'АР',
    files: [{ label: 'v1', sheets: 5, file: '8.1-АР.pdf', documentId: 'doc_1' }],
  }]);

  await press(bot, 'h:Квартал 8|8.1');
  assert.equal(sessions.get('42').quarter, 'Квартал 8');
  assert.equal(sessions.get('42').house, '8.1');
  sessions.patch('42', { marked: ['ТЗ5-0001'] });
  await sendText(bot, '▶️ Старт');
  const job = demo.created.at(-1);
  assert.ok(job);
  assert.equal(job.quarter, 'Квартал 8');
  assert.equal(job.house, '8.1');
  assert.match(job.task, /Объект: Квартал 8, дом 8\.1/);
  assert.match(job.task, /Материалы: АР — v1 \(5 л\.\)/);
});

test('новый дом в существующем квартале: раздел из подписи к PDF', async (t) => {
  const drawing5 = fakeDrawing5({ states: ['ready'] });
  const { bot, telegram } = await startBot(t, { drawing5 });
  telegram.files.set('documents/f1.pdf', PDF);
  await press(bot, 'addhouse');
  await press(bot, 'aq:dev_7');
  assert.match(telegram.sent.at(-1).text, /Квартал «Квартал 7»/);
  await sendText(bot, '8.1');
  await sendDocument(bot, { fileName: 'scan.pdf', caption: 'ОВ', fileId: 'f1' });
  const upload = drawing5.calls.find((call) => call.method === 'uploadPdf');
  assert.equal(upload.developmentId, 'dev_7');
  assert.equal(upload.section, 'ОВ');
  await bot.jobs();
  assert.match(telegram.sent.find((item) => /Дом 8\.1 добавлен/.test(item.text)).text, /раздел ОВ/);
});

test('новый дом: существующее здание в «Чертежах» переиспользуется', async (t) => {
  const drawing5 = fakeDrawing5({
    houses: { dev_7: [{ house_id: 'house_existing', name: 'Здание 8.1' }] },
    states: ['ready'],
  });
  const { bot, telegram } = await startBot(t, { drawing5 });
  telegram.files.set('documents/f1.pdf', PDF);
  await press(bot, 'addhouse');
  await press(bot, 'aq:dev_7');
  await sendText(bot, '8.1');
  await sendDocument(bot, { fileName: '8.1-АР.pdf', fileId: 'f1' });
  assert.ok(!drawing5.calls.some((call) => call.method === 'createHouse'));
  assert.equal(drawing5.calls.find((call) => call.method === 'uploadPdf').houseId, 'house_existing');
});

test('новый дом: дубль имени отклоняется, /cancel выходит из сценария', async (t) => {
  const drawing5 = fakeDrawing5();
  const { bot, telegram } = await startBot(t, { drawing5 });
  await press(bot, 'addhouse');
  await press(bot, 'aq:dev_7');
  await sendText(bot, '7.3');
  assert.match(telegram.sent.at(-1).text, /Дом 7\.3 уже есть в квартале «Квартал 7»/);
  await sendText(bot, '/cancel');
  assert.equal(telegram.sent.at(-1).text, 'Добавление дома отменено.');
  await sendText(bot, '8.1');
  assert.equal(telegram.sent.at(-1).text, 'Не понимаю команду. Выберите пункт меню.');
  assert.ok(!drawing5.calls.some((call) => call.method === 'uploadPdf'));
});

test('новый дом: /cancel на ожидании PDF не создаёт дом в «Чертежах»', async (t) => {
  const drawing5 = fakeDrawing5();
  const { bot, telegram } = await startBot(t, { drawing5 });
  await toPdfStage(bot, telegram);
  await sendText(bot, '/cancel');
  assert.equal(telegram.sent.at(-1).text, 'Добавление дома отменено.');
  assert.ok(!drawing5.calls.some((call) => call.method === 'createDevelopment'));
  assert.ok(!drawing5.calls.some((call) => call.method === 'createHouse'));
});

test('PDF: не-PDF, большой файл облачного API и превышение лимита сайта отклоняются', async (t) => {
  const drawing5 = fakeDrawing5();
  const { bot, telegram } = await startBot(t, { drawing5 });
  await toPdfStage(bot, telegram);
  await sendDocument(bot, { fileName: 'notes.txt', fileId: 'f1' });
  assert.match(telegram.sent.at(-1).text, /Нужен PDF-файл/);
  await sendDocument(bot, { fileName: 'big.pdf', fileSize: 21 * 1024 * 1024, fileId: 'f1' });
  assert.match(telegram.sent.at(-1).text, /PDF больше 20 МБ/);
  assert.equal(telegram.getFileCalls.length, 0);
  await sendDocument(bot, { fileName: 'huge.pdf', fileSize: 201 * 1024 * 1024, fileId: 'f1' });
  assert.match(telegram.sent.at(-1).text, /PDF больше 200 МБ/);
  telegram.files.set('documents/f1.pdf', new TextEncoder().encode('not a pdf'));
  await sendDocument(bot, { fileName: 'broken.pdf', fileId: 'f1' });
  assert.match(telegram.sent.at(-1).text, /не похож на PDF/);
  assert.ok(!drawing5.calls.some((call) => call.method === 'uploadPdf'));
});

test('PDF: локальный Bot API принимает файл больше 20 МБ', async (t) => {
  const drawing5 = fakeDrawing5({ states: ['ready'] });
  const { bot, telegram } = await startBot(t, { drawing5, telegramLocal: true });
  telegram.files.set('documents/f1.pdf', PDF);
  await toPdfStage(bot, telegram);
  await sendDocument(bot, { fileName: '8.1-АР.pdf', fileSize: 25 * 1024 * 1024, fileId: 'f1' });
  assert.match(telegram.sent.at(-1).text, /PDF «8\.1-АР\.pdf» принят/);
  assert.deepEqual(telegram.getFileCalls, ['f1']);
});

test('PDF: ошибка разбора возвращает ожидание PDF и позволяет прислать другой', async (t) => {
  const drawing5 = fakeDrawing5({ states: ['failed', 'ready'] });
  const { bot, telegram, sessions } = await startBot(t, { drawing5 });
  await toPdfStage(bot, telegram);
  telegram.files.set('documents/f1.pdf', PDF);
  telegram.files.set('documents/f2.pdf', PDF);
  await sendDocument(bot, { fileName: 'bad.pdf', fileId: 'f1' });
  await bot.jobs();
  assert.match(telegram.sent.at(-1).text, /не разобран: битый PDF/);
  await sendDocument(bot, { fileName: 'good.pdf', fileId: 'f2' });
  assert.match(telegram.sent.at(-1).text, /PDF «good\.pdf» принят/);
  await bot.jobs();
  assert.ok(telegram.sent.some((item) => /Дом 8\.1 добавлен/.test(item.text)));
  assert.equal(sessions.houses.find('Квартал 8', '8.1').sections.length, 1);
  assert.equal(sessions.houses.find('Квартал 8', '8.1').sections[0].files[0].file, 'good.pdf');
});

test('PDF: ошибка загрузки оставляет сценарий на ожидании PDF', async (t) => {
  const drawing5 = fakeDrawing5({ uploadError: 'сайт NW недоступен' });
  const { bot, telegram } = await startBot(t, { drawing5 });
  await toPdfStage(bot, telegram);
  telegram.files.set('documents/f1.pdf', PDF);
  await sendDocument(bot, { fileName: '8.1-АР.pdf', fileId: 'f1' });
  assert.match(telegram.sent.at(-1).text, /PDF не загружен: сайт NW недоступен/);
  await sendText(bot, 'текст');
  assert.match(telegram.sent.at(-1).text, /Пришлите PDF-файл документом/);
});

test('лог: загрузка PDF и запуск проверки пишутся в файл', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-log-flow-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const logPath = join(dir, 'logs', 'tz-bot.log');
  const logger = createLogger({ path: logPath });
  const drawing5 = fakeDrawing5({ states: ['processing', 'ready'] });
  const { bot, telegram, sessions } = await startBot(t, { drawing5, logger });
  await toPdfStage(bot, telegram);
  telegram.files.set('documents/f1.pdf', PDF);
  await sendDocument(bot, { fileName: '8.1-АР.pdf', fileId: 'f1' });
  await bot.jobs();
  await bot.jobs();
  await press(bot, 'h:Квартал 8|8.1');
  sessions.patch('42', { marked: ['ТЗ5-0001'] });
  await sendText(bot, '▶️ Старт');
  const log = readFileSync(logPath, 'utf8');
  assert.match(log, /\[INFO\] Добавление дома: получен PDF .*"fileName":"8\.1-АР\.pdf"/);
  assert.match(log, /\[INFO\] Чертежи NW: PDF загружен .*"documentId":"doc_1"/);
  assert.match(log, /\[INFO\] Чертежи NW: разбор PDF .*"progress":"этап 2\/3/);
  assert.match(log, /\[INFO\] Чертежи NW: PDF разобран, дом добавлен .*"house":"8\.1"/);
  assert.match(log, /\[INFO\] Проверка по ТЗ: запуск .*"house":"8\.1"/);
  assert.match(log, /\[INFO\] Проверка по ТЗ: задание создано .*"recordId":"ТЗ5-0001"/);
});

test('видимость домов drawing5: список «Дом» показывает дома «Чертежей» и их документацию', async (t) => {
  const drawing5 = fakeDrawing5({
    developments: [
      { development_id: 'dev_7', name: 'Квартал 7' },
      { development_id: 'dev_1', name: 'Квартал 1' },
    ],
    houses: {
      dev_7: [{ house_id: 'house_73', name: 'Здание 7.3' }],
      dev_1: [{ house_id: 'house_11', name: 'Здание 1.1' }, { house_id: 'house_13', name: 'Здание 1.3' }],
    },
    sectionsByHouse: {
      house_11: [{
        section_id: 'ar', name: 'АР', current_document_id: 'd1',
        versions: [{ document_id: 'd1', version: 'v2', name: 'АР.pdf', status: 'ready', sheets_total: 12 }],
      }],
    },
  });
  const { bot, telegram, sessions, demo } = await startBot(t, { drawing5 });
  await sendText(bot, '🏠 Дом');
  const list = telegram.sent.at(-1);
  assert.equal(list.text, 'Выберите дом');
  const flat = list.replyMarkup.inline_keyboard.flat();
  assert.ok(flat.some((item) => item.text === '1.1' && item.callback_data === 'h:Квартал 1|1.1'));
  assert.ok(flat.some((item) => item.text === '1.3' && item.callback_data === 'h:Квартал 1|1.3'));
  assert.ok(flat.some((item) => item.text === '7.3'));

  await press(bot, 'h:Квартал 1|1.1');
  assert.equal(sessions.get('42').quarter, 'Квартал 1');
  assert.equal(sessions.get('42').house, '1.1');
  const docs = telegram.sent.find((item) => item.kind === 'message' && /Документация: разделов 1, документов 1/.test(item.text));
  assert.ok(docs, 'документация выбранного дома не показана');
  assert.match(docs.text, /• АР: v2 \(12 л\.\)/);

  await sendText(bot, '📄 Документы дома');
  assert.match(telegram.sent.at(-1).text, /• АР: v2 \(12 л\.\)/);

  sessions.patch('42', { marked: ['ТЗ5-0001'] });
  await sendText(bot, '▶️ Старт');
  const job = demo.created.at(-1);
  assert.equal(job.quarter, 'Квартал 1');
  assert.equal(job.house, '1.1');
  assert.match(job.task, /Материалы: АР — v2 \(12 л\.\)/);
});
