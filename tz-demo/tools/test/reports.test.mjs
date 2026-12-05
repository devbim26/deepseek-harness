import test from 'node:test';
import assert from 'node:assert/strict';
import { REPORTS_MARKER, reportOutputFiles, reportsHtml } from '../reports.mjs';

const TEMPLATE = '<script>\n/*__REPORTS_DATA__*/\n</script>';
const STATUSES = ['соответствует', 'не соответствует', 'частично', 'не проверено'];
const REQUIRED = ['id', 'date', 'object', 'complex', 'tz', 'protocol_title', 'appendix_title'];

function makeInput() {
  return {
    directory: '2026-11-26-7.3-demo',
    data: {
      run: {
        id: '2026-11-26-7.3-demo', date: '26.11.2026', rev: 5,
        object: 'Жилой дом № 7.3 по генплану', complex: 'Северный берег, квартал 7',
        tz: 'ТЗ по жилым домам, ревизия 5', protocol_title: 'Протокол прогона',
        appendix_title: 'Приложение к протоколу', outputs: {
          protocol: '01_Протокол.md', appendix: '02_Приложение.md', audit: 'аудит.json',
        }, statuses: [...STATUSES],
      },
      checks: STATUSES.map((status) => ({ id: `П-${status}`, status, quote: 'не проецируется' })),
    },
    files: {
      '01_Протокол.pdf': { size: 100085, signature: '%PDF' },
      '02_Приложение.pdf': { size: 1997412, signature: '%PDF' },
    },
  };
}

function payloadOf(html) {
  const match = /^<script>\nconst DATA = (.*);\n<\/script>$/.exec(html);
  assert.ok(match, 'маркер заменён одним объявлением DATA');
  return JSON.parse(match[1]);
}

test('проецируются прогон, два документа, статусы и ничего из содержимого проверок', () => {
  const input = makeInput();
  const before = structuredClone(input);
  const data = payloadOf(reportsHtml(TEMPLATE, [input]));
  assert.equal(data.runs.length, 1);
  const run = data.runs[0];
  assert.deepEqual(Object.keys(run), ['id', 'date', 'rev', 'object', 'complex', 'tz', 'checks', 'hasRemarks', 'statusCounts', 'passRate', 'coverage', 'byDomain', 'byClass', 'problems', 'documents']);
  assert.equal(run.checks, 4);
  assert.equal(run.hasRemarks, true);
  assert.deepEqual(run.statusCounts, [
    { label: 'соответствует', count: 1, tone: 'pass' },
    { label: 'не соответствует', count: 1, tone: 'fail' },
    { label: 'частично', count: 1, tone: 'warn' },
    { label: 'не проверено', count: 1, tone: 'nd' },
  ]);
  assert.deepEqual(run.documents.map((doc) => [doc.kind, doc.name, doc.ready, doc.size]), [
    ['protocol', '01_Протокол.pdf', true, 100085],
    ['appendix', '02_Приложение.pdf', true, 1997412],
  ]);
  assert.equal(run.documents[0].href, `runs/${encodeURIComponent(input.directory)}/01_%D0%9F%D1%80%D0%BE%D1%82%D0%BE%D0%BA%D0%BE%D0%BB.pdf`);
  assert.equal(JSON.stringify(data).includes('не проецируется'), false);
  assert.deepEqual(input, before);
});

test('прогоны сортируются по календарной дате, затем по ID', () => {
  const old = makeInput();
  const newer = makeInput();
  newer.directory = '2026-12-01-other';
  newer.data.run.id = newer.directory;
  newer.data.run.date = '01.12.2026';
  const sameDate = makeInput();
  sameDate.directory = '2026-12-01-alpha';
  sameDate.data.run.id = sameDate.directory;
  sameDate.data.run.date = '01.12.2026';
  const data = payloadOf(reportsHtml(TEMPLATE, [old, newer, sameDate]));
  assert.deepEqual(data.runs.map((run) => run.id), ['2026-12-01-alpha', '2026-12-01-other', '2026-11-26-7.3-demo']);
});

test('отсутствующий PDF остаётся в проекции без размера и не останавливает сборку', () => {
  const input = makeInput();
  delete input.files['02_Приложение.pdf'];
  const doc = payloadOf(reportsHtml(TEMPLATE, [input])).runs[0].documents[1];
  assert.equal(doc.ready, false);
  assert.equal(doc.size, null);
});

test('все проверки «соответствует» дают прогон без замечаний', () => {
  const input = makeInput();
  input.data.checks = [{ status: 'соответствует' }, { status: 'соответствует' }];
  assert.equal(payloadOf(reportsHtml(TEMPLATE, [input])).runs[0].hasRemarks, false);
});

test('статус из run.statuses без заранее заданного тона получает нейтральный тон', () => {
  const input = makeInput();
  input.data.run.statuses = ['соответствует', 'ожидает'];
  input.data.checks = [{ status: 'ожидает' }];
  const run = payloadOf(reportsHtml(TEMPLATE, [input])).runs[0];
  assert.deepEqual(run.statusCounts[1], { label: 'ожидает', count: 1, tone: 'nd' });
  assert.equal(run.hasRemarks, true);
});

test('символ < экранируется во встроенном JSON', () => {
  const input = makeInput();
  input.data.run.object = 'Порог < 2 </script>';
  const html = reportsHtml(TEMPLATE, [input]);
  assert.ok(html.includes('Порог \\u003c 2 \\u003c/script>'));
  assert.equal(html.includes('Порог < 2 </script>'), false);
});

test('пустой список прогонов допустим', () => {
  assert.deepEqual(payloadOf(reportsHtml(TEMPLATE, [])), { runs: [] });
});

test('сборка заранее получает безопасные имена PDF', () => {
  assert.deepEqual(reportOutputFiles(makeInput().data, '2026-11-26-7.3-demo'), {
    protocol: '01_Протокол.pdf', appendix: '02_Приложение.pdf',
  });
});

for (const field of REQUIRED) {
  test(`отклоняется пустое ${field}`, () => {
    const input = makeInput();
    input.data.run[field] = ' ';
    assert.throws(() => reportsHtml(TEMPLATE, [input]), new RegExp(field));
  });
}

const invalidCases = [
  ['нет маркера', () => {}, '<script></script>', /маркер/],
  ['ID не совпадает с каталогом', (input) => { input.data.run.id = 'other'; }, TEMPLATE, /id/],
  ['небезопасный каталог', (input) => { input.directory = '../run'; input.data.run.id = '../run'; }, TEMPLATE, /directory/],
  ['нецелая ревизия', (input) => { input.data.run.rev = 0; }, TEMPLATE, /rev/],
  ['неправильная календарная дата', (input) => { input.data.run.date = '31.02.2026'; }, TEMPLATE, /date/],
  ['неправильный формат даты', (input) => { input.data.run.date = '1.01.2026'; }, TEMPLATE, /date/],
  ['нет statuses', (input) => { input.data.run.statuses = []; }, TEMPLATE, /statuses/],
  ['дубликат statuses', (input) => { input.data.run.statuses = ['соответствует', 'соответствует']; input.data.checks = [{ status: 'соответствует' }]; }, TEMPLATE, /statuses/],
  ['нет checks', (input) => { input.data.checks = []; }, TEMPLATE, /checks/],
  ['статус вне statuses', (input) => { input.data.checks[0].status = 'другой'; }, TEMPLATE, /status/],
  ['путь в protocol', (input) => { input.data.run.outputs.protocol = '../secret.md'; }, TEMPLATE, /protocol/],
  ['путь в appendix', (input) => { input.data.run.outputs.appendix = 'folder/report.md'; }, TEMPLATE, /appendix/],
  ['не md', (input) => { input.data.run.outputs.protocol = 'report.pdf'; }, TEMPLATE, /protocol/],
  ['нет files', (input) => { input.files = null; }, TEMPLATE, /files/],
  ['неправильный размер', (input) => { input.files['01_Протокол.pdf'].size = -1; }, TEMPLATE, /size/],
  ['не PDF', (input) => { input.files['01_Протокол.pdf'].signature = 'HTML'; }, TEMPLATE, /%PDF/],
];
for (const [name, mutate, template, expected] of invalidCases) {
  test(`отклоняется: ${name}`, () => {
    const input = makeInput();
    mutate(input);
    assert.throws(() => reportsHtml(template, [input]), expected);
  });
}

test('константа маркера не меняется', () => {
  assert.equal(REPORTS_MARKER, '/*__REPORTS_DATA__*/');
});

test('итоги: KPI, покрытие, домены, классы и проблемные проверки', () => {
  const input = makeInput();
  input.data.checks = [
    { id: 'П-1', status: 'соответствует', domain: 'АР', section: '1.1', registry: [{ id: 'ТЗ5-0116' }] },
    { id: 'П-2', status: 'не соответствует', domain: 'ОВ', section: '2.1', registry: [{ id: 'ТЗ5-0117' }] },
  ];
  const registry = [
    { id: 'ТЗ5-0116', cls: 'D', severity: 'approval', domain: 'АР', section: '1.1' },
    { id: 'ТЗ5-0117', cls: 'A', severity: 'blocking', domain: 'АР', section: '1.1' },
  ];
  const run = payloadOf(reportsHtml(TEMPLATE, [input], { registry, configuredIds: ['ТЗ5-0116'] })).runs[0];
  assert.equal(run.passRate, 50);
  assert.deepEqual(run.coverage, { checked: 2, registry: 2, blocking: 1, blockingChecked: 1, blockingCoverage: 100, configured: 1 });
  assert.deepEqual(run.byDomain, [
    { domain: 'АР', total: 1, pass: 1, fail: 0, partial: 0, unchecked: 0 },
    { domain: 'ОВ', total: 1, pass: 0, fail: 1, partial: 0, unchecked: 0 },
  ]);
  assert.deepEqual(run.byClass, [
    { cls: 'A', total: 1, pass: 0, fail: 1, partial: 0, unchecked: 0 },
    { cls: 'D', total: 1, pass: 1, fail: 0, partial: 0, unchecked: 0 },
  ]);
  assert.deepEqual(run.problems.map((problem) => [problem.id, problem.tone]), [['П-2', 'fail']]);
});

test('итоги: ссылка на запись вне реестра останавливает сборку', () => {
  const input = makeInput();
  input.data.checks = [{ id: 'П-1', status: 'соответствует', domain: 'АР', section: '1.1', registry: [{ id: 'нет-такой' }] }];
  assert.throws(
    () => reportsHtml(TEMPLATE, [input], { registry: [{ id: 'ТЗ5-0116', cls: 'D', severity: 'approval', domain: 'АР', section: '1.1' }], configuredIds: [] }),
    /которой нет в реестре/,
  );
});
