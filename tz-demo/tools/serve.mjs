#!/usr/bin/env node
// Локальный предпросмотр демо: раздаёт папку tz-demo по http://127.0.0.1:<порт>/, корень — собранная страница.
// Пути /api/agent-tasks… обслуживают файл задач агента data/agent-tasks.md: чтение снимка, типовая задача записи,
// сохранение раздела записи и общей инструкции (agent-tasks.mjs); запросы маршрутов принимаются только под
// именем хоста петли и с тем же origin.
// Использование: node tz-demo/tools/serve.mjs (порт можно задать в PORT).
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, relative, resolve, sep } from 'node:path';
import { LIMITS, TASKS_PATH, readTasks, typicalTask, withCommon, withTask, writeTasks } from './agent-tasks.mjs';
import { currentRevision, loadRevision, readRegistry, ROOT } from './lib.mjs';

const PORT = Number(process.env.PORT ?? 8765);
const DEMO = resolve(ROOT, 'tz-demo');
const INDEX = resolve(DEMO, 'TZ-control.html');
const API = '/api/agent-tasks';
// Предел тела запроса сохранения: текст задачи с запасом на пределы agent-tasks.mjs.
const BODY_LIMIT = 16 * 1024;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

// Ответ маршрута с кодом состояния; сообщение попадает на страницу как есть.
class Reply extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const sendJson = (res, status, payload) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(payload));
};
const sendText = (res, status, message) => {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' }).end(message);
};

// Тело запроса до предела; тело больше предела читается до конца и отвергается — ответ доходит до страницы.
const readBody = (req) => new Promise((resolvePromise, reject) => {
  const chunks = [];
  let size = 0;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > BODY_LIMIT) chunks.length = 0;
    else chunks.push(chunk);
  });
  req.on('end', () => {
    if (size > BODY_LIMIT) reject(new Reply(413, `тело запроса больше ${BODY_LIMIT / 1024} КБ`));
    else resolvePromise(Buffer.concat(chunks));
  });
  req.on('error', reject);
});

// Реестр текущей ревизии — записи, которым соответствуют разделы файла задач; тесты подставляют свой список.
const recordsOf = (records) => {
  if (records) return records;
  const revision = loadRevision(currentRevision());
  const registry = readRegistry(revision);
  if (!registry) throw new Reply(500, `Нет реестра ревизии ${revision.n} — сначала соберите его: node tz-demo/tools/build-registry.mjs ${revision.n}`);
  return registry;
};
const recordOf = (id, records) => records.find((record) => record.id === id)
  ?? (() => { throw new Reply(404, `записи ${id} нет в реестре текущей ревизии`); })();

// Путь к файлу задач для строки состояния окна: от корня репозитория; файл вне репозитория показывается абсолютным путём.
const displayPath = (path) => {
  const rel = relative(ROOT, path);
  return rel.startsWith('..') ? path : rel.split(sep).join('/');
};

// Снимок файла задач — ответ GET: версия, пределы, путь, общая инструкция и разделы с признаком типовой задачи.
function snapshot(tasksPath, records) {
  const file = readTasks(tasksPath);
  const byId = new Map(records.map((record) => [record.id, record]));
  const tasks = {};
  for (const [id, text] of file.tasks) {
    const record = byId.get(id);
    tasks[id] = { text, typical: Boolean(record) && text === typicalTask(record) };
  }
  return { version: file.version, limits: LIMITS, file: displayPath(tasksPath), common: file.common, tasks };
}

// Тело сохранения — JSON { text, version } после проверок content-type.
async function readSaveBody(req) {
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new Reply(415, 'нужен content-type: application/json');
  const raw = await readBody(req);
  let body;
  try {
    body = JSON.parse(raw.toString('utf8'));
  } catch (error) {
    throw new Reply(400, `тело запроса — не JSON: ${error.message}`);
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Reply(400, 'ожидается JSON с полями text и version');
  if (typeof body.version !== 'string' || !body.version) throw new Reply(400, 'нет версии файла: перезагрузите страницу');
  if (typeof body.text !== 'string') throw new Reply(400, 'поле text должно быть строкой');
  return body;
}

// Сохранение: версия файла сверяется с прочитанной страницей, новый текст собирается заменой одной части и пишется на диск.
async function save(req, tasksPath, records, replace) {
  const { text, version } = await readSaveBody(req);
  const file = readTasks(tasksPath);
  if (file.version !== version) throw new Reply(409, 'файл задач изменён после чтения страницей — перезагрузите страницу');
  let next;
  try {
    next = replace(file.text, text, records);
  } catch (error) {
    // Ошибки текста — отказ запросу (400); ответ маршрута, например неизвестная запись, проходит своим кодом.
    throw error instanceof Reply ? error : new Reply(400, error.message);
  }
  writeTasks(tasksPath, next);
  return snapshot(tasksPath, records);
}

// Маршруты задач агента. Возвращает true, если путь относится к ним; иначе файл отдаётся как статический.
async function agentTasks(req, res, pathname, tasksPath, records) {
  if (pathname !== API && !pathname.startsWith(`${API}/`)) return false;
  try {
    if (!isLocalHost(req)) throw new Reply(403, 'запрос под чужим именем хоста запрещён');
    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin !== '' && hostOf(origin) !== req.headers.host) throw new Reply(403, 'запрос с другого origin запрещён');
    const method = req.method ?? 'GET';
    const unsupported = () => new Reply(405, `метод ${method} не поддерживается`);
    if (pathname === API) {
      if (method !== 'GET') throw unsupported();
      sendJson(res, 200, snapshot(tasksPath, recordsOf(records)));
    } else if (pathname === `${API}/common`) {
      if (method !== 'PUT') throw unsupported();
      sendJson(res, 200, await save(req, tasksPath, recordsOf(records), (text, common) => withCommon(text, common)));
    } else if (pathname.startsWith(`${API}/typical/`)) {
      if (method !== 'GET') throw unsupported();
      sendJson(res, 200, { text: typicalTask(recordOf(pathname.slice(API.length + '/typical/'.length), recordsOf(records))) });
    } else {
      if (method !== 'PUT') throw unsupported();
      const id = pathname.slice(API.length + 1);
      sendJson(res, 200, await save(req, tasksPath, recordsOf(records), (text, task, list) => withTask(text, { id, title: recordOf(id, list).short, task })));
    }
  } catch (error) {
    sendJson(res, error instanceof Reply ? error.status : 500, { error: error.message });
  }
  return true;
}

// Host заголовка Origin; null — значение не URL, то есть чужой origin.
function hostOf(origin) {
  try {
    return new URL(origin).host;
  } catch (error) {
    return null;
  }
}

// Host запроса — петля с портом сервера: страница, открытая под чужим именем (DNS rebinding), не проходит
// по одному совпадению Origin и Host.
const isLocalHost = (req) => [`127.0.0.1:${req.socket.localPort}`, `localhost:${req.socket.localPort}`].includes(req.headers.host);

// Сервер предпросмотра: задачи агента по путям /api/agent-tasks…, остальные пути — файлы папки tz-demo.
export function createDemoServer({ tasksPath = TASKS_PATH, records = null } = {}) {
  return createServer(async (req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    } catch (error) {
      sendText(res, 400, `путь запроса не разбирается: ${error.message}`);
      return;
    }
    if (await agentTasks(req, res, pathname, tasksPath, records)) return;
    const target = pathname === '/' ? INDEX : resolve(DEMO, `.${pathname}`);
    if (target !== DEMO && !target.startsWith(DEMO + sep)) {
      res.writeHead(403).end();
      return;
    }
    try {
      const body = await readFile(target);
      res.writeHead(200, { 'content-type': TYPES[extname(target)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Не найдено');
    }
  });
}

if (import.meta.main) {
  createDemoServer().listen(PORT, '127.0.0.1', () => console.log(`Демо открыто для предпросмотра: http://127.0.0.1:${PORT}/`));
}
