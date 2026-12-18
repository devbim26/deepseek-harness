#!/usr/bin/env node
// Надзор демо TZ control: TZ.bat запускает этот модуль вместо самого сервера. Надзорник поднимает
// serve.mjs, открывает браузер, когда сервер уже отвечает, а когда тот завершается с файлом
// перезапуска (кнопка «Перезапустить демо» на странице — POST /api/restart), пересобирает страницу
// build.mjs, перезапускает туннель tz-control2 и поднимает сервер снова — окно TZ.bat остаётся тем же.
// Второй запуск при уже работающем демо ничего у него не отбирает: окно сообщает о дубле и
// закрывается само. Без файла перезапуска любое завершение сервера останавливает надзор.
// Туннель: общий tunnel.mjs (в корне репозитория) гасит лишние коннекторы tz-control2, ждёт
// готовности сервера и стартует скрытый фоновый cloudflared — при старте и перезапусках.
// Использование: node tz-demo/tools/supervise.mjs (порт и пароль — переменные PORT и TZ_DEMO_PASSWORD,
// как у serve.mjs; TZ.bat их задаёт).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createConnection } from 'node:net';
import { ROOT } from './lib.mjs';

const DEMO = resolve(ROOT, 'tz-demo');
const SERVE = join(DEMO, 'tools', 'serve.mjs');
const BUILD = join(DEMO, 'tools', 'build.mjs');
const RESTART_FLAG = join(DEMO, 'data', 'restart.flag');
// Общий помощник туннелей машины; правила — в заголовке tunnel.mjs.
const TUNNEL_SCRIPT = join(ROOT, 'tunnel.mjs');
const PUBLIC_HOST = 'tz-control2.dev-bim.com';
const NODE = process.execPath;
const PORT = Number(process.env.PORT ?? 8766);
const DEMO_URL = `http://127.0.0.1:${PORT}/`;

// Опрос готовности сервера и срок ожидания страницы: браузер открывается, когда сервер уже отвечает.
const READY_POLL_MS = 250;
const READY_TIMEOUT_MS = 20_000;
// Сколько миллисекунд окно-дубликат показывает подсказку до самозакрытия.
const DUPLICATE_HOLD_MS = 5000;

const sleep = (ms) => new Promise((resolvePromise) => { setTimeout(resolvePromise, ms); });

// Порт слушает работающее демо: true, когда соединение удаётся.
const connect = () => new Promise((resolveConnect) => {
  const probe = createConnection({ host: '127.0.0.1', port: PORT });
  probe.on('connect', () => { probe.destroy(); resolveConnect(true); });
  probe.on('error', () => resolveConnect(false));
});

// Браузер со страницей демо: отказ открытия не останавливает надзор — страница доступна и по ссылке.
function openBrowser() {
  const browser = spawn('cmd', ['/c', 'start', '', DEMO_URL], { detached: true, stdio: 'ignore', windowsHide: true });
  browser.on('error', () => console.error(`Браузер не открылся — зайдите на ${DEMO_URL} вручную.`));
  browser.unref();
}

// Перезапуск туннеля: скрытый фоновый запуск общего tunnel.mjs. Он сам гасит старые
// коннекторы tz-control2 и ждёт готовности сервера — публичный адрес не отдаёт 502, пока
// демо грузится; сообщение здесь, потому что сам фоновый процесс молчит.
function restartTunnel() {
  console.log('Перезапускаю туннель tz-control2 — поднимется, когда сервер демо будет готов.');
  const tunnel = spawn(NODE, [TUNNEL_SCRIPT, 'run', 'tz-control2', '--force'], {
    detached: true, stdio: 'ignore', windowsHide: true,
  });
  tunnel.on('error', (error) => console.error(`Туннель не запущен (${error.message}) — публичный адрес молчит, локальный работает.`));
  tunnel.unref();
}

// Один подъём сервера: браузер открывается после готовности, без гонки «браузер раньше сервера».
async function runServerOnce(openPage) {
  if (openPage) console.log('Поднимаю сервер демо…');
  const server = spawn(NODE, [SERVE], { stdio: 'inherit' });
  const exited = new Promise((resolveExit) => { server.on('exit', (code) => resolveExit(code)); });
  const deadline = Date.now() + READY_TIMEOUT_MS;
  let ready = false;
  while (Date.now() < deadline) {
    await sleep(READY_POLL_MS);
    if (await connect()) { ready = true; break; }
  }
  if (ready) {
    console.log(`Сервер демо работает — это окно не закрывайте; остановка — закрыть окно или Ctrl+C. Публичный адрес: https://${PUBLIC_HOST}/`);
    if (openPage) openBrowser();
  } else {
    console.log(`Сервер не поднялся за ${Math.round(READY_TIMEOUT_MS / 1000)} с — причина выше; закройте окно и запустите TZ.bat снова.`);
  }
  return exited;
}

// Устаревший файл перезапуска не должен перезапускать демо ещё раз.
rmSync(RESTART_FLAG, { force: true });
if (await connect()) {
  console.log(`Порт ${PORT} уже занят — демо запущено в другом окне и работает (${DEMO_URL}). Это окно закроется само.`);
  await sleep(DUPLICATE_HOLD_MS);
  process.exit(0);
}
restartTunnel();

let firstRun = true;
for (;;) {
  // Hidden watchdog restarts set TZ_DEMO_NO_BROWSER so a reboot does not pop a browser window.
  const code = await runServerOnce(firstRun && process.env.TZ_DEMO_NO_BROWSER !== '1');
  firstRun = false;
  if (!existsSync(RESTART_FLAG)) {
    if (code !== 0) console.log(`Сервер завершился с кодом ${code} — причина выше; частая — порт занят демо в другом окне.`);
    process.exit(code ?? 1);
  }
  rmSync(RESTART_FLAG, { force: true });
  console.log('Перезапуск демо по кнопке: пересобираю страницу — node tz-demo/tools/build.mjs');
  const build = spawnSync(NODE, [BUILD], { stdio: 'inherit' });
  if (build.status !== 0) {
    console.error('Сборка не удалась.');
    process.exit(1);
  }
  restartTunnel();
}
