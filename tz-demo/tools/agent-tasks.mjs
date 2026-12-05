// Задачи агенту по записям реестра — файл data/agent-tasks.md: общая инструкция и разделы записей
// «## <идентификатор> · <формулировка>». Разбор, проверка текста, замена одного раздела, типовые задачи и пределы длины.
// Читают сервер предпросмотра serve.mjs, сборщик make-agent-tasks.mjs и тесты; правила файла — проект
// .agents/plans/2026-11-29-nw-tz-demo-agent-tasks-design.md.
import { createHash } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { DATA, ROOT } from './lib.mjs';

export const TASKS_PATH = resolve(DATA, 'agent-tasks.md');
/** Пределы длины в знаках: текст задачи записи, общая инструкция и собранный из них промпт. */
export const LIMITS = Object.freeze({ task: 2000, common: 1500, prompt: 4000 });

const TITLE_LINE = /^# /;
const SECTION_LINE = /^## (ТЗ\d+-\d+)(?: · .*)?$/;
const RECORD_ID = /^ТЗ\d+-\d+$/;
// Строка-заголовок Markdown: до трёх пробелов и «#».
const HEADING_LINE = /^ {0,3}#/;

// BOM отбрасывается, переводы строки приводятся к LF.
const normalize = (text) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
// Строки файла без последнего перевода строки и пустых строк в конце; текст файла — строки через LF и один перевод в конце.
const toLines = (text) => {
  const lines = normalize(text).split('\n');
  while (lines.at(-1) === '') lines.pop();
  return lines;
};
const toText = (lines) => `${lines.join('\n')}\n`;

/** Разбирает текст файла задач в `{ common, tasks }`, где `tasks` — Map «идентификатор → текст». Нарушение правил файла — Error с сообщением на русском. */
export function parseTasks(source) {
  const lines = normalize(String(source)).split('\n');
  if (!TITLE_LINE.test(lines[0])) throw new Error('файл задач не начинается с заголовка «# »');
  const tasks = new Map();
  // Первая секция — общая инструкция; далее по секции на раздел записи.
  const sections = [{ id: null, lines: [] }];
  for (const line of lines.slice(1)) {
    if (HEADING_LINE.test(line)) {
      const match = SECTION_LINE.exec(line);
      if (!match) throw new Error(`строка «${line}» — не заголовок записи вида «## ТЗ5-0001 · формулировка» и начинается с «#»: заголовки внутри текста не допускаются`);
      if (tasks.has(match[1])) throw new Error(`запись ${match[1]} встречается в файле задач дважды`);
      tasks.set(match[1], '');
      sections.push({ id: match[1], lines: [] });
      continue;
    }
    sections.at(-1).lines.push(line);
  }
  let common = null;
  for (const section of sections) {
    const body = section.lines.join('\n').trim();
    if (!body) throw new Error(section.id ? `у записи ${section.id} нет текста задачи` : 'в файле задач нет общей инструкции');
    if (section.id) tasks.set(section.id, body);
    else common = body;
  }
  return { common, tasks };
}

// Сообщения отказа по виду текста.
const TEXT_KIND = {
  task: { label: 'текст задачи', empty: 'текст задачи пуст', long: (limit) => `текст задачи длиннее ${limit} знаков` },
  common: { label: 'общая инструкция', empty: 'общая инструкция пуста', long: (limit) => `общая инструкция длиннее ${limit} знаков` },
};

// Проверка сохраняемого текста: непустая строка с LF, без строк-заголовков, не длиннее предела. Возвращает текст с LF.
function checkText(text, kind, limit) {
  const messages = TEXT_KIND[kind];
  if (typeof text !== 'string') throw new Error(`${messages.label}: ожидается строка`);
  const value = normalize(text).trim();
  if (!value) throw new Error(messages.empty);
  const heading = value.split('\n').find((line) => HEADING_LINE.test(line));
  if (heading) throw new Error(`строка «${heading}» начинается с «#»: заголовки внутри текста не допускаются`);
  if (value.length > limit) throw new Error(messages.long(limit));
  return value;
}

/** Проверяет текст задачи записи; возвращает текст с LF, иначе Error. */
export const checkTaskText = (text) => checkText(text, 'task', LIMITS.task);

/** Проверяет текст общей инструкции; возвращает текст с LF, иначе Error. */
export const checkCommonText = (text) => checkText(text, 'common', LIMITS.common);

// Формулировка записи в заголовке раздела — одна строка без «#».
const checkTitle = (title) => {
  const value = typeof title === 'string' ? title.replace(/\s+/g, ' ').trim() : '';
  if (!value || value.startsWith('#')) throw new Error(`у записи нет формулировки для заголовка раздела: «${title}»`);
  return value;
};

/** Текст файла после замены раздела записи; раздела с таким идентификатором нет — дописан в конец. Файл с ошибкой не переписывается. */
export function withTask(source, { id, title, task }) {
  if (!RECORD_ID.test(id ?? '')) throw new Error(`идентификатор записи «${id}» не вида «ТЗ5-0001»`);
  const block = [`## ${id} · ${checkTitle(title)}`, '', checkTaskText(task)];
  parseTasks(source);
  const lines = toLines(source);
  const start = lines.findIndex((line) => SECTION_LINE.exec(line)?.[1] === id);
  // Раздел — от заголовка до следующего «## »; после нового текста одна пустая строка перед следующим разделом.
  const rest = (() => {
    let end = start + 1;
    while (end < lines.length && !SECTION_LINE.test(lines[end])) end += 1;
    return lines.slice(end);
  })();
  if (start === -1) return toText([...lines, '', ...block]);
  return toText([...lines.slice(0, start), ...block, ...(rest.length ? ['', ...rest] : [])]);
}

/** Текст файла после замены общей инструкции; разделы записей переносятся без изменений. */
export function withCommon(source, common) {
  const commonText = checkCommonText(common);
  parseTasks(source);
  const lines = toLines(source);
  const first = lines.findIndex((line) => SECTION_LINE.test(line));
  const rest = first === -1 ? [] : lines.slice(first);
  return toText([lines[0], '', ...commonText.split('\n'), ...(rest.length ? ['', ...rest] : [])]);
}

export const DEFAULT_TITLE = 'Задачи агенту по записям реестра';
/** Общая инструкция по умолчанию — правила ответа и отчёта, общие для всех задач. */
export const DEFAULT_COMMON = [
  '1. Проверяй по документации выбранного дома; изменения комплектов важнее выпуска.',
  '2. Каждое значение подкрепляй адресом: файл, лист, таблица или ось.',
  '3. Веди проверку строками: лист — найденный факт — статус: OK (факт подтверждён), PART (факт подтверждён, но проверка не закрыта), НЕТ (факт противоречит требованию).',
  '4. Вердикт в ответе и итог отчёта выводи из строк: все строки OK — соответствует; есть OK и PART — соответствует частично; есть НЕТ — отклонение; строк нет — не проверено.',
  '5. «Не проверено» пиши только когда факт по требованию не найден ни в одном документе. Если факт найден, но не хватает согласования, расчёта или комплекта (изменений), — пиши «соответствует частично» и перечисляй, чего не хватает.',
  '6. Начни ответ первой строкой с одного вердикта: «соответствует», «соответствует частично», «отклонение» или «не проверено» — только он, без номера записи и пояснений. Далее коротко: найденный факт, адрес доказательства, чего запросить.',
  '7. Отчёт собери инструментом pdf_report и опубликуй инструментом report_publish.',
].join('\n');

// Типовая задача записи: действие — по классу записи, куда идти и что смотреть — по разделу проекта.
const ACTION = Object.freeze({
  A: 'найди в документации фактическое значение и сравни его с нормой',
  B: 'установи по документации, есть ли нужный элемент и выполнено ли условие',
  C: 'установи, есть ли требуемый документ в составе проектной документации',
  D: 'найди подтверждение согласования с Заказчиком — протокол, письмо или отметку в чек-листе',
  E: 'оцени экспертно, учтено ли оно в проекте, и обоснуй вывод',
});
const WHERE = Object.freeze({
  'АР': ['комплект АР дома', 'планы этажей, разрезы, фасады, узлы'],
  'КР': ['комплекты КЖ дома (раздел КР)', 'планы и разрезы конструкций, схемы, ведомости элементов'],
  'ОВ': ['комплект ОВ дома', 'планы систем, аксонометрические схемы, спецификации оборудования'],
  'ВК': ['комплект ВК дома', 'планы сетей, аксонометрические схемы, спецификации'],
  'ЭОМ': ['комплект ЭОМ дома', 'принципиальные схемы, планы, кабельные журналы, спецификации'],
  'СС': ['комплект СС дома', 'структурные схемы, планы расстановки оборудования, спецификации'],
  'АППЗ': ['комплект АППЗ дома', 'схемы и планы систем противопожарной защиты, расчёты'],
  'ГО': ['комплект ИТМ ГО дома', 'планы, схемы и расчёты по ИТМ ГО'],
  'Общие': ['ТЭП и общие данные проекта', 'таблицы ТЭП, общие данные, пояснительные записки'],
  'Эксплуатация': ['документы для эксплуатации дома', 'эксплуатационный паспорт, инструкции, ведомости требований'],
});

/** Типовой текст задачи записи — три строки: «Что сделать», «Куда идти», «Что смотреть». */
export function typicalTask(record) {
  if (!ACTION[record.cls]) throw new Error(`класс записи «${record.cls}» вне A–E`);
  const [where, what] = WHERE[record.domain] ?? [`документация раздела ${record.domain}`, `документация раздела ${record.domain}`];
  return [
    `Что сделать: проверь требование «${record.short}»: ${ACTION[record.cls]}.`,
    `Куда идти: ${where}.`,
    `Что смотреть: ${what}.`,
  ].join('\n');
}

/** Текст целого файла задач из общей инструкции и разделов `[{ id, title, task }]` в заданном порядке. */
export function renderTasks(common, entries) {
  const lines = [`# ${DEFAULT_TITLE}`, '', ...checkCommonText(common).split('\n')];
  for (const { id, title, task } of entries) {
    if (!RECORD_ID.test(id ?? '')) throw new Error(`идентификатор записи «${id}» не вида «ТЗ5-0001»`);
    lines.push('', `## ${id} · ${checkTitle(title)}`, '', checkTaskText(task));
  }
  return toText(lines);
}

/** Версия текста файла — первые 12 знаков SHA-256. */
export const versionOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12);

/** Читает файл задач по пути: `{ version, text, common, tasks }`; `version` — версия прочитанного текста. */
export function readTasks(path = TASKS_PATH) {
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    const name = relative(ROOT, path).split(sep).join('/');
    throw new Error(error.code === 'ENOENT'
      ? `файла задач ${name} нет на диске — соберите его: node tz-demo/tools/make-agent-tasks.mjs`
      : `файл задач ${name} не читается: ${error.code ?? error.message}`);
  }
  return { ...parseTasks(raw), text: raw, version: versionOf(raw) };
}

/** Пишет текст файла задач через временный файл в той же папке: основной файл меняется целиком или остаётся прежним. Возвращает версию записанного текста. */
export function writeTasks(path = TASKS_PATH, text) {
  parseTasks(text);
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, text, 'utf8');
  try {
    renameSync(tmp, path);
  } catch (error) {
    // Основной файл не заменяется (занят редактором с блокировкой): временный файл убирается, основной остаётся прежним.
    rmSync(tmp, { force: true });
    throw new Error(`файл задач не перезаписан: ${error.code ?? error.message}`);
  }
  return versionOf(text);
}
