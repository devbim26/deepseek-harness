// Маршруты ассистента /api/assistant/*: конфигурация, прокси DOC6.0 и запуск/опрос
// агента-консультанта на сайте NW. Модуль самодостаточен и не зависит от serve.mjs.
const BODY_LIMIT = 64 * 1024;
const RUN_ID = /^[A-Za-z0-9_-]{1,64}$/;
const FIGURE_FILE = /^figures\/[A-Za-z0-9_.-]+\.(?:png|jpe?g)$/i;
const HISTORY_LIMIT = 6;

const fail = (status, message) => Object.assign(new Error(message), { status });
const statusOf = (error) => (Number.isInteger(error?.status) && error.status >= 400 && error.status < 600 ? error.status : 500);

const sendJson = (res, status, payload) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(payload));
};

function readJsonBody(req) {
  return new Promise((resolvePromise, reject) => {
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
      reject(fail(415, 'нужен content-type: application/json'));
      return;
    }
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > BODY_LIMIT) chunks.length = 0;
      else chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > BODY_LIMIT) { reject(fail(413, `тело запроса больше ${BODY_LIMIT / 1024} КБ`)); return; }
      try { resolvePromise(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (error) { reject(fail(400, `тело запроса — не JSON: ${error.message}`)); }
    });
    req.on('error', (error) => reject(fail(400, `запрос не прочитан: ${error.message}`)));
  });
}

const requiredString = (body, name, max) => {
  const value = body[name];
  if (typeof value !== 'string' || value.trim() === '' || value.length > max) {
    throw fail(400, `поле «${name}» — непустая строка до ${max} знаков`);
  }
  return value.trim();
};

const optionalBool = (body, name) => {
  const value = body[name];
  if (value === undefined || value === null) return false;
  if (typeof value !== 'boolean') throw fail(400, `поле «${name}» должно быть логическим`);
  return value;
};

function normalizeDocTypes(value) {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.length > 16) throw fail(400, 'поле «doc_types» — массив до 16 типов ТНПА');
  const types = [];
  for (const item of value) {
    if (typeof item !== 'string') throw fail(400, 'типы ТНПА в «doc_types» — строки');
    const type = item.trim();
    if (!type) continue;
    if (type.length > 40) throw fail(400, 'тип ТНПА в «doc_types» длиннее 40 знаков');
    if (!types.includes(type)) types.push(type);
  }
  return types.length ? types : null;
}

function normalizeDoc(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw fail(400, 'поле «doc» — строка с шифром документа или null');
  const doc = value.trim();
  if (!doc) return null;
  if (doc.length > 160) throw fail(400, 'поле «doc» длиннее 160 знаков');
  return doc;
}

function normalizeHistory(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw fail(400, 'поле «history» — массив реплик');
  const rows = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const role = item.role === 'user' || item.role === 'assistant' ? item.role : '';
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    if (!role || !text) continue;
    rows.push({ role, text: text.slice(0, 4000) });
  }
  return rows.slice(-HISTORY_LIMIT);
}

/**
 * @param {{doc6: object, consultant: object, contextOf?: Function, pollMs?: number, runTimeoutMs?: number, now?: () => number}} options
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, pathname: string, search: string) => Promise<boolean>}
 */
export function createAssistantRoutes({ doc6, consultant, contextOf, pollMs = 2000, runTimeoutMs = 900_000, now = () => Date.now() }) {
  const runs = new Map();
  const probe = async (service) => {
    if (typeof service?.health !== 'function') return false;
    try {
      return (await service.health()) === true;
    } catch (error) {
      void error;
      return false;
    }
  };

  return async function assistantRoutes(req, res, pathname, search) {
    if (!pathname.startsWith('/api/assistant/')) return false;
    try {
      const method = req.method ?? 'GET';
      if (pathname === '/api/assistant/config') {
        if (method !== 'GET') throw fail(405, `метод ${method} не поддерживается`);
        sendJson(res, 200, { norm: { keyConfigured: doc6.keyConfigured === true }, docs: { agentId: consultant.agentId }, pollMs });
        return true;
      }
      if (pathname === '/api/assistant/health') {
        if (method !== 'GET') throw fail(405, `метод ${method} не поддерживается`);
        const mode = new URLSearchParams(search).get('mode') ?? '';
        if (mode !== 'docs' && mode !== 'norm') throw fail(400, 'параметр mode — docs или norm');
        const ok = await probe(mode === 'norm' ? doc6 : consultant);
        sendJson(res, ok ? 200 : 503, { ok, mode });
        return true;
      }
      if (pathname === '/api/assistant/norm/ask') {
        if (method !== 'POST') throw fail(405, `метод ${method} не поддерживается`);
        const body = await readJsonBody(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'ожидается JSON с полем question');
        const question = requiredString(body, 'question', 4000);
        const docTypes = normalizeDocTypes(body.doc_types);
        const doc = normalizeDoc(body.doc);
        const deep = optionalBool(body, 'deep');
        const tree = optionalBool(body, 'tree');
        const useHistory = optionalBool(body, 'use_history');
        if (deep && tree) throw fail(400, 'режимы «дип-ресерч» и «древо решений» несовместимы');
        const history = normalizeHistory(body.history);
        const payload = { question, doc_types: docTypes, doc, deep, tree, use_history: useHistory, history };
        sendJson(res, 200, await doc6.ask(payload));
        return true;
      }
      if (pathname === '/api/assistant/norm/deep') {
        if (method !== 'GET') throw fail(405, `метод ${method} не поддерживается`);
        const runId = new URLSearchParams(search).get('run') ?? '';
        if (!RUN_ID.test(runId)) throw fail(400, 'параметр run — идентификатор до 64 знаков');
        sendJson(res, 200, await doc6.deepState(runId));
        return true;
      }
      if (pathname === '/api/assistant/norm/docs') {
        if (method !== 'GET') throw fail(405, `метод ${method} не поддерживается`);
        sendJson(res, 200, await doc6.docs());
        return true;
      }
      if (pathname === '/api/assistant/norm/state') {
        if (method !== 'GET') throw fail(405, `метод ${method} не поддерживается`);
        sendJson(res, 200, await doc6.state());
        return true;
      }
      if (pathname === '/api/assistant/norm/figure') {
        if (method !== 'GET') throw fail(405, `метод ${method} не поддерживается`);
        const params = new URLSearchParams(search);
        const doc = params.get('doc') ?? '';
        const file = params.get('file') ?? '';
        if (!doc || doc.length > 160 || /[\\/\u0000-\u001f]/.test(doc) || doc.includes('..')) throw fail(400, 'параметр doc недопустим');
        if (!FIGURE_FILE.test(file)) throw fail(400, 'параметр file должен быть путём figures/<имя>.png|jpg');
        const image = await doc6.figure({ doc, file });
        res.writeHead(200, {
          'content-type': image.contentType,
          'content-length': String(image.bytes.length),
          'cache-control': image.cacheControl || 'private, max-age=3600',
        });
        res.end(image.bytes);
        return true;
      }
      if (pathname === '/api/assistant/doc/ask') {
        if (method !== 'POST') throw fail(405, `метод ${method} не поддерживается`);
        const body = await readJsonBody(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'ожидается JSON с полями question, quarter, house');
        const question = requiredString(body, 'question', 4000);
        const quarter = requiredString(body, 'quarter', 128);
        const house = requiredString(body, 'house', 128);
        const document = normalizeDoc(body.document);
        let context = '';
        if (typeof contextOf === 'function') {
          try {
            context = (await contextOf({ quarter, house, document })) || '';
          } catch (error) {
            context = `Контекст загруженных документов недоступен: ${error?.message || String(error)}. Используйте инструменты drawing5 и tz, чтобы проверить загруженную документацию.`;
          }
        }
        const { runId } = await consultant.start({ question, quarter, house, document, context });
        runs.set(runId, now());
        for (const key of runs.keys()) { if (runs.size <= 500) break; runs.delete(key); }
        sendJson(res, 201, { runId });
        return true;
      }
      if (pathname === '/api/assistant/doc/run') {
        if (method !== 'GET') throw fail(405, `метод ${method} не поддерживается`);
        const runId = new URLSearchParams(search).get('id') ?? '';
        if (!RUN_ID.test(runId)) throw fail(400, 'параметр id — идентификатор до 64 знаков');
        if (!runs.has(runId)) throw fail(404, `прогон ${runId} не найден — сервер эксперимента мог перезапускаться`);
        const startedAt = runs.get(runId);
        if (now() - startedAt > runTimeoutMs) {
          runs.delete(runId);
          const minutes = Math.max(1, Math.round(runTimeoutMs / 60000));
          sendJson(res, 200, { status: 'failed', error: `консультант не закончил за ${minutes} мин` });
          return true;
        }
        const state = await consultant.run(runId);
        if (state.status === 'done' || state.status === 'failed') runs.delete(runId);
        sendJson(res, 200, state);
        return true;
      }
      throw fail(404, 'маршрут ассистента не найден');
    } catch (error) {
      sendJson(res, statusOf(error), { error: error?.message || 'ошибка маршрута ассистента' });
      return true;
    }
  };
}
