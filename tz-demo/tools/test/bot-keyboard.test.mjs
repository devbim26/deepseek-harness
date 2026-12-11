// Клавиатуры бота: постоянная клавиатура, дома, части, разделы и записи с чекбоксами; адрес кнопки и его длина.
import test from 'node:test';
import assert from 'node:assert/strict';
import { callbackOf, housesKeyboard, mainKeyboard, partsKeyboard, recordsKeyboard, sectionsKeyboard } from '../bot/keyboard.mjs';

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

test('части: кнопка на каждую часть с коротким именем', () => {
  const keyboard = partsKeyboard([PART]);
  const button = keyboard.inline_keyboard.flat()[0];
  assert.equal(button.text, 'Глава 1');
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

test('записи: отмеченная помечена знаком, адрес несёт раздел и страницу', () => {
  const section = { key: 'R3-1|1.3.10', title: 'Кондиционеры', records: [
    { id: 'ТЗ5-0455', short: 'Кондиционеры' },
    { id: 'ТЗ5-0456', short: 'Вентиляция' },
  ] };
  const keyboard = recordsKeyboard(section, ['ТЗ5-0455'], 0);
  const buttons = keyboard.inline_keyboard.flat();
  assert.equal(buttons[0].text, '☑ ТЗ5-0455 · Кондиционеры');
  assert.equal(buttons[1].text, '☐ ТЗ5-0456 · Вентиляция');
  assert.equal(callbackOf(buttons[0]), 'm:ТЗ5-0455|0|R3-1|1.3.10');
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
