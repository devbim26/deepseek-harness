// Клавиатуры бота: постоянная клавиатура, дома, части, разделы и записи с чекбоксами; адрес кнопки и его длина.
import test from 'node:test';
import assert from 'node:assert/strict';
import { callbackOf, housesKeyboard, mainKeyboard, partsKeyboard, recordsKeyboard, reportCardKeyboard, sectionsKeyboard } from '../bot/keyboard.mjs';

const PART = { id: 'R3-1', name: 'Глава 1. Архитектурные решения', short: 'Глава 1', sections: [
  { key: 'R3-1|1.3.10', title: 'Кондиционеры', records: [{ id: 'ТЗ5-0455', short: 'Кондиционеры' }] },
] };

test('меню: постоянная клавиатура с домом, проверками и стартом', () => {
  const keyboard = mainKeyboard();
  assert.deepEqual(keyboard.keyboard.map((row) => row.map((button) => button.text)), [['🏠 Дом', '📋 Проверки'], ['▶️ Старт']]);
  assert.equal(keyboard.resize_keyboard, true);
  assert.equal(keyboard.is_persistent, true);
});

test('дома: кнопка на каждый дом', () => {
  const keyboard = housesKeyboard([{ quarter: 'Квартал 7', houses: [{ name: '7.3' }] }]);
  const button = keyboard.inline_keyboard.flat()[0];
  assert.equal(button.text, '7.3');
  assert.equal(callbackOf(button), 'h:Квартал 7|7.3');
});

test('части: кнопка на каждую часть с полным названием', () => {
  const keyboard = partsKeyboard([PART]);
  const button = keyboard.inline_keyboard.flat()[0];
  assert.equal(button.text, 'Глава 1. Архитектурные решения');
  assert.equal(callbackOf(button), 'l:R3-1|0');
});

test('разделы: страница из восьми разделов и переход по страницам', () => {
  const part = { id: 'R1', short: 'Раздел 1', sections: Array.from({ length: 10 }, (unused, index) => ({ key: `R1|1.${index + 1}`, title: `Раздел 1.${index + 1}`, records: [] })) };
  const first = sectionsKeyboard(part, 0).inline_keyboard.flat();
  assert.equal(first.filter((button) => callbackOf(button).startsWith('s:')).length, 8);
  assert.ok(first.some((button) => callbackOf(button) === 's:R1|1.1|0'));
  const second = sectionsKeyboard(part, 1).inline_keyboard.flat();
  assert.ok(second.some((button) => callbackOf(button) === 's:R1|1.9|0'));
});

test('записи: кнопка записи на всю ширину, отчёт — отдельной строкой', () => {
  const section = { key: 'R3-1|1.3.10', title: 'Кондиционеры', records: [
    { id: 'ТЗ5-0455', short: 'Кондиционеры' },
    { id: 'ТЗ5-0456', short: 'Вентиляция' },
  ] };
  const keyboard = recordsKeyboard(section, ['ТЗ5-0455'], 0);
  const buttons = keyboard.inline_keyboard.flat();
  assert.equal(buttons[0].text, '☑ ТЗ5-0455 · Кондиционеры');
  assert.equal(callbackOf(buttons[0]), 'm:ТЗ5-0455|0|R3-1|1.3.10');
  assert.equal(buttons[1].text, '☐ ТЗ5-0456 · Вентиляция');
});

test('записи: наличие отчёта видно отдельной кнопкой с датой', () => {
  const section = { key: 'R3-1|1.3.10', title: 'x', records: [{ id: 'ТЗ5-0455', short: 'Кондиционеры' }] };
  const reports = new Map([['ТЗ5-0455', { run: { date: '05.12.2026' } }]]);
  const buttons = recordsKeyboard(section, [], 0, reports).inline_keyboard.flat();
  assert.equal(buttons[0].text, '☐ ТЗ5-0455 · Кондиционеры');
  assert.equal(buttons[1].text, '📄 Отчёт · 05.12.2026');
  assert.equal(callbackOf(buttons[1]), 'r:ТЗ5-0455|0|R3-1|1.3.10');
});

test('карточка: PDF, запуск, отметка и возврат к списку', () => {
  const entry = { run: { date: '05.12.2026' }, files: { protocol: true, appendix: true } };
  const keyboard = reportCardKeyboard({ recordId: 'ТЗ5-0455', entry, partId: 'R3-1', number: '1.3.10', page: 0, marked: false });
  const buttons = keyboard.inline_keyboard.flat();
  assert.ok(buttons.some((button) => button.text === '📄 Протокол' && callbackOf(button) === 'd:ТЗ5-0455|0|R3-1|1.3.10|protocol'));
  assert.ok(buttons.some((button) => button.text === '📄 Приложение' && callbackOf(button) === 'd:ТЗ5-0455|0|R3-1|1.3.10|appendix'));
  assert.ok(buttons.some((button) => button.text === '▶️ Запустить' && callbackOf(button) === 'q:ТЗ5-0455'));
  assert.ok(buttons.some((button) => button.text === '☐ Отметить' && callbackOf(button) === 't:ТЗ5-0455|0|R3-1|1.3.10'));
  assert.ok(buttons.some((button) => button.text === '◀ Назад' && callbackOf(button) === 's:R3-1|1.3.10|0'));
});

test('карточка без отчёта: PDF нет, отметка меняет подпись', () => {
  const keyboard = reportCardKeyboard({ recordId: 'ТЗ5-0455', entry: null, partId: 'R3-1', number: '1.3.10', page: 0, marked: true });
  const buttons = keyboard.inline_keyboard.flat();
  assert.ok(!buttons.some((button) => callbackOf(button).startsWith('d:')));
  assert.ok(buttons.some((button) => button.text === '☑ Снять отметку'));
});

test('записи: длинная формулировка усекается на кнопке', () => {
  const section = { key: 'R3-1|1.3.10', title: 'Кондиционеры', records: [
    { id: 'ТЗ5-0455', short: 'а'.repeat(100) },
  ] };
  const button = recordsKeyboard(section, [], 0).inline_keyboard.flat()[0];
  const short = button.text.slice(button.text.indexOf(' · ') + 3);
  assert.ok(Array.from(short).length <= 61, String(Array.from(short).length));
  assert.ok(short.endsWith('…'), short);
});

test('адрес кнопки короче 64 байт', () => {
  const section = { key: 'R3-1|1.3.10', title: 'x', records: [{ id: 'ТЗ5-0455', short: 'y' }] };
  for (const button of recordsKeyboard(section, [], 0).inline_keyboard.flat()) {
    assert.ok(Buffer.byteLength(callbackOf(button), 'utf8') <= 64, callbackOf(button));
  }
});
