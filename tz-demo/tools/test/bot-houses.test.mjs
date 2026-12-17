// Дома бота: нормализация имён, слияние со статическими домами и раздел из документа drawing5.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  domainOfSection, drawingHouseName, housesFromDrawing5, mergeHouses, normalizeHouseName, normalizeQuarterName, sameName,
  sectionFromDocument, sectionsFromDrawing5,
} from '../bot/houses.mjs';

test('квартал: номер, «кв.» и «Квартал N» приводятся к одному виду', () => {
  assert.equal(normalizeQuarterName('8'), 'Квартал 8');
  assert.equal(normalizeQuarterName('8 кв.'), 'Квартал 8');
  assert.equal(normalizeQuarterName('квартал 8'), 'Квартал 8');
  assert.equal(normalizeQuarterName('  Квартал  8  '), 'Квартал 8');
  assert.equal(normalizeQuarterName('Северный'), 'Северный');
  assert.equal(normalizeQuarterName(''), '');
});

test('дом: имя без префикса «Здание» и имя здания для «Чертежей»', () => {
  assert.equal(normalizeHouseName(' 8.1 '), '8.1');
  assert.equal(normalizeHouseName('Здание 8.1'), '8.1');
  assert.equal(normalizeHouseName('здание  8.1'), '8.1');
  assert.equal(normalizeHouseName(''), '');
  assert.equal(drawingHouseName('8.1'), 'Здание 8.1');
  assert.equal(sameName('Квартал 7', 'квартал 7'), true);
  assert.equal(sameName('7.3', '8.1'), false);
});

test('слияние домов: добавленный дом попадает в свой квартал и не дублируется', () => {
  const base = [{ quarter: 'Квартал 7', houses: [{ name: '7.3', sections: [{ mark: 'АР' }] }] }];
  const saved = [
    { quarter: 'Квартал 8', name: '8.1', sections: [{ mark: 'ОВ' }] },
    { quarter: 'Квартал 7', name: '7.4', sections: [] },
    { quarter: 'Квартал 8', name: '8.1', sections: [{ mark: 'АР' }] },
    { quarter: '', name: 'x', sections: [] },
  ];
  const merged = mergeHouses(base, saved);
  assert.deepEqual(merged.map((item) => item.quarter), ['Квартал 7', 'Квартал 8']);
  assert.deepEqual(merged[0].houses.map((item) => item.name), ['7.3', '7.4']);
  assert.deepEqual(merged[1].houses.map((item) => item.name), ['8.1']);
  assert.equal(merged[1].houses[0].sections[0].mark, 'ОВ');
  assert.equal(base[0].houses.length, 1, 'исходный список не меняется');
});

test('раздел из документа: марка, домен, версия и число листов', () => {
  assert.equal(domainOfSection('КЖ1'), 'КР');
  assert.equal(domainOfSection('ар'), 'АР');
  assert.equal(domainOfSection(''), 'Прочее');
  const section = sectionFromDocument({
    document_id: 'doc_1', name: '8.1-АР.pdf', section_name: 'АР',
    version_label: 'v2', sheets_total: 12,
  });
  assert.deepEqual(section, {
    mark: 'АР',
    domain: 'АР',
    files: [{ label: 'v2', sheets: 12, file: '8.1-АР.pdf', documentId: 'doc_1' }],
  });
  const empty = sectionFromDocument({ status: 'ready' });
  assert.equal(empty.mark, 'Прочее');
  assert.equal(empty.files[0].sheets, 0);
});

test('разделы и дома из drawing5: версии комплектов и нормализованные имена домов', () => {
  const sections = sectionsFromDrawing5([
    {
      section_id: 'ar', name: 'АР', current_document_id: 'd2', versions: [
        { document_id: 'd1', version: 'v1', name: 'АР.pdf', status: 'ready', sheets_total: 100 },
        { document_id: 'd2', version: 'v2', name: 'АР изм.1.pdf', status: 'processing', sheets_total: null },
      ],
    },
    { section_id: 'misc', name: 'Прочее', versions: [] },
  ]);
  assert.deepEqual(sections, [{
    mark: 'АР', domain: 'АР',
    files: [
      { label: 'v1', sheets: 100, file: 'АР.pdf', documentId: 'd1' },
      { label: 'v2', sheets: 0, file: 'АР изм.1.pdf', documentId: 'd2' },
    ],
  }]);
  const houses = housesFromDrawing5(
    [{ development_id: 'dev_1', name: 'Квартал 1' }, { development_id: 'dev_7', name: 'Квартал 7' }],
    [{ developmentId: 'dev_1', houses: [{ house_id: 'h11', name: 'Здание 1.1' }] }, { developmentId: 'dev_7', houses: [] }],
  );
  assert.deepEqual(houses.map((group) => [group.quarter, group.houses.map((item) => [item.name, item.houseId, item.developmentId])]), [
    ['Квартал 1', [['1.1', 'h11', 'dev_1']]],
    ['Квартал 7', []],
  ]);
});
