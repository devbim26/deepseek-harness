// Состояние чатов: выбранный дом и отмеченные записи.
// Состояние переживает перезапуск бота: файл пишется через временный, чтобы остаться целым при сбое.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Новое пустое состояние: отдельное на каждый экземпляр, чтобы экземпляры не делили чаты. */
const empty = () => ({ chats: {} });

/** Состояние по умолчанию для чата, которого ещё нет в файле. */
const blank = (chatId) => ({ chatId, quarter: '', house: '', marked: [] });

/**
 * Хранилище состояния чатов.
 * @param {{path: string}} options путь файла состояния.
 * @returns {{get: Function, patch: Function, clear: Function}} доступ к состоянию.
 */
export const createSessions = ({ path }) => {
  const file = resolve(path);
  let data = empty();
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.chats && typeof parsed.chats === 'object') data = parsed;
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
  };
};
