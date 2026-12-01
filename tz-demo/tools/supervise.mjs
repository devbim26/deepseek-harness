#!/usr/bin/env node
// Надзор демо TZ control: TZ.bat запускает этот модуль вместо самого сервера. Надзорник поднимает
// serve.mjs, открывает браузер, когда сервер уже отвечает, а когда тот завершается с файлом
// перезапуска (кнопка «Перезапустить демо» на странице — POST /api/restart), пересобирает страницу
// build.mjs, перезапускает туннель nw-tz и поднимает сервер снова — окно TZ.bat остаётся тем же.
// Второй запуск при уже работающем демо ничего у него не отбирает: окно сообщает о дубле и
// закрывается само. Без файла перезапуска любое завершение сервера останавливает надзор.
// Туннель: лишние коннекторы nw-tz гасятся (у одного имени туннеля — один активный коннектор), новый
// стартует скрытым фоновым процессом из каталога %USERPROFILE%\.cloudflared.
// Использование: node tz-demo/tools/supervise.mjs (порт и пароль — переменные PORT и TZ_DEMO_PASSWORD,
// как у serve.mjs; TZ.bat их задаёт).
import { spawn, spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createConnection } from 'node:net';
import { ROOT } from './lib.mjs';

const DEMO = resolve(ROOT, 'tz-demo');
const SERVE = join(DEMO, 'tools', 'serve.mjs');
const BUILD = join(DEMO, 'tools', 'build.mjs');
const RESTART_FLAG = join(DEMO, 'data', 'restart.flag');
const CLOUDFLARED_DIR = join(homedir(), '.cloudflared');
const PUBLIC_HOST = 'nw-tz.dev-bim.com';
const NODE = process.execPath;
const PORT = Number(process.env.PORT ?? 8765);
const DEMO_URL = `http://127.0.0.1:${PORT}/`;

// Пауза перед стартом туннеля: остановленному коннектору Cloudflare нужно время отпустить имя туннеля.
const TUNNEL_RESTART_DELAY_MS = 1500;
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

// Гасит уже работающие коннекторы nw-tz — тот же отбор, что и run-tunnel-nw-tz.bat.
function stopTunnelConnectors() {
  spawnSync('powershell', ['-NoProfile', '-Command',
    "Get-CimInstance Win32_Process -Filter \"Name='cloudflared.exe'\" | Where-Object { $_.CommandLine -match 'config-nw-tz' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"],
  { stdio: 'ignore' });
}

// Перезапуск туннеля: скрытый фоновый cloudflared с тем же конфигом, что и run-tunnel-nw-tz.bat.
// Сообщение до остановки старых коннекторов: Powershell-опрос процессов занимает секунды, и без
// строки окно выглядит зависшим.
function restartTunnel() {
  console.log('Перезапускаю туннель nw-tz — это занимает несколько секунд…');
  stopTunnelConnectors();
  spawnSync(NODE, ['-e', `setTimeout(() => {}, ${TUNNEL_RESTART_DELAY_MS})`], { stdio: 'ignore' });
  const tunnel = spawn('cloudflared.exe', ['tunnel', '--config', 'config-nw-tz.yml', 'run', 'nw-tz'], {
    cwd: CLOUDFLARED_DIR, detached: true, stdio: 'ignore', windowsHide: true,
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
  const code = await runServerOnce(firstRun);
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
