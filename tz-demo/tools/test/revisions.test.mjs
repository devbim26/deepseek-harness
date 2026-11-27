import test from 'node:test';
import assert from 'node:assert/strict';
import { carryRecords, diffRevisions, indexSource, suggestLines } from '../lib.mjs';
import { BASE_LINES, revisionOf } from './fixture.mjs';

test('виды изменений определяются сравнением по id', () => {
  const prev = [
    { id: 'ТЗ5-0001', rev: 5, part: 'R1', section: '1.1', page: 1 },
    { id: 'ТЗ5-0002', rev: 5, part: 'R1', section: '1.1', page: 1 },
    { id: 'ТЗ5-0003', rev: 5, part: 'R3', section: '3.1', page: 2 },
    { id: 'ТЗ5-0004', rev: 5, part: 'R3', section: '3.2', page: 2 },
    { id: 'ТЗ5-0005', rev: 5, part: 'R3', section: '3.2', page: 2 },
  ];
  const next = [
    { id: 'ТЗ5-0003', rev: 5, part: 'R3', section: '3.2', page: 2 },
    { id: 'ТЗ6-0001', rev: 6, part: 'R3', section: '3.2', page: 2 },
    { id: 'ТЗ5-0001', rev: 5, part: 'R1', section: '1.1', page: 1 },
    { id: 'ТЗ5-0002', rev: 6, part: 'R1', section: '1.1', page: 1 },
    { id: 'ТЗ5-0004', rev: 5, part: 'R3', section: '3.2', page: 3 },
  ];
  assert.deepEqual(diffRevisions(prev, next, 6).map((row) => [row.id, row.change]), [
    ['ТЗ5-0003', 'moved'], ['ТЗ6-0001', 'added'], ['ТЗ5-0001', 'same'], ['ТЗ5-0002', 'changed'], ['ТЗ5-0004', 'moved'], ['ТЗ5-0005', 'removed'],
  ]);
});

// Прежний реестр по BASE_LINES; новый текст: формулировка изменена, цитата ушла в другой пункт,
// цитата найдена в двух других пунктах, требование исключено.
const markup = (id, section, quote) => ({ id, section, quote, domain: 'ОВ', cls: 'B', severity: 'blocking', approval: false, short: `Формулировка ${id}`, rule: `Правило ${id}` });
const prevRecords = [
  markup('ТЗ5-0001', '1.1', 'Решение Мингорисполкома от 24.06.2021 № 1833'),
  markup('ТЗ5-0002', '1.1', 'Проектирование двухстадийное.'),
  markup('ТЗ5-0003', '3.1', 'Температура теплоносителя 90-70 °C'),
  markup('ТЗ5-0004', '3.1', 'Учет тепла поквартирный.'),
  markup('ТЗ5-0005', '3.2', 'Радиаторы стальные.'),
  markup('ТЗ5-0006', 'ГЛ3', 'Инженерные системы разрабатывать согласно ТУ и ТТ.'),
];
const nextLines = BASE_LINES.slice();
nextLines[5] = '                        Проектирование одностадийное.';
nextLines[8] = 'Глава 3. Общие требования   Инженерные системы разрабатывать по техническим условиям.';
nextLines[9] = '3.1 Теплоснабжение    Радиаторы стальные.';
nextLines[10] = '                        Температура теплоносителя 90-70 °C.';
nextLines[11] = '3.2. Отопление         Учет тепла поквартирный.';
nextLines[12] = 'РАЗДЕЛ 4 «Чек –      1.Радиаторы стальные. Предоставлять на согласование узел крепления';

test('перенос: без изменений — в том же пункте, перенесено — в другом, остальное — на разбор', () => {
  const revision = revisionOf();
  const { carried, review } = carryRecords({ prevRecords, prevSource: indexSource(BASE_LINES, revision), prevRevision: revision, nextSource: indexSource(nextLines, revision) });
  assert.deepEqual(carried.map(({ record, change }) => [record.id, record.section, change]), [
    ['ТЗ5-0001', '1.1', 'same'], ['ТЗ5-0003', '3.1', 'same'], ['ТЗ5-0004', '3.2', 'moved'],
  ]);
  assert.deepEqual(carried[2].record, markup('ТЗ5-0004', '3.2', 'Учет тепла поквартирный.'));
  assert.deepEqual(review.map(({ record, found }) => [record.id, found]), [
    ['ТЗ5-0002', []],
    ['ТЗ5-0005', [{ part: 'R3', section: '3.1' }, { part: 'R4', section: '4.1' }]],
    ['ТЗ5-0006', []],
  ]);
});

test('ближайшие строки: сходство по словам, не ниже 0,5, по убыванию; пара соседних строк — тоже кандидат', () => {
  const rows = [
    { line: 5, text: 'Решение Мингорисполкома от 24.06.2021 № 1833' },
    { line: 6, text: 'Проектирование одностадийное.' },
    { line: 7, text: 'Проектирование двухстадийное и посекционное.' },
  ];
  assert.deepEqual(suggestLines('Проектирование двухстадийное.', rows).map(({ line, score }) => [line, Number(score.toFixed(2))]), [[7, 0.67], [6, 0.57], [6, 0.5]]);
  assert.deepEqual(suggestLines('Крыльца выполнить из бетона.', rows), []);
});
