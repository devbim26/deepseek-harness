import test from 'node:test';
import assert from 'node:assert/strict';
import { assignIds, matchKey, revOf } from '../lib.mjs';

const record = (section, quote, rule = 'правило', id) => ({ section, quote, rule, ...(id ? { id } : {}) });
const withIds = (records, ids) => records.map((item, i) => ({ ...item, id: ids[i] }));

test('ключ сопоставления не зависит от регистра, ё, пробелов и видов тире; правило различает записи', () => {
  assert.equal(matchKey('1.1', 'Высота — 2,5 м'), matchKey(' 1.1 ', 'высота - 2,5   м'));
  assert.notEqual(matchKey('1.1', 'цитата', 'правило А'), matchKey('1.1', 'цитата', 'правило Б'));
});

test('запись, вставленная в середину, получает следующий номер — остальные не сдвигаются; удаление не меняет остальных', () => {
  const first = [record('1.1', 'Цитата один'), record('1.1', 'Цитата два'), record('1.2', 'Цитата три')];
  const built = assignIds(5, first, []);
  assert.deepEqual(built, { ids: ['ТЗ5-0001', 'ТЗ5-0002', 'ТЗ5-0003'], fresh: 3 });
  const ledger = withIds(first, built.ids);
  assert.deepEqual(assignIds(5, first, ledger), { ids: built.ids, fresh: 0 });
  assert.deepEqual(assignIds(5, [first[0], record('1.1', 'Цитата новая'), first[1], first[2]], ledger), { ids: ['ТЗ5-0001', 'ТЗ5-0004', 'ТЗ5-0002', 'ТЗ5-0003'], fresh: 1 });
  assert.deepEqual(assignIds(5, [first[0], first[2]], ledger), { ids: ['ТЗ5-0001', 'ТЗ5-0003'], fresh: 0 });
});

test('новые номера продолжают нумерацию своей ревизии; номера другой ревизии её не занимают', () => {
  const ledger = [record('1.1', 'Перенесённая', 'правило', 'ТЗ5-0100'), record('2.1', 'Своя', 'правило', 'ТЗ6-0001')];
  assert.deepEqual(assignIds(6, [record('1.1', 'Перенесённая'), record('2.1', 'Своя'), record('2.2', 'Новая')], ledger).ids, ['ТЗ5-0100', 'ТЗ6-0001', 'ТЗ6-0002']);
});

test('две записи с одной цитатой в пункте различаются правилом', () => {
  const pair = [record('1.1', 'Одна цитата', 'правило А'), record('1.1', 'Одна цитата', 'правило Б')];
  const ledger = withIds(pair, assignIds(5, pair, []).ids);
  assert.deepEqual(assignIds(5, [pair[1], pair[0]], ledger).ids, ['ТЗ5-0002', 'ТЗ5-0001']);
});

test('изменённый текст правила не теряет идентификатор', () => {
  const ledger = withIds([record('1.1', 'Цитата один')], ['ТЗ5-0001']);
  assert.deepEqual(assignIds(5, [record('1.1', 'Цитата один', 'иное правило')], ledger).ids, ['ТЗ5-0001']);
});

test('явная связь сохраняет идентификатор прежней записи', () => {
  assert.deepEqual(assignIds(6, [record('1.1', 'Новая формулировка', 'правило', 'ТЗ5-0100')], []).ids, ['ТЗ5-0100']);
});

test('rev: прежняя цитата сохраняет ревизию формулировки, новая даёт ревизию сборки', () => {
  const previous = { quote: 'Высота — 2,5 м', rev: 5 };
  assert.equal(revOf({ quote: 'высота - 2,5 м' }, previous, 6), 5);
  assert.equal(revOf({ quote: 'Высота — 2,8 м' }, previous, 6), 6);
  assert.equal(revOf({ quote: 'Новая цитата' }, undefined, 6), 6);
});
