// История проверок из прогонов: демо-прогоны (checks.json в runs/<прогон>) и прогоны плагина проверок NW
// (JSON-файлы журнала и опубликованные PDF). Модуль работает только с файлами; сайт NW и Telegram здесь не знают.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { reportOutputFiles } from '../reports.mjs';

/** Порядок даты прогона: ДД.ММ.ГГГГ → миллисекунды для сравнения с журналом NW. */
const orderOf = (date) => {
  const [day, month, year] = String(date).split('.').map(Number);
  return Date.UTC(year, month - 1, day);
};

/** Дата в местном времени: «ДД.ММ.ГГГГ». */
const dateOf = (ms) => {
  const date = new Date(ms);
  const pad = (value) => String(value).padStart(2, '0');
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;
};

/** Дата и время создания файла в местном времени: «ДД.ММ.ГГГГ ЧЧ:ММ»; пустая строка, если файла нет. */
const createdOf = (path) => {
  try {
    const stat = statSync(path);
    const ms = stat.birthtimeMs || stat.mtimeMs;
    if (!ms) return '';
    const date = new Date(ms);
    const pad = (value) => String(value).padStart(2, '0');
    return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  } catch {
    return '';
  }
};

/**
 * Прогоны из каталога runs: подкаталоги с валидным checks.json.
 * Каталог без checks.json или с невалидным содержимым пропускается — страница отчётов его тоже не показывает.
 * @param {string} dir каталог runs.
 * @returns {Array<{directory: string, run: object, checks: object[], documents: object, files: object, times: object}>} прогоны.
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
    const files = {};
    const times = {};
    for (const [kind, name] of Object.entries(documents)) {
      const path = join(dir, directory, name);
      files[kind] = existsSync(path);
      times[kind] = files[kind] ? createdOf(path) : '';
    }
    runs.push({ directory, run: data.run, checks: data.checks, documents, files, times });
  }
  return runs;
};

/** Идентификатор записи реестра в тексте задачи прогона NW: «ТЗ5-0238». */
const RECORD_ID = /ТЗ\d+-\d+/g;

/** Вердикт из ответа агента плагина проверок: ищется в начале ответа, иначе — статус шага. */
const VERDICTS = [
  [/не\s+проверено/i, 'не проверено'],
  [/не\s+соответствует/i, 'не соответствует'],
  [/отклонение/i, 'отклонение'],
  [/соответствует\s+частично/i, 'соответствует частично'],
  [/соответствует/i, 'соответствует'],
];
const verdictOf = (step) => {
  const text = typeof step?.answer === 'string' ? step.answer.slice(0, 400) : '';
  const found = VERDICTS.find(([pattern]) => pattern.test(text));
  if (found) return found[1];
  if (step?.status === 'done') return 'выполнено';
  return typeof step?.status === 'string' && step.status ? step.status : 'неизвестно';
};

/** Предел краткого отчёта в подсказке кнопки и карточке. */
const SUMMARY_LIMIT = 300;

/** Текст ответа без markdown, таблиц, картинок и ссылок публикации. */
const plainReport = (text) => String(text ?? '')
  .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/^#{1,6}\s*/gm, '')
  .replace(/^\s*[-*]\s+/gm, '')
  .replace(/[*_`>]+/g, '')
  .replace(/==/g, '')
  .replace(/\s+/g, ' ')
  .trim();

const SUMMARY_LABELS = [
  /^(Вывод|Итог)\s*:/i,
  /^(Факт|Найдено)\s*:/i,
  /^Противоречия\s*:/i,
  /^Запросить\s*:/i,
];

/**
 * Краткий отчёт из ответа агента NW: смысловые строки ответа без markdown и служебных ссылок.
 * Строки с подписями «Вывод/Факт/Найдено/Противоречия/Запросить» идут первыми; иначе берётся начало ответа.
 * @param {unknown} answer ответ агента.
 * @returns {string} текст не длиннее `SUMMARY_LIMIT`.
 */
const reportSummaryOf = (answer) => {
  const raw = String(answer ?? '');
  const truncate = (text) => {
    const chars = Array.from(text);
    return chars.length > SUMMARY_LIMIT ? `${chars.slice(0, SUMMARY_LIMIT - 1).join('')}…` : text;
  };
  const structured = /```json\s*([\s\S]*?)```/i.exec(raw);
  if (structured) {
    try {
      const data = JSON.parse(structured[1]);
      const parts = [];
      if (typeof data?.fact === 'string' && data.fact.trim()) parts.push(`Факт: ${data.fact.trim()}`);
      if (typeof data?.note === 'string' && data.note.trim()) parts.push(`Запросить: ${data.note.trim().replace(/^Запросить\s*/i, '')}`);
      if (parts.length) return truncate(parts.join(' · '));
    } catch {
      // Блок JSON повреждён — краткий отчёт собирается из текста ответа.
    }
  }
  const lines = raw.split('\n').map((line) => line.trim()).filter(Boolean);
  const isVerdictLine = (line) => {
    const head = plainReport(line);
    return head.length <= 80 && VERDICTS.some(([pattern]) => pattern.test(head));
  };
  const isServiceLine = (line) => {
    const text = plainReport(line);
    return /^(Опубликован|Отчёт.*опубликован|Примечание\s*:|Файл отчёта|Отчёт в панели)/i.test(text);
  };
  const body = lines
    .filter((line, index) => !(index === 0 && isVerdictLine(line)))
    .filter((line) => !/^\|/.test(line) && !/^!\[/.test(line) && !/^```/.test(line))
    .filter((line) => !/^\s*\{\s*"verdict"/.test(line))
    .filter((line) => !isServiceLine(line));
  const text = plainReport(body.join('\n'));
  if (!text) return '';
  const clauses = text.split(/(?=(?:Вывод|Итог|Факт|Найдено|Противоречия|Запросить)\s*:)/i)
    .map((part) => part.trim())
    .filter(Boolean);
  const ranked = [];
  for (const label of SUMMARY_LABELS) {
    for (const clause of clauses) {
      if (label.test(clause) && !ranked.includes(clause)) ranked.push(clause);
    }
  }
  return truncate(ranked.length ? ranked.join(' ') : text);
};

/**
 * Путь к опубликованному отчёту внутри корня отчётов; пустой результат, если путь вне корня или файла нет.
 * @param {string} reportsRoot корень отчётов NW.
 * @param {unknown} value относительный путь `reportPath` из журнала прогона.
 * @returns {string | null} абсолютный путь существующего файла или null.
 */
const reportPathOf = (reportsRoot, value) => {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const root = resolve(reportsRoot);
  const path = resolve(root, value);
  const rel = relative(root, path);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
  return existsSync(path) ? path : null;
};

/**
 * Прогоны журнала плагина проверок NW: файлы `<runsDir>/<id>.json` с опубликованным PDF в `reportsRoot`.
 * Запись относится к реестру по единственному идентификатору в тексте задачи; прогоны без файла отчёта,
 * с чужим путём отчёта и без идентификатора записи пропускаются.
 * @param {{runsDir: string, reportsRoot: string}} options каталог журнала и корень опубликованных отчётов.
 * @returns {Array<{directory: string, run: object, checks: object[], documents: object, files: object, times: object, paths: object}>} прогоны.
 */
export const readNwRuns = ({ runsDir, reportsRoot }) => {
  if (!runsDir || !reportsRoot || !existsSync(runsDir)) return [];
  const runs = [];
  for (const entry of readdirSync(runsDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    let data;
    try {
      data = JSON.parse(readFileSync(join(runsDir, entry.name), 'utf8'));
    } catch {
      continue;
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
    const task = typeof data.task === 'string' ? data.task : '';
    const ids = [...new Set(task.match(RECORD_ID) ?? [])];
    if (ids.length !== 1) continue;
    const recordId = ids[0];
    const steps = Array.isArray(data.steps) ? data.steps : [];
    const step = steps.find((item) => item && typeof item === 'object' && reportPathOf(reportsRoot, item.reportPath));
    if (!step) continue;
    const path = reportPathOf(reportsRoot, step.reportPath);
    const name = typeof step.reportName === 'string' && step.reportName.trim() ? basename(step.reportName) : basename(path);
    const ms = Date.parse(step.finishedAt ?? data.createdAt ?? '');
    if (!Number.isFinite(ms)) continue;
    runs.push({
      directory: '',
      run: { date: dateOf(ms), at: ms, id: typeof data.id === 'string' && data.id ? data.id : entry.name.slice(0, -'.json'.length) },
      checks: [{
        id: recordId,
        status: verdictOf(step),
        registry: [{ id: recordId, quote: '' }],
        requirement: '',
        found: '',
        conclusion: '',
        summary: reportSummaryOf(step.answer),
      }],
      documents: { report: name },
      files: { report: true },
      times: { report: createdOf(path) },
      paths: { report: path },
    });
  }
  return runs;
};

/**
 * Последняя проверка по каждой записи реестра: ссылка проверки (registry[].id) → прогон с самой поздней датой.
 * @param {Array<object>} runs прогоны из readRuns и readNwRuns.
 * @returns {Map<string, object>} запись реестра → { run, check, directory, documents, files, times, order }.
 */
export const indexRuns = (runs) => {
  const latest = new Map();
  for (const item of runs) {
    const order = Number.isFinite(item.run?.at) ? item.run.at : orderOf(item.run.date);
    for (const check of item.checks) {
      for (const link of check.registry ?? []) {
        const current = latest.get(link.id);
        if (!current || order > current.order) latest.set(link.id, { ...item, order, check });
      }
    }
  }
  return latest;
};
