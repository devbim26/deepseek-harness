// История проверок из прогонов: чтение runs, последняя проверка по записи, имена PDF.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { indexRuns, readNwRuns, readRuns } from '../bot/runs.mjs';

const store = (t) => {
  const root = mkdtempSync(join(tmpdir(), 'tz-bot-runs-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
};

// Прогон: checks.json с полями по контракту reports.mjs и необязательный PDF протокола.
const writeRun = (root, { directory, date, recordId = 'ТЗ5-0001', status = 'соответствует', withPdf = true }) => {
  const dir = join(root, directory);
  mkdirSync(dir, { recursive: true });
  const run = {
    id: directory, date, rev: 5, object: 'Дом 7.3', complex: 'Квартал 7', tz: 'ТЗ рев. 5',
    protocol_title: 'Протокол', appendix_title: 'Приложение',
    outputs: { protocol: '01_Протокол.md', appendix: '02_Приложение.md' },
    statuses: ['соответствует', 'не соответствует'],
  };
  const checks = [{ id: 'П-01', status, title: 'Проверка', registry: [{ id: recordId, quote: 'цитата' }], requirement: 'требование', found: 'найдено', conclusion: 'вывод' }];
  writeFileSync(join(dir, 'checks.json'), JSON.stringify({ run, checks }));
  if (withPdf) writeFileSync(join(dir, '01_Протокол.pdf'), '%PDF-1.4 протокол');
};

test('прогон: читаются checks.json, имена PDF и наличие файла', (t) => {
  const root = store(t);
  writeRun(root, { directory: '2026-12-01-7.3-demo', date: '01.12.2026' });
  const runs = readRuns(root);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].directory, '2026-12-01-7.3-demo');
  assert.deepEqual(runs[0].documents, { protocol: '01_Протокол.pdf', appendix: '02_Приложение.pdf' });
  assert.equal(runs[0].files.protocol, true);
  assert.equal(runs[0].files.appendix, false);
});

test('запись: последняя проверка — из прогона с поздней датой', (t) => {
  const root = store(t);
  writeRun(root, { directory: '2026-12-01-7.3-demo', date: '01.12.2026' });
  writeRun(root, { directory: '2026-12-05-7.3-batch', date: '05.12.2026', status: 'не соответствует', withPdf: false });
  const index = indexRuns(readRuns(root));
  const entry = index.get('ТЗ5-0001');
  assert.equal(entry.run.date, '05.12.2026');
  assert.equal(entry.directory, '2026-12-05-7.3-batch');
  assert.equal(entry.check.status, 'не соответствует');
  assert.equal(entry.files.protocol, false);
});

test('прогон с битым checks.json и отсутствующий каталог пропускаются', (t) => {
  const root = store(t);
  mkdirSync(join(root, '2026-12-02-broken'), { recursive: true });
  writeFileSync(join(root, '2026-12-02-broken', 'checks.json'), '{ не json');
  writeRun(root, { directory: '2026-12-01-7.3-demo', date: '01.12.2026' });
  assert.equal(readRuns(root).length, 1);
  assert.equal(readRuns(join(root, 'нет-такого')).length, 0);
});

// Прогон плагина проверок NW: JSON журнала и опубликованный PDF в корне отчётов.
const writeNwRun = (root, {
  file,
  createdAt = '2026-12-15T08:00:00.000Z',
  recordId = 'ТЗ5-0001',
  reportPath = `NW/Квартал 7/${recordId} — 7.3.pdf`,
  reportName,
  answer = 'соответствует частично\n\nФакт: стяжка 40 мм',
  withReport = true,
  task,
} = {}) => {
  const runsDir = join(root, 'runs');
  const reportsRoot = join(root, 'reports');
  mkdirSync(runsDir, { recursive: true });
  if (withReport && reportPath) {
    const full = join(reportsRoot, ...reportPath.split('/'));
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, '%PDF-1.4 отчёт');
  }
  const run = {
    id: file.replace(/\.json$/, ''),
    createdAt,
    task: task ?? `Задача: ${recordId} · Проверка\nОбъект: Квартал 7, дом 7.3`,
    quarter: 'Квартал 7', house: '7.3', status: 'done',
    steps: [{ status: 'done', answer, reportPath, ...(reportName === undefined ? {} : { reportName }), finishedAt: createdAt }],
  };
  writeFileSync(join(runsDir, file), JSON.stringify(run));
  return { runsDir, reportsRoot };
};

test('журнал NW: PDF последнего прогона записи, имя, время и путь', (t) => {
  const root = store(t);
  const options = writeNwRun(root, { file: 'run-1.json' });
  const runs = readNwRuns(options);
  assert.equal(runs.length, 1);
  const entry = indexRuns(runs).get('ТЗ5-0001');
  assert.equal(entry.run.date, '15.12.2026');
  assert.deepEqual(entry.documents, { report: 'ТЗ5-0001 — 7.3.pdf' });
  assert.equal(entry.files.report, true);
  assert.match(entry.times.report, /^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}$/);
  assert.equal(entry.check.status, 'соответствует частично');
  assert.match(entry.check.summary, /Факт: стяжка 40 мм/);
  assert.equal(entry.paths.report, join(options.reportsRoot, 'NW', 'Квартал 7', 'ТЗ5-0001 — 7.3.pdf'));
});

test('журнал NW: краткий отчёт из ответа — смысловые строки без markdown и служебных ссылок', (t) => {
  const root = store(t);
  const answer = [
    'соответствует частично',
    '',
    '| ID | Лист | Факт |',
    '|---|---|---|',
    '| СТ-1 | 37 | 40 мм |',
    '',
    'Факт: на листе 37 стяжка **40 мм**.',
    'Противоречия: марка М150 вместо М100.',
    'Вывод: толщина соответствует, проверка закрыта частично.',
    '**Опубликовано:** [отчёт](NW/файл.pdf).',
  ].join('\n');
  writeNwRun(root, { file: 'run-1.json', answer });
  const entry = indexRuns(readNwRuns({ runsDir: join(root, 'runs'), reportsRoot: join(root, 'reports') })).get('ТЗ5-0001');
  assert.match(entry.check.summary, /^Вывод: толщина соответствует/);
  assert.ok(entry.check.summary.includes('Факт: на листе 37 стяжка 40 мм.'));
  assert.ok(!entry.check.summary.includes('|'));
  assert.ok(!entry.check.summary.includes('Опубликовано'));
});

test('журнал NW: краткий отчёт из json-блока ответа — факт и что запросить', (t) => {
  const root = store(t);
  const answer = [
    'соответствует частично',
    '',
    'Текстовый вывод проверки.',
    '',
    '```json',
    '{"verdict":"соответствует частично","fact":"Найден потолок 2200 мм.","evidence":"АИ л. 120.","note":"Запросить изм. АР 1–5."}',
    '```',
  ].join('\n');
  writeNwRun(root, { file: 'run-1.json', answer });
  const entry = indexRuns(readNwRuns({ runsDir: join(root, 'runs'), reportsRoot: join(root, 'reports') })).get('ТЗ5-0001');
  assert.equal(entry.check.summary, 'Факт: Найден потолок 2200 мм. · Запросить: изм. АР 1–5.');
});

test('журнал NW: последний прогон по времени создания, а не по имени файла', (t) => {
  const root = store(t);
  writeNwRun(root, { file: 'run-a.json', createdAt: '2026-12-15T08:00:00.000Z', reportPath: 'NW/old.pdf', answer: 'не проверено' });
  writeNwRun(root, { file: 'run-z.json', createdAt: '2026-12-15T10:00:00.000Z', reportPath: 'NW/new.pdf', answer: 'отклонение' });
  const entry = indexRuns(readNwRuns({ runsDir: join(root, 'runs'), reportsRoot: join(root, 'reports') })).get('ТЗ5-0001');
  assert.equal(entry.run.id, 'run-z');
  assert.equal(entry.check.status, 'отклонение');
  assert.equal(entry.documents.report, 'new.pdf');
});

test('журнал NW: без файла отчёта, чужой путь, битый JSON и прогоны без одной записи пропускаются', (t) => {
  const root = store(t);
  const options = writeNwRun(root, { file: 'valid.json', reportPath: 'NW/ok.pdf' });
  writeNwRun(root, { file: 'missing.json', recordId: 'ТЗ5-0002', withReport: false });
  writeNwRun(root, { file: 'empty-path.json', recordId: 'ТЗ5-0003', reportPath: '' });
  writeFileSync(join(root, 'outside.pdf'), '%PDF-1.4 чужой файл');
  writeNwRun(root, { file: 'escape.json', recordId: 'ТЗ5-0004', reportPath: '../outside.pdf', withReport: false });
  writeFileSync(join(options.runsDir, 'broken.json'), '{ не json');
  writeNwRun(root, { file: 'no-id.json', recordId: 'ТЗ5-0005', task: 'проверь входную группу' });
  writeNwRun(root, { file: 'two-ids.json', recordId: 'ТЗ5-0006', task: 'Задача: ТЗ5-0006 и ТЗ5-0007 · Проверка' });
  assert.deepEqual(readNwRuns(options).map((item) => item.run.id), ['valid']);
});

test('история: более поздний прогон NW заменяет демо-прогон той же записи', (t) => {
  const root = store(t);
  writeRun(root, { directory: '2026-12-05-7.3-batch', date: '05.12.2026' });
  const options = writeNwRun(store(t), { file: 'run-new.json', createdAt: '2026-12-15T08:00:00.000Z', reportPath: 'NW/new.pdf' });
  const entry = indexRuns([...readRuns(root), ...readNwRuns(options)]).get('ТЗ5-0001');
  assert.equal(entry.documents.report, 'new.pdf');
  assert.equal(entry.check.status, 'соответствует частично');
});
