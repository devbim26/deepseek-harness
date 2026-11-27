import test from 'node:test';
import assert from 'node:assert/strict';
import { indexSource, pageRanges, placeQuote, titleOf } from '../lib.mjs';
import { BASE_LINES, revisionOf } from './fixture.mjs';

const source = indexSource(BASE_LINES, revisionOf());
const item = (part, section) => ({ part, section });

test('страница и часть строки', () => {
  assert.equal(source.pageOf(5), 1);
  assert.equal(source.pageOf(10), 2);
  assert.equal(source.partOf(5), 'R1');
  assert.equal(source.partOf(11), 'R3');
  assert.equal(source.partOf(14), 'R4');
});

test('пункт строки: заголовок, вступление главы, заголовок с точкой, пункт-список', () => {
  assert.deepEqual(source.itemOf(6), item('R1', '1.1'));
  assert.deepEqual(source.itemOf(9), item('R3', 'ГЛ3'));
  assert.deepEqual(source.itemOf(11), item('R3', '3.1'));
  assert.deepEqual(source.itemOf(12), item('R3', '3.2'));
  assert.deepEqual(source.itemOf(13), item('R4', '4.1'));
  assert.deepEqual(source.itemOf(14), item('R4', '4.2'));
});

test('строки пункта и части', () => {
  assert.deepEqual(source.itemLines(item('R3', '3.1')), { first: 10, last: 11 });
  assert.deepEqual(source.itemLines(item('R3', 'ГЛ3')), { first: 8, last: 9 });
  assert.equal(source.itemLines(item('R3', '3.9')), null);
  assert.deepEqual(source.partLines('R3'), { first: 8, last: 12 });
});

test('оглавление, ожидаемые страницы и название пункта', () => {
  const revision = revisionOf();
  assert.deepEqual(source.titles.get('1.1'), { title: 'Основания для проектирования', page: 1 });
  assert.deepEqual(pageRanges(revision, source, '1.1'), [[1, 1], [1, 1]]);
  assert.deepEqual(pageRanges(revision, source, '4.2'), [[2, 2]]);
  assert.deepEqual(pageRanges(revision, source, '3.1'), []);
  assert.equal(titleOf(revision, source, 'R1', '1.1'), 'Основания для проектирования');
  assert.equal(titleOf(revision, source, 'R1', '1.9'), '');
  assert.equal(titleOf(revision, source, 'R4', '4.2'), 'Чек-лист согласований с Заказчиком');
  assert.equal(titleOf(revision, source, 'R3', '3.1'), '');
});

test('вхождение цитаты: строка, страница, пункт; отсутствие цитаты', () => {
  const found = source.locateAll('Радиаторы стальные.');
  assert.deepEqual(found.map(({ line, page, part, item }) => ({ line, page, part, item })), [{ line: 12, page: 2, part: 'R3', item: item('R3', '3.2') }]);
  assert.equal(source.locateAll('нет такой цитаты').length, 0);
  assert.equal(placeQuote(revisionOf(), source, '3.1', 'нет такой цитаты'), null);
  // Регистр и пробельные символы на поиск не влияют.
  assert.equal(placeQuote(revisionOf(), source, '3.2', '  РАДИАТОРЫ   стальные.').line, 12);
});

test('номера страниц: не все найдены — ошибка называет ревизию', () => {
  const lines = BASE_LINES.slice();
  lines[14] = '';
  assert.throws(() => indexSource(lines, revisionOf()), /Ревизия 6: не найдены все номера страниц: последнее 1, ожидалось 2/);
});
