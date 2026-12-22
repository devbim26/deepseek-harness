import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COMMON_SECTION, SECTION_CODES, UPLOADS_MARKER, UPLOADS_REGISTRY, documentsOf, domainOfSection, drawing5Tz, drawing5Tree,
  drawingHouseName, isSafeDocumentPath, isSafeFileName, isSafeSegment, isSectionCode, isSectionName, materialsOf,
  normalizeHouseName, normalizeQuarterName, parseDrawingName, parseFileName, planFiles, readUploadsRegistry,
  uniqueFileName, uploadsHtml, uploadsSeed, uploadsTree, versionNumber, writeUploadsRegistry,
} from '../uploads.mjs';

const DEMO = resolvePath(dirname(fileURLToPath(import.meta.url)), '..', '..');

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

test('parseFileName: раздел, изменение, дата, марка дома и число листов', () => {
  assert.deepEqual(parseFileName('21.08_2025-7.3-АР изм.5.pdf'), {
    section: 'АР', known: ['АР'], candidates: ['АР'], version: 5, date: '21.08.2025', houseMark: '7.3', sheets: null,
  });
  assert.deepEqual(parseFileName('2026-05-01-7.3-ОВ 74 листа.pdf'), {
    section: 'ОВ', known: ['ОВ'], candidates: ['ОВ'], version: 0, date: '01.05.2026', houseMark: '7.3', sheets: 74,
  });
});

test('parseFileName: изменение пишется сокращённо или полностью', () => {
  for (const [name, version] of [['АР изм 2.pdf', 2], ['АР изм2.pdf', 2], ['АР (изменение 3).pdf', 3], ['АР редакция 4.pdf', 4], ['АР.pdf', 0]]) {
    assert.equal(parseFileName(name).version, version, name);
  }
});

test('parseFileName: раздел не распознан — файл без кода, чужой код, несколько кодов', () => {
  assert.deepEqual(parseFileName('чертеж.pdf'), {
    section: null, known: [], candidates: [], version: 0, date: null, houseMark: null, sheets: null,
  });
  const unknown = parseFileName('дом 8.1 КЖ12.pdf');
  assert.equal(unknown.section, null);
  assert.deepEqual(unknown.candidates, ['КЖ12']);
  assert.equal(unknown.houseMark, '8.1');
  const several = parseFileName('АР+КЖ1.pdf');
  assert.equal(several.section, null);
  assert.deepEqual(several.known, ['АР', 'КЖ1']);
  const words = parseFileName('ТЗ по жилым домам. Ревизия 5 от 06.08.2026.pdf');
  assert.equal(words.section, null);
  assert.deepEqual(words.candidates, []);
});

test('домен раздела: КЖ относится к КР, чужой код домена не имеет', () => {
  assert.equal(domainOfSection('КЖ1'), 'КР');
  assert.equal(domainOfSection('АР'), 'АР');
  assert.equal(domainOfSection('АИ'), null);
});

test('безопасные имена: каталоги, файлы, коды разделов и пути документов', () => {
  assert.equal(isSafeSegment('Квартал 7'), true);
  assert.equal(isSafeSegment('8.1'), true);
  for (const name of ['', ' ', 'a/b', 'a\\b', 'C:', 'CON', '..', 'x.', 'a'.repeat(65)]) assert.equal(isSafeSegment(name), false, name);
  assert.equal(isSafeFileName('21.08_2025-7.3-АР изм.5.pdf'), true);
  for (const name of ['x.txt', '../x.pdf', 'a/b.pdf', '.pdf']) assert.equal(isSafeFileName(name), false, name);
  assert.equal(isSectionCode('КЖ7'), true);
  assert.equal(isSectionCode(COMMON_SECTION), true);
  for (const code of ['кж7', 'АР+КЖ', '', 'ABCDEFG']) assert.equal(isSectionCode(code), false, code);
  assert.equal(isSafeDocumentPath('Квартал 7/7.3/АР/файл.pdf'), true);
  for (const path of ['../x.pdf', 'Квартал 7/../../x.pdf', 'Квартал 7/7.3/АР']) assert.equal(isSafeDocumentPath(path), false, path);
});

function fakeRoot() {
  const root = mkdtempSync(join(tmpdir(), 'uploads-'));
  mkdirSync(join(root, 'drawings'));
  mkdirSync(join(root, 'TZ'));
  writeFileSync(join(root, 'drawings', '21.08_2025-7.3-АР.pdf'), Buffer.alloc(100));
  writeFileSync(join(root, 'drawings', '21.08_2025-7.3-АР изм.1.pdf'), Buffer.alloc(150));
  writeFileSync(join(root, 'TZ', 'ТЗ по жилым домам. Ревизия 5 от 06.08.2026.pdf'), Buffer.alloc(500));
  return root;
}

const BUILDINGS = [{
  name: 'Квартал 7',
  houses: [{
    name: '7.3',
    sections: [
      { mark: 'АР', domain: 'АР', files: [{ label: 'выпуск', sheets: 100, file: '21.08_2025-7.3-АР.pdf' }, { label: 'изм. 1', sheets: 56, file: '21.08_2025-7.3-АР изм.1.pdf' }] },
      { mark: 'КЖ1', domain: 'КР', files: [{ label: 'выпуск', sheets: 17, file: '21.08_2025-7.3-АР.pdf' }] },
    ],
  }],
}];
const MANIFEST = [{ n: 5, name: 'ТЗ по жилым домам', date: '06.08.2026', pages: 292 }];

test('uploadsTree: кварталы и дома из buildings.json, версии по номеру, ссылки на файлы', (t) => {
  const root = fakeRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const tree = uploadsTree({ buildings: BUILDINGS, drawingsDir: join(root, 'drawings'), tzDir: join(root, 'TZ'), manifest: MANIFEST });
  assert.deepEqual(tree.quarters.map((quarter) => quarter.name), ['Квартал 7']);
  const house = tree.quarters[0].houses[0];
  assert.equal(house.name, '7.3');
  assert.deepEqual(house.sections.map((section) => section.code), ['АР', 'КЖ1']);
  const ar = house.sections[0];
  assert.deepEqual(ar.files.map((file) => file.version), [0, 1]);
  assert.deepEqual(ar.files.map((file) => file.label), ['выпуск', 'изм. 1']);
  assert.equal(ar.files[0].size, 100);
  assert.equal(ar.files[0].date, '21.08.2025');
  assert.equal(ar.files[0].uploadedAt, '21.08.2025 12:00');
  assert.equal(ar.files[0].sheets, 100);
  assert.equal(ar.files[0].seeded, true);
  assert.equal(ar.files[0].href, `../NW_documents_raw/drawings/${encodeURIComponent('21.08_2025-7.3-АР.pdf')}`);
  assert.equal(tree.tz.versions[0].n, 5);
  assert.equal(tree.tz.versions[0].seeded, true);
  assert.deepEqual(tree.unlisted, []);
});

test('uploadsTree: отсутствующий файл комплекта — ошибка с именем файла', (t) => {
  const root = fakeRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const buildings = [{ name: 'Квартал 7', houses: [{ name: '7.3', sections: [{ mark: 'АР', files: [{ label: 'выпуск', sheets: 1, file: 'нет.pdf' }] }] }] }];
  assert.throws(() => uploadsTree({ buildings, drawingsDir: join(root, 'drawings'), tzDir: join(root, 'TZ'), manifest: MANIFEST }), /нет\.pdf/);
});

test('uploadsTree: PDF без записи в buildings.json попадает в unlisted и на страницу не выводится', (t) => {
  const root = fakeRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'drawings', '21.08_2025-7.3-ОВ.pdf'), Buffer.alloc(10));
  const tree = uploadsTree({ buildings: BUILDINGS, drawingsDir: join(root, 'drawings'), tzDir: join(root, 'TZ'), manifest: MANIFEST });
  assert.deepEqual(tree.unlisted, ['21.08_2025-7.3-ОВ.pdf']);
});

test('uploadsTree: реестр добавляет кварталы, дома, разделы и файлы; общий раздел идёт последним', (t) => {
  const root = fakeRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const registry = {
    version: 1,
    quarters: [{ name: 'Квартал 8', houses: ['8.1'] }],
    files: [
      { quarter: 'Квартал 8', house: '8.1', section: COMMON_SECTION, file: 'скан.pdf', path: 'Квартал 8/8.1/Общие документы/скан.pdf', size: 5, version: 0, date: null, uploadedAt: '07.12.2026 10:00', sheets: null, houseMark: null },
      { quarter: 'Квартал 8', house: '8.1', section: 'ОВ', file: 'ОВ изм.1.pdf', path: 'Квартал 8/8.1/ОВ/ОВ изм.1.pdf', size: 7, version: 1, date: '01.12.2026', uploadedAt: '07.12.2026 10:01', sheets: 12, houseMark: '8.1' },
    ],
    tz: [{ n: 6, file: 'ТЗ 6.pdf', path: 'TZ/ТЗ 6.pdf', size: 900, date: '07.12.2026', uploadedAt: '07.12.2026 10:02' }],
  };
  const tree = uploadsTree({ buildings: BUILDINGS, drawingsDir: join(root, 'drawings'), tzDir: join(root, 'TZ'), manifest: MANIFEST, registry, hrefOf: (path) => `/api/documents/${path}` });
  assert.deepEqual(tree.quarters.map((quarter) => quarter.name), ['Квартал 7', 'Квартал 8']);
  const house = tree.quarters[1].houses[0];
  assert.equal(house.name, '8.1');
  assert.deepEqual(house.sections.map((section) => section.code), ['ОВ', COMMON_SECTION]);
  assert.equal(house.sections[0].files[0].seeded, false);
  assert.equal(house.sections[0].files[0].href, '/api/documents/Квартал 8/8.1/ОВ/ОВ изм.1.pdf');
  assert.equal(house.sections[1].common, true);
  assert.deepEqual(tree.tz.versions.map((version) => version.n), [5, 6]);
  assert.equal(tree.tz.versions[1].seeded, false);
});

test('uploadsTree: файл реестра без дома — ошибка', (t) => {
  const root = fakeRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const registry = { version: 1, quarters: [], files: [{ quarter: 'Квартал 9', house: '9.1', section: 'АР', file: 'x.pdf', path: 'Квартал 9/9.1/АР/x.pdf', size: 1, version: 0, date: null, uploadedAt: '07.12.2026 10:00', sheets: null, houseMark: null }], tz: [] };
  assert.throws(() => uploadsTree({ buildings: BUILDINGS, drawingsDir: join(root, 'drawings'), tzDir: join(root, 'TZ'), manifest: MANIFEST, registry }), /Квартал 9/);
});

test('materialsOf: комплекты дома по доменам, как в строке «Материалы» задания', (t) => {
  const root = fakeRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const tree = uploadsTree({ buildings: BUILDINGS, drawingsDir: join(root, 'drawings'), tzDir: join(root, 'TZ'), manifest: MANIFEST });
  assert.deepEqual(materialsOf(tree, 'Квартал 7', '7.3'), {
    АР: 'выпуск (100 л.), изм. 1 (56 л.)',
    КР: 'выпуск (17 л.)',
  });
  assert.deepEqual(materialsOf(tree, 'Квартал 7', 'нет'), {});
  // Второй раздел того же домена начинается своей маркой; загруженный файл без листов подписи не получает.
  const registry = {
    version: 1, quarters: [],
    files: [{ quarter: 'Квартал 7', house: '7.3', section: 'КЖ2', file: 'КЖ2.pdf', path: 'Квартал 7/7.3/КЖ2/КЖ2.pdf', size: 9, version: 0, date: null, uploadedAt: '07.12.2026 10:00', sheets: null, houseMark: null }],
    tz: [],
  };
  const withUpload = uploadsTree({ buildings: BUILDINGS, drawingsDir: join(root, 'drawings'), tzDir: join(root, 'TZ'), manifest: MANIFEST, registry });
  assert.equal(materialsOf(withUpload, 'Квартал 7', '7.3').КР, 'КЖ1: выпуск (17 л.); КЖ2: выпуск');
});

test('documentsOf: отдельная запись на каждый документ и версию с доменом требований', (t) => {
  const root = fakeRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const tree = uploadsTree({ buildings: BUILDINGS, drawingsDir: join(root, 'drawings'), tzDir: join(root, 'TZ'), manifest: MANIFEST });
  const documents = documentsOf(tree, 'Квартал 7', '7.3');
  assert.deepEqual(documents.map((doc) => [doc.section, doc.domain, doc.version, doc.label, doc.file, doc.sheets]), [
    ['АР', 'АР', 0, 'выпуск', '21.08_2025-7.3-АР.pdf', 100],
    ['АР', 'АР', 1, 'изм. 1', '21.08_2025-7.3-АР изм.1.pdf', 56],
    ['КЖ1', 'КР', 0, 'выпуск', '21.08_2025-7.3-АР.pdf', 17],
  ]);
  assert.equal(new Set(documents.map((doc) => doc.key)).size, 3, 'ключи документов и версий не повторяются');
  assert.ok(documents.every((doc) => doc.status === 'ready'));
  assert.deepEqual(documentsOf(tree, 'Квартал 7', 'нет'), []);
});

test('planFiles: распознанный файл, общий раздел, конфликт версии и чужой дом', (t) => {
  const root = fakeRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const tree = uploadsTree({ buildings: BUILDINGS, drawingsDir: join(root, 'drawings'), tzDir: join(root, 'TZ'), manifest: MANIFEST });
  const items = planFiles(tree, 'Квартал 7', '7.3', [
    { name: '21.08_2025-7.3-АР изм.2.pdf', size: 10 },
    { name: '21.08_2025-7.3-АР изм.1.pdf', size: 10 },
    { name: 'скан.pdf', size: 10 },
    { name: '05-01-2026-1Пр-КЖ2.pdf', size: 10 },
    { name: 'заметка.txt', size: 10 },
  ]);
  assert.deepEqual(items.map((item) => item.target.section), ['АР', 'АР', COMMON_SECTION, 'КЖ2', COMMON_SECTION]);
  assert.deepEqual(items[0].warnings, []);
  assert.equal(items[1].target.conflict, true);
  assert.equal(items[1].target.suggestedVersion, 2);
  assert.match(items[1].warnings.join(' '), /уже есть изм\. 1/);
  assert.match(items[2].warnings.join(' '), /раздел не распознан/);
  assert.match(items[3].warnings.join(' '), /дом 1Пр/);
  assert.match(items[4].warnings.join(' '), /не PDF/);
  assert.throws(() => planFiles(tree, 'Квартал 7', 'нет', []), /нет дома/);
});

test('реестр: чтение отсутствующего файла, запись и чтение, битый файл — ошибка', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'uploads-registry-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, UPLOADS_REGISTRY);
  assert.deepEqual(readUploadsRegistry(path), { version: 1, quarters: [], files: [], tz: [] });
  const registry = {
    version: 1,
    quarters: [{ name: 'Квартал 8', houses: ['8.1'] }],
    files: [{ quarter: 'Квартал 8', house: '8.1', section: 'АР', file: 'x.pdf', path: 'Квартал 8/8.1/АР/x.pdf', size: 3, version: 0, date: null, uploadedAt: '07.12.2026 10:00', sheets: null, houseMark: null }],
    tz: [],
  };
  writeUploadsRegistry(path, registry);
  assert.deepEqual(readUploadsRegistry(path), registry);
  writeFileSync(path, '{');
  assert.throws(() => readUploadsRegistry(path), /не читается как JSON/);
  writeFileSync(path, JSON.stringify({ version: 1, quarters: [], files: [{ quarter: 'Квартал 8' }], tz: [] }));
  assert.throws(() => readUploadsRegistry(path), /files\[0\]\.house/);
});

test('uniqueFileName: совпадающее имя получает номер в скобках', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'uploads-name-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.equal(uniqueFileName(root, 'АР.pdf'), 'АР.pdf');
  writeFileSync(join(root, 'АР.pdf'), '');
  assert.equal(uniqueFileName(root, 'АР.pdf'), 'АР (2).pdf');
  writeFileSync(join(root, 'АР (2).pdf'), '');
  assert.equal(uniqueFileName(root, 'АР.pdf'), 'АР (3).pdf');
});

test('uploadsSeed: дерево из каталога и реестра, uploadsHtml: маркер заменён одним объявлением SEED', (t) => {
  const root = fakeRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const seed = uploadsSeed({
    manifest: MANIFEST, buildings: BUILDINGS, drawingsDir: join(root, 'drawings'), tzDir: join(root, 'TZ'),
    registryPath: join(root, UPLOADS_REGISTRY),
  });
  assert.equal(seed.tz.name, 'ТЗ по жилым домам');
  assert.deepEqual(seed.sections, SECTION_CODES);
  const html = uploadsHtml('<script>\n/*__UPLOADS_DATA__*/\n</script>', { tz: { name: 'a<b', versions: [] }, quarters: [] });
  const match = /^<script>\nconst SEED = (.*);\n<\/script>$/.exec(html);
  assert.ok(match, 'маркер заменён одним объявлением SEED');
  assert.equal(JSON.parse(match[1]).tz.name, 'a<b');
  assert.ok(!html.includes('<b'));
  assert.throws(() => uploadsHtml('<script></script>', {}), new RegExp(UPLOADS_MARKER.replace(/[/*]/g, '\\$&')));
});

test('шаблон uploads.html: маркер, навигация и маршруты загрузки', () => {
  const template = readFileSync(resolvePath(DEMO, 'src', 'uploads.html'), 'utf8');
  assert.ok(template.includes(UPLOADS_MARKER), 'в шаблоне есть маркер данных');
  // Навигация ведёт на страницы демо этого сервера; TZ-control.html на нём не раздаётся (редирект на корень) — её ссылки нет.
  for (const href of ['TZ-structured.html', 'TZ-reports.html']) {
    assert.ok(template.includes(`href="${href}"`), `навигация содержит ${href}`);
  }
  assert.ok(!template.includes('href="TZ-control.html"'), 'навигация не содержит TZ-control.html — на этом сервере её нет');
  for (const route of ['/api/uploads', '/api/uploads/plan', '/api/uploads/file', '/api/uploads/objects', '/api/uploads/tz', '/api/uploads/documents']) {
    assert.ok(template.includes(route), `страница обращается к ${route}`);
  }
  const structured = readFileSync(resolvePath(DEMO, 'src', 'structured.html'), 'utf8');
  assert.ok(structured.includes('/api/uploads/houses'), 'шапка структурированного ТЗ берёт живые дома из «Чертежей»');
  for (const marker of ['delete-quarter', 'delete-house', 'version-delete', 'confirm-dialog', 'new-menu', 'delete-menu', 'menu-pop']) {
    assert.ok(template.includes(marker), `в шаблоне есть ${marker}`);
  }
  assert.ok(!template.includes('class="btn" id="new-quarter"'), 'квартал и дом выбираются из меню «Новый», а не отдельными кнопками');
  assert.ok(!template.includes('class="btn btn-danger" id="delete-quarter"'), 'квартал и дом выбираются из меню «Удалить», а не отдельными кнопками');
  assert.ok(!template.includes('localStorage'), 'состояние хранится на сервере, а не в браузере');
  // Несколько файлов сразу, папка перетаскиванием, статусы с полосками и мусорка отмены.
  for (const marker of ['webkitdirectory', 'filesFromDrop', 'const CONCURRENCY', 'upload-summary', 'trash-btn', 'cancelRequested']) {
    assert.ok(template.includes(marker), `в шаблоне есть ${marker}`);
  }
  // Понятные кнопки окна загрузки и динамический статус-бар с временем в основном окне.
  for (const marker of ['upload-close', 'upload-hint', 'upload-live', 'upload-live-elapsed', 'renderLiveBar', 'fmtElapsed']) {
    assert.ok(template.includes(marker), `в шаблоне есть ${marker}`);
  }
});

test('главная страница ссылается на TZ-uploads.html из шапки', () => {
  const index = readFileSync(resolvePath(DEMO, 'src', 'index.html'), 'utf8');
  assert.ok(index.includes('href="TZ-uploads.html"'), 'в шапке главной есть переход на страницу загрузки');
});

test('имена и версии drawing5: нормализация квартала, дома и метки версии', () => {
  assert.equal(normalizeQuarterName('8'), 'Квартал 8');
  assert.equal(normalizeQuarterName('Квартал 7'), 'Квартал 7');
  assert.equal(normalizeHouseName('Здание 7.3'), '7.3');
  assert.equal(drawingHouseName('8.1'), 'Здание 8.1');
  assert.equal(isSectionName('Прочее'), true);
  assert.equal(isSectionName('КЖ1'), true);
  assert.equal(isSectionName('a/b'), false);
  assert.equal(versionNumber('изм. 2'), 2);
  assert.equal(versionNumber('v3'), 3);
  assert.equal(versionNumber('выпуск'), 0);
  assert.equal(COMMON_SECTION, 'Прочее');
  assert.equal(isSectionCode(COMMON_SECTION), true);
});

function fakeDrawing5() {
  return {
    quarters: [
      {
        development_id: 'dev_7', name: 'Квартал 7', houses: [{
          house_id: 'house_73', name: 'Здание 7.3', sections: [{
            section_id: 'ar', name: 'АР', versions: [
              { document_id: 'doc_1', version: 'v1', name: '21.08_2025-7.3-АР.pdf', status: 'ready', ready_at: '2025-08-21T12:00:00Z', sheets_total: 100,
                timings: { codec_s: 141.2, pages_s: 465.4, crops_s: 64, total_s: 672.6, pages_workers: 1, page_ms: [220, 18000] } },
              { document_id: 'doc_2', version: 'v2', name: '21.08_2025-7.3-АР изм.2.pdf', status: 'processing', ready_at: null, sheets_total: null,
                progress: 'этап 2/3: страницы 12/45', pages_done: 12, pages_total: 45 },
            ],
          }, {
            section_id: 'misc', name: 'Прочее', versions: [
              { document_id: 'doc_3', version: '1', name: 'скан.pdf', status: 'failed', ready_at: null, sheets_total: null, error: 'битый PDF' },
            ],
          }],
        }],
      },
    ],
    tzDocs: [
      {
        document_id: 'tz_1', level: 'company', category: 'tz', name: 'ТЗ по жилым домам. Ревизия 5 от 06.08.2026.pdf',
        status: 'ready', versions: [{ version: 'v1', file: 'ТЗ по жилым домам. Ревизия 5 от 06.08.2026.pdf', status: 'ready', created: '2026-11-25T15:25:06Z', pages: 292 }],
      },
      {
        document_id: 'tz_2', level: 'company', category: 'tz', name: 'ТЗ по жилым домам. Ревизия 6.pdf',
        status: 'processing', versions: [{ version: 'v1', file: 'ТЗ по жилым домам. Ревизия 6.pdf', status: 'processing', created: '2026-12-17T10:00:00Z', pages: null }],
      },
      {
        document_id: 'tz_brief', level: 'company', category: 'briefs', name: 'Бриф.pdf',
        status: 'ready', versions: [{ version: 'v1', file: 'Бриф.pdf', status: 'ready', created: '2026-11-26T10:00:00Z', pages: 1 }],
      },
    ],
  };
}

test('drawing5Tree: все кварталы, дома и разделы, статус версии и «Прочее» последним', () => {
  const source = fakeDrawing5();
  const tree = drawing5Tree({ quarters: source.quarters, tzDocs: source.tzDocs });
  assert.deepEqual(tree.quarters.map((quarter) => quarter.name), ['Квартал 7']);
  const house = tree.quarters[0].houses[0];
  assert.equal(house.name, '7.3');
  assert.equal(house.houseId, 'house_73');
  assert.equal(house.developmentId, 'dev_7');
  assert.deepEqual(house.sections.map((section) => section.code), ['АР', 'Прочее']);
  assert.equal(house.sections[1].common, true);
  const ar = house.sections[0];
  assert.deepEqual(ar.files.map((file) => file.label), ['v1', 'v2']);
  assert.deepEqual(ar.files.map((file) => file.version), [1, 2]);
  assert.equal(ar.files[0].uploadedAt, '21.08.2025 12:00');
  assert.equal(ar.files[0].sheets, 100);
  assert.equal(ar.files[1].status, 'processing');
  assert.equal(ar.files[1].uploadedAt, '—');
  assert.deepEqual(ar.files[0].timings, {
    codec_s: 141.2, pages_s: 465.4, crops_s: 64, total_s: 672.6,
    pages_workers: 1, page_ms: [220, 18000],
  });
  assert.equal(ar.files[0].progress, null);
  assert.equal(ar.files[1].progress, 'этап 2/3: страницы 12/45');
  assert.equal(ar.files[1].pagesDone, 12);
  assert.equal(ar.files[1].pagesTotal, 45);
  assert.equal(house.sections[1].files[0].status, 'failed');
  assert.equal(house.sections[1].files[0].error, 'битый PDF');
  assert.equal(materialsOf(tree, 'Квартал 7', '7.3').АР, 'v1 (100 л.), v2');
  assert.deepEqual(tree.tz.versions.map((version) => version.n), [5, 6]);
  assert.equal(tree.tz.name, 'ТЗ по жилым домам');
  assert.equal(tree.tz.versions[1].status, 'processing');
  // ТЗ без документов категории tz — пустые версии без ошибки.
  assert.deepEqual(drawing5Tz([{ document_id: 'b', level: 'company', category: 'briefs', versions: [] }]), { name: 'Техническое задание', versions: [] });
});
