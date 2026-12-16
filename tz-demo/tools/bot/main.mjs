// Точка входа бота: окружение, сервер демо, опрос Telegram и раздача заданий.
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createBot } from './bot.mjs';
import { createDemo } from './demo.mjs';
import { createDrawing5 } from './drawing5.mjs';
import { startDemoServer } from './demo-process.mjs';
import { createLogger } from './logger.mjs';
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
  const logPath = resolve(ROOT, env.TZ_BOT_LOG_PATH ?? 'logs/tz-bot.log');
  const logger = createLogger({ path: logPath, stderr: process.stderr });
  const token = env.TELEGRAM_BOT_TOKEN ?? '';
  const allowed = (env.TELEGRAM_ALLOWED_CHATS ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  if (!token) {
    logger.error('Бот не запускается: нет TELEGRAM_BOT_TOKEN');
    throw new Error('Нет TELEGRAM_BOT_TOKEN — бот не запускается');
  }
  if (!allowed.length) {
    logger.error('Бот не запускается: пуст TELEGRAM_ALLOWED_CHATS');
    throw new Error('Пуст TELEGRAM_ALLOWED_CHATS — бот не запускается: без белого списка он открыт любому');
  }
  const nwUrl = env.TZ_DEMO_NW_URL ?? 'http://127.0.0.1:3081';
  const dataDir = resolve(ROOT, env.TZ_DEMO_DATA_DIR ?? 'tz-demo/data');
  const runsDir = resolve(ROOT, env.TZ_DEMO_RUNS_DIR ?? 'tz-demo/runs');
  // Журнал и опубликованные отчёты плагина проверок NW: те же корни и переменные окружения, что у плагина.
  const checksDir = resolve(env.NW_CHECKS_DIR ?? join(homedir(), 'north-waterfront', 'checks'));
  const reportsRoot = resolve(env.NW_REPORTS_DIR ?? join(homedir(), 'north-waterfront', 'reports'));
  const nwHistory = { runsDir: join(checksDir, 'runs'), reportsRoot };
  const revision = Number(env.TZ_DEMO_REVISION ?? currentRevision(dataDir));
  const telegramBaseUrl = String(env.TELEGRAM_BOT_API_URL ?? '').trim();
  logger.info('Бот запускается', {
    logPath: logger.path,
    nwUrl,
    revision,
    allowedChats: allowed.length,
    telegram: telegramBaseUrl || 'https://api.telegram.org',
  });

  let agentsUrl;
  try {
    agentsUrl = new URL('/plugins/checks/api/agents', nwUrl);
  } catch (error) {
    logger.error('Бот не запускается: неверный адрес сайта NW', { nwUrl, error: error instanceof Error ? error.message : String(error) });
    throw new Error(`TZ_DEMO_NW_URL — не адрес сайта: ${nwUrl} (${error instanceof Error ? error.message : String(error)})`);
  }
  const site = await fetch(agentsUrl).catch(() => null);
  if (!site) {
    logger.error('Бот не запускается: сайт NW недоступен', { nwUrl });
    throw new Error(`Сайт NW недоступен по адресу ${nwUrl} — запустите его и повторите`);
  }

  let server;
  if (env.TZ_DEMO_BASE_URL) {
    server = { baseUrl: env.TZ_DEMO_BASE_URL, stop: async () => {} };
  } else {
    const port = Number(env.TZ_BOT_DEMO_PORT ?? 8767);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      logger.error('Бот не запускается: неверный порт сервера демо', { port: env.TZ_BOT_DEMO_PORT ?? '' });
      throw new Error(`TZ_BOT_DEMO_PORT — не номер порта: ${env.TZ_BOT_DEMO_PORT ?? ''}`);
    }
    server = await startDemoServer({ port, nwUrl, revision, script: resolve(ROOT, 'tz-demo/tools/bot/demo-server.mjs') });
  }
  const baseUrl = server.baseUrl;
  logger.info('Сервер демо готов', { baseUrl });
  let bot;
  let telegram;
  let botUsername = '';
  try {
    telegram = createTelegram({ token, ...(telegramBaseUrl ? { baseUrl: telegramBaseUrl } : {}) });
    const me = await telegram.getMe();
    botUsername = me.username ?? '';
    logger.info('Telegram подключён', { botUsername });
    const demo = createDemo({ baseUrl });
    bot = createBot({
      telegram,
      demo,
      drawing5: createDrawing5({ baseUrl: new URL('/plugins/drawing5/api', nwUrl).href }),
      logger,
      tree: loadTree({ dataDir, revision }),
      houses: loadHouses(dataDir),
      sessions: createSessions({ path: resolve(ROOT, env.TZ_BOT_STATE_PATH ?? '.bot-state.json') }),
      agentId: env.TZ_DEMO_AGENT_ID ?? (await demo.agentSettings()).agentId,
      allowedChats: allowed,
      runsDir,
      nwHistory,
      botUsername,
      joinLogChatId: env.TELEGRAM_JOIN_LOG_CHAT_ID || allowed.find((entry) => /^-?\d+$/.test(entry)) || '',
      telegramLocal: telegramBaseUrl !== '',
    });
  } catch (error) {
    logger.error('Бот не запущен: ошибка инициализации', { error: error instanceof Error ? error.message : String(error) });
    await server.stop();
    throw error;
  }
  logger.info('Бот готов к работе', { botUsername });

  const stop = () => {
    logger.info('Бот остановлен');
    void server.stop().then(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  let offset = 0;
  for (;;) {
    let updates;
    try {
      updates = await telegram.getUpdates({ offset, timeout: 2 });
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        logger.error('Опрос Telegram остановлен: отказ авторизации', { status: error.status, error: error instanceof Error ? error.message : String(error) });
        await server.stop();
        throw error;
      }
      logger.error('Ошибка опроса Telegram', { error: error instanceof Error ? error.message : String(error) });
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
      logger.error('Ошибка обработки обновления бота', { error: error instanceof Error ? error.message : String(error) });
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 2000));
    }
  }
};
