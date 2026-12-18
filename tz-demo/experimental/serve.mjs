#!/usr/bin/env node
// Экспериментальный сервер нового интерфейса проверок ТЗ: раздаёт страницы из tz-demo/experimental
// на 127.0.0.1:8770 (порт меняется TZ_EXPERIMENT_PORT), данные берёт из живого демо TZ control 2
// (http://127.0.0.1:8766, меняется TZ_DEMO_BACKEND), а его API проксирует на тот же живой сервер.
// Данные страницы читаются из собранной TZ-structured.html живого демо: структура, счётчики и результаты
// те же, что на 8766, без копирования файлов данных в эксперимент.
// Использование: node tz-demo/experimental/serve.mjs
import { createServer, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { readFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  DOCUMENTS_DIR,
  findRequirementRecord,
  loadRequirementDocuments,
  saveRequirementDocumentResult,
  updateRequirementDocumentTask,
} from './requirement-documents.mjs';
import { typicalTask } from '../tools/agent-tasks.mjs';
import { RESULT_INSTRUCTION, fallbackResultFromAnswer, resultFromAnswer } from '../tools/structured-update.mjs';

const DEFAULT_PORT = 8770;
const DEFAULT_BACKEND = 'http://127.0.0.1:8766';
const DEFAULT_NW_URL = process.env.TZ_DEMO_NW_URL ?? 'http://127.0.0.1:3081';
const SITE_DIR = dirname(fileURLToPath(import.meta.url));
const STATIC_PAGES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/reports.html': 'reports.html',
  '/uploads.html': 'uploads.html',
};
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
  if (error?.code === 'NOT_FOUND') return 404;
  if (error?.code === 'CONFLICT') return 409;
  if (error?.code === 'INVALID') return 400;
  return 500;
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
 * @returns {import('node:http').Server} HTTP-сервер, готовый к listen.
 */
export function createExperimentServer({
  siteDir = SITE_DIR,
  backend = DEFAULT_BACKEND,
  dataTtlMs = DATA_TTL_MS,
  documentsDir = DOCUMENTS_DIR,
  resultsDir = resolve(documentsDir, 'results'),
  nwUrl = DEFAULT_NW_URL,
  jobSlots = JOB_SLOTS,
  jobPollMs = JOB_POLL_MS,
  jobTimeoutMs = JOB_TIMEOUT_MS,
} = {}) {
  const backendUrl = new URL(backend);
  if (!/^https?:$/.test(backendUrl.protocol)) throw new Error(`адрес живого демо должен быть http(s): ${backend}`);
  const nwBase = new URL(nwUrl);
  if (!/^https?:$/.test(nwBase.protocol)) throw new Error(`адрес сайта NW должен быть http(s): ${nwUrl}`);
  if (!Number.isInteger(jobSlots) || jobSlots < 1) throw new Error('jobSlots должен быть положительным целым');
  const root = resolve(siteDir);
  const requestBackend = backendUrl.protocol === 'https:' ? httpsRequest : httpRequest;
  let cache = null;

  // Задания проверок документов требований: очередь в памяти эксперимента, отдельная от заданий ТЗ
  // на живом сервере; ответ разбирается и сразу пишется в файл результатов документа.
  const jobs = new Map();
  const jobQueue = [];
  const jobActive = new Set();
  const JOB_ACTIVE_PHASES = new Set(['queued', 'sent', 'running']);
  let jobSeq = 0;

  const documentOptions = () => ({ dir: documentsDir, resultsDir });
  const jobView = (job) => ({
    id: job.id, recordId: job.recordId, agentId: job.agentId, agentName: job.agentName, phase: job.phase,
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
      if (job && job.phase === 'queued') void startJob(job);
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
          if (job.reportPath) {
            result.reportPath = job.reportPath;
            result.reportName = job.reportName;
          }
          saveRequirementDocumentResult({ resultsDir, documentId: found.document.documentId, result });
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
    void pollJob(job);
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
        const recordId = field('recordId', 64);
        const found = findRequirementRecord(recordId, documentOptions());
        if (!found) throw new RequestError(404, `проверки ${recordId} нет в документах требований`);
        for (const job of jobs.values()) {
          if (job.recordId === recordId && JOB_ACTIVE_PHASES.has(job.phase)) {
            throw new RequestError(409, `запись ${recordId} уже проверяется — дождитесь ответа`);
          }
        }
        const job = {
          id: `job-${jobSeq += 1}`, recordId, custom: false, agentId: field('agentId', 128), agentName: '',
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

  async function staticRoute(req, res, pathname) {
    if (!['GET', 'HEAD'].includes(req.method ?? 'GET')) {
      sendText(res, 405, 'метод не поддерживается');
      return;
    }
    if (pathname === '/favicon.ico') {
      res.writeHead(204).end();
      return;
    }
    const name = STATIC_PAGES[pathname];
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
      res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      sendText(res, 404, 'Не найдено');
    }
  }

  return createServer(async (req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    } catch (error) {
      sendText(res, 400, `путь запроса не разбирается: ${error.message}`);
      return;
    }
    if (await experimentDataRoute(req, res, pathname)) return;
    if (await documentTasksRoute(req, res, pathname)) return;
    if (await experimentJobsRoute(req, res, pathname)) return;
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
    await staticRoute(req, res, pathname);
  });
}

const isMain = process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isMain) {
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
    console.log('Остановка — Ctrl+C.');
  });
  server.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE' ? `Порт ${port} занят — задайте другой TZ_EXPERIMENT_PORT` : error.message);
    process.exit(1);
  });
}
