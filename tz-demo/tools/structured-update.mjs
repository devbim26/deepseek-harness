// Итог повторного анализа записи: агент завершает ответ JSON-блоком с вердиктом, фактом,
// доказательством и примечанием; сервер заменяет результат записи в structured-results.json,
// сохраняя остальные записи. Ответ без блока результат не меняет — старый остаётся подтверждённым.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { VERDICT_CODES, pickVerdict } from './verdict.mjs';

/** Требование к формату ответа: дописывается к заданию на сайте; сохранённый текст задачи не меняется. */
export const RESULT_INSTRUCTION = [
  'В конце ответа добавь один блок — итог для карточки записи, без пояснений вокруг:',
  '```json',
  '{"verdict":"соответствует | соответствует частично | не соответствует | не проверено | неприменимо","fact":"найденный факт одной фразой","evidence":"файл, лист, узел — адрес доказательства","note":"чего не хватает и что запросить"}',
  '```',
].join('\n');

const fail = (message) => {
  throw new Error(`Итог анализа: ${message}`);
};

const LIST_MARKER = /^\s*(?:[-*+]|\d+[.)])\s+/;
const SHEET = /(?:лист[а-яё]*|л\.)\s*\d+(?:\s*[,–-]\s*\d+)*/giu;
const NOTE_LINE = /(?:запросить|запрошены|нужн|требуются|не подтвержд|не закрыт|уточнить)/iu;
const clip = (text, limit) => (text.length <= limit ? text : `${text.slice(0, limit).replace(/\s+\S*$/, '')}…`);

// Конец сбалансированного JSON-объекта с учётом строк: скобки внутри значений не считаются.
function balancedObject(text, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return '';
}

// Последний итог-блок ответа: огороженный ```json или голый объект с полем verdict.
function resultBlock(answer) {
  const text = String(answer ?? '');
  const fenced = [...text.matchAll(/```(?:json)?[ \t]*\r?\n?([\s\S]*?)```/gi)]
    .filter((match) => match[1].includes('"verdict"'))
    .at(-1);
  if (fenced) return { body: fenced[1], start: fenced.index, end: fenced.index + fenced[0].length };
  const marker = text.lastIndexOf('"verdict"');
  if (marker < 0) return null;
  for (let start = text.lastIndexOf('{', marker); start >= 0; start = text.lastIndexOf('{', start - 1)) {
    const body = balancedObject(text, start);
    if (body && body.includes('"verdict"')) return { body, start, end: start + body.length };
  }
  return null;
}

// Ответ без технического блока: лишние пустые строки не остаются.
const withoutBlock = (answer, block) => (answer.slice(0, block.start) + answer.slice(block.end)).replace(/\n{3,}/g, '\n\n').trim();

// Вердикт из поля итога: точная русская фраза или готовый код карточки записи.
// Подстрочный поиск здесь не годится: пример из требования к формату тоже содержит слова вердиктов.
const VERDICT_ALIASES = Object.freeze({
  'соответствует частично': 'partial', 'отклонение': 'fail', 'не применимо': 'na',
});
function verdictCode(value) {
  const word = String(value ?? '').trim().toLowerCase().replace(/ё/g, 'е')
    .replace(/^вердикт\s*:\s*/, '').replace(/[.!;]+$/, '').replace(/\s+/g, ' ').trim();
  if (word === '') return null;
  if (Object.values(VERDICT_CODES).includes(word)) return word;
  return VERDICT_CODES[word] ?? VERDICT_ALIASES[word] ?? null;
}

/**
 * Разбирает ответ агента на итог записи и текст ответа без технического блока.
 * @param {string} answer Полный ответ агента.
 * @returns {{answer: string, verdict: string, fact: string, evidence: string, note: string}} Итог и очищенный ответ.
 * @throws {Error} Ответ без блока, битый JSON или пустые обязательные поля.
 */
export function resultFromAnswer(answer) {
  const text = String(answer ?? '');
  const block = resultBlock(text);
  if (!block) fail('в ответе нет итог-блока с полями verdict, fact, evidence, note');
  let parsed;
  try {
    parsed = JSON.parse(block.body);
  } catch (error) {
    fail(`итог-блок не читается как JSON: ${error.message}`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) fail('итог-блок должен быть объектом');
  const verdict = verdictCode(parsed.verdict);
  if (verdict === null) fail(`вердикт «${String(parsed.verdict ?? '')}» не распознан`);
  const fact = typeof parsed.fact === 'string' ? parsed.fact.trim() : '';
  const evidence = typeof parsed.evidence === 'string' ? parsed.evidence.trim() : '';
  const note = typeof parsed.note === 'string' ? parsed.note.trim() : '';
  if (!fact) fail('в итог-блоке пустое поле fact');
  if (!evidence) fail('в итог-блоке пустое поле evidence');
  // Пример из требования к формату — не результат: агент повторил шаблон, а свой итог не прислал.
  if (fact === 'найденный факт одной фразой' || evidence === 'файл, лист, узел — адрес доказательства') {
    fail('в итог-блоке остался пример из требования к формату');
  }
  const cleaned = withoutBlock(text, block);
  if (!cleaned) fail('в ответе нет текста, кроме итог-блока');
  return { answer: cleaned, verdict, fact, evidence, note };
}

/**
 * Запасной разбор ответа без итог-блока: вердикт — из первой строки, факт — первый пункт,
 * доказательство — адреса листов, примечание — строки «нужны/запросить». Значения берутся
 * из текста агента, а не придумываются; без распознанного вердикта результат не собирается.
 * @param {string} answer Полный ответ агента.
 * @returns {{answer: string, verdict: string, fact: string, evidence: string, note: string}} Итог и ответ.
 * @throws {Error} Вердикт в первой строке не распознан.
 */
export function fallbackResultFromAnswer(answer) {
  const text = String(answer ?? '').trim();
  const word = pickVerdict(text);
  if (word === null) fail('вердикт не распознан в первой строке ответа');
  const lines = text.split('\n').map((line) => line.trim());
  const first = lines.findIndex((line) => line !== '');
  const rest = lines.slice(first + 1).filter((line) => line !== '' && !line.startsWith('|'));
  const bullet = rest.find((line) => LIST_MARKER.test(line)) ?? rest[0] ?? lines[first];
  const fact = clip(bullet.replace(LIST_MARKER, ''), 320);
  const sheets = [...text.matchAll(SHEET)].map((match) => match[0].replace(/\s+/g, ' '));
  const evidence = [...new Set(sheets.map((sheet) => sheet.toLowerCase()))]
    .map((key) => sheets.find((sheet) => sheet.toLowerCase() === key))
    .join('; ');
  const note = clip(rest.filter((line) => NOTE_LINE.test(line) && line !== bullet)
    .map((line) => line.replace(LIST_MARKER, '')).join(' '), 400);
  return { answer: text, verdict: VERDICT_CODES[word], fact, evidence, note };
}

/**
 * Заменяет результат записи в файле reviewed-результатов; остальные записи остаются как были.
 * Запись определяется парой `id` и `versionKey`: результаты версий одного требования хранятся отдельно.
 * @param {string} path Путь к structured-results.json.
 * @param {object} result Результат записи; `id` и `versionKey` определяют заменяемую запись.
 * @returns {void}
 * @throws {Error} Файл не читается как массив результатов или не записывается.
 */
export function updateStructuredResult(path, result) {
  let list = [];
  let text = null;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`Файл результатов не читается: ${error.message}`);
  }
  if (text !== null) {
    try {
      list = JSON.parse(text);
    } catch (error) {
      throw new Error(`Файл результатов не разбирается как JSON: ${error.message}`);
    }
    if (!Array.isArray(list)) throw new Error('Файл результатов: ожидался массив записей');
  }
  const versionKey = typeof result.versionKey === 'string' ? result.versionKey : '';
  const index = list.findIndex((item) => item !== null && typeof item === 'object'
    && item.id === result.id && (typeof item.versionKey === 'string' ? item.versionKey : '') === versionKey);
  if (index >= 0) list[index] = result;
  else list.push(result);
  writeFileSync(`${path}.tmp`, `${JSON.stringify(list, null, 2)}\n`);
  renameSync(`${path}.tmp`, path);
}
