#!/usr/bin/env node
// Общий помощник туннелей cloudflared для сайтов этой машины: devbim (3080),
// north-waterfront (3081) и демо TZ control nw-tz (8765). Два правила.
//
// 1. Коннектор обслуживает публичный адрес, только когда origin уже слушается:
//    домен и порт читаются из %USERPROFILE%\.cloudflared\config-<имя>.yml,
//    tunnel.mjs ждёт готовности порта и лишь потом запускает cloudflared.
//    Иначе Cloudflare отдаёт клиентам 502, пока dsh web грузится десятки секунд.
// 2. У одного имени туннеля один активный коннектор: лишние попадают в ротацию
//    Cloudflare, и деградировавший из них рвёт сессии (DEPLOY-DEMO-MACHINE.md,
//    шаг 0.2).
//
// Команды:
//   node tunnel.mjs run <имя> [--force]   поднять коннектор <имени>: дождаться
//                                         origin, затем cloudflared (для окна
//                                         туннеля; --force — сначала погасить
//                                         работающие коннекторы имени, перезапуск)
//   node tunnel.mjs status                все коннекторы cloudflared на машине:
//                                         имя, PID, домены, origin-порты, жив ли
//   node tunnel.mjs stop <имя…|all>       погасить коннекторы по имени или все
//
// Остановка окна туннеля (крестик, Ctrl+C) гасит и cloudflared: процессы делят
// одну консоль. Обёртка для двойного клика — tunnels.cmd.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createConnection } from 'node:net';
import { pathToFileURL } from 'node:url';

const CLOUDFLARED_DIR = join(homedir(), '.cloudflared');
// Сколько ждать готовности origin: dsh web стартует из исходников десятки секунд,
// холодная машина с антивирусом — дольше; 240 с закрывает с запасом.
const ORIGIN_TIMEOUT_MS = 240_000;
const ORIGIN_POLL_MS = 500;
// Шаг индикации ожидания: без него окно туннеля выглядит зависшим.
const WAIT_REPORT_MS = 15_000;
// Пауза после остановки старых коннекторов: Cloudflare нужно время отпустить имя
// туннеля, иначе новый коннектор не регистрируется.
const CONNECTOR_RELEASE_MS = 1500;
// Сколько ждать ответа origin в status: отказ соединения приходит мгновенно,
// таймаут страхует от зависшего порта.
const PROBE_TIMEOUT_MS = 500;
// Имя туннеля попадает в имена файлов config-<имя>.yml и в powershell-регулярки —
// разрешаем только строчные буквы, цифры и дефис.
const TUNNEL_NAME = /^[a-z0-9][a-z0-9-]*$/;

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const configName = (name) => `config-${name}.yml`;
const configPath = (name) => join(CLOUDFLARED_DIR, configName(name));

/**
 * Разбирает ingress конфига туннеля: hostname-строки и service-порты вида
 * http://127.0.0.1:<порт>; catch-all service: http_status:404 http-адресом
 * не является и отбрасывается.
 * @param {string} text Содержимое config-<имя>.yml.
 * @returns {{ hostnames: string[], ports: number[]}} Уникальные домены и порты origin.
 */
export function parseIngress(text) {
  const hostnames = [...text.matchAll(/^\s*-\s*hostname:\s*(\S+)\s*$/gm)].map((match) => match[1]);
  const ports = [...text.matchAll(/^\s*-?\s*service:\s*http:\/\/127\.0\.0\.1:(\d+)\s*$/gm)]
    .map((match) => Number(match[1]));
  return { hostnames: [...new Set(hostnames)], ports: [...new Set(ports)] };
}

// Порт 127.0.0.1 принимает соединения: true, как только connect удаётся.
const probeOrigin = (port) => new Promise((resolve) => {
  const probe = createConnection({ host: '127.0.0.1', port });
  const finish = (value) => { probe.destroy(); resolve(value); };
  probe.on('connect', () => finish(true));
  probe.on('error', () => finish(false));
  probe.setTimeout(PROBE_TIMEOUT_MS, () => finish(false));
});

/**
 * Ждёт, пока 127.0.0.1:port начнёт принимать соединения.
 * @param {number} port Порт origin из конфига туннеля.
 * @param {number} [timeoutMs] Сколько ждать до отказа.
 * @returns {Promise<boolean>} true — порт отвечает; false — истёк timeoutMs.
 */
export async function waitForOrigin(port, timeoutMs = ORIGIN_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  let nextReport = Date.now() + WAIT_REPORT_MS;
  for (;;) {
    if (await probeOrigin(port)) return true;
    if (Date.now() >= deadline) return false;
    if (Date.now() >= nextReport) {
      console.log(`  ещё жду сервер на 127.0.0.1:${port} — осталось ${Math.ceil((deadline - Date.now()) / 1000)} с`);
      nextReport = Date.now() + WAIT_REPORT_MS;
    }
    await sleep(ORIGIN_POLL_MS);
  }
}

// Процессы cloudflared с командными строками: powershell — общий способ получить
// командную строку процесса на Windows; ConvertTo-Json уводит не-ASCII в \u…,
// поэтому чтение вывода как UTF-8 безопасно.
function listConnectors() {
  const query = spawnSync('powershell', ['-NoProfile', '-Command',
    'Get-CimInstance Win32_Process -Filter "Name=\'cloudflared.exe\'" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress'],
    { encoding: 'utf8' });
  if (query.status !== 0) {
    throw new Error(`не удалось перечислить процессы cloudflared (powershell, код ${query.status})`.trim());
  }
  const text = (query.stdout ?? '').trim();
  if (!text) return [];
  const parsed = JSON.parse(text);
  return (Array.isArray(parsed) ? parsed : [parsed])
    .map((entry) => ({ pid: entry.ProcessId, commandLine: entry.CommandLine ?? '' }));
}

const connectorsOf = (name, connectors) => {
  const pattern = new RegExp(`config-${name}\\.yml`);
  return connectors.filter((connector) => pattern.test(connector.commandLine));
};

// Гасит коннекторы <имени> и возвращает их PID; пустой список — коннекторов не было.
function stopConnectors(name) {
  const stop = spawnSync('powershell', ['-NoProfile', '-Command',
    `Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" | Where-Object { $_.CommandLine -match 'config-${name}\\.yml' } | ForEach-Object { Write-Output $_.ProcessId; Stop-Process -Id $_.ProcessId -Force }`],
    { encoding: 'utf8' });
  if (stop.status !== 0) {
    throw new Error(`не удалось остановить коннекторы ${name} (powershell, код ${stop.status})`.trim());
  }
  return (stop.stdout ?? '').split(/\s+/).filter(Boolean).map(Number);
}

// Гасит все коннекторы cloudflared на машине и возвращает их PID.
function stopAllConnectors() {
  const stop = spawnSync('powershell', ['-NoProfile', '-Command',
    'Get-CimInstance Win32_Process -Filter "Name=\'cloudflared.exe\'" | ForEach-Object { Write-Output $_.ProcessId; Stop-Process -Id $_.ProcessId -Force }'],
    { encoding: 'utf8' });
  if (stop.status !== 0) {
    throw new Error(`не удалось остановить коннекторы (powershell, код ${stop.status})`.trim());
  }
  return (stop.stdout ?? '').split(/\s+/).filter(Boolean).map(Number);
}

// Имя туннеля из командной строки коннектора: сначала config-<имя>.yml, затем «run <имя>».
const tunnelName = (commandLine) => {
  const config = commandLine.match(/config-([a-z0-9-]+)\.yml/);
  if (config) return config[1];
  const run = commandLine.match(/\brun\s+([a-z0-9-]+)/);
  return run ? run[1] : 'неизвестное-имя';
};

// Один подъём коннектора: правило 1 (ждать origin) и правило 2 (один коннектор).
async function runTunnel(name, force) {
  const path = configPath(name);
  if (!existsSync(path)) {
    console.error(`Нет конфига туннеля: ${path}`);
    return 1;
  }
  const { hostnames, ports } = parseIngress(readFileSync(path, 'utf8'));
  if (!ports.length) {
    console.error(`В ${configName(name)} нет service http://127.0.0.1:<порт> — не знаю, какого сервера ждать.`);
    return 1;
  }
  if (force) {
    const stale = connectorsOf(name, listConnectors());
    if (stale.length) {
      console.log(`Гашу старые коннекторы ${name}: PID ${stale.map((connector) => connector.pid).join(', ')}`);
      stopConnectors(name);
      await sleep(CONNECTOR_RELEASE_MS);
    }
  } else {
    const running = connectorsOf(name, listConnectors());
    if (running.length) {
      console.log(`Коннектор ${name} уже работает: PID ${running.map((connector) => connector.pid).join(', ')} — окно можно закрыть.`);
      return 0;
    }
  }
  const [port] = ports;
  console.log(`Туннель ${name}: ${hostnames.join(', ') || 'домен из конфига'} → 127.0.0.1:${port}`);
  console.log(`Жду готовности сервера на 127.0.0.1:${port} (до ${Math.round(ORIGIN_TIMEOUT_MS / 1000)} с)…`);
  if (!await waitForOrigin(port)) {
    console.error(`Сервер на 127.0.0.1:${port} не поднялся за ${Math.round(ORIGIN_TIMEOUT_MS / 1000)} с — туннель ${name} не запускаю.`);
    return 1;
  }
  // Перепроверка перед стартом: за время ожидания коннектор мог поднять другой
  // запуск (например, перезапуск лаунчера), а двух коннекторов у имени быть не должно.
  const racing = connectorsOf(name, listConnectors());
  if (racing.length) {
    console.log(`Пока ждал, коннектор ${name} уже подняли: PID ${racing.map((connector) => connector.pid).join(', ')} — окно можно закрыть.`);
    return 0;
  }
  console.log('Сервер отвечает — запускаю cloudflared…');
  const code = await new Promise((resolve) => {
    const cloudflared = spawn('cloudflared.exe', ['tunnel', '--config', configName(name), 'run', name], {
      cwd: CLOUDFLARED_DIR, stdio: 'inherit',
    });
    cloudflared.on('error', (error) => {
      console.error(`cloudflared.exe не запустился: ${error.message} (ожидался в ${CLOUDFLARED_DIR})`);
      resolve(1);
    });
    cloudflared.on('exit', (exitCode) => resolve(exitCode ?? 1));
  });
  console.log(`cloudflared завершился (код ${code}). Если туннель не нужен — закройте это окно.`);
  return code;
}

async function printStatus() {
  const connectors = listConnectors();
  if (!connectors.length) {
    console.log('Нет запущенных коннекторов cloudflared.');
    return 0;
  }
  console.log(`Коннекторы cloudflared на этой машине (${connectors.length}):`);
  console.log('');
  const rows = connectors
    .map((connector) => ({ ...connector, name: tunnelName(connector.commandLine) }))
    .sort((left, right) => left.name.localeCompare(right.name));
  for (const row of rows) {
    const head = `  ${row.name.padEnd(18)} PID ${String(row.pid).padEnd(7)}`;
    if (!existsSync(configPath(row.name))) {
      console.log(`${head} (конфиг ${configName(row.name)} не найден)`);
      continue;
    }
    const { hostnames, ports } = parseIngress(readFileSync(configPath(row.name), 'utf8'));
    console.log(`${head} ${hostnames.join(', ') || '(домен не разобран)'}`);
    for (const port of ports) {
      const alive = await probeOrigin(port);
      console.log(`${' '.repeat(head.length)} → 127.0.0.1:${port}  [${alive ? 'origin отвечает' : 'origin НЕ отвечает'}]`);
    }
  }
  console.log('');
  console.log('Остановка: tunnels.cmd stop <имя> (или all).');
  return 0;
}

function stopTunnels(names) {
  if (names.length === 1 && names[0] === 'all') {
    const pids = stopAllConnectors();
    console.log(pids.length
      ? `Гашу ВСЕ коннекторы cloudflared на машине: PID ${pids.join(', ')}`
      : 'Запущенных коннекторов cloudflared нет.');
    return 0;
  }
  for (const name of names) {
    const pids = stopConnectors(name);
    console.log(pids.length
      ? `Туннель ${name}: остановлен PID ${pids.join(', ')}`
      : `Туннель ${name}: работающих коннекторов нет.`);
  }
  return 0;
}

function usage() {
  console.log('Общий помощник туннелей cloudflared (подробнее — заголовок tunnel.mjs).');
  console.log('');
  console.log('  node tunnel.mjs run <имя> [--force]   поднять коннектор: ждать origin, затем cloudflared');
  console.log('  node tunnel.mjs status                все коннекторы: имя, PID, домены, origin-порты');
  console.log('  node tunnel.mjs stop <имя…|all>       погасить коннекторы по имени или все');
  return 2;
}

// CLI выполняется только при прямом запуске файла; при импорте (проверки,
// reuse из других скриптов) доступны лишь экспортированные помощники.
const invokedDirectly = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  const [command, ...rest] = process.argv.slice(2);
  const validNames = (names) => names.length >= 1
    && names.every((name) => name === 'all' || TUNNEL_NAME.test(name))
    && !(names.includes('all') && names.length > 1);
  try {
    if (command === 'status' && rest.length === 0) {
      process.exitCode = await printStatus();
    } else if (command === 'run' && rest.length >= 1 && TUNNEL_NAME.test(rest[0])
      && rest.slice(1).every((flag) => flag === '--force')) {
      process.exitCode = await runTunnel(rest[0], rest.includes('--force'));
    } else if (command === 'stop' && validNames(rest)) {
      process.exitCode = stopTunnels(rest);
    } else {
      process.exitCode = usage();
    }
  } catch (error) {
    console.error(`Ошибка: ${error.message}`);
    process.exitCode = 1;
  }
}
