import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectReports } from '../report-store.mjs';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const data = {
  run: {
    id: '2026-12-05-7.3-first-batch', date: '05.12.2026', rev: 5,
    object: 'Дом 7.3', complex: 'Квартал 7', tz: 'ТЗ, ревизия 5',
    protocol_title: 'Протокол', appendix_title: 'Приложение',
    outputs: { protocol: '01.md', appendix: '02.md' },
    statuses: ['соответствует', 'не соответствует', 'частично', 'не проверено'],
  },
  checks: [{ id: 'П-01', status: 'не соответствует', facts: [{ sheet: 'АР.1', text: 'Факт', crops: [{ id: 'C-01' }] }] }],
};

test('collectReports читает документы, вырезки и индекс PDF проверки', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tz-report-store-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const runDir = join(root, data.run.id);
  await mkdir(join(runDir, 'checks'), { recursive: true });
  await mkdir(join(runDir, 'crops'), { recursive: true });
  await writeFile(join(runDir, 'checks.json'), JSON.stringify(data));
  await writeFile(join(runDir, '01.pdf'), '%PDF-1.4');
  await writeFile(join(runDir, '02.pdf'), '%PDF-1.4');
  await writeFile(join(runDir, 'crops', 'C-01.png'), PNG);
  await writeFile(join(runDir, 'checks', 'П-01.pdf'), '%PDF-1.4');
  await writeFile(join(runDir, 'checks', '_index.json'), JSON.stringify({ 'П-01': { file: 'П-01.pdf', pages: [2, 2] } }));
  const [input] = await collectReports(root);
  assert.equal(input.directory, data.run.id);
  assert.equal(input.files['01.pdf'].signature, '%PDF');
  assert.equal(input.crops['C-01'].signature, 'PNG');
  assert.deepEqual(input.checkReports['П-01'], { name: 'П-01.pdf', size: 8, signature: '%PDF' });
});
