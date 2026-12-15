// Состояние чатов: выбранный дом и отмеченные записи.
// Состояние переживает перезапуск бота: файл пишется через временный, чтобы остаться целым при сбое.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Новое пустое состояние: отдельное на каждый экземпляр, чтобы экземпляры не делили чаты. */
const empty = () => ({ chats: {}, access: { grants: [], invites: {} } });

/** Состояние по умолчанию для чата, которого ещё нет в файле. */
const blank = (chatId) => ({ chatId, quarter: '', house: '', marked: [] });

/** Приведённое содержимое файла: старые файлы без раздела доступа получают пустой раздел. */
const normalize = (parsed) => {
  const data = parsed && typeof parsed === 'object' && parsed.chats && typeof parsed.chats === 'object' ? parsed : empty();
  if (!data.access || typeof data.access !== 'object') data.access = { grants: [], invites: {} };
  if (!Array.isArray(data.access.grants)) data.access.grants = [];
  if (!data.access.invites || typeof data.access.invites !== 'object') data.access.invites = {};
  return data;
};

/**
 * Хранилище состояния чатов.
 * @param {{path: string}} options путь файла состояния.
 * @returns {{get: Function, patch: Function, clear: Function, access: object}} доступ к состоянию.
 */
export const createSessions = ({ path }) => {
  const file = resolve(path);
  let data = empty();
  try {
    data = normalize(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    data = empty();
  }

  const save = () => {
    const temporary = `${file}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(data, null, 2)}\n`);
    renameSync(temporary, file);
  };

  return {
    get(chatId) {
      return data.chats[chatId] ?? blank(chatId);
    },
    patch(chatId, changes) {
      const next = { ...(data.chats[chatId] ?? blank(chatId)), ...changes, chatId };
      data.chats[chatId] = next;
      save();
      return next;
    },
    clear(chatId) {
      delete data.chats[chatId];
      save();
    },
    // Доступ: постоянные разрешения по числовому id пользователя и многоразовые приглашения.
    access: {
      isGranted(userId) {
        const id = String(userId);
        return data.access.grants.some((item) => String(item) === id);
      },
      grant(userId) {
        const id = String(userId);
        if (data.access.grants.some((item) => String(item) === id)) return false;
        data.access.grants.push(id);
        save();
        return true;
      },
      createInvite(code, inviter, inviterUsername = '') {
        data.access.invites[code] = { inviter: String(inviter), inviterUsername: String(inviterUsername ?? ''), at: Date.now() };
        save();
      },
      useInvite(code) {
        return data.access.invites[code] ?? null;
      },
    },
  };
};
