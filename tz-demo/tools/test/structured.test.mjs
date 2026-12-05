import test from 'node:test';
import assert from 'node:assert/strict';
import { STRUCTURED_MARKER, STRUCTURED_PART, structuredHtml } from '../structured.mjs';

const TEMPLATE = '<script>\n/*__STRUCTURED_DATA__*/\n</script>';
const MANIFEST = { n: 5, name: 'ТЗ по жилым домам', date: '06.08.2026', pages: 292, firstTextPage: 6, textPages: 47, appendices: 38 };
const FIELDS = ['id', 'section', 'title', 'page', 'domain', 'cls', 'severity', 'approval', 'short', 'rule', 'quote'];
const RESULT_FIELDS = ['verdict', 'fact', 'evidence', 'note', 'jobId', 'answer', 'crops'];
const RESULT_ID = 'ТЗ5-0116';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

function makeRecord(overrides = {}) {
  return {
    id: RESULT_ID, rev: 5, section: '1.1', title: 'Требования к объемно-планировочным решениям',
    part: STRUCTURED_PART, partName: 'Глава 1. Архитектурные решения', page: 12,
    domain: 'АР', cls: 'D', method: 'process', severity: 'approval', approval: true,
    short: 'Объёмно-планировочные решения согласованы с Заказчиком',
    rule: 'согласовано(Заказчик; объёмно-планировочные решения)',
    quote: 'Объемно-планировочные решения согласовать с Заказчиком',
    ...overrides,
  };
}

function makeResult(overrides = {}) {
  return {
    id: RESULT_ID,
    verdict: 'partial',
    fact: '2,70 м',
    evidence: 'АР · лист 14',
    note: '',
    jobId: 'job-1',
    answer: 'Соответствует частично',
    crops: [],
    ...overrides,
  };
}

function makeOutline() {
  return {
    key: STRUCTURED_PART, num: 'Глава 1', title: 'Архитектурные решения', page: 12,
    children: [
      { key: `${STRUCTURED_PART}|1.1`, num: '1.1', title: 'Объёмно-планировочные решения', page: 12, children: [] },
      { key: `${STRUCTURED_PART}|1.1.1`, num: '1.1.1', title: 'Вложенный пункт', page: 13, children: [] },
      { key: `${STRUCTURED_PART}|1.2`, num: '1.2', title: 'Пункт без записей', page: 14, children: [] },
    ],
  };
}

function makeRevision(records = [makeRecord()]) {
  return {
    n: 5,
    parts: [
      { id: 'R1', name: 'Раздел 1 «Общие данные»', short: 'Раздел 1', topic: 'Общие данные' },
      { id: STRUCTURED_PART, name: 'Глава 1. Архитектурные решения', short: 'Глава 1', topic: 'Архитектурные решения' },
    ],
    outline: [makeOutline()],
    records,
  };
}

function payloadOf(html) {
  const match = /^<script>\nconst DATA = (.*);\n<\/script>$/.exec(html);
  assert.ok(match, 'маркер заменён одним объявлением DATA');
  return JSON.parse(match[1]);
}

test('проецируются настройка и reviewed-результат, counts учитывает всё поддерево без мутации входов', () => {
  const first = makeRecord({ demo: { verdict: 'pass', fact: 'Устаревшее демо', evidence: 'лист 5', note: '', ignored: 'не проецируется' } });
  const second = makeRecord({ id: 'ТЗ5-0117', section: '1.1.1', title: '', short: 'Вторая запись' });
  const foreign = makeRecord({ id: 'ТЗ5-0001', part: 'R1', section: '1.1' });
  const revision = makeRevision([foreign, first, second]);
  const reviewed = makeResult();
  const options = { configuredIds: [RESULT_ID], results: [{ ...reviewed, ignored: 'не проецируется' }] };
  const revisionBefore = structuredClone(revision);
  const optionsBefore = structuredClone(options);

  const data = payloadOf(structuredHtml(TEMPLATE, revision, MANIFEST, options));
  assert.deepEqual(data.revision, MANIFEST);
  assert.deepEqual(data.part, { id: STRUCTURED_PART, name: 'Глава 1. Архитектурные решения', short: 'Глава 1', topic: 'Архитектурные решения' });
  assert.equal(data.outline.key, STRUCTURED_PART);
  assert.deepEqual(data.records.map((record) => record.id), [RESULT_ID, 'ТЗ5-0117']);
  assert.deepEqual(Object.keys(data.records[0]), [...FIELDS, 'configured', 'result']);
  assert.deepEqual(Object.keys(data.records[1]), [...FIELDS, 'configured']);
  assert.equal(data.records[0].configured, true);
  assert.equal(data.records[1].configured, false);
  assert.equal('demo' in data.records[0], false);
  assert.equal('demo' in data.records[1], false);
  assert.equal('part' in data.records[0], false);
  assert.deepEqual(Object.keys(data.records[0].result), RESULT_FIELDS);
  assert.deepEqual(data.records[0].result, Object.fromEntries(RESULT_FIELDS.map((field) => [field, reviewed[field]])));
  assert.equal('result' in data.records[1], false);
  assert.deepEqual(data.counts[`${STRUCTURED_PART}|1.1`], { total: 1, configured: 1 });
  assert.deepEqual(data.counts[`${STRUCTURED_PART}|1.1.1`], { total: 1, configured: 0 });
  assert.deepEqual(data.counts[`${STRUCTURED_PART}|1.2`], { total: 0, configured: 0 });
  assert.deepEqual(data.counts[STRUCTURED_PART], { total: 2, configured: 1 });
  assert.deepEqual(revision, revisionBefore);
  assert.deepEqual(options, optionsBefore);
});

test('по умолчанию нет настроенных записей и результатов, а пустые узлы имеют нулевые counts', () => {
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision(), MANIFEST));
  assert.equal(data.records[0].configured, false);
  assert.equal('result' in data.records[0], false);
  assert.deepEqual(data.counts[STRUCTURED_PART], { total: 1, configured: 0 });
  assert.deepEqual(data.counts[`${STRUCTURED_PART}|1.1.1`], { total: 0, configured: 0 });
  assert.deepEqual(data.counts[`${STRUCTURED_PART}|1.2`], { total: 0, configured: 0 });
});

test('устаревшее demo игнорируется и не проецируется', () => {
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision([makeRecord({ demo: null })]), MANIFEST));
  assert.equal('demo' in data.records[0], false);
  assert.equal('result' in data.records[0], false);
});

for (const verdict of ['pass', 'partial', 'fail', 'na', 'nd']) {
  test(`проецируется вердикт ${verdict}`, () => {
    const options = { configuredIds: [RESULT_ID], results: [makeResult({ verdict })] };
    const data = payloadOf(structuredHtml(TEMPLATE, makeRevision(), MANIFEST, options));
    assert.equal(data.records[0].result.verdict, verdict);
  });
}

test('кропы проецируются без служебных полей и не меняют options', () => {
  const crop = { caption: 'План < 1', source: 'АР · лист 14', image: PNG, file: 'crop.png', ignored: true };
  const options = { configuredIds: [RESULT_ID], results: [makeResult({ crops: [crop] })] };
  const before = structuredClone(options);
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision(), MANIFEST, options));
  assert.deepEqual(data.records[0].result.crops, [{ caption: 'План < 1', source: 'АР · лист 14', image: PNG }]);
  assert.deepEqual(options, before);
});

test('символ < не попадает во встроенный JSON без экранирования', () => {
  const record = makeRecord({ short: 'Порог < 2 </script>' });
  const result = makeResult({ evidence: 'лист < 5 </script>', answer: 'Ответ < 3 </script>', crops: [{ caption: 'Кроп < 1 </script>', source: 'АР', image: PNG }] });
  const html = structuredHtml(TEMPLATE, makeRevision([record]), MANIFEST, { configuredIds: [RESULT_ID], results: [result] });
  assert.ok(html.includes('Порог \\u003c 2 \\u003c/script>'));
  assert.ok(html.includes('лист \\u003c 5 \\u003c/script>'));
  assert.ok(html.includes('Ответ \\u003c 3 \\u003c/script>'));
  assert.ok(html.includes('Кроп \\u003c 1 \\u003c/script>'));
  assert.equal(html.includes('Порог < 2 </script>'), false);
  assert.equal(html.includes('лист < 5 </script>'), false);
  assert.equal(html.includes('Ответ < 3 </script>'), false);
  assert.equal(html.includes('Кроп < 1 </script>'), false);
});

test('пустой title допустим', () => {
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision([makeRecord({ title: '' })]), MANIFEST));
  assert.equal(data.records[0].title, '');
});

const invalidRevisionCases = [
  ['нет части', (revision) => { revision.parts = []; }, TEMPLATE, /нет части R3-1/],
  ['нет корня оглавления', (revision) => { revision.outline = []; }, TEMPLATE, /нет корня оглавления R3-1/],
  ['нет записей', (revision) => { revision.records = [makeRecord({ part: 'R1' })]; }, TEMPLATE, /нет записей части R3-1/],
  ['нет маркера', () => {}, '<script></script>', /нет маркера/],
  ['title не строка', (revision) => { revision.records[0].title = null; }, TEMPLATE, /title/],
  ['page не положительное целое', (revision) => { revision.records[0].page = 0; }, TEMPLATE, /page/],
  ['approval не boolean', (revision) => { revision.records[0].approval = null; }, TEMPLATE, /approval/],
  ['неизвестный класс', (revision) => { revision.records[0].cls = 'F'; }, TEMPLATE, /cls/],
  ['неизвестная критичность', (revision) => { revision.records[0].severity = 'other'; }, TEMPLATE, /severity/],
];
for (const [name, mutate, template, expected] of invalidRevisionCases) {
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

const invalidResultCases = [
  ['результат для ненастроенного ID', () => ({ configuredIds: [], results: [makeResult()] }), /ТЗ5-0116.*не настроен/],
  ['результат для неизвестного ID', () => ({ configuredIds: ['ТЗ5-9999'], results: [makeResult({ id: 'ТЗ5-9999' })] }), /ТЗ5-9999.*неизвест/],
  ['дубликат результата', () => ({ configuredIds: [RESULT_ID], results: [makeResult(), makeResult()] }), /ТЗ5-0116.*повтор/],
  ['неизвестный вердикт', () => ({ configuredIds: [RESULT_ID], results: [makeResult({ verdict: 'other' })] }), /ТЗ5-0116.*verdict/],
  ['нетекстовый note', () => ({ configuredIds: [RESULT_ID], results: [makeResult({ note: null })] }), /ТЗ5-0116.*note/],
  ['crops не массив', () => ({ configuredIds: [RESULT_ID], results: [makeResult({ crops: null })] }), /ТЗ5-0116.*crops/],
  ['кроп не объект', () => ({ configuredIds: [RESULT_ID], results: [makeResult({ crops: [null] })] }), /ТЗ5-0116.*crops\[0\]/],
  ['не-data-URL кроп', () => ({ configuredIds: [RESULT_ID], results: [makeResult({ crops: [{ caption: 'План', source: 'АР', image: 'crop.png' }] })] }), /ТЗ5-0116.*crops\[0\]\.image/],
];
for (const [name, makeOptions, expected] of invalidResultCases) {
  test(`результат отклоняется: ${name}`, () => {
    assert.throws(() => structuredHtml(TEMPLATE, makeRevision(), MANIFEST, makeOptions()), expected);
  });
}

for (const field of ['id', 'verdict', 'fact', 'evidence', 'jobId', 'answer']) {
  test(`результат отклоняет пустое ${field}`, () => {
    const result = makeResult({ [field]: field === 'id' ? '' : ' ' });
    assert.throws(
      () => structuredHtml(TEMPLATE, makeRevision(), MANIFEST, { configuredIds: [RESULT_ID], results: [result] }),
      new RegExp(`${field === 'id' ? '\\?' : RESULT_ID}.*${field}`),
    );
  });
}

for (const field of ['caption', 'source', 'image']) {
  test(`кроп отклоняет пустое ${field}`, () => {
    const crop = { caption: 'План', source: 'АР', image: PNG, [field]: ' ' };
    const options = { configuredIds: [RESULT_ID], results: [makeResult({ crops: [crop] })] };
    assert.throws(() => structuredHtml(TEMPLATE, makeRevision(), MANIFEST, options), new RegExp(`${RESULT_ID}.*crops\\[0\\]\\.${field}`));
  });
}

test('константы принадлежат согласованному шаблону', () => {
  assert.equal(STRUCTURED_PART, 'R3-1');
  assert.equal(STRUCTURED_MARKER, '/*__STRUCTURED_DATA__*/');
});
