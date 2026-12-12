// История проверок из прогонов: читает checks.json в runs/<прогон> и проецирует на записи реестра.
// Модуль работает только с файлами прогонов; сайт NW и Telegram здесь не знают.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { reportOutputFiles } from '../reports.mjs';

/** Порядок даты прогона: ДД.ММ.ГГГГ → число для сравнения. */
const orderOf = (date) => {
  const [day, month, year] = String(date).split('.').map(Number);
  return year * 10000 + month * 100 + day;
};

/**
 * Прогоны из каталога runs: подкаталоги с валидным checks.json.
 * Каталог без checks.json или с невалидным содержимым пропускается — страница отчётов его тоже не показывает.
 * @param {string} dir каталог runs.
 * @returns {Array<{directory: string, run: object, checks: object[], documents: object, files: object}>} прогоны.
 */
export const readRuns = (dir) => {
  if (!existsSync(dir)) return [];
  const runs = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const directory = entry.name;
    let data;
    try {
      data = JSON.parse(readFileSync(join(dir, directory, 'checks.json'), 'utf8'));
    } catch {
      continue;
    }
    let documents;
    try {
      documents = reportOutputFiles(data, directory);
    } catch {
      continue;
    }
    const files = Object.fromEntries(Object.entries(documents).map(([kind, name]) => [kind, existsSync(join(dir, directory, name))]));
    runs.push({ directory, run: data.run, checks: data.checks, documents, files });
  }
  return runs;
};

/**
 * Последняя проверка по каждой записи реестра: ссылка проверки (registry[].id) → прогон с самой поздней датой.
 * @param {Array<object>} runs прогоны из readRuns.
 * @returns {Map<string, object>} запись реестра → { run, check, directory, documents, files, order }.
 */
export const indexRuns = (runs) => {
  const latest = new Map();
  for (const item of runs) {
    const order = orderOf(item.run.date);
    for (const check of item.checks) {
      for (const link of check.registry ?? []) {
        const current = latest.get(link.id);
        if (!current || order > current.order) latest.set(link.id, { ...item, order, check });
      }
    }
  }
  return latest;
};
