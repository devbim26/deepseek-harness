// Telegram-бот «Проверки NW»: меню, дерево требований ТЗ с отметками, запуск проверок и доставка результатов.
// Модуль связывает клиентов Telegram и демо; расчёт проверки лежит в tree.mjs, prompt.mjs и demo.mjs.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findRecord } from './tree.mjs';
import { PROMPT_LIMIT, buildPrompt, buildQueryPrompt } from './prompt.mjs';
import {
  mainKeyboard, housesKeyboard, partsKeyboard, recordsKeyboard, reportCardKeyboard, sectionsKeyboard, infoKeyboard,
} from './keyboard.mjs';
import { renderReport, reportCard, summaryHtml, infoCard } from './format.mjs';
import { indexRuns, readNwRuns, readRuns } from './runs.mjs';

/**
 * Разбор адреса кнопки: команда до «:», аргументы через «|».
 * @param {string} data значение `callback_data`.
 * @returns {{command: string, args: string[]}} команда и аргументы.
 */
export const parseCallback = (data) => {
  const text = String(data ?? '');
  const separator = text.indexOf(':');
  const command = separator === -1 ? text : text.slice(0, separator);
  const tail = separator === -1 ? '' : text.slice(separator + 1);
  return { command, args: tail ? tail.split('|') : [] };
};

/**
 * Признак кнопки «Проверки по ТЗ» в нижней клавиатуре: прежний текст «Проверки» тоже принимается.
 * @param {string} text текст сообщения.
 * @returns {boolean} true для кнопки проверок.
 */
const isChecksButton = (text) => text === '📋 Проверки' || text.startsWith('📋 Проверки (')
  || text === '📋 Проверки по ТЗ' || text.startsWith('📋 Проверки по ТЗ (');

/** Предел вердикта в сводке: длинная первая строка ответа усекается. */
const VERDICT_LIMIT = 300;

/**
 * Вердикт из ответа агента: первая строка, усечённая до предела вердикта.
 * @param {string} answer ответ агента.
 * @returns {string} вердикт или «не проверено».
 */
const verdictOf = (answer) => {
  const first = String(answer ?? '').trim().split('\n')[0] ?? '';
  if (!first) return 'не проверено';
  const chars = Array.from(first);
  return chars.length > VERDICT_LIMIT ? `${chars.slice(0, VERDICT_LIMIT - 1).join('')}…` : first;
};

/** Предел текста одного сообщения при разбиении сводки. */
const CHUNK_LIMIT = 4000;

/** Сколько опросов подряд задание может отсутствовать в списке демо, прежде чем считаться потерянным. */
const LOST_AFTER_POLLS = 3;

/** Предел подписи к фотографии или документу в Telegram. */
const CAPTION_LIMIT = 1024;

/** Предел числа вложений одного отчёта: лишние пропускаются с пометкой в stderr. */
const MEDIA_LIMIT = 10;

/** Предельный размер фотографии: больше — вложение уходит документом. */
const PHOTO_BYTES_LIMIT = 10 * 1024 * 1024;

/** Расширение имени фотографии по виду содержимого: в хранилище вложений файлы лежат без расширения. */
const IMAGE_EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };

/**
 * Подпись вложения: alt из ответа агента, усечённый до предела подписи Telegram.
 * @param {string} alt подпись из markdown картинки или ссылки.
 * @returns {string} подпись не длиннее `CAPTION_LIMIT`.
 */
const captionOf = (alt) => {
  const chars = Array.from(String(alt ?? '').trim());
  return chars.length > CAPTION_LIMIT ? `${chars.slice(0, CAPTION_LIMIT - 1).join('')}…` : chars.join('');
};

/**
 * Имя файла вложения: для картинки — по виду содержимого, для документа — последний сегмент пути.
 * @param {{path: string, kind: 'image' | 'file'}} item вложение из отчёта.
 * @param {string} contentType вид содержимого, который определило демо.
 * @returns {string} имя файла для Telegram.
 */
const mediaName = (item, contentType) => {
  if (item.kind === 'image') return `image.${IMAGE_EXTENSIONS[contentType] ?? 'png'}`;
  return item.path.split('/').at(-1) || 'attachment.bin';
};

/**
 * Разбить текст на части не длиннее предела по границам строк.
 * @param {string} text исходный текст.
 * @returns {string[]} части сообщения.
 */
const chunksOf = (text) => {
  const chunks = [];
  let current = '';
  const flush = () => {
    if (!current) return;
    chunks.push(current);
    current = '';
  };
  for (const line of String(text).split('\n')) {
    let rest = line;
    while (rest.length > CHUNK_LIMIT) {
      flush();
      chunks.push(rest.slice(0, CHUNK_LIMIT));
      rest = rest.slice(CHUNK_LIMIT);
    }
    if (current && current.length + 1 + rest.length > CHUNK_LIMIT) flush();
    current = current ? `${current}\n${rest}` : rest;
  }
  flush();
  return chunks;
};

/**
 * Бот: состояние чатов, навигация по дереву, запуск проверок и доставка результатов.
 * @param {object} options клиенты, дерево, дома, состояние, агент и белый список чатов.
 * @returns {object} обработчики апдейтов и опрос заданий.
 */
export const createBot = ({ telegram, demo, tree, houses, sessions, agentId, allowedChats, runsDir, nwHistory, botUsername = '', joinLogChatId = '' }) => {
  const active = new Map();
  const missing = new Map();
  const rows = new Map();
  // Чаты, ожидающие текст свободного запроса после кнопки «Проверка по запросу».
  const pendingQueries = new Set();
  // Белый список: числовые идентификаторы чатов и ники пользователей («@ник» или «ник», регистр не важен).
  const entries = allowedChats.map((entry) => String(entry).trim()).filter(Boolean);
  const allowed = new Set(entries.filter((entry) => /^-?\d+$/.test(entry)));
  const allowedUsers = new Set(entries.filter((entry) => !/^-?\d+$/.test(entry)).map((entry) => entry.replace(/^@/, '').toLowerCase()));
  const userOf = (update) => String(update.message?.from?.username ?? update.callback_query?.from?.username ?? '').toLowerCase();
  const userIdOf = (update) => update.message?.from?.id ?? update.callback_query?.from?.id;
  // Доступ дают белый список (чат, числовой id или ник) и постоянные разрешения по приглашениям в состоянии.
  const isAllowed = (update, chatId) => {
    if (allowed.has(String(chatId))) return true;
    const userId = userIdOf(update);
    if (userId !== undefined && (allowed.has(String(userId)) || sessions.access.isGranted(userId))) return true;
    const username = userOf(update);
    return username !== '' && allowedUsers.has(username);
  };

  // Подпись пользователя для уведомления о новом доступе: ник, иначе имя и id.
  const userLabel = (from) => {
    const username = from?.username ? `@${from.username}` : '';
    const name = [from?.first_name, from?.last_name].filter(Boolean).join(' ');
    const label = username || name || 'без имени';
    return from?.id === undefined ? label : `${label} (id ${from.id})`;
  };

  // Уведомление в отдельный чат/группу о каждом новом подключении по приглашению.
  const notifyJoin = async (invite, from) => {
    if (!joinLogChatId) return;
    const inviter = invite.inviterUsername
      ? `@${invite.inviterUsername} (id ${invite.inviter})`
      : `id ${invite.inviter}`;
    try {
      await telegram.sendMessage({
        chatId: joinLogChatId,
        text: `Новый доступ по приглашению: ${userLabel(from)}\nПригласил: ${inviter}`,
      });
    } catch (error) {
      process.stderr.write(`Бот: уведомление о новом доступе не отправлено: ${error instanceof Error ? error.message : String(error)}\n`);
    }
  };

  // История проверок читается из прогонов заново при каждом показе: новые прогоны видны без перезапуска.
  const reportsOf = () => {
    const runs = [];
    if (runsDir) runs.push(...readRuns(runsDir));
    if (nwHistory) runs.push(...readNwRuns(nwHistory));
    return indexRuns(runs);
  };

  const chatOf = (update) => update.message?.chat?.id ?? update.callback_query?.message?.chat?.id;
  const sectionOf = (key) => {
    const [partId] = String(key).split('|');
    const part = tree.parts.find((item) => item.id === partId);
    return part?.sections.find((item) => item.key === key);
  };
  const houseOf = (name) => houses.flatMap((quarter) => quarter.houses).find((item) => item.name === name);

  const reply = async (chatId, text, replyMarkup, parseMode) => {
    await telegram.sendMessage({
      chatId,
      text,
      ...(replyMarkup ? { replyMarkup } : {}),
      ...(parseMode ? { parseMode } : {}),
    });
  };

  // Меню внизу чата: постоянная клавиатура с домом, проверками и запуском отмеченных.
  const checksTotal = tree.parts.reduce(
    (total, part) => total + part.sections.reduce((sum, section) => sum + section.records.length, 0),
    0,
  );
  const showMenu = async (chatId) => {
    await reply(chatId, 'Проверки NW', mainKeyboard(checksTotal));
  };

  // Приглашение: многоразовый код для входа по ссылке t.me/<бот>?start=<код>; приглашать может любой с доступом.
  const showInvite = async (chatId, inviterUsername = '') => {
    const code = `inv_${randomBytes(6).toString('hex')}`;
    sessions.access.createInvite(code, chatId, inviterUsername);
    const link = botUsername ? `https://t.me/${botUsername}?start=${code}` : '';
    await reply(chatId, [
      'Приглашение (многоразовое):',
      ...(link ? [link] : []),
      `Код: ${code}`,
      `Коллега открывает бота по ссылке и нажимает «Запустить»; без ссылки — отправляет боту /start ${code}. Ссылку можно отправлять нескольким людям.`,
    ].join('\n'));
  };

  const showHouses = async (chatId) => {
    await reply(chatId, 'Выберите дом', housesKeyboard(houses));
  };

  const showParts = async (chatId) => {
    await reply(chatId, 'Выберите раздел ТЗ', partsKeyboard(tree.parts));
  };

  const showSections = async (chatId, partId) => {
    const part = tree.parts.find((item) => item.id === partId);
    if (!part) return;
    await reply(chatId, `${part.short} · ${part.name}`, sectionsKeyboard(part));
  };

  const showRecords = async (chatId, key) => {
    const section = sectionOf(key);
    if (!section) return;
    const session = sessions.get(chatId);
    await reply(chatId, `${section.title} · ${section.records.length} проверок`, recordsKeyboard(section, session.marked, reportsOf()));
  };

  // Карточка записи: последняя проверка из истории прогонов, PDF, запуск и отметка.
  const showReport = async (chatId, recordId, page, partId, number) => {
    const record = findRecord(tree, recordId);
    if (!record) return;
    const entry = reportsOf().get(recordId) ?? null;
    await reply(
      chatId,
      reportCard(record, entry),
      reportCardKeyboard({ recordId, entry, partId, number, page, marked: sessions.get(chatId).marked.includes(recordId) }),
      'HTML',
    );
  };

  // Карточка Info: формулировка проверки, требование ТЗ, описание (правило) и источник.
  const showInfo = async (chatId, recordId, page, partId, number) => {
    const record = findRecord(tree, recordId);
    if (!record) return;
    const part = tree.parts.find((item) => item.id === partId) ?? tree.parts.find((item) => item.id === record.part);
    await reply(chatId, infoCard(record, part), infoKeyboard({ partId: partId ?? record.part, number, page }), 'HTML');
  };

  const DOC_LABELS = { report: 'Отчёт', protocol: 'Протокол', appendix: 'Приложение' };

  // PDF прогона отдаётся из каталога runs или из опубликованных отчётов NW: файл проверки, а не отчёт агента из демо.
  const sendRunDocument = async (chatId, recordId, kind) => {
    const entry = reportsOf().get(recordId);
    const name = entry?.documents?.[kind];
    if (!entry || !name || !entry.files[kind]) {
      await notify(chatId, `${recordId}: PDF не найден`);
      return;
    }
    const path = entry.paths?.[kind] ?? (runsDir && entry.directory ? join(runsDir, entry.directory, name) : '');
    if (!path) {
      await notify(chatId, `${recordId}: PDF не найден`);
      return;
    }
    const bytes = readFileSync(path);
    await telegram.sendDocument({
      chatId,
      bytes,
      fileName: name,
      caption: `${recordId} · ${DOC_LABELS[kind] ?? kind} · ${entry.run.date}`,
      contentType: 'application/pdf',
    });
  };

  const flipMark = (chatId, recordId) => {
    const session = sessions.get(chatId);
    const marked = session.marked.includes(recordId)
      ? session.marked.filter((item) => item !== recordId)
      : [...session.marked, recordId];
    sessions.patch(chatId, { marked });
  };

  const toggle = async (chatId, recordId, page, key) => {
    flipMark(chatId, recordId);
    await showRecords(chatId, key);
  };

  const toggleAndReport = async (chatId, recordId, page, partId, number) => {
    flipMark(chatId, recordId);
    await showReport(chatId, recordId, page, partId, number);
  };

  // Кнопка «Проверка по запросу»: просит текст запроса; без выбранного дома запрос не принимается.
  const askQuery = async (chatId) => {
    const session = sessions.get(chatId);
    if (!houseOf(session.house)) {
      await reply(chatId, 'Сначала выберите дом.');
      return;
    }
    pendingQueries.add(chatId);
    await reply(chatId, 'Введите запрос для поиска по документации дома, например: «найди все лючки». Отмена — /cancel.');
  };

  // Свободный запрос уходит выбранному агенту NW отдельным заданием демо-сервера.
  const submitQuery = async (chatId, query) => {
    const session = sessions.get(chatId);
    const house = houseOf(session.house);
    if (!house) {
      pendingQueries.delete(chatId);
      await reply(chatId, 'Сначала выберите дом.');
      return;
    }
    const prompt = buildQueryPrompt({ query, quarter: session.quarter, house });
    if (prompt.length > PROMPT_LIMIT) {
      await reply(chatId, `Запрос слишком длинный: текст задания длиннее ${PROMPT_LIMIT} знаков — сократите запрос.`);
      return;
    }
    const busy = [...active.values()].filter((tracked) => tracked.chatId === chatId).length;
    if (busy) {
      await reply(chatId, `Дождитесь завершения текущей проверки: ${busy} заданий ещё выполняются.`);
      return;
    }
    try {
      const created = await demo.createQuery({ agentId, task: prompt, quarter: session.quarter, house: session.house });
      active.set(created.job.id, { chatId, recordId: '', query });
      pendingQueries.delete(chatId);
      await reply(chatId, 'Проверка по запросу запущена.');
    } catch (error) {
      await reply(chatId, `Сервер демо недоступен — проверка не запущена: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const start = async (chatId, only = null) => {
    const session = sessions.get(chatId);
    if (!only && !session.marked.length) {
      await reply(chatId, 'Отметьте хотя бы одну проверку.');
      return;
    }
    const house = houseOf(session.house);
    if (!house) {
      await reply(chatId, 'Сначала выберите дом.');
      return;
    }
    let tasks;
    try {
      tasks = await demo.agentTasks();
    } catch (error) {
      await reply(chatId, `Сервер демо недоступен — проверка не запущена: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    const busy = [...active.values()].filter((tracked) => tracked.chatId === chatId).length;
    if (busy) {
      await reply(chatId, `Дождитесь завершения текущей проверки: ${busy} заданий ещё выполняются.`);
      return;
    }
    const batch = only ? [only] : [...session.marked];
    rows.set(chatId, []);
    let launched = 0;
    for (const recordId of batch) {
      const record = findRecord(tree, recordId);
      const part = tree.parts.find((item) => item.id === record?.part);
      if (!record || !part) continue;
      let text = tasks.tasks[recordId]?.text;
      if (!text) {
        try {
          text = (await demo.typicalTask(recordId)).text;
        } catch (error) {
          await reply(chatId, `${recordId}: текст задачи не получен — ${error instanceof Error ? error.message : String(error)}`);
          continue;
        }
      }
      const prompt = buildPrompt({ record, part, taskText: text, common: tasks.common, quarter: session.quarter, house });
      if (prompt.length > PROMPT_LIMIT) {
        await reply(chatId, `${recordId}: текст задачи длиннее ${PROMPT_LIMIT} знаков — проверка не запущена.`);
        continue;
      }
      try {
        const created = await demo.createJob({ recordId, agentId, task: prompt, quarter: session.quarter, house: session.house });
        active.set(created.job.id, { chatId, recordId });
        launched += 1;
      } catch (error) {
        await reply(chatId, `${recordId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (launched > 0) {
      await reply(chatId, `Проверка запущена: ${launched} записей.`);
      if (!only) sessions.patch(chatId, { marked: [] });
    } else {
      rows.delete(chatId);
      await reply(chatId, 'Ни одна проверка не запущена — отметки сохранены.');
    }
  };

  const deliver = async (tracked, job) => {
    const record = tracked.recordId ? findRecord(tree, tracked.recordId) : null;
    const session = sessions.get(tracked.chatId);
    const title = tracked.query
      ? `Проверка по запросу: ${tracked.query}`
      : (record?.id ?? tracked.recordId);
    // Заголовок входит в предел сообщения: renderReport экранирует и усекает его вместе с ответом.
    const rendered = renderReport(`${title}\n${job.answer}`);
    await reply(tracked.chatId, rendered.html, undefined, 'HTML');
    await deliverMedia(tracked, rendered.media);
    if (!job.reportPath) {
      if (!tracked.query) await reply(tracked.chatId, 'Отчёт не опубликован');
      return;
    }
    const report = await demo.report(job.reportPath);
    await telegram.sendDocument({
      chatId: tracked.chatId,
      bytes: report.bytes,
      fileName: job.reportName || report.name,
      caption: tracked.query
        ? `Проверка по запросу · дом ${job.house || session.house} · ${job.quarter || session.quarter}`
        : `${record?.id ?? tracked.recordId} · дом ${job.house || session.house} · ${job.quarter || session.quarter}`,
    });
  };

  const notify = async (chatId, text, parseMode) => {
    try {
      await reply(chatId, text, undefined, parseMode);
    } catch (error) {
      process.stderr.write(`Бот: сообщение в ${chatId} не отправлено: ${error instanceof Error ? error.message : String(error)}\n`);
    }
  };

  // Одно вложение: скачивается через демо и уходит фотографией; крупная или отвергнутая Telegram
  // картинка и любой файл — документом. Чтение файла с диска и обращения к чужим адресам исключены.
  const deliverMediaItem = async (tracked, item) => {
    const file = await demo.attachment(item.path);
    const caption = captionOf(item.alt);
    const fileName = mediaName(item, file.contentType);
    if (item.kind === 'image' && file.bytes.length <= PHOTO_BYTES_LIMIT) {
      try {
        await telegram.sendPhoto({ chatId: tracked.chatId, bytes: file.bytes, fileName, caption, contentType: file.contentType });
        return;
      } catch (error) {
        process.stderr.write(`Бот: фотография «${item.alt}» отвергнута, уходит документом: ${error instanceof Error ? error.message : String(error)}\n`);
      }
    }
    await telegram.sendDocument({ chatId: tracked.chatId, bytes: file.bytes, fileName, caption, contentType: file.contentType });
  };

  // Вложения отчёта: дедупликация по пути, не больше MEDIA_LIMIT на отчёт. Сбой одного вложения
  // логируется и не отменяет остальные: текст и PDF обязательны, доставка из-за картинки не проваливается;
  // в чат уходит пометка без адреса — ссылка на петлевой демо с телефона бесполезна.
  const deliverMedia = async (tracked, media) => {
    const seen = new Set();
    const items = media.filter((item) => !seen.has(item.path) && seen.add(item.path));
    if (items.length > MEDIA_LIMIT) {
      process.stderr.write(`Бот: пропущено вложений сверх предела ${MEDIA_LIMIT}: ${items.length - MEDIA_LIMIT}\n`);
    }
    for (const item of items.slice(0, MEDIA_LIMIT)) {
      try {
        await deliverMediaItem(tracked, item);
      } catch (error) {
        process.stderr.write(`Бот: вложение «${item.alt}» не доставлено: ${error instanceof Error ? error.message : String(error)}\n`);
        await notify(tracked.chatId, `вложение недоступно: ${item.alt || 'без названия'}`);
      }
    }
  };

  const jobs = async () => {
    if (!active.size) return;
    const list = await demo.jobs();
    const known = new Set(list.map((job) => job.id));
    for (const [id, tracked] of active) {
      if (known.has(id)) {
        missing.delete(id);
        continue;
      }
      const count = (missing.get(id) ?? 0) + 1;
      if (count < LOST_AFTER_POLLS) {
        missing.set(id, count);
        continue;
      }
      missing.delete(id);
      active.delete(id);
      await notify(tracked.chatId, tracked.query
        ? 'Проверка по запросу: задание потеряно — сервер демо перезапущен, повторите запрос'
        : `${tracked.recordId}: задание потеряно — сервер демо перезапущен, запустите проверку снова`);
      if (!tracked.query) rows.get(tracked.chatId)?.push({ id: tracked.recordId, verdict: 'задание потеряно', report: false });
    }
    for (const job of list) {
      const tracked = active.get(job.id);
      if (!tracked) continue;
      if (job.phase === 'done') {
        try {
          await deliver(tracked, job);
          if (!tracked.query) rows.get(tracked.chatId)?.push({ id: tracked.recordId, verdict: verdictOf(job.answer), report: Boolean(job.reportPath) });
        } catch (error) {
          await notify(tracked.chatId, tracked.query
            ? `Проверка по запросу: результат не доставлен — ${error instanceof Error ? error.message : String(error)}`
            : `${tracked.recordId}: результат не доставлен — ${error instanceof Error ? error.message : String(error)}`);
          if (!tracked.query) rows.get(tracked.chatId)?.push({ id: tracked.recordId, verdict: 'результат не доставлен', report: false });
        }
        active.delete(job.id);
      } else if (job.phase === 'failed') {
        await notify(tracked.chatId, tracked.query ? `Проверка по запросу: ${job.error}` : `${tracked.recordId}: ${job.error}`);
        active.delete(job.id);
        if (!tracked.query) rows.get(tracked.chatId)?.push({ id: tracked.recordId, verdict: 'ошибка', report: false });
      }
    }
    const busy = new Set([...active.values()].map((tracked) => tracked.chatId));
    for (const [chatId, list2] of rows) {
      if (busy.has(chatId) || !list2.length) continue;
      for (const chunk of chunksOf(`Сводка по проверкам\n${summaryHtml(list2)}`)) {
        await notify(chatId, chunk, 'HTML');
      }
      rows.delete(chatId);
    }
  };

  const handleUpdate = async (update) => {
    const chatId = chatOf(update);
    if (chatId === undefined) return;
    const text = update.message ? String(update.message.text ?? '').trim() : '';
    // Вход по приглашению: /start inv_<код> открывает доступ до общей проверки белого списка.
    const payload = /^\/start\s+(\S+)$/.exec(text)?.[1] ?? '';
    if (update.message && payload.startsWith('inv_') && !isAllowed(update, chatId)) {
      const invite = sessions.access.useInvite(payload);
      const from = update.message?.from;
      const userId = from?.id;
      if (!invite || userId === undefined) {
        await reply(chatId, 'Приглашение недействительно.');
        return;
      }
      const fresh = sessions.access.grant(userId);
      await reply(chatId, 'Доступ открыт по приглашению.\n\nПроверки NW', mainKeyboard());
      if (fresh) await notifyJoin(invite, from);
      return;
    }
    if (!isAllowed(update, chatId)) {
      await reply(chatId, `Этот чат не в списке доступа. Ваш идентификатор: ${chatId}. Попросите приглашение у пользователя с доступом или добавьте идентификатор в TELEGRAM_ALLOWED_CHATS.`);
      return;
    }
    if (update.message) {
      // Подписи кнопок нижней клавиатуры приходят текстом и ведут в те же обработчики, что команды.
      const menuButton = text === '🏠 Дом' || isChecksButton(text) || text === '▶️ Старт' || text === '🔎 Проверка по запросу';
      const command = text.startsWith('/');
      const cancel = text === '/cancel' || text === '/отмена';
      if (pendingQueries.has(chatId) && !menuButton && !command) {
        if (!text) {
          await reply(chatId, 'Введите запрос текстом.');
          return;
        }
        await submitQuery(chatId, text);
        return;
      }
      if (pendingQueries.has(chatId)) {
        pendingQueries.delete(chatId);
        if (cancel) {
          await reply(chatId, 'Ввод запроса отменён.');
          return;
        }
      } else if (cancel) {
        await reply(chatId, 'Ввод запроса не ожидается.');
        return;
      }
      if (text === '/start' || text.startsWith('/start ') || text === '/menu') await showMenu(chatId);
      else if (text === '🏠 Дом' || text === '/house') await showHouses(chatId);
      else if (isChecksButton(text) || text === '/checks') await showParts(chatId);
      else if (text === '▶️ Старт' || text === '/run') await start(chatId);
      else if (text === '🔎 Проверка по запросу' || text === '/query') await askQuery(chatId);
      else if (text === '/invite' || text === '/пригласить') await showInvite(chatId, update.message.from?.username ?? '');
      else await reply(chatId, 'Не понимаю команду. Выберите пункт меню.');
      return;
    }
    if (update.callback_query) {
      pendingQueries.delete(chatId);
      await telegram.answerCallbackQuery({ id: update.callback_query.id });
      const { command, args } = parseCallback(update.callback_query.data);
      if (command === 'house') await showHouses(chatId);
      else if (command === 'checks') await showParts(chatId);
      else if (command === 'h') {
        sessions.patch(chatId, { quarter: args[0] ?? '', house: args[1] ?? '' });
        await showMenu(chatId);
      } else if (command === 'l') await showSections(chatId, args[0]);
      else if (command === 's') await showRecords(chatId, `${args[0]}|${args[1]}`);
      else if (command === 'm') await toggle(chatId, args[0], Number(args[1] ?? 0), `${args[2]}|${args[3]}`);
      else if (command === 'run') await start(chatId);
      else if (command === 'r') await showReport(chatId, args[0], Number(args[1] ?? 0), args[2], args[3]);
      else if (command === 'i') await showInfo(chatId, args[0], Number(args[1] ?? 0), args[2], args[3]);
      else if (command === 'd') await sendRunDocument(chatId, args[0], args[4]);
      else if (command === 'q') await start(chatId, args[0]);
      else if (command === 't') await toggleAndReport(chatId, args[0], Number(args[1] ?? 0), args[2], args[3]);
      else if (command === 'clear') {
        sessions.patch(chatId, { marked: [] });
        await showParts(chatId);
      } else if (command === 'menu') await showMenu(chatId);
    }
  };

  return { handleUpdate, jobs };
};
