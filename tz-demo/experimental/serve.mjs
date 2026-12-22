#!/usr/bin/env node
// Экспериментальный сервер нового интерфейса проверок ТЗ: раздаёт страницы из tz-demo/experimental
// на 127.0.0.1:8770 (порт меняется TZ_EXPERIMENT_PORT), данные берёт из живого демо TZ control 2
// (http://127.0.0.1:8766, меняется TZ_DEMO_BACKEND), а его API проксирует на тот же живой сервер.
// Данные страницы читаются из собранной TZ-structured.html живого демо: структура, счётчики и результаты
// те же, что на 8766, без копирования файлов данных в эксперимент.
// Публичный домен tz-control2.dev-bim.com ведёт туннелем на этот сервер и закрыт страницей входа
// /login (пароль TZ_DEMO_PASSWORD из окружения или .env); петля работает без замка. Старые адреса
// /TZ-structured.html и /TZ-control.html перенаправляются на корень нового интерфейса.
// Использование: node tz-demo/experimental/serve.mjs
import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  DOCUMENTS_DIR,
  findRequirementRecord,
  loadRequirementDocuments,
  saveRequirementDocumentResult,
  updateRequirementDocumentTask,
  httpStatusOfError,
} from './structuring/index.mjs';
import { createStandardsChecks } from './standards.mjs';
import { createDoc6Client } from './assistant-doc6.mjs';
import { createConsultantClient } from './assistant-consultant.mjs';
import { createAssistantRoutes } from './assistant.mjs';
import { createAnnotatedPdf } from './annotated.mjs';
import { readTasks, typicalTask } from '../tools/agent-tasks.mjs';
import { currentRevision, DATA, loadRevision, readRegistry } from '../tools/lib.mjs';
import { readJson } from '../tools/report-store.mjs';
import { createReportRuns } from '../tools/report-runs.mjs';
import { RESULT_INSTRUCTION, fallbackResultFromAnswer, resultFromAnswer } from '../tools/structured-update.mjs';

const DEFAULT_PORT = 8770;
const DEFAULT_BACKEND = 'http://127.0.0.1:8766';
const DEFAULT_PUBLIC_HOST = 'tz-control2.dev-bim.com';
const DEFAULT_NW_URL = process.env.TZ_DEMO_NW_URL ?? 'http://127.0.0.1:3081';
const SITE_DIR = dirname(fileURLToPath(import.meta.url));
// Системная проверка актуальности норм: сервис standards.dev-bim.com и локальные PDF чертежей/ТЗ.
const DEFAULT_STANDARDS_URL = 'https://standards.dev-bim.com';
const DEFAULT_DRAWINGS_DIR = resolve(SITE_DIR, '..', '..', 'NW_documents_raw', 'drawings');
const DEFAULT_TZ_DIR = resolve(SITE_DIR, '..', '..', 'NW_documents_raw', 'TZ');
const DEFAULT_STANDARDS_RESULTS = resolve(SITE_DIR, '..', 'data', 'standards-checks.json');
const STANDARDS_STATE_API = '/api/standards/state';
const STANDARDS_RUN_API = '/api/standards/run';
// Ассистент: DOC6.0, агент-консультант сайта NW и статика оверлея.
const DEFAULT_DOC6_URL = 'https://doc6.dev-bim.com';
const DEFAULT_DOC_AGENT = 'custom/agent-11';
const ASSISTANT_STATIC = {
  '/assistant.js': { file: 'assistant.js', type: 'text/javascript; charset=utf-8' },
  '/assistant.css': { file: 'assistant.css', type: 'text/css; charset=utf-8' },
  '/assistant-render.js': { file: 'assistant-render.js', type: 'text/javascript; charset=utf-8' },
};
// Эмблема NW для вкладки и закладки браузера: общая для всех страниц и страницы входа.
const SITE_STATIC = {
  '/favicon.ico': { file: 'favicon.ico', type: 'image/x-icon' },
  '/favicon.svg': { file: 'favicon.svg', type: 'image/svg+xml' },
  '/apple-touch-icon.png': { file: 'apple-touch-icon.png', type: 'image/png' },
};
const STATIC_PAGES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/reports.html': 'reports.html',
  '/uploads.html': 'uploads.html',
};
// Старые адреса TZ control 2: публичный домен теперь ведёт на новый интерфейс, а старый путь
// сохраняет query (квартал и дом) и уводит на соответствующую страницу эксперимента.
const LEGACY_PAGES = {
  '/TZ-structured.html': '/',
  '/TZ-control.html': '/',
  '/TZ-reports.html': '/reports.html',
  '/TZ-uploads.html': '/uploads.html',
};
// Вход под публичным именем хоста: cookie сессии на 30 дней и пауза после неверного пароля.
const LOGIN_PATH = '/login';
const WRONG_PASSWORD_DELAY_MS = 400;
const SESSION_COOKIE = 'tz_demo_session';
const SESSION_MAX_AGE_S = 30 * 24 * 60 * 60;
const HTML_TYPE = 'text/html; charset=utf-8';
// Задания проверок документов требований: предел одновременных прогонов на сайте NW, пауза опроса,
// срок ожидания ответа и длина истории заданий. Те же правила, что у заданий ТЗ на живом сервере.
const JOB_SLOTS = Math.max(1, Number.parseInt(process.env.TZ_EXPERIMENT_JOB_SLOTS ?? '', 10) || 2);
const JOB_POLL_MS = 2000;
const JOB_TIMEOUT_MS = 15 * 60_000;
const JOB_HISTORY = 500;
const NW_TIMEOUT_MS = 15_000;
const BODY_LIMIT = 64 * 1024;
const DOCUMENT_TASKS_API = '/api/document-tasks';
const EXPERIMENT_JOBS_API = '/api/experiment-jobs';
const EXPERIMENT_CANCEL_API = `${EXPERIMENT_JOBS_API}/cancel`;
// Пути, которые эксперимент проксирует живому демо: API заданий, задач, загрузок и отчётов плюс PDF прогонов.
const PROXY_API_PREFIX = '/api/';
const PROXY_RUNS_PREFIX = '/runs/';
// Размеченный PDF проверки: исходные PDF документации в корне чекаута и прогоны tz-demo/runs.
const REPO_ROOT = resolve(SITE_DIR, '..', '..');
const RUNS_DIR = resolve(SITE_DIR, '..', 'runs');
const ANNOTATED_SCRIPT = resolve(SITE_DIR, '..', 'tools', 'annotated-pdf.py');
const ANNOTATED_API = '/api/annotated-pdf';
const ANNOTATED_PYTHON = process.env.TZ_ANNOTATED_PYTHON ?? process.env.TZ_PYTHON ?? 'python';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};
// Заголовки запроса к живому демо: cookie и Origin не передаются, чтобы петля 8766 приняла запрос
// как локальный, а не как межсайтовый; тело и тип содержимого уходят как есть.
const REQUEST_HEADERS = ['accept', 'content-type', 'content-length', 'range', 'if-none-match'];
const RESPONSE_HEADERS = ['content-type', 'content-length', 'content-disposition', 'cache-control', 'etag', 'last-modified', 'accept-ranges', 'content-range'];
const DATA_TIMEOUT_MS = 8_000;
const PROXY_TIMEOUT_MS = 120_000;
const DATA_TTL_MS = 1_000;

const sendJson = (res, status, payload) => {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
};
const sendText = (res, status, message) => {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  res.end(message);
};
const sleep = (ms) => new Promise((resolvePromise) => { setTimeout(resolvePromise, ms); });

// Ошибка маршрута эксперимента с HTTP-статусом; тело запроса читается только как JSON.
class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function readJsonBody(req) {
  return new Promise((resolvePromise, reject) => {
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
      reject(new RequestError(415, 'нужен content-type: application/json'));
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
      if (size > BODY_LIMIT) {
        reject(new RequestError(413, `тело запроса больше ${BODY_LIMIT / 1024} КБ`));
        return;
      }
      try {
        resolvePromise(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (error) {
        reject(new RequestError(400, `тело запроса — не JSON: ${error.message}`));
      }
    });
    req.on('error', (error) => reject(new RequestError(400, `запрос не прочитан: ${error.message}`)));
  });
}

function statusOfError(error) {
  if (error instanceof RequestError) return error.status;
  if (Number.isInteger(error?.status) && error.status >= 400 && error.status < 600) return error.status;
  return httpStatusOfError(error);
}

// Тема части ТЗ без «Раздел N»/«Глава N» — как в проекции реестра build.mjs.
function partTopic(name) {
  const match = /^(Раздел \d+|Глава \d+)[.\s]+(.+)$/.exec(name);
  if (!match) throw new Error(`Ревизия: не разобрать название части «${name}».`);
  return match[2].replace(/^«|»$/g, '');
}

// Контекст проекции журнала прогонов: тот же, что у build.mjs — реестр текущей ревизии,
// настроенные проверки и дома. Читается по запросу журнала, чтобы не трогать данные при старте.
function reportContext() {
  const revision = loadRevision(currentRevision());
  const records = readRegistry(revision);
  if (!records) throw new Error(`Реестр ревизии ${revision.n}: нет файла registry.json`);
  const partTopics = new Map(revision.parts.map((part) => [part.id, partTopic(part.name)]));
  const registry = records.map(({ id, cls, severity, domain, section, page, part, partName }) => ({
    id, cls, severity, domain, section, page, part, topic: partTopics.get(part) ?? partName,
  }));
  return {
    registry,
    configuredIds: [...readTasks().tasks.keys()],
    buildings: readJson(resolve(DATA, 'buildings.json'), 'buildings.json'),
  };
}

// Объект DATA из собранной страницы структурированного ТЗ: маркер «const DATA = », затем сбалансированный
// по скобкам JSON (строки и экранирование учитываются, реальные переводы строк внутри JSON исключены).
/**
 * Извлекает встроенный объект DATA из HTML структурированного ТЗ.
 * @param {string} html Собранная страница TZ-structured.html.
 * @returns {object} Объект DATA с ревизией, домами и главами.
 */
export function extractStructuredData(html) {
  const marker = 'const DATA = ';
  const start = html.indexOf(marker);
  if (start < 0) throw new Error('в странице живого демо нет встроенного объекта DATA — пересоберите страницы на 8766');
  const from = start + marker.length;
  if (html[from] !== '{') throw new Error('встроенный объект DATA начинается не с фигурной скобки');
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let index = from; index < html.length; index += 1) {
    const char = html[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        end = index;
        break;
      }
    }
  }
  if (end < 0) throw new Error('встроенный объект DATA не закрывается');
  let data;
  try {
    data = JSON.parse(html.slice(from, end + 1));
  } catch (error) {
    throw new Error(`встроенный объект DATA не разбирается как JSON: ${error.message}`);
  }
  if (data === null || typeof data !== 'object' || !Array.isArray(data.chapters)) {
    throw new Error('во встроенном объекте DATA нет массива chapters');
  }
  return data;
}

/**
 * Создаёт экспериментальный сервер страниц проверок ТЗ и документов требований.
 * @param {object} [options] Настройки сервера (порт не входит, его задаёт listen).
 * @param {string} [options.siteDir] Папка со страницами эксперимента.
 * @param {string} [options.backend] Адрес живого демо TZ control 2.
 * @param {number} [options.dataTtlMs] Сколько миллисекунд кэшировать данные живой страницы.
 * @param {string} [options.documentsDir] Папка документов требований эксперимента.
 * @param {string} [options.resultsDir] Папка результатов проверок документов требований.
 * @param {string} [options.nwUrl] Адрес сайта NW для запуска проверок документов требований.
 * @param {number} [options.jobSlots] Предел одновременных прогонов проверок документов.
 * @param {number} [options.jobPollMs] Пауза опроса прогона проверки документа на сайте NW.
 * @param {number} [options.jobTimeoutMs] Срок ожидания ответа прогона проверки документа.
 * @param {string} [options.standardsUrl] Адрес сервиса проверки актуальности норм.
 * @param {string} [options.standardsApiKey] Bearer-ключ сервиса норм.
 * @param {string} [options.drawingsDir] Папка локальных PDF чертежей (NW_documents_raw/drawings).
 * @param {string} [options.tzDir] Папка локальных PDF требований (NW_documents_raw/TZ).
 * @param {string} [options.standardsResultsPath] Файл сохранённых результатов проверки норм.
 * @param {number} [options.standardsJobSlots] Предел одновременных проверок норм.
 * @param {number} [options.standardsPollMs] Пауза опроса результата проверки норм.
 * @param {number} [options.standardsTimeoutMs] Срок ожидания результата проверки норм.
 * @param {number} [options.standardsMaxUploadBytes] Предел размера PDF для /process; крупнее — проверка по тексту.
 * @param {typeof fetch} [options.standardsFetch] Функция fetch для сервиса норм (подменяется в тестах).
 * @param {string} [options.doc6Url] Адрес DOC6.0 для нормативного режима ассистента.
 * @param {string} [options.doc6Key] Ключ DOC6 (DOCEXP_CHAT_KEY); пусто — гостевой доступ.
 * @param {string} [options.docAgentId] Идентификатор агента-консультанта на сайте NW.
 * @param {number} [options.assistantTimeoutMs] Таймаут запроса ассистента к DOC6/NW.
 * @param {number} [options.assistantPollMs] Интервал опроса дип-ресерча и прогона консультанта.
 * @param {number} [options.assistantRunTimeoutMs] Предел ожидания прогона консультанта.
 * @param {string} [options.annotatedRunsDir] Каталог прогонов для размеченного PDF.
 * @param {string} [options.annotatedScript] Скрипт сборки размеченного PDF.
 * @param {string} [options.annotatedPython] Команда Python с PyMuPDF.
 * @param {string} [options.annotatedRepoRoot] Корень чекаута с исходными PDF документации.
 * @param {object} [options.reportService] Сервис журнала прогонов (подменяется в тестах).
 * @param {string} [options.publicHost] Публичное имя хоста за туннелем, закрытое паролем.
 * @param {string} [options.password] Пароль входа под публичным именем хоста (TZ_DEMO_PASSWORD).
 * @returns {import('node:http').Server} HTTP-сервер, готовый к listen.
 */
export function createExperimentServer({
  siteDir = SITE_DIR,
  backend = DEFAULT_BACKEND,
  dataTtlMs = DATA_TTL_MS,
  publicHost = (process.env.TZ_DEMO_PUBLIC_HOST ?? DEFAULT_PUBLIC_HOST).toLowerCase(),
  password = process.env.TZ_DEMO_PASSWORD ?? '',
  documentsDir = DOCUMENTS_DIR,
  resultsDir = resolve(documentsDir, 'results'),
  nwUrl = DEFAULT_NW_URL,
  jobSlots = JOB_SLOTS,
  jobPollMs = JOB_POLL_MS,
  jobTimeoutMs = JOB_TIMEOUT_MS,
  standardsUrl = process.env.TZ_STANDARDS_URL ?? process.env.STANDARDS_BASE_URL ?? DEFAULT_STANDARDS_URL,
  standardsApiKey = process.env.TZ_STANDARDS_API_KEY ?? process.env.STANDARDS_API_KEY ?? '',
  drawingsDir = process.env.TZ_DRAWINGS_DIR ?? DEFAULT_DRAWINGS_DIR,
  tzDir = process.env.TZ_TZ_DIR ?? DEFAULT_TZ_DIR,
  standardsResultsPath = process.env.TZ_STANDARDS_RESULTS ?? DEFAULT_STANDARDS_RESULTS,
  standardsJobSlots = Math.max(1, Number.parseInt(process.env.TZ_STANDARDS_SLOTS ?? '', 10) || 2),
  standardsPollMs = Math.max(100, Number.parseInt(process.env.TZ_STANDARDS_POLL_MS ?? '', 10) || 2000),
  standardsTimeoutMs = 15 * 60_000,
  standardsMaxUploadBytes = 100 * 1024 * 1024,
  standardsFetch = fetch,
  doc6Url = process.env.TZ_ASSISTANT_DOC6_URL ?? DEFAULT_DOC6_URL,
  doc6Key = process.env.DOCEXP_CHAT_KEY ?? '',
  docAgentId = process.env.TZ_ASSISTANT_DOC_AGENT ?? DEFAULT_DOC_AGENT,
  assistantTimeoutMs = Number.parseInt(process.env.TZ_ASSISTANT_REQUEST_TIMEOUT_MS ?? '', 10) || 120_000,
  assistantPollMs = Number.parseInt(process.env.TZ_ASSISTANT_POLL_MS ?? '', 10) || 2000,
  assistantRunTimeoutMs = Number.parseInt(process.env.TZ_ASSISTANT_RUN_TIMEOUT_MS ?? '', 10) || 900_000,
  annotatedRunsDir = RUNS_DIR,
  annotatedScript = ANNOTATED_SCRIPT,
  annotatedPython = ANNOTATED_PYTHON,
  annotatedRepoRoot = REPO_ROOT,
  reportService = null,
  drawing5Url = process.env.TZ_DRAWING5_URL ?? process.env.DRAWING5_SERVER_URL ?? 'http://127.0.0.1:8808',
  drawing5Token = process.env.DRAWING5_API_KEY ?? process.env.DRAWING5_KEY ?? '',
  drawing5Fetch = fetch,
} = {}) {
  const backendUrl = new URL(backend);
  if (!/^https?:$/.test(backendUrl.protocol)) throw new Error(`адрес живого демо должен быть http(s): ${backend}`);
  const nwBase = new URL(nwUrl);
  if (!/^https?:$/.test(nwBase.protocol)) throw new Error(`адрес сайта NW должен быть http(s): ${nwUrl}`);
  if (!Number.isInteger(jobSlots) || jobSlots < 1) throw new Error('jobSlots должен быть положительным целым');
  const standards = createStandardsChecks({
    backendUrl: backendUrl.href, standardsUrl, apiKey: standardsApiKey, drawingsDir, tzDir,
    resultsPath: standardsResultsPath, jobSlots: standardsJobSlots, pollMs: standardsPollMs,
    timeoutMs: standardsTimeoutMs, maxUploadBytes: standardsMaxUploadBytes, fetchImpl: standardsFetch,
  });
  const doc6 = createDoc6Client({ baseUrl: doc6Url, apiKey: doc6Key, timeoutMs: assistantTimeoutMs });
  const consultant = createConsultantClient({ nwUrl, agentId: docAgentId, timeoutMs: assistantTimeoutMs });
  const assistantRoute = createAssistantRoutes({ doc6, consultant, contextOf: consultantContext, pollMs: assistantPollMs, runTimeoutMs: assistantRunTimeoutMs });
  const annotatedPdf = createAnnotatedPdf({ runsDir: annotatedRunsDir, repoRoot: annotatedRepoRoot, scriptPath: annotatedScript, python: annotatedPython });
  const reportRuns = reportService ?? createReportRuns({ runsDir: RUNS_DIR, context: reportContext });
  const root = resolve(siteDir);
  const requestBackend = backendUrl.protocol === 'https:' ? httpsRequest : httpRequest;
  let cache = null;
  const normalizedPublicHost = publicHost.toLowerCase();
  // Значение сессии входа: хэш пароля с фиксированной солью, совместимый с cookie живого демо,
  // чтобы вход под tz-control2.dev-bim.com переживал переключение туннеля на новый интерфейс.
  const sessionToken = createHash('sha256').update(`tz-demo-session:${password}`).digest('hex');
  const sessionCookie = () => `${SESSION_COOKIE}=${sessionToken}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=${SESSION_MAX_AGE_S}`;
  const sessionOf = (req) => (req.headers.cookie ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  const isLocalHost = (req) => [`127.0.0.1:${req.socket.localPort}`, `localhost:${req.socket.localPort}`].includes(req.headers.host);
  const isPublicHost = (req) => req.headers.host === normalizedPublicHost;
  const hostOf = (origin) => {
    try {
      return new URL(origin).host;
    } catch {
      return null;
    }
  };
  // Постоянное по времени сравнение строк без раннего выхода: им сверяются пароль и значение сессии.
  const matchesSecret = (actual, expected) => {
    if (typeof actual !== 'string') return false;
    const actualBytes = Buffer.from(actual, 'utf8');
    const expectedBytes = Buffer.from(expected, 'utf8');
    return actualBytes.byteLength === expectedBytes.byteLength && timingSafeEqual(actualBytes, expectedBytes);
  };

  function readFormBody(req) {
    return new Promise((resolvePromise, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > BODY_LIMIT) chunks.length = 0;
        else chunks.push(chunk);
      });
      req.on('end', () => {
        if (size > BODY_LIMIT) reject(new RequestError(413, `тело запроса больше ${BODY_LIMIT / 1024} КБ`));
        else resolvePromise(Buffer.concat(chunks));
      });
      req.on('error', (error) => reject(new RequestError(400, `запрос не прочитан: ${error.message}`)));
    });
  }

  // Самодостаточная страница входа: стили встроены, иконки — общие файлы сайта.
  function loginPage(wrongPassword) {
    const note = wrongPassword ? '<span class="error">Неверный пароль. Попробуйте ещё раз.</span>' : '';
    return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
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
  ${note}
  <form method="post" action="${LOGIN_PATH}">
    <input type="password" name="password" placeholder="Пароль" autofocus autocomplete="current-password" required>
    <button type="submit">Войти</button>
  </form>
</main>
</body>
</html>
`;
  }

  // Замок публичного доступа: под публичным именем хоста без сессии любой путь, кроме иконок сайта,
  // ведёт на /login. Петля проходит мимо замка без пароля. Возвращает true, если запрос закрыт замком.
  async function gate(req, res, pathname) {
    if (isLocalHost(req) || !isPublicHost(req)) return false;
    const method = req.method ?? 'GET';
    if (Object.hasOwn(SITE_STATIC, pathname)) return false;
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
        body = await readFormBody(req);
      } catch (error) {
        sendText(res, error instanceof RequestError ? error.status : 400, error.message);
        return true;
      }
      if (matchesSecret(new URLSearchParams(body.toString('utf8')).get('password'), password)) {
        res.writeHead(303, { 'cache-control': 'no-store', location: '/', 'referrer-policy': 'no-referrer', 'set-cookie': sessionCookie() }).end();
        return true;
      }
      await sleep(WRONG_PASSWORD_DELAY_MS);
      res.writeHead(401, { 'content-type': HTML_TYPE, 'cache-control': 'no-store' }).end(loginPage(true));
      return true;
    }
    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin !== '' && hostOf(origin) !== req.headers.host) {
      res.writeHead(403).end();
      return true;
    }
    if (matchesSecret(sessionOf(req), sessionToken)) return false;
    res.writeHead(303, { 'cache-control': 'no-store', location: LOGIN_PATH }).end();
    return true;
  }

  // Задания проверок документов требований: очередь в памяти эксперимента, отдельная от заданий ТЗ
  // на живом сервере; ответ разбирается и сразу пишется в файл результатов документа.
  const jobs = new Map();
  const jobQueue = [];
  const jobActive = new Set();
  const JOB_ACTIVE_PHASES = new Set(['queued', 'sent', 'running']);
  let jobSeq = 0;

  const documentOptions = () => ({ dir: documentsDir, resultsDir });

  // Контекст консультанта: состав загруженных документов выбранного объекта
  // (чертежи по разделам и версиям, ТЗ компании) и активный документ требований,
  // чтобы агент видел то же, что интерфейс, и не искал объект с нуля.
  const sameName = (left, right) => typeof left === 'string' && typeof right === 'string'
    && left.trim().toLowerCase() === right.trim().toLowerCase();

  async function fetchUploadsTree() {
    let response;
    try {
      response = await fetch(new URL('/api/uploads', backendUrl), { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(DATA_TIMEOUT_MS) });
    } catch (error) {
      throw new Error(`живой сервер демо ${backendUrl.origin} не отвечает: ${error.message}`);
    }
    if (!response.ok) throw new Error(`живой сервер демо ${backendUrl.origin} ответил ${response.status}`);
    const payload = await response.json().catch(() => null);
    const tree = payload?.tree;
    if (!tree || typeof tree !== 'object') throw new Error('живой сервер демо вернул пустой список загрузок');
    return tree;
  }

  const uploadFileText = (file) => {
    const parts = [];
    const label = file.label ?? file.version ?? '';
    if (label !== '') parts.push(`версия ${label}`);
    if (file.file) parts.push(`файл «${file.file}»`);
    if (Number.isFinite(file.sheets)) parts.push(`${file.sheets} л.`);
    else if (Number.isFinite(file.pages)) parts.push(`${file.pages} стр.`);
    if (file.documentId) parts.push(`documentId ${file.documentId}`);
    if (file.status && file.status !== 'ready') parts.push(`статус ${file.status}`);
    return parts.join(', ');
  };

  function uploadsContextText(tree, { quarter, house }) {
    const lines = [];
    const quarters = Array.isArray(tree.quarters) ? tree.quarters : [];
    const development = quarters.find((item) => sameName(item.name, quarter));
    const houseEntry = development && Array.isArray(development.houses)
      ? development.houses.find((item) => sameName(item.name, house))
      : null;
    if (houseEntry) {
      lines.push(`Объект: квартал «${development.name}», дом «${houseEntry.name}» (developmentId ${development.developmentId ?? houseEntry.developmentId ?? '—'}, houseId ${houseEntry.houseId ?? '—'}).`);
      lines.push('Загруженная проектная документация (разделы и версии):');
      const sections = Array.isArray(houseEntry.sections) ? houseEntry.sections : [];
      const sectionLines = [];
      for (const section of sections) {
        const files = (Array.isArray(section.files) ? section.files : []).map(uploadFileText).filter(Boolean);
        if (files.length) sectionLines.push(`- ${section.code ?? section.name ?? 'раздел'}: ${files.join('; ')}`);
      }
      lines.push(...(sectionLines.length ? sectionLines : ['- (разделы не загружены)']));
    } else {
      lines.push(`Объект: квартал «${quarter}», дом «${house}». В списке загрузок такой объект не найден.`);
    }
    const tzVersions = Array.isArray(tree.tz?.versions) ? tree.tz.versions : [];
    lines.push('Документы ТЗ и брифов компании (загружены в «Чертежи NW»):');
    if (!tzVersions.length) lines.push('- (документы ТЗ не загружены)');
    for (const tz of tzVersions) {
      const text = uploadFileText(tz);
      lines.push(`- ${text || 'документ'}`);
    }
    return lines.join('\n');
  }

  async function consultantContext({ quarter, house, document }) {
    const lines = [];
    try {
      lines.push(uploadsContextText(await fetchUploadsTree(), { quarter, house }));
    } catch (error) {
      lines.push(`Список загруженных документов недоступен: ${error?.message || String(error)}. Используйте инструменты drawing5 и tz, чтобы проверить загруженную документацию.`);
    }
    if (document) {
      try {
        const documents = loadRequirementDocuments(documentOptions());
        const found = documents.find((item) => sameName(item.documentId, document) || sameName(item.id, document));
        if (found) {
          const checks = (Array.isArray(found.chapters) ? found.chapters : [])
            .reduce((sum, chapter) => sum + (Array.isArray(chapter.records) ? chapter.records.length : 0), 0);
          lines.push(`Активный документ требований в интерфейсе: «${found.name ?? found.title ?? found.documentId}» (documentId ${found.documentId}), проверок: ${checks}. Если вопрос относится к нему, учитывай его требования и проверки.`);
        } else {
          lines.push(`Активный документ требований в интерфейсе: documentId ${document} (описание в файлах эксперимента не найдено).`);
        }
      } catch (error) {
        lines.push(`Сведения об активном документе требований недоступны: ${error?.message || String(error)}.`);
      }
    }
    return lines.join('\n');
  }
  const jobView = (job) => ({
    id: job.id, recordId: job.recordId, versionKey: job.versionKey ?? '', versionLabel: job.versionLabel ?? '',
    agentId: job.agentId, agentName: job.agentName, phase: job.phase,
    runId: job.runId, answer: job.answer, reportPath: job.reportPath, reportName: job.reportName,
    error: job.error, recordUpdated: job.recordUpdated, updateNote: job.updateNote,
    at: job.at, startedAt: job.startedAt, doneAt: job.doneAt, quarter: job.quarter, house: job.house,
  });

  // Снимок данных живого демо: страница TZ-structured.html и её штамп сборки. Недоступность сервера
  // превращается в понятный отказ страницы, а не в пустую структуру.
  async function loadStructured() {
    if (cache && Date.now() - cache.fetchedAt < dataTtlMs) return cache;
    let response;
    try {
      response = await fetch(new URL('/', backendUrl), { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(DATA_TIMEOUT_MS) });
    } catch (error) {
      throw new Error(`живой сервер демо ${backendUrl.origin} не отвечает: ${error.message}`);
    }
    if (!response.ok) throw new Error(`живой сервер демо ${backendUrl.origin} ответил ${response.status}`);
    const html = await response.text();
    const data = extractStructuredData(html);
    const stamp = /<meta name="page-built-at" content="([^"]+)">/.exec(html)?.[1] ?? '';
    cache = { data, builtAt: Date.parse(stamp) || 0, fetchedAt: Date.now() };
    return cache;
  }

  // Остановка парсинга одного документа: прямой REST drawing5, чтобы не ждать
  // обновления плагина сайта NW и не трогать остальные загрузки.
  async function uploadParseActionRoute(req, res, pathname) {
    const docMatch = /^\/api\/uploads\/documents\/([^/]+)\/(stop|start)$/.exec(pathname);
    const tzMatch = /^\/api\/uploads\/tz\/documents\/([^/]+)\/versions\/([^/]+)\/(stop|start)$/.exec(pathname);
    if (!docMatch && !tzMatch) return false;
    try {
      if (req.method !== 'POST') throw new RequestError(405, `метод ${req.method} не поддерживается`);
      const id = docMatch ? docMatch[1] : tzMatch[1];
      const tzVersion = tzMatch ? tzMatch[2] : '';
      const action = docMatch ? docMatch[2] : tzMatch[3];
      if (!/^[A-Za-z0-9._-]+$/.test(id)) throw new RequestError(400, 'идентификатор документа не распознан');
      if (tzMatch && !/^v\d+$/i.test(tzVersion)) throw new RequestError(400, 'метка версии — вида v1, v2, …');
      if (!drawing5Token) throw new RequestError(503, 'не задан DRAWING5_API_KEY или DRAWING5_KEY для управления парсингом');
      const root = drawing5Url.replace(/\/+$/, '');
      const suffix = action === 'stop' ? 'cancel' : 'start';
      const target = tzMatch
        ? `${root}/tz/documents/${encodeURIComponent(id)}/versions/${encodeURIComponent(tzVersion)}/${suffix}`
        : `${root}/documents/${encodeURIComponent(id)}/${suffix}`;
      let response;
      try {
        response = await drawing5Fetch(target, {
          method: 'POST',
          headers: { authorization: `Bearer ${drawing5Token}` },
          signal: AbortSignal.timeout(15_000),
        });
      } catch (error) {
        throw new RequestError(502, `drawing5 недоступен: ${error.message}`);
      }
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw new RequestError(response.status >= 400 && response.status < 500 ? response.status : 502,
          body?.error ?? `drawing5 ответил ${response.status}`);
      }
      sendJson(res, 200, {
        document_id: body?.document_id ?? id,
        ...(tzMatch ? { version: body?.version ?? tzVersion } : {}),
        status: body?.status ?? '',
        ...(action === 'stop'
          ? { cancelled: Boolean(body?.cancelled), stopping: Boolean(body?.stopping) }
          : { started: Boolean(body?.started) }),
      });
    } catch (error) {
      sendJson(res, statusOfError(error), { error: error.message });
    }
    return true;
  }

  // Журнал прогонов и удаление прогона или проверки: запросы обслуживаются локальным сервисом
  // до общего прокси и данных живой страницы.
  async function reportRunsRoute(req, res, pathname) {
    const checkMatch = /^\/api\/report-runs\/([^/]+)\/checks\/([^/]+)$/.exec(pathname);
    const runMatch = /^\/api\/report-runs\/([^/]+)$/.exec(pathname);
    const isCollection = pathname === '/api/report-runs';
    if (!isCollection && !pathname.startsWith('/api/report-runs/')) return false;
    try {
      // Журнал и удаление не проксируются: любой путь под /api/report-runs, не совпавший
      // с каноническими маршрутами, отклоняется локально.
      if (!isCollection && !runMatch && !checkMatch) throw new RequestError(400, 'некорректный путь журнала прогонов');
      const method = req.method ?? 'GET';
      if (isCollection) {
        if (method !== 'GET' && method !== 'HEAD') throw new RequestError(405, `метод ${method} не поддерживается`);
        sendJson(res, 200, { runs: await reportRuns.listRuns() });
      } else {
        if (method !== 'DELETE') throw new RequestError(405, `метод ${method} не поддерживается`);
        const result = checkMatch
          ? await reportRuns.deleteCheck(checkMatch[1], checkMatch[2])
          : await reportRuns.deleteRun(runMatch[1]);
        sendJson(res, 200, result);
      }
    } catch (error) {
      sendJson(res, statusOfError(error), { error: error.message, ...(error.recoveryPath ? { recoveryPath: error.recoveryPath } : {}) });
    }
    return true;
  }

  async function experimentDataRoute(req, res, pathname) {
    if (pathname !== '/api/experiment-data') return false;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'метод не поддерживается: данные читаются GET' });
      return true;
    }
    try {
      const snapshot = await loadStructured();
      const documents = loadRequirementDocuments(documentOptions());
      sendJson(res, 200, { data: snapshot.data, documents, builtAt: snapshot.builtAt, backend: backendUrl.origin });
    } catch (error) {
      sendJson(res, 502, { error: error.message });
    }
    return true;
  }

  // Запрос к сайту NW: старт и опрос прогона проверки документа требований идут в его API напрямую,
  // потому что живой реестр ТЗ эти проверки не знает.
  async function nwRequest(path, { method = 'GET', body, timeoutMs = NW_TIMEOUT_MS } = {}) {
    let response;
    try {
      response = await fetch(new URL(path, nwBase), {
        method,
        headers: body === undefined ? { accept: 'application/json' } : { accept: 'application/json', 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const cause = error instanceof Error && error.name === 'TimeoutError'
        ? 'сайт NW не ответил вовремя'
        : (error instanceof Error ? error.message : String(error));
      throw new Error(`сайт NW ${nwBase.origin} не отвечает: ${cause}`);
    }
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.error ?? `сайт NW ${nwBase.origin} ответил ${response.status}`);
    return payload;
  }

  // Насос очереди проверок документов: занимает свободные слоты ожидающими заданиями.
  function pumpJobs() {
    while (jobActive.size < jobSlots && jobQueue.length) {
      const job = jobs.get(jobQueue.shift());
      if (job && job.phase === 'queued') void startJob(job).catch((error) => finishJob(job, 'failed', { error: error?.message ?? String(error) }));
    }
  }

  // Терминальная фаза задания документа: ответ разбирается как у проверок ТЗ (итог-блок или
  // запасной разбор), результат пишется в файл документа, затем освобождается слот очереди.
  function finishJob(job, phase, fields = {}) {
    Object.assign(job, fields);
    job.phase = phase;
    job.doneAt = Date.now();
    jobActive.delete(job.id);
    for (const [id, jobEntry] of jobs) {
      if (jobs.size <= JOB_HISTORY) break;
      if (jobEntry.doneAt) jobs.delete(id);
    }
    if (phase === 'done') {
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
        const found = findRequirementRecord(job.recordId, documentOptions());
        if (!found) {
          job.recordUpdated = false;
          job.updateNote = 'проверка не найдена в документах требований';
        } else if (parsed === null) {
          job.recordUpdated = false;
          job.updateNote = parseError.message;
        } else {
          const result = {
            id: job.recordId, verdict: parsed.verdict, fact: parsed.fact,
            evidence: parsed.evidence || job.reportName || 'См. ответ агента',
            note: parsed.note, jobId: job.runId || job.id, checkedAt: new Date(job.doneAt).toISOString(),
            answer: parsed.answer, crops: [], house: job.house,
          };
          if (job.versionKey) {
            result.versionKey = job.versionKey;
            if (job.versionLabel) result.versionLabel = job.versionLabel;
          }
          if (job.reportPath) {
            result.reportPath = job.reportPath;
            result.reportName = job.reportName || 'отчёт.pdf';
          }
          saveRequirementDocumentResult({ dir: documentsDir, resultsDir, documentId: found.document.documentId, result });
          job.recordUpdated = true;
          job.updateNote = fallback ? 'итог-блок не пришёл — поля собраны из ответа' : '';
        }
      } catch (error) {
        job.recordUpdated = false;
        job.updateNote = error.message;
      }
    }
    pumpJobs();
  }

  // Запуск задания документа на сайте NW: без повтора, чтобы не создать второй прогон.
  async function startJob(job) {
    job.phase = 'sent';
    job.startedAt = Date.now();
    jobActive.add(job.id);
    let payload;
    try {
      payload = await nwRequest('/plugins/checks/api/start', {
        method: 'POST',
        body: {
          agents: [{ id: job.agentId }],
          task: `${job.task}\n\n${RESULT_INSTRUCTION}`,
          quarter: job.quarter, house: job.house,
        },
      });
    } catch (error) {
      finishJob(job, 'failed', { error: error.message });
      return;
    }
    const runId = payload?.run?.id;
    if (typeof runId !== 'string' || !runId) {
      finishJob(job, 'failed', { error: `сайт NW ${nwBase.origin} ответил без идентификатора прогона` });
      return;
    }
    job.runId = runId;
    void pollJob(job).catch((error) => finishJob(job, 'failed', { error: error?.message ?? String(error) }));
  }

  // Опрос прогона до терминальной фазы шага; сбой чтения фазу не меняет, следующий такт повторит.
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
        response = await fetch(new URL(`/plugins/checks/api/run?id=${encodeURIComponent(job.runId)}`, nwBase), {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(NW_TIMEOUT_MS),
        });
      } catch {
        continue;
      }
      const body = await response.json().catch(() => null);
      const step = body?.run?.steps?.[0];
      if (!response.ok || !step) {
        finishJob(job, 'failed', { error: body?.error ?? `опрос прогона не удался: сайт NW ответил ${response.status}` });
        return;
      }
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

  // Задачи агенту проверок документов требований: типовая задача и сохранение текста в файл документа.
  async function documentTasksRoute(req, res, pathname) {
    if (pathname !== DOCUMENT_TASKS_API && !pathname.startsWith(`${DOCUMENT_TASKS_API}/`)) return false;
    try {
      const method = req.method ?? 'GET';
      if (pathname.startsWith(`${DOCUMENT_TASKS_API}/typical/`)) {
        if (method !== 'GET' && method !== 'HEAD') throw new RequestError(405, `метод ${method} не поддерживается`);
        const recordId = decodeURIComponent(pathname.slice(`${DOCUMENT_TASKS_API}/typical/`.length));
        const found = findRequirementRecord(recordId, documentOptions());
        if (!found) throw new RequestError(404, `проверки ${recordId} нет в документах требований`);
        sendJson(res, 200, { text: typicalTask(found.record) });
      } else {
        if (method !== 'PUT') throw new RequestError(405, `метод ${method} не поддерживается`);
        const recordId = decodeURIComponent(pathname.slice(DOCUMENT_TASKS_API.length + 1));
        if (!recordId) throw new RequestError(400, 'не указан идентификатор проверки');
        const body = await readJsonBody(req);
        if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new RequestError(400, 'ожидается JSON с полями text и version');
        if (typeof body.text !== 'string' || typeof body.version !== 'string' || !body.version) throw new RequestError(400, 'поля text и version должны быть строками');
        const result = updateRequirementDocumentTask({ ...documentOptions(), recordId, text: body.text, version: body.version });
        sendJson(res, 200, result);
      }
    } catch (error) {
      sendJson(res, statusOfError(error), { error: error.message });
    }
    return true;
  }

  // Задания проверок документов требований: создание, список и отмена ждущих.
  async function experimentJobsRoute(req, res, pathname) {
    if (pathname !== EXPERIMENT_JOBS_API && pathname !== EXPERIMENT_CANCEL_API) return false;
    try {
      const method = req.method ?? 'GET';
      if (pathname === EXPERIMENT_CANCEL_API) {
        if (method !== 'POST') throw new RequestError(405, `метод ${method} не поддерживается`);
        const body = await readJsonBody(req);
        const ids = body?.jobs;
        if (!Array.isArray(ids) || ids.length < 1 || ids.length > 500
          || ids.some((id) => typeof id !== 'string' || id.trim() === '' || id.length > 64)) {
          throw new RequestError(400, 'поле «jobs» — массив из 1…500 идентификаторов заданий');
        }
        const unknown = ids.find((id) => !jobs.has(id));
        if (unknown) throw new RequestError(404, `задание ${unknown} не найдено — сервер, возможно, перезапускался; обновите страницу`);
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
        if (body === null || typeof body !== 'object' || Array.isArray(body)) {
          throw new RequestError(400, 'ожидается JSON с полями recordId, agentId, task, quarter, house');
        }
        const field = (name, limit) => {
          if (typeof body[name] !== 'string' || body[name].trim() === '' || body[name].length > limit) {
            throw new RequestError(400, `поле «${name}» — непустая строка до ${limit} знаков`);
          }
          return body[name];
        };
        const optionalField = (name, limit) => {
          if (body[name] === undefined || body[name] === null || body[name] === '') return '';
          return field(name, limit);
        };
        const recordId = field('recordId', 64);
        const versionKey = optionalField('versionKey', 128);
        const versionLabel = optionalField('versionLabel', 64);
        const found = findRequirementRecord(recordId, documentOptions());
        if (!found) throw new RequestError(404, `проверки ${recordId} нет в документах требований`);
        for (const job of jobs.values()) {
          if (job.recordId === recordId && (job.versionKey ?? '') === versionKey && JOB_ACTIVE_PHASES.has(job.phase)) {
            throw new RequestError(409, `запись ${recordId}${versionKey ? ` версии ${versionKey}` : ''} уже проверяется — дождитесь ответа`);
          }
        }
        const job = {
          id: `job-${jobSeq += 1}`, recordId, versionKey, versionLabel, custom: false, agentId: field('agentId', 128), agentName: '',
          task: field('task', 8192), quarter: field('quarter', 128), house: field('house', 128),
          phase: 'queued', runId: '', answer: '', reportPath: '', reportName: '', error: '',
          recordUpdated: false, updateNote: '', at: Date.now(), startedAt: 0, doneAt: 0,
        };
        jobs.set(job.id, job);
        jobQueue.push(job.id);
        pumpJobs();
        sendJson(res, 201, { job: jobView(job) });
      } else {
        throw new RequestError(405, `метод ${method} не поддерживается`);
      }
    } catch (error) {
      sendJson(res, statusOfError(error), { error: error.message });
    }
    return true;
  }

  // Системная проверка актуальности норм: список загруженных PDF дома/ТЗ и статусы, запуск проверки.
  async function standardsRoute(req, res, pathname, search) {
    if (pathname !== STANDARDS_STATE_API && pathname !== STANDARDS_RUN_API) return false;
    try {
      const method = req.method ?? 'GET';
      if (pathname === STANDARDS_STATE_API) {
        if (method !== 'GET' && method !== 'HEAD') throw new RequestError(405, `метод ${method} не поддерживается`);
        const params = new URLSearchParams(search);
        const quarter = params.get('quarter') ?? '';
        const house = params.get('house') ?? '';
        if (!quarter.trim() || !house.trim() || quarter.length > 128 || house.length > 128) {
          throw new RequestError(400, 'нужны параметры quarter и house — строки до 128 знаков');
        }
        sendJson(res, 200, await standards.stateFor(quarter, house));
      } else {
        if (method !== 'POST') throw new RequestError(405, `метод ${method} не поддерживается`);
        const body = await readJsonBody(req);
        if (body === null || typeof body !== 'object' || Array.isArray(body)) {
          throw new RequestError(400, 'ожидается JSON с полями quarter, house и documents');
        }
        const field = (name, limit) => {
          if (typeof body[name] !== 'string' || body[name].trim() === '' || body[name].length > limit) {
            throw new RequestError(400, `поле «${name}» — непустая строка до ${limit} знаков`);
          }
          return body[name];
        };
        const quarter = field('quarter', 128);
        const house = field('house', 128);
        const docs = body.documents;
        if (!Array.isArray(docs) || docs.length < 1 || docs.length > 64
          || docs.some((item) => typeof item !== 'string' || item.trim() === '' || item.length > 256)) {
          throw new RequestError(400, 'поле «documents» — массив из 1…64 ключей документов');
        }
        const jobs = await standards.startJobs({ quarter, house, keys: docs.map((item) => item.trim()) });
        sendJson(res, 201, { jobs });
      }
    } catch (error) {
      sendJson(res, statusOfError(error), { error: error.message });
    }
    return true;
  }

  // Прокси к живому демо: запрос уходит на 127.0.0.1:8766 с его именем хоста, поэтому проверки
  // Origin/Host сервера демо проходят как для петли; ответ возвращается с кодом и заголовками.
  function proxyToBackend(req, res) {
    const headers = {};
    for (const name of REQUEST_HEADERS) {
      if (typeof req.headers[name] === 'string') headers[name] = req.headers[name];
    }
    const upstream = requestBackend({
      protocol: backendUrl.protocol,
      hostname: backendUrl.hostname,
      port: backendUrl.port || (backendUrl.protocol === 'https:' ? 443 : 80),
      method: req.method,
      path: req.url,
      headers,
    }, (answer) => {
      const responseHeaders = {};
      for (const name of RESPONSE_HEADERS) {
        if (typeof answer.headers[name] === 'string') responseHeaders[name] = answer.headers[name];
      }
      res.writeHead(answer.statusCode ?? 502, responseHeaders);
      answer.pipe(res);
    });
    upstream.setTimeout(PROXY_TIMEOUT_MS, () => upstream.destroy(new Error('таймаут ответа живого демо')));
    upstream.on('error', (error) => {
      if (!res.headersSent) sendJson(res, 502, { error: `Живой сервер демо ${backendUrl.origin} не отвечает: ${error.message}` });
      else res.end();
    });
    req.on('aborted', () => upstream.destroy());
    req.pipe(upstream);
  }

  // Размеченный PDF: оригинал документации с выделениями и комментариями всех проверок выбранного
  // прогона (?package=<идентификатор прогона>) или одной проверки (?record=<ID записи> либо
  // ?run=<прогон>&check=<ID проверки>). ?inline=1 отдаёт файл для просмотра в окне.
  async function annotatedPdfRoute(req, res, pathname, search) {
    if (pathname !== ANNOTATED_API) return false;
    try {
      const method = req.method ?? 'GET';
      if (method !== 'GET' && method !== 'HEAD') throw new RequestError(405, `метод ${method} не поддерживается`);
      const params = new URLSearchParams(search);
      const recordId = (params.get('record') ?? '').trim();
      const run = (params.get('run') ?? '').trim();
      const checkId = (params.get('check') ?? '').trim();
      const packageRun = (params.get('package') ?? '').trim();
      const inline = params.get('inline') === '1';
      if (!packageRun && !recordId && !(run && checkId)) {
        throw new RequestError(400, 'нужен параметр package, record или пара run и check');
      }
      const pdf = packageRun
        ? await annotatedPdf({ packageRun })
        : await annotatedPdf({ recordId, run, checkId });
      res.writeHead(200, {
        'content-type': 'application/pdf',
        'content-length': pdf.size,
        'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="annotated.pdf"; filename*=UTF-8''${encodeURIComponent(pdf.filename)}`,
        'cache-control': 'no-store',
      });
      if (method === 'HEAD') {
        res.end();
      } else {
        await pipeline(createReadStream(pdf.path), res);
      }
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
        return true;
      }
      if (statusOfError(error) === 500) console.error('[сервер] размеченный PDF:', error);
      sendJson(res, statusOfError(error), { error: error.message });
    }
    return true;
  }

  async function staticRoute(req, res, pathname, search) {
    if (!['GET', 'HEAD'].includes(req.method ?? 'GET')) {
      sendText(res, 405, 'метод не поддерживается');
      return;
    }
    const legacy = LEGACY_PAGES[pathname];
    if (legacy) {
      res.writeHead(303, { 'cache-control': 'no-store', location: `${legacy}${search}`, 'referrer-policy': 'no-referrer' }).end();
      return;
    }
    const asset = ASSISTANT_STATIC[pathname] ?? SITE_STATIC[pathname];
    const name = STATIC_PAGES[pathname] ?? asset?.file;
    if (!name) {
      sendText(res, 404, 'Не найдено');
      return;
    }
    const file = resolve(root, name);
    if (file !== root && !file.startsWith(root + sep)) {
      sendText(res, 403, 'Запрещено');
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': asset?.type ?? TYPES['.html'], 'cache-control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      sendText(res, 404, 'Не найдено');
    }
  }

  return createServer(async (req, res) => {
    let pathname;
    let search = '';
    try {
      const parsed = new URL(req.url, 'http://127.0.0.1');
      pathname = decodeURIComponent(parsed.pathname);
      search = parsed.search;
    } catch (error) {
      sendText(res, 400, `путь запроса не разбирается: ${error.message}`);
      return;
    }
    try {
      if (!isLocalHost(req) && !isPublicHost(req)) {
        sendText(res, 403, 'запрос под чужим именем хоста запрещён');
        return;
      }
      if (await gate(req, res, pathname)) return;
      if (await uploadParseActionRoute(req, res, pathname)) return;
      if (await reportRunsRoute(req, res, pathname)) return;
      if (await experimentDataRoute(req, res, pathname)) return;
      if (await documentTasksRoute(req, res, pathname)) return;
      if (await experimentJobsRoute(req, res, pathname)) return;
      if (await standardsRoute(req, res, pathname, search)) return;
      if (await assistantRoute(req, res, pathname, search)) return;
      if (await annotatedPdfRoute(req, res, pathname, search)) return;
      if (pathname.startsWith(PROXY_API_PREFIX)) {
        proxyToBackend(req, res);
        return;
      }
      if (pathname.startsWith(PROXY_RUNS_PREFIX)) {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendText(res, 405, 'метод не поддерживается');
          return;
        }
        proxyToBackend(req, res);
        return;
      }
      await staticRoute(req, res, pathname, search);
    } catch (error) {
      // Ошибка одного запроса не должна ронять сервер: отвечаем 500 и пишем причину в лог.
      console.error(`[сервер] ошибка обработки ${req.method ?? 'GET'} ${req.url ?? ''}:`, error);
      if (!res.headersSent) sendJson(res, 500, { error: `внутренняя ошибка сервера: ${error?.message ?? String(error)}` });
      else res.destroy();
    }
  });
}

const isMain = process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isMain) {
  try {
    process.loadEnvFile(resolve(SITE_DIR, '..', '..', '.env'));
  } catch (error) {
    // .env необязателен — настройки читаются из окружения.
    void error;
  }
  process.on('unhandledRejection', (reason) => {
    console.error('[сервер] необработанный отказ промиса:', reason);
  });
  const port = Number(process.env.TZ_EXPERIMENT_PORT ?? process.env.EXPERIMENT_PORT ?? DEFAULT_PORT);
  const backend = process.env.TZ_DEMO_BACKEND ?? DEFAULT_BACKEND;
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    console.error(`TZ_EXPERIMENT_PORT должен быть целым числом 1…65535, получено «${process.env.TZ_EXPERIMENT_PORT}»`);
    process.exit(1);
  }
  const server = createExperimentServer({ backend });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Экспериментальный интерфейс проверок ТЗ: http://127.0.0.1:${port}/`);
    console.log(`Данные и API — от живого демо: ${new URL(backend).origin}; документы требований — ${DOCUMENTS_DIR}`);
    const standardsUrl = process.env.TZ_STANDARDS_URL ?? process.env.STANDARDS_BASE_URL ?? DEFAULT_STANDARDS_URL;
    const hasKey = Boolean((process.env.TZ_STANDARDS_API_KEY ?? process.env.STANDARDS_API_KEY ?? '').trim());
    console.log(`Проверка актуальности норм: ${standardsUrl}; ключ ${hasKey ? 'задан' : 'не задан (TZ_STANDARDS_API_KEY)'}`);
    const assistantDoc6 = process.env.TZ_ASSISTANT_DOC6_URL ?? DEFAULT_DOC6_URL;
    const assistantKey = Boolean((process.env.DOCEXP_CHAT_KEY ?? '').trim());
    const assistantAgent = process.env.TZ_ASSISTANT_DOC_AGENT ?? DEFAULT_DOC_AGENT;
    console.log(`Ассистент: DOC6 ${assistantDoc6}; ключ ${assistantKey ? 'задан' : 'не задан (гостевой доступ)'}; агент ${assistantAgent}`);
    console.log('Остановка — Ctrl+C.');
  });
  server.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE' ? `Порт ${port} занят — задайте другой TZ_EXPERIMENT_PORT` : error.message);
    process.exit(1);
  });
}
