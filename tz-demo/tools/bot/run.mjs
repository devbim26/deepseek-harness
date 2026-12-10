// Запуск бота из командной строки: окружение процесса и точка входа.
import { main } from './main.mjs';

await main({ env: process.env });
