#!/usr/bin/env node
// Надзор демо TZ control: TZ.bat запускает этот модуль вместо самого сервера. Надзорник поднимает
// serve.mjs, а когда тот завершается с файлом перезапуска (кнопка «Перезапустить демо» на странице —
// POST /api/restart), пересобирает страницу build.mjs, перезапускает туннель nw-tz и поднимает сервер
// снова — окно TZ.bat остаётся тем же. Без файла перезапуска любое завершение сервера останавливает
// надзор: окно показывает причину и «Press any key» (pause в TZ.bat).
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
const RESTART_FLAG = join(DEMO, 'data', 'restart.flag');
const CLOUDFLARED_DIR = join(homedir(), '.cloudflared');
const NODE = process.execPath;
const PORT = Number(process.env.PORT ?? 8765);

// Пауза перед стартом туннеля: остановленному коннектору Cloudflare нужно время отпустить имя туннеля.
const TUNNEL_RESTART_DELAY_MS = 1500;

// Порт уже слушает работающее демо — второй запуск TZ.bat не должен отбирать у него туннель.
const portBusy = () => new Promise((resolveBusy) => {
  const probe = createConnection({ host: '127.0.0.1', port: PORT });
  probe.on('connect', () => { probe.destroy(); resolveBusy(true); });
  probe.on('error', () => resolveBusy(false));
});

// Гасит уже работающие коннекторы nw-tz — тот же отбор, что и run-tunnel-nw-tz.bat.
function stopTunnelConnectors() {
  spawnSync('powershell', ['-NoProfile', '-Command',
    "Get-CimInstance Win32_Process -Filter \"Name='cloudflared.exe'\" | Where-Object { $_.CommandLine -match 'config-nw-tz' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"],
  { stdio: 'ignore' });
}

// Перезапуск туннеля: скрытый фоновый cloudflared с тем же конфигом, что и run-tunnel-nw-tz.bat.
function restartTunnel() {
  stopTunnelConnectors();
  spawnSync('node', ['-e', `setTimeout(() => {}, ${TUNNEL_RESTART_DELAY_MS})`], { stdio: 'ignore' });
  const tunnel = spawn('cloudflared.exe', ['tunnel', '--config', 'config-nw-tz.yml', 'run', 'nw-tz'], {
    cwd: CLOUDFLARED_DIR, detached: true, stdio: 'ignore', windowsHide: true,
  });
  tunnel.unref();
}

// Устаревший файл перезапуска не должен перезапускать демо ещё раз.
rmSync(RESTART_FLAG, { force: true });
if (await portBusy()) {
  console.log(`Порт ${PORT} уже занят — демо, вероятно, запущено в другом окне и работает. Это окно можно закрыть.`);
  process.exit(0);
}
restartTunnel();

for (;;) {
  const server = spawnSync(NODE, [join(DEMO, 'tools', 'serve.mjs')], { stdio: 'inherit' });
  if (!existsSync(RESTART_FLAG)) {
    if (server.status !== 0) console.log(`Сервер завершился с кодом ${server.status} — причина выше; частая — порт занят демо в другом окне.`);
    process.exit(server.status ?? 1);
  }
  rmSync(RESTART_FLAG, { force: true });
  console.log('Перезапуск демо по кнопке: пересобираю страницу — node tz-demo/tools/build.mjs');
  const build = spawnSync(NODE, [join(DEMO, 'tools', 'build.mjs')], { stdio: 'inherit' });
  if (build.status !== 0) {
    console.error('Сборка не удалась.');
    process.exit(1);
  }
  restartTunnel();
}
