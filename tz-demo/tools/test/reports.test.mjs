import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastCheckDates, projectRuns, recordCheckPdfs, REPORTS_MARKER, reportOutputFiles, reportsHtml } from '../reports.mjs';

const DEMO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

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

test('проецируются прогон, два документа, статусы и проверки без служебных полей', () => {
  const input = makeInput();
  const before = structuredClone(input);
  const data = payloadOf(reportsHtml(TEMPLATE, [input]));
  assert.equal(data.runs.length, 1);
  const run = data.runs[0];
  assert.deepEqual(Object.keys(run), ['id', 'date', 'time', 'rev', 'object', 'complex', 'tz', 'checks', 'hasRemarks', 'statusCounts', 'checkItems', 'sections', 'passRate', 'coverage', 'byDomain', 'byClass', 'problems', 'documents', 'quarter', 'house']);
  assert.equal(run.checks, 4);
  assert.equal(run.hasRemarks, true);
  assert.equal(run.quarter, null, 'без buildings.json квартал не проецируется');
  assert.equal(run.house, null, 'без buildings.json дом не проецируется');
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

test('чистая проекция projectRuns совпадает с встроенной в шаблон', () => {
  assert.deepEqual(projectRuns([makeInput()]), payloadOf(reportsHtml(TEMPLATE, [makeInput()])).runs);
});

test('время обновления данных прогона: того же дня — ЧЧ:ММ, другого — дата и время', () => {
  const input = makeInput();
  input.dirTime = new Date(2026, 10, 26, 14, 5).getTime();
  assert.equal(payloadOf(reportsHtml(TEMPLATE, [input])).runs[0].time, '14:05');
  input.dirTime = new Date(2026, 10, 27, 14, 5).getTime();
  assert.equal(payloadOf(reportsHtml(TEMPLATE, [input])).runs[0].time, '27.11.2026 14:05', 'чужой день — с датой');
  delete input.dirTime;
  assert.equal(payloadOf(reportsHtml(TEMPLATE, [input])).runs[0].time, null, 'без метки каталога времени нет');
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
  input.data.checks = [{ id: 'П-1', status: 'соответствует' }, { id: 'П-2', status: 'соответствует' }];
  assert.equal(payloadOf(reportsHtml(TEMPLATE, [input])).runs[0].hasRemarks, false);
});

test('статус из run.statuses без заранее заданного тона получает нейтральный тон', () => {
  const input = makeInput();
  input.data.run.statuses = ['соответствует', 'ожидает'];
  input.data.checks = [{ id: 'П-1', status: 'ожидает' }];
  const run = payloadOf(reportsHtml(TEMPLATE, [input])).runs[0];
  assert.deepEqual(run.statusCounts[1], { label: 'ожидает', count: 1, tone: 'nd' });
  assert.equal(run.hasRemarks, true);
});

test('итоги проверки проецируются с разделом, статусом, фактами и цитатами', () => {
  const input = makeInput();
  input.data.checks = [{
    id: 'П-01', status: 'частично', title: 'Дефлекторы', domain: 'ОВ', section: '3.6',
    requirement: 'Дефлекторы — оцинкованная сталь', found: 'Оцинкованная сталь подтверждена',
    conclusion: 'Окраска не подтверждена', sheets: '2, 35',
    registry: [{ id: 'ТЗ5-0807', quote: 'Дефлекторы на кровле' }],
    facts: [{ sheet: '7.3-ОВ.2', text: 'Общие данные' }],
    remarks: ['Окраска не указана'], request: ['Уточнение проектировщика'],
    comparison: { header: ['Требование ТЗ', 'Проект', 'Итог'], rows: [['Оцинкованная сталь', 'Подтверждено', 'Соответствует']] },
  }];
  const item = payloadOf(reportsHtml(TEMPLATE, [input])).runs[0].checkItems[0];
  assert.deepEqual(item, {
    id: 'П-01', status: 'частично', tone: 'warn', title: 'Дефлекторы', domain: 'ОВ', section: '3.6',
    requirement: 'Дефлекторы — оцинкованная сталь', found: 'Оцинкованная сталь подтверждена',
    conclusion: 'Окраска не подтверждена', sheets: '2, 35',
    report: { name: null, href: null, ready: false, size: null },
    facts: [{ sheet: '7.3-ОВ.2', text: 'Общие данные', crops: [] }],
    comparison: { header: ['Требование ТЗ', 'Проект', 'Итог'], rows: [['Оцинкованная сталь', 'Подтверждено', 'Соответствует']] },
    remarks: ['Окраска не указана'], request: ['Уточнение проектировщика'],
    registry: [{ id: 'ТЗ5-0807', quote: 'Дефлекторы на кровле' }],
    targets: [],
  });
});

test('ссылки на страницы документа проецируются по каждой записи реестра', () => {
  const input = makeInput();
  input.data.checks = [{
    id: 'П-05', status: 'соответствует', conclusion: 'Требование выполнено',
    registry: [{ id: 'ТЗ5-0748' }, { id: 'ТЗ5-0750' }, { id: 'ТЗ5-0748' }, { id: 'ТЗ5-0698' }],
  }];
  const registry = [
    { id: 'ТЗ5-0748', page: 38, domain: 'ВК', section: '3.3.3', part: 'R3-3', topic: 'Инженерные системы' },
    { id: 'ТЗ5-0750', page: 38, domain: 'ВК', section: '3.3.3', part: 'R3-3', topic: 'Инженерные системы' },
    { id: 'ТЗ5-0698', page: 36, domain: 'ОВ', section: '3.2.2', part: 'R3-3', topic: 'Инженерные системы' },
  ];
  const run = payloadOf(reportsHtml(TEMPLATE, [input], { registry })).runs[0];
  assert.deepEqual(run.checkItems[0].targets, [
    { id: 'ТЗ5-0748', page: 38, domain: 'ВК', section: '3.3.3', part: 'R3-3', topic: 'Инженерные системы' },
    { id: 'ТЗ5-0750', page: 38, domain: 'ВК', section: '3.3.3', part: 'R3-3', topic: 'Инженерные системы' },
    { id: 'ТЗ5-0698', page: 36, domain: 'ОВ', section: '3.2.2', part: 'R3-3', topic: 'Инженерные системы' },
  ]);
  assert.deepEqual(run.sections, [{ key: 'R3-3', label: 'Инженерные системы', count: 1 }]);
});

test('вкладки по разделам собираются в порядке частей документа, проверки без записей идут в «Без раздела»', () => {
  const input = makeInput();
  input.data.checks = [
    { id: 'П-01', status: 'соответствует', registry: [{ id: 'ТЗ5-0161' }] },
    { id: 'П-02', status: 'соответствует', registry: [{ id: 'ТЗ5-0352' }] },
    { id: 'П-03', status: 'соответствует', registry: [{ id: 'ТЗ5-0698' }] },
    { id: 'П-04', status: 'соответствует' },
  ];
  const registry = [
    { id: 'ТЗ5-0161', page: 14, domain: 'АР', section: '1.3.1', part: 'R3-1', topic: 'Архитектурные решения' },
    { id: 'ТЗ5-0352', page: 22, domain: 'АР', section: '1.4', part: 'R3-1', topic: 'Архитектурные решения' },
    { id: 'ТЗ5-0698', page: 36, domain: 'ОВ', section: '3.2.2', part: 'R3-3', topic: 'Инженерные системы' },
  ];
  const run = payloadOf(reportsHtml(TEMPLATE, [input], { registry })).runs[0];
  assert.deepEqual(run.sections, [
    { key: 'R3-1', label: 'Архитектурные решения', count: 2 },
    { key: 'R3-3', label: 'Инженерные системы', count: 1 },
    { key: 'none', label: 'Без раздела', count: 1 },
  ]);
});

test('вырезки проецируются со ссылками на PNG прогона', () => {
  const input = makeInput();
  input.crops = { 'C-01': { size: 1200, signature: 'PNG' } };
  input.data.checks = [{
    id: 'П-01', status: 'соответствует', domain: 'ОВ', section: '3.2.2',
    facts: [{
      sheet: '7.3-ОВ.СО 9', text: 'Спецификация оборудования',
      crops: [{ id: 'C-01', caption: 'наименование радиатора' }, { id: 'C-02', caption: 'правая часть' }],
    }],
  }];
  const fact = payloadOf(reportsHtml(TEMPLATE, [input])).runs[0].checkItems[0].facts[0];
  const base = `runs/${encodeURIComponent(input.directory)}/crops`;
  assert.deepEqual(fact.crops, [
    { id: 'C-01', caption: 'наименование радиатора', href: `${base}/C-01.png`, ready: true },
    { id: 'C-02', caption: 'правая часть', href: `${base}/C-02.png`, ready: false },
  ]);
});

test('необязательные итоги проверки проецируются пустыми', () => {
  const item = payloadOf(reportsHtml(TEMPLATE, [makeInput()])).runs[0].checkItems[0];
  assert.deepEqual(item, {
    id: 'П-соответствует', status: 'соответствует', tone: 'pass', title: '', domain: '', section: '',
    requirement: '', found: '', conclusion: '', sheets: '',
    report: { name: null, href: null, ready: false, size: null },
    facts: [], comparison: null, remarks: [], request: [], registry: [], targets: [],
  });
});

test('отчёт проверки — её собственный PDF, а не приложение прогона', () => {
  const input = makeInput();
  input.data.checks = [{ id: 'П-03', status: 'частично', title: 'Нумерация секций' }];
  input.checkReports = { 'П-03': { name: 'П-03.pdf', size: 4321, signature: '%PDF' } };
  const run = payloadOf(reportsHtml(TEMPLATE, [input])).runs[0];
  const appendix = run.documents.find((doc) => doc.kind === 'appendix');
  assert.deepEqual(run.checkItems[0].report, {
    name: 'П-03_Нумерация секций_7.3.pdf',
    href: `runs/${encodeURIComponent(input.directory)}/checks/${encodeURIComponent('П-03.pdf')}`,
    ready: true,
    size: 4321,
  });
  assert.notEqual(run.checkItems[0].report.href, appendix.href, 'общее приложение прогона не подставляется');
});

test('имя скачиваемого PDF проверки очищается от знаков пути', () => {
  const input = makeInput();
  input.data.checks = [{ id: 'П-1', status: 'частично', title: 'А/Б: «вопрос»' }];
  input.checkReports = { 'П-1': { name: 'П-1.pdf', size: 10, signature: '%PDF' } };
  const report = payloadOf(reportsHtml(TEMPLATE, [input])).runs[0].checkItems[0].report;
  assert.equal(report.name, 'П-1_А-Б- «вопрос»_7.3.pdf');
});

test('без PDF проверки кнопки остаются выключенными: общее приложение не подставляется', () => {
  const input = makeInput();
  input.data.checks = [{ id: 'П-03', status: 'частично', title: 'Нумерация секций' }];
  const report = payloadOf(reportsHtml(TEMPLATE, [input])).runs[0].checkItems[0].report;
  assert.deepEqual(report, { name: null, href: null, ready: false, size: null });
});

test('PDF проверок проецируются на записи реестра: поздний прогон перекрывает ранний', () => {
  const older = makeInput();
  older.data.checks = [{ id: 'П-1', status: 'частично', title: 'Старый отчёт', registry: [{ id: 'ТЗ5-0116' }] }];
  older.checkReports = { 'П-1': { name: 'old.pdf', size: 10, signature: '%PDF' } };
  const newer = makeInput();
  newer.directory = '2026-12-01-7.3-other';
  newer.data.run.id = newer.directory;
  newer.data.run.date = '01.12.2026';
  newer.data.checks = [{ id: 'П-2', status: 'частично', title: 'Новый отчёт', registry: [{ id: 'ТЗ5-0116' }, { id: 'ТЗ5-0117' }] }];
  newer.checkReports = { 'П-2': { name: 'new.pdf', size: 20, signature: '%PDF' } };
  const reports = recordCheckPdfs([newer, older]);
  const expected = {
    name: 'П-2_Новый отчёт_7.3.pdf',
    href: `runs/${encodeURIComponent(newer.directory)}/checks/${encodeURIComponent('new.pdf')}`,
    ready: true,
    size: 20,
  };
  assert.deepEqual(reports.get('ТЗ5-0116'), expected);
  assert.deepEqual(reports.get('ТЗ5-0117'), expected);
  assert.equal(reports.size, 2);
});

test('PDF проверки без файла не проецируется на запись', () => {
  const input = makeInput();
  input.data.checks = [{ id: 'П-1', status: 'частично', title: 'Без файла', registry: [{ id: 'ТЗ5-0116' }] }];
  assert.equal(recordCheckPdfs([input]).size, 0);
});

test('дата последней проверки берётся из самого нового прогона', () => {
  const old = makeInput();
  old.data.checks = [{ id: 'П-1', status: 'соответствует', registry: [{ id: 'ТЗ5-0116' }] }];
  const newer = makeInput();
  newer.directory = '2026-12-01-other';
  newer.data.run.id = newer.directory;
  newer.data.run.date = '01.12.2026';
  newer.data.checks = [{ id: 'П-1', status: 'соответствует', registry: [{ id: 'ТЗ5-0116' }, { id: 'ТЗ5-0117' }] }];
  const dates = lastCheckDates([old, newer]);
  assert.equal(dates.get('ТЗ5-0116'), '01.12.2026');
  assert.equal(dates.get('ТЗ5-0117'), '01.12.2026');
  assert.equal(dates.size, 2);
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
  ['дубликат statuses', (input) => { input.data.run.statuses = ['соответствует', 'соответствует']; input.data.checks = [{ id: 'П-1', status: 'соответствует' }]; }, TEMPLATE, /statuses/],
  ['нет checks', (input) => { input.data.checks = []; }, TEMPLATE, /checks/],
  ['статус вне statuses', (input) => { input.data.checks[0].status = 'другой'; }, TEMPLATE, /status/],
  ['пустой id проверки', (input) => { input.data.checks[0].id = ' '; }, TEMPLATE, /id/],
  ['дубликат id проверки', (input) => { input.data.checks[1].id = input.data.checks[0].id; }, TEMPLATE, /повторяется/],
  ['некорректный facts', (input) => { input.data.checks[0].facts = 'нет'; }, TEMPLATE, /facts/],
  ['небезопасный идентификатор вырезки', (input) => { input.data.checks[0].facts = [{ sheet: '', text: '', crops: [{ id: '../C-01' }] }]; }, TEMPLATE, /вырезки/],
  ['файл вырезки не PNG', (input) => { input.crops = { 'C-01': { size: 10, signature: 'HTML' } }; input.data.checks[0].facts = [{ sheet: '', text: '', crops: [{ id: 'C-01' }] }]; }, TEMPLATE, /PNG/],
  ['сверка без шапки', (input) => { input.data.checks[0].comparison = { rows: [] }; }, TEMPLATE, /сверк/],
  ['строка сверки другой длины', (input) => { input.data.checks[0].comparison = { header: ['a', 'b'], rows: [['x']] }; }, TEMPLATE, /сверк/],
  ['путь в protocol', (input) => { input.data.run.outputs.protocol = '../secret.md'; }, TEMPLATE, /protocol/],
  ['путь в appendix', (input) => { input.data.run.outputs.appendix = 'folder/report.md'; }, TEMPLATE, /appendix/],
  ['не md', (input) => { input.data.run.outputs.protocol = 'report.pdf'; }, TEMPLATE, /protocol/],
  ['нет files', (input) => { input.files = null; }, TEMPLATE, /files/],
  ['неправильный размер', (input) => { input.files['01_Протокол.pdf'].size = -1; }, TEMPLATE, /size/],
  ['не PDF', (input) => { input.files['01_Протокол.pdf'].signature = 'HTML'; }, TEMPLATE, /%PDF/],
  ['нетекстовый checkReports', (input) => { input.checkReports = 'нет'; }, TEMPLATE, /checkReports/],
  ['небезопасный файл отчёта проверки', (input) => { input.checkReports = { 'П-соответствует': { name: '../x.pdf', size: 1, signature: '%PDF' } }; }, TEMPLATE, /отчёт проверки/],
  ['неправильный размер отчёта проверки', (input) => { input.checkReports = { 'П-соответствует': { name: 'x.pdf', size: -1, signature: '%PDF' } }; }, TEMPLATE, /отчёт проверки/],
  ['отчёт проверки не PDF', (input) => { input.checkReports = { 'П-соответствует': { name: 'x.pdf', size: 1, signature: 'HTML' } }; }, TEMPLATE, /%PDF/],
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
  assert.deepEqual(run.problems.map((problem) => [problem.id, problem.tone, problem.recordId]), [['П-2', 'fail', 'ТЗ5-0117']]);
});

test('итоги: ссылка на запись вне реестра останавливает сборку', () => {
  const input = makeInput();
  input.data.checks = [{ id: 'П-1', status: 'соответствует', domain: 'АР', section: '1.1', registry: [{ id: 'нет-такой' }] }];
  assert.throws(
    () => reportsHtml(TEMPLATE, [input], { registry: [{ id: 'ТЗ5-0116', cls: 'D', severity: 'approval', domain: 'АР', section: '1.1' }], configuredIds: [] }),
    /которой нет в реестре/,
  );
});

test('скрытый прогон не попадает на страницу и не даёт дату последней проверки', () => {
  const hidden = makeInput();
  hidden.data.hidden = true;
  const visible = makeInput();
  visible.directory = '2026-12-05-7.3-first-batch';
  visible.data.run.id = visible.directory;
  visible.data.run.date = '05.12.2026';
  visible.data.checks = [{ id: 'П-1', status: 'соответствует', domain: 'АР', section: '1.1', registry: [{ id: 'ТЗ5-0116' }] }];
  const data = payloadOf(reportsHtml(TEMPLATE, [hidden, visible]));
  assert.deepEqual(data.runs.map((run) => run.id), ['2026-12-05-7.3-first-batch']);
  assert.deepEqual([...lastCheckDates([hidden, visible])], [['ТЗ5-0116', '05.12.2026']]);
});

test('нетекстовый флаг hidden останавливает сборку', () => {
  const input = makeInput();
  input.data.hidden = 'да';
  assert.throws(() => reportsHtml(TEMPLATE, [input]), /hidden должен быть булевым/);
});

test('квартал и дом прогона проецируются из buildings.json по ключу дома в id прогона', () => {
  const buildings = [{ name: 'Квартал 7', houses: [{ name: '7.3' }] }];
  const data = payloadOf(reportsHtml(TEMPLATE, [makeInput()], { buildings }));
  assert.equal(data.runs[0].quarter, 'Квартал 7');
  assert.equal(data.runs[0].house, '7.3');
});

test('дом вне buildings.json оставляет квартал и дом пустыми', () => {
  const buildings = [{ name: 'Квартал 8', houses: [{ name: '8.1' }] }];
  const data = payloadOf(reportsHtml(TEMPLATE, [makeInput()], { buildings }));
  assert.equal(data.runs[0].quarter, null);
  assert.equal(data.runs[0].house, null);
});

// Шаблон страницы читается из src: повторный анализ — задание серверу демо, а не демо-таймер.
test('шаблон reports.html: повторный анализ запускает задание сервера, а не демо-таймер', () => {
  const template = readFileSync(resolve(DEMO, 'src', 'reports.html'), 'utf8');
  assert.ok(template.includes('/* ---------- Разметка ответа агента ---------- */'), 'в шаблоне есть разметка ответа агента');
  assert.ok(template.includes("fetch('/api/nw/jobs'"), 'задание создаётся через сервер демо');
  assert.ok(template.includes('/api/agent-tasks/typical/'), 'текст задачи берётся из типовой задачи записи');
  assert.ok(!template.includes('Демонстрационный повторный анализ'), 'демо-подпись кнопки заменена реальной');
  assert.ok(!template.includes('analysisTimers'), 'демо-таймер удалён');
});

test('шаблон reports.html: кнопки проверки открывают её отчёт, а не приложение прогона', () => {
  const template = readFileSync(resolve(DEMO, 'src', 'reports.html'), 'utf8');
  assert.ok(template.includes('const report = check.report;'), 'кнопки берут отчёт проверки');
  assert.ok(template.includes('data-pdf="open"') && template.includes('data-pdf="download"'), 'у кнопок есть назначение открыть и скачать');
  assert.ok(!template.includes("const appendix = run.documents.find"), 'общее приложение под проверку не подставляется');
  assert.ok(template.includes('applyReportActions'), 'опубликованный отчёт агента заменяет кнопки проверки');
});
