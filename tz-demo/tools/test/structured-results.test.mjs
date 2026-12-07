import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { loadStructuredResults } from '../structured-results.mjs';

const ID = 'ТЗ5-0116';
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_URL = `data:image/png;base64,${PNG_BYTES.toString('base64')}`;

function makeResult(crops = []) {
  return {
    id: ID,
    verdict: 'pass',
    fact: '2,70 м',
    evidence: 'АР · лист 14',
    note: '',
    jobId: 'job-1',
    answer: 'Соответствует',
    crops,
  };
}

function makeTempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'structured-results-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeJson(dir, value) {
  const path = join(dir, 'structured-results.json');
  const text = `${JSON.stringify(value, null, 2)}\n`;
  writeFileSync(path, text, 'utf8');
  return { path, text };
}

function assertCropError(fn, id, field, path) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof Error);
    assert.ok(error.message.includes(id), `в ошибке нет ID ${id}: ${error.message}`);
    assert.ok(error.message.includes(field), `в ошибке нет поля ${field}: ${error.message}`);
    if (path) assert.ok(error.message.includes(path), `в ошибке нет пути ${path}: ${error.message}`);
    return true;
  });
}

test('отсутствующий JSON означает отсутствие подтверждённых результатов', (t) => {
  const dir = makeTempDir(t);
  assert.deepEqual(loadStructuredResults(join(dir, 'missing.json')), []);
});

test('PNG crop.file читается относительно JSON и заменяется data URL без изменения исходного JSON', (t) => {
  const dir = makeTempDir(t);
  const cropPath = join(dir, 'crops', 'plan.png');
  mkdirSync(dirname(cropPath), { recursive: true });
  writeFileSync(cropPath, PNG_BYTES);
  const { path, text } = writeJson(dir, [makeResult([{ caption: 'План', source: 'АР · лист 14', file: 'crops/plan.png' }])]);

  const results = loadStructuredResults(path);
  assert.deepEqual(results, [makeResult([{ caption: 'План', source: 'АР · лист 14', image: PNG_URL }])]);
  assert.equal('file' in results[0].crops[0], false);
  assert.equal(readFileSync(path, 'utf8'), text);
});

test('корневой JSON обязан быть массивом', (t) => {
  const dir = makeTempDir(t);
  const { path } = writeJson(dir, { id: ID });
  assert.throws(() => loadStructuredResults(path), (error) => {
    assert.ok(error.message.includes(path), error.message);
    assert.match(error.message, /массив/);
    return true;
  });
});

test('ошибка разбора JSON содержит путь к файлу', (t) => {
  const dir = makeTempDir(t);
  const path = join(dir, 'structured-results.json');
  writeFileSync(path, '{', 'utf8');
  assert.throws(() => loadStructuredResults(path), (error) => {
    assert.ok(error.message.includes(path), error.message);
    assert.match(error.message, /JSON/);
    return true;
  });
});

test('отсутствующий crop.file даёт ошибку с ID, полем и resolved-путём', (t) => {
  const dir = makeTempDir(t);
  const { path } = writeJson(dir, [makeResult([{ caption: 'План', source: 'АР', file: 'missing.png' }])]);
  assertCropError(() => loadStructuredResults(path), ID, 'crops[0].file', resolve(dir, 'missing.png'));
});

test('файл без PNG-сигнатуры отклоняется с ID, полем и путём', (t) => {
  const dir = makeTempDir(t);
  const cropPath = join(dir, 'not-png.png');
  writeFileSync(cropPath, 'not a png', 'utf8');
  const { path } = writeJson(dir, [makeResult([{ caption: 'План', source: 'АР', file: 'not-png.png' }])]);
  assertCropError(() => loadStructuredResults(path), ID, 'crops[0].file', cropPath);
});

test('нетекстовый crop.file отклоняется с ID и полем', (t) => {
  const dir = makeTempDir(t);
  const { path } = writeJson(dir, [makeResult([{ caption: 'План', source: 'АР', file: null }])]);
  assertCropError(() => loadStructuredResults(path), ID, 'crops[0].file');
});

test('build.mjs использует активные задачи и reviewed-результаты последней ревизии', () => {
  const source = readFileSync(new URL('../build.mjs', import.meta.url), 'utf8');
  const snippets = [
    "import { readTasks } from './agent-tasks.mjs';",
    "import { loadStructuredResults } from './structured-results.mjs';",
    'const configuredIds = [...readTasks().tasks.keys()];',
    "const storedResults = loadStructuredResults(resolve(DEMO, 'data', 'revisions', String(manifest.at(-1).n), 'structured-results.json'));",
    'const results = storedResults.map((result) => ({ ...result, checkedAt: result.checkedAt || checkedAtOf(result.id) }));',
    'current, manifest.at(-1), {',
    'configuredIds, results: resultsWithHouse(results, reportInputs, houses),',
    'houses,',
    'const houses = buildings.flatMap((quarter) => quarter.houses.map((house) => ({',
    'настроено ${configuredIds.length}; подтверждённых результатов ${results.length}',
  ];
  for (const snippet of snippets) assert.ok(source.includes(snippet), `в build.mjs нет: ${snippet}`);
});
