#!/usr/bin/env node
// Двухступенчатая проверка требования ТЗ: дешёвая модель на первом шаге, сильная модель — на спорных случаях.
// Первая сессия выполняет проверку, инструмент оценивает ответ и для спорных случаев готовит задание
// для второй сессии: та же задача, тот же агент, вывод первой модели под рукой.
//
//   node tz-demo/tools/check-pipeline.mjs plan   [--records ТЗ5-0331,ТЗ5-0168]
//   node tz-demo/tools/check-pipeline.mjs stage1 [--records ...] [--site http://127.0.0.1:3081]
//   node tz-demo/tools/check-pipeline.mjs stage2 [--records ...] [--site ...]
//
// Модель берётся из списка NW_MODELS сайта: первая запись — дефолт. Первая ступень идёт на дешёвой
// модели, вторая — на сильной; перед второй ступенью порядок NW_MODELS меняется и сайт перезапускается.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readTasks } from './agent-tasks.mjs';
import { ROOT, loadRevision, readRegistry } from './lib.mjs';

const DEFAULTS = {
  site: 'http://127.0.0.1:3081',
  agent: 'custom/agent-9',
  quarter: 'Квартал 7',
  house: '7.3',
  results: resolve(ROOT, 'tz-demo', 'data', 'pipeline', 'results.json'),
  prompts: resolve(ROOT, 'tz-demo', 'data', 'pipeline', 'prompts'),
  template: resolve(ROOT, 'tz-demo', 'data', 'escalation-prompt.md'),
  env: defaultEnvPath(),
  intervalMs: 15000,
  timeoutMs: 30 * 60 * 1000,
  minAnswerChars: 400,
};

// Модели ступеней: дешёвая — для первой, сильная — для второй. Список NW_MODELS сайта задаёт,
// какая из них дефолтная; вторая ступень идёт по сильной модели.
export const STAGE_MODELS = Object.freeze({
  stage1: 'qwen/qwen4-35b-a3b',
  stage2: 'openai/gpt-6.1-sol',
});

// Вердикты в порядке убывания специфичности: «соответствует частично» разбирается раньше «соответствует».
export const VERDICTS = Object.freeze(['соответствует', 'частично', 'не соответствует', 'не проверено', 'неприменимо']);

/**
 * Вердикт из первой строки ответа агента.
 * @param {string} answer Текст ответа агента.
 * @returns {string|null} Вердикт или null, если строка не распознана.
 */
export function pickVerdict(answer) {
  const first = String(answer ?? '').trim().split('\n', 1)[0] ?? '';
  const line = first.toLowerCase().replace(/ё/g, 'е');
  if (line.includes('соответствует частично')) return 'частично';
  if (line.includes('не соответствует') || line.includes('отклонение')) return 'не соответствует';
  if (line.includes('не проверено')) return 'не проверено';
  if (line.includes('неприменимо') || line.includes('не применимо')) return 'неприменимо';
  if (line.includes('соответствует')) return 'соответствует';
  return null;
}

/**
 * Причины, по которым ответ первой модели стоит перепроверить сильной моделью.
 * @param {string} answer Текст ответа агента.
 * @param {{minAnswerChars?: number}} [options] Порог минимальной длины ответа.
 * @returns {string[]} Список причин; пустой список означает, что ответ можно принять без эскалации.
 */
export function flagAnswer(answer, options = {}) {
  const text = String(answer ?? '');
  const lower = text.toLowerCase().replace(/ё/g, 'е');
  const minChars = options.minAnswerChars ?? DEFAULTS.minAnswerChars;
  const verdict = pickVerdict(text);
  const reasons = [];
  if (verdict === null) reasons.push('вердикт не распознан в первой строке ответа');
  if (verdict === 'неприменимо') reasons.push('заявлена неприменимость: требуется документ, подтверждающий отсутствие условия');
  if (/неприменимо|не применимо/.test(lower) && verdict !== 'неприменимо') reasons.push('«неприменимо» встречается в тексте рядом с другим вердиктом');
  if (/не (?:найден|найдено|найдены)|ни в одном документе|отсутствует в/.test(lower)) reasons.push('вывод об отсутствии опирается на поиск, а не на документ');
  if (!/[Лл]\.\s*\d+/.test(text) && !/лист[а-я]*\s*\d+/i.test(text)) reasons.push('в ответе нет адресов листов');
  if (!/!\[/.test(text)) reasons.push('в ответе нет вырезок-доказательств');
  if (text.trim().length < minChars) reasons.push(`ответ короче ${minChars} символов — признаков проверки мало`);
  if (verdict === 'соответствует' && /(?:^|[\s(])НЕТ(?:[\s).,;:]|$)/u.test(text)) reasons.push('вердикт «соответствует» при строке со статусом НЕТ');
  return reasons;
}

/**
 * Сжать ответ агента до бюджета: вердикт, строки проверки и первый абзац вывода.
 * Ссылки на вложения и длинные описания в промт не идут.
 * @param {string} answer Текст ответа агента.
 * @param {number} maxChars Предел длины сжатого ответа.
 * @returns {string} Сжатый ответ.
 */
export function condenseAnswer(answer, maxChars) {
  const lines = String(answer ?? '').split('\n').filter((line) => !line.startsWith('!['));
  const verdict = lines.find((line) => line.trim().startsWith('**')) ?? lines[0] ?? '';
  const rows = lines.filter((line) => line.trim().startsWith('|'));
  const prose = lines.filter((line) => line.trim() && !line.trim().startsWith('|') && !line.trim().startsWith('**'));
  const parts = [verdict.trim()];
  let used = parts[0].length;
  for (const row of rows) {
    if (used + row.length + 1 > maxChars) break;
    parts.push(row);
    used += row.length + 1;
  }
  for (const paragraph of prose) {
    if (used + paragraph.length + 1 > maxChars) break;
    parts.push(paragraph);
    used += paragraph.length + 1;
  }
  return parts.join('\n');
}

/**
 * Задание для второй сессии: исходная задача, вывод первой модели и правила перепроверки.
 * Промт укладывается в предел сайта: сначала режется ответ, затем тело задачи.
 * @param {{template: string, id: string, title: string, task: string, answer: string, budget?: number}} parts Части шаблона.
 * @returns {string} Текст задания.
 */
export function buildEscalationPrompt({ template, id, title, task, answer, budget = 3900 }) {
  const fixed = template
    .replaceAll('{{ID}}', id)
    .replaceAll('{{TITLE}}', title);
  const headLength = fixed.replaceAll('{{TASK}}', '').replaceAll('{{ANSWER}}', '').length;
  const room = budget - headLength;
  const answerPart = condenseAnswer(answer, Math.max(0, Math.floor(room * 0.45)));
  const taskRoom = Math.max(0, room - answerPart.length - 1);
  const taskPart = task.length <= taskRoom ? task : `${task.slice(0, Math.max(0, taskRoom - 1))}…`;
  return fixed
    .replaceAll('{{TASK}}', taskPart)
    .replaceAll('{{ANSWER}}', answerPart);
}

/**
 * Файл окружения сайта: в рабочем дереве он лежит в корне основного репозитория.
 * @returns {string} Путь к файлу окружения.
 */
export function defaultEnvPath() {
  const candidates = [resolve(ROOT, '.env.north-waterfront'), resolve(ROOT, '..', '..', '.env.north-waterfront')];
  return candidates.find((path) => existsSync(path)) ?? candidates[0];
}

/**
 * Первая модель из списка NW_MODELS: её сайт ставит дефолтом для новых сессий.
 * @param {string} envPath Путь к файлу окружения сайта.
 * @returns {string} Идентификатор модели или пустая строка, если список не задан.
 */
export function siteModel(envPath = DEFAULTS.env) {
  let text = '';
  try {
    text = readFileSync(envPath, 'utf8');
  } catch {
    return '';
  }
  const line = text.split(/\r?\n/).find((item) => item.startsWith('NW_MODELS='));
  if (!line) return '';
  const first = line.slice('NW_MODELS='.length).split(',')[0]?.trim() ?? '';
  return first;
}

/**
 * Список моделей сайта из NW_MODELS: первая запись — дефолт для новых сессий.
 * @param {string} envPath Путь к файлу окружения сайта.
 * @returns {string[]} Идентификаторы моделей по порядку списка.
 */
export function siteModels(envPath = DEFAULTS.env) {
  let text = '';
  try {
    text = readFileSync(envPath, 'utf8');
  } catch {
    return [];
  }
  const line = text.split(/\r?\n/).find((item) => item.startsWith('NW_MODELS='));
  if (!line) return [];
  return line.slice('NW_MODELS='.length).split(',').map((item) => item.trim()).filter(Boolean);
}

/**
 * Прочитать ответ шага прогона.
 * @param {object} run Запись прогона с сайта.
 * @returns {string} Ответ агента.
 */
export function answerOf(run) {
  const step = run?.steps?.[0];
  return typeof step?.answer === 'string' ? step.answer : '';
}

/**
 * Запрос к сайту NW.
 * @param {string} site Адрес сайта.
 * @param {string} path Путь маршрута.
 * @param {RequestInit} [options] Параметры запроса.
 * @returns {Promise<object>} Разобранный ответ.
 */
export async function siteJson(site, path, options) {
  const response = await fetch(new URL(path, site), options);
  if (!response.ok) throw new Error(`сайт ${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

/**
 * Запустить проверку на сайте: агент, задача, квартал и дом.
 * @param {string} site Адрес сайта.
 * @param {{agentId: string, task: string, quarter: string, house: string}} request Запрос прогона.
 * @returns {Promise<object>} Созданная запись прогона.
 */
export async function startRun(site, { agentId, task, quarter, house }) {
  const body = JSON.stringify({ agents: [{ id: agentId }], task, quarter, house });
  const data = await siteJson(site, '/plugins/checks/api/start', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
  return data.run;
}

/**
 * Дождаться терминального состояния прогона.
 * @param {string} site Адрес сайта.
 * @param {string} runId Идентификатор прогона.
 * @param {{intervalMs: number, timeoutMs: number}} options Интервал опроса и предел ожидания.
 * @returns {Promise<object>} Запись прогона в терминальном состоянии.
 */
export async function waitRun(site, runId, { intervalMs, timeoutMs }) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const data = await siteJson(site, `/plugins/checks/api/run?id=${encodeURIComponent(runId)}`);
    const run = data.run;
    if (run.status === 'done' || run.status === 'failed' || run.status === 'interrupted') return run;
    if (Date.now() > deadline) throw new Error(`прогон ${runId} не завершился за ${Math.round(timeoutMs / 60000)} мин`);
    await new Promise((resolveWait) => setTimeout(resolveWait, intervalMs));
  }
}

/**
 * Задача с сайта для записи: тот же текст, что ушёл в прошлом прогоне.
 * @param {string} site Адрес сайта.
 * @param {string} id Идентификатор записи реестра.
 * @returns {Promise<string|null>} Текст задачи или null, если прогона по записи не было.
 */
export async function siteTask(site, id) {
  const data = await siteJson(site, '/plugins/checks/api/runs');
  const runs = (data.runs ?? []).filter((run) => String(run.task ?? '').startsWith(`Задача: ${id} ·`));
  return runs[0]?.task ?? null;
}

/**
 * Составить задачу из данных демо: запись реестра, общая инструкция и текст задачи агента.
 * @param {object} record Запись реестра.
 * @param {string} body Текст задачи агента из файла задач.
 * @param {string} common Общая инструкция агента.
 * @param {{quarter: string, house: string}} target Объект проверки.
 * @returns {string} Текст задачи.
 */
export function composeTask(record, body, common, { quarter, house }) {
  return [
    `Задача: ${record.id} · ${record.short}`,
    `Объект: ${quarter}, дом ${house}`,
    `Требование ТЗ (${record.partName}, п. ${record.section}, стр. ${record.page}): «${record.quote}»`,
    `Правило: ${record.rule}`,
    '',
    common,
    '',
    body,
  ].join('\n');
}

/**
 * Прочитать результаты конвейера из файла.
 * @param {string} path Путь к файлу результатов.
 * @returns {object} Результаты по записям.
 */
export function readResults(path = DEFAULTS.results) {
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    return data.records ?? {};
  } catch {
    return {};
  }
}

/**
 * Записать результаты конвейера в файл.
 * @param {object} records Результаты по записям.
 * @param {string} path Путь к файлу результатов.
 */
export function writeResults(records, path = DEFAULTS.results) {
  mkdirSync(dirname(path), { recursive: true });
  const payload = { updatedAt: new Date().toISOString(), records };
  writeFileSync(path, `${JSON.stringify(payload, null, 1)}\n`, 'utf8');
}

/**
 * Разобрать аргументы командной строки.
 * @param {string[]} args Аргументы после команды.
 * @returns {Record<string, string>} Значения параметров.
 */
export function parseArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const value = args[index + 1];
    if (value === undefined || value.startsWith('--')) {
      options[key] = 'true';
      continue;
    }
    options[key] = value;
    index += 1;
  }
  return options;
}

/**
 * Записи реестра и их задачи из данных демо.
 * @param {string[]} ids Идентификаторы записей; пустой список — все записи файла задач.
 * @returns {Array<{record: object, body: string}>} Записи с задачами.
 */
export function selectRecords(ids) {
  const file = readTasks();
  const revision = loadRevision(5);
  const registry = readRegistry(revision) ?? [];
  const byId = new Map(registry.map((record) => [record.id, record]));
  const wanted = ids.length > 0 ? ids : [...file.tasks.keys()];
  return wanted.map((id) => {
    const record = byId.get(id);
    if (!record) throw new Error(`записи ${id} нет в реестре ревизии 5`);
    const body = file.tasks.get(id);
    if (!body) throw new Error(`для записи ${id} нет задачи в файле задач`);
    return { record, body };
  });
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const options = parseArgs(rest);
  const ids = String(options.records ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  const site = options.site ?? DEFAULTS.site;
  const agentId = options.agent ?? DEFAULTS.agent;
  const quarter = options.quarter ?? DEFAULTS.quarter;
  const house = options.house ?? DEFAULTS.house;
  const resultsPath = options.out ? resolve(options.out) : DEFAULTS.results;
  const promptsDir = options.prompts ? resolve(options.prompts) : DEFAULTS.prompts;
  const template = readFileSync(options.template ? resolve(options.template) : DEFAULTS.template, 'utf8');
  const model = siteModel();
  const selection = selectRecords(ids);
  const records = readResults(resultsPath);

  if (command === 'plan') {
    console.log(`Сайт: ${site} · агент: ${agentId} · модель сайта: ${model || 'не задана'}`);
    console.log(`Ступени: 1 — ${STAGE_MODELS.stage1}, 2 — ${STAGE_MODELS.stage2}`);
    for (const { record } of selection) {
      const saved = records[record.id]?.stage1;
      const flags = saved ? flagAnswer(saved.answer) : [];
      console.log(`${record.id} · ${record.short}`);
      console.log(`   ступень 1: ${saved ? `ответ есть (${saved.verdict ?? 'вердикт не распознан'})` : 'нужен прогон'}`);
      console.log(`   эскалация: ${flags.length > 0 ? `да — ${flags.join('; ')}` : 'не требуется'}`);
    }
    return;
  }

  if (command === 'stage1') {
    const modelNow = siteModel();
    if (modelNow !== STAGE_MODELS.stage1) {
      console.log(`Модель сайта — ${modelNow || 'не задана'}, а ступень 1 идёт на ${STAGE_MODELS.stage1}.`);
      console.log('Поставьте её первой в NW_MODELS в .env.north-waterfront и перезапустите сайт, иначе прогон пойдёт на текущей модели.');
    }
    const file = readTasks();
    for (const { record, body } of selection) {
      const task = (await siteTask(site, record.id)) ?? composeTask(record, body, file.common.join('\n'), { quarter, house });
      const run = await startRun(site, { agentId, task, quarter, house });
      console.log(`${record.id}: прогон ${run.id} запущен`);
      const done = await waitRun(site, run.id, { intervalMs: DEFAULTS.intervalMs, timeoutMs: DEFAULTS.timeoutMs });
      const answer = answerOf(done);
      const flags = flagAnswer(answer);
      records[record.id] = {
        ...records[record.id],
        id: record.id,
        title: record.short,
        stage1: {
          runId: done.id,
          model,
          status: done.status,
          verdict: pickVerdict(answer),
          flags,
          answer,
          report: done.steps?.[0]?.reportName ?? '',
          finishedAt: done.steps?.[0]?.finishedAt ?? '',
        },
      };
      if (flags.length > 0) {
        mkdirSync(promptsDir, { recursive: true });
        const prompt = buildEscalationPrompt({ template, id: record.id, title: record.short, task, answer });
        const path = resolve(promptsDir, `${record.id}-stage2.md`);
        writeFileSync(path, `${prompt}\n`, 'utf8');
        records[record.id].escalationPrompt = path;
      }
      writeResults(records, resultsPath);
      console.log(`${record.id}: ${done.status} · вердикт ${records[record.id].stage1.verdict ?? 'не распознан'} · флагов ${flags.length}`);
    }
    return;
  }

  if (command === 'prompt') {
    for (const { record } of selection) {
      const saved = records[record.id]?.stage1;
      if (!saved) {
        console.log(`${record.id}: нет ответа первой ступени — пропускаю`);
        continue;
      }
      const task = (await siteTask(site, record.id)) ?? composeTask(record, selectRecords([record.id])[0].body, readTasks().common.join('\n'), { quarter, house });
      mkdirSync(promptsDir, { recursive: true });
      const prompt = buildEscalationPrompt({ template, id: record.id, title: record.short, task, answer: saved.answer });
      const path = resolve(promptsDir, `${record.id}-stage2.md`);
      writeFileSync(path, `${prompt}\n`, 'utf8');
      records[record.id].escalationPrompt = path;
      console.log(`${record.id}: задание для второй сессии, ${prompt.length} символов → ${path}`);
    }
    writeResults(records, resultsPath);
    return;
  }

  if (command === 'stage2') {
    const modelNow = siteModel();
    if (modelNow !== STAGE_MODELS.stage2) {
      console.log(`Модель сайта — ${modelNow || 'не задана'}, а ступень 2 идёт на ${STAGE_MODELS.stage2}.`);
      console.log('Поставьте её первой в NW_MODELS в .env.north-waterfront и перезапустите сайт, иначе вторая ступень уйдёт в ту же дешёвую сессию.');
    }
    for (const { record } of selection) {
      const saved = records[record.id]?.stage1;
      if (!saved) {
        console.log(`${record.id}: нет ответа первой ступени — пропускаю`);
        continue;
      }
      const path = records[record.id].escalationPrompt ?? resolve(promptsDir, `${record.id}-stage2.md`);
      let prompt;
      try {
        prompt = readFileSync(path, 'utf8');
      } catch {
        console.log(`${record.id}: нет задания для второй сессии (${path})`);
        continue;
      }
      const run = await startRun(site, { agentId, task: prompt, quarter, house });
      console.log(`${record.id}: прогон ${run.id} запущен`);
      const done = await waitRun(site, run.id, { intervalMs: DEFAULTS.intervalMs, timeoutMs: DEFAULTS.timeoutMs });
      const answer = answerOf(done);
      records[record.id] = {
        ...records[record.id],
        stage2: {
          runId: done.id,
          model: modelNow,
          status: done.status,
          verdict: pickVerdict(answer),
          flags: flagAnswer(answer),
          answer,
          report: done.steps?.[0]?.reportName ?? '',
          finishedAt: done.steps?.[0]?.finishedAt ?? '',
        },
      };
      writeResults(records, resultsPath);
      const first = records[record.id].stage1.verdict;
      const second = records[record.id].stage2.verdict;
      console.log(`${record.id}: ${done.status} · вердикт ${second ?? 'не распознан'}${first && second && first !== second ? ` (было ${first})` : ''}`);
    }
    return;
  }

  throw new Error(`команда не понята: ${command ?? '—'} (ожидаются plan, stage1, stage2)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
