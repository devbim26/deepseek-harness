#!/usr/bin/env node
// Локальный предпросмотр демо: раздаёт папку tz-demo по http://127.0.0.1:<порт>/, корень — собранная страница.
// Пути /api/agent-tasks… обслуживают файл задач агента data/agent-tasks.md: чтение снимка, типовая задача записи,
// сохранение раздела записи и общей инструкции (agent-tasks.mjs). Пути /api/nw… ведут к сайту NW (адрес —
// TZ_DEMO_NW_URL, по умолчанию петля с портом сайта): список агентов и файл отчёта проксируются, а проверка
// записи — задание на сервере (POST/GET /api/nw/jobs): сервер ставит задания в очередь с пределом
// параллельности, сам запускает прогон плагина «Автоматизированных проверок» и опрашивает его до ответа;
// POST /api/nw/jobs/cancel убирает из очереди ждущие задания пакета — идущие на сайте демо прервать не может;
// /api/nw/attachment отдаёт файл вложения из хранилища вложений сайта — его показывает разметка ответа агента.
// /api/nw/analyses отдаёт сохранённые ответы завершённых проверок: страница возвращает их в карточку после перезагрузки.
// /api/agent-settings хранит выбранного агента проверки в data/agent-settings.json.
// /api/uploads обслуживает страницу «Загрузка документов»: дерево «квартал → дом → раздел → файлы», план загрузки
// по именам файлов, создание кварталов и домов, приём файлов и ревизий ТЗ — всё через «Чертежи NW» (drawing5),
// то же хранилище, что у окна «Чертежи» сайта NW и Telegram-бота; /api/documents отдаёт файлы NW_documents_raw.
// /api/uploads/materials отдаёт комплекты дома для строки «Материалы» задания проверки на сайте NW
// и список документов по версиям для маркеров экспериментального интерфейса.
// Перезапуск демо — POST /api/restart: сервер пишет файл перезапуска и завершается; надзорник supervise.mjs по файлу
// пересобирает страницу, перезапускает туннель tz-control2 и поднимает сервер снова.
// Запросы маршрутов принимаются под именем хоста петли или публичного хоста и с тем же origin.
// Под публичным именем хоста (TZ_DEMO_PUBLIC_HOST, по умолчанию tz-control2.dev-bim.com — вход через
// туннель Cloudflare) вся страница закрыта паролем: путь /login, пароль берётся из окружения
// (TZ_DEMO_PASSWORD, TZ.bat читает его из .env); петля работает без замка.
// Использование: node tz-demo/tools/serve.mjs (порт можно задать в PORT).
import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';
import { LIMITS, TASKS_PATH, readTasks, typicalTask, withCommon, withTask, writeTasks } from './agent-tasks.mjs';
import { CUSTOM_CHECKS_PATH, addCustomCheck, isCustomCheckId, readCustomChecks, updateCustomCheck, writeCustomChecks } from './custom-checks.mjs';
import { createDrawing5, Drawing5Error } from './drawing5.mjs';
import { currentRevision, loadRevision, readRegistry, ROOT } from './lib.mjs';
import { RESULT_INSTRUCTION, fallbackResultFromAnswer, resultFromAnswer, updateStructuredResult } from './structured-update.mjs';
import {
  drawing5Tree, findHouse, isSafeDocumentPath, isSafeSegment, isSectionName, documentsOf, materialsOf,
  normalizeHouseName, normalizeQuarterName, drawingHouseName, planFiles, sameName,
} from './uploads.mjs';

const PORT = Number(process.env.PORT ?? 8766);
const DEMO = resolve(ROOT, 'tz-demo');
const INDEX = resolve(DEMO, 'TZ-structured.html');
const REPORTS_PAGE = resolve(DEMO, 'TZ-reports.html');
const API = '/api/agent-tasks';
const NW_API = '/api/nw';
const JOBS_API = `${NW_API}/jobs`;
const CANCEL_API = `${JOBS_API}/cancel`;
const QUERY_API = `${NW_API}/query`;
const SETTINGS_API = '/api/agent-settings';
const RESTART_API = '/api/restart';
const PAGE_STATE_API = '/api/page-state';
const UPLOADS_API = '/api/uploads';
const DOCUMENTS_API = '/api/documents';
const CUSTOM_API = '/api/custom-checks';
// Локальный каталог документов NW_documents_raw (только чтение файлов маршрутом /api/documents);
// кварталы, дома и документы страницы загрузки живут в drawing5 («Чертежи NW»).
const UPLOADS_ROOT = resolve(ROOT, 'NW_documents_raw');
// Предел одного загружаемого файла (как у роутов плагина drawing5) и число файлов в одном плане загрузки.
const UPLOAD_LIMIT = 200 * 1024 * 1024;
const PLAN_LIMIT = 200;
// Задания агента: предел одновременных прогонов на сайте (TZ_DEMO_JOB_SLOTS), пауза опроса, срок ожидания
// ответа и размер списка заданий — старые завершённые уходят, когда их становится больше.
const JOB_SLOTS = Math.max(1, Number.parseInt(process.env.TZ_DEMO_JOB_SLOTS ?? '', 10) || 2);
const JOB_POLL_MS = 2000;
const JOB_TIMEOUT_MS = 15 * 60_000;
const JOB_HISTORY = 500;
// Настройка агента проверки и адрес сайта NW: параметр сервера, затем переменная окружения, затем петль с портом сайта.
const SETTINGS_PATH = join(DEMO, 'data', 'agent-settings.json');
// Последний успешный анализ записи: сервер записывает его при завершении задания, сборка встраивает
// дату и время в страницы мета-тегами, а /api/page-state отдаёт вкладкам при опросе.
const LAST_ANALYSIS_PATH = join(DEMO, 'data', 'last-analysis.json');
// Ответы завершённых проверок по идентификатору записи: страница читает их при загрузке, поэтому
// ответ и кропы переживают перезагрузку и пересборку страниц.
const ANALYSES_PATH = join(DEMO, 'data', 'analyses.json');
// Файл перезапуска демо: кнопка страницы просит перезапуск, сервер пишет файл и завершается — цикл надзора TZ.bat (supervise.mjs)
// по файлу пересобирает страницу, перезапускает туннель и поднимает сервер снова.
const RESTART_PATH = join(DEMO, 'data', 'restart.flag');
const NW_URL_DEFAULT = process.env.TZ_DEMO_NW_URL ?? 'http://127.0.0.1:3081';
// Публичное имя хоста демо (туннель tz-control2.dev-bim.com → этот порт) и пароль входа под ним.
// Пароль задаётся в окружении (TZ.bat читает его из .env): пустой — публичный хост отвечает
// отказом с подсказкой, петля работает без замка.
const PUBLIC_HOST = (process.env.TZ_DEMO_PUBLIC_HOST ?? 'tz-control2.dev-bim.com').toLowerCase();
const PUBLIC_PASSWORD = process.env.TZ_DEMO_PASSWORD ?? '';
// Путь страницы входа и пауза после неверного пароля: подбор по странице стоит времени.
const LOGIN_PATH = '/login';
const WRONG_PASSWORD_DELAY_MS = 400;
// Сессия входа: cookie на 30 дней; значение — хэш пароля с фиксированной солью,
// чтобы cookie не несла сам пароль.
const SESSION_COOKIE = 'tz_demo_session';
const SESSION_MAX_AGE_S = 30 * 24 * 60 * 60;
const HTML_TYPE = 'text/html; charset=utf-8';
// Таймауты запросов к сайту: JSON-маршруты плагина проверок и файл отчёта.
const NW_TIMEOUT_MS = { json: 15_000, report: 60_000 };
// Пауза перед единственным повтором чтения сайта после сброса соединения.
const NW_RETRY_MS = 300;
// Сбои соединения длительностью в мгновение: сайт, занятый тяжёлой работой, закрывает соединение
// keep-alive под пришедшим запросом. Отказ соединения (сайт выключен) в их число не входит.
const NW_TRANSIENT_CODES = new Set(['ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET']);
// Предел тела запроса сохранения: текст задачи с запасом на пределы agent-tasks.mjs.
const BODY_LIMIT = 16 * 1024;
// Пауза перед выходом после ответа на перезапуск: ответ успевает уйти странице до закрытия процесса.
const RESTART_EXIT_MS = 250;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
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

// Тело запроса — разобранный JSON после проверки content-type; поля проверяет вызывающий маршрут.
async function readJsonBody(req) {
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new Reply(415, 'нужен content-type: application/json');
  const raw = await readBody(req);
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch (error) {
    throw new Reply(400, `тело запроса — не JSON: ${error.message}`);
  }
}

// Тело сохранения задачи — JSON { text, version }.
async function readSaveBody(req) {
  const body = await readJsonBody(req);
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
    assertSameHost(req);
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

// Сохранение кастомной проверки: тело — JSON { title, task, version }; версия сверяется с прочитанной страницей,
// новая запись (id === null) или замена существующей собирается из текста хранилища и пишется на диск.
// Ответ — новый снимок хранилища. Ошибки чтения и разбора хранилища приходят не как Reply: маршрут отвечает на них 500.
async function saveCustom(req, customChecksPath, id = null) {
  const body = await readJsonBody(req);
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Reply(400, 'ожидается JSON с полями title, task и version');
  for (const field of ['title', 'task', 'version']) if (typeof body[field] !== 'string' || !body[field].trim()) throw new Reply(400, `поле «${field}» должно быть непустой строкой`);
  const current = readCustomChecks(customChecksPath);
  if (current.version !== body.version) throw new Reply(409, 'файл кастомных проверок изменён — перезагрузите список');
  if (id !== null && !current.checks.some((check) => check.id === id)) throw new Reply(404, `кастомной проверки ${id} нет`);
  let text;
  try {
    text = id === null
      ? addCustomCheck(current.text, body)
      : updateCustomCheck(current.text, { ...body, id });
  } catch (error) {
    throw new Reply(400, error.message);
  }
  writeCustomChecks(customChecksPath, text);
  const snapshot = readCustomChecks(customChecksPath);
  return { version: snapshot.version, checks: snapshot.checks };
}

// Маршруты кастомных проверок: GET /api/custom-checks — снимок хранилища, POST — новая проверка,
// PUT /api/custom-checks/<id> — замена названия и задачи. Возвращает true, если путь относится к ним;
// иначе путь обрабатывается дальше.
async function customChecksRoutes(req, res, pathname, customChecksPath) {
  if (pathname !== CUSTOM_API && !pathname.startsWith(`${CUSTOM_API}/`)) return false;
  try {
    assertSameHost(req);
    const method = req.method ?? 'GET';
    const unsupported = () => new Reply(405, `метод ${method} не поддерживается`);
    if (pathname === CUSTOM_API) {
      if (method === 'GET') {
        const current = readCustomChecks(customChecksPath);
        sendJson(res, 200, { version: current.version, checks: current.checks });
      } else if (method === 'POST') {
        sendJson(res, 201, await saveCustom(req, customChecksPath));
      } else {
        throw unsupported();
      }
    } else {
      if (method !== 'PUT') throw unsupported();
      sendJson(res, 200, await saveCustom(req, customChecksPath, pathname.slice(CUSTOM_API.length + 1)));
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

// Host запроса — петля с портом сервера или публичное имя хоста: страница, открытая под чужим
// именем (DNS rebinding), не проходит ни по одному совпадению Origin и Host.
const isLocalHost = (req) => [`127.0.0.1:${req.socket.localPort}`, `localhost:${req.socket.localPort}`].includes(req.headers.host);
const isPublicHost = (req) => req.headers.host === PUBLIC_HOST;

// Забор маршрутов: имя хоста — петля с портом сервера или публичное имя, origin (когда задан) — тот же хост.
function assertSameHost(req) {
  if (!isLocalHost(req) && !isPublicHost(req)) throw new Reply(403, 'запрос под чужим именем хоста запрещён');
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin !== '' && hostOf(origin) !== req.headers.host) throw new Reply(403, 'запрос с другого origin запрещён');
}

// Постоянное по времени сравнение строк без раннего выхода: им сверяются и пароль, и значение сессии.
function matchesSecret(actual, expected) {
  if (typeof actual !== 'string') return false;
  const actualBytes = Buffer.from(actual, 'utf8');
  const expectedBytes = Buffer.from(expected, 'utf8');
  return actualBytes.byteLength === expectedBytes.byteLength && timingSafeEqual(actualBytes, expectedBytes);
}

// Строка неверно введённого пароля; пустая при первом открытии страницы входа.
const wrongPasswordNote = (wrongPassword) => (wrongPassword ? '<span class="error">Неверный пароль. Попробуйте ещё раз.</span>' : '');

// Самодостаточная страница входа: до сессии страница не запрашивает внешние файлы.
function loginPage(wrongPassword) {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>TZ control — вход</title>
<style>
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body {
  margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  background: #f4f6f8; color: #1a232e;
}
@media (prefers-color-scheme: dark) {
  body { background: #10161d; color: #e8edf3; }
  .card { background: #1a232e; border-color: #2a3644; }
  .hint { color: #93a4b5; }
}
.card {
  width: min(360px, calc(100vw - 32px)); padding: 36px 32px;
  background: #fff; border: 1px solid #e1e7ee; border-radius: 14px;
  box-shadow: 0 10px 34px rgba(16, 30, 51, 0.08);
}
.wordmark { font-size: 26px; font-weight: 700; letter-spacing: 0.3px; margin-bottom: 6px; }
.wordmark span { color: #1e88e5; }
.hint { margin: 0 0 22px; font-size: 14px; color: #5b6b7c; }
.error {
  display: block; margin: 0 0 14px; padding: 8px 12px; border-radius: 8px;
  background: #fdecea; border: 1px solid #f5c6c2; color: #b3261e; font-size: 13.5px;
}
input[type="password"] {
  width: 100%; padding: 11px 13px; margin-bottom: 14px; font-size: 15px;
  border: 1px solid #c9d4df; border-radius: 9px; background: inherit; color: inherit;
}
input[type="password"]:focus { outline: 2px solid #1e88e5; outline-offset: -1px; border-color: transparent; }
button {
  width: 100%; padding: 11px 0; font-size: 15px; font-weight: 600; color: #fff;
  background: #1e88e5; border: 0; border-radius: 9px; cursor: pointer;
}
button:hover { background: #1976d2; }
</style>
</head>
<body>
<main class="card">
  <div class="wordmark">TZ <span>control</span></div>
  <p class="hint">Закрытый доступ — введите пароль</p>
  ${wrongPasswordNote(wrongPassword)}
  <form method="post" action="${LOGIN_PATH}">
    <input type="password" name="password" placeholder="Пароль" autofocus autocomplete="current-password" required>
    <button type="submit">Войти</button>
  </form>
</main>
</body>
</html>
`;
}

// Запрос к сайту NW: из Node без заголовка Origin — плагины сайта пускают только same-origin вызовы браузера.
// Чтение (retry) после сброса соединения повторяется один раз: повторять запуск нельзя — на сайте
// появился бы второй прогон.
async function fetchNw(nwUrl, path, { method = 'GET', body, timeoutMs = NW_TIMEOUT_MS.json, retry = false } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fetchOnce(nwUrl, path, { method, body, timeoutMs });
    } catch (error) {
      const reason = error.name === 'AbortError' ? 'истёкло время ожидания' : (error.cause?.code ?? error.message);
      if (!(retry && attempt === 1 && NW_TRANSIENT_CODES.has(reason))) throw new Reply(502, `Сайт NW недоступен: ${reason}`);
      await new Promise((resolvePromise) => { setTimeout(resolvePromise, NW_RETRY_MS); });
    }
  }
}

// Один запрос к сайту с таймаутом; сбой сети и таймаут — исключение с причиной.
async function fetchOnce(nwUrl, path, { method, body, timeoutMs }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(new URL(path, nwUrl), {
      method,
      body,
      signal: controller.signal,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
    });
  } finally {
    clearTimeout(timer);
  }
}

// Пауза между опросами прогона; таймер не держит процесс — тесты закрывают сервер без висящих рукоятей.
const sleep = (ms) => new Promise((resolvePromise) => {
  setTimeout(resolvePromise, ms).unref();
});

// Ответ сайта проходит в ответ демо: статус и заголовки плагина, тело — потоком.
function relay(res, response) {
  const headers = { 'cache-control': 'no-store' };
  for (const name of ['content-type', 'content-disposition']) {
    const value = response.headers.get(name);
    if (value !== null) headers[name] = value;
  }
  res.writeHead(response.status, headers);
  if (response.body === null) res.end();
  else Readable.fromWeb(response.body).pipe(res);
}

// Файл вложения агента: локальный путь в хранилище вложений сайта NW.
// Путь разбирается по форме <корень>/attachments/v1/objects/<папка>/<файл>: корень не разбирается —
// файл лежит в хранилище вложений сайта, и демо отдаёт только такой путь.
const ATTACHMENT_MARKER = '/attachments/v1/objects/';
const ATTACHMENT_LIMIT = 32 * 1024 * 1024;
const ATTACHMENT_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
};

// Вид файла вложения по первым байтам: в хранилище вложений файлы лежат без расширения.
const attachmentType = (head, extension) => {
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.length >= 6 && head.subarray(0, 6).toString('latin1').startsWith('GIF8')) return 'image/gif';
  if (head.length >= 12 && head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (head.length >= 4 && head.subarray(0, 4).toString('latin1') === '%PDF') return 'application/pdf';
  return ATTACHMENT_TYPES[extension] ?? 'application/octet-stream';
};

// Путь файла вложения по его виду: корень хранилища и две части после него.
const attachmentFile = (raw) => {
  if (typeof raw !== 'string' || raw === '') return null;
  const text = raw.replace(/\\/g, '/');
  const at = text.lastIndexOf(ATTACHMENT_MARKER);
  if (at < 0) return null;
  const parts = text.slice(at + ATTACHMENT_MARKER.length).split('/').filter(Boolean);
  if (parts.length !== 2 || parts.some((part) => part === '.' || part === '..')) return null;
  const root = resolve(text.slice(0, at), 'attachments', 'v1', 'objects');
  const file = resolve(root, parts[0], parts[1]);
  return file.startsWith(root + sep) ? file : null;
};

// Маршрут файла вложения: GET /api/nw/attachment?path=<путь вложения>.
async function attachmentRoute(req, res, pathname, search) {
  if (pathname !== `${NW_API}/attachment`) return false;
  try {
    assertSameHost(req);
    const method = req.method ?? 'GET';
    if (method !== 'GET') throw new Reply(405, `метод ${method} не поддерживается`);
    const file = attachmentFile(new URLSearchParams(search).get('path'));
    if (!file) throw new Reply(400, 'путь вложения не распознан');
    let info;
    try {
      info = await stat(file);
    } catch {
      throw new Reply(404, 'файл вложения не найден');
    }
    if (!info.isFile()) throw new Reply(404, 'файл вложения не найден');
    if (info.size > ATTACHMENT_LIMIT) throw new Reply(413, 'файл вложения слишком велик');
    const handle = await open(file, 'r');
    const head = Buffer.alloc(16);
    await handle.read(head, 0, 16, 0);
    await handle.close();
    res.writeHead(200, {
      'content-type': attachmentType(head, extname(file).toLowerCase()),
      'content-length': info.size,
      'cache-control': 'no-store',
    });
    const stream = createReadStream(file);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  } catch (error) {
    sendJson(res, error instanceof Reply ? error.status : 500, { error: error.message });
  }
  return true;
}

// Сохранённые ответы проверок: запись на диск при завершении задания, чтение — маршрутом /api/nw/analyses.
// Отсутствующий файл означает, что проверок ещё не было; битый файл — ошибка сервера, а не пустой список.
async function readAnalysesFile(path) {
  let text;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw new Reply(500, `файл анализов не читается: ${error.code ?? error.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Reply(500, `файл анализов не разбирается как JSON: ${error.message}`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Reply(500, 'файл анализов: ожидался объект записей по идентификатору');
  }
  return parsed;
}

// Запись ответа завершённой проверки: прежние записи сохраняются, файл заменяется атомарно.
// Нечитаемый файл не блокирует сохранение нового ответа — он важнее прошлого содержимого.
function saveAnalysis(path, analysis, key = analysis.recordId) {
  let text = '';
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') console.error(`Файл анализов не прочитан — запись заменяется: ${error.message}`);
  }
  let stored = {};
  if (text) {
    try {
      const parsed = JSON.parse(text);
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) stored = parsed;
    } catch (error) {
      console.error(`Файл анализов не разбирается как JSON — запись заменяется: ${error.message}`);
    }
  }
  stored[key] = analysis;
  writeFileSync(`${path}.tmp`, `${JSON.stringify(stored, null, 2)}\n`);
  renameSync(`${path}.tmp`, path);
}

// Проксирующие маршруты к сайту NW: список агентов, файл отчёта и сохранённые ответы. Запуск и опрос
// прогона — задания (jobRoutes). Возвращает true, если путь относится к ним; иначе путь обрабатывается дальше.
async function nwRoutes(req, res, pathname, search, nwUrl, analysesPath) {
  if (pathname !== NW_API && !pathname.startsWith(`${NW_API}/`)) return false;
  try {
    assertSameHost(req);
    const method = req.method ?? 'GET';
    const unsupported = () => new Reply(405, `метод ${method} не поддерживается`);
    if (pathname === `${NW_API}/agents`) {
      if (method !== 'GET') throw unsupported();
      relay(res, await fetchNw(nwUrl, '/plugins/checks/api/agents', { retry: true }));
    } else if (pathname === `${NW_API}/report`) {
      if (method !== 'GET') throw unsupported();
      // Путь отчёта проверяет плагин отчётов: демо путь не разбирает и отдаёт только то, что разрешает сам плагин.
      const download = new URLSearchParams(search).get('download') === '1' ? '/download' : '/file';
      relay(res, await fetchNw(nwUrl, `/plugins/reports/api${download}${search}`, { timeoutMs: NW_TIMEOUT_MS.report, retry: true }));
    } else if (pathname === `${NW_API}/analyses`) {
      if (method !== 'GET') throw unsupported();
      sendJson(res, 200, { analyses: Object.values(await readAnalysesFile(analysesPath)) });
    } else {
      throw new Reply(404, 'неизвестный маршрут сайта NW');
    }
  } catch (error) {
    sendJson(res, error instanceof Reply ? error.status : 500, { error: error.message });
  }
  return true;
}

// Настройка агента проверки: чтение и запись файла с одним полем, без версий — последняя запись выигрывает.
async function agentSettings(req, res, pathname, settingsPath) {
  if (pathname !== SETTINGS_API) return false;
  try {
    assertSameHost(req);
    const method = req.method ?? 'GET';
    if (method === 'GET') {
      let agentId = '';
      try {
        agentId = JSON.parse(await readFile(settingsPath, 'utf8')).agentId;
      } catch (error) {
        if (error.code !== 'ENOENT') throw new Reply(500, `файл настройки агента не читается: ${error.code ?? error.message}`);
      }
      sendJson(res, 200, { agentId: typeof agentId === 'string' ? agentId : '', file: displayPath(settingsPath) });
    } else if (method === 'PUT') {
      const body = await readJsonBody(req);
      if (typeof body !== 'object' || body === null || Array.isArray(body) || typeof body.agentId !== 'string'
        || !body.agentId.startsWith('custom/') || body.agentId.length <= 'custom/'.length || body.agentId.length > 128) {
        throw new Reply(400, 'поле «agentId» — идентификатор агента вида custom/<слог> не длиннее 128 знаков');
      }
      await writeSettings(settingsPath, body.agentId);
      sendJson(res, 200, { agentId: body.agentId, file: displayPath(settingsPath) });
    } else {
      throw new Reply(405, `метод ${method} не поддерживается`);
    }
  } catch (error) {
    sendJson(res, error instanceof Reply ? error.status : 500, { error: error.message });
  }
  return true;
}

// Запись файла настройки — целиком во временный файл с переименованием: на диске не остаётся наполову записанного файла.
async function writeSettings(settingsPath, agentId) {
  const tmp = `${settingsPath}.tmp`;
  await writeFile(tmp, `${JSON.stringify({ agentId }, null, 2)}\n`);
  try {
    await rename(tmp, settingsPath);
  } catch (error) {
    await rm(tmp, { force: true });
    throw new Reply(500, `файл настройки агента не перезаписан: ${error.code ?? error.message}`);
  }
}

// Завершение процесса после ответа странице: сервер поднимется заново циклом надзора (supervise.mjs).
const scheduleRestartExit = () => {
  setTimeout(() => process.exit(0), RESTART_EXIT_MS).unref();
};

// Маршрут перезапуска демо: POST /api/restart пишет файл перезапуска, отвечает странице и завершает
// процесс — надзорник supervise.mjs по файлу пересобирает страницу, перезапускает туннель и поднимает сервер снова.
// Возвращает true, если путь относится к нему.
async function restartRoute(req, res, pathname, restartPath, onRestart) {
  if (pathname !== RESTART_API) return false;
  try {
    assertSameHost(req);
    const method = req.method ?? 'GET';
    if (method !== 'POST') throw new Reply(405, `метод ${method} не поддерживается`);
    await writeFile(restartPath, '');
    sendJson(res, 200, { restarting: true });
    // Выход — после отдачи ответа: страница узнаёт о перезапуске до закрытия процесса.
    res.on('finish', onRestart);
  } catch (error) {
    sendJson(res, error instanceof Reply ? error.status : 500, { error: error.message });
  }
  return true;
}

// Штамп сборки из мета-тега страницы: вкладка сравнивает его со своим встроенным штампом, поэтому
// сервер отдаёт ровно то же значение, что записано в HTML, а не время изменения файла.
const BUILD_STAMP = /<meta name="page-built-at" content="([^"]+)">/;
async function buildStampOf(page, fallback) {
  try {
    const handle = await open(page, 'r');
    try {
      const head = Buffer.alloc(1024);
      const { bytesRead } = await handle.read(head, 0, head.length, 0);
      const match = BUILD_STAMP.exec(head.subarray(0, bytesRead).toString('utf8'));
      const ms = match ? Date.parse(match[1]) : NaN;
      return Number.isFinite(ms) ? ms : fallback;
    } finally {
      await handle.close();
    }
  } catch (error) {
    // Страница ещё не собрана или не читается — остаётся время изменения файла.
    void error;
    return fallback;
  }
}

// Состояние страниц для опроса вкладками: момент последней сборки TZ-structured/TZ-reports и последний
// успешный анализ записи. Сборка новее встроенного в страницу штампа — вкладка перезагружается сама.
// Возвращает true, если путь относится к нему.
async function pageStateRoute(req, res, pathname, { pages, lastAnalysisPath }) {
  if (pathname !== PAGE_STATE_API) return false;
  try {
    assertSameHost(req);
    const method = req.method ?? 'GET';
    if (method !== 'GET') throw new Reply(405, `метод ${method} не поддерживается`);
    let fallback = 0;
    for (const page of pages) {
      const info = await stat(page).catch(() => null);
      if (info) fallback = Math.max(fallback, info.mtimeMs);
    }
    const builtAt = pages.length ? await buildStampOf(pages[0], fallback) : fallback;
    let lastAnalysis = null;
    try {
      lastAnalysis = JSON.parse(await readFile(lastAnalysisPath, 'utf8'));
    } catch (error) {
      // Файла ещё нет или он читается во время перезаписи — анализов не было, поле остаётся пустым.
      void error;
    }
    sendJson(res, 200, { builtAt, lastAnalysis });
  } catch (error) {
    sendJson(res, error instanceof Reply ? error.status : 500, { error: error.message });
  }
  return true;
}

const segmentParam = (params, name) => {
  const value = params.get(name);
  if (!isSafeSegment(value)) throw new Reply(400, `поле «${name}» — имя до 64 знаков без / \\ : * ? " < > | и точек по краям`);
  return value;
};
const intParam = (params, name, min) => {
  const value = Number(params.get(name));
  if (!Number.isInteger(value) || value < min || value > 9999) throw new Reply(400, `поле «${name}» — целое число от ${min} до 9999`);
  return value;
};

// Дерево страницы загрузки из drawing5: все кварталы, дома и разделы «Чертежей NW» и документы ТЗ компании.
async function uploadsTreeFromDrawing5(drawing5) {
  const [developments, tzDocs] = await Promise.all([drawing5.listDevelopments(), drawing5.listTzDocuments()]);
  const quarters = await Promise.all(developments.map(async (development) => {
    const houses = await drawing5.listHouses(development.development_id);
    const withSections = await Promise.all(houses.map(async (house) => ({
      house_id: house.house_id, name: house.name, sections: await drawing5.listSections(house.house_id),
    })));
    return { development_id: development.development_id, name: development.name, houses: withSections };
  }));
  return drawing5Tree({ quarters, tzDocs });
}

// Ответ плагина/сайта NW: ошибка сохраняет его статус и текст, успешный ответ возвращается вызывающему.
const drawing5Reply = (result, what) => {
  if (result.status >= 200 && result.status < 300) return result;
  const message = typeof result.payload?.error === 'string'
    ? result.payload.error
    : typeof result.payload === 'string' && result.payload.trim()
      ? result.payload.trim().slice(0, 300)
      : `сайт NW ответил ${result.status}`;
  const status = result.status >= 400 && result.status < 600 ? result.status : 502;
  throw new Reply(status, `Чертежи NW: ${what} — ${message}`);
};

// Дом в drawing5 по именам квартала и дома: только кварталы и дома, без разделов — для загрузки файла.
async function findDrawing5House(drawing5, quarterName, houseName) {
  const developments = await drawing5.listDevelopments();
  const development = developments.find((item) => sameName(item.name, quarterName));
  if (!development) return null;
  const houses = await drawing5.listHouses(development.development_id);
  const house = houses.find((item) => sameName(normalizeHouseName(item.name) || item.name, houseName));
  if (!house) return null;
  return {
    quarter: development.name,
    house: normalizeHouseName(house.name) || house.name,
    developmentId: development.development_id,
    houseId: house.house_id,
  };
}

// Загрузка файла в раздел дома: POST /api/uploads/file?quarter=&house=&section=&version=, тело — multipart с полем file.
async function uploadFileRoute(req, res, search, drawing5) {
  const params = new URLSearchParams(search);
  const quarter = segmentParam(params, 'quarter');
  const house = segmentParam(params, 'house');
  const section = params.get('section') ?? '';
  if (!isSectionName(section)) throw new Reply(400, 'поле «section» — название раздела до 64 знаков (буквы, цифры, пробелы)');
  const version = intParam(params, 'version', 0);
  if (!/^multipart\/form-data\b/i.test(req.headers['content-type'] ?? '')) {
    throw new Reply(400, 'ожидается multipart/form-data с файлом в поле file');
  }
  if (Number(req.headers['content-length'] ?? 0) > UPLOAD_LIMIT) {
    throw new Reply(413, `файл больше ${Math.round(UPLOAD_LIMIT / 1048576)} МБ`);
  }
  const target = await findDrawing5House(drawing5, quarter, house);
  if (!target) throw new Reply(404, `нет дома «${house}» в квартале «${quarter}»`);
  const result = await drawing5.uploadPdf(req, {
    developmentId: target.developmentId,
    houseId: target.houseId,
    section,
    ...(version > 0 ? { version: `изм. ${version}` } : {}),
  });
  drawing5Reply(result, 'загрузка PDF');
  sendJson(res, 201, { record: result.payload });
}

// Загрузка ревизии ТЗ: POST /api/uploads/tz, тело — multipart с полем file; документ уходит в ТЗ drawing5.
async function uploadTzRoute(req, res, drawing5) {
  if (!/^multipart\/form-data\b/i.test(req.headers['content-type'] ?? '')) {
    throw new Reply(400, 'ожидается multipart/form-data с файлом в поле file');
  }
  if (Number(req.headers['content-length'] ?? 0) > UPLOAD_LIMIT) {
    throw new Reply(413, `файл больше ${Math.round(UPLOAD_LIMIT / 1048576)} МБ`);
  }
  const result = await drawing5.uploadTz(req, { level: 'company', category: 'tz' });
  drawing5Reply(result, 'загрузка ТЗ');
  const tree = await uploadsTreeFromDrawing5(drawing5);
  const latest = tree.tz.versions.at(-1);
  sendJson(res, 201, { record: { n: latest?.n ?? 1, ...result.payload } });
}

// Создание квартала или дома: POST /api/uploads/objects { quarter, house? } → drawing5.
async function createObjectRoute(req, res, drawing5) {
  const body = await readJsonBody(req);
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Reply(400, 'ожидается JSON с полями quarter и house');
  if (typeof body.quarter !== 'string') throw new Reply(400, 'поле «quarter» должно быть строкой');
  const quarter = normalizeQuarterName(body.quarter);
  if (!isSafeSegment(quarter)) throw new Reply(400, 'поле «quarter» — имя квартала до 64 знаков без / \\ : * ? " < > | и точек по краям');
  const tree = await uploadsTreeFromDrawing5(drawing5);
  const existing = tree.quarters.find((item) => sameName(item.name, quarter));
  let created;
  if (body.house === undefined || body.house === null) {
    if (existing) throw new Reply(409, `квартал «${quarter}» уже есть`);
    await drawing5.createDevelopment(quarter);
    created = { quarter };
  } else {
    if (typeof body.house !== 'string') throw new Reply(400, 'поле «house» должно быть строкой');
    const house = normalizeHouseName(body.house);
    if (!isSafeSegment(house)) throw new Reply(400, 'поле «house» — имя дома до 64 знаков без / \\ : * ? " < > | и точек по краям');
    if (!existing) throw new Reply(404, `квартала «${quarter}» нет — сначала создайте квартал`);
    const elsewhere = tree.quarters.find((item) => item.houses.some((item2) => sameName(item2.name, house)));
    if (elsewhere) throw new Reply(409, `дом «${house}» уже есть в квартале «${elsewhere.name}»`);
    await drawing5.createHouse(existing.developmentId, drawingHouseName(house));
    created = { quarter: existing.name, house };
  }
  sendJson(res, 201, { tree: await uploadsTreeFromDrawing5(drawing5), created });
}

// Кварталы и дома drawing5 для выбора объекта в шапке «Структурированного ТЗ»: без разделов и файлов.
async function housesTreeFromDrawing5(drawing5) {
  const developments = await drawing5.listDevelopments();
  const quarters = await Promise.all(developments.map(async (development) => {
    const name = String(development.name ?? '').trim();
    const houses = await drawing5.listHouses(development.development_id);
    return {
      name,
      short: /^Квартал\s+(.+)$/i.exec(name)?.[1] ?? name,
      houses: houses.map((house) => normalizeHouseName(house.name) || String(house.name ?? '').trim())
        .filter(Boolean).sort((a, b) => a.localeCompare(b, 'ru', { numeric: true })),
    };
  }));
  return quarters.filter((quarter) => quarter.name && quarter.houses.length)
    .sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true }));
}

// Квартал drawing5 по имени: только список кварталов, без разделов — для удаления.
async function findDrawing5Development(drawing5, quarterName) {
  const developments = await drawing5.listDevelopments();
  const development = developments.find((item) => sameName(item.name, quarterName));
  return development ? { developmentId: development.development_id, name: development.name } : null;
}

// Удаление документа комплекта: DELETE /api/uploads/documents/<documentId> → drawing5.
async function deleteDocumentRoute(req, res, pathname, drawing5) {
  const id = pathname.slice(`${UPLOADS_API}/documents/`.length);
  if (!/^[A-Za-z0-9._-]+$/.test(id)) throw new Reply(400, 'идентификатор документа не распознан');
  await drawing5.deleteDocument(id);
  sendJson(res, 200, { deleted: true, document_id: id, tree: await uploadsTreeFromDrawing5(drawing5) });
}

// Удаление документа требований со всеми версиями: DELETE /api/uploads/tz/documents/<documentId> → drawing5.
async function deleteTzDocumentRoute(req, res, pathname, drawing5) {
  const id = pathname.slice(`${UPLOADS_API}/tz/documents/`.length);
  if (!/^[A-Za-z0-9._-]+$/.test(id)) throw new Reply(400, 'идентификатор документа не распознан');
  await drawing5.deleteTz(id);
  sendJson(res, 200, { deleted: true, document_id: id, tree: await uploadsTreeFromDrawing5(drawing5) });
}

// Удаление одной версии требования: DELETE /api/uploads/tz/documents/<documentId>/versions/<version> → drawing5.
async function deleteTzVersionRoute(req, res, pathname, drawing5) {
  const rest = pathname.slice(`${UPLOADS_API}/tz/documents/`.length);
  const marker = '/versions/';
  const at = rest.indexOf(marker);
  if (at < 0) throw new Reply(400, 'не распознан путь версии требования');
  const id = rest.slice(0, at);
  const version = rest.slice(at + marker.length);
  if (!/^[A-Za-z0-9._-]+$/.test(id)) throw new Reply(400, 'идентификатор документа не распознан');
  if (!/^v\d+$/i.test(version)) throw new Reply(400, 'метка версии — вида v1, v2, …');
  const payload = await drawing5.deleteTzVersion(id, version);
  sendJson(res, 200, {
    deleted: true, document_id: id, version,
    document_deleted: Boolean(payload.document_deleted),
    tree: await uploadsTreeFromDrawing5(drawing5),
  });
}

// Удаление квартала или дома: DELETE /api/uploads/objects?quarter=&house= → drawing5.
async function deleteObjectRoute(req, res, search, drawing5) {
  const params = new URLSearchParams(search);
  const quarter = segmentParam(params, 'quarter');
  const houseRaw = params.get('house');
  if (houseRaw === null || houseRaw === '') {
    const development = await findDrawing5Development(drawing5, quarter);
    if (!development) throw new Reply(404, `квартала «${quarter}» нет`);
    await drawing5.deleteDevelopment(development.developmentId);
    sendJson(res, 200, {
      deleted: true, kind: 'quarter', quarter: development.name,
      tree: await uploadsTreeFromDrawing5(drawing5),
    });
    return;
  }
  if (!isSafeSegment(houseRaw)) throw new Reply(400, 'поле «house» — имя дома до 64 знаков без / \\ : * ? " < > | и точек по краям');
  const house = normalizeHouseName(houseRaw);
  const target = await findDrawing5House(drawing5, quarter, house);
  if (!target) throw new Reply(404, `нет дома «${house}» в квартале «${quarter}»`);
  await drawing5.deleteHouse(target.developmentId, target.houseId);
  sendJson(res, 200, {
    deleted: true, kind: 'house', quarter: target.quarter, house: target.house,
    tree: await uploadsTreeFromDrawing5(drawing5),
  });
}

// План загрузки: POST /api/uploads/plan { quarter, house, files: [{ name, size }] }.
async function planRoute(req, res, drawing5) {
  const body = await readJsonBody(req);
  if (typeof body !== 'object' || body === null || Array.isArray(body) || !Array.isArray(body.files)
    || !body.files.length || body.files.length > PLAN_LIMIT) {
    throw new Reply(400, `ожидается JSON с полями quarter, house и files — от 1 до ${PLAN_LIMIT} файлов`);
  }
  const files = body.files.map((file, index) => {
    if (typeof file?.name !== 'string' || !file.name || !Number.isFinite(file?.size)) throw new Reply(400, `files[${index}]: нужны name и size`);
    return { name: file.name, size: file.size };
  });
  const quarter = typeof body.quarter === 'string' ? body.quarter : '';
  const house = typeof body.house === 'string' ? body.house : '';
  const tree = await uploadsTreeFromDrawing5(drawing5);
  if (!findHouse(tree, quarter, house)) throw new Reply(404, `нет дома «${house}» в квартале «${quarter}»`);
  sendJson(res, 200, { items: planFiles(tree, quarter, house, files) });
}

// Маршруты страницы «Загрузка документов». Возвращает true, если путь относится к ним.
async function uploadsRoutes(req, res, pathname, search, drawing5) {
  if (pathname !== UPLOADS_API && !pathname.startsWith(`${UPLOADS_API}/`)) return false;
  try {
    assertSameHost(req);
    const method = req.method ?? 'GET';
    const unsupported = () => new Reply(405, `метод ${method} не поддерживается`);
    if (pathname === UPLOADS_API) {
      if (method !== 'GET') throw unsupported();
      sendJson(res, 200, { tree: await uploadsTreeFromDrawing5(drawing5) });
    } else if (pathname === `${UPLOADS_API}/materials`) {
      if (method !== 'GET') throw unsupported();
      const params = new URLSearchParams(search);
      const quarter = params.get('quarter') ?? '';
      const house = params.get('house') ?? '';
      const tree = await uploadsTreeFromDrawing5(drawing5);
      if (!findHouse(tree, quarter, house)) throw new Reply(404, `нет дома «${house}» в квартале «${quarter}»`);
      sendJson(res, 200, { materials: materialsOf(tree, quarter, house), documents: documentsOf(tree, quarter, house) });
    } else if (pathname === `${UPLOADS_API}/houses`) {
      if (method !== 'GET') throw unsupported();
      sendJson(res, 200, { quarters: await housesTreeFromDrawing5(drawing5) });
    } else if (pathname === `${UPLOADS_API}/plan`) {
      if (method !== 'POST') throw unsupported();
      await planRoute(req, res, drawing5);
    } else if (pathname.startsWith(`${UPLOADS_API}/documents/`)) {
      if (method !== 'DELETE') throw unsupported();
      await deleteDocumentRoute(req, res, pathname, drawing5);
    } else if (pathname.startsWith(`${UPLOADS_API}/tz/documents/`)) {
      if (method !== 'DELETE') throw unsupported();
      if (pathname.includes('/versions/')) await deleteTzVersionRoute(req, res, pathname, drawing5);
      else await deleteTzDocumentRoute(req, res, pathname, drawing5);
    } else if (pathname === `${UPLOADS_API}/objects`) {
      if (method === 'DELETE') await deleteObjectRoute(req, res, search, drawing5);
      else if (method === 'POST') await createObjectRoute(req, res, drawing5);
      else throw unsupported();
    } else if (pathname === `${UPLOADS_API}/file`) {
      if (method !== 'POST') throw unsupported();
      await uploadFileRoute(req, res, search, drawing5);
    } else if (pathname === `${UPLOADS_API}/tz`) {
      if (method !== 'POST') throw unsupported();
      await uploadTzRoute(req, res, drawing5);
    } else {
      throw new Reply(404, 'неизвестный маршрут загрузок');
    }
  } catch (error) {
    // Тело отклонённого запроса дочитывается: ответ доходит до страницы, а соединение остаётся пригодным.
    req.resume();
    const status = error instanceof Reply ? error.status
      : error instanceof Drawing5Error ? (error.status >= 400 && error.status < 500 ? error.status : 502)
        : 500;
    sendJson(res, status, { error: error.message });
  }
  return true;
}

// Файлы NW_documents_raw: GET /api/documents/<путь внутри каталога>. Путь разбирается по сегментам и не выходит за корень.
async function documentsRoute(req, res, pathname, { root }) {
  if (!pathname.startsWith(`${DOCUMENTS_API}/`)) return false;
  try {
    assertSameHost(req);
    if ((req.method ?? 'GET') !== 'GET') throw new Reply(405, `метод ${req.method} не поддерживается`);
    const documentPath = pathname.slice(DOCUMENTS_API.length + 1);
    if (!isSafeDocumentPath(documentPath)) throw new Reply(400, 'путь документа не распознан');
    const file = resolve(root, ...documentPath.split('/'));
    if (!file.startsWith(root + sep)) throw new Reply(400, 'путь документа выходит за пределы NW_documents_raw');
    let info;
    try {
      info = await stat(file);
    } catch {
      throw new Reply(404, 'файл не найден');
    }
    if (!info.isFile()) throw new Reply(404, 'файл не найден');
    const name = documentPath.split('/').at(-1);
    res.writeHead(200, {
      'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'content-length': info.size,
      'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
      'cache-control': 'no-store',
    });
    const stream = createReadStream(file);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  } catch (error) {
    sendJson(res, error instanceof Reply ? error.status : 500, { error: error.message });
  }
  return true;
}

// Сервер предпросмотра: замок публичного доступа, задачи агента, задания проверки и настройка агента
// по своим путям, загрузки документов по /api/uploads… и файлы NW_documents_raw по /api/documents…,
// прокси сайта NW по /api/nw…, остальные пути — файлы папки tz-demo.
export function createDemoServer({
  tasksPath = TASKS_PATH,
  records = null,
  pages = [INDEX, REPORTS_PAGE],
  nwUrl = NW_URL_DEFAULT,
  settingsPath = SETTINGS_PATH,
  restartPath = RESTART_PATH,
  lastAnalysisPath = LAST_ANALYSIS_PATH,
  analysesPath = ANALYSES_PATH,
  structuredResultsPath = null,
  customChecksPath = CUSTOM_CHECKS_PATH,
  drawing5 = createDrawing5({ baseUrl: new URL('/plugins/drawing5/api', nwUrl).href }),
  onRestart = scheduleRestartExit,
  password = PUBLIC_PASSWORD,
  jobSlots = JOB_SLOTS,
  jobPollMs = JOB_POLL_MS,
  jobTimeoutMs = JOB_TIMEOUT_MS,
  jobHistory = JOB_HISTORY,
} = {}) {
  // Значение сессии входа: хэш пароля с фиксированной солью, сравнивается с cookie постоянно по времени.
  const sessionToken = createHash('sha256').update(`tz-demo-session:${password}`).digest('hex');
  const sessionCookie = () => `${SESSION_COOKIE}=${sessionToken}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=${SESSION_MAX_AGE_S}`;
  const sessionOf = (req) => (req.headers.cookie ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);

  // Замок публичного доступа: под публичным именем хоста без сессии любой путь ведёт на /login.
  // Петля проходит мимо замка без пароля; прочие имена хоста — тоже (их отсекает assertSameHost).
  // Возвращает true, если запрос закрыт замком; иначе путь обрабатывается дальше.
  async function gate(req, res, pathname) {
    if (isLocalHost(req) || !isPublicHost(req)) return false;
    const method = req.method ?? 'GET';
    if (password === '') {
      sendText(res, 500, 'Пароль публичного доступа не настроен: задайте TZ_DEMO_PASSWORD в .env и перезапустите сервер.');
      return true;
    }
    if (pathname === LOGIN_PATH) {
      if (method === 'GET' || method === 'HEAD') {
        res.writeHead(200, { 'content-type': HTML_TYPE, 'cache-control': 'no-store' }).end(loginPage(false));
        return true;
      }
      if (method !== 'POST') {
        res.writeHead(405).end();
        return true;
      }
      if (!/^application\/x-www-form-urlencoded\b/i.test(req.headers['content-type'] ?? '')) {
        sendText(res, 415, 'нужен content-type: application/x-www-form-urlencoded');
        return true;
      }
      // Форма входа приходит с той же страницы: чужой origin (межсайтовая форма) отсекается.
      const origin = req.headers.origin;
      if (typeof origin === 'string' && origin !== '' && hostOf(origin) !== req.headers.host) {
        res.writeHead(403).end();
        return true;
      }
      let body;
      try {
        body = await readBody(req);
      } catch (error) {
        sendText(res, error instanceof Reply ? error.status : 400, error.message);
        return true;
      }
      if (matchesSecret(new URLSearchParams(body.toString('utf8')).get('password'), password)) {
        res.writeHead(303, { 'cache-control': 'no-store', location: '/', 'referrer-policy': 'no-referrer', 'set-cookie': sessionCookie() }).end();
        return true;
      }
      await new Promise((resolvePromise) => { setTimeout(resolvePromise, WRONG_PASSWORD_DELAY_MS); });
      res.writeHead(401, { 'content-type': HTML_TYPE, 'cache-control': 'no-store' }).end(loginPage(true));
      return true;
    }
    if (matchesSecret(sessionOf(req), sessionToken)) return false;
    res.writeHead(303, { 'cache-control': 'no-store', location: LOGIN_PATH }).end();
    return true;
  }

  // Задания агента — серверное состояние проверки одной записи. Реестр в памяти: пережив перезагрузку
  // страницы, задания теряются при перезапуске сервера — перезапускается и проверка.
  const jobs = new Map();
  const jobQueue = [];
  const jobActive = new Set();
  let jobSeq = 0;
  const JOB_ACTIVE_PHASES = new Set(['queued', 'sent', 'running']);

  // Задание для страницы: без текста задачи — списку и опросу он не нужен, задача читается из файла задач.
  const jobView = (job) => ({
    id: job.id, recordId: job.recordId, versionKey: job.versionKey ?? '', versionLabel: job.versionLabel ?? '',
    agentId: job.agentId, agentName: job.agentName, phase: job.phase,
    runId: job.runId, answer: job.answer, reportPath: job.reportPath, reportName: job.reportName,
    error: job.error, recordUpdated: job.recordUpdated, updateNote: job.updateNote,
    at: job.at, startedAt: job.startedAt, doneAt: job.doneAt, quarter: job.quarter, house: job.house,
  });

  // Reviewed-результаты текущей ревизии: сборка читает тот же файл, поэтому путь вычисляется при завершении.
  const structuredResultsFile = () => structuredResultsPath
    ?? resolve(DEMO, 'data', 'revisions', String(currentRevision()), 'structured-results.json');

  // Насос очереди: занимает слоты ожидающими заданиями; вызывается при создании задания и освобождении слота.
  function pumpJobs() {
    while (jobActive.size < jobSlots && jobQueue.length) {
      const job = jobs.get(jobQueue.shift());
      if (job && job.phase === 'queued') startJob(job);
    }
  }

  // Терминальная фаза задания: время завершения, освобождение слота, чистка списка и насос очереди.
  // Успешный анализ обновляет результат записи в reviewed-результатах текущей ревизии, затем сохраняется
  // ответ для страницы «Итоги»: пересборка встраивает и новый результат, и дату анализа. Кастомное задание
  // файлов реестра не касается: его ответ странице достаётся сырым, без разбора итог-блока и без записи на диск.
  function finishJob(job, phase, fields = {}) {
    Object.assign(job, fields);
    job.phase = phase;
    job.doneAt = Date.now();
    jobActive.delete(job.id);
    for (const [id, jobEntry] of jobs) {
      if (jobs.size <= jobHistory) break;
      if (jobEntry.doneAt) jobs.delete(id);
    }
    if (phase === 'done' && !job.custom) {
      // Итог-блок разбирается всегда: технический блок не должен попасть в текст ответа на странице.
      // Агент не всегда присылает блок — тогда поля собираются из ответа, а статус говорит об этом.
      let parsed = null;
      let fallback = false;
      let parseError = null;
      try {
        parsed = resultFromAnswer(job.answer);
      } catch (blockError) {
        try {
          parsed = fallbackResultFromAnswer(job.answer);
          fallback = true;
        } catch (error) {
          parseError = error;
        }
      }
      if (parsed !== null) job.answer = parsed.answer;
      try {
        // Результат меняется только у настроенной записи: сборка отвергает результат без задачи.
        if (!readTasks(tasksPath).tasks.has(job.recordId)) {
          job.recordUpdated = false;
          job.updateNote = 'запись не настроена в файле задач';
        } else if (parsed === null) {
          job.recordUpdated = false;
          job.updateNote = parseError.message;
        } else {
          const result = {
            id: job.recordId, verdict: parsed.verdict, fact: parsed.fact,
            // Без адресов листов в ответе доказательством служит опубликованный отчёт агента.
            evidence: parsed.evidence || job.reportName || 'См. ответ агента',
            note: parsed.note, jobId: job.runId || job.id, checkedAt: new Date(job.doneAt).toISOString(),
            answer: parsed.answer, crops: [],
          };
          if (job.versionKey) {
            result.versionKey = job.versionKey;
            if (job.versionLabel) result.versionLabel = job.versionLabel;
            if (job.reportPath) {
              result.reportPath = job.reportPath;
              result.reportName = job.reportName || 'отчёт.pdf';
            }
          }
          updateStructuredResult(structuredResultsFile(), result);
          job.recordUpdated = true;
          job.updateNote = fallback ? 'итог-блок не пришёл — поля собраны из ответа' : '';
        }
      } catch (error) {
        // Запись остаётся с прошлым результатом; страница покажет причину в статусе анализа.
        job.recordUpdated = false;
        job.updateNote = error.message;
        console.error(`Результат записи ${job.recordId} не обновлён: ${error.message}`);
      }
      try {
        const analysis = {
          recordId: job.recordId, jobId: job.id, agentName: job.agentName ?? '',
          answer: job.answer, reportPath: job.reportPath, reportName: job.reportName,
          doneAt: new Date(job.doneAt).toISOString(),
        };
        if (job.versionKey) {
          analysis.versionKey = job.versionKey;
          if (job.versionLabel) analysis.versionLabel = job.versionLabel;
        }
        saveAnalysis(analysesPath, analysis, job.versionKey ? `${job.recordId}|${job.versionKey}` : job.recordId);
      } catch (error) {
        // Ответ не сохранился — свежий ответ страница всё равно показала; после перезагрузки его не будет.
        console.error(`Файл анализов не записан: ${error.message}`);
      }
      try {
        writeFileSync(`${lastAnalysisPath}.tmp`, `${JSON.stringify({
          recordId: job.recordId, jobId: job.id, agentName: job.agentName ?? '', doneAt: new Date(job.doneAt).toISOString(),
        }, null, 2)}\n`);
        renameSync(`${lastAnalysisPath}.tmp`, lastAnalysisPath);
      } catch (error) {
        // Дата анализа не сохранилась — свежий ответ страница всё равно показала; сборка покажет прошлую.
        console.error(`Файл последнего анализа не записан: ${error.message}`);
      }
    }
    pumpJobs();
  }

  // Запуск задания на сайте: без повтора — повтор создал бы второй прогон. Отказ сайта и ошибка плагина
  // завершают задание с их сообщением; успех занимает слот до терминальной фазы прогона.
  async function startJob(job) {
    job.phase = 'sent';
    job.startedAt = Date.now();
    jobActive.add(job.id);
    let response;
    try {
      // Имя агента плагин берёт из каталога сайта сам; валидацию агента выполняет плагин, демо его сообщение передаёт.
      // Требование к итог-блоку дописывается к заданию реестровой записи: ответ должен заканчиваться разбираемым
      // результатом записи. Кастомное задание уходит на сайт ровно в том виде, в каком его прислала страница.
      response = await fetchNw(nwUrl, '/plugins/checks/api/start', {
        method: 'POST',
        body: JSON.stringify({
          agents: [{ id: job.agentId }], task: job.custom ? job.task : `${job.task}\n\n${RESULT_INSTRUCTION}`,
          quarter: job.quarter, house: job.house,
        }),
      });
    } catch (error) {
      finishJob(job, 'failed', { error: error.message });
      return;
    }
    const body = await response.json().catch(() => null);
    const runId = body?.run?.id;
    if (!response.ok || typeof runId !== 'string' || !runId) {
      finishJob(job, 'failed', { error: body?.error ?? `сайт ответил ${response.status} без идентификатора прогона` });
      return;
    }
    job.runId = runId;
    pollJob(job);
  }

  // Опрос прогона до терминальной фазы шага. Сбой чтения фазу не меняет: прогон на сайте живёт и без
  // опроса, следующий такт повторит; ответ плагина с ошибкой и срок ожидания завершают задание.
  async function pollJob(job) {
    while (jobActive.has(job.id)) {
      await sleep(jobPollMs);
      if (!jobActive.has(job.id)) return;
      if (Date.now() - job.startedAt > jobTimeoutMs) {
        finishJob(job, 'failed', { error: `прогон не завершился за ${Math.max(1, Math.round(jobTimeoutMs / 60000))} мин — запустите проверку снова` });
        return;
      }
      let response;
      try {
        response = await fetchNw(nwUrl, `/plugins/checks/api/run?id=${encodeURIComponent(job.runId)}`, { retry: true });
      } catch {
        continue;
      }
      const body = await response.json().catch(() => null);
      const step = body?.run?.steps?.[0];
      if (!response.ok || !step) {
        finishJob(job, 'failed', { error: body?.error ?? `опрос прогона не удался: сайт ответил ${response.status}` });
        return;
      }
      // Имя агента плагин берёт из каталога сайта: шаг несёт точное имя с самого первого опроса.
      if (typeof step.agentName === 'string' && step.agentName) job.agentName = step.agentName;
      if (step.status === 'done' || step.status === 'failed') {
        finishJob(job, step.status === 'done' ? 'done' : 'failed', step.status === 'done'
          ? { answer: step.answer ?? '', reportPath: step.reportPath ?? '', reportName: step.reportName ?? '' }
          : { error: step.error ?? 'агент не закончил работу' });
        return;
      }
      job.phase = step.status === 'running' ? 'running' : 'sent';
    }
  }

  // Маршруты заданий агента: проверка записи (GET/POST /api/nw/jobs), свободный запрос
  // (POST /api/nw/query — без записи реестра) и отмена ждущих. Возвращает true, если путь относится к ним.
  async function jobRoutes(req, res, pathname, recordsList, customChecksPath) {
    if (pathname !== JOBS_API && pathname !== CANCEL_API && pathname !== QUERY_API) return false;
    const queryJob = pathname === QUERY_API;
    try {
      assertSameHost(req);
      const method = req.method ?? 'GET';
      if (queryJob && method !== 'POST') throw new Reply(405, `метод ${method} не поддерживается`);
      if (pathname === CANCEL_API) {
        if (method !== 'POST') throw new Reply(405, `метод ${method} не поддерживается`);
        const body = await readJsonBody(req);
        // Идентификаторы сверяются с реестром до первой отмены: неизвестный — отказ без отменённых заданий.
        const ids = body?.jobs;
        if (!Array.isArray(ids) || ids.length < 1 || ids.length > 500
          || ids.some((id) => typeof id !== 'string' || id.trim() === '' || id.length > 64)) {
          throw new Reply(400, 'поле «jobs» — массив из 1…500 идентификаторов заданий');
        }
        const unknown = ids.find((id) => !jobs.has(id));
        if (unknown) throw new Reply(404, `задание ${unknown} не найдено — сервер, возможно, перезапускался; обновите страницу`);
        // Отменяются только ждущие: идущие на сайте и завершённые возвращаются как есть.
        // Фаза и время ставятся до чистки списка: ответ отдаёт все запрошенные задания, даже если чистка их убрала.
        const queued = ids.map((id) => jobs.get(id)).filter((job) => job.phase === 'queued');
        for (const job of queued) {
          job.phase = 'cancelled';
          job.doneAt = Date.now();
        }
        const views = ids.map((id) => jobView(jobs.get(id)));
        for (const job of queued) finishJob(job, 'cancelled');
        sendJson(res, 200, { jobs: views });
      } else if (method === 'GET') {
        sendJson(res, 200, { jobs: [...jobs.values()].reverse().map(jobView) });
      } else if (method === 'POST') {
        const body = await readJsonBody(req);
        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          throw new Reply(400, queryJob
            ? 'ожидается JSON с полями agentId, task, quarter, house'
            : 'ожидается JSON с полями recordId, agentId, task, quarter, house');
        }
        // recordId — либо запись текущего реестра, либо сохранённая кастомная проверка; остальные поля —
        // непустые строки, агента против каталога сайта проверяет плагин. Свободный запрос записи не имеет.
        const field = (name, limit) => {
          if (typeof body[name] !== 'string' || body[name].trim() === '' || body[name].length > limit) {
            throw new Reply(400, `поле «${name}» — непустая строка до ${limit} знаков`);
          }
          return body[name];
        };
        const optionalField = (name, limit) => {
          if (body[name] === undefined || body[name] === null || body[name] === '') return '';
          return field(name, limit);
        };
        let recordId = '';
        let custom = false;
        let versionKey = '';
        let versionLabel = '';
        if (!queryJob) {
          recordId = field('recordId', 64);
          versionKey = optionalField('versionKey', 128);
          versionLabel = optionalField('versionLabel', 64);
          custom = isCustomCheckId(recordId);
          if (custom) {
            if (!readCustomChecks(customChecksPath).checks.some((check) => check.id === recordId)) {
              throw new Reply(404, `кастомной проверки ${recordId} нет`);
            }
          } else {
            recordOf(recordId, recordsOf(recordsList));
          }
          for (const job of jobs.values()) {
            if (job.recordId === recordId && (job.versionKey ?? '') === versionKey && JOB_ACTIVE_PHASES.has(job.phase)) {
              throw new Reply(409, `запись ${recordId}${versionKey ? ` версии ${versionKey}` : ''} уже проверяется — дождитесь ответа`);
            }
          }
        }
        const job = {
          // Свободный запрос не пишет результат записи и уходит агенту без требования итог-блока: те же
          // правила, что у кастомной проверки (custom), но recordId у него пустой.
          id: `job-${jobSeq += 1}`, recordId, versionKey, versionLabel, custom: queryJob ? true : custom, agentId: field('agentId', 128), agentName: '',
          task: field('task', 8192), quarter: field('quarter', 128), house: field('house', 128),
          phase: 'queued', runId: '', answer: '', reportPath: '', reportName: '', error: '',
          recordUpdated: false, updateNote: '', at: Date.now(), startedAt: 0, doneAt: 0,
        };
        jobs.set(job.id, job);
        jobQueue.push(job.id);
        pumpJobs();
        sendJson(res, 201, { job: jobView(job) });
      } else {
        throw new Reply(405, `метод ${method} не поддерживается`);
      }
    } catch (error) {
      sendJson(res, error instanceof Reply ? error.status : 500, { error: error.message });
    }
    return true;
  }

  return createServer(async (req, res) => {
    let pathname;
    let search;
    try {
      const parsed = new URL(req.url, 'http://127.0.0.1');
      pathname = decodeURIComponent(parsed.pathname);
      search = parsed.search;
    } catch (error) {
      sendText(res, 400, `путь запроса не разбирается: ${error.message}`);
      return;
    }
    if (await gate(req, res, pathname)) return;
    if (await agentTasks(req, res, pathname, tasksPath, records)) return;
    if (await uploadsRoutes(req, res, pathname, search, drawing5)) return;
    if (await documentsRoute(req, res, pathname, { root: UPLOADS_ROOT })) return;
    if (await attachmentRoute(req, res, pathname, search)) return;
    if (await customChecksRoutes(req, res, pathname, customChecksPath)) return;
    if (await jobRoutes(req, res, pathname, records, customChecksPath)) return;
    if (await nwRoutes(req, res, pathname, search, nwUrl, analysesPath)) return;
    if (await agentSettings(req, res, pathname, settingsPath)) return;
    if (await pageStateRoute(req, res, pathname, { pages, lastAnalysisPath })) return;
    if (await restartRoute(req, res, pathname, restartPath, onRestart)) return;
    // Страница старого демо на этом сервере не раздаётся: её адрес ведёт на корень (structured).
    if (pathname === '/TZ-control.html') {
      res.writeHead(303, { 'cache-control': 'no-store', location: '/', 'referrer-policy': 'no-referrer' }).end();
      return;
    }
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

// Запуск как программа: import.meta.main есть только в Node 24+, а TZ.bat на двойном клике
// запускается системным node 22 — под ним проверка адреса модуля в argv[1] работает одинаково.
const isMain = process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isMain) {
  // Файл перезапуска с прошлого прогона не должен перезапускать демо ещё раз: сервер, поднятый без надзора,
  // чистит его при старте.
  await rm(RESTART_PATH, { force: true });
  if (PUBLIC_PASSWORD === '') {
    console.warn(`Публичный хост ${PUBLIC_HOST} отвечает отказом, пока не задан пароль: добавьте TZ_DEMO_PASSWORD в .env и перезапустите сервер.`);
  }
  const server = createDemoServer();
  // Занятый порт — почти всегда демо, уже запущенное в другом окне: отказ listen объясняется по-русски,
  // а не стеком исключения, который окно bat оставляет без подсказки.
  server.on('error', (error) => {
    if (error.code !== 'EADDRINUSE') throw error;
    console.error(`Порт ${PORT} занят — вероятно, демо уже запущено в другом окне. Закройте то окно или задайте другой порт: set PORT=<порт> перед запуском TZ.bat.`);
    process.exit(1);
  });
  server.listen(PORT, '127.0.0.1', () => console.log(`Демо открыто для предпросмотра: http://127.0.0.1:${PORT}/ (публично: https://${PUBLIC_HOST}/)`));
}
