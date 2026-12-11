// Клавиатуры бота: меню, дома, части, разделы и записи с чекбоксами.
// Адрес кнопки короткий и разбираемый: команда, «|», аргументы.

/** Сколько записей или разделов помещается на страницу. */
const PAGE_SIZE = 8;

/** Предел формулировки записи на кнопке: длинная подпись не помещается в кнопку Telegram. */
const SHORT_LIMIT = 60;

/** Кнопка с адресом. */
const button = (text, data) => ({ text, ...(data ? { callback_data: data } : {}) });

/**
 * Подпись записи на кнопке: формулировка усекается до предела с многоточием.
 * @param {string} text формулировка записи.
 * @returns {string} подпись не длиннее предела.
 */
const shortOf = (text) => {
  const chars = Array.from(String(text ?? ''));
  return chars.length > SHORT_LIMIT ? `${chars.slice(0, SHORT_LIMIT).join('')}…` : chars.join('');
};

/**
 * Адрес кнопки — значение `callback_data`.
 * @param {object} item кнопка.
 * @returns {string} адрес.
 */
export const callbackOf = (item) => item.callback_data ?? '';

/** Число страниц списка. */
const pagesOf = (items) => Math.max(1, Math.ceil(items.length / PAGE_SIZE));

/**
 * Постоянная клавиатура внизу чата: меню и запуск отмеченных проверок.
 * Нажатия приходят текстом, поэтому подписи кнопок совпадают с командами бота.
 * @returns {object} клавиатура.
 */
export const mainKeyboard = () => ({
  keyboard: [[{ text: '🏠 Дом' }, { text: '📋 Проверки' }], [{ text: '▶️ Старт' }]],
  resize_keyboard: true,
  is_persistent: true,
});

/**
 * Клавиатура домов.
 * @param {Array<object>} houses кварталы с домами.
 * @returns {object} клавиатура.
 */
export const housesKeyboard = (houses) => ({
  inline_keyboard: houses.flatMap((quarter) => quarter.houses.map((house) => [button(house.name, `h:${quarter.quarter}|${house.name}`)])),
});

/**
 * Клавиатура частей дерева.
 * @param {Array<object>} parts части ревизии.
 * @returns {object} клавиатура.
 */
export const partsKeyboard = (parts) => ({
  inline_keyboard: parts.map((part) => [button(part.short, `l:${part.id}|0`)]),
});

/**
 * Клавиатура разделов части с постраничным просмотром.
 * @param {object} part часть ревизии.
 * @param {number} page номер страницы с нуля.
 * @returns {object} клавиатура.
 */
export const sectionsKeyboard = (part, page) => {
  const pages = pagesOf(part.sections);
  const current = Math.min(Math.max(0, page), pages - 1);
  const slice = part.sections.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);
  const rows = slice.map((section) => [button(section.title, `s:${section.key}|0`)]);
  if (pages > 1) {
    const nav = [];
    if (current > 0) nav.push(button('◀', `l:${part.id}|${current - 1}`));
    nav.push(button(`${current + 1}/${pages}`, `l:${part.id}|${current}`));
    if (current < pages - 1) nav.push(button('▶', `l:${part.id}|${current + 1}`));
    rows.push(nav);
  }
  rows.push([button('◀ Назад', 'menu')]);
  return { inline_keyboard: rows };
};

/**
 * Клавиатура записей раздела: чекбокс у каждой, запуск, очистка отметок и возврат к разделу.
 * @param {object} section раздел ревизии с ключом `<часть>|<раздел>`.
 * @param {string[]} marked отмеченные идентификаторы записей.
 * @param {number} page номер страницы с нуля.
 * @returns {object} клавиатура.
 */
export const recordsKeyboard = (section, marked, page) => {
  const [partId, number] = section.key.split('|');
  const pages = pagesOf(section.records);
  const current = Math.min(Math.max(0, page), pages - 1);
  const slice = section.records.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);
  const rows = slice.map((record) => [button(`${marked.includes(record.id) ? '☑' : '☐'} ${record.id} · ${shortOf(record.short)}`, `m:${record.id}|${current}|${partId}|${number}`)]);
  const actions = [];
  if (current > 0) actions.push(button('◀', `s:${partId}|${number}|${current - 1}`));
  if (current < pages - 1) actions.push(button('▶', `s:${partId}|${number}|${current + 1}`));
  if (marked.length) actions.push(button(`▶️ Запустить (${marked.length})`, 'run'));
  actions.push(button('🗑 Очистить', 'clear'));
  actions.push(button('◀ Назад', `l:${partId}|0`));
  rows.push(actions);
  return { inline_keyboard: rows };
};
