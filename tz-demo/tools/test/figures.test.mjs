import test from 'node:test';
import assert from 'node:assert/strict';
import { bindFigures, figurePlace, headingTitle, quoteInItems } from '../lib.mjs';

const figures = () => ([
  { id: 'p1-1', beside: [10, 11], above: 9, below: 12 },
  { id: 'p1-2', beside: [], above: 30, below: 40 },
  { id: 'p1-3', beside: [], above: 200, below: 210 },
]);
const items = () => ([
  { type: 'heading', section: '1.1', raw: 'Основания', line: 8 },
  { type: 'p', lines: [9, 10, 11], text: 'Решение Мингорисполкома от 24.06.2021 № 1833', bullet: false },
  { type: 'p', lines: [12], text: 'Проектирование двухстадийное.', bullet: false },
  { type: 'label', text: 'Класс энергетической эффективности', line: 29 },
  { type: 'p', lines: [30], text: '«В»', bullet: false },
  { type: 'p', lines: [40], text: 'Класс «В» подтверждён расчётом.', bullet: false },
]);

test('bindFigures: автоматическая привязка по строкам рядом с картинкой', () => {
  const records = [{ id: 'ТЗ6-0001', line: 10 }, { id: 'ТЗ6-0002', line: 15 }];
  const bound = bindFigures(figures(), records);
  assert.deepEqual([...bound.get('p1-1')], ['ТЗ6-0001']);
  assert.deepEqual([...bound.get('p1-2')], []);
});

test('bindFigures: ручная запись заменяет автоматическую', () => {
  const records = [{ id: 'ТЗ6-0001', line: 10 }];
  const bound = bindFigures(figures(), records, { 'p1-1': ['ТЗ6-0009'] });
  assert.deepEqual([...bound.get('p1-1')], ['ТЗ6-0009']);
});

test('bindFigures: ручная привязка к неизвестной картинке останавливает сборку', () => {
  assert.throws(() => bindFigures(figures(), [], { 'p9-9': ['ТЗ6-0001'] }), /p9-9/);
});

test('figurePlace: обтекаемая текстом — float со строкой абзаца', () => {
  assert.deepEqual(figurePlace(figures()[0], items()), { place: 'float', line: 9 });
});

test('figurePlace: между абзацами — after под абзацем над ней', () => {
  assert.deepEqual(figurePlace(figures()[1], items()), { place: 'after', line: 30 });
});

test('figurePlace: до абзаца под ней — before', () => {
  const shifted = { id: 'p1-4', beside: [], above: null, below: 30 };
  assert.deepEqual(figurePlace(shifted, items()), { place: 'before', line: 30 });
});

test('figurePlace: места в блоке нет — null', () => {
  assert.equal(figurePlace(figures()[2], items()), null);
});

test('quoteInItems: цитата в одном абзаце; подписи и заголовки не ищутся', () => {
  assert.equal(quoteInItems('Мингорисполкома от 24.06.2021', items()), true);
  assert.equal(quoteInItems('Класс энергетической эффективности', items()), false);
  assert.equal(quoteInItems('Основания', items()), false);
});

test('quoteInItems: цитата через границу абзацев и ненайденная', () => {
  assert.equal(quoteInItems('«В» Класс «В» подтверждён', items()), true);
  assert.equal(quoteInItems('нет такой цитаты', items()), false);
});

test('headingTitle: оглавление, затем запись, затем обрывки', () => {
  assert.equal(headingTitle('1.1', 'Основания для проектирования', 'по записи', 'обрывки'), 'Основания для проектирования');
  assert.equal(headingTitle('1.1', '', 'по записи', 'обрывки'), 'по записи');
  assert.equal(headingTitle('1.1', '', '  ', 'обрывки'), 'обрывки');
  assert.equal(headingTitle('1.1', '', '', ''), '');
});
