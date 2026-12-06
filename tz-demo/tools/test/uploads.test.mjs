import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectSections, parseDrawingName } from '../uploads.mjs';

test('parseDrawingName: базовый выпуск без изм.', () => {
  assert.deepEqual(parseDrawingName('21.08_2025-7.3-ОВ.pdf'), {
    section: 'ОВ', complex: '7.3', date: '21.08.2025', version: 0,
  });
});

test('parseDrawingName: версия изм.N и разные разделители даты', () => {
  assert.deepEqual(parseDrawingName('21.08_2025-7.3-АР изм.5.pdf'), {
    section: 'АР', complex: '7.3', date: '21.08.2025', version: 5,
  });
  assert.deepEqual(parseDrawingName('05-01-2026-1Пр-КЖ1.pdf'), {
    section: 'КЖ1', complex: '1Пр', date: '05.01.2026', version: 0,
  });
  assert.deepEqual(parseDrawingName('05_01_2026-1Пр-7.3-КЖ5.pdf'), {
    section: 'КЖ5', complex: '1Пр-7.3', date: '05.01.2026', version: 0,
  });
  assert.deepEqual(parseDrawingName('05.05_2026-7.3-АИ изм.1.pdf'), {
    section: 'АИ', complex: '7.3', date: '05.05.2026', version: 1,
  });
});

test('parseDrawingName: неподходящее имя — ошибка с именем файла', () => {
  assert.throws(() => parseDrawingName('чертеж.pdf'), /чертеж\.pdf/);
});

function fakeDir(files) {
  const dir = mkdtempSync(join(tmpdir(), 'uploads-'));
  for (const [name, size] of Object.entries(files)) writeFileSync(join(dir, name), Buffer.alloc(size));
  return dir;
}

test('collectSections: группировка по разделам, сортировка версий и разделов', () => {
  const dir = fakeDir({
    '21.08_2025-7.3-АР.pdf': 100,
    '21.08_2025-7.3-АР изм.2.pdf': 200,
    '21.08_2025-7.3-АР изм.1.pdf': 150,
    '05-01-2026-1Пр-КЖ1.pdf': 300,
  });
  const sections = collectSections(dir);
  assert.deepEqual(sections.map((s) => s.code), ['АР', 'КЖ1']);
  const ar = sections[0];
  assert.deepEqual(ar.versions.map((v) => v.num), [0, 1, 2]);
  assert.deepEqual(ar.versions.map((v) => v.label), ['базовая', 'изм.1', 'изм.2']);
  const base = ar.versions[0];
  assert.equal(base.file, '21.08_2025-7.3-АР.pdf');
  assert.equal(base.size, 100);
  assert.equal(base.date, '21.08.2025');
  assert.equal(base.uploadedAt, '21.08.2025 12:00');
  assert.equal(base.seeded, true);
  assert.ok(base.href.endsWith(encodeURIComponent('21.08_2025-7.3-АР.pdf')));
});

test('collectSections: дубликат версии — ошибка', () => {
  const dir = fakeDir({
    '21.08_2025-7.3-АР изм.1.pdf': 100,
    '05.05_2026-7.3-АР изм.1.pdf': 100,
  });
  assert.throws(() => collectSections(dir), /изм\.1/);
});

test('collectSections: пустой каталог — ошибка', () => {
  assert.throws(() => collectSections(fakeDir({})), /нет PDF/);
});
