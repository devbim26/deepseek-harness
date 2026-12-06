import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectSections, parseDrawingName, UPLOADS_MARKER, uploadsHtml, uploadsSeed } from '../uploads.mjs';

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

test('uploadsSeed: ревизия ТЗ из манифеста с реальным PDF и разделы', () => {
  const tzDir = fakeDir({ 'ТЗ по жилым домам. Ревизия 5 от 06.08.2026.pdf': 500 });
  const drawingsDir = fakeDir({ '21.08_2025-7.3-ОВ.pdf': 100 });
  const manifest = [{ n: 5, name: 'ТЗ по жилым домам', date: '06.08.2026', pages: 292, firstTextPage: 6, textPages: 47, appendices: 38 }];
  const seed = uploadsSeed({ manifest, drawingsDir, tzDir });
  assert.equal(seed.tz.name, 'ТЗ по жилым домам');
  assert.equal(seed.tz.versions.length, 1);
  const version = seed.tz.versions[0];
  assert.deepEqual({ n: version.n, date: version.date, pages: version.pages, size: version.size, uploadedAt: version.uploadedAt, seeded: version.seeded }, {
    n: 5, date: '06.08.2026', pages: 292, size: 500, uploadedAt: '06.08.2026 12:00', seeded: true,
  });
  assert.ok(version.href.endsWith(encodeURIComponent('ТЗ по жилым домам. Ревизия 5 от 06.08.2026.pdf')));
  assert.deepEqual(seed.sections.map((s) => s.code), ['ОВ']);
});

test('uploadsSeed: нет PDF ревизии — ошибка с номером ревизии', () => {
  const tzDir = fakeDir({ 'ТЗ по жилым домам. Ревизия 4 от 01.01.2026.pdf': 100 });
  const drawingsDir = fakeDir({ '21.08_2025-7.3-ОВ.pdf': 100 });
  const manifest = [{ n: 5, name: 'ТЗ по жилым домам', date: '06.08.2026', pages: 292, firstTextPage: 6, textPages: 47, appendices: 38 }];
  assert.throws(() => uploadsSeed({ manifest, drawingsDir, tzDir }), /ревизии 5/);
});

test('uploadsHtml: маркер заменён одним объявлением SEED, < экранирован', () => {
  const template = '<script>\n/*__UPLOADS_DATA__*/\n</script>';
  const html = uploadsHtml(template, { tz: { name: 'a<b', versions: [] }, sections: [] });
  const match = /^<script>\nconst SEED = (.*);\n<\/script>$/.exec(html);
  assert.ok(match, 'маркер заменён одним объявлением SEED');
  assert.equal(JSON.parse(match[1]).tz.name, 'a<b');
  assert.ok(!html.includes('<b'));
});

test('uploadsHtml: шаблон без маркера — ошибка', () => {
  assert.throws(() => uploadsHtml('<script></script>', {}), new RegExp(UPLOADS_MARKER.replace(/[/*]/g, '\\$&')));
});

import { readFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEMO = resolvePath(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('шаблон uploads.html: маркер, навигация и ключ реестра', () => {
  const template = readFileSync(resolvePath(DEMO, 'src', 'uploads.html'), 'utf8');
  assert.ok(template.includes(UPLOADS_MARKER), 'в шаблоне есть маркер данных');
  // Навигация ведёт на страницы демо этого сервера; TZ-control.html на нём не раздаётся (редирект на корень) — её ссылки нет.
  for (const href of ['TZ-structured.html', 'TZ-reports.html']) {
    assert.ok(template.includes(`href="${href}"`), `навигация содержит ${href}`);
  }
  assert.ok(!template.includes('href="TZ-control.html"'), 'навигация не содержит TZ-control.html — на этом сервере её нет');
  assert.ok(template.includes('tz-demo.uploads.v1'), 'ключ localStorage зафиксирован');
});

test('главная страница ссылается на TZ-uploads.html из шапки', () => {
  const index = readFileSync(resolvePath(DEMO, 'src', 'index.html'), 'utf8');
  assert.ok(index.includes('href="TZ-uploads.html"'), 'в шапке главной есть переход на страницу загрузки');
});
