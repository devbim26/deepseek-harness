// Размеченный PDF: чистый план аннотаций (дедупликация, порядок документов, заметки),
// кэш сборки по отпечатку входов и рендер через PyMuPDF.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  collectCheckAnnotations,
  createAnnotatedPdf,
  mergePlan,
  verdictLabel,
  verdictTone,
} from '../annotated.mjs';

const SCRIPT = resolve('tz-demo/tools/annotated-pdf.py');

const cropMeta = (file, page = 2) => ({
  file,
  sheet: '7.3-АР.2',
  page,
  rect: [100, 200, 400, 300],
  note: '',
});

test('вердикты: подписи и тона для цветов разметки', () => {
  assert.equal(verdictLabel('соответствует'), 'Соответствует');
  assert.equal(verdictLabel('частично'), 'Соответствует частично');
  assert.equal(verdictLabel('не соответствует'), 'Не соответствует');
  assert.equal(verdictLabel('не проверено'), 'Не проверено');
  assert.equal(verdictLabel(undefined), 'Не проверено');
  assert.equal(verdictTone('соответствует'), 'pass');
  assert.equal(verdictTone('частично'), 'partial');
  assert.equal(verdictTone('не соответствует'), 'fail');
  assert.equal(verdictTone('иное'), 'unknown');
});

test('сбор проверки: вырезки получают метки, битые и чужие пути попадают в предупреждения', () => {
  const repoRoot = resolve('/tmp/tz-annotated-repo');
  const check = {
    id: 'П-01',
    title: 'Высота потолков',
    domain: 'АР',
    status: 'не соответствует',
    found: 'Показано 2,2 м',
    conclusion: 'Не соответствует',
    facts: [
      {
        text: 'Проёмы 2100 мм',
        crops: [{ id: 'C-01a', caption: 'Ведомость' }, { id: 'C-02' }, { id: 'C-03' }, { id: 'C-04' }],
      },
    ],
  };
  const cropIndex = {
    'C-01a': cropMeta('docs/7.3-АР.pdf', 17),
    'C-02': cropMeta('../outside.pdf', 1),
    'C-03': { file: 'docs/7.3-АР.pdf', page: 0, rect: [0, 0, 1, 1] },
  };
  const result = collectCheckAnnotations({ check, cropIndex, repoRoot, recordId: 'ТЗ5-0133' });
  assert.equal(result.verdictLabel, 'Не соответствует');
  assert.equal(result.tone, 'fail');
  assert.equal(result.annotations.length, 1);
  assert.equal(result.annotations[0].label, 'П-01.1');
  assert.equal(result.annotations[0].page, 17);
  assert.equal(result.annotations[0].tone, 'fail');
  assert.match(result.annotations[0].comment, /Лист: 7\.3-АР\.2 \(стр\. 17\)/);
  assert.match(result.annotations[0].comment, /Вырезка: Ведомость/);
  assert.equal(result.note, null);
  assert.equal(result.warnings.length, 3);
  assert.match(result.warnings.join('\n'), /вырезка C-03/);
  assert.match(result.warnings.join('\n'), /вне корня чекаута/);
  assert.match(result.warnings.join('\n'), /вырезка C-04 не найдена/);
});

test('сбор проверки без вырезок: заметка для сводной страницы без исходного PDF', () => {
  const check = { id: 'П-07', title: 'Шкафы СОДК', domain: 'АР', status: 'не проверено', found: 'Не найдено', conclusion: 'Нет данных', facts: [] };
  const result = collectCheckAnnotations({ check, cropIndex: {}, repoRoot: resolve('/tmp/tz-annotated-repo') });
  assert.equal(result.annotations.length, 0);
  assert.equal(result.note.id, 'П-07');
  assert.equal(result.note.tone, 'unknown');
  assert.match(result.note.comment, /Проверка П-07 · Шкафы СОДК/);
  assert.match(result.note.comment, /сводной странице/);
});

test('план: одинаковые вырезки проверок сливаются, документы идут в порядке checks.json', () => {
  const root = resolve('/tmp/tz-annotated-repo');
  const cropIndex = {
    shared: cropMeta('docs/b.pdf', 3),
    other: cropMeta('docs/a.pdf', 1),
  };
  const first = collectCheckAnnotations({
    check: { id: 'П-02', status: 'соответствует', title: 'Вторая', facts: [{ text: 'Факт 2', crops: [{ id: 'other' }] }] },
    cropIndex,
    repoRoot: root,
  });
  const second = collectCheckAnnotations({
    check: { id: 'П-01', status: 'не соответствует', title: 'Первая', facts: [{ text: 'Факт 1', crops: [{ id: 'shared' }] }] },
    cropIndex,
    repoRoot: root,
  });
  const third = collectCheckAnnotations({
    check: { id: 'П-03', status: 'частично', title: 'Третья', facts: [{ text: 'Факт 3', crops: [{ id: 'shared' }] }] },
    cropIndex,
    repoRoot: root,
  });
  const plan = mergePlan([first, second, third], {
    title: 'Размеченный PDF · прогон',
    subject: 'Проверок в пакете: 3',
    documentOrder: [resolve(root, 'docs/a.pdf'), resolve(root, 'docs/b.pdf')],
  });
  assert.deepEqual(plan.documents.map((doc) => doc.name), ['a.pdf', 'b.pdf'], 'порядок из documentOrder, а не из встречи аннотаций');
  assert.deepEqual(plan.checks.map((check) => check.id), ['П-02', 'П-01', 'П-03']);
  const shared = plan.documents[1].annotations[0];
  assert.deepEqual(shared.checkIds, ['П-01', 'П-03']);
  assert.equal(shared.label, 'П-01.1 +1');
  assert.equal(shared.tone, 'fail', 'берётся самый строгий вердикт');
  assert.equal(shared.subject, 'Не соответствует / Соответствует частично');
  assert.match(shared.comment, /Проверка П-01/);
  assert.match(shared.comment, /Проверка П-03/);
  assert.equal(plan.documents[0].annotations[0].label, 'П-02.1');
  assert.equal(plan.documents[0].annotations[0].tone, 'pass');
  assert.equal(plan.notes.length, 0);
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'tz-annotated-unit-'));
  const runsDir = join(root, 'runs');
  const runDir = join(runsDir, '2026-12-05-7.3-first-batch');
  const repoRoot = join(root, 'repo');
  await mkdir(join(runDir, 'crops'), { recursive: true });
  await mkdir(join(repoRoot, 'docs'), { recursive: true });
  await writeFile(join(repoRoot, 'docs', '7.3-АР.pdf'), '%PDF-1.4 source');
  await writeFile(join(runDir, 'crops', '_index.json'), JSON.stringify({
    C1: cropMeta('docs/7.3-АР.pdf', 2),
  }));
  const run = {
    run: { id: '2026-12-05-7.3-first-batch' },
    documents: [{ set: '7.3-АР', file: 'docs/7.3-АР.pdf' }],
    checks: [
      {
        id: 'П-01',
        title: 'Высота потолков',
        domain: 'АР',
        status: 'не соответствует',
        facts: [{ text: 'Проёмы 2100 мм', crops: [{ id: 'C1' }] }],
      },
      { id: 'П-02', title: 'Шкафы СОДК', domain: 'АР', status: 'не проверено', facts: [] },
    ],
  };
  await writeFile(join(runDir, 'checks.json'), JSON.stringify(run, null, 2));
  return { root, runsDir, runDir, repoRoot, run };
}

test('сборщик: план пишется один раз на неизменные входы, после правки checks.json кэш обновляется', async (t) => {
  const data = await fixture();
  t.after(() => rm(data.root, { recursive: true, force: true }));
  const counter = join(data.root, 'counter.txt');
  const stub = join(data.root, 'plan-stub.mjs');
  await writeFile(stub, [
    "import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';",
    `appendFileSync(${JSON.stringify(counter)}, 'x');`,
    "writeFileSync(process.argv[3], readFileSync(process.argv[2], 'utf8'));",
  ].join('\n'));
  const build = createAnnotatedPdf({
    runsDir: data.runsDir,
    repoRoot: data.repoRoot,
    scriptPath: stub,
    python: process.execPath,
  });
  const query = { packageRun: '2026-12-05-7.3-first-batch' };
  const first = await build(query);
  assert.match(first.path, /\.annotated-cache/);
  assert.equal(first.filename, 'Размеченный_2026-12-05-7.3-first-batch.pdf');
  const plan = JSON.parse(await readFile(first.path, 'utf8'));
  assert.equal(plan.title, 'Размеченный PDF · 2026-12-05-7.3-first-batch');
  assert.equal(plan.documents.length, 1);
  assert.equal(plan.documents[0].annotations[0].label, 'П-01.1');
  assert.equal(plan.documents[0].annotations[0].tone, 'fail');
  assert.equal(plan.notes.length, 1);
  assert.equal(plan.notes[0].id, 'П-02');
  assert.equal(plan.checks.length, 2);
  assert.equal(await readFile(counter, 'utf8'), 'x');

  const second = await build(query);
  assert.equal(second.path, first.path, 'неизменные входы берутся из кэша');
  assert.equal(await readFile(counter, 'utf8'), 'x');

  const changed = { ...data.run, checks: data.run.checks.map((check) => (check.id === 'П-01' ? { ...check, status: 'соответствует' } : check)) };
  await writeFile(join(data.runDir, 'checks.json'), JSON.stringify(changed, null, 2));
  const third = await build(query);
  assert.notEqual(third.path, first.path, 'изменение проверки меняет отпечаток кэша');
  assert.equal(await readFile(counter, 'utf8'), 'xx');
  const updated = JSON.parse(await readFile(third.path, 'utf8'));
  assert.equal(updated.checks[0].tone, 'pass');
  assert.equal(updated.documents[0].annotations[0].tone, 'pass');
});

test('сборщик: одиночная проверка по record не читает кэш-каталоги как прогоны', async (t) => {
  const data = await fixture();
  t.after(() => rm(data.root, { recursive: true, force: true }));
  await mkdir(join(data.runsDir, '.annotated-cache'), { recursive: true });
  const stub = join(data.root, 'plan-stub.mjs');
  await writeFile(stub, "import { readFileSync, writeFileSync } from 'node:fs';\nwriteFileSync(process.argv[3], readFileSync(process.argv[2], 'utf8'));\n");
  const build = createAnnotatedPdf({
    runsDir: data.runsDir,
    repoRoot: data.repoRoot,
    scriptPath: stub,
    python: process.execPath,
  });
  const single = await build({ run: '2026-12-05-7.3-first-batch', checkId: 'П-01' });
  assert.match(single.filename, /^Размеченный_П-01_П-01_АР\.pdf$/);
  const plan = JSON.parse(await readFile(single.path, 'utf8'));
  assert.equal(plan.documents.length, 1);
  assert.equal(plan.checks.length, 1);
});

function pythonFitzReady() {
  const probe = spawnSync('python', ['-c', 'import fitz'], { encoding: 'utf8' });
  return probe.status === 0;
}

test('рендер PyMuPDF: сводная страница, метки, закладки и аннотации на повёрнутом листе', { skip: !pythonFitzReady() && 'нет python с PyMuPDF' }, async (t) => {
  const data = await fixture();
  t.after(() => rm(data.root, { recursive: true, force: true }));
  // Исходный PDF: страница 1 обычная, страница 2 повёрнута на 90°.
  const makeSource = spawnSync('python', ['-c', [
    'import fitz, sys',
    'doc = fitz.open()',
    'doc.new_page(width=400, height=600)',
    'page = doc.new_page(width=400, height=600)',
    'page.set_rotation(90)',
    'page.insert_text((40, 40), "Plan 7.3-AR page 2", fontsize=14)',
    'doc.save(sys.argv[1])',
  ].join('\n'), join(data.repoRoot, 'docs', '7.3-АР.pdf')], { encoding: 'utf8' });
  assert.equal(makeSource.status, 0, makeSource.stderr);
  const build = createAnnotatedPdf({
    runsDir: data.runsDir,
    repoRoot: data.repoRoot,
    scriptPath: SCRIPT,
    python: 'python',
  });
  const built = await build({ packageRun: '2026-12-05-7.3-first-batch' });
  assert.ok(built.size > 1000);
  const check = spawnSync('python', ['-c', [
    'import fitz, json, sys',
    'doc = fitz.open(sys.argv[1])',
    'pages = []',
    'for page in doc:',
    '    ann = list(page.annots() or [])',
    '    pages.append({"annots": len(ann), "highlights": sum(1 for a in ann if a.type[1] == "Highlight")})',
    'print(json.dumps({"pages": len(doc), "toc": doc.get_toc(), "summary": doc[0].get_text(), "pagesInfo": pages}))',
  ].join('\n'), built.path], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
  const info = JSON.parse(check.stdout);
  assert.equal(info.pages, 3, 'сводная страница + две страницы документа');
  // Arial в ToUnicode отдаёт неразрывные пробелы и мягкий дефис — нормализуем для поиска по тексту.
  const summary = info.summary.replace(/\u00a0/g, ' ').replace(/\u00ad/g, '-').replace(/\uA78F/g, '·');
  assert.match(summary, /Сводка проверок/);
  assert.match(summary, /П-02 · Шкафы СОДК/);
  assert.match(summary, /Замечания без размеченных вырезок/);
  assert.equal(info.pagesInfo[1].highlights, 0, 'страница 1 документа без аннотации');
  assert.equal(info.pagesInfo[2].highlights, 1, 'выделение на повёрнутой странице');
  assert.ok(info.toc.some((entry) => /^П-01 · Высота потолков/.test(entry[1])));
  assert.ok(info.toc.some((entry) => /^Документ · 7\.3-АР\.pdf/.test(entry[1])));
  assert.ok(info.toc.some((entry) => /^П-02 · Шкафы СОДК/.test(entry[1])));
});
