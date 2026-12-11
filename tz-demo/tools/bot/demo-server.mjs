// Сервер демо бота: копия сервера предпросмотра в отдельном процессе.
// Отдельный процесс нужен, чтобы состояние заданий не делилось с интерактивным демо;
// файл перезапуска интерактивного демо этот сервер не трогает: у бота свой файл и без выхода процесса.
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoServer } from '../serve.mjs';
import { loadRevision, readRegistry } from '../lib.mjs';

const port = Number(process.env.PORT ?? 8767);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error(`PORT — не номер порта: ${process.env.PORT ?? ''}`);
  process.exit(1);
}
// Ревизия выбирает и дерево бота, и реестр, с которым сверяются задания: записи читаются
// из репозитория, а не из TZ_DEMO_DATA_DIR — тот задаёт только показываемые ботом дерево и дома.
const revisionEnv = process.env.TZ_DEMO_REVISION ?? '';
let records = null;
if (revisionEnv !== '') {
  const revision = Number(revisionEnv);
  if (!Number.isInteger(revision)) {
    console.error(`TZ_DEMO_REVISION — не номер ревизии: ${revisionEnv}`);
    process.exit(1);
  }
  try {
    records = readRegistry(loadRevision(revision));
  } catch (error) {
    console.error(`Ревизия ${revision} не загружена: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  if (!records) {
    console.error(`У ревизии ${revision} нет реестра записей — сначала соберите его: node tz-demo/tools/build-registry.mjs ${revision}`);
    process.exit(1);
  }
}
// Перезапуск страницы на сервере бота не завершает процесс: надзорника здесь нет,
// а флаг интерактивного демо трогать нельзя.
const keepRunning = () => {};
// Настройка агента вне git (выбор пользователя): путь задаётся явно, иначе берётся рядом с tz-demo.
const settingsPath = process.env.TZ_DEMO_SETTINGS_PATH ?? '';
const server = createDemoServer({
  records,
  ...(settingsPath ? { settingsPath } : {}),
  restartPath: join(tmpdir(), 'dsh-tz-bot-restart.flag'),
  onRestart: keepRunning,
});
server.on('error', (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  console.error(`Порт ${port} занят — задайте другой порт в TZ_BOT_DEMO_PORT.`);
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => console.log(`Демо бота: http://127.0.0.1:${port}/`));
