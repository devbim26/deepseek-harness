// Клавиатуры бота: меню, дома, части, разделы и записи с иконками статуса.
// Адрес кнопки короткий и разбираемый: команда, «|», аргументы.
import { statusIcon } from './format.mjs';

/** Кнопка с адресом. */
const button = (text, data) => ({ text, ...(data ? { callback_data: data } : {}) });

/** Предел краткого отчёта в подписи кнопки. */
const SUMMARY_LIMIT = 300;

/**
 * Краткий отчёт последней проверки для всплывающей подсказки: ответ NW или поля проверки демо-прогона.
 * @param {object | undefined} entry последняя проверка из истории прогонов.
 * @returns {string} краткий текст или пустая строка.
 */
const shortReport = (entry) => {
  const check = entry?.check;
  if (!check) return '';
  const source = typeof check.summary === 'string' && check.summary.trim()
    ? check.summary.trim()
    : [
      check.found ? `Найдено: ${check.found}` : '',
      check.conclusion ? `Вывод: ${check.conclusion}` : '',
    ].filter(Boolean).join(' · ');
  const chars = Array.from(source);
  return chars.length > SUMMARY_LIMIT ? `${chars.slice(0, SUMMARY_LIMIT - 1).join('')}…` : source;
};

/**
 * Подпись записи на кнопке: текст проверки, весь текст Info и краткий отчёт последней проверки.
 * На узком экране клиент обрезает подпись, начиная с текста проверки, а в Telegram Desktop
 * при наведении мыши показывает её целиком во всплывающей подсказке.
 * @param {object} record запись реестра.
 * @param {object | undefined} entry последняя проверка из истории прогонов.
 * @returns {string} подпись кнопки.
 */
const recordLabel = (record, entry) => {
  const summary = shortReport(entry);
  return [
    record.short,
    ...(record.quote ? [`Требование ТЗ: «${record.quote}»`] : []),
    ...(record.rule ? [`Описание: ${record.rule}`] : []),
    ...(summary ? [`Краткий отчёт: ${summary}`] : []),
  ].join(' · ');
};

/** Виды PDF прогона: отчёт проверки NW и документы демо-прогона, в порядке показа кнопок. */
const DOCUMENT_KINDS = [
  { kind: 'report', label: '📄 Отчёт' },
  { kind: 'protocol', label: '📄 Протокол' },
  { kind: 'appendix', label: '📄 Приложение' },
];

/**
 * Адрес кнопки — значение `callback_data`.
 * @param {object} item кнопка.
 * @returns {string} адрес.
 */
export const callbackOf = (item) => item.callback_data ?? '';


/**
 * Постоянная клавиатура внизу чата: меню, запуск проверок по ТЗ и проверка по свободному запросу.
 * Нажатия приходят текстом, поэтому подписи кнопок совпадают с командами бота.
 * @param {number} checks число проверок в реестре для подписи кнопки «Проверки по ТЗ».
 * @returns {object} клавиатура.
 */
export const mainKeyboard = (checks = 0) => ({
  keyboard: [
    [{ text: '🏠 Дом' }, { text: `📋 Проверки по ТЗ (${checks})` }],
    [{ text: '🔎 Проверка по запросу' }, { text: '📄 Документы дома' }],
  ],
  resize_keyboard: true,
  is_persistent: true,
});

/**
 * Клавиатура домов: выбор дома и добавление нового дома с загрузкой PDF.
 * @param {Array<object>} houses кварталы с домами.
 * @returns {object} клавиатура.
 */
export const housesKeyboard = (houses) => {
  const rows = houses.flatMap((quarter) => quarter.houses.map((house) => [button(house.name, `h:${quarter.quarter}|${house.name}`)]));
  rows.push([button('➕ Добавить дом', 'addhouse')]);
  return { inline_keyboard: rows };
};

/**
 * Клавиатура кварталов при добавлении дома: кварталы «Чертежей» и новый квартал.
 * @param {Array<object>} developments кварталы из drawing5 (development_id, name).
 * @returns {object} клавиатура.
 */
export const quartersKeyboard = (developments) => {
  const rows = developments.map((item) => [button(item.name, `aq:${item.development_id}`)]);
  rows.push([button('➕ Новый квартал', 'aq:new')]);
  rows.push([button('◀ Назад', 'house')]);
  return { inline_keyboard: rows };
};

/**
 * Клавиатура частей дерева.
 * @param {Array<object>} parts части ревизии.
 * @returns {object} клавиатура.
 */
export const partsKeyboard = (parts) => ({
  inline_keyboard: parts.map((part) => [button(part.name, `l:${part.id}|0`)]),
});

/**
 * Клавиатура разделов части: все разделы раскрыты вниз без переключения страниц.
 * @param {object} part часть ревизии.
 * @returns {object} клавиатура.
 */
export const sectionsKeyboard = (part) => {
  const rows = part.sections.map((section) => [button(section.title, `s:${section.key}|0`)]);
  rows.push([button('◀ Назад', 'menu')]);
  return { inline_keyboard: rows };
};

/**
 * Клавиатура записей раздела: каждая проверка — одна строка с иконкой статуса, все записи раскрыты вниз
 * без переключения страниц. Нажатие открывает карточку проверки с отчётом, статусом, PDF и запуском.
 * @param {object} section раздел ревизии с ключом `<часть>|<раздел>`.
 * @param {string[]} marked отмеченные идентификаторы записей.
 * @param {Map<string, object>} reports последняя проверка по записи из истории прогонов.
 * @returns {object} клавиатура.
 */
export const recordsKeyboard = (section, marked, reports = new Map()) => {
  const [partId, number] = section.key.split('|');
  const rows = section.records.map((record) => {
    const entry = reports.get(record.id);
    const icon = statusIcon(entry?.check?.status);
    // Шифр записи в подписи не пишется: место на кнопке уходит тексту проверки и тексту Info для подсказки.
    return [button(`${icon} ${recordLabel(record, entry)}`, `r:${record.id}|0|${partId}|${number}`)];
  });
  const actions = [];
  if (marked.length) actions.push(button(`▶️ Запустить (${marked.length})`, 'run'));
  actions.push(button('🗑 Очистить', 'clear'));
  actions.push(button('◀ Назад', `l:${partId}|0`));
  rows.push(actions);
  return { inline_keyboard: rows };
};

/**
 * Карточка записи: PDF последнего прогона, запуск этой записи, отметка и возврат к списку.
 * @param {{recordId: string, entry: object | null, partId: string, number: string, page: number, marked: boolean}} options
 *   запись, последняя проверка (или null) и контекст списка для кнопки «Назад».
 * @returns {object} клавиатура.
 */
export const reportCardKeyboard = ({ recordId, entry, partId, number, page, marked }) => {
  const context = `${page}|${partId}|${number}`;
  const rows = [];
  if (entry) {
    const docs = [];
    for (const doc of DOCUMENT_KINDS) {
      if (entry.files?.[doc.kind]) docs.push(button(doc.label, `d:${recordId}|${context}|${doc.kind}`));
    }
    if (docs.length) rows.push(docs);
  }
  rows.push([button('▶️ Запустить', `q:${recordId}`)]);
  rows.push([button('ℹ️ Info', `i:${recordId}|${context}`)]);
  rows.push([button(marked ? '☑ Снять отметку' : '☐ Отметить', `t:${recordId}|${context}`)]);
  rows.push([button('◀ Назад', `s:${partId}|${number}|${page}`)]);
  return { inline_keyboard: rows };
};

/**
 * Клавиатура карточки информации о проверке: возврат к списку записей раздела.
 * @param {{partId: string, number: string, page: number}} options контекст списка для кнопки «Назад».
 * @returns {object} клавиатура.
 */
export const infoKeyboard = ({ partId, number, page }) => ({
  inline_keyboard: [[button('◀ Назад', `s:${partId}|${number}|${page}`)]],
});
