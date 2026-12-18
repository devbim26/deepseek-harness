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

const DEFAULT_PORT = 8770;
const DEFAULT_BACKEND = 'http://127.0.0.1:8766';
const SITE_DIR = dirname(fileURLToPath(import.meta.url));
const STATIC_PAGES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/reports.html': 'reports.html',
  '/uploads.html': 'uploads.html',
};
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
 * Создаёт экспериментальный сервер страниц проверок ТЗ.
 * @param {object} [options] Настройки сервера (порт не входит, его задаёт listen).
 * @param {string} [options.siteDir] Папка со страницами эксперимента.
 * @param {string} [options.backend] Адрес живого демо TZ control 2.
 * @param {number} [options.dataTtlMs] Сколько миллисекунд кэшировать данные живой страницы.
 * @returns {import('node:http').Server} HTTP-сервер, готовый к listen.
 */
export function createExperimentServer({ siteDir = SITE_DIR, backend = DEFAULT_BACKEND, dataTtlMs = DATA_TTL_MS } = {}) {
  const backendUrl = new URL(backend);
  if (!/^https?:$/.test(backendUrl.protocol)) throw new Error(`адрес живого демо должен быть http(s): ${backend}`);
  const root = resolve(siteDir);
  const requestBackend = backendUrl.protocol === 'https:' ? httpsRequest : httpRequest;
  let cache = null;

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
      sendJson(res, 200, { data: snapshot.data, builtAt: snapshot.builtAt, backend: backendUrl.origin });
    } catch (error) {
      sendJson(res, 502, { error: error.message });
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
    console.log(`Данные и API — от живого демо: ${new URL(backend).origin}`);
    console.log('Остановка — Ctrl+C.');
  });
  server.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE' ? `Порт ${port} занят — задайте другой TZ_EXPERIMENT_PORT` : error.message);
    process.exit(1);
  });
}
