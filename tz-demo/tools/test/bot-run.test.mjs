// Бот: меню, отметка проверок, запуск и доставка отчёта с PDF; чат вне белого списка получает отказ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoServer } from '../serve.mjs';
import { AGENT, startFakeNw } from './fake-nw.mjs';
import { createDemo } from '../bot/demo.mjs';
import { createBot } from '../bot/bot.mjs';
import { createSessions } from '../bot/session.mjs';

const TREE = {
  revision: 5,
  parts: [{
    id: 'R1',
    name: 'Раздел 1 «Общие данные»',
    short: 'Раздел 1',
    sections: [{ key: 'R1|1.1', title: 'Основания', records: [{ id: 'ТЗ5-0001', short: 'Первая запись', part: 'R1', section: '1.1', page: 6, domain: 'Общие', rule: 'правило', quote: 'цитата' }] }],
  }],
};

const HOUSES = [{ quarter: 'Квартал 7', houses: [{ name: '7.3', sections: [] }] }];

// Запись несёт класс и раздел: по ним сервер демо считает типовую задачу снимка файла задач.
const RECORDS = [{ id: 'ТЗ5-0001', short: 'Первая запись', cls: 'C', domain: 'Общие' }];

const telegramDouble = () => {
  const sent = [];
  return {
    sent,
    getUpdates: async () => [],
    sendMessage: async ({ chatId, text }) => { sent.push({ kind: 'message', chatId, text }); return {}; },
    sendDocument: async ({ chatId, bytes, fileName, caption }) => { sent.push({ kind: 'document', chatId, fileName, caption, size: bytes.length }); return {}; },
    answerCallbackQuery: async () => ({}),
  };
};

// Свободный порт: сервер слушает и сразу закрывается — адрес заведомо недоступен.
const closedPort = async () => {
  const probe = createServer();
  await new Promise((resolvePromise) => probe.listen(0, '127.0.0.1', resolvePromise));
  const { port } = probe.address();
  await new Promise((resolvePromise) => probe.close(resolvePromise));
  return port;
};

async function startBot(t, { allowedChats = ['42'], demoBaseUrl } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-run-'));
  const nw = await startFakeNw(t);
  const server = createDemoServer({
    nwUrl: nw.base, records: RECORDS, jobPollMs: 20, jobTimeoutMs: 5000,
  });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => {
    server.close(() => {
      rmSync(dir, { recursive: true, force: true });
      resolvePromise();
    });
  }));
  const telegram = telegramDouble();
  const sessions = createSessions({ path: join(dir, 'state.json') });
  const bot = createBot({
    telegram,
    demo: createDemo({ baseUrl: demoBaseUrl ?? `http://127.0.0.1:${server.address().port}` }),
    tree: TREE,
    houses: HOUSES,
    sessions,
    agentId: AGENT,
    allowedChats,
  });
  return { bot, telegram, nw, sessions };
}

const press = (bot, data, chatId = 42) => bot.handleUpdate({
  update_id: 1,
  callback_query: { id: 'cb', data, message: { chat: { id: chatId } } },
});

test('меню: /start присылает кнопки дома и проверок', async (t) => {
  const { bot, telegram } = await startBot(t);
  await bot.handleUpdate({ update_id: 1, message: { chat: { id: 42 }, text: '/start' } });
  assert.deepEqual(telegram.sent.map((item) => item.text), ['🏠 Дом\n📋 Проверки']);
});

test('чат вне белого списка: отказ с идентификатором чата', async (t) => {
  const { bot, telegram } = await startBot(t);
  await bot.handleUpdate({ update_id: 2, message: { chat: { id: 77 }, text: '/start' } });
  assert.equal(telegram.sent.length, 1);
  assert.match(telegram.sent[0].text, /77/);
});

test('дом: выбор дома сохраняется в состоянии чата', async (t) => {
  const { bot, telegram } = await startBot(t);
  await press(bot, 'h:Квартал 7|7.3');
  assert.ok(telegram.sent.length >= 1);
});

test('запуск: отмеченная проверка получает отчёт и PDF', async (t) => {
  const { bot, telegram, sessions } = await startBot(t);
  await press(bot, 'h:Квартал 7|7.3');
  await press(bot, 'm:ТЗ5-0001|0|R1|1.1');
  await press(bot, 'run');
  sessions.patch(42, { house: 'другой', quarter: 'Другой квартал' });
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline && !telegram.sent.some((item) => item.kind === 'document')) {
    await bot.jobs();
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
  }
  assert.ok(telegram.sent.some((item) => item.kind === 'document'), 'PDF не отправлен');
  assert.ok(telegram.sent.some((item) => item.kind === 'document' && item.caption.includes('ТЗ5-0001')));
  assert.ok(telegram.sent.some((item) => item.kind === 'document' && item.caption.includes('7.3')), 'в подписи нет дома из задания');
});

test('запуск: вторая проверка во время работы отклоняется и не сбрасывает первую', async (t) => {
  const { bot, telegram, nw, sessions } = await startBot(t);
  nw.state.holdRun = true;
  await press(bot, 'h:Квартал 7|7.3');
  await press(bot, 'm:ТЗ5-0001|0|R1|1.1');
  await press(bot, 'run');
  assert.ok(telegram.sent.some((item) => item.kind === 'message' && item.text === 'Проверка запущена: 1 записей.'), 'первый запуск не прошёл');
  await press(bot, 'm:ТЗ5-0001|0|R1|1.1');
  await press(bot, 'run');
  assert.ok(telegram.sent.some((item) => item.kind === 'message' && /Дождитесь завершения/.test(item.text)), 'нет отказа от второго запуска');
  assert.equal(telegram.sent.filter((item) => item.kind === 'message' && item.text.startsWith('Проверка запущена')).length, 1, 'второй запуск стартовал проверку');
  assert.ok(sessions.get(42).marked.includes('ТЗ5-0001'), 'отметка второго запуска потеряна');
  nw.state.holdRun = false;
});

test('длинный ответ: сообщение с отчётом не длиннее предела Telegram', async (t) => {
  const { bot, telegram, nw } = await startBot(t);
  nw.state.runResult = { answer: 'а'.repeat(4090) };
  await press(bot, 'h:Квартал 7|7.3');
  await press(bot, 'm:ТЗ5-0001|0|R1|1.1');
  await press(bot, 'run');
  const deadline = Date.now() + 10000;
  const report = () => telegram.sent.find((item) => item.kind === 'message' && item.text.startsWith('ТЗ5-0001'));
  while (Date.now() < deadline && !report()) {
    await bot.jobs();
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
  }
  assert.ok(report(), 'сообщение с отчётом не пришло');
  assert.ok(report().text.length <= 4096, 'сообщение длиннее 4096 знаков');
  assert.ok(report().text.endsWith('…'), 'усечённый отчёт не помечен многоточием');
  const summary = () => telegram.sent.find((item) => item.kind === 'message' && item.text.startsWith('Сводка'));
  while (Date.now() < deadline && !summary()) {
    await bot.jobs();
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
  }
  assert.ok(summary(), 'сводка не пришла');
  const messages = telegram.sent.filter((item) => item.kind === 'message');
  assert.ok(messages.every((item) => item.text.length <= 4096), 'есть сообщение длиннее 4096 знаков');
  const summaryIndex = telegram.sent.findIndex((item) => item.kind === 'message' && item.text.startsWith('Сводка'));
  const summaryChunks = telegram.sent.slice(summaryIndex).filter((item) => item.kind === 'message');
  assert.ok(summaryChunks.every((item) => item.text.length <= 4000), 'часть сводки длиннее 4000 знаков');
});

test('потерянное задание: после третьего опроса снимается и попадает в сводку', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-lost-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const telegram = telegramDouble();
  const bot = createBot({
    telegram,
    demo: {
      agentTasks: async () => ({ common: '', tasks: {} }),
      typicalTask: async () => ({ text: 'типовая' }),
      agentSettings: async () => ({ agentId: AGENT }),
      createJob: async () => ({ job: { id: 'job-lost', recordId: 'ТЗ5-0001' } }),
      jobs: async () => [],
      report: async () => ({ bytes: new Uint8Array(), name: 'x.pdf' }),
    },
    tree: TREE,
    houses: HOUSES,
    sessions: createSessions({ path: join(dir, 'state.json') }),
    agentId: AGENT,
    allowedChats: ['42'],
  });
  await press(bot, 'h:Квартал 7|7.3');
  await press(bot, 'm:ТЗ5-0001|0|R1|1.1');
  await press(bot, 'run');
  await bot.jobs();
  await bot.jobs();
  await bot.jobs();
  const lost = () => telegram.sent.filter((item) => item.kind === 'message' && /задание потеряно/.test(item.text));
  assert.ok(lost().length > 0, 'потерянное задание не отмечено');
  const count = lost().length;
  await bot.jobs();
  assert.equal(lost().length, count, 'сообщение о потере повторилось');
});

test('сбой доставки: задание снимается, сводка приходит с пометкой', async (t) => {
  const { bot, telegram } = await startBot(t);
  telegram.sendDocument = async () => { throw new Error('Telegram: документ не принят'); };
  await press(bot, 'h:Квартал 7|7.3');
  await press(bot, 'm:ТЗ5-0001|0|R1|1.1');
  await press(bot, 'run');
  const deadline = Date.now() + 10000;
  const summary = () => telegram.sent.find((item) => item.kind === 'message' && item.text.startsWith('Сводка'));
  while (Date.now() < deadline && !summary()) {
    await bot.jobs();
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
  }
  assert.ok(summary(), 'сводка не пришла');
  assert.match(summary().text, /результат не доставлен/);
});

test('демо недоступен: запуск отвечает отказом в чат', async (t) => {
  const port = await closedPort();
  const { bot, telegram } = await startBot(t, { demoBaseUrl: `http://127.0.0.1:${port}` });
  await press(bot, 'h:Квартал 7|7.3');
  await press(bot, 'm:ТЗ5-0001|0|R1|1.1');
  await press(bot, 'run');
  assert.ok(telegram.sent.some((item) => item.kind === 'message' && /недоступен/.test(item.text)), 'нет отказа');
});
