// Кастомные проверки документации — файл data/custom-checks.json: самостоятельные записи `{ id, title, task }` в порядке
// создания, идентификатор `custom-<UUID>` создаёт сервер. Разбор, проверка полей и пределов длины, сборка текста, чтение
// и атомарная запись. Читают маршруты сервера предпросмотра serve.mjs и тесты; правила — проект
// docs/superpowers/specs/2026-12-08-tz-custom-checks-design.md.
import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LIMITS, versionOf } from './agent-tasks.mjs';
import { DATA } from './lib.mjs';

export const CUSTOM_CHECKS_PATH = resolve(DATA, 'custom-checks.json');
/** Предел длины названия кастомной проверки в знаках; текст задачи ограничен `LIMITS.task`. */
export const CUSTOM_TITLE_LIMIT = 120;

// Текст хранилища без проверок — его же возвращает чтение отсутствующего файла.
const EMPTY_TEXT = '{"checks":[]}\n';
const FIELDS = ['id', 'title', 'task'];

/** Идентификатор кастомной проверки — строка вида `custom-<UUID>`; всё прочее, включая нестроки, отклоняется. */
export const isCustomCheckId = (value) => typeof value === 'string' && /^custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);

// Сообщения отказа по полю записи.
const FIELD_KIND = {
  title: { label: 'название кастомной проверки', empty: 'название кастомной проверки пусто', long: (limit) => `название кастомной проверки длиннее ${limit} знаков` },
  task: { label: 'текст задачи', empty: 'текст задачи пуст', long: (limit) => `текст задачи длиннее ${limit} знаков` },
};

// Проверка поля записи: непустая строка не длиннее предела. Возвращает текст без крайних пробелов.
function checkField(value, kind, limit) {
  const messages = FIELD_KIND[kind];
  if (typeof value !== 'string') throw new Error(`${messages.label}: ожидается строка`);
  const text = value.trim();
  if (!text) throw new Error(messages.empty);
  if (text.length > limit) throw new Error(messages.long(limit));
  return text;
}

// Проверка записей хранилища: объект с полями id, title и task, уникальные идентификаторы, пределы длины.
// Возвращает новые записи — ссылка на входные объекты наружу не уходит.
function checkChecks(checks) {
  if (!Array.isArray(checks)) throw new Error('файл кастомных проверок: ожидается массив «checks»');
  const seen = new Set();
  return checks.map((entry) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) throw new Error('запись кастомной проверки: ожидается объект с полями id, title и task');
    const unknown = Object.keys(entry).find((key) => !FIELDS.includes(key));
    if (unknown) throw new Error(`у кастомной проверки ${entry.id} неизвестное поле «${unknown}»`);
    if (!isCustomCheckId(entry.id)) throw new Error(`идентификатор кастомной проверки «${entry.id}» не вида «custom-<UUID>»`);
    if (seen.has(entry.id)) throw new Error(`кастомная проверка ${entry.id} встречается дважды`);
    seen.add(entry.id);
    return { id: entry.id, title: checkField(entry.title, 'title', CUSTOM_TITLE_LIMIT), task: checkField(entry.task, 'task', LIMITS.task) };
  });
}

/** Текст хранилища из записей `[{ id, title, task }]` в заданном порядке; поля проверяются, крайние пробелы обрезаются. */
export const renderCustomChecks = (checks) => `${JSON.stringify({ checks: checkChecks(checks) }, null, 2)}\n`;

/** Разбирает текст хранилища в массив записей. Нарушение правил — Error с сообщением на русском. */
export function parseCustomChecks(source) {
  let data;
  try {
    data = JSON.parse(String(source));
  } catch (error) {
    throw new Error(`файл кастомных проверок не JSON: ${error.message}`);
  }
  if (typeof data !== 'object' || data === null || !Array.isArray(data.checks)) throw new Error('файл кастомных проверок: ожидается объект с массивом «checks»');
  return checkChecks(data.checks);
}

/** Текст хранилища с новой проверкой в конце; идентификатор создаёт сервер, поля проверяются. */
export function addCustomCheck(source, { title, task }) {
  return renderCustomChecks([...parseCustomChecks(source), { id: `custom-${randomUUID()}`, title, task }]);
}

/** Текст хранилища после замены названия и задачи проверки с таким ID; порядок и остальные записи не меняются. */
export function updateCustomCheck(source, { id, title, task }) {
  const checks = parseCustomChecks(source);
  if (!checks.some((check) => check.id === id)) throw new Error(`кастомной проверки ${id} нет`);
  return renderCustomChecks(checks.map((check) => (check.id === id ? { id, title, task } : check)));
}

/** Читает хранилище по пути: `{ version, text, checks }`; `version` — версия прочитанного текста. Отсутствующий файл — пустой список без записи на диск, прочие ошибки и испорченный JSON — Error с путём. */
export function readCustomChecks(path) {
  let raw = EMPTY_TEXT;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`файл кастомных проверок ${path} не читается: ${error.code ?? error.message}`);
  }
  let checks;
  try {
    checks = parseCustomChecks(raw);
  } catch (error) {
    throw new Error(`файл кастомных проверок ${path} не разбирается: ${error.message}`);
  }
  return { version: versionOf(raw), text: raw, checks };
}

/** Пишет текст хранилища через временный файл в той же папке: основной файл меняется целиком или остаётся прежним. */
export function writeCustomChecks(path, text) {
  parseCustomChecks(text);
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, text, 'utf8');
  try {
    renameSync(tmp, path);
  } catch (error) {
    // Основной файл не заменяется (занят редактором с блокировкой): временный файл убирается, основной остаётся прежним.
    rmSync(tmp, { force: true });
    throw new Error(`файл кастомных проверок не перезаписан: ${error.code ?? error.message}`);
  }
}
