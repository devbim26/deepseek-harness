// Точка входа бота: окружение, сервер демо, опрос Telegram и раздача заданий.
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createBot } from './bot.mjs';
import { createDemo } from './demo.mjs';
import { startDemoServer } from './demo-process.mjs';
import { createSessions } from './session.mjs';
import { createTelegram } from './telegram.mjs';
import { currentRevision, loadHouses, loadTree } from './tree.mjs';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');

/**
 * Точка входа бота.
 * @param {{env: Record<string, string | undefined>}} options окружение процесса.
 * @returns {Promise<void>} выполняется, пока бот работает.
 */
export const main = async ({ env }) => {
  const token = env.TELEGRAM_BOT_TOKEN ?? '';
  const allowed = (env.TELEGRAM_ALLOWED_CHATS ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  if (!token) throw new Error('Нет TELEGRAM_BOT_TOKEN — бот не запускается');
  if (!allowed.length) throw new Error('Пуст TELEGRAM_ALLOWED_CHATS — бот не запускается: без белого списка он открыт любому');
  const nwUrl = env.TZ_DEMO_NW_URL ?? 'http://127.0.0.1:3081';
  const dataDir = resolve(ROOT, env.TZ_DEMO_DATA_DIR ?? 'tz-demo/data');
  const runsDir = resolve(ROOT, env.TZ_DEMO_RUNS_DIR ?? 'tz-demo/runs');
  // Журнал и опубликованные отчёты плагина проверок NW: те же корни и переменные окружения, что у плагина.
  const checksDir = resolve(env.NW_CHECKS_DIR ?? join(homedir(), 'north-waterfront', 'checks'));
  const reportsRoot = resolve(env.NW_REPORTS_DIR ?? join(homedir(), 'north-waterfront', 'reports'));
  const nwHistory = { runsDir: join(checksDir, 'runs'), reportsRoot };
  const revision = Number(env.TZ_DEMO_REVISION ?? currentRevision(dataDir));

  let agentsUrl;
  try {
    agentsUrl = new URL('/plugins/checks/api/agents', nwUrl);
  } catch (error) {
    throw new Error(`TZ_DEMO_NW_URL — не адрес сайта: ${nwUrl} (${error instanceof Error ? error.message : String(error)})`);
  }
  const site = await fetch(agentsUrl).catch(() => null);
  if (!site) throw new Error(`Сайт NW недоступен по адресу ${nwUrl} — запустите его и повторите`);

  let server;
  if (env.TZ_DEMO_BASE_URL) {
    server = { baseUrl: env.TZ_DEMO_BASE_URL, stop: async () => {} };
  } else {
    const port = Number(env.TZ_BOT_DEMO_PORT ?? 8767);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      throw new Error(`TZ_BOT_DEMO_PORT — не номер порта: ${env.TZ_BOT_DEMO_PORT ?? ''}`);
    }
    server = await startDemoServer({ port, nwUrl, revision, script: resolve(ROOT, 'tz-demo/tools/bot/demo-server.mjs') });
  }
  const baseUrl = server.baseUrl;
  let bot;
  let telegram;
  try {
    telegram = createTelegram({ token });
    const me = await telegram.getMe();
    const demo = createDemo({ baseUrl });
    bot = createBot({
      telegram,
      demo,
      tree: loadTree({ dataDir, revision }),
      houses: loadHouses(dataDir),
      sessions: createSessions({ path: resolve(ROOT, env.TZ_BOT_STATE_PATH ?? '.bot-state.json') }),
      agentId: env.TZ_DEMO_AGENT_ID ?? (await demo.agentSettings()).agentId,
      allowedChats: allowed,
      runsDir,
      nwHistory,
      botUsername: me.username ?? '',
      joinLogChatId: env.TELEGRAM_JOIN_LOG_CHAT_ID || allowed.find((entry) => /^-?\d+$/.test(entry)) || '',
    });
  } catch (error) {
    await server.stop();
    throw error;
  }

  const stop = () => { void server.stop().then(() => process.exit(0)); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  let offset = 0;
  for (;;) {
    let updates;
    try {
      updates = await telegram.getUpdates({ offset, timeout: 2 });
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        await server.stop();
        throw error;
      }
      process.stderr.write(`Бот: ${error instanceof Error ? error.message : String(error)}\n`);
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 2000));
      continue;
    }
    try {
      for (const update of updates) {
        offset = update.update_id + 1;
        await bot.handleUpdate(update);
      }
      await bot.jobs();
    } catch (error) {
      process.stderr.write(`Бот: ${error instanceof Error ? error.message : String(error)}\n`);
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 2000));
    }
  }
};
