// Клиент «Чертежей NW» (drawing5) для сервера демо: те же host-роуты плагина /plugins/drawing5/api,
// что у окна «Чертежи» и Telegram-бота. Кварталы, дома и документы живут в drawing5, а не в демо.
// Чтение и создание — JSON-запросами, загрузка PDF и ТЗ — потоковым форвардом multipart-тела запроса.
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';

/** Предел ожидания обычного запроса к «Чертежам». */
const REQUEST_TIMEOUT_MS = 30_000;

/** Предел ожидания загрузки PDF: сайт NW сам обрывает загрузку через 120 с. */
const UPLOAD_TIMEOUT_MS = 120_000;

/** Ошибка «Чертежей»: сбой сети, таймаут или ответ инструмента с текстом. */
export class Drawing5Error extends Error {
  /**
   * @param {string} message текст для пользователя.
   * @param {number} [status] HTTP-статус ответа плагина, если он был.
   */
  constructor(message, status) {
    super(message);
    this.name = 'Drawing5Error';
    this.status = status;
  }
}

/**
 * @param {Response} response ответ fetch.
 * @param {string} what название действия для сообщения.
 * @returns {Promise<object>} разобранный JSON.
 */
const readJson = async (response, what) => {
  const payload = await response.json().catch(() => undefined);
  if (!response.ok) {
    const message = typeof payload?.error === 'string' && payload.error.trim()
      ? payload.error
      : `сайт NW ответил ${response.status}`;
    throw new Drawing5Error(`Чертежи NW: ${what} — ${message}`, response.status);
  }
  if (!payload || typeof payload !== 'object') throw new Drawing5Error(`Чертежи NW: ${what} — пустой ответ`, 502);
  return payload;
};

/**
 * @param {string} baseUrl корень роутов /plugins/drawing5/api.
 * @param {string} path путь роута, начинается с «/».
 * @param {RequestInit} init параметры fetch.
 * @param {string} what название действия для сообщения.
 * @returns {Promise<object>} JSON-ответ.
 */
const request = async (baseUrl, path, init, what) => {
  let response;
  try {
    response = await fetch(`${baseUrl}${path}`, init);
  } catch (error) {
    const cause = error instanceof Error && error.name === 'TimeoutError'
      ? 'сайт NW не ответил вовремя'
      : (error instanceof Error ? error.message : String(error));
    throw new Drawing5Error(`Чертежи NW недоступны: ${what} — ${cause}`, 502);
  }
  return readJson(response, what);
};

/**
 * Переслать тело входящего запроса (multipart) на роут плагина потоком.
 * @param {import('node:http').IncomingMessage} req входящий запрос демо.
 * @param {string} targetUrl адрес роута плагина с параметрами.
 * @param {string} what название действия для сообщения.
 * @param {number} timeoutMs предел ожидания ответа.
 * @returns {Promise<{status: number, payload: object|string|null}>} статус и тело ответа сайта NW.
 */
const forwardMultipart = (req, targetUrl, what, timeoutMs = UPLOAD_TIMEOUT_MS) => new Promise((resolvePromise, reject) => {
  let url;
  try {
    url = new URL(targetUrl);
  } catch (error) {
    reject(new Drawing5Error(`Чертежи NW: ${what} — адрес не разобран: ${error.message}`, 502));
    return;
  }
  const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
  const headers = {};
  for (const name of ['content-type', 'content-length']) {
    if (typeof req.headers[name] === 'string') headers[name] = req.headers[name];
  }
  let settled = false;
  const fail = (error) => {
    if (settled) return;
    settled = true;
    reject(error);
  };
  const upstream = send(url, { method: 'POST', headers }, (response) => {
    const chunks = [];
    response.on('data', (chunk) => chunks.push(chunk));
    response.on('error', fail);
    response.on('end', () => {
      if (settled) return;
      settled = true;
      const text = Buffer.concat(chunks).toString('utf8');
      let payload = null;
      try {
        payload = JSON.parse(text);
      } catch (error) {
        payload = text; // не JSON — роут ответит текстом; причина останется в сообщении
      }
      resolvePromise({ status: response.statusCode ?? 502, payload });
    });
  });
  upstream.setTimeout(timeoutMs, () => {
    upstream.destroy(new Drawing5Error(`Чертежи NW: ${what} — сайт NW не ответил вовремя`, 504));
  });
  upstream.on('error', (error) => fail(error instanceof Drawing5Error
    ? error
    : new Drawing5Error(`Чертежи NW недоступны: ${what} — ${error.message}`, 502)));
  req.on('aborted', () => { upstream.destroy(new Drawing5Error(`Чертежи NW: ${what} — загрузка прервана`, 400)); });
  req.on('error', (error) => { upstream.destroy(); fail(new Drawing5Error(`Чертежи NW: ${what} — запрос не прочитан: ${error.message}`, 400)); });
  req.pipe(upstream);
});

/**
 * Клиент «Чертежей NW».
 * @param {{baseUrl: string}} options корень host-роутов плагина drawing5 на сайте NW.
 * @returns {object} методы кварталов, домов, разделов, документов ТЗ и загрузки.
 */
export const createDrawing5 = ({ baseUrl }) => {
  const root = String(baseUrl).replace(/\/+$/, '');

  const callTool = async (tool, args, what, mcpPath = '/tool') => {
    const payload = await request(root, mcpPath, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tool, args }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }, what);
    const result = payload.result;
    if (result && typeof result === 'object' && result.json && typeof result.json === 'object') return result.json;
    throw new Drawing5Error(`Чертежи NW: ${what} — неожиданный ответ`, 502);
  };

  const postJson = async (path, body, what) => request(root, path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  }, what);

  // Удаление сначала идёт host-роутом плагина; если плагин на сайте NW ещё старый и
  // маршрута нет (405/пустой 404), повторяем REST-запросом к drawing5 с токеном из окружения.
  const restDelete = async (restPath, what) => {
    const restUrl = String(process.env.DRAWING5_SERVER_URL ?? '').trim();
    const token = String(process.env.DRAWING5_API_KEY ?? '').trim();
    if (!restUrl || !token) {
      throw new Drawing5Error(`Чертежи NW: ${what} — маршрут плагина недоступен, а DRAWING5_SERVER_URL/DRAWING5_API_KEY не заданы`, 502);
    }
    let response;
    try {
      response = await fetch(`${restUrl.replace(/\/+$/, '')}${restPath}`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      const cause = error instanceof Error && error.name === 'TimeoutError'
        ? 'сервер drawing5 не ответил вовремя'
        : (error instanceof Error ? error.message : String(error));
      throw new Drawing5Error(`Чертежи NW недоступны: ${what} — ${cause}`, 502);
    }
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const message = typeof payload?.error === 'string' && payload.error.trim()
        ? payload.error
        : `сервер drawing5 ответил ${response.status}`;
      throw new Drawing5Error(`Чертежи NW: ${what} — ${message}`, response.status);
    }
    return payload ?? {};
  };

  const remove = async ({ pluginPath, body, restPath, what }) => {
    let response;
    try {
      response = await fetch(`${root}${pluginPath}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      const cause = error instanceof Error && error.name === 'TimeoutError'
        ? 'сайт NW не ответил вовремя'
        : (error instanceof Error ? error.message : String(error));
      throw new Drawing5Error(`Чертежи NW недоступны: ${what} — ${cause}`, 502);
    }
    const payload = await response.json().catch(() => null);
    if (response.ok) return payload ?? {};
    const hasError = payload !== null && typeof payload === 'object' && typeof payload.error === 'string' && payload.error.trim() !== '';
    if (!hasError && (response.status === 405 || response.status === 404)) {
      return restDelete(restPath, what);
    }
    const message = hasError ? payload.error : `сайт NW ответил ${response.status}`;
    throw new Drawing5Error(`Чертежи NW: ${what} — ${message}`, response.status);
  };

  return {
    /** Список кварталов компании. */
    async listDevelopments() {
      const payload = await callTool('list_developments', {}, 'список кварталов');
      return Array.isArray(payload.developments) ? payload.developments : [];
    },
    /** Дома квартала. */
    async listHouses(developmentId) {
      const payload = await callTool('list_houses', { development_id: developmentId }, 'список домов');
      return Array.isArray(payload.houses) ? payload.houses : [];
    },
    /** Разделы дома и версии комплектов. */
    async listSections(houseId) {
      const payload = await callTool('list_sections', { house_id: houseId }, 'разделы дома');
      return Array.isArray(payload.sections) ? payload.sections : [];
    },
    /** Документы ТЗ компании (включая брифы — фильтр по category делает вызывающий). */
    async listTzDocuments() {
      const payload = await callTool('tz_list_documents', {}, 'список документов ТЗ', '/tz/tool');
      return Array.isArray(payload.documents) ? payload.documents : [];
    },
    /** Новый квартал. */
    async createDevelopment(name) {
      return postJson('/create-development', { name }, 'создание квартала');
    },
    /** Новое здание в квартале. */
    async createHouse(developmentId, name) {
      return postJson('/create-house', { development_id: developmentId, name }, 'создание дома');
    },
    /**
     * Загрузка PDF комплекта: multipart-тело запроса уходит на роут плагина /upload.
     * @param {import('node:http').IncomingMessage} req входящий запрос демо.
     * @param {{developmentId: string, houseId: string, section?: string, version?: string}} params куда и какую версию.
     * @returns {Promise<{status: number, payload: object|string|null}>} ответ сайта NW.
     */
    async uploadPdf(req, { developmentId, houseId, section, version }) {
      const params = new URLSearchParams({ development_id: developmentId, house_id: houseId });
      if (section) params.set('section', section);
      if (version) params.set('version', version);
      return forwardMultipart(req, `${root}/upload?${params.toString()}`, 'загрузка PDF');
    },
    /**
     * Загрузка документа ТЗ компании: multipart-тело запроса уходит на роут плагина /tz/upload.
     * @param {import('node:http').IncomingMessage} req входящий запрос демо.
     * @param {{level?: string, category?: string}} params уровень и раздел окна ТЗ.
     * @returns {Promise<{status: number, payload: object|string|null}>} ответ сайта NW.
     */
    async uploadTz(req, { level = 'company', category = 'tz' } = {}) {
      const params = new URLSearchParams({ level, category });
      return forwardMultipart(req, `${root}/tz/upload?${params.toString()}`, 'загрузка ТЗ');
    },
    /**
     * Удалить документ ТЗ/брифа компании со всеми версиями: роут плагина /tz/delete или REST DELETE.
     * @param {string} documentId Идентификатор документа требований.
     * @returns {Promise<object>} Ответ «Чертежей NW».
     */
    async deleteTz(documentId) {
      return remove({
        pluginPath: '/tz/delete', body: { document_id: documentId },
        restPath: `/tz/documents/${encodeURIComponent(documentId)}`, what: 'удаление ТЗ',
      });
    },
    /**
     * Удалить одну версию документа ТЗ/брифа через REST «Чертежей NW».
     * @param {string} documentId Идентификатор документа требований.
     * @param {string} version Метка версии, например v2.
     * @returns {Promise<object>} Ответ «Чертежей NW».
     */
    async deleteTzVersion(documentId, version) {
      const restUrl = String(process.env.DRAWING5_SERVER_URL ?? '').trim();
      const token = String(process.env.DRAWING5_API_KEY ?? '').trim();
      if (!restUrl || !token) {
        throw new Drawing5Error('Чертежи NW: удаление версии ТЗ — DRAWING5_SERVER_URL/DRAWING5_API_KEY не заданы', 502);
      }
      let response;
      try {
        response = await fetch(`${restUrl.replace(/\/+$/, '')}/tz/documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(version)}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (error) {
        const cause = error instanceof Error && error.name === 'TimeoutError'
          ? 'сервер drawing5 не ответил вовремя'
          : (error instanceof Error ? error.message : String(error));
        throw new Drawing5Error(`Чертежи NW недоступны: удаление версии ТЗ — ${cause}`, 502);
      }
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const message = typeof payload?.error === 'string' && payload.error.trim()
          ? payload.error
          : `сервер drawing5 ответил ${response.status}`;
        throw new Drawing5Error(`Чертежи NW: удаление версии ТЗ — ${message}`, response.status);
      }
      return payload ?? {};
    },
    /** Удалить комплекс (документ) из здания. */
    async deleteDocument(documentId) {
      return remove({
        pluginPath: '/delete', body: { document_id: documentId },
        restPath: `/documents/${encodeURIComponent(documentId)}`, what: 'удаление документа',
      });
    },
    /** Удалить квартал со всеми домами и документами. */
    async deleteDevelopment(developmentId) {
      return remove({
        pluginPath: '/delete-development', body: { development_id: developmentId },
        restPath: `/developments/${encodeURIComponent(developmentId)}`, what: 'удаление квартала',
      });
    },
    /** Удалить дом со всеми документами. */
    async deleteHouse(developmentId, houseId) {
      return remove({
        pluginPath: '/delete-house', body: { development_id: developmentId, house_id: houseId },
        restPath: `/developments/${encodeURIComponent(developmentId)}/houses/${encodeURIComponent(houseId)}`,
        what: 'удаление дома',
      });
    },
  };
};
