// Клиент Telegram Bot API: опрос апдейтов, сообщения, фотографии, документы, скачивание файлов, ответы на нажатия.
// Модуль знает только Bot API; сервера демо и сайта NW он не касается.

/** Предел длины текста сообщения в знаках. */
export const MESSAGE_LIMIT = 4096;

/** Ошибка ответа Telegram: описание из тела ответа, иначе — код статуса. */
const failure = (payload, status) => {
  const description = typeof payload?.description === 'string' ? payload.description : `HTTP ${String(status)}`;
  const error = new Error(`Telegram: ${description}`);
  error.status = status;
  return error;
};

/**
 * Клиент Bot API.
 * @param {{token: string, baseUrl?: string}} options токен бота и адрес Bot API.
 * @returns {object} методы Bot API.
 */
export const createTelegram = ({ token, baseUrl = 'https://api.telegram.org' }) => {
  const apiBase = String(baseUrl).replace(/\/+$/, '');
  const post = async (method, body) => {
    const response = await fetch(`${apiBase}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => undefined);
    if (!response.ok || payload?.ok !== true) throw failure(payload, response.status);
    return payload.result;
  };

  return {
    async getMe() {
      return post('getMe', {});
    },
    async getUpdates({ offset = 0, timeout = 25 } = {}) {
      const url = new URL(`${apiBase}/bot${token}/getUpdates`);
      url.searchParams.set('offset', String(offset));
      url.searchParams.set('timeout', String(timeout));
      const response = await fetch(url);
      const payload = await response.json().catch(() => undefined);
      if (!response.ok || payload?.ok !== true) throw failure(payload, response.status);
      return Array.isArray(payload.result) ? payload.result : [];
    },
    async getFile({ fileId }) {
      return post('getFile', { file_id: fileId });
    },
    async downloadFile({ filePath }) {
      const response = await fetch(`${apiBase}/file/bot${token}/${filePath}`);
      if (!response.ok) {
        const payload = await response.json().catch(() => undefined);
        throw failure(payload, response.status);
      }
      return new Uint8Array(await response.arrayBuffer());
    },
    async sendMessage({ chatId, text, replyMarkup, parseMode }) {
      return post('sendMessage', {
        chat_id: chatId,
        text,
        ...(parseMode ? { parse_mode: parseMode } : {}),
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    },
    async sendPhoto({ chatId, bytes, fileName, caption, contentType = 'image/png' }) {
      const form = new FormData();
      form.set('chat_id', String(chatId));
      if (caption) form.set('caption', caption);
      form.set('photo', new Blob([bytes], { type: contentType }), fileName);
      const response = await fetch(`${baseUrl}/bot${token}/sendPhoto`, { method: 'POST', body: form });
      const payload = await response.json().catch(() => undefined);
      if (!response.ok || payload?.ok !== true) throw failure(payload, response.status);
      return payload.result;
    },
    async sendDocument({ chatId, bytes, fileName, caption, contentType = 'application/pdf' }) {
      const form = new FormData();
      form.set('chat_id', String(chatId));
      if (caption) form.set('caption', caption);
      form.set('document', new Blob([bytes], { type: contentType }), fileName);
      const response = await fetch(`${baseUrl}/bot${token}/sendDocument`, { method: 'POST', body: form });
      const payload = await response.json().catch(() => undefined);
      if (!response.ok || payload?.ok !== true) throw failure(payload, response.status);
      return payload.result;
    },
    async answerCallbackQuery({ id, text }) {
      return post('answerCallbackQuery', { callback_query_id: id, ...(text ? { text } : {}) });
    },
  };
};
