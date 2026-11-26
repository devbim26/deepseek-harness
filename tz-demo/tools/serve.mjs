#!/usr/bin/env node
// Локальный предпросмотр демо: раздаёт папку tz-demo по http://127.0.0.1:<порт>/, корень — собранная страница.
// Использование: node tz-demo/tools/serve.mjs (порт можно задать в PORT).
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { ROOT } from './lib.mjs';

const PORT = Number(process.env.PORT ?? 8765);
const DEMO = resolve(ROOT, 'tz-demo');
const INDEX = resolve(DEMO, 'NW-ТЗ-автопроверка.html');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

createServer(async (req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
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
}).listen(PORT, '127.0.0.1', () => console.log(`Демо открыто для предпросмотра: http://127.0.0.1:${PORT}/`));
