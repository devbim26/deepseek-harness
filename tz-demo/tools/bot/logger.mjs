// Лог бота: строки с временем и уровнем дописываются в файл; предупреждения и ошибки дублируются в stderr.
// Модуль не знает Telegram и «Чертежей»: только запись строк в файл и консоль.
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/** Лог без файла и консоли: для тестов и запусков без логирования. */
const silent = {
  path: '',
  info() {},
  warn() {},
  error() {},
};

/**
 * Преобразовать подробности записи в строку: строка как есть, остальное — JSON.
 * @param {unknown} details подробности записи.
 * @returns {string} строка подробностей или пустая строка.
 */
const formatDetails = (details) => {
  if (details === undefined || details === null) return '';
  if (typeof details === 'string') return details;
  if (details instanceof Error) return details.message;
  try {
    return JSON.stringify(details);
  } catch {
    return String(details);
  }
};

/**
 * Лог бота.
 * @param {{path?: string, stderr?: {write: Function} | null}} options путь файла и поток для предупреждений/ошибок.
 * @returns {{path: string, info: Function, warn: Function, error: Function}} лог.
 */
export const createLogger = ({ path = '', stderr = null } = {}) => {
  const file = path ? resolve(path) : '';
  if (!file) return silent;
  try {
    mkdirSync(dirname(file), { recursive: true });
  } catch (error) {
    stderr?.write(`Бот: каталог лога ${dirname(file)} не создан: ${error instanceof Error ? error.message : String(error)}\n`);
  }
  const write = (level, message, details) => {
    const tail = formatDetails(details);
    const line = `${new Date().toISOString()} [${level}] ${message}${tail ? ` ${tail}` : ''}`;
    try {
      appendFileSync(file, `${line}\n`, 'utf8');
    } catch (error) {
      stderr?.write(`Бот: запись в лог ${file} не удалась: ${error instanceof Error ? error.message : String(error)}\n`);
    }
    if (stderr && (level === 'WARN' || level === 'ERROR')) stderr.write(`${line}\n`);
  };
  return {
    path: file,
    info(message, details) { write('INFO', message, details); },
    warn(message, details) { write('WARN', message, details); },
    error(message, details) { write('ERROR', message, details); },
  };
};
