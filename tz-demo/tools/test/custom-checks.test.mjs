import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  CUSTOM_CHECKS_PATH, CUSTOM_TITLE_LIMIT, addCustomCheck, isCustomCheckId, parseCustomChecks, readCustomChecks,
  renderCustomChecks, updateCustomCheck, writeCustomChecks,
} from '../custom-checks.mjs';
import { LIMITS, versionOf } from '../agent-tasks.mjs';
import { DATA } from '../lib.mjs';

// Учебные записи: идентификатор создаёт сервер, поэтому в проверках отказа он задан вручную.
const ID = 'custom-0f3c9a51-2b7d-4e6a-9c1f-5d8e2a4b7c30';
const OTHER_ID = 'custom-1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const ENTRY = { id: ID, title: 'Двери', task: 'Проверь двери.' };
const EMPTY_TEXT = '{"checks":[]}\n';

test('пустое хранилище не создаёт файл; создание и правка сохраняют ID и порядок', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-custom-checks-'));
  try {
    const path = join(dir, 'custom-checks.json');
    const empty = readCustomChecks(path);
    assert.deepEqual(empty.checks, []);
    assert.equal(existsSync(path), false);
    const firstText = addCustomCheck(empty.text, { title: '  Проверка дверей  ', task: '  Сверь ширину всех дверей.  ' });
    const first = parseCustomChecks(firstText)[0];
    assert.match(first.id, /^custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    assert.equal(first.title, 'Проверка дверей');
    assert.equal(first.task, 'Сверь ширину всех дверей.');
    const secondText = addCustomCheck(firstText, { title: 'Проверка пандусов', task: 'Сверь уклоны.' });
    const updatedText = updateCustomCheck(secondText, { id: first.id, title: 'Двери', task: 'Проверь каждую дверь.' });
    assert.deepEqual(parseCustomChecks(updatedText), [
      { id: first.id, title: 'Двери', task: 'Проверь каждую дверь.' },
      { ...parseCustomChecks(secondText)[1] },
    ]);
    writeCustomChecks(path, updatedText);
    assert.deepEqual(readCustomChecks(path).checks, parseCustomChecks(updatedText));
    assert.deepEqual(readdirSync(dir), ['custom-checks.json']);
    assert.equal(readFileSync(path, 'utf8'), updatedText);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('путь хранилища, предел названия и вид идентификатора', () => {
  assert.equal(CUSTOM_CHECKS_PATH, resolve(DATA, 'custom-checks.json'));
  assert.equal(CUSTOM_TITLE_LIMIT, 120);
  assert.ok(isCustomCheckId(ID));
  assert.ok(!isCustomCheckId(`${ID}x`));
  assert.ok(!isCustomCheckId(ID.slice('custom-'.length)));
  assert.ok(!isCustomCheckId('ТЗ5-0001'));
  assert.ok(!isCustomCheckId(undefined));
  assert.ok(!isCustomCheckId([ID]));
});

test('сборка отказывает: повтор ID, чужой ID, пустые и нестроковые поля, пределы длины', () => {
  const cases = [
    ['повтор ID', [ENTRY, { ...ENTRY }], /встречается дважды/],
    ['ID без префикса custom-', [{ ...ENTRY, id: ID.slice('custom-'.length) }], /не вида «custom-<UUID>»/],
    ['нестроковый ID', [{ ...ENTRY, id: 7 }], /не вида «custom-<UUID>»/],
    ['ID массивом', [{ ...ENTRY, id: [ID] }], /не вида «custom-<UUID>»/],
    ['пустое название', [{ ...ENTRY, title: '   ' }], /название кастомной проверки пусто/],
    ['нестроковое название', [{ ...ENTRY, title: 7 }], /название кастомной проверки: ожидается строка/],
    ['пустой текст задачи', [{ ...ENTRY, task: '\n ' }], /текст задачи пуст/],
    ['нестроковый текст задачи', [{ ...ENTRY, task: null }], /текст задачи: ожидается строка/],
    ['название длиннее предела', [{ ...ENTRY, title: 'а'.repeat(CUSTOM_TITLE_LIMIT + 1) }], /название кастомной проверки длиннее 120 знаков/],
    ['задача длиннее предела', [{ ...ENTRY, task: 'а'.repeat(LIMITS.task + 1) }], /текст задачи длиннее 2000 знаков/],
  ];
  for (const [name, checks, expected] of cases) assert.throws(() => renderCustomChecks(checks), expected, name);
  // Пределы включительны: ровно CUSTOM_TITLE_LIMIT и LIMITS.task знаков проходят.
  const edge = parseCustomChecks(renderCustomChecks([{ ...ENTRY, title: 'а'.repeat(CUSTOM_TITLE_LIMIT), task: 'б'.repeat(LIMITS.task) }]))[0];
  assert.equal(edge.title.length, CUSTOM_TITLE_LIMIT);
  assert.equal(edge.task.length, LIMITS.task);
});

test('разбор отказывает: не JSON, корень без массива checks, запись не объект, неизвестное поле', () => {
  const cases = [
    ['не JSON', '{"checks":[]', /не JSON/],
    ['корень — массив', '[]', /ожидается объект с массивом «checks»/],
    ['корень без checks', '{"items":[]}', /ожидается объект с массивом «checks»/],
    ['checks не массив', '{"checks":{}}', /ожидается объект с массивом «checks»/],
    ['запись не объект', JSON.stringify({ checks: ['Двери'] }), /ожидается объект с полями id, title и task/],
    ['неизвестное поле записи', JSON.stringify({ checks: [{ ...ENTRY, note: 'лишнее' }] }), /неизвестное поле «note»/],
    ['ID массивом в тексте файла', JSON.stringify({ checks: [{ ...ENTRY, id: [ID] }] }), /не вида «custom-<UUID>»/],
  ];
  for (const [name, source, expected] of cases) assert.throws(() => parseCustomChecks(source), expected, name);
});

test('разбор обрезает края полей и не делит ссылку с входным объектом', () => {
  const source = JSON.stringify({ checks: [{ id: ID, title: '  Двери  ', task: '  Проверь двери.  ' }] });
  const checks = parseCustomChecks(source);
  assert.deepEqual(checks, [ENTRY]);
  checks[0].title = 'Изменено';
  assert.deepEqual(parseCustomChecks(source), [ENTRY]);
});

test('правка неизвестного ID отказывает и оставляет исходный текст прежним', () => {
  const source = renderCustomChecks([ENTRY]);
  for (const id of [OTHER_ID, 'custom-нет-такого', undefined]) {
    assert.throws(() => updateCustomCheck(source, { id, title: 'Пандусы', task: 'Сверь уклоны.' }), /кастомной проверки .* нет/, String(id));
  }
  assert.equal(source, renderCustomChecks([ENTRY]));
  assert.deepEqual(parseCustomChecks(source), [ENTRY]);
});

test('чтение: отсутствующий файл не создаётся; испорченный JSON и ошибка чтения сообщают путь', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-custom-checks-'));
  try {
    const missing = join(dir, 'missing.json');
    const empty = readCustomChecks(missing);
    assert.equal(empty.text, EMPTY_TEXT);
    assert.equal(empty.version, versionOf(EMPTY_TEXT));
    assert.deepEqual(empty.checks, []);
    assert.equal(existsSync(missing), false);
    const broken = join(dir, 'custom-checks.json');
    writeFileSync(broken, '{"checks":[]', 'utf8');
    assert.throws(() => readCustomChecks(broken), /custom-checks\.json не разбирается: .*не JSON/);
    // Каталог на месте файла: чтение падает не как ENOENT.
    const busy = join(dir, 'busy.json');
    mkdirSync(busy);
    assert.throws(() => readCustomChecks(busy), /busy\.json не читается: EISDIR/);
    assert.deepEqual(readdirSync(dir).sort(), ['busy.json', 'custom-checks.json']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('запись, которой не заменить основной файл, убирает временный файл и оставляет основной прежним', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-custom-checks-'));
  try {
    const path = join(dir, 'custom-checks.json');
    // Каталог на месте файла: переименовать файл поверх него нельзя.
    mkdirSync(path);
    assert.throws(() => writeCustomChecks(path, renderCustomChecks([ENTRY])), /файл кастомных проверок не перезаписан/);
    assert.deepEqual(readdirSync(dir), ['custom-checks.json']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('запись отказывает на невалидном тексте и не оставляет временный файл', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-custom-checks-'));
  try {
    const path = join(dir, 'custom-checks.json');
    writeCustomChecks(path, renderCustomChecks([ENTRY]));
    assert.throws(() => writeCustomChecks(path, '{"checks":[{"id":"custom-нет"}]}'), /не вида «custom-<UUID>»/);
    assert.equal(readFileSync(path, 'utf8'), renderCustomChecks([ENTRY]));
    assert.deepEqual(readdirSync(dir), ['custom-checks.json']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
