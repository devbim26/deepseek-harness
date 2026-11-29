import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DOMAINS } from '../lib.mjs';
import { createDemoServer } from '../serve.mjs';
import {
  DEFAULT_COMMON, LIMITS, checkCommonText, checkTaskText, parseTasks, readTasks, renderTasks, typicalTask, versionOf, withCommon, withTask, writeTasks,
} from '../agent-tasks.mjs';

// Учебный файл задач: заголовок, общая инструкция и два раздела записей.
const FILE = [
  '# Задачи агенту по записям реестра',
  '',
  '1. Общая инструкция.',
  '',
  '## ТЗ5-0001 · Первая запись',
  '',
  'Что сделать: первая.',
  'Куда идти: лист 1.',
  '',
  '## ТЗ5-0002 · Вторая запись',
  '',
  'Что сделать: вторая.',
  '',
].join('\n');
const FIRST = '## ТЗ5-0001 · Первая запись\n\nЧто сделать: первая.\nКуда идти: лист 1.\n';

test('разбор: общая инструкция и разделы записей; формулировка в заголовке необязательна', () => {
  const parsed = parseTasks(`${FILE}## ТЗ5-0003\n\nЧто сделать: третья.\n`);
  assert.equal(parsed.common, '1. Общая инструкция.');
  assert.deepEqual([...parsed.tasks], [
    ['ТЗ5-0001', 'Что сделать: первая.\nКуда идти: лист 1.'],
    ['ТЗ5-0002', 'Что сделать: вторая.'],
    ['ТЗ5-0003', 'Что сделать: третья.'],
  ]);
});

test('разбор: BOM, CRLF и CR не влияют на результат', () => {
  const expected = parseTasks(FILE);
  assert.deepEqual(parseTasks(`\uFEFF${FILE.replace(/\n/g, '\r\n')}`), expected);
  assert.deepEqual(parseTasks(FILE.replace(/\n/g, '\r')), expected);
});

test('разбор отказывает: нет заголовка файла, повтор идентификатора, строка с «#» в тексте, пустые тексты', () => {
  assert.throws(() => parseTasks(FILE.slice(2)), /не начинается с заголовка/);
  assert.throws(() => parseTasks(`${FILE}## ТЗ5-0001 · Повтор\n\nЧто сделать: повтор.\n`), /ТЗ5-0001 .*дважды/);
  assert.throws(() => parseTasks(FILE.replace('Что сделать: первая.', '# Что сделать: первая.')), /начинается с «#»/);
  assert.throws(() => parseTasks(FILE.replace('Куда идти: лист 1.', '## Общая')), /не заголовок записи/);
  assert.throws(() => parseTasks(`${FILE}## ТЗ5-0003\n\n`), /у записи ТЗ5-0003 нет текста задачи/);
  assert.throws(() => parseTasks(`# Заголовок\n\n## ТЗ5-0001 · Первая\n\nТекст.\n`), /нет общей инструкции/);
});

test('замена раздела меняет только его строки; формулировка в заголовке — та, что передана', () => {
  const next = withTask(FILE, { id: 'ТЗ5-0001', title: 'Первая запись (новая)', task: 'Что сделать: иначе.' });
  assert.equal(next, FILE.replace(FIRST, '## ТЗ5-0001 · Первая запись (новая)\n\nЧто сделать: иначе.\n'));
});

test('замена последнего раздела оставляет один перевод строки в конце файла', () => {
  const next = withTask(FILE, { id: 'ТЗ5-0002', title: 'Вторая запись', task: 'Иначе.' });
  assert.ok(next.endsWith('Иначе.\n'));
  assert.equal(next, FILE.replace('Что сделать: вторая.', 'Иначе.'));
});

test('отсутствующий раздел дописывается в конец через пустую строку', () => {
  const next = withTask(FILE, { id: 'ТЗ5-0003', title: 'Третья запись', task: 'Что сделать: третья.' });
  assert.equal(next, `${FILE}\n## ТЗ5-0003 · Третья запись\n\nЧто сделать: третья.\n`);
  assert.equal(parseTasks(next).tasks.get('ТЗ5-0003'), 'Что сделать: третья.');
});

test('лишние пустые строки в конце файла не попадают в результат', () => {
  const appended = withTask(`${FILE}


`, { id: 'ТЗ5-0003', title: 'Третья запись', task: 'Что сделать: третья.' });
  assert.equal(appended, `${FILE}
## ТЗ5-0003 · Третья запись

Что сделать: третья.
`);
  assert.equal(withCommon(`${FILE}

`, 'Иная инструкция.'), FILE.replace('1. Общая инструкция.', 'Иная инструкция.'));
});

test('замена общей инструкции не трогает разделы; CRLF в сохраняемом тексте становится LF', () => {
  const next = withCommon(FILE, '1. Первая.\r\n2. Вторая.');
  assert.equal(next, FILE.replace('1. Общая инструкция.', '1. Первая.\n2. Вторая.'));
  const parsed = parseTasks(next);
  assert.equal(parsed.common, '1. Первая.\n2. Вторая.');
  assert.deepEqual([...parsed.tasks.keys()], ['ТЗ5-0001', 'ТЗ5-0002']);
});

test('замена отказывает на файле с ошибкой и на неверном идентификаторе', () => {
  const broken = FILE.replace('Что сделать: первая.', '# первая');
  assert.throws(() => withTask(broken, { id: 'ТЗ5-0002', title: 'Вторая', task: 'Иначе.' }), /начинается с «#»/);
  assert.throws(() => withCommon(broken, 'Иначе.'), /начинается с «#»/);
  assert.throws(() => withTask(FILE, { id: 'X', title: 'Запись', task: 'Текст' }), /не вида «ТЗ5-0001»/);
  assert.throws(() => withTask(FILE, { id: 'ТЗ5-0003', title: '  ', task: 'Текст' }), /нет формулировки/);
});

test('проверка текста: пустой, длиннее предела, со строкой-заголовком; края обрезаются', () => {
  assert.throws(() => checkTaskText('  \n '), /текст задачи пуст/);
  assert.throws(() => checkTaskText('а'.repeat(LIMITS.task + 1)), /текст задачи длиннее 2000 знаков/);
  assert.throws(() => checkTaskText('Строка\n# Заголовок'), /начинается с «#»/);
  assert.throws(() => checkTaskText('Строка\n   ## ТЗ5-0009 · Заголовок'), /начинается с «#»/);
  assert.equal(checkTaskText('  Текст\r\nвторая строка  '), 'Текст\nвторая строка');
  assert.equal(checkTaskText('а'.repeat(LIMITS.task)).length, LIMITS.task);
  assert.throws(() => checkCommonText(''), /общая инструкция пуста/);
  assert.throws(() => checkCommonText('а'.repeat(LIMITS.common + 1)), /общая инструкция длиннее 1500 знаков/);
  assert.equal(LIMITS.prompt, 4000);
});

test('версия файла — 12 знаков и меняется вместе с текстом', () => {
  assert.match(versionOf(FILE), /^[0-9a-f]{12}$/);
  assert.equal(versionOf(FILE), versionOf(FILE));
  assert.notEqual(versionOf(FILE), versionOf(`${FILE} `));
});

test('чтение и запись файла: версия файла на диске; временного файла после записи нет', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-agent-tasks-'));
  try {
    const path = join(dir, 'agent-tasks.md');
    assert.throws(() => readTasks(path), /нет на диске/);
    assert.equal(writeTasks(path, FILE), versionOf(FILE));
    const read = readTasks(path);
    assert.equal(read.version, versionOf(FILE));
    assert.equal(read.text, FILE);
    assert.equal(read.tasks.get('ТЗ5-0001'), 'Что сделать: первая.\nКуда идти: лист 1.');
    assert.deepEqual(readdirSync(dir), ['agent-tasks.md']);
    assert.throws(() => writeTasks(path, FILE.replace('Что сделать: вторая.', '# вторая')), /начинается с «#»/);
    assert.equal(readTasks(path).text, FILE);
    assert.deepEqual(readdirSync(dir), ['agent-tasks.md']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('запись, которой не заменить основной файл, убирает временный файл и оставляет основной прежним', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-agent-tasks-'));
  try {
    const path = join(dir, 'agent-tasks.md');
    // Каталог на месте файла: переименовать файл поверх него нельзя.
    mkdirSync(path);
    assert.throws(() => writeTasks(path, FILE), /файл задач не перезаписан/);
    assert.deepEqual(readdirSync(dir), ['agent-tasks.md']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Учебная запись реестра: класс, раздел проекта и формулировка — то, от чего зависит типовая задача.
const record = (cls, domain, short = 'Формулировка записи') => ({ id: 'ТЗ5-0001', cls, domain, short });

test('типовая задача: три строки; действие по классу записи', () => {
  const lines = typicalTask(record('A', 'АР')).split('\n');
  assert.deepEqual(lines, [
    'Что сделать: проверь требование «Формулировка записи»: найди в документации фактическое значение и сравни его с нормой.',
    'Куда идти: комплект АР дома.',
    'Что смотреть: планы этажей, разрезы, фасады, узлы.',
  ]);
  const actions = Object.fromEntries(['A', 'B', 'C', 'D', 'E'].map((cls) => [cls, typicalTask(record(cls, 'АР')).split('\n')[0]]));
  assert.equal(new Set(Object.values(actions)).size, 5);
  assert.match(actions.C, /составе проектной документации/);
  assert.match(actions.D, /согласования с Заказчиком/);
  assert.match(actions.E, /экспертно/);
});

test('типовая задача: десять разделов проекта и раздел вне таблицы', () => {
  const where = (domain) => typicalTask(record('B', domain)).split('\n').slice(1);
  assert.deepEqual(where('КР'), ['Куда идти: комплекты КЖ дома (раздел КР).', 'Что смотреть: планы и разрезы конструкций, схемы, ведомости элементов.']);
  assert.deepEqual(where('Эксплуатация'), ['Куда идти: документы для эксплуатации дома.', 'Что смотреть: эксплуатационный паспорт, инструкции, ведомости требований.']);
  assert.equal(DOMAINS.length, 10);
  for (const domain of DOMAINS) assert.ok(!where(domain)[0].includes('документация раздела'), domain);
  assert.deepEqual(where('Прочее'), ['Куда идти: документация раздела Прочее.', 'Что смотреть: документация раздела Прочее.']);
});

test('общая инструкция по умолчанию и сборка целого файла', () => {
  const entries = [
    { id: 'ТЗ5-0002', title: 'Вторая запись', task: typicalTask(record('B', 'ВК', 'Вторая')) },
    { id: 'ТЗ5-0001', title: 'Первая запись', task: typicalTask(record('A', 'АР', 'Первая')) },
  ];
  const text = renderTasks(DEFAULT_COMMON, entries);
  assert.ok(text.startsWith(`# Задачи агенту по записям реестра\n\n${DEFAULT_COMMON}\n\n## ТЗ5-0002 · Вторая запись\n\n`));
  assert.ok(text.endsWith('\n'));
  assert.ok(!text.endsWith('\n\n'));
  const parsed = parseTasks(text);
  assert.equal(parsed.common, DEFAULT_COMMON);
  assert.deepEqual([...parsed.tasks], entries.map((entry) => [entry.id, entry.task]));
  assert.match(DEFAULT_COMMON, /не проверено/);
  assert.match(DEFAULT_COMMON, /pdf_report/);
  assert.ok(DEFAULT_COMMON.length <= LIMITS.common);
  assert.throws(() => renderTasks('  ', entries), /общая инструкция пуста/);
  assert.throws(() => renderTasks(DEFAULT_COMMON, [{ id: 'X', title: 'Запись', task: 'Текст' }]), /не вида «ТЗ5-0001»/);
});

// Учебный реестр и разделы файла задач: типовая задача, своя задача и раздел записи, которой в реестре нет.
const RECORDS = [
  { id: 'ТЗ5-0001', short: 'Первая запись', cls: 'A', domain: 'АР' },
  { id: 'ТЗ5-0002', short: 'Вторая запись', cls: 'B', domain: 'ВК' },
  { id: 'ТЗ5-0003', short: 'Третья запись', cls: 'C', domain: 'Общие' },
];
const sections = () => [
  { id: 'ТЗ5-0001', title: 'Первая запись', task: typicalTask(RECORDS[0]) },
  { id: 'ТЗ5-0002', title: 'Вторая запись', task: 'Своя задача второй записи.' },
  { id: 'ТЗ5-0009', title: 'Лишняя запись', task: 'Запись вне реестра.' },
];
const SNAPSHOT = {
  'ТЗ5-0001': { text: typicalTask(RECORDS[0]), typical: true },
  'ТЗ5-0002': { text: 'Своя задача второй записи.', typical: false },
  'ТЗ5-0009': { text: 'Запись вне реестра.', typical: false },
};

// Сервер на свободном порту с файлом задач во временном каталоге: проверки сохранения не касаются файла репозитория.
async function startServer(t, { fileText, writeFile = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tz-agent-tasks-server-'));
  const tasksPath = join(dir, 'agent-tasks.md');
  if (writeFile) writeFileSync(tasksPath, fileText ?? renderTasks(DEFAULT_COMMON, sections()));
  const server = createDemoServer({ tasksPath, records: RECORDS });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => {
    server.close(() => {
      rmSync(dir, { recursive: true, force: true });
      resolvePromise();
    });
  }));
  const base = `http://127.0.0.1:${server.address().port}`;
  // Запрос к серверу; тело уходит как JSON, если заголовки не заданы иначе.
  const call = async (method, path, body, headers) => {
    const response = await fetch(base + path, {
      method,
      headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const responseText = await response.text();
    let json = null;
    try {
      json = JSON.parse(responseText);
    } catch (error) {
      /* ответ не JSON (статический файл, пустое тело) — тест смотрит на статус и текст */
    }
    return { status: response.status, json, text: responseText };
  };
  return { base, call, read: () => readFileSync(tasksPath, 'utf8') };
}

test('сервер: GET отдаёт снимок файла задач с признаком типовой задачи', async (t) => {
  const { call } = await startServer(t);
  const { status, json } = await call('GET', '/api/agent-tasks');
  assert.equal(status, 200);
  assert.equal(json.version, versionOf(renderTasks(DEFAULT_COMMON, sections())));
  assert.deepEqual(json.limits, LIMITS);
  assert.equal(json.common, DEFAULT_COMMON);
  assert.deepEqual(json.tasks, SNAPSHOT);
  assert.ok(json.file.endsWith('agent-tasks.md'));
  const typical = await call('GET', `/api/agent-tasks/typical/${encodeURIComponent('ТЗ5-0002')}`);
  assert.equal(typical.status, 200);
  assert.deepEqual(typical.json, { text: typicalTask(RECORDS[1]) });
});

test('сервер: PUT задачи меняет в файле только её раздел и возвращает снимок', async (t) => {
  const { base, call, read } = await startServer(t);
  const before = read();
  const first = await call('PUT', `/api/agent-tasks/${encodeURIComponent('ТЗ5-0002')}`, { text: '  Новая своя задача.\r\n', version: versionOf(before) }, { origin: base });
  assert.equal(first.status, 200);
  const after = read();
  assert.equal(after, before.replace('Своя задача второй записи.', 'Новая своя задача.'));
  assert.equal(first.json.version, versionOf(after));
  assert.deepEqual(first.json.tasks['ТЗ5-0002'], { text: 'Новая своя задача.', typical: false });
  assert.deepEqual(first.json.tasks['ТЗ5-0001'], SNAPSHOT['ТЗ5-0001']);
  const second = await call('PUT', '/api/agent-tasks/ТЗ5-0003', { text: 'Третья задача.', version: first.json.version });
  assert.equal(second.status, 200);
  assert.ok(read().endsWith('\n## ТЗ5-0003 · Третья запись\n\nТретья задача.\n'));
  assert.deepEqual(second.json.tasks['ТЗ5-0003'], { text: 'Третья задача.', typical: false });
  assert.deepEqual((await call('GET', '/api/agent-tasks')).json, second.json);
});

test('сервер: PUT общей инструкции меняет только её', async (t) => {
  const { call, read } = await startServer(t);
  const before = read();
  const { status, json } = await call('PUT', '/api/agent-tasks/common', { text: 'Иная инструкция.', version: versionOf(before) });
  assert.equal(status, 200);
  assert.equal(read(), before.replace(DEFAULT_COMMON, 'Иная инструкция.'));
  assert.equal(json.common, 'Иная инструкция.');
  assert.deepEqual(json.tasks, SNAPSHOT);
});

test('сервер: отказы сохранения не меняют файл', async (t) => {
  const { call, read } = await startServer(t);
  const before = read();
  const version = versionOf(before);
  const id = `/api/agent-tasks/${encodeURIComponent('ТЗ5-0002')}`;
  const cases = [
    ['чужой origin', 'PUT', id, { text: 'Свои слова.', version }, { origin: 'http://evil.example' }, 403],
    ['не URL в origin', 'PUT', id, { text: 'Свои слова.', version }, { origin: 'null' }, 403],
    ['не JSON', 'PUT', id, 'text=1', { 'content-type': 'text/plain' }, 415],
    ['без content-type', 'PUT', id, 'x', { 'content-type': '' }, 415],
    ['тело больше 16 КБ', 'PUT', id, { text: 'а'.repeat(17 * 1024), version }, undefined, 413],
    ['тело не JSON', 'PUT', id, '{not json', undefined, 400],
    ['нет версии', 'PUT', id, { text: 'Свои слова.' }, undefined, 400],
    ['пустой текст', 'PUT', id, { text: '  ', version }, undefined, 400],
    ['текст длиннее предела', 'PUT', id, { text: 'а'.repeat(LIMITS.task + 1), version }, undefined, 400],
    ['строка-заголовок в тексте', 'PUT', id, { text: '# Заголовок', version }, undefined, 400],
    ['неизвестная запись', 'PUT', '/api/agent-tasks/ТЗ5-9999', { text: 'Свои слова.', version }, undefined, 404],
    ['устаревшая версия', 'PUT', id, { text: 'Свои слова.', version: '000000000000' }, undefined, 409],
    ['GET вместо PUT', 'GET', id, undefined, undefined, 405],
    ['POST вместо GET', 'POST', '/api/agent-tasks', undefined, undefined, 405],
    ['GET общей инструкции', 'GET', '/api/agent-tasks/common', undefined, undefined, 405],
    ['типовая задача неизвестной записи', 'GET', '/api/agent-tasks/typical/ТЗ5-9999', undefined, undefined, 404],
  ];
  for (const [name, method, path, body, headers, expected] of cases) {
    const { status, json } = await call(method, path, body, headers);
    assert.equal(status, expected, name);
    assert.equal(typeof json.error, 'string', name);
    assert.ok(json.error.length > 0, name);
  }
  assert.equal(read(), before);
});

test('сервер: файл задач отсутствует или испорчен — 500 с сообщением', async (t) => {
  const missing = await startServer(t, { writeFile: false });
  const first = await missing.call('GET', '/api/agent-tasks');
  assert.equal(first.status, 500);
  assert.match(first.json.error, /нет на диске/);
  const brokenText = '# Заголовок\n\n## ТЗ5-0001 · Первая\n\n# Ошибка\n';
  const broken = await startServer(t, { fileText: brokenText });
  const second = await broken.call('GET', '/api/agent-tasks');
  assert.equal(second.status, 500);
  assert.match(second.json.error, /начинается с «#»/);
  const third = await broken.call('PUT', '/api/agent-tasks/ТЗ5-0002', { text: 'Свои слова.', version: '000000000000' });
  assert.equal(third.status, 500);
  assert.equal(broken.read(), brokenText);
});

test('сервер: статическая отдача работает как раньше', async (t) => {
  const { call } = await startServer(t);
  const page = await call('GET', '/');
  assert.equal(page.status, 200);
  assert.ok(page.text.startsWith('<!DOCTYPE html>'));
  assert.equal((await call('GET', '/data/tz-revisions.json')).status, 200);
  assert.equal((await call('GET', '/no-such-file.txt')).status, 404);
  assert.equal((await call('GET', '/api/other')).status, 404);
  assert.equal((await call('GET', '/%E0%A4%A')).status, 400);
});

// Обход пути не отдаёт файл вне папки демо: закодированные разделители и точки раскрываются до проверки границы.
test('сервер: путь за пределами папки демо не отдаётся', async (t) => {
  const { call } = await startServer(t);
  for (const path of ['/../serve.mjs', '/..%2F..%2Fserve.mjs', '/..%5C..%5Cserve.mjs', '/%2e%2e/%2e%2e/serve.mjs', '/data/../../serve.mjs', '/%00']) {
    const { status, text } = await call('GET', path);
    assert.ok([403, 404].includes(status), `${path}: ${status}`);
    assert.ok(!text.includes('createServer'), path);
  }
});

// Запрос с заданным заголовком Host (null — без заголовка): fetch подменить его не даёт.
const rawStatus = (base, path, host) => new Promise((resolvePromise, reject) => {
  const { hostname, port } = new URL(base);
  const req = httpRequest({ hostname, port, path, headers: host === null ? {} : { host }, setHost: false }, (res) => {
    res.resume();
    res.on('end', () => resolvePromise(res.statusCode));
  });
  req.on('error', reject);
  req.end();
});

test('сервер: маршруты задач принимают только имя хоста петли с портом сервера', async (t) => {
  const { base } = await startServer(t);
  const { port } = new URL(base);
  assert.equal(await rawStatus(base, '/api/agent-tasks', `127.0.0.1:${port}`), 200);
  assert.equal(await rawStatus(base, '/api/agent-tasks', `localhost:${port}`), 200);
  assert.equal(await rawStatus(base, '/api/agent-tasks', `evil.example:${port}`), 403);
  // Запрос HTTP/1.1 без Host отбивает сам Node — до маршрута он не доходит.
  assert.equal(await rawStatus(base, '/api/agent-tasks', null), 400);
  assert.equal(await rawStatus(base, '/', `evil.example:${port}`), 200);
});
