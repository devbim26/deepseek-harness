// Клавиатуры бота: постоянная клавиатура, дома, части, разделы и записи с чекбоксами; адрес кнопки и его длина.
import test from 'node:test';
import assert from 'node:assert/strict';
import { callbackOf, housesKeyboard, mainKeyboard, partsKeyboard, quartersKeyboard, recordsKeyboard, reportCardKeyboard, sectionsKeyboard } from '../bot/keyboard.mjs';

const PART = { id: 'R3-1', name: 'Глава 1. Архитектурные решения', short: 'Глава 1', sections: [
  { key: 'R3-1|1.3.10', title: 'Кондиционеры', records: [{ id: 'ТЗ5-0455', short: 'Кондиционеры' }] },
] };

test('меню: постоянная клавиатура с домом, проверками по ТЗ, запросом и документацией', () => {
  const keyboard = mainKeyboard(863);
  assert.deepEqual(keyboard.keyboard.map((row) => row.map((button) => button.text)), [
    ['🏠 Дом', '📋 Проверки по ТЗ (863)'],
    ['🔎 Проверка по запросу', '📄 Документы дома'],
  ]);
  assert.equal(keyboard.resize_keyboard, true);
  assert.equal(keyboard.is_persistent, true);
});

test('дома: кнопка на каждый дом и добавление нового дома', () => {
  const keyboard = housesKeyboard([{ quarter: 'Квартал 7', houses: [{ name: '7.3' }] }]);
  const button = keyboard.inline_keyboard.flat()[0];
  assert.equal(button.text, '7.3');
  assert.equal(callbackOf(button), 'h:Квартал 7|7.3');
  const add = keyboard.inline_keyboard.flat().find((item) => callbackOf(item) === 'addhouse');
  assert.equal(add.text, '➕ Добавить дом');
});

test('кварталы при добавлении дома: существующие, новый и назад', () => {
  const keyboard = quartersKeyboard([
    { development_id: 'dev_7', name: 'Квартал 7' },
    { development_id: 'dev_8', name: 'Квартал 8' },
  ]);
  const buttons = keyboard.inline_keyboard.flat();
  assert.ok(buttons.some((item) => item.text === 'Квартал 7' && callbackOf(item) === 'aq:dev_7'));
  assert.ok(buttons.some((item) => item.text === 'Квартал 8' && callbackOf(item) === 'aq:dev_8'));
  assert.ok(buttons.some((item) => item.text === '➕ Новый квартал' && callbackOf(item) === 'aq:new'));
  assert.ok(buttons.some((item) => item.text === '◀ Назад' && callbackOf(item) === 'house'));
});

test('части: кнопка на каждую часть с полным названием', () => {
  const keyboard = partsKeyboard([PART]);
  const button = keyboard.inline_keyboard.flat()[0];
  assert.equal(button.text, 'Глава 1. Архитектурные решения');
  assert.equal(callbackOf(button), 'l:R3-1|0');
});

test('разделы: все разделы раскрыты вниз без переключения страниц', () => {
  const part = { id: 'R1', short: 'Раздел 1', sections: Array.from({ length: 10 }, (unused, index) => ({ key: `R1|1.${index + 1}`, title: `Раздел 1.${index + 1}`, records: [] })) };
  const buttons = sectionsKeyboard(part).inline_keyboard.flat();
  assert.equal(buttons.filter((button) => callbackOf(button).startsWith('s:')).length, 10);
  assert.ok(buttons.some((button) => callbackOf(button) === 's:R1|1.1|0'));
  assert.ok(buttons.some((button) => callbackOf(button) === 's:R1|1.10|0'));
  assert.equal(buttons.at(-1).text, '◀ Назад');
  assert.equal(callbackOf(buttons.at(-1)), 'menu');
});

test('записи: одна строка на проверку с иконкой статуса и открытием карточки', () => {
  const section = { key: 'R3-1|1.3.10', title: 'Кондиционеры', records: [
    { id: 'ТЗ5-0455', short: 'Кондиционеры' },
    { id: 'ТЗ5-0456', short: 'Вентиляция' },
  ] };
  const keyboard = recordsKeyboard(section, ['ТЗ5-0455']);
  assert.equal(keyboard.inline_keyboard.length, 3);
  const first = keyboard.inline_keyboard[0][0];
  assert.equal(first.text, '⚪ Кондиционеры');
  assert.ok(!first.text.includes('ТЗ5-0455'));
  assert.equal(callbackOf(first), 'r:ТЗ5-0455|0|R3-1|1.3.10');
  const second = keyboard.inline_keyboard[1][0];
  assert.equal(second.text, '⚪ Вентиляция');
  assert.equal(callbackOf(second), 'r:ТЗ5-0456|0|R3-1|1.3.10');
  const actions = keyboard.inline_keyboard[2].map((item) => item.text);
  assert.ok(actions.includes('▶️ Запустить (1)'));
  assert.ok(actions.includes('🗑 Очистить'));
  assert.ok(actions.includes('◀ Назад'));
  assert.ok(!keyboard.inline_keyboard.flat().some((item) => callbackOf(item).startsWith('i:')));
});

test('записи: иконка статуса по результату проверки', () => {
  const section = { key: 'R3-1|1.3.10', title: 'x', records: [
    { id: 'ТЗ5-0455', short: 'Ок' },
    { id: 'ТЗ5-0456', short: 'Частично' },
    { id: 'ТЗ5-0457', short: 'Отклонение' },
    { id: 'ТЗ5-0458', short: 'Не соответствует' },
    { id: 'ТЗ5-0459', short: 'Не проверено' },
  ] };
  const reports = new Map([
    ['ТЗ5-0455', { check: { status: 'соответствует' } }],
    ['ТЗ5-0456', { check: { status: 'соответствует частично' } }],
    ['ТЗ5-0457', { check: { status: 'отклонение' } }],
    ['ТЗ5-0458', { check: { status: 'не соответствует' } }],
    ['ТЗ5-0459', { check: { status: 'не проверено' } }],
  ]);
  const labels = recordsKeyboard(section, [], reports).inline_keyboard.slice(0, 5).map((row) => row[0].text);
  assert.deepEqual(labels, ['✅ Ок', '🟡 Частично', '🟠 Отклонение', '🔴 Не соответствует', '⚪ Не проверено']);
});

test('записи: краткий отчёт последней проверки в подписи для подсказки', () => {
  const section = { key: 'R3-1|1.3.10', title: 'x', records: [{ id: 'ТЗ5-0455', short: 'Кондиционеры', rule: 'правило' }] };
  const reports = new Map([
    ['ТЗ5-0455', { check: { status: 'не соответствует', summary: 'Вывод: занижено сечение.' } }],
  ]);
  const button = recordsKeyboard(section, [], reports).inline_keyboard[0][0];
  assert.equal(button.text, '🔴 Кондиционеры · Описание: правило · Краткий отчёт: Вывод: занижено сечение.');
});

test('карточка: отчёт проверки NW — кнопка «Отчёт»', () => {
  const entry = {
    run: { date: '15.12.2026' },
    check: { status: 'соответствует частично', summary: 'Факт: стяжка 40 мм' },
    documents: { report: 'ТЗ5-0455 — 7.3.pdf' },
    files: { report: true },
    times: { report: '15.12.2026 15:31' },
  };
  const card = reportCardKeyboard({ recordId: 'ТЗ5-0455', entry, partId: 'R3-1', number: '1.3.10', page: 0, marked: false }).inline_keyboard.flat();
  assert.ok(card.some((button) => button.text === '📄 Отчёт' && callbackOf(button) === 'd:ТЗ5-0455|0|R3-1|1.3.10|report'));
  assert.ok(card.some((button) => button.text === '▶️ Запустить' && callbackOf(button) === 'q:ТЗ5-0455'));
});

test('карточка: PDF, запуск, отметка и возврат к списку', () => {
  const entry = { run: { date: '05.12.2026' }, files: { protocol: true, appendix: true } };
  const keyboard = reportCardKeyboard({ recordId: 'ТЗ5-0455', entry, partId: 'R3-1', number: '1.3.10', page: 0, marked: false });
  const buttons = keyboard.inline_keyboard.flat();
  assert.ok(buttons.some((button) => button.text === '📄 Протокол' && callbackOf(button) === 'd:ТЗ5-0455|0|R3-1|1.3.10|protocol'));
  assert.ok(buttons.some((button) => button.text === '📄 Приложение' && callbackOf(button) === 'd:ТЗ5-0455|0|R3-1|1.3.10|appendix'));
  assert.ok(buttons.some((button) => button.text === '▶️ Запустить' && callbackOf(button) === 'q:ТЗ5-0455'));
  assert.ok(buttons.some((button) => button.text === 'ℹ️ Info' && callbackOf(button) === 'i:ТЗ5-0455|0|R3-1|1.3.10'));
  assert.ok(buttons.some((button) => button.text === '☐ Отметить' && callbackOf(button) === 't:ТЗ5-0455|0|R3-1|1.3.10'));
  assert.ok(buttons.some((button) => button.text === '◀ Назад' && callbackOf(button) === 's:R3-1|1.3.10|0'));
});

test('карточка без отчёта: PDF нет, отметка меняет подпись', () => {
  const keyboard = reportCardKeyboard({ recordId: 'ТЗ5-0455', entry: null, partId: 'R3-1', number: '1.3.10', page: 0, marked: true });
  const buttons = keyboard.inline_keyboard.flat();
  assert.ok(!buttons.some((button) => callbackOf(button).startsWith('d:')));
  assert.ok(buttons.some((button) => button.text === '☑ Снять отметку'));
});

test('записи: подпись содержит весь текст Info для всплывающей подсказки', () => {
  const section = { key: 'R3-1|1.3.10', title: 'Кондиционеры', records: [
    { id: 'ТЗ5-0455', short: 'Кондиционеры', quote: 'Требование длинное', rule: 'правило проверки' },
  ] };
  const button = recordsKeyboard(section, []).inline_keyboard.flat()[0];
  assert.equal(button.text, '⚪ Кондиционеры · Требование ТЗ: «Требование длинное» · Описание: правило проверки');
  assert.equal(callbackOf(button), 'r:ТЗ5-0455|0|R3-1|1.3.10');
});

test('адрес кнопки короче 64 байт', () => {
  const section = { key: 'R3-1|1.3.10', title: 'x', records: [{ id: 'ТЗ5-0455', short: 'y' }] };
  for (const button of recordsKeyboard(section, []).inline_keyboard.flat()) {
    assert.ok(Buffer.byteLength(callbackOf(button), 'utf8') <= 64, callbackOf(button));
  }
});
