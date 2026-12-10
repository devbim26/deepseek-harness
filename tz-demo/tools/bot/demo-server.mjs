// Сервер демо бота: копия сервера предпросмотра в отдельном процессе.
// Отдельный процесс нужен, чтобы состояние заданий не делилось с интерактивным демо;
// файл перезапуска интерактивного демо этот сервер не трогает: у бота свой файл и без выхода процесса.
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoServer } from '../serve.mjs';

const port = Number(process.env.PORT ?? 8767);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error(`PORT — не номер порта: ${process.env.PORT ?? ''}`);
  process.exit(1);
}
// Перезапуск страницы на сервере бота не завершает процесс: надзорника здесь нет,
// а флаг интерактивного демо трогать нельзя.
const keepRunning = () => {};
const server = createDemoServer({
  restartPath: join(tmpdir(), 'dsh-tz-bot-restart.flag'),
  onRestart: keepRunning,
});
server.on('error', (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  console.error(`Порт ${port} занят — задайте другой порт в TZ_BOT_DEMO_PORT.`);
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => console.log(`Демо бота: http://127.0.0.1:${port}/`));
