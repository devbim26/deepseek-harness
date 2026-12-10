import test from 'node:test';
import assert from 'node:assert/strict';
import { STRUCTURED_MARKER, STRUCTURED_PART, structuredHtml } from '../structured.mjs';

const TEMPLATE = '<script>\n/*__STRUCTURED_DATA__*/\n</script>';
const MANIFEST = { n: 5, name: 'ТЗ по жилым домам', date: '06.08.2026', pages: 292, firstTextPage: 6, textPages: 47, appendices: 38 };
const FIELDS = ['id', 'section', 'title', 'page', 'domain', 'cls', 'severity', 'approval', 'short', 'rule', 'quote'];
const DEMO = { verdict: 'pass', fact: 'Отсутствует', evidence: '7.3-АР изм. 5 · лист 5', note: '' };

function makeRecord(overrides = {}) {
  return {
    id: 'ТЗ5-0116', rev: 5, section: '1.1', title: 'Требования к объемно-планировочным решениям',
    part: STRUCTURED_PART, partName: 'Глава 1. Архитектурные решения', page: 12,
    domain: 'АР', cls: 'D', method: 'process', severity: 'approval', approval: true,
    short: 'Объёмно-планировочные решения согласованы с Заказчиком',
    rule: 'согласовано(Заказчик; объёмно-планировочные решения)',
    quote: 'Объемно-планировочные решения согласовать с Заказчиком',
    ...overrides,
  };
}

function makeRevision(records = [makeRecord()]) {
  return {
    n: 5,
    parts: [
      { id: 'R1', name: 'Раздел 1 «Общие данные»', short: 'Раздел 1', topic: 'Общие данные' },
      { id: STRUCTURED_PART, name: 'Глава 1. Архитектурные решения', short: 'Глава 1', topic: 'Архитектурные решения' },
    ],
    outline: [{ key: STRUCTURED_PART, num: 'Глава 1', title: 'Архитектурные решения', page: 12, children: [] }],
    records,
  };
}

function payloadOf(html) {
  const match = /^<script>\nconst DATA = (.*);\n<\/script>$/.exec(html);
  assert.ok(match, 'маркер заменён одним объявлением DATA');
  return JSON.parse(match[1]);
}

test('выбирается только Глава 1, порядок и исходный объект сохраняются', () => {
  const first = makeRecord({ demo: { ...DEMO, ignored: 'не проецируется' } });
  const second = makeRecord({ id: 'ТЗ5-0117', section: '1.1.1', title: '', short: 'Вторая запись' });
  const foreign = makeRecord({ id: 'ТЗ5-0001', part: 'R1', section: '1.1' });
  const revision = makeRevision([foreign, first, second]);
  const before = structuredClone(revision);
  const data = payloadOf(structuredHtml(TEMPLATE, revision, MANIFEST));
  assert.deepEqual(data.revision, MANIFEST);
  assert.deepEqual(data.part, { id: STRUCTURED_PART, name: 'Глава 1. Архитектурные решения', short: 'Глава 1', topic: 'Архитектурные решения' });
  assert.equal(data.outline.key, STRUCTURED_PART);
  assert.deepEqual(data.records.map((record) => record.id), ['ТЗ5-0116', 'ТЗ5-0117']);
  assert.deepEqual(Object.keys(data.records[0]), [...FIELDS, 'demo']);
  assert.deepEqual(Object.keys(data.records[1]), FIELDS);
  assert.deepEqual(data.records[0].demo, DEMO);
  assert.equal('demo' in data.records[1], false);
  assert.equal('part' in data.records[0], false);
  assert.deepEqual(revision, before);
});

for (const verdict of ['pass', 'fail', 'na']) {
  test(`проецируется вердикт ${verdict}`, () => {
    const data = payloadOf(structuredHtml(TEMPLATE, makeRevision([makeRecord({ demo: { ...DEMO, verdict } })]), MANIFEST));
    assert.equal(data.records[0].demo.verdict, verdict);
  });
}

test('запись без demo остаётся допустимой', () => {
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision(), MANIFEST));
  assert.equal('demo' in data.records[0], false);
});

test('дата последней проверки присоединяется к записи по id', () => {
  const record = makeRecord({ demo: { ...DEMO } });
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision([record]), MANIFEST, { lastChecks: { [record.id]: '26.11.2026' } }));
  assert.equal(data.records[0].lastCheck, '26.11.2026');
  assert.deepEqual(Object.keys(data.records[0]), [...FIELDS, 'demo', 'lastCheck']);
});

test('запись без прогона не получает дату последней проверки', () => {
  const record = makeRecord();
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision([record]), MANIFEST, { lastChecks: { 'ТЗ5-9999': '26.11.2026' } }));
  assert.equal('lastCheck' in data.records[0], false);
});

for (const [name, lastChecks, expected] of [
  ['lastChecks массив', [], /lastChecks/],
  ['некалендарная дата lastChecks', { 'ТЗ5-0116': '31.02.2026' }, /lastChecks/],
  ['пустой id lastChecks', { '': '26.11.2026' }, /lastChecks/],
]) {
  test(`сборка отклоняется: ${name}`, () => {
    assert.throws(() => structuredHtml(TEMPLATE, makeRevision(), MANIFEST, { lastChecks }), expected);
  });
}

test('символ < не попадает во встроенный JSON без экранирования', () => {
  const record = makeRecord({ short: 'Порог < 2 </script>', demo: { ...DEMO, evidence: 'лист < 5 </script>' } });
  const html = structuredHtml(TEMPLATE, makeRevision([record]), MANIFEST);
  assert.ok(html.includes('Порог \\u003c 2 \\u003c/script>'));
  assert.ok(html.includes('лист \\u003c 5 \\u003c/script>'));
  assert.equal(html.includes('Порог < 2 </script>'), false);
  assert.equal(html.includes('лист < 5 </script>'), false);
});

test('пустой title допустим', () => {
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision([makeRecord({ title: '' })]), MANIFEST));
  assert.equal(data.records[0].title, '');
});

const invalidCases = [
  ['нет части', (revision) => { revision.parts = []; }, TEMPLATE, /нет части R3-1/],
  ['нет корня оглавления', (revision) => { revision.outline = []; }, TEMPLATE, /нет корня оглавления R3-1/],
  ['нет записей', (revision) => { revision.records = [makeRecord({ part: 'R1' })]; }, TEMPLATE, /нет записей части R3-1/],
  ['нет маркера', () => {}, '<script></script>', /нет маркера/],
  ['title не строка', (revision) => { revision.records[0].title = null; }, TEMPLATE, /title/],
  ['page не положительное целое', (revision) => { revision.records[0].page = 0; }, TEMPLATE, /page/],
  ['approval не boolean', (revision) => { revision.records[0].approval = null; }, TEMPLATE, /approval/],
  ['неизвестный класс', (revision) => { revision.records[0].cls = 'F'; }, TEMPLATE, /cls/],
  ['неизвестная критичность', (revision) => { revision.records[0].severity = 'other'; }, TEMPLATE, /severity/],
  ['demo null', (revision) => { revision.records[0].demo = null; }, TEMPLATE, /ТЗ5-0116.*demo/],
  ['demo массив', (revision) => { revision.records[0].demo = []; }, TEMPLATE, /ТЗ5-0116.*demo/],
  ['неизвестный demo.verdict', (revision) => { revision.records[0].demo = { ...DEMO, verdict: 'other' }; }, TEMPLATE, /ТЗ5-0116.*verdict/],
  ['пустой demo.fact', (revision) => { revision.records[0].demo = { ...DEMO, fact: ' ' }; }, TEMPLATE, /ТЗ5-0116.*fact/],
  ['нетекстовый demo.evidence', (revision) => { revision.records[0].demo = { ...DEMO, evidence: 5 }; }, TEMPLATE, /ТЗ5-0116.*evidence/],
  ['нетекстовый demo.note', (revision) => { revision.records[0].demo = { ...DEMO, note: null }; }, TEMPLATE, /ТЗ5-0116.*note/],
];
for (const [name, mutate, template, expected] of invalidCases) {
  test(`сборка отклоняется: ${name}`, () => {
    const revision = makeRevision();
    mutate(revision);
    assert.throws(() => structuredHtml(template, revision, MANIFEST), expected);
  });
}

for (const field of ['id', 'section', 'domain', 'cls', 'severity', 'short', 'rule', 'quote']) {
  test(`сборка отклоняет пустое ${field}`, () => {
    const revision = makeRevision();
    revision.records[0][field] = '';
    assert.throws(() => structuredHtml(TEMPLATE, revision, MANIFEST), new RegExp(field));
  });
}

test('константы принадлежат согласованному шаблону', () => {
  assert.equal(STRUCTURED_PART, 'R3-1');
  assert.equal(STRUCTURED_MARKER, '/*__STRUCTURED_DATA__*/');
});
