// История проверок из прогонов: чтение runs, последняя проверка по записи, имена PDF.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { indexRuns, readRuns } from '../bot/runs.mjs';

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
