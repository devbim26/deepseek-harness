import test from 'node:test';
import assert from 'node:assert/strict';
import { STRUCTURED_MARKER, STRUCTURED_PART, structuredHtml } from '../structured.mjs';

const TEMPLATE = '<script>\n/*__STRUCTURED_DATA__*/\n</script>';
const MANIFEST = { n: 5, name: 'ТЗ по жилым домам', date: '06.08.2026', pages: 292, firstTextPage: 6, textPages: 47, appendices: 38 };
const FIELDS = ['id', 'section', 'title', 'page', 'domain', 'cls', 'severity', 'approval', 'short', 'rule', 'quote'];
const RESULT_FIELDS = ['verdict', 'fact', 'evidence', 'note', 'jobId', 'checkedAt', 'answer', 'crops', 'house'];
const RESULT_ID = 'ТЗ5-0116';
const SECOND_PART = 'R3-2';
const SECOND_ID = 'ТЗ5-0900';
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

function makeSecondRecord(overrides = {}) {
  return makeRecord({
    id: SECOND_ID, section: '2.1', title: 'Требования к конструктивным решениям',
    part: SECOND_PART, partName: 'Глава 2. Конструктивные решения', page: 32,
    short: 'Конструктивные решения согласованы с Заказчиком',
    ...overrides,
  });
}

function makeResult(overrides = {}) {
  return {
    id: RESULT_ID,
    verdict: 'partial',
    fact: '2,70 м',
    evidence: 'АР · лист 14',
    note: '',
    jobId: 'job-1',
    checkedAt: '2026-12-06T16:15:04.828Z',
    answer: 'Соответствует частично',
    crops: [],
    house: '7.3',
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

function makeSecondOutline() {
  return {
    key: SECOND_PART, num: 'Глава 2', title: 'Конструктивные решения', page: 32,
    children: [{ key: `${SECOND_PART}|2.1`, num: '2.1', title: 'Общие требования', page: 32, children: [] }],
  };
}

function makeRevision(records = [makeRecord()], { second = false } = {}) {
  return {
    n: 5,
    parts: [
      { id: 'R1', name: 'Раздел 1 «Общие данные»', short: 'Раздел 1', topic: 'Общие данные' },
      { id: STRUCTURED_PART, name: 'Глава 1. Архитектурные решения', short: 'Глава 1', topic: 'Архитектурные решения' },
      ...(second ? [{ id: SECOND_PART, name: 'Глава 2. Конструктивные решения', short: 'Глава 2', topic: 'Конструктивные решения' }] : []),
    ],
    outline: second ? [makeOutline(), makeSecondOutline()] : [makeOutline()],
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
  assert.equal(data.defaultPart, STRUCTURED_PART);
  assert.equal(data.chapters.length, 1);
  const chapter = data.chapters[0];
  assert.deepEqual(chapter.part, { id: STRUCTURED_PART, name: 'Глава 1. Архитектурные решения', short: 'Глава 1', topic: 'Архитектурные решения' });
  assert.equal(chapter.outline.key, STRUCTURED_PART);
  assert.deepEqual(chapter.records.map((record) => record.id), [RESULT_ID, 'ТЗ5-0117']);
  assert.deepEqual(Object.keys(chapter.records[0]), [...FIELDS, 'configured', 'result']);
  assert.deepEqual(Object.keys(chapter.records[1]), [...FIELDS, 'configured']);
  assert.equal(chapter.records[0].configured, true);
  assert.equal(chapter.records[1].configured, false);
  assert.equal('demo' in chapter.records[0], false);
  assert.equal('demo' in chapter.records[1], false);
  assert.equal('part' in chapter.records[0], false);
  assert.deepEqual(Object.keys(chapter.records[0].result), RESULT_FIELDS);
  assert.deepEqual(chapter.records[0].result, Object.fromEntries(RESULT_FIELDS.map((field) => [field, reviewed[field]])));
  assert.equal('result' in chapter.records[1], false);
  assert.deepEqual(chapter.counts[`${STRUCTURED_PART}|1.1`], { total: 1, configured: 1 });
  assert.deepEqual(chapter.counts[`${STRUCTURED_PART}|1.1.1`], { total: 1, configured: 0 });
  assert.deepEqual(chapter.counts[`${STRUCTURED_PART}|1.2`], { total: 0, configured: 0 });
  assert.deepEqual(chapter.counts[STRUCTURED_PART], { total: 2, configured: 1 });
  assert.deepEqual(chapter.stats, {
    total: 2, configured: 1, unchecked: 1,
    byHouse: { '7.3': { checked: 1, pass: 0, partial: 1, fail: 0, na: 0, nd: 0, pending: 0 } },
  });
  assert.deepEqual(revision, revisionBefore);
  assert.deepEqual(options, optionsBefore);
});

test('результаты версий одной записи проецируются в results и считаются отдельно', () => {
  const first = makeResult({ versionKey: 'ОВ|doc_ov1', versionLabel: 'ОВ(1)', verdict: 'fail', fact: 'Первая версия' });
  const second = makeResult({
    versionKey: 'ОВ|doc_ov2', versionLabel: 'ОВ(2)', verdict: 'pass', fact: 'Вторая версия',
    checkedAt: '2026-12-07T16:15:04.828Z', jobId: 'job-2',
  });
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision(), MANIFEST, {
    configuredIds: [RESULT_ID], results: [first, second],
  }));
  const record = data.chapters[0].records[0];
  assert.deepEqual(record.results.map((result) => [result.versionKey, result.versionLabel, result.verdict, result.fact]), [
    ['ОВ|doc_ov1', 'ОВ(1)', 'fail', 'Первая версия'],
    ['ОВ|doc_ov2', 'ОВ(2)', 'pass', 'Вторая версия'],
  ]);
  assert.equal(record.result.versionKey, 'ОВ|doc_ov2', 'основной результат записи — последняя проверенная версия');
  assert.deepEqual(data.chapters[0].stats.byHouse['7.3'], {
    checked: 2, pass: 1, partial: 0, fail: 1, na: 0, nd: 0, pending: 0,
  });
});

test('главы проецируются в порядке частей со своей статистикой и счётчиками', () => {
  const revision = makeRevision([makeRecord(), makeSecondRecord()], { second: true });
  const result = makeResult({ id: SECOND_ID, fact: 'Плита 200 мм', evidence: 'КР · лист 7' });
  const data = payloadOf(structuredHtml(TEMPLATE, revision, MANIFEST, {
    configuredIds: [RESULT_ID, SECOND_ID],
    results: [makeResult(), result],
  }));
  assert.deepEqual(data.chapters.map((chapter) => chapter.part.id), [STRUCTURED_PART, SECOND_PART]);
  const [first, second] = data.chapters;
  assert.deepEqual(first.stats, {
    total: 1, configured: 1, unchecked: 0,
    byHouse: { '7.3': { checked: 1, pass: 0, partial: 1, fail: 0, na: 0, nd: 0, pending: 0 } },
  });
  assert.deepEqual(second.stats, {
    total: 1, configured: 1, unchecked: 0,
    byHouse: { '7.3': { checked: 1, pass: 0, partial: 1, fail: 0, na: 0, nd: 0, pending: 0 } },
  });
  assert.equal(second.part.short, 'Глава 2');
  assert.equal(second.records[0].configured, true);
  assert.equal(second.records[0].result.fact, 'Плита 200 мм');
  assert.deepEqual(second.counts[`${SECOND_PART}|2.1`], { total: 1, configured: 1 });
  assert.deepEqual(second.counts[SECOND_PART], { total: 1, configured: 1 });
});

test('по умолчанию нет настроенных записей и результатов, а пустые узлы имеют нулевые counts', () => {
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision(), MANIFEST));
  const chapter = data.chapters[0];
  assert.equal(chapter.records[0].configured, false);
  assert.equal('result' in chapter.records[0], false);
  assert.deepEqual(chapter.counts[STRUCTURED_PART], { total: 1, configured: 0 });
  assert.deepEqual(chapter.counts[`${STRUCTURED_PART}|1.1.1`], { total: 0, configured: 0 });
  assert.deepEqual(chapter.counts[`${STRUCTURED_PART}|1.2`], { total: 0, configured: 0 });
  assert.deepEqual(chapter.stats, { total: 1, configured: 0, unchecked: 1, byHouse: {} });
});

test('устаревшее demo игнорируется и не проецируется', () => {
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision([makeRecord({ demo: null })]), MANIFEST));
  assert.equal('demo' in data.chapters[0].records[0], false);
  assert.equal('result' in data.chapters[0].records[0], false);
});

for (const verdict of ['pass', 'partial', 'fail', 'na', 'nd']) {
  test(`проецируется вердикт ${verdict}`, () => {
    const options = { configuredIds: [RESULT_ID], results: [makeResult({ verdict })] };
    const data = payloadOf(structuredHtml(TEMPLATE, makeRevision(), MANIFEST, options));
    assert.equal(data.chapters[0].records[0].result.verdict, verdict);
  });
}

test('кропы проецируются без служебных полей и не меняют options', () => {
  const crop = { caption: 'План < 1', source: 'АР · лист 14', image: PNG, file: 'crop.png', ignored: true };
  const options = { configuredIds: [RESULT_ID], results: [makeResult({ crops: [crop] })] };
  const before = structuredClone(options);
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision(), MANIFEST, options));
  assert.deepEqual(data.chapters[0].records[0].result.crops, [{ caption: 'План < 1', source: 'АР · лист 14', image: PNG }]);
  assert.deepEqual(options, before);
});

test('дата последней проверки присоединяется к записи по id', () => {
  const record = makeRecord();
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision([record]), MANIFEST, { lastChecks: { [record.id]: '26.11.2026' } }));
  const projected = data.chapters[0].records[0];
  assert.equal(projected.lastCheck, '26.11.2026');
  assert.deepEqual(Object.keys(projected), [...FIELDS, 'configured', 'lastCheck']);
});

test('запись без прогона не получает дату последней проверки', () => {
  const record = makeRecord();
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision([record]), MANIFEST, { lastChecks: { 'ТЗ5-9999': '26.11.2026' } }));
  assert.equal('lastCheck' in data.chapters[0].records[0], false);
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
  assert.equal(data.chapters[0].records[0].title, '');
});

test('PDF проверки проецируется на запись, чужие идентификаторы игнорируются', () => {
  const report = { href: 'runs/run/checks/П-01.pdf', name: 'П-01_Запись_7.3.pdf', ready: true, size: 1024, ignored: true };
  const options = {
    configuredIds: [RESULT_ID], results: [makeResult()],
    recordReports: { [RESULT_ID]: report, 'ТЗ5-9999': report },
  };
  const before = structuredClone(options);
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision(), MANIFEST, options));
  assert.deepEqual(data.chapters[0].records[0].report, {
    href: 'runs/run/checks/П-01.pdf', name: 'П-01_Запись_7.3.pdf', ready: true, size: 1024,
  });
  assert.equal(JSON.stringify(data).includes('ТЗ5-9999'), false);
  assert.deepEqual(options, before);
});

const invalidReportCases = [
  ['recordReports не объект', { recordReports: 'нет' }, /recordReports/],
  ['пустой href отчёта', { recordReports: { [RESULT_ID]: { href: ' ', name: 'x.pdf', ready: true, size: 1 } } }, /recordReports\[ТЗ5-0116\]\.href/],
  ['пустое имя отчёта', { recordReports: { [RESULT_ID]: { href: 'x.pdf', name: '', ready: true, size: 1 } } }, /recordReports\[ТЗ5-0116\]\.name/],
  ['неправильный размер отчёта', { recordReports: { [RESULT_ID]: { href: 'x.pdf', name: 'x.pdf', ready: true, size: -1 } } }, /recordReports\[ТЗ5-0116\]\.size/],
];
for (const [name, options, expected] of invalidReportCases) {
  test(`отчёт записи отклоняется: ${name}`, () => {
    assert.throws(() => structuredHtml(TEMPLATE, makeRevision(), MANIFEST, options), expected);
  });
}

test('отчёт без файла не проецируется', () => {
  const options = { recordReports: { [RESULT_ID]: { href: 'x.pdf', name: 'x.pdf', ready: false, size: 1 } } };
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision(), MANIFEST, options));
  assert.equal('report' in data.chapters[0].records[0], false);
});

const invalidRevisionCases = [
  ['нет части', (revision) => { revision.parts = []; }, TEMPLATE, /нет части R3-1/],
  ['нет глав ТЗ', (revision) => { revision.parts[1].short = 'Раздел 1'; revision.parts[2].short = 'Раздел 2'; }, TEMPLATE, /нет глав ТЗ/],
  ['часть R3-1 не глава', (revision) => { revision.parts[1].short = 'Раздел 1'; }, TEMPLATE, /не является главой/],
  ['нет темы главы', (revision) => { revision.parts[1].topic = ''; }, TEMPLATE, /нет темы/],
  ['нет корня оглавления', (revision) => { revision.outline = []; }, TEMPLATE, /нет корня оглавления R3-1/],
  ['нет записей', (revision) => { revision.records = [makeRecord({ part: 'R1' })]; }, TEMPLATE, /нет записей части R3-1/],
  ['запись без пункта в оглавлении', (revision) => { revision.records[0].section = '9.9'; }, TEMPLATE, /отсутствует в оглавлении R3-1/],
  ['нет корня оглавления второй главы', (revision) => { revision.outline = [makeOutline()]; }, TEMPLATE, /нет корня оглавления R3-2/],
  ['нет записей второй главы', (revision) => { revision.records = [makeRecord()]; }, TEMPLATE, /нет записей части R3-2/],
  ['нет маркера', () => {}, '<script></script>', /нет маркера/],
  ['title не строка', (revision) => { revision.records[0].title = null; }, TEMPLATE, /title/],
  ['page не положительное целое', (revision) => { revision.records[0].page = 0; }, TEMPLATE, /page/],
  ['approval не boolean', (revision) => { revision.records[0].approval = null; }, TEMPLATE, /approval/],
  ['неизвестный класс', (revision) => { revision.records[0].cls = 'F'; }, TEMPLATE, /cls/],
  ['неизвестная критичность', (revision) => { revision.records[0].severity = 'other'; }, TEMPLATE, /severity/],
];
for (const [name, mutate, template, expected] of invalidRevisionCases) {
  test(`сборка отклоняется: ${name}`, () => {
    const revision = makeRevision([makeRecord(), makeSecondRecord()], { second: true });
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
  ['нетекстовое время проверки', () => ({ configuredIds: [RESULT_ID], results: [makeResult({ checkedAt: 5 })] }), /ТЗ5-0116.*checkedAt/],
  ['время проверки не дата', () => ({ configuredIds: [RESULT_ID], results: [makeResult({ checkedAt: 'вчера' })] }), /ТЗ5-0116.*checkedAt/],
  ['crops не массив', () => ({ configuredIds: [RESULT_ID], results: [makeResult({ crops: null })] }), /ТЗ5-0116.*crops/],
  ['кроп не объект', () => ({ configuredIds: [RESULT_ID], results: [makeResult({ crops: [null] })] }), /ТЗ5-0116.*crops\[0\]/],
  ['не-data-URL кроп', () => ({ configuredIds: [RESULT_ID], results: [makeResult({ crops: [{ caption: 'План', source: 'АР', image: 'crop.png' }] })] }), /ТЗ5-0116.*crops\[0\]\.image/],
];
for (const [name, makeOptions, expected] of invalidResultCases) {
  test(`результат отклоняется: ${name}`, () => {
    assert.throws(() => structuredHtml(TEMPLATE, makeRevision(), MANIFEST, makeOptions()), expected);
  });
}

for (const field of ['id', 'verdict', 'fact', 'evidence', 'jobId', 'answer', 'house']) {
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

test('кварталы и дома проецируются в шапку страницы: у каждого дома свои комплекты', () => {
  const houses = [
    { quarter: 'Квартал 7', short: '7', house: '7.3', materials: { АР: 'выпуск (100 л.)' } },
    { quarter: 'Квартал 8', short: '8', house: '8.1', materials: { АР: 'выпуск (80 л.)' } },
  ];
  const before = structuredClone(houses);
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision(), MANIFEST, { houses }));
  assert.deepEqual(data.houses, houses);
  assert.deepEqual(data.houses.map((house) => house.quarter), ['Квартал 7', 'Квартал 8']);
  assert.deepEqual(houses, before);
});

test('без домов шапка остаётся пустой', () => {
  const data = payloadOf(structuredHtml(TEMPLATE, makeRevision(), MANIFEST));
  assert.deepEqual(data.houses, []);
});

const invalidHousesCases = [
  ['houses не массив', { houses: 'нет' }, /houses/],
  ['houses пустой', { houses: [] }, /houses/],
  ['у дома пустое quarter', { houses: [{ quarter: ' ', short: '7', house: '7.3', materials: {} }] }, /house\.quarter/],
  ['у дома пустое short', { houses: [{ quarter: 'Квартал 7', short: '', house: '7.3', materials: {} }] }, /house\.short/],
  ['у дома пустое имя', { houses: [{ quarter: 'Квартал 7', short: '7', house: '', materials: {} }] }, /house\.house/],
  ['дом повторяется', { houses: [{ quarter: 'Квартал 7', short: '7', house: '7.3', materials: {} }, { quarter: 'Квартал 7', short: '7', house: '7.3', materials: {} }] }, /повторяется/],
  ['у дома неверные комплекты', { houses: [{ quarter: 'Квартал 7', short: '7', house: '7.3', materials: { АР: '' } }] }, /materials/],
];
for (const [name, options, expected] of invalidHousesCases) {
  test(`дома отклоняются: ${name}`, () => {
    assert.throws(() => structuredHtml(TEMPLATE, makeRevision(), MANIFEST, options), expected);
  });
}

test('константы принадлежат согласованному шаблону', () => {
  assert.equal(STRUCTURED_PART, 'R3-1');
  assert.equal(STRUCTURED_MARKER, '/*__STRUCTURED_DATA__*/');
});
