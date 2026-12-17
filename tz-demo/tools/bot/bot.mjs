// Telegram-бот «Проверки NW»: меню, дерево требований ТЗ с отметками, запуск проверок и доставка результатов.
// Модуль связывает клиентов Telegram и демо; расчёт проверки лежит в tree.mjs, prompt.mjs и demo.mjs.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findRecord } from './tree.mjs';
import { PROMPT_LIMIT, buildPrompt, buildQueryPrompt } from './prompt.mjs';
import {
  mainKeyboard, housesKeyboard, quartersKeyboard, partsKeyboard, recordsKeyboard, reportCardKeyboard, sectionsKeyboard, infoKeyboard,
} from './keyboard.mjs';
import { renderReport, reportCard, summaryHtml, infoCard } from './format.mjs';
import { indexRuns, readNwRuns, readRuns } from './runs.mjs';
import { createLogger } from './logger.mjs';
import {
  drawingHouseName, housesFromDrawing5, mergeHouses, normalizeHouseName, normalizeQuarterName, sameName,
  sectionFromDocument, sectionsFromDrawing5,
} from './houses.mjs';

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

/** Предел PDF, который принимает host-роут загрузки «Чертежей» на сайте NW. */
const PDF_BYTES_LIMIT = 200 * 1024 * 1024;

/** Предел файла, который отдаёт боту облачный Bot API (api.telegram.org). */
const CLOUD_FILE_LIMIT = 20 * 1024 * 1024;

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
export const createBot = ({ telegram, demo, drawing5 = null, tree, houses, sessions, agentId, allowedChats, runsDir, nwHistory, botUsername = '', joinLogChatId = '', telegramLocal = false, logger = createLogger() }) => {
  const active = new Map();
  const missing = new Map();
  const rows = new Map();
  // Чаты, ожидающие текст свободного запроса после кнопки «Проверка по запросу».
  const pendingQueries = new Set();
  // Сценарий добавления дома: чат → этап ввода (квартал, имя, ожидание PDF, разбор).
  const pendingAdds = new Map();
  // Загруженные PDF, разбор которых опрашивается в jobs(): document_id → чат и дом.
  const pendingUploads = new Map();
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
      logger.warn('Уведомление о новом доступе не отправлено', { chatId: joinLogChatId, error: error instanceof Error ? error.message : String(error) });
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
  // Живые дома и документация «Чертежей NW»: каталог обновляется при показе дома и выборе,
  // разделы кэшируются по ключу «квартал|дом», чтобы проверки и запрос видели материалы drawing5.
  let drawingCatalog = [];
  const sectionsCache = new Map();
  const houseKey = (quarter, name) => `${String(quarter ?? '').trim().toLowerCase()}|${String(name ?? '').trim().toLowerCase()}`;
  const catalogHouse = (quarter, name) => drawingCatalog
    .find((item) => sameName(item.quarter, quarter))?.houses.find((item) => sameName(item.name, name));
  const sectionsOfHouse = (quarter, name) => {
    const key = houseKey(quarter, name);
    if (sectionsCache.has(key)) return sectionsCache.get(key);
    const saved = sessions.houses.find(quarter, name);
    if (saved?.sections?.length) return saved.sections;
    const base = (houses ?? []).find((item) => sameName(item.quarter, quarter))?.houses?.find((item) => sameName(item.name, name));
    return base?.sections ?? [];
  };
  const allHouses = () => {
    const groups = mergeHouses(houses, sessions.houses.list());
    for (const group of drawingCatalog) {
      if (!group.houses.length) continue;
      let target = groups.find((item) => sameName(item.quarter, group.quarter));
      if (!target) {
        target = { quarter: group.quarter, houses: [] };
        groups.push(target);
      }
      for (const house of group.houses) {
        const sections = sectionsOfHouse(group.quarter, house.name);
        const existing = target.houses.find((item) => sameName(item.name, house.name));
        if (!existing) target.houses.push({ name: house.name, sections });
        else if (sections.length) existing.sections = sections;
      }
    }
    for (const group of groups) {
      for (const house of group.houses) {
        const sections = sectionsOfHouse(group.quarter, house.name);
        if (sections.length) house.sections = sections;
      }
    }
    return groups;
  };
  const houseOf = (name) => allHouses().flatMap((quarter) => quarter.houses).find((item) => item.name === name);

  const refreshDrawingCatalog = async () => {
    if (!drawing5 || typeof drawing5.listDevelopments !== 'function' || typeof drawing5.listHouses !== 'function') return;
    const developments = await drawing5.listDevelopments();
    const housesByDevelopment = await Promise.all(developments.map(async (development) => ({
      developmentId: development.development_id,
      houses: await drawing5.listHouses(development.development_id),
    })));
    drawingCatalog = housesFromDrawing5(developments, housesByDevelopment);
    for (const group of drawingCatalog) {
      for (const house of group.houses) {
        const sections = sectionsCache.get(houseKey(group.quarter, house.name));
        if (sections) house.sections = sections;
      }
    }
  };

  const refreshHouseSections = async (quarter, name) => {
    if (!drawing5 || typeof drawing5.listSections !== 'function') return sectionsOfHouse(quarter, name);
    let catalog = catalogHouse(quarter, name);
    let houseId = catalog?.houseId ?? sessions.houses.find(quarter, name)?.houseId;
    if (!houseId) {
      try {
        await refreshDrawingCatalog();
      } catch (error) {
        logger.warn('Чертежи NW: дома не получены', { quarter, house: name, error: error instanceof Error ? error.message : String(error) });
      }
      catalog = catalogHouse(quarter, name);
      houseId = catalog?.houseId ?? sessions.houses.find(quarter, name)?.houseId;
    }
    if (!houseId) return sectionsOfHouse(quarter, name);
    try {
      const sections = sectionsFromDrawing5(await drawing5.listSections(houseId));
      if (!sections.length) return sectionsOfHouse(quarter, name);
      sectionsCache.set(houseKey(quarter, name), sections);
      if (sessions.houses.find(quarter, name)) sessions.houses.update(quarter, name, { sections });
      if (catalog) catalog.sections = sections;
      return sections;
    } catch (error) {
      logger.warn('Чертежи NW: разделы дома не получены', {
        quarter, house: name, houseId, error: error instanceof Error ? error.message : String(error),
      });
      return sectionsOfHouse(quarter, name);
    }
  };

  const findHouse = async (name) => {
    let found = houseOf(name);
    if (found) return found;
    if (drawing5) {
      try {
        await refreshDrawingCatalog();
      } catch (error) {
        logger.warn('Чертежи NW: список домов не получен', { house: name, error: error instanceof Error ? error.message : String(error) });
      }
      found = houseOf(name);
    }
    return found;
  };

  const houseForPrompt = async (session) => {
    const house = await findHouse(session.house);
    if (!house) return null;
    const sections = await refreshHouseSections(session.quarter, house.name);
    return { ...house, sections: sections.length ? sections : (house.sections ?? []) };
  };

  // Документация дома из «Чертежей NW»: разделы и версии комплектов.
  const formatHouseDocs = (quarter, name, sections) => {
    if (!sections.length) return `Дом ${name} · ${quarter}\nДокументация в «Чертежах NW» не загружена.`;
    const total = sections.reduce((sum, section) => sum + section.files.length, 0);
    const lines = sections.map((section) => {
      const versions = section.files.map((file) => `${file.label}${file.sheets ? ` (${file.sheets} л.)` : ''}`).join(', ');
      return `• ${section.mark}: ${versions}`;
    });
    const shown = lines.slice(0, 30);
    if (lines.length > shown.length) shown.push(`… ещё разделов: ${lines.length - shown.length}`);
    return [`Дом ${name} · ${quarter}`, `Документация: разделов ${sections.length}, документов ${total}`, ...shown].join('\n');
  };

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
    if (drawing5) {
      try {
        await refreshDrawingCatalog();
      } catch (error) {
        logger.warn('Чертежи NW: список домов не получен', { chatId, error: error instanceof Error ? error.message : String(error) });
      }
    }
    await reply(chatId, 'Выберите дом', housesKeyboard(allHouses()));
  };

  // Кнопка «Документы дома»: свежий список разделов и версий выбранного дома из «Чертежей NW».
  const showHouseDocs = async (chatId) => {
    const session = sessions.get(chatId);
    const house = await findHouse(session.house);
    if (!house) {
      await reply(chatId, 'Сначала выберите дом.');
      return;
    }
    const sections = await refreshHouseSections(session.quarter, session.house);
    for (const chunk of chunksOf(formatHouseDocs(session.quarter, session.house, sections))) await reply(chatId, chunk);
  };

  // Кнопка «➕ Добавить дом»: кварталы «Чертежей» и пункт «Новый квартал».
  const askAddHouse = async (chatId) => {
    pendingQueries.delete(chatId);
    pendingAdds.delete(chatId);
    if (!drawing5) {
      logger.warn('Добавление дома: «Чертежи» NW не подключены', { chatId });
      await reply(chatId, 'Добавление дома недоступно: «Чертежи» NW не подключены к боту.');
      return;
    }
    try {
      const developments = await drawing5.listDevelopments();
      logger.info('Добавление дома: показаны кварталы', { chatId, quarters: developments.length });
      await reply(chatId, 'Выберите квартал', quartersKeyboard(developments));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error('Добавление дома: не удалось получить кварталы', { chatId, error: message });
      await reply(chatId, `Не удалось открыть «Чертежи» NW: ${message}`);
    }
  };

  // Выбор квартала при добавлении дома: существующий из «Чертежей» или ввод нового.
  const chooseQuarter = async (chatId, developmentId) => {
    if (developmentId === 'new') {
      pendingAdds.set(chatId, { stage: 'new-quarter' });
      logger.info('Добавление дома: выбран новый квартал', { chatId });
      await reply(chatId, 'Введите название нового квартала (например, Квартал 8). Отмена — /cancel.');
      return;
    }
    if (!drawing5) {
      logger.warn('Добавление дома: «Чертежи» NW не подключены', { chatId });
      await reply(chatId, 'Добавление дома недоступно: «Чертежи» NW не подключены к боту.');
      return;
    }
    try {
      const developments = await drawing5.listDevelopments();
      const quarter = developments.find((item) => item.development_id === developmentId);
      if (!quarter) {
        logger.warn('Добавление дома: квартал не найден', { chatId, developmentId });
        await reply(chatId, 'Квартал не найден в «Чертежах» NW — откройте список заново.');
        return;
      }
      pendingAdds.set(chatId, { stage: 'house', quarter: quarter.name, developmentId: quarter.development_id });
      logger.info('Добавление дома: выбран квартал', { chatId, quarter: quarter.name, developmentId: quarter.development_id });
      await reply(chatId, `Квартал «${quarter.name}». Введите имя нового дома (например, 8.1). Отмена — /cancel.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error('Добавление дома: не удалось выбрать квартал', { chatId, developmentId, error: message });
      await reply(chatId, `Не удалось открыть «Чертежи» NW: ${message}`);
    }
  };

  // Текст в сценарии добавления дома: новый квартал, имя дома или подсказка про PDF.
  const handleAddText = async (chatId, text) => {
    const add = pendingAdds.get(chatId);
    if (!add) return;
    if (add.stage === 'parsing') {
      await reply(chatId, 'Дождитесь окончания разбора PDF.');
      return;
    }
    if (add.stage === 'pdf') {
      await reply(chatId, 'Пришлите PDF-файл документом или отмените /cancel.');
      return;
    }
    if (add.stage === 'new-quarter') {
      const quarter = normalizeQuarterName(text);
      if (!quarter) {
        await reply(chatId, 'Введите название нового квартала (например, Квартал 8).');
        return;
      }
      if (quarter.length > 80) {
        await reply(chatId, 'Название квартала длиннее 80 знаков — сократите.');
        return;
      }
      pendingAdds.set(chatId, { stage: 'house', quarter, developmentId: null });
      logger.info('Добавление дома: введён новый квартал', { chatId, quarter });
      await reply(chatId, `Квартал «${quarter}». Введите имя нового дома (например, 8.1). Отмена — /cancel.`);
      return;
    }
    if (add.stage === 'house') {
      const name = normalizeHouseName(text);
      if (!name) {
        await reply(chatId, 'Введите имя дома (например, 8.1).');
        return;
      }
      const drawingName = drawingHouseName(name);
      if (drawingName.length > 80) {
        await reply(chatId, 'Имя дома длиннее 80 знаков — сократите.');
        return;
      }
      const quarter = mergeHouses(houses, sessions.houses.list()).find((item) => sameName(item.quarter, add.quarter));
      if (quarter?.houses.some((house) => sameName(house.name, name))) {
        logger.warn('Добавление дома: дом уже есть', { chatId, quarter: add.quarter, house: name });
        await reply(chatId, `Дом ${name} уже есть в квартале «${add.quarter}». Введите другое имя или /cancel.`);
        return;
      }
      pendingAdds.set(chatId, { ...add, stage: 'pdf', name, drawingName });
      logger.info('Добавление дома: указан дом', { chatId, quarter: add.quarter, house: name, drawingName });
      await reply(chatId, [
        `Новый дом ${name} (в «Чертежах» — «${drawingName}»).`,
        'Отправьте PDF-файл комплекта документом.',
        'Раздел можно указать подписью к файлу (АР, КР, ОВ, ВК, ЭОМ, АИ…); без подписи он определится по имени файла. Отмена — /cancel.',
      ].join('\n'));
    }
  };

  // PDF принят в сценарии добавления дома: скачивается из Telegram и уходит в «Чертежи» NW.
  const handlePdfDocument = async (chatId, message) => {
    const add = pendingAdds.get(chatId);
    if (!add || add.stage !== 'pdf') return;
    if (!drawing5) {
      logger.warn('Добавление дома: «Чертежи» NW не подключены', { chatId });
      await reply(chatId, 'Добавление дома недоступно: «Чертежи» NW не подключены к боту.');
      return;
    }
    const document = message.document;
    const fileName = String(document?.file_name ?? '').split(/[\\/]/).pop()?.trim() || 'document.pdf';
    const size = Number(document?.file_size ?? 0);
    const caption = String(message.caption ?? '').trim();
    logger.info('Добавление дома: получен PDF', {
      chatId, quarter: add.quarter, house: add.name, fileName, size,
      ...(caption ? { caption } : {}),
    });
    const isPdf = /\.pdf$/i.test(fileName) || String(document?.mime_type ?? '').toLowerCase() === 'application/pdf';
    if (!isPdf) {
      logger.warn('Добавление дома: файл отклонён — не PDF', { chatId, fileName });
      await reply(chatId, 'Нужен PDF-файл: пришлите документ с расширением .pdf.');
      return;
    }
    if (size > PDF_BYTES_LIMIT) {
      logger.warn('Добавление дома: PDF отклонён — больше лимита сайта', { chatId, fileName, size });
      await reply(chatId, `PDF больше ${PDF_BYTES_LIMIT / (1024 * 1024)} МБ — сайт NW не примет такой файл.`);
      return;
    }
    if (!telegramLocal && size > CLOUD_FILE_LIMIT) {
      logger.warn('Добавление дома: PDF отклонён — больше 20 МБ в облачном Bot API', { chatId, fileName, size });
      await reply(chatId, 'PDF больше 20 МБ: облачный Bot API не отдаёт боту такие файлы. Добавьте TELEGRAM_API_ID и TELEGRAM_API_HASH в .env.north-waterfront и перезапустите TZ-bot.bat (локальный Bot API сервер поднимется сам) либо загрузите файл через окно «Чертежи» сайта NW.');
      return;
    }
    let bytes;
    try {
      const info = await telegram.getFile({ fileId: document.file_id });
      if (!info?.file_path) throw new Error('Telegram не вернул путь к файлу');
      bytes = await telegram.downloadFile({ filePath: info.file_path });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      logger.error('Добавление дома: PDF не получен из Telegram', { chatId, fileName, error: reason });
      if (!telegramLocal && /too big/i.test(reason)) {
        await reply(chatId, 'PDF больше 20 МБ: облачный Bot API не отдаёт боту такие файлы. Добавьте TELEGRAM_API_ID и TELEGRAM_API_HASH в .env.north-waterfront и перезапустите TZ-bot.bat либо загрузите файл через окно «Чертежи» сайта NW.');
      } else {
        await reply(chatId, `PDF не получен: ${reason}. Пришлите файл ещё раз или /cancel.`);
      }
      return;
    }
    logger.info('Добавление дома: PDF скачан из Telegram', { chatId, fileName, bytes: bytes.length });
    if (bytes.length > PDF_BYTES_LIMIT) {
      logger.warn('Добавление дома: PDF отклонён — больше лимита сайта', { chatId, fileName, size: bytes.length });
      await reply(chatId, `PDF больше ${PDF_BYTES_LIMIT / (1024 * 1024)} МБ — сайт NW не примет такой файл.`);
      return;
    }
    if (bytes.length < 4 || String.fromCharCode(...bytes.subarray(0, 4)) !== '%PDF') {
      logger.warn('Добавление дома: файл отклонён — не похож на PDF', { chatId, fileName, bytes: bytes.length });
      await reply(chatId, 'Файл не похож на PDF. Пришлите PDF-файл.');
      return;
    }
    const section = caption && caption.length <= 64 ? caption : undefined;
    let developmentId = add.developmentId;
    let houseId = add.houseId;
    try {
      if (!developmentId) {
        const developments = await drawing5.listDevelopments();
        const existing = developments.find((item) => sameName(item.name, add.quarter));
        if (existing) {
          developmentId = existing.development_id;
        } else {
          developmentId = (await drawing5.createDevelopment(add.quarter)).development_id;
        }
        logger.info('Чертежи NW: квартал определён', {
          chatId, quarter: add.quarter, developmentId, created: !existing,
        });
      }
      if (!houseId) {
        const housesInQuarter = await drawing5.listHouses(developmentId);
        const existing = housesInQuarter.find((item) => sameName(item.name, add.drawingName) || sameName(item.name, add.name));
        if (existing) {
          houseId = existing.house_id;
        } else {
          houseId = (await drawing5.createHouse(developmentId, add.drawingName)).house_id;
        }
        logger.info('Чертежи NW: дом определён', {
          chatId, quarter: add.quarter, house: add.name, drawingName: add.drawingName,
          developmentId, houseId, created: !existing,
        });
      }
    } catch (error) {
      const message2 = error instanceof Error ? error.message : String(error);
      logger.error('Чертежи NW: не удалось создать дом', { chatId, quarter: add.quarter, house: add.name, error: message2 });
      await reply(chatId, `Не удалось создать дом в «Чертежах» NW: ${message2}. Пришлите PDF ещё раз или /cancel.`);
      return;
    }
    if (typeof developmentId !== 'string' || !developmentId || typeof houseId !== 'string' || !houseId) {
      logger.error('Чертежи NW: не получены идентификаторы дома', { chatId, developmentId, houseId });
      await reply(chatId, '«Чертежи» NW не вернули идентификатор дома. Пришлите PDF ещё раз или /cancel.');
      return;
    }
    let uploaded;
    try {
      logger.info('Чертежи NW: загрузка PDF', {
        chatId, quarter: add.quarter, house: add.name, developmentId, houseId,
        fileName, section: section ?? 'auto', bytes: bytes.length,
      });
      uploaded = await drawing5.uploadPdf({ developmentId, houseId, section, bytes, fileName });
      if (!uploaded || typeof uploaded.document_id !== 'string' || !uploaded.document_id) {
        throw new Error('сервер не вернул идентификатор документа');
      }
    } catch (error) {
      const message2 = error instanceof Error ? error.message : String(error);
      logger.error('Чертежи NW: PDF не загружен', { chatId, quarter: add.quarter, house: add.name, fileName, error: message2 });
      pendingAdds.set(chatId, { ...add, developmentId, houseId });
      await reply(chatId, `PDF не загружен: ${message2}. Пришлите PDF ещё раз или /cancel.`);
      return;
    }
    logger.info('Чертежи NW: PDF загружен', {
      chatId, quarter: add.quarter, house: add.name, developmentId, houseId,
      documentId: uploaded.document_id, section: uploaded.section ?? '', version: uploaded.version ?? '',
      fileName,
    });
    sessions.houses.add({
      quarter: add.quarter, name: add.name, drawingName: add.drawingName, developmentId, houseId, sections: [],
    });
    logger.info('Добавление дома: дом сохранён, идёт разбор PDF', {
      chatId, quarter: add.quarter, house: add.name, documentId: uploaded.document_id, fileName,
    });
    pendingAdds.set(chatId, { ...add, developmentId, houseId, stage: 'parsing', documentId: uploaded.document_id, fileName });
    pendingUploads.set(uploaded.document_id, {
      chatId, quarter: add.quarter, name: add.name, developmentId, houseId, fileName,
    });
    const details = [
      uploaded.section ? `раздел ${uploaded.section}` : '',
      uploaded.version ? `версия ${uploaded.version}` : '',
    ].filter(Boolean);
    await reply(chatId, `PDF «${fileName}» принят${details.length ? ` (${details.join(', ')})` : ''}. Идёт разбор, это может занять несколько минут; сообщу, когда дом будет готов.`);
  };

  // Опрос разбора загруженного PDF: готовый раздел записывается в дом, ошибка возвращает ожидание PDF.
  const pollUpload = async (documentId, pending) => {
    let state;
    try {
      state = await drawing5.documentState(documentId);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (pending.lastPollError !== reason) {
        pending.lastPollError = reason;
        logger.warn('Чертежи NW: состояние разбора не получено', {
          chatId: pending.chatId, quarter: pending.quarter, house: pending.name, documentId, error: reason,
        });
      }
      return;
    }
    pending.lastPollError = '';
    if (state?.progress && state.progress !== pending.lastProgress) {
      pending.lastProgress = state.progress;
      logger.info('Чертежи NW: разбор PDF', {
        chatId: pending.chatId, quarter: pending.quarter, house: pending.name, documentId,
        progress: state.progress, pagesDone: state.pages_done ?? 0, pagesTotal: state.pages_total ?? 0,
      });
    }
    if (state?.status === 'ready') {
      pendingUploads.delete(documentId);
      const section = sectionFromDocument(state);
      let sections = [section];
      if (drawing5 && typeof drawing5.listSections === 'function' && pending.houseId) {
        try {
          const loaded = sectionsFromDrawing5(await drawing5.listSections(pending.houseId));
          if (loaded.length) sections = loaded;
        } catch (error) {
          logger.warn('Чертежи NW: разделы дома не получены', {
            chatId: pending.chatId, quarter: pending.quarter, house: pending.name, documentId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      sectionsCache.set(houseKey(pending.quarter, pending.name), sections);
      sessions.houses.update(pending.quarter, pending.name, { sections });
      const catalogEntry = catalogHouse(pending.quarter, pending.name);
      if (catalogEntry) catalogEntry.sections = sections;
      const add = pendingAdds.get(pending.chatId);
      if (add?.stage === 'parsing' && add.documentId === documentId) pendingAdds.delete(pending.chatId);
      const sheets = section.files[0]?.sheets ?? 0;
      logger.info('Чертежи NW: PDF разобран, дом добавлен', {
        chatId: pending.chatId, quarter: pending.quarter, house: pending.name, documentId,
        fileName: state.name ?? pending.fileName, section: section.mark, sheets, pages: state.pages_total ?? 0,
      });
      await notify(pending.chatId, `Дом ${pending.name} добавлен. PDF «${state.name ?? pending.fileName}» разобран: раздел ${section.mark}, ${sheets} л.`);
      await showHouses(pending.chatId);
    } else if (state?.status === 'failed') {
      pendingUploads.delete(documentId);
      const add = pendingAdds.get(pending.chatId);
      if (add?.stage === 'parsing' && add.documentId === documentId) {
        pendingAdds.set(pending.chatId, { ...add, stage: 'pdf', documentId: '' });
      }
      logger.error('Чертежи NW: PDF не разобран', {
        chatId: pending.chatId, quarter: pending.quarter, house: pending.name, documentId,
        fileName: state.name ?? pending.fileName, error: state?.error ?? 'неизвестная ошибка',
      });
      await notify(pending.chatId, `PDF «${state.name ?? pending.fileName}» не разобран: ${state?.error ?? 'неизвестная ошибка'}. Пришлите другой PDF или /cancel.`);
    }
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
    pendingAdds.delete(chatId);
    const session = sessions.get(chatId);
    if (!(await findHouse(session.house))) {
      await reply(chatId, 'Сначала выберите дом.');
      return;
    }
    pendingQueries.add(chatId);
    await reply(chatId, 'Введите запрос для поиска по документации дома, например: «найди все лючки». Отмена — /cancel.');
  };

  // Свободный запрос уходит выбранному агенту NW отдельным заданием демо-сервера.
  const submitQuery = async (chatId, query) => {
    const session = sessions.get(chatId);
    const house = await houseForPrompt(session);
    if (!house) {
      pendingQueries.delete(chatId);
      logger.warn('Проверка по запросу не запущена: дом не выбран', { chatId });
      await reply(chatId, 'Сначала выберите дом.');
      return;
    }
    const prompt = buildQueryPrompt({ query, quarter: session.quarter, house });
    if (prompt.length > PROMPT_LIMIT) {
      logger.warn('Проверка по запросу не запущена: запрос слишком длинный', { chatId, query, promptLength: prompt.length });
      await reply(chatId, `Запрос слишком длинный: текст задания длиннее ${PROMPT_LIMIT} знаков — сократите запрос.`);
      return;
    }
    const busy = [...active.values()].filter((tracked) => tracked.chatId === chatId).length;
    if (busy) {
      logger.warn('Проверка по запросу не запущена: есть активные задания', { chatId, busy });
      await reply(chatId, `Дождитесь завершения текущей проверки: ${busy} заданий ещё выполняются.`);
      return;
    }
    try {
      const created = await demo.createQuery({ agentId, task: prompt, quarter: session.quarter, house: session.house });
      active.set(created.job.id, { chatId, recordId: '', query });
      pendingQueries.delete(chatId);
      logger.info('Проверка по запросу запущена', {
        chatId, jobId: created.job.id, quarter: session.quarter, house: session.house, query, promptLength: prompt.length,
      });
      await reply(chatId, 'Проверка по запросу запущена.');
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      logger.error('Проверка по запросу не запущена: сервер демо недоступен', { chatId, quarter: session.quarter, house: session.house, error: reason });
      await reply(chatId, `Сервер демо недоступен — проверка не запущена: ${reason}`);
    }
  };

  const start = async (chatId, only = null) => {
    const session = sessions.get(chatId);
    if (!only && !session.marked.length) {
      logger.warn('Проверка по ТЗ не запущена: не отмечены записи', { chatId });
      await reply(chatId, 'Отметьте хотя бы одну проверку.');
      return;
    }
    const house = await houseForPrompt(session);
    if (!house) {
      logger.warn('Проверка по ТЗ не запущена: дом не выбран', { chatId, recordId: only });
      await reply(chatId, 'Сначала выберите дом.');
      return;
    }
    let tasks;
    try {
      tasks = await demo.agentTasks();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      logger.error('Проверка по ТЗ не запущена: сервер демо недоступен', { chatId, quarter: session.quarter, house: session.house, error: reason });
      await reply(chatId, `Сервер демо недоступен — проверка не запущена: ${reason}`);
      return;
    }
    const busy = [...active.values()].filter((tracked) => tracked.chatId === chatId).length;
    if (busy) {
      logger.warn('Проверка по ТЗ не запущена: есть активные задания', { chatId, busy });
      await reply(chatId, `Дождитесь завершения текущей проверки: ${busy} заданий ещё выполняются.`);
      return;
    }
    const batch = only ? [only] : [...session.marked];
    logger.info('Проверка по ТЗ: запуск', {
      chatId, quarter: session.quarter, house: session.house, records: batch, only: Boolean(only),
    });
    rows.set(chatId, []);
    let launched = 0;
    for (const recordId of batch) {
      const record = findRecord(tree, recordId);
      const part = tree.parts.find((item) => item.id === record?.part);
      if (!record || !part) {
        logger.warn('Проверка по ТЗ: запись не найдена', { chatId, recordId });
        continue;
      }
      let text = tasks.tasks[recordId]?.text;
      if (!text) {
        try {
          text = (await demo.typicalTask(recordId)).text;
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          logger.error('Проверка по ТЗ: текст задачи не получен', { chatId, recordId, error: reason });
          await reply(chatId, `${recordId}: текст задачи не получен — ${reason}`);
          continue;
        }
      }
      const prompt = buildPrompt({ record, part, taskText: text, common: tasks.common, quarter: session.quarter, house });
      if (prompt.length > PROMPT_LIMIT) {
        logger.warn('Проверка по ТЗ: текст задачи слишком длинный', { chatId, recordId, promptLength: prompt.length });
        await reply(chatId, `${recordId}: текст задачи длиннее ${PROMPT_LIMIT} знаков — проверка не запущена.`);
        continue;
      }
      try {
        const created = await demo.createJob({ recordId, agentId, task: prompt, quarter: session.quarter, house: session.house });
        active.set(created.job.id, { chatId, recordId });
        launched += 1;
        logger.info('Проверка по ТЗ: задание создано', {
          chatId, recordId, jobId: created.job.id, quarter: session.quarter, house: session.house, promptLength: prompt.length,
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        logger.error('Проверка по ТЗ: задание не создано', { chatId, recordId, quarter: session.quarter, house: session.house, error: reason });
        await reply(chatId, `${recordId}: ${reason}`);
      }
    }
    if (launched > 0) {
      logger.info('Проверка по ТЗ: запущено заданий', { chatId, launched, requested: batch.length });
      await reply(chatId, `Проверка запущена: ${launched} записей.`);
      if (!only) sessions.patch(chatId, { marked: [] });
    } else {
      logger.warn('Проверка по ТЗ: ни одно задание не запущено', { chatId, requested: batch.length });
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
      logger.warn('Сообщение в чат не отправлено', { chatId, error: error instanceof Error ? error.message : String(error) });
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
        logger.warn('Фотография отвергнута Telegram, уходит документом', {
          chatId: tracked.chatId, recordId: tracked.recordId, alt: item.alt, error: error instanceof Error ? error.message : String(error),
        });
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
      logger.warn('Вложений отчёта сверх предела — лишние пропущены', {
        chatId: tracked.chatId, recordId: tracked.recordId, limit: MEDIA_LIMIT, skipped: items.length - MEDIA_LIMIT,
      });
    }
    for (const item of items.slice(0, MEDIA_LIMIT)) {
      try {
        await deliverMediaItem(tracked, item);
      } catch (error) {
        logger.warn('Вложение отчёта не доставлено', {
          chatId: tracked.chatId, recordId: tracked.recordId, alt: item.alt, path: item.path,
          error: error instanceof Error ? error.message : String(error),
        });
        await notify(tracked.chatId, `вложение недоступно: ${item.alt || 'без названия'}`);
      }
    }
  };

  const jobs = async () => {
    if (!active.size && !pendingUploads.size) return;
    if (active.size) {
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
        logger.warn('Задание проверки потеряно', {
          chatId: tracked.chatId, jobId: id, recordId: tracked.recordId || '', query: tracked.query || '',
        });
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
            logger.info(tracked.query ? 'Проверка по запросу доставлена' : 'Проверка по ТЗ доставлена', {
              chatId: tracked.chatId, jobId: job.id, recordId: tracked.recordId || '', query: tracked.query || '',
              house: job.house || '', quarter: job.quarter || '',
              verdict: tracked.query ? '' : verdictOf(job.answer),
              reportPath: job.reportPath || '', reportName: job.reportName || '',
            });
          } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            logger.error('Результат проверки не доставлен', {
              chatId: tracked.chatId, jobId: job.id, recordId: tracked.recordId || '', query: tracked.query || '', error: reason,
            });
            await notify(tracked.chatId, tracked.query
              ? `Проверка по запросу: результат не доставлен — ${reason}`
              : `${tracked.recordId}: результат не доставлен — ${reason}`);
            if (!tracked.query) rows.get(tracked.chatId)?.push({ id: tracked.recordId, verdict: 'результат не доставлен', report: false });
          }
          active.delete(job.id);
        } else if (job.phase === 'failed') {
          logger.error('Задание проверки завершилось ошибкой', {
            chatId: tracked.chatId, jobId: job.id, recordId: tracked.recordId || '', query: tracked.query || '', error: job.error || '',
          });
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
        logger.info('Сводка по проверкам отправлена', { chatId, checks: list2.length });
        rows.delete(chatId);
      }
    }
    for (const [documentId, pending] of [...pendingUploads.entries()]) {
      await pollUpload(documentId, pending);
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
      // PDF в сценарии добавления дома: принимается только на этапе ожидания PDF.
      if (update.message.document) {
        const add = pendingAdds.get(chatId);
        if (add?.stage === 'pdf') await handlePdfDocument(chatId, update.message);
        else if (add?.stage === 'parsing') await reply(chatId, 'Дождитесь окончания разбора PDF.');
        else if (pendingQueries.has(chatId)) await reply(chatId, 'Введите запрос текстом.');
        else await reply(chatId, 'PDF принимается при добавлении дома: «🏠 Дом» → «➕ Добавить дом».');
        return;
      }
      // Подписи кнопок нижней клавиатуры приходят текстом и ведут в те же обработчики, что команды.
      const menuButton = text === '🏠 Дом' || isChecksButton(text) || text === '▶️ Старт'
        || text === '🔎 Проверка по запросу' || text === '📄 Документы дома';
      const command = text.startsWith('/');
      const cancel = text === '/cancel' || text === '/отмена';
      if (pendingAdds.has(chatId) && !menuButton && !command) {
        await handleAddText(chatId, text);
        return;
      }
      if (pendingAdds.has(chatId)) {
        pendingAdds.delete(chatId);
        if (cancel) {
          await reply(chatId, 'Добавление дома отменено.');
          return;
        }
      }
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
      else if (text === '📄 Документы дома' || text === '/docs') await showHouseDocs(chatId);
      else if (text === '/invite' || text === '/пригласить') await showInvite(chatId, update.message.from?.username ?? '');
      else await reply(chatId, 'Не понимаю команду. Выберите пункт меню.');
      return;
    }
    if (update.callback_query) {
      pendingQueries.delete(chatId);
      pendingAdds.delete(chatId);
      await telegram.answerCallbackQuery({ id: update.callback_query.id });
      const { command, args } = parseCallback(update.callback_query.data);
      if (command === 'house') await showHouses(chatId);
      else if (command === 'addhouse') await askAddHouse(chatId);
      else if (command === 'aq') await chooseQuarter(chatId, args[0] ?? '');
      else if (command === 'checks') await showParts(chatId);
      else if (command === 'h') {
        const quarter = args[0] ?? '';
        const house = args[1] ?? '';
        sessions.patch(chatId, { quarter, house });
        const sections = await refreshHouseSections(quarter, house);
        await reply(chatId, formatHouseDocs(quarter, house, sections));
        await showMenu(chatId);
      } else if (command === 'docs') await showHouseDocs(chatId);
      else if (command === 'l') await showSections(chatId, args[0]);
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
