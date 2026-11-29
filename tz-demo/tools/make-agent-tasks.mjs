#!/usr/bin/env node
// Задачи агенту по записям реестра: файл data/agent-tasks.md — общая инструкция по умолчанию и типовые задачи
// записей текущей ревизии в порядке реестра. Существующий файл не перезаписывает: --fill-missing читает его
// и дописывает типовые задачи записей без раздела, свои задачи не меняет.
// Использование: node tz-demo/tools/make-agent-tasks.mjs [--fill-missing] → data/agent-tasks.md
import { existsSync, readFileSync, statSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { DEFAULT_COMMON, TASKS_PATH, parseTasks, renderTasks, typicalTask, withTask, writeTasks } from './agent-tasks.mjs';
import { currentRevision, loadRevision, readRegistry, ROOT } from './lib.mjs';

const args = process.argv.slice(2);
const fail = (message) => {
  console.error(message);
  process.exit(1);
};
if (args.some((arg) => arg !== '--fill-missing')) fail('Использование: make-agent-tasks.mjs [--fill-missing]');
const file = relative(ROOT, TASKS_PATH).split(sep).join('/');

const revision = loadRevision(currentRevision());
const registry = readRegistry(revision);
if (!registry) fail(`Нет реестра ревизии ${revision.n} — сначала соберите его: node tz-demo/tools/build-registry.mjs ${revision.n}`);
const entries = registry.map((record) => ({ id: record.id, title: record.short, task: typicalTask(record) }));

// Существующий файл останавливает сборку; с --fill-missing дополняется разделами записей, которых в нём нет.
let text;
if (existsSync(TASKS_PATH)) {
  if (!args.includes('--fill-missing')) {
    fail(`Файл ${file} уже есть — перезапись затёрла бы свои задачи. Дополнить записи без раздела: node tz-demo/tools/make-agent-tasks.mjs --fill-missing`);
  }
  text = readFileSync(TASKS_PATH, 'utf8');
  try {
    const { tasks } = parseTasks(text);
    for (const entry of entries) if (!tasks.has(entry.id)) text = withTask(text, entry);
  } catch (error) {
    fail(`Файл ${file} не изменён: ${error.message}`);
  }
} else {
  text = renderTasks(DEFAULT_COMMON, entries);
}
writeTasks(TASKS_PATH, text);

const { tasks } = parseTasks(text);
const own = registry.filter((record) => tasks.get(record.id) !== typicalTask(record)).length;
const extra = [...tasks.keys()].filter((id) => !registry.some((record) => record.id === id)).length;
const mod10 = registry.length % 10;
const mod100 = registry.length % 100;
const recordsLabel = mod10 === 1 && mod100 !== 11 ? 'запись' : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? 'записи' : 'записей';
console.log(`Задачи агенту: ${registry.length} ${recordsLabel}, типовых ${registry.length - own}, своих ${own}; файл ${(statSync(TASKS_PATH).size / 1024).toFixed(0)} КБ${extra ? `; разделов без записи в реестре: ${extra}` : ''}`);
