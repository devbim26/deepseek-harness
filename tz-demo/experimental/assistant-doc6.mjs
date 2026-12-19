// Прокси-клиент DOC6.0 для ассистента: /api/ask, /api/deep, /api/docs, /api/state и /figure.
// Ключ DOCEXP_CHAT_KEY уходит заголовком X-Api-Key только из процесса сервера.
const fail = (status, message) => Object.assign(new Error(message), { status });
const HEALTH_TIMEOUT_MS = 3000;

const readPayload = async (response) => {
  const type = response.headers.get('content-type') || '';
  if (type.includes('application/json')) return response.json().catch(() => null);
  const text = await response.text().catch(() => '');
  if (!text) return null;
  try { return JSON.parse(text); } catch { return text; }
};

const upstreamMessage = (payload, status) => {
  if (payload && typeof payload === 'object' && typeof payload.error === 'string' && payload.error.trim()) return payload.error.trim();
  if (typeof payload === 'string' && payload.trim()) return payload.trim().slice(0, 300);
  return `сервер ответил ${status}`;
};

const mapStatus = (status, message) => {
  if (status === 401) return fail(401, `DOC6.0: неверный ключ доступа — проверьте DOCEXP_CHAT_KEY (${message})`);
  if (status === 429) return fail(429, `DOC6.0: ${message}`);
  if (status === 400) return fail(400, `DOC6.0: ${message}`);
  return fail(502, `DOC6.0 ответил ${status}: ${message}`);
};

const timeoutError = (error) => error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');

/**
 * @param {{baseUrl: string, apiKey?: string, timeoutMs?: number, fetchImpl?: typeof fetch}} options
 * @returns {{keyConfigured: boolean, baseUrl: string, ask: Function, deepState: Function, docs: Function, state: Function, figure: Function, health: () => Promise<boolean>}}
 */
export function createDoc6Client({ baseUrl, apiKey = '', timeoutMs = 120_000, fetchImpl = fetch } = {}) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  let root;
  try { root = new URL(base); } catch { throw new Error(`адрес DOC6.0 не разобран: ${baseUrl}`); }
  if (!/^https?:$/.test(root.protocol)) throw new Error(`адрес DOC6.0 должен быть http(s): ${baseUrl}`);
  const key = String(apiKey || '').trim();
  const headers = (json) => ({
    accept: 'application/json',
    ...(json ? { 'content-type': 'application/json' } : {}),
    ...(key ? { 'x-api-key': key } : {}),
  });

  async function requestJson(path, { method = 'GET', body } = {}) {
    let response;
    try {
      response = await fetchImpl(`${base}${path}`, {
        method,
        headers: headers(body !== undefined),
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timeout = timeoutError(error);
      throw fail(timeout ? 504 : 502, timeout ? 'DOC6.0 не ответил вовремя' : `DOC6.0 недоступен: ${error?.message ?? String(error)}`);
    }
    const payload = await readPayload(response);
    if (!response.ok) throw mapStatus(response.status, upstreamMessage(payload, response.status));
    if (payload === null || typeof payload !== 'object') throw fail(502, 'DOC6.0 вернул пустой ответ');
    return payload;
  }

  return {
    keyConfigured: key !== '',
    baseUrl: base,
    ask: (body) => requestJson('/api/ask', { method: 'POST', body }),
    deepState: (runId) => requestJson(`/api/deep?run=${encodeURIComponent(runId)}`),
    docs: () => requestJson('/api/docs'),
    state: () => requestJson('/api/state'),
    async health() {
      try {
        const response = await fetchImpl(`${base}/api/state`, {
          headers: headers(false),
          signal: AbortSignal.timeout(Math.max(1, Math.min(timeoutMs, HEALTH_TIMEOUT_MS))),
        });
        return response.ok;
      } catch (error) {
        void error;
        return false;
      }
    },
    async figure({ doc, file }) {
      const query = new URLSearchParams();
      if (doc) query.set('doc', doc);
      if (file) query.set('file', file);
      let response;
      try {
        response = await fetchImpl(`${base}/figure?${query.toString()}`, {
          headers: { accept: 'image/*', ...(key ? { 'x-api-key': key } : {}) },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        const timeout = timeoutError(error);
        throw fail(timeout ? 504 : 502, timeout ? 'DOC6.0 не ответил вовремя' : `DOC6.0 недоступен: ${error?.message ?? String(error)}`);
      }
      if (!response.ok) {
        const payload = await readPayload(response);
        throw mapStatus(response.status, upstreamMessage(payload, response.status));
      }
      const contentType = response.headers.get('content-type') || '';
      if (!/^image\//i.test(contentType)) throw fail(502, 'DOC6.0 вернул не картинку');
      const bytes = Buffer.from(await response.arrayBuffer());
      return { contentType, cacheControl: response.headers.get('cache-control') || 'private, max-age=3600', bytes };
    },
  };
}
