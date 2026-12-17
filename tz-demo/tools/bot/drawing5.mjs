// Клиент «Чертежей» NW (drawing5): кварталы, здания, загрузка PDF и состояние разбора.
// Модуль ходит только в host-роуты плагина drawing5 на сайте NW; токен и адрес сервера остаются на сайте.

/** Предел ожидания обычного запроса к «Чертежам». */
const REQUEST_TIMEOUT_MS = 30_000;

/** Предел ожидания загрузки PDF: сайт сам обрывает загрузку через 120 с. */
const UPLOAD_TIMEOUT_MS = 150_000;

/**
 * Прочитать JSON-ответ роута; ошибка сервера — с его текстом.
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
    throw new Error(`Чертежи NW: ${what} — ${message}`);
  }
  if (!payload || typeof payload !== 'object') throw new Error(`Чертежи NW: ${what} — пустой ответ`);
  return payload;
};

/**
 * Выполнить запрос к роуту плагина drawing5.
 * @param {string} baseUrl корень роутов `/plugins/drawing5/api`.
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
    throw new Error(`Чертежи NW недоступны: ${what} — ${cause}`);
  }
  return readJson(response, what);
};

/**
 * Клиент «Чертежей» NW.
 * @param {{baseUrl: string}} options корень host-роутов плагина drawing5 на сайте NW.
 * @returns {object} методы кварталов, зданий, загрузки PDF и статуса разбора.
 */
export const createDrawing5 = ({ baseUrl }) => {
  const root = String(baseUrl).replace(/\/+$/, '');

  /**
   * Вызвать read-only инструмент плагина через роут `/tool`.
   * @param {string} tool имя инструмента плагина.
   * @param {object} args аргументы инструмента.
   * @param {string} what название действия для сообщения.
   * @returns {Promise<object>} полезная нагрузка JSON.
   */
  const callTool = async (tool, args, what) => {
    const payload = await request(root, '/tool', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tool, args }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }, what);
    const result = payload.result;
    if (result && typeof result === 'object' && result.json && typeof result.json === 'object') return result.json;
    throw new Error(`Чертежи NW: ${what} — неожиданный ответ`);
  };

  const postJson = async (path, body, what) => {
    const payload = await request(root, path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }, what);
    return payload;
  };

  return {
    async listDevelopments() {
      const payload = await callTool('list_developments', {}, 'список кварталов');
      return Array.isArray(payload.developments) ? payload.developments : [];
    },
    async listHouses(developmentId) {
      const payload = await callTool('list_houses', { development_id: developmentId }, 'список домов');
      return Array.isArray(payload.houses) ? payload.houses : [];
    },
    async listSections(houseId) {
      const payload = await callTool('list_sections', { house_id: houseId }, 'разделы дома');
      return Array.isArray(payload.sections) ? payload.sections : [];
    },
    async createDevelopment(name) {
      return postJson('/create-development', { name }, 'создание квартала');
    },
    async createHouse(developmentId, name) {
      return postJson('/create-house', { development_id: developmentId, name }, 'создание дома');
    },
    async uploadPdf({ developmentId, houseId, section, version, bytes, fileName }) {
      const params = new URLSearchParams({ development_id: developmentId, house_id: houseId });
      if (section) params.set('section', section);
      if (version) params.set('version', version);
      const form = new FormData();
      form.set('file', new Blob([bytes], { type: 'application/pdf' }), fileName);
      return request(root, `/upload?${params.toString()}`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      }, 'загрузка PDF');
    },
    async documentState(documentId) {
      return callTool('get_document', { document_id: documentId }, 'состояние разбора PDF');
    },
  };
};
