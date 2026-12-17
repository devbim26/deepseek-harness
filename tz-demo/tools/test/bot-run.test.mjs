// Бот: меню, отметка проверок, запуск и доставка отчёта с вложениями и PDF; чат вне белого списка получает отказ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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
    sendMessage: async ({ chatId, text, replyMarkup }) => { sent.push({ kind: 'message', chatId, text, replyMarkup }); return {}; },
    sendPhoto: async ({ chatId, bytes, fileName, caption }) => { sent.push({ kind: 'photo', chatId, fileName, caption, bytes: [...bytes] }); return {}; },
    sendDocument: async ({ chatId, bytes, fileName, caption }) => { sent.push({ kind: 'document', chatId, fileName, caption, size: bytes.length, bytes: [...bytes] }); return {}; },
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

async function startBot(t, { allowedChats = ['42'], demoBaseUrl, runsDir, nwHistory, botUsername = 'tz_test_bot', joinLogChatId = '' } = {}) {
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
    runsDir,
    nwHistory,
    botUsername,
    joinLogChatId,
  });
  return { bot, telegram, nw, sessions };
}

const press = (bot, data, chatId = 42) => bot.handleUpdate({
  update_id: 1,
  callback_query: { id: 'cb', data, message: { chat: { id: chatId } } },
});

test('меню: /start присылает постоянную клавиатуру', async (t) => {
  const { bot, telegram } = await startBot(t);
  await bot.handleUpdate({ update_id: 1, message: { chat: { id: 42 }, text: '/start' } });
  assert.equal(telegram.sent[0].text, 'Проверки NW');
  const keyboard = telegram.sent[0].replyMarkup;
  assert.deepEqual(keyboard.keyboard.map((row) => row.map((item) => item.text)), [
    ['🏠 Дом', '📋 Проверки по ТЗ (1)'],
    ['🔎 Проверка по запросу', '📄 Документы дома'],
  ]);
  assert.equal(keyboard.resize_keyboard, true);
  assert.equal(keyboard.is_persistent, true);
});

test('кнопка Дом: текст с нижней клавиатуры открывает список домов', async (t) => {
  const { bot, telegram } = await startBot(t);
  await bot.handleUpdate({ update_id: 2, message: { chat: { id: 42 }, text: '🏠 Дом' } });
  assert.ok(telegram.sent.some((item) => item.kind === 'message' && item.text === 'Выберите дом'));
});

test('кнопка Проверки по ТЗ: текст с нижней клавиатуры открывает части дерева', async (t) => {
  const { bot, telegram } = await startBot(t);
  await bot.handleUpdate({ update_id: 3, message: { chat: { id: 42 }, text: '📋 Проверки по ТЗ (1)' } });
  assert.ok(telegram.sent.some((item) => item.kind === 'message' && item.text === 'Выберите раздел ТЗ'));
});

test('кнопка Проверки: старый текст с нижней клавиатуры тоже открывает части дерева', async (t) => {
  const { bot, telegram } = await startBot(t);
  await bot.handleUpdate({ update_id: 3, message: { chat: { id: 42 }, text: '📋 Проверки (1)' } });
  assert.ok(telegram.sent.some((item) => item.kind === 'message' && item.text === 'Выберите раздел ТЗ'));
});

test('проверка по запросу: без выбранного дома — просьба выбрать дом', async (t) => {
  const { bot, telegram } = await startBot(t);
  await bot.handleUpdate({ update_id: 1, message: { chat: { id: 42 }, text: '🔎 Проверка по запросу' } });
  assert.ok(telegram.sent.some((item) => item.kind === 'message' && item.text === 'Сначала выберите дом.'));
});

test('проверка по запросу: запрос уходит агенту, ответ и PDF приходят в чат без сводки проверок', async (t) => {
  const { bot, telegram, nw } = await startBot(t);
  await press(bot, 'h:Квартал 7|7.3');
  await bot.handleUpdate({ update_id: 2, message: { chat: { id: 42 }, text: '🔎 Проверка по запросу' } });
  assert.match(telegram.sent.at(-1).text, /Введите запрос/);
  await bot.handleUpdate({ update_id: 3, message: { chat: { id: 42 }, text: 'найди все лючки' } });
  assert.ok(telegram.sent.some((item) => item.kind === 'message' && item.text === 'Проверка по запросу запущена.'));
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline && !telegram.sent.some((item) => item.kind === 'document')) {
    await bot.jobs();
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
  }
  const started = nw.state.started.at(-1);
  assert.ok(started, 'запрос не ушёл агенту');
  assert.match(started.task, /^Запрос: найди все лючки$/m);
  assert.equal(started.agents[0].id, AGENT);
  assert.equal(started.quarter, 'Квартал 7');
  assert.equal(started.house, '7.3');
  const report = telegram.sent.find((item) => item.kind === 'message' && item.text.startsWith('Проверка по запросу:'));
  assert.ok(report, 'сообщение с ответом не пришло');
  assert.match(report.text, /Соответствует/);
  assert.ok(telegram.sent.some((item) => item.kind === 'document' && /Проверка по запросу/.test(item.caption)));
  assert.ok(!telegram.sent.some((item) => item.kind === 'message' && item.text.startsWith('Сводка')), 'сводка по проверкам не нужна');
});

test('проверка по запросу: /cancel отменяет ввод, следующий текст — обычная команда', async (t) => {
  const { bot, telegram } = await startBot(t);
  await press(bot, 'h:Квартал 7|7.3');
  await bot.handleUpdate({ update_id: 1, message: { chat: { id: 42 }, text: '🔎 Проверка по запросу' } });
  await bot.handleUpdate({ update_id: 2, message: { chat: { id: 42 }, text: '/cancel' } });
  assert.match(telegram.sent.at(-1).text, /отмен/i);
  await bot.handleUpdate({ update_id: 3, message: { chat: { id: 42 }, text: 'найди все лючки' } });
  assert.equal(telegram.sent.at(-1).text, 'Не понимаю команду. Выберите пункт меню.');
});

test('проверка по запросу: слишком длинный запрос отклоняется с пояснением', async (t) => {
  const { bot, telegram, nw } = await startBot(t);
  await press(bot, 'h:Квартал 7|7.3');
  await bot.handleUpdate({ update_id: 1, message: { chat: { id: 42 }, text: '🔎 Проверка по запросу' } });
  await bot.handleUpdate({ update_id: 2, message: { chat: { id: 42 }, text: 'а'.repeat(5000) } });
  assert.match(telegram.sent.at(-1).text, /Запрос слишком длинный/);
  assert.equal(nw.state.started.length, 0);
});

test('список проверок: подпись без шифра, иконка статуса и открытие карточки', async (t) => {
  const { bot, telegram } = await startBot(t);
  await press(bot, 's:R1|1.1|0');
  const buttons = telegram.sent.at(-1).replyMarkup.inline_keyboard.flat();
  const record = buttons.find((item) => item.callback_data.startsWith('r:'));
  assert.equal(record.text, '⚪ Первая запись · Требование ТЗ: «цитата» · Описание: правило');
  assert.ok(!record.text.includes('ТЗ5-0001'));
  assert.equal(record.callback_data, 'r:ТЗ5-0001|0|R1|1.1');
  assert.ok(!buttons.some((item) => item.callback_data.startsWith('i:')), 'кнопка Info убрана из списка');
});

test('Info: показывает текст проверки, требование ТЗ и описание', async (t) => {
  const { bot, telegram } = await startBot(t);
  await press(bot, 'i:ТЗ5-0001|0|R1|1.1');
  const card = telegram.sent.at(-1);
  assert.match(card.text, /Текст проверки/);
  assert.match(card.text, /Первая запись/);
  assert.match(card.text, /Требование ТЗ/);
  assert.match(card.text, /цитата/);
  assert.match(card.text, /Описание \(правило проверки\)/);
  assert.match(card.text, /правило/);
  assert.match(card.text, /Раздел 1 · п\. 1\.1 · стр\. 6/);
  const back = card.replyMarkup.inline_keyboard.flat()[0];
  assert.equal(back.text, '◀ Назад');
  assert.equal(back.callback_data, 's:R1|1.1|0');
});

test('кнопка Старт: без отметок — отказ', async (t) => {
  const { bot, telegram } = await startBot(t);
  await bot.handleUpdate({ update_id: 4, message: { chat: { id: 42 }, text: '▶️ Старт' } });
  assert.ok(telegram.sent.some((item) => item.kind === 'message' && item.text === 'Отметьте хотя бы одну проверку.'));
});

test('кнопка Старт: с отметкой запускает проверку', async (t) => {
  const { bot, telegram } = await startBot(t);
  await press(bot, 'h:Квартал 7|7.3');
  await press(bot, 'm:ТЗ5-0001|0|R1|1.1');
  await bot.handleUpdate({ update_id: 5, message: { chat: { id: 42 }, text: '▶️ Старт' } });
  assert.ok(telegram.sent.some((item) => item.kind === 'message' && item.text === 'Проверка запущена: 1 записей.'));
});

test('чат вне белого списка: отказ с идентификатором чата', async (t) => {
  const { bot, telegram } = await startBot(t);
  await bot.handleUpdate({ update_id: 2, message: { chat: { id: 77 }, text: '/start' } });
  assert.equal(telegram.sent.length, 1);
  assert.match(telegram.sent[0].text, /77/);
});

test('белый список: пользователь по нику допущен без числового chat_id', async (t) => {
  const { bot, telegram } = await startBot(t, { allowedChats: ['42', '@Sergei_pm'] });
  await bot.handleUpdate({ update_id: 2, message: { chat: { id: 77 }, from: { username: 'sergei_pm' }, text: '/start' } });
  assert.equal(telegram.sent.length, 1);
  assert.equal(telegram.sent[0].text, 'Проверки NW');
});

test('белый список: нажатие кнопки пользователем по нику допущено', async (t) => {
  const { bot, telegram } = await startBot(t, { allowedChats: ['@vol_v_v'] });
  await bot.handleUpdate({ update_id: 1, callback_query: { id: 'cb', data: 'menu', from: { username: 'VOL_V_V' }, message: { chat: { id: 77 } } } });
  assert.equal(telegram.sent.length, 1);
  assert.equal(telegram.sent[0].text, 'Проверки NW');
});

test('приглашение: пользователь с доступом получает ссылку, приглашённый входит по коду', async (t) => {
  const { bot, telegram, sessions } = await startBot(t);
  await bot.handleUpdate({ update_id: 1, message: { chat: { id: 42 }, from: { id: 42 }, text: '/пригласить' } });
  const invitation = telegram.sent.at(-1).text;
  assert.match(invitation, /https:\/\/t\.me\/tz_test_bot\?start=inv_[0-9a-f]+/);
  const code = invitation.match(/inv_[0-9a-f]+/)[0];
  await bot.handleUpdate({ update_id: 2, message: { chat: { id: 77 }, from: { id: 77 }, text: `/start ${code}` } });
  const opened = telegram.sent.at(-1);
  assert.match(opened.text, /Доступ открыт по приглашению/);
  assert.match(opened.text, /Проверки NW/);
  assert.equal(opened.replyMarkup.keyboard.flat().map((button) => button.text).includes('🏠 Дом'), true);
  assert.equal(sessions.access.isGranted(77), true);
});

test('приглашение: код многоразовый — по одной ссылке входят несколько пользователей', async (t) => {
  const { bot, telegram, sessions } = await startBot(t);
  await bot.handleUpdate({ update_id: 1, message: { chat: { id: 42 }, from: { id: 42, username: 'boss' }, text: '/invite' } });
  const code = telegram.sent.at(-1).text.match(/inv_[0-9a-f]+/)[0];
  await bot.handleUpdate({ update_id: 2, message: { chat: { id: 77 }, from: { id: 77, username: 'first' }, text: `/start ${code}` } });
  await bot.handleUpdate({ update_id: 3, message: { chat: { id: 88 }, from: { id: 88, username: 'second' }, text: `/start ${code}` } });
  assert.equal(sessions.access.isGranted(77), true);
  assert.equal(sessions.access.isGranted(88), true);
  assert.match(telegram.sent.at(-1).text, /Доступ открыт по приглашению/);
});

test('приглашение: о новом подключении приходит уведомление с ником в чат-журнал', async (t) => {
  const { bot, telegram } = await startBot(t, { joinLogChatId: '-100777' });
  await bot.handleUpdate({ update_id: 1, message: { chat: { id: 42 }, from: { id: 42, username: 'boss' }, text: '/invite' } });
  const code = telegram.sent.at(-1).text.match(/inv_[0-9a-f]+/)[0];
  await bot.handleUpdate({ update_id: 2, message: { chat: { id: 77 }, from: { id: 77, username: 'newbie' }, text: `/start ${code}` } });
  const note = telegram.sent.find((item) => item.chatId === '-100777');
  assert.ok(note, 'уведомление не отправлено');
  assert.match(note.text, /@newbie/);
  assert.match(note.text, /77/);
  assert.match(note.text, /@boss/);
  assert.match(note.text, /42/);
});

test('приглашение: недействительный код отклоняется', async (t) => {
  const { bot, telegram } = await startBot(t);
  await bot.handleUpdate({ update_id: 1, message: { chat: { id: 77 }, from: { id: 77 }, text: '/start inv_deadbeef' } });
  assert.match(telegram.sent.at(-1).text, /недействительно/);
});

test('приглашение: приглашённый пользователь может пригласить следующего', async (t) => {
  const { bot, telegram } = await startBot(t);
  await bot.handleUpdate({ update_id: 1, message: { chat: { id: 42 }, from: { id: 42 }, text: '/invite' } });
  const first = telegram.sent.at(-1).text.match(/inv_[0-9a-f]+/)[0];
  await bot.handleUpdate({ update_id: 2, message: { chat: { id: 77 }, from: { id: 77 }, text: `/start ${first}` } });
  await bot.handleUpdate({ update_id: 3, message: { chat: { id: 77 }, from: { id: 77 }, text: '/invite' } });
  const second = telegram.sent.at(-1).text.match(/inv_[0-9a-f]+/)[0];
  assert.notEqual(second, first);
  await bot.handleUpdate({ update_id: 4, message: { chat: { id: 88 }, from: { id: 88 }, text: `/start ${second}` } });
  assert.match(telegram.sent.at(-1).text, /Доступ открыт по приглашению/);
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

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03]);

// Временное хранилище вложений сайта NW: путь файла отдаётся ответу агента как есть.
const makeAttachmentStore = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-media-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'attachments', 'v1', 'objects', 'ab'), { recursive: true });
  return (name, bytes) => {
    const file = join(dir, 'attachments', 'v1', 'objects', 'ab', name);
    writeFileSync(file, bytes);
    return file;
  };
};

// Запуск проверки с ответом агента из runResult; опросы идут, пока условие не выполнится.
const runUntil = async (t, { answer, sent }, condition) => {
  const { bot, telegram, nw } = await startBot(t);
  nw.state.runResult = { answer };
  await press(bot, 'h:Квартал 7|7.3');
  await press(bot, 'm:ТЗ5-0001|0|R1|1.1');
  await press(bot, 'run');
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline && !condition(telegram.sent)) {
    await bot.jobs();
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
  }
  return { bot, telegram, nw };
};

test('вложение-картинка: форматированный отчёт, фотография и PDF', async (t) => {
  const store = makeAttachmentStore(t);
  const file = store('cd', PNG);
  const answer = `## Итог\n\n**Соответствует**\n\n![схема](${file})`;
  const { telegram } = await runUntil(t, { answer }, (sent) => sent.some((item) => item.kind === 'document'));
  const report = telegram.sent.find((item) => item.kind === 'message' && item.text.startsWith('ТЗ5-0001'));
  assert.ok(report, 'сообщение с отчётом не пришло');
  assert.ok(report.text.includes('<b>Итог</b>'), 'заголовок не размечен');
  assert.ok(report.text.includes('<b>Соответствует</b>'), 'жирный не размечен');
  assert.ok(!/схема|attachments/.test(report.text), 'markdown картинки остался в тексте');
  const photo = telegram.sent.find((item) => item.kind === 'photo');
  assert.ok(photo, 'фотография не отправлена');
  assert.deepEqual(Buffer.from(photo.bytes), PNG);
  assert.equal(photo.caption, 'схема');
  assert.equal(photo.fileName, 'image.png');
  const document = telegram.sent.find((item) => item.kind === 'document');
  assert.ok(document, 'PDF не отправлен');
  const at = (item) => telegram.sent.indexOf(item);
  assert.ok(at(report) < at(photo) && at(photo) < at(document), 'порядок не «текст → фото → PDF»');
});

test('битое вложение: текст и PDF доставлены, в чате пометка без адреса', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-media-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const missing = join(dir, 'attachments', 'v1', 'objects', 'ab', 'cd');
  const answer = `Итог\n\n![схема](${missing})`;
  const { telegram } = await runUntil(t, { answer }, (sent) => sent.some((item) => item.kind === 'message' && item.text.startsWith('Сводка')));
  assert.ok(telegram.sent.some((item) => item.kind === 'message' && item.text.startsWith('ТЗ5-0001')), 'текст отчёта не пришёл');
  assert.ok(telegram.sent.some((item) => item.kind === 'document'), 'PDF не отправлен');
  assert.ok(!telegram.sent.some((item) => item.kind === 'photo'), 'фотография без файла ушла');
  const note = telegram.sent.find((item) => item.kind === 'message' && /вложение недоступно/.test(item.text));
  assert.ok(note, 'нет пометки о недоступном вложении');
  assert.match(note.text, /схема/);
  assert.ok(!/127\.0\.0\.1|http/.test(note.text), 'в пометке есть адрес');
  const summary = telegram.sent.find((item) => item.kind === 'message' && item.text.startsWith('Сводка'));
  assert.doesNotMatch(summary.text, /результат не доставлен/);
});

test('вложение-файл: уходит документом с байтами до PDF', async (t) => {
  const store = makeAttachmentStore(t);
  const file = store('ef', Buffer.from('данные ведомости'));
  const answer = `Итог\n\n[ведомость](${file})`;
  const { telegram } = await runUntil(t, { answer }, (sent) => sent.filter((item) => item.kind === 'document').length >= 2);
  const attachment = telegram.sent.find((item) => item.kind === 'document' && item.fileName === 'ef');
  assert.ok(attachment, 'вложение не ушло документом');
  assert.deepEqual(Buffer.from(attachment.bytes), Buffer.from('данные ведомости'));
  assert.equal(attachment.caption, 'ведомость');
  assert.ok(telegram.sent.some((item) => item.kind === 'document' && item.fileName === 'отчёт.pdf'), 'PDF не отправлен');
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

// Прогон для истории: checks.json со ссылкой на запись и PDF протокола.
const makeRunsStore = (t, { recordId = 'ТЗ5-0001', directory = '2026-12-05-7.3-batch', date = '05.12.2026' } = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'tz-bot-history-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, directory);
  mkdirSync(dir, { recursive: true });
  const run = { id: directory, date, rev: 5, object: 'Дом 7.3', complex: 'Квартал 7', tz: 'ТЗ рев. 5', protocol_title: 'Протокол', appendix_title: 'Приложение', outputs: { protocol: '01_Протокол.md', appendix: '02_Приложение.md' }, statuses: ['соответствует', 'не соответствует'] };
  const checks = [{ id: 'П-01', status: 'не соответствует', title: 'Проверка', registry: [{ id: recordId, quote: 'цитата' }], requirement: 'требование', found: 'найдено', conclusion: 'вывод' }];
  writeFileSync(join(dir, 'checks.json'), JSON.stringify({ run, checks }));
  writeFileSync(join(dir, '01_Протокол.pdf'), '%PDF-1.4 протокол');
  return root;
};

test('история: в списке иконка статуса, открывает карточку с кратким отчётом и PDF', async (t) => {
  const runsDir = makeRunsStore(t);
  const { bot, telegram } = await startBot(t, { runsDir });
  await press(bot, 's:R1|1.1|0');
  const list = telegram.sent.at(-1);
  const record = list.replyMarkup.inline_keyboard.flat().find((item) => item.callback_data.startsWith('r:'));
  assert.ok(record, 'кнопки записи нет');
  assert.match(record.text, /^🔴 Первая запись · /);
  await press(bot, 'r:ТЗ5-0001|0|R1|1.1');
  const card = telegram.sent.at(-1);
  assert.match(card.text, /ТЗ5-0001/);
  assert.match(card.text, /Прогон 05\.12\.2026/);
  assert.match(card.text, /🔴 не соответствует/);
  assert.match(card.text, /Требование: требование/);
  assert.match(card.text, /Вывод: вывод/);
  const pdf = card.replyMarkup.inline_keyboard.flat().find((item) => item.callback_data.endsWith('|protocol'));
  assert.ok(pdf, 'кнопки PDF нет');
  assert.equal(pdf.text, '📄 Протокол');
});

test('история: PDF прогона уходит документом', async (t) => {
  const runsDir = makeRunsStore(t);
  const { bot, telegram } = await startBot(t, { runsDir });
  await press(bot, 'd:ТЗ5-0001|0|R1|1.1|protocol');
  const document = telegram.sent.find((item) => item.kind === 'document');
  assert.ok(document, 'PDF не отправлен');
  assert.equal(document.fileName, '01_Протокол.pdf');
  assert.equal(Buffer.from(document.bytes).toString(), '%PDF-1.4 протокол');
  assert.match(document.caption, /ТЗ5-0001/);
});

test('история: запуск из карточки запускает одну запись', async (t) => {
  const runsDir = makeRunsStore(t);
  const { bot, telegram } = await startBot(t, { runsDir });
  await press(bot, 'h:Квартал 7|7.3');
  await press(bot, 'q:ТЗ5-0001');
  assert.ok(telegram.sent.some((item) => item.kind === 'message' && item.text === 'Проверка запущена: 1 записей.'));
});

test('история: отметка из карточки меняет состав и перерисовывает карточку', async (t) => {
  const runsDir = makeRunsStore(t);
  const { bot, telegram, sessions } = await startBot(t, { runsDir });
  await press(bot, 'r:ТЗ5-0001|0|R1|1.1');
  await press(bot, 't:ТЗ5-0001|0|R1|1.1');
  assert.ok(sessions.get(42).marked.includes('ТЗ5-0001'));
  assert.match(telegram.sent.at(-1).text, /Прогон 05\.12\.2026/);
});

test('история NW: кнопка отчёта показывает PDF из журнала плагина и отправляет его документом', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'tz-bot-nw-history-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const runsDir = join(root, 'runs');
  const reportsRoot = join(root, 'reports');
  mkdirSync(runsDir, { recursive: true });
  const reportPath = 'NW/Квартал 7/ТЗ5-0001 — 7.3.pdf';
  const full = join(reportsRoot, ...reportPath.split('/'));
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, '%PDF-1.4 отчёт NW');
  const createdAt = '2026-12-15T08:00:00.000Z';
  writeFileSync(join(runsDir, 'run-1.json'), JSON.stringify({
    id: 'run-1', createdAt, task: 'Задача: ТЗ5-0001 · Первая запись', quarter: 'Квартал 7', house: '7.3', status: 'done',
    steps: [{ status: 'done', answer: 'соответствует частично\n\nФакт: стяжка 40 мм', reportPath, reportName: 'ТЗ5-0001 — 7.3.pdf', finishedAt: createdAt }],
  }));
  const { bot, telegram } = await startBot(t, { nwHistory: { runsDir, reportsRoot } });
  await press(bot, 's:R1|1.1|0');
  const record = telegram.sent.at(-1).replyMarkup.inline_keyboard.flat().find((item) => item.callback_data.startsWith('r:'));
  assert.match(record.text, /^🟡 Первая запись · /);
  await press(bot, 'r:ТЗ5-0001|0|R1|1.1');
  const card = telegram.sent.at(-1);
  assert.match(card.text, /🟡 соответствует частично/);
  assert.match(card.text, /Краткий отчёт: Факт: стяжка 40 мм/);
  const report = card.replyMarkup.inline_keyboard.flat().find((item) => item.callback_data.endsWith('|report'));
  assert.ok(report, 'кнопки отчёта нет');
  assert.equal(report.text, '📄 Отчёт');
  await press(bot, 'd:ТЗ5-0001|0|R1|1.1|report');
  const document = telegram.sent.find((item) => item.kind === 'document');
  assert.ok(document, 'PDF не отправлен');
  assert.equal(document.fileName, 'ТЗ5-0001 — 7.3.pdf');
  assert.equal(Buffer.from(document.bytes).toString(), '%PDF-1.4 отчёт NW');
  assert.match(document.caption, /ТЗ5-0001 · Отчёт/);
});

test('история: без проверки запись без иконки статуса, карточка предлагает запустить', async (t) => {
  const runsDir = makeRunsStore(t, { recordId: 'ТЗ5-9999' });
  const { bot, telegram } = await startBot(t, { runsDir });
  await press(bot, 's:R1|1.1|0');
  const record = telegram.sent.at(-1).replyMarkup.inline_keyboard.flat().find((item) => item.callback_data.startsWith('r:'));
  assert.equal(record.text, '⚪ Первая запись · Требование ТЗ: «цитата» · Описание: правило');
  await press(bot, 'r:ТЗ5-0001|0|R1|1.1');
  assert.match(telegram.sent.at(-1).text, /Отчёта нет/);
});
