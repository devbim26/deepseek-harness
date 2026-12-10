// Дерево требований ТЗ и список домов: разбор файлов данных демо, группировка записей по разделам, поиск записи.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { currentRevision, findRecord, loadHouses, loadTree, partShort } from '../bot/tree.mjs';

const REGISTRY = [
  { id: 'ТЗ5-0001', part: 'R1', section: '1.1', title: 'Основания', page: 6, domain: 'Общие', cls: 'C', severity: 'blocking', short: 'Основание', rule: 'правило 1', quote: 'цитата 1' },
  { id: 'ТЗ5-0002', part: 'R1', section: '1.1', title: 'Двухстадийное', page: 6, domain: 'Общие', cls: 'C', severity: 'blocking', short: 'Двухстадийное', rule: 'правило 2', quote: 'цитата 2' },
  { id: 'ТЗ5-0003', part: 'R3-1', section: '1.3.10', title: 'Кондиционеры', page: 40, domain: 'АР', cls: 'B', severity: 'recommended', short: 'Кондиционеры', rule: 'правило 3', quote: 'цитата 3' },
];

const CONFIG = {
  parts: [{ id: 'R1', name: 'Раздел 1 «Общие данные»' }, { id: 'R3-1', name: 'Глава 1. Архитектурные решения' }],
  outlineTitles: { 'R3-1|1.3.10': 'Кондиционеры' },
};

const BUILDINGS = [{
  name: 'Квартал 7',
  houses: [{ name: '7.3', sections: [{ mark: 'АР', domain: 'АР', files: [{ label: 'выпуск', sheets: 100, file: 'a.pdf' }] }] }],
}];

const fixture = () => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-tree-'));
  mkdirSync(join(dir, 'revisions', '5'), { recursive: true });
  writeFileSync(join(dir, 'revisions', '5', 'registry.json'), JSON.stringify(REGISTRY));
  writeFileSync(join(dir, 'revisions', '5', 'config.json'), JSON.stringify(CONFIG));
  writeFileSync(join(dir, 'buildings.json'), JSON.stringify(BUILDINGS));
  writeFileSync(join(dir, 'tz-revisions.json'), JSON.stringify([{ n: 4, name: 'старая' }, { n: 5, name: 'ТЗ по жилым домам' }]));
  return dir;
};

test('дерево: части в порядке конфигурации, записи сгруппированы по разделам', (t) => {
  const dir = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tree = loadTree({ dataDir: dir, revision: 5 });
  assert.deepEqual(tree.parts.map((part) => part.id), ['R1', 'R3-1']);
  assert.equal(tree.parts[0].sections.length, 1);
  assert.equal(tree.parts[0].sections[0].key, 'R1|1.1');
  assert.deepEqual(tree.parts[0].sections[0].records.map((record) => record.id), ['ТЗ5-0001', 'ТЗ5-0002']);
  assert.equal(tree.parts[0].sections[0].title, 'Основания');
});

test('дерево: название раздела берётся из outlineTitles по ключу части и раздела', (t) => {
  const dir = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tree = loadTree({ dataDir: dir, revision: 5 });
  assert.equal(tree.parts[1].sections[0].title, 'Кондиционеры');
});

test('короткое имя части: «Глава 1» и «Раздел 1»', () => {
  assert.equal(partShort('Глава 1. Архитектурные решения', 'R3-1'), 'Глава 1');
  assert.equal(partShort('Раздел 1 «Общие данные»', 'R1'), 'Раздел 1');
  assert.equal(partShort('Что-то другое', 'R9'), 'R9');
});

test('поиск записи по идентификатору ищет по всему дереву', (t) => {
  const dir = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tree = loadTree({ dataDir: dir, revision: 5 });
  assert.equal(findRecord(tree, 'ТЗ5-0003')?.section, '1.3.10');
  assert.equal(findRecord(tree, 'ТЗ5-9999'), null);
});

test('дома: квартал и дом со разделами и файлами', (t) => {
  const dir = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const houses = loadHouses(dir);
  assert.equal(houses[0].quarter, 'Квартал 7');
  assert.equal(houses[0].houses[0].name, '7.3');
  assert.equal(houses[0].houses[0].sections[0].files[0].sheets, 100);
});

test('текущая ревизия — последняя в манифесте', (t) => {
  const dir = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(currentRevision(dir), 5);
});

test('отсутствующий файл реестра — ошибка с путём', (t) => {
  const dir = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  rmSync(join(dir, 'revisions', '5', 'registry.json'));
  assert.throws(() => loadTree({ dataDir: dir, revision: 5 }), /registry\.json/);
});
