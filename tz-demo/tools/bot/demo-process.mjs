// Собственный сервер демо бота: дочерний процесс, ожидание строки готовности, остановка при выходе.
// Сервер нужен отдельный, чтобы состояние заданий не делилось с интерактивным демо.
import { spawn } from 'node:child_process';

/** Предел ожидания строки готовности сервера. */
const READY_TIMEOUT_MS = 20000;

/**
 * Поднять сервер демо дочерним процессом и дождаться готовности.
 * @param {{port: number, nwUrl: string, revision: number, script: string}} options порт, адрес сайта NW, ревизия и путь к серверу.
 * @returns {Promise<{baseUrl: string, stop: Function}>} адрес сервера и остановка.
 */
export const startDemoServer = async ({ port, nwUrl, revision, script }) => {
  const child = spawn(process.execPath, [script], {
    env: {
      ...process.env,
      PORT: String(port),
      TZ_DEMO_NW_URL: nwUrl,
      ...(Number.isInteger(revision) ? { TZ_DEMO_REVISION: String(revision) } : {}),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  const exited = new Promise((resolvePromise) => child.once('exit', (code) => resolvePromise(code)));
  const stop = async () => {
    if (child.exitCode !== null) return;
    child.kill();
    await exited;
  };
  let diagnostics = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { diagnostics += chunk; });
  const ready = await new Promise((resolvePromise) => {
    const timer = setTimeout(() => resolvePromise(`Сервер демо не поднялся на порту ${port} за ${READY_TIMEOUT_MS / 1000} с`), READY_TIMEOUT_MS);
    const settle = (failure) => { clearTimeout(timer); resolvePromise(failure); };
    let stdout = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (stdout.includes(`Демо бота: ${baseUrl}/`)) settle(undefined);
    });
    child.once('exit', (code) => {
      const details = diagnostics.trim();
      settle(`Сервер демо на порту ${port} завершился с кодом ${code}${details ? `: ${details}` : ''}`);
    });
  });
  if (ready !== undefined) {
    await stop();
    throw new Error(ready);
  }
  return { baseUrl, stop };
};
