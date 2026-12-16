// Текст задачи агенту: адрес записи, объект, требование, правило, материалы, текст задачи и общая инструкция.
// Порядок строк повторяет promptOf страницы «Проверки» (tz-demo/src/index.html), чтобы агент получил тот же запрос.
import { partShort } from './tree.mjs';

/** Предел собранного текста задачи в знаках; превышение отклоняет запуск проверки. */
export const PROMPT_LIMIT = 4000;

/**
 * Строки комплектов разделов: при нескольких разделах марка ставится перед комплектом.
 * @param {Array<object>} sections разделы дома или их часть.
 * @returns {string[]} строки комплектов.
 */
const formatMaterials = (sections) => sections.map(
  (section) => `${sections.length > 1 ? `${section.mark}: ` : ''}${section.files.map((file) => `${file.label} (${file.sheets} л.)`).join(', ')}`,
);

/**
 * Комплекты раздела дома по домену записи: «АР: выпуск (100 л.), изм. 1 (56 л.)».
 * @param {object} record запись реестра.
 * @param {object} house дом со разделами и файлами.
 * @returns {string[]} строки комплектов.
 */
const materialsOf = (record, house) => formatMaterials((house.sections ?? []).filter((section) => section.domain === record.domain));

/**
 * Текст задачи агенту по записи реестра.
 * @param {{record: object, part: object, taskText: string, common: string, quarter: string, house: object}} options запись, её часть, текст задачи, общая инструкция, квартал и дом.
 * @returns {string} текст задачи.
 */
export const buildPrompt = ({ record, part, taskText, common, quarter, house }) => {
  const files = materialsOf(record, house);
  return [
    `Задача: ${record.id} · ${record.short}`,
    `Объект: ${quarter}, дом ${house.name}`,
    `Требование ТЗ (${partShort(part.name, part.id)} · п. ${record.section} · стр. ${record.page}): «${record.quote}»`,
    `Правило: ${record.rule}`,
    `Материалы: ${record.domain} — ${files.length ? files.join('; ') : `комплекты раздела ${record.domain} не загружены`}`,
    '',
    taskText.trim(),
    '',
    'Общая инструкция:',
    common,
  ].join('\n');
};

/**
 * Текст задания агенту по свободному запросу пользователя.
 * @param {{query: string, quarter: string, house: object}} options запрос, квартал и дом.
 * @returns {string} текст задания.
 */
export const buildQueryPrompt = ({ query, quarter, house }) => {
  const files = formatMaterials(house.sections ?? []);
  return [
    `Запрос: ${query}`,
    `Объект: ${quarter}, дом ${house.name}`,
    `Материалы: ${files.length ? files.join('; ') : 'комплекты дома не загружены'}`,
    '',
    'Найди ответ на запрос в документации дома. Перечисли найденное с адресами (файл, лист, таблица или ось); если ничего не найдено — напиши, что не найдено.',
  ].join('\n');
};
