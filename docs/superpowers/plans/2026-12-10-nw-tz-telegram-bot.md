# Telegram-бот «Проверки NW» — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Telegram-бот, который ведёт по дереву требований ТЗ с отметкой проверок, запускает выбранное настоящим агентом сайта NW и присылает в чат краткий отчёт и PDF-доказательство.

**Architecture:** Бот — отдельный процесс Node рядом с демо. Он читает дерево из файлов данных демо (`registry.json`, `config.json`, `buildings.json`), общается с сервером демо по HTTP (задания проверки, тексты задач, файл отчёта) и с Telegram по Bot API (long polling, inline-клавиатуры). Свой инстанс сервера демо бот поднимает дочерним процессом на порту 8767, чтобы не делить состояние заданий с интерактивным демо.

**Tech Stack:** Node 24 (`node --test`, `fetch`, `FormData`, `Blob`), ESM, без новых зависимостей; Telegram Bot API; сервер демо `tz-demo/tools/serve.mjs`; сайт NW `dsh-plugin-checks` на `127.0.0.1:3081`.

**Спецификация:** [docs/superpowers/specs/2026-12-10-nw-tz-telegram-bot-design.md](../specs/2026-12-10-nw-tz-telegram-bot-design.md)

## Global Constraints

- ESM везде: `"type": "module"`, импорты относительных файлов с расширением `.mjs`. Node ≥ 24.9.
- Ни одной новой зависимости: Telegram Bot API — напрямую через `fetch`.
- Файлы заканчиваются ровно одним переводом строки в конце.
- Пользовательский текст, комментарии и тексты ошибок — по-русски; комментарий объясняет контракт, а не ход решения.
- `callback_data` — не длиннее 64 байт; текст сообщения — не длиннее 4096 знаков.
- Порт собственного сервера демо по умолчанию — `8767`; адрес сайта NW — `http://127.0.0.1:3081`; интерактивные демо на 8765 и 8766 не трогаются.
- Токен бота и белый список чатов читаются только из окружения; в репозиторий не попадают.
- Тесты — `node --test`; сетевых обращений в тестах нет: Bot API и сайт NW заменяются подделками, сервер демо — настоящий.
- Бот не меняет пакеты `packages/`, профили `dsh` и файлы сайта NW.
- Состояние чатов лежит в `.bot-state.json` в корне репозитория — вне `tz-demo/`, которую сервер демо раздаёт по HTTP.

## Правки при исполнении

Уточнения внесены после сверки плана с `tz-demo/tools/serve.mjs` и `tz-demo/tools/test/fake-nw.mjs`:

- Отчёт и сводка отправляются с `parse_mode: 'HTML'`, иначе Telegram показывает теги текстом; вердикт сводки экранируется.
- Готовность собственного сервера демо определяется по строке `Демо бота:` из stdout дочернего процесса, а не опросом HTTP: на занятом порту HTTP отвечает уже запущенный сервер, и второй запуск прошёл бы молча.
- Наличие сайта NW проверяется по `/plugins/checks/api/agents` — этот маршрут уже используют демо и подделка NW; любой ответ сайта означает, что он жив.
- Сбой доставки результата (отказ Telegram, недоступный файл отчёта) снимает задание и попадает в сводку строкой «результат не доставлен»: иначе задание остаётся активным, бот повторяет доставку при каждом опросе и блокирует остальные чаты.
- Сводка длиннее одного сообщения разбивается по строкам на части не длиннее 4000 знаков.
- Недоступный сервер демо отклоняет запуск сообщением в чат, а не молчанием.
- Отчёт собирается как один текст «идентификатор и ответ», поэтому предел 4096 действует на сообщение целиком, а не отдельно на ответ.
- Вердикт сводки ограничен 300 знаками, а строка сводки длиннее 4000 знаков режется на куски.

## Правки после финального ревью

- Один активный запуск на чат: повторное «Запустить» во время работы отклоняется сообщением, ожидающие строки сводки не сбрасываются.
- Подпись и имя PDF берутся из задания (`job.house`, `job.quarter`, `job.reportName`), а не из текущего состояния чата.
- Отчёт с перекрёстной разметкой (жирный и моноширинный, наложенные друг на друга) отправляется как экранированный текст: Telegram отвергает сообщение с неправильно вложенными тегами.
- `TZ_DEMO_BASE_URL` отключает собственный сервер демо; `TZ_DEMO_REVISION` передаётся дочернему серверу и задаёт реестр, с которым сверяются задания.
- Ошибки Bot API `401`/`403` завершают процесс; опрос заданий идёт примерно раз в 2 секунды.
- Подписи записей на кнопках усечены до 60 знаков; в README добавлены `run.mjs`, `TZ_DEMO_BASE_URL` и оговорка про `TZ_DEMO_DATA_DIR`.
- Осознанные отступления: в сводке нет времени завершения и итогов по вердиктам; политика повторов Bot API ограничена фатальным отказом на опросе обновлений (`401`/`403`) с остановкой дочернего сервера, остальные сбои логируются и повторяются циклом.
- Задание, пропавшее из списка демо три опроса подряд, снимается с учёта: чат получает «задание потеряно — сервер демо перезапущен», запуск снова доступен.

## Адреса кнопок

Адрес кнопки (`callback_data`) — строка с командой и аргументами: команда отделяется от первого аргумента двоеточием, аргументы — `|`.

| Адрес | Команда | Смысл |
|---|---|---|
| `house` | `house` | Показать список домов. |
| `checks` | `checks` | Показать части дерева. |
| `h:<квартал>\|<дом>` | `h` | Выбрать дом. |
| `l:<часть>\|<страница>` | `l` | Показать разделы части. |
| `s:<часть>\|<раздел>\|<страница>` | `s` | Показать записи раздела. |
| `m:<запись>\|<страница>\|<часть>\|<раздел>` | `m` | Переключить отметку записи. |
| `run` | `run` | Запустить отмеченные проверки. |
| `clear` | `clear` | Снять все отметки. |
| `menu` | `menu` | Вернуться в меню. |

Номер раздела не содержит `|`, поэтому ключ раздела `<часть>|<раздел>` разбирается однозначно.

## Структура файлов

| Файл | Назначение |
|---|---|
| `tz-demo/tools/bot/tree.mjs` | Чтение `registry.json`, `config.json`, `buildings.json`: дерево частей, разделов и записей; список домов; поиск записи по идентификатору. |
| `tz-demo/tools/bot/prompt.mjs` | Сборка текста задачи агенту по образцу `promptOf` страницы «Проверки». |
| `tz-demo/tools/bot/session.mjs` | Состояние чатов: дом, отмеченные записи; чтение и атомарная запись файла. |
| `tz-demo/tools/bot/telegram.mjs` | Клиент Bot API: `getUpdates`, `sendMessage`, `sendDocument`, `answerCallbackQuery`. |
| `tz-demo/tools/bot/keyboard.mjs` | Сборка inline-клавиатур: меню, дома, части, разделы, записи с чекбоксами, постраничные кнопки. |
| `tz-demo/tools/bot/format.mjs` | Разметка отчёта и сводки для Telegram: экранирование, markdown → HTML, усечение. |
| `tz-demo/tools/bot/demo.mjs` | Клиент сервера демо: задачи, настройка агента, задания, файл отчёта. |
| `tz-demo/tools/bot/demo-server.mjs` | Вход в сервер демо бота: отдельный процесс, не трогающий файл перезапуска интерактивного демо. |
| `tz-demo/tools/bot/demo-process.mjs` | Жизненный цикл собственного сервера демо: запуск дочерним процессом, ожидание готовности, остановка. |
| `tz-demo/tools/bot/bot.mjs` | Навигация по дереву, запуск проверок, доставка результатов и сводки. |
| `tz-demo/tools/bot/main.mjs` | Точка входа: окружение, сервер демо, цикл опроса Telegram. |
| `tz-demo/tools/bot/run.mjs` | Запуск бота из командной строки. |
| `tz-demo/tools/bot/README.md` | Документация бота. |
| `TZ-bot.bat` | Запуск бота в отдельном окне. |
| `tz-demo/tools/test/bot-*.test.mjs` | Тесты модулей бота. |

---

### Task 1: Дерево требований и список домов

**Files:**
- Create: `tz-demo/tools/bot/tree.mjs`
- Test: `tz-demo/tools/test/bot-tree.test.mjs`

**Interfaces:**
- Consumes: файлы `<dataDir>/revisions/<n>/registry.json`, `<dataDir>/revisions/<n>/config.json`, `<dataDir>/buildings.json`, `<dataDir>/tz-revisions.json`.
- Produces:
  - `partShort(name: string, id: string): string` — короткое имя части («Глава 1», «Раздел 1»).
  - `loadTree({ dataDir: string, revision: number }): { revision: number, parts: Part[] }`, где `Part = { id: string, name: string, short: string, sections: Section[] }`, `Section = { key: string, title: string, records: Record[] }`, `Record` — запись реестра из `registry.json` без изменений.
  - `loadHouses(dataDir: string): Array<{ quarter: string, houses: Array<{ name: string, sections: Array<{ mark: string, domain: string, files: Array<{ label: string, sheets: number, file: string }> }> }> }>`
  - `currentRevision(dataDir: string): number` — номер последней ревизии в `tz-revisions.json`.
  - `findRecord(tree: { parts: Part[] }, id: string): Record | null`

- [ ] **Step 1: Написать падающий тест**

Создать `tz-demo/tools/test/bot-tree.test.mjs`:

```js
// Дерево требований ТЗ и список домов: разбор файлов данных демо, группировка записей по разделам, поиск записи.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { currentRevision, findRecord, loadHouses, loadTree, partShort } from '../bot/tree.mjs';

const REGISTRY = [
  { id: 'ТЗ5-0001', part: 'R1', section: '1.1', title: 'Основания', page: 6, domain: 'Общие', cls: 'C', severity: 'blocking', short: 'Основание', rule: 'правило 1', quote: 'цитата 1' },
  { id: 'ТЗ5-0002', part: 'R1', section: '1.1', title: 'Двухстадийное', page: 6, domain: 'Общие', cls: 'C', severity: 'blocking', short: 'Двухстадийное', rule: 'правило 2', quote: 'цитата 2' },
  { id: 'ТЗ5-0003', part: 'R3-1', section: '1.3.10', title: 'Кондиционеры', page: 40, domain: 'АР', cls: 'B', severity: 'recommended', short: 'Кондиционеры', rule: 'правило 3', quote: 'цитата 3' },
];

const CONFIG = {
  parts: [{ id: 'R1', name: 'Раздел 1 «Общие данные»' }, { id: 'R3-1', name: 'Глава 1. Архитектурные решения' }],
  outlineTitles: { 'R3-1|1.3.10': 'Кондиционеры' },
};

const BUILDINGS = [{
  name: 'Квартал 7',
  houses: [{ name: '7.3', sections: [{ mark: 'АР', domain: 'АР', files: [{ label: 'выпуск', sheets: 100, file: 'a.pdf' }] }] }],
}];

const fixture = () => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-tree-'));
  mkdirSync(join(dir, 'revisions', '5'), { recursive: true });
  writeFileSync(join(dir, 'revisions', '5', 'registry.json'), JSON.stringify(REGISTRY));
  writeFileSync(join(dir, 'revisions', '5', 'config.json'), JSON.stringify(CONFIG));
  writeFileSync(join(dir, 'buildings.json'), JSON.stringify(BUILDINGS));
  writeFileSync(join(dir, 'tz-revisions.json'), JSON.stringify([{ n: 4, name: 'старая' }, { n: 5, name: 'ТЗ по жилым домам' }]));
  return dir;
};

test('дерево: части в порядке конфигурации, записи сгруппированы по разделам', (t) => {
  const dir = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tree = loadTree({ dataDir: dir, revision: 5 });
  assert.deepEqual(tree.parts.map((part) => part.id), ['R1', 'R3-1']);
  assert.equal(tree.parts[0].sections.length, 1);
  assert.equal(tree.parts[0].sections[0].key, 'R1|1.1');
  assert.deepEqual(tree.parts[0].sections[0].records.map((record) => record.id), ['ТЗ5-0001', 'ТЗ5-0002']);
  assert.equal(tree.parts[0].sections[0].title, 'Основания');
});

test('дерево: название раздела берётся из outlineTitles по ключу части и раздела', (t) => {
  const dir = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tree = loadTree({ dataDir: dir, revision: 5 });
  assert.equal(tree.parts[1].sections[0].title, 'Кондиционеры');
});

test('короткое имя части: «Глава 1» и «Раздел 1»', () => {
  assert.equal(partShort('Глава 1. Архитектурные решения', 'R3-1'), 'Глава 1');
  assert.equal(partShort('Раздел 1 «Общие данные»', 'R1'), 'Раздел 1');
  assert.equal(partShort('Что-то другое', 'R9'), 'R9');
});

test('поиск записи по идентификатору ищет по всему дереву', (t) => {
  const dir = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tree = loadTree({ dataDir: dir, revision: 5 });
  assert.equal(findRecord(tree, 'ТЗ5-0003')?.section, '1.3.10');
  assert.equal(findRecord(tree, 'ТЗ5-9999'), null);
});

test('дома: квартал и дом со разделами и файлами', (t) => {
  const dir = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const houses = loadHouses(dir);
  assert.equal(houses[0].quarter, 'Квартал 7');
  assert.equal(houses[0].houses[0].name, '7.3');
  assert.equal(houses[0].houses[0].sections[0].files[0].sheets, 100);
});

test('текущая ревизия — последняя в манифесте', (t) => {
  const dir = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(currentRevision(dir), 5);
});

test('отсутствующий файл реестра — ошибка с путём', (t) => {
  const dir = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  rmSync(join(dir, 'revisions', '5', 'registry.json'));
  assert.throws(() => loadTree({ dataDir: dir, revision: 5 }), /registry\.json/);
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node --test "tz-demo/tools/test/bot-tree.test.mjs"`
Expected: FAIL — `Cannot find module '.../tz-demo/tools/bot/tree.mjs'`.

- [ ] **Step 3: Написать модуль**

Создать `tz-demo/tools/bot/tree.mjs`:

```js
// Дерево требований ТЗ и список домов для бота: части → разделы → записи реестра.
// Модуль читает файлы данных демо и отдаёт данные; ни Telegram, ни сервер демо он не знает.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Прочитать JSON-файл данных демо; ошибка чтения — с путём и названием файла. */
const readJson = (path, label) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`${label}: ${path} — ${error.message}`);
  }
};

/**
 * Короткое имя части: «Глава 1», «Раздел 1» — первая группа названия.
 * @param {string} name название части.
 * @param {string} id идентификатор части; возвращается, если название не разобрано.
 * @returns {string} короткое имя части.
 */
export const partShort = (name, id) => {
  const match = /^(Раздел \d+|Глава \d+)/.exec(name ?? '');
  return match ? match[1] : id;
};

/**
 * Дерево требований ТЗ: части → разделы → записи реестра.
 * @param {{dataDir: string, revision: number}} options папка данных демо и номер ревизии.
 * @returns {{revision: number, parts: Array<object>}} дерево требований.
 */
export const loadTree = ({ dataDir, revision }) => {
  const dir = resolve(dataDir, 'revisions', String(revision));
  const config = readJson(resolve(dir, 'config.json'), `Конфигурация ревизии ${revision}`);
  const records = readJson(resolve(dir, 'registry.json'), `Реестр ревизии ${revision}`);
  const titles = config.outlineTitles ?? {};
  const parts = (config.parts ?? []).map((part) => {
    const sections = [];
    for (const record of records.filter((item) => item.part === part.id)) {
      const key = `${part.id}|${record.section}`;
      let section = sections.find((item) => item.key === key);
      if (!section) {
        section = { key, title: titles[key] ?? record.title ?? record.section, records: [] };
        sections.push(section);
      }
      section.records.push(record);
    }
    return { id: part.id, name: part.name, short: partShort(part.name, part.id), sections };
  });
  return { revision, parts };
};

/**
 * Кварталы и дома из buildings.json.
 * @param {string} dataDir папка данных демо.
 * @returns {Array<object>} кварталы с домами и их разделами.
 */
export const loadHouses = (dataDir) => {
  const buildings = readJson(resolve(dataDir, 'buildings.json'), 'Список домов');
  return buildings.map((quarter) => ({
    quarter: quarter.name,
    houses: (quarter.houses ?? []).map((house) => ({ name: house.name, sections: house.sections ?? [] })),
  }));
};

/**
 * Номер текущей ревизии — последняя запись манифеста.
 * @param {string} dataDir папка данных демо.
 * @returns {number} номер ревизии.
 */
export const currentRevision = (dataDir) => {
  const manifest = readJson(resolve(dataDir, 'tz-revisions.json'), 'Манифест ревизий');
  const last = manifest.at(-1);
  if (!last || !Number.isInteger(last.n)) throw new Error('Манифест ревизий: нет последней ревизии');
  return last.n;
};

/**
 * Запись реестра по идентификатору.
 * @param {{parts: Array<object>}} tree дерево требований.
 * @param {string} id идентификатор записи.
 * @returns {object|null} запись или null.
 */
export const findRecord = (tree, id) => {
  for (const part of tree.parts) {
    for (const section of part.sections) {
      const record = section.records.find((item) => item.id === id);
      if (record) return record;
    }
  }
  return null;
};
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `node --test "tz-demo/tools/test/bot-tree.test.mjs"`
Expected: PASS — 7 тестов.

- [ ] **Step 5: Закоммитить**

```bash
git add tz-demo/tools/bot/tree.mjs tz-demo/tools/test/bot-tree.test.mjs
git commit -m "feat(tz-bot): дерево требований ТЗ и список домов"
```

---

### Task 2: Текст задачи агенту

**Files:**
- Create: `tz-demo/tools/bot/prompt.mjs`
- Test: `tz-demo/tools/test/bot-prompt.test.mjs`

**Interfaces:**
- Consumes: `partShort` из `tz-demo/tools/bot/tree.mjs`.
- Produces:
  - `PROMPT_LIMIT: number` — предел собранного текста задачи (4000).
  - `buildPrompt({ record: object, part: object, taskText: string, common: string, quarter: string, house: object }): string`

- [ ] **Step 1: Написать падающий тест**

Создать `tz-demo/tools/test/bot-prompt.test.mjs`:

```js
// Текст задачи агенту: тот же порядок строк, что на странице «Проверки», и предел длины.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PROMPT_LIMIT, buildPrompt } from '../bot/prompt.mjs';

const RECORD = { id: 'ТЗ5-0001', section: '1.1', page: 6, domain: 'АР', short: 'Основание', rule: 'в составе проекта есть', quote: 'Решение № 1833' };
const PART = { id: 'R1', name: 'Раздел 1 «Общие данные»' };
const HOUSE = { name: '7.3', sections: [{ mark: 'АР', domain: 'АР', files: [{ label: 'выпуск', sheets: 100, file: 'a.pdf' }] }] };

test('текст задачи: строки идут в порядке страницы «Проверки»', () => {
  const prompt = buildPrompt({ record: RECORD, part: PART, taskText: 'Проверь требование', common: 'Общая инструкция', quarter: 'Квартал 7', house: HOUSE });
  assert.equal(prompt, [
    'Задача: ТЗ5-0001 · Основание',
    'Объект: Квартал 7, дом 7.3',
    'Требование ТЗ (Раздел 1 · п. 1.1 · стр. 6): «Решение № 1833»',
    'Правило: в составе проекта есть',
    'Материалы: АР — выпуск (100 л.)',
    '',
    'Проверь требование',
    '',
    'Общая инструкция:',
    'Общая инструкция',
  ].join('\n'));
});

test('текст задачи: комплекты раздела перечисляются с маркой, когда разделов несколько', () => {
  const house = { name: '7.3', sections: [
    { mark: 'АР', domain: 'АР', files: [{ label: 'выпуск', sheets: 100, file: 'a.pdf' }] },
    { mark: 'КЖ1', domain: 'АР', files: [{ label: 'выпуск', sheets: 17, file: 'b.pdf' }] },
  ] };
  const prompt = buildPrompt({ record: RECORD, part: PART, taskText: 'Проверь', common: 'Инструкция', quarter: 'Квартал 7', house });
  assert.match(prompt, /^Материалы: АР — АР: выпуск \(100 л\.\); КЖ1: выпуск \(17 л\.\)$/m);
});

test('текст задачи: без комплектов раздела — пометка об отсутствии', () => {
  const prompt = buildPrompt({ record: RECORD, part: PART, taskText: 'Проверь', common: 'Инструкция', quarter: 'Квартал 7', house: { name: '7.3', sections: [] } });
  assert.match(prompt, /^Материалы: АР — комплекты раздела АР не загружены$/m);
});

test('предел собранного текста задачи — 4000 знаков', () => {
  assert.equal(PROMPT_LIMIT, 4000);
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node --test "tz-demo/tools/test/bot-prompt.test.mjs"`
Expected: FAIL — `Cannot find module '.../tz-demo/tools/bot/prompt.mjs'`.

- [ ] **Step 3: Написать модуль**

Создать `tz-demo/tools/bot/prompt.mjs`:

```js
// Текст задачи агенту: адрес записи, объект, требование, правило, материалы, текст задачи и общая инструкция.
// Порядок строк повторяет promptOf страницы «Проверки» (tz-demo/src/index.html), чтобы агент получил тот же запрос.
import { partShort } from './tree.mjs';

/** Предел собранного текста задачи в знаках; превышение отклоняет запуск проверки. */
export const PROMPT_LIMIT = 4000;

/**
 * Комплекты раздела дома по домену записи: «АР: выпуск (100 л.), изм. 1 (56 л.)».
 * @param {object} record запись реестра.
 * @param {object} house дом со разделами и файлами.
 * @returns {string[]} строки комплектов.
 */
const materialsOf = (record, house) => {
  const sections = (house.sections ?? []).filter((section) => section.domain === record.domain);
  return sections.map((section) => `${sections.length > 1 ? `${section.mark}: ` : ''}${section.files.map((file) => `${file.label} (${file.sheets} л.)`).join(', ')}`);
};

/**
 * Текст задачи агенту по записи реестра.
 * @param {{record: object, part: object, taskText: string, common: string, quarter: string, house: object}} options запись, её часть, текст задачи, общая инструкция, квартал и дом.
 * @returns {string} текст задачи.
 */
export const buildPrompt = ({ record, part, taskText, common, quarter, house }) => {
  const files = materialsOf(record, house);
  return [
    `Задача: ${record.id} · ${record.short}`,
    `Объект: ${quarter}, дом ${house.name}`,
    `Требование ТЗ (${partShort(part.name, part.id)} · п. ${record.section} · стр. ${record.page}): «${record.quote}»`,
    `Правило: ${record.rule}`,
    `Материалы: ${record.domain} — ${files.length ? files.join('; ') : `комплекты раздела ${record.domain} не загружены`}`,
    '',
    taskText.trim(),
    '',
    'Общая инструкция:',
    common,
  ].join('\n');
};
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `node --test "tz-demo/tools/test/bot-prompt.test.mjs"`
Expected: PASS — 4 теста.

- [ ] **Step 5: Закоммитить**

```bash
git add tz-demo/tools/bot/prompt.mjs tz-demo/tools/test/bot-prompt.test.mjs
git commit -m "feat(tz-bot): сборка текста задачи агенту"
```

---

### Task 3: Состояние чатов

**Files:**
- Create: `tz-demo/tools/bot/session.mjs`
- Test: `tz-demo/tools/test/bot-session.test.mjs`

**Interfaces:**
- Produces:
  - `createSessions({ path: string }): { get(chatId: string): object, patch(chatId: string, changes: object): object, clear(chatId: string): void }`
  - Состояние чата: `{ chatId: string, quarter: string, house: string, marked: string[] }`

- [ ] **Step 1: Написать падающий тест**

Создать `tz-demo/tools/test/bot-session.test.mjs`:

```js
// Состояние чатов: дом, отмеченные записи; чтение и атомарная запись файла.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSessions } from '../bot/session.mjs';

const fixture = () => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-session-'));
  return { dir, path: join(dir, 'bot-state.json') };
};

test('состояние: дом и отмеченные записи по умолчанию пустые', (t) => {
  const { dir, path } = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sessions = createSessions({ path });
  const chat = sessions.get('42');
  assert.equal(chat.quarter, '');
  assert.equal(chat.house, '');
  assert.deepEqual(chat.marked, []);
});

test('состояние: отметка добавляется и снимается', (t) => {
  const { dir, path } = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sessions = createSessions({ path });
  sessions.patch('42', { house: '7.3', quarter: 'Квартал 7' });
  sessions.patch('42', { marked: ['ТЗ5-0001'] });
  assert.deepEqual(sessions.get('42').marked, ['ТЗ5-0001']);
  sessions.patch('42', { marked: [] });
  assert.deepEqual(sessions.get('42').marked, []);
});

test('состояние: перезагрузка читает сохранённое', (t) => {
  const { dir, path } = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const first = createSessions({ path });
  first.patch('42', { house: '7.3', quarter: 'Квартал 7', marked: ['ТЗ5-0001'] });
  const second = createSessions({ path });
  assert.equal(second.get('42').house, '7.3');
  assert.deepEqual(second.get('42').marked, ['ТЗ5-0001']);
});

test('состояние: файл — JSON с чатами', (t) => {
  const { dir, path } = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sessions = createSessions({ path });
  sessions.patch('42', { house: '7.3' });
  const saved = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(saved.chats['42'].house, '7.3');
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node --test "tz-demo/tools/test/bot-session.test.mjs"`
Expected: FAIL — `Cannot find module '.../tz-demo/tools/bot/session.mjs'`.

- [ ] **Step 3: Написать модуль**

Создать `tz-demo/tools/bot/session.mjs`:

```js
// Состояние чатов: выбранный дом и отмеченные записи.
// Состояние переживает перезапуск бота: файл пишется через временный, чтобы остаться целым при сбое.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const EMPTY = { chats: {} };

/** Состояние по умолчанию для чата, которого ещё нет в файле. */
const blank = (chatId) => ({ chatId, quarter: '', house: '', marked: [] });

/**
 * Хранилище состояния чатов.
 * @param {{path: string}} options путь файла состояния.
 * @returns {{get: Function, patch: Function, clear: Function}} доступ к состоянию.
 */
export const createSessions = ({ path }) => {
  const file = resolve(path);
  let data = EMPTY;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.chats && typeof parsed.chats === 'object') data = parsed;
  } catch {
    data = EMPTY;
  }

  const save = () => {
    const temporary = `${file}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(data, null, 2)}\n`);
    renameSync(temporary, file);
  };

  return {
    get(chatId) {
      return data.chats[chatId] ?? blank(chatId);
    },
    patch(chatId, changes) {
      const next = { ...(data.chats[chatId] ?? blank(chatId)), ...changes, chatId };
      data.chats[chatId] = next;
      save();
      return next;
    },
    clear(chatId) {
      delete data.chats[chatId];
      save();
    },
  };
};
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `node --test "tz-demo/tools/test/bot-session.test.mjs"`
Expected: PASS — 4 теста.

- [ ] **Step 5: Закоммитить**

```bash
git add tz-demo/tools/bot/session.mjs tz-demo/tools/test/bot-session.test.mjs
git commit -m "feat(tz-bot): состояние чатов с сохранением в файл"
```

---

### Task 4: Клиент Telegram Bot API

**Files:**
- Create: `tz-demo/tools/bot/telegram.mjs`
- Test: `tz-demo/tools/test/bot-telegram.test.mjs`

**Interfaces:**
- Produces:
  - `MESSAGE_LIMIT: number` — предел текста сообщения (4096).
  - `createTelegram({ token: string, baseUrl?: string }): { getUpdates, sendMessage, sendDocument, answerCallbackQuery }`
  - `getUpdates({ offset?: number, timeout?: number }): Promise<Array<object>>`
  - `sendMessage({ chatId: string | number, text: string, replyMarkup?: object, parseMode?: string }): Promise<object>`
  - `sendDocument({ chatId: string | number, bytes: Uint8Array, fileName: string, caption?: string }): Promise<object>`
  - `answerCallbackQuery({ id: string, text?: string }): Promise<object>`

- [ ] **Step 1: Написать падающий тест**

Создать `tz-demo/tools/test/bot-telegram.test.mjs`:

```js
// Клиент Bot API: опрос апдейтов, сообщение, документ, ответ на нажатие; отказ Telegram — ошибка.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createTelegram } from '../bot/telegram.mjs';

const server = async (t, handler) => {
  const calls = [];
  const http = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, body: Buffer.concat(chunks).toString('latin1') });
      handler(req, res);
    });
  });
  await new Promise((resolvePromise) => http.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => http.close(resolvePromise)));
  return { calls, baseUrl: `http://127.0.0.1:${http.address().port}` };
};

test('опрос апдейтов: смещение и ожидание уходят в адрес', async (t) => {
  const { calls, baseUrl } = await server(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: [{ update_id: 7 }] }));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  const updates = await telegram.getUpdates({ offset: 7, timeout: 25 });
  assert.deepEqual(updates, [{ update_id: 7 }]);
  assert.match(calls[0].url, /\/botTOKEN\/getUpdates\?offset=7&timeout=25$/);
});

test('сообщение: текст и разметка уходят в JSON', async (t) => {
  const { calls, baseUrl } = await server(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: 3 } }));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  await telegram.sendMessage({ chatId: 42, text: 'Привет', replyMarkup: { inline_keyboard: [] } });
  const payload = JSON.parse(calls[0].body);
  assert.equal(payload.chat_id, 42);
  assert.equal(payload.text, 'Привет');
  assert.deepEqual(payload.reply_markup, { inline_keyboard: [] });
});

test('сообщение: HTML-разметка передаётся в parse_mode', async (t) => {
  const { calls, baseUrl } = await server(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: 3 } }));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  await telegram.sendMessage({ chatId: 42, text: '<b>Ответ</b>', parseMode: 'HTML' });
  assert.equal(JSON.parse(calls[0].body).parse_mode, 'HTML');
});

test('документ: файл уходит multipart с подписью', async (t) => {
  const { calls, baseUrl } = await server(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: 4 } }));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  await telegram.sendDocument({ chatId: 42, bytes: new Uint8Array([1, 2, 3]), fileName: 'отчёт.pdf', caption: 'ТЗ5-0001' });
  assert.match(calls[0].body, /name="document"/);
  assert.match(calls[0].body, /filename="отчт.pdf"/);
  assert.match(calls[0].body, /name="caption"/);
});

test('ответ на нажатие: идентификатор уходит в JSON', async (t) => {
  const { calls, baseUrl } = await server(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: true }));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  await telegram.answerCallbackQuery({ id: 'cb-1', text: 'Готово' });
  assert.deepEqual(JSON.parse(calls[0].body), { callback_query_id: 'cb-1', text: 'Готово' });
});

test('отказ Telegram: ok не true — ошибка с описанием', async (t) => {
  const { baseUrl } = await server(t, (req, res) => {
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false, description: 'chat not found' }));
  });
  const telegram = createTelegram({ token: 'TOKEN', baseUrl });
  await assert.rejects(() => telegram.sendMessage({ chatId: 42, text: 'Привет' }), /chat not found/);
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node --test "tz-demo/tools/test/bot-telegram.test.mjs"`
Expected: FAIL — `Cannot find module '.../tz-demo/tools/bot/telegram.mjs'`.

- [ ] **Step 3: Написать модуль**

Создать `tz-demo/tools/bot/telegram.mjs`:

```js
// Клиент Telegram Bot API: опрос апдейтов, сообщения, документы, ответы на нажатия.
// Модуль знает только Bot API; сервера демо и сайта NW он не касается.

/** Предел длины текста сообщения в знаках. */
export const MESSAGE_LIMIT = 4096;

/** Ошибка ответа Telegram: описание из тела ответа, иначе — код статуса. */
const failure = (payload, status) => {
  const description = typeof payload?.description === 'string' ? payload.description : `HTTP ${String(status)}`;
  const error = new Error(`Telegram: ${description}`);
  error.status = status;
  return error;
};

/**
 * Клиент Bot API.
 * @param {{token: string, baseUrl?: string}} options токен бота и адрес Bot API.
 * @returns {object} методы Bot API.
 */
export const createTelegram = ({ token, baseUrl = 'https://api.telegram.org' }) => {
  const post = async (method, body) => {
    const response = await fetch(`${baseUrl}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => undefined);
    if (!response.ok || payload?.ok !== true) throw failure(payload, response.status);
    return payload.result;
  };

  return {
    async getUpdates({ offset = 0, timeout = 25 } = {}) {
      const url = new URL(`${baseUrl}/bot${token}/getUpdates`);
      url.searchParams.set('offset', String(offset));
      url.searchParams.set('timeout', String(timeout));
      const response = await fetch(url);
      const payload = await response.json().catch(() => undefined);
      if (!response.ok || payload?.ok !== true) throw failure(payload, response.status);
      return Array.isArray(payload.result) ? payload.result : [];
    },
    async sendMessage({ chatId, text, replyMarkup, parseMode }) {
      return post('sendMessage', {
        chat_id: chatId,
        text,
        ...(parseMode ? { parse_mode: parseMode } : {}),
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    },
    async sendDocument({ chatId, bytes, fileName, caption }) {
      const form = new FormData();
      form.set('chat_id', String(chatId));
      if (caption) form.set('caption', caption);
      form.set('document', new Blob([bytes], { type: 'application/pdf' }), fileName);
      const response = await fetch(`${baseUrl}/bot${token}/sendDocument`, { method: 'POST', body: form });
      const payload = await response.json().catch(() => undefined);
      if (!response.ok || payload?.ok !== true) throw failure(payload, response.status);
      return payload.result;
    },
    async answerCallbackQuery({ id, text }) {
      return post('answerCallbackQuery', { callback_query_id: id, ...(text ? { text } : {}) });
    },
  };
};
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `node --test "tz-demo/tools/test/bot-telegram.test.mjs"`
Expected: PASS — 6 тестов.

- [ ] **Step 5: Закоммитить**

```bash
git add tz-demo/tools/bot/telegram.mjs tz-demo/tools/test/bot-telegram.test.mjs
git commit -m "feat(tz-bot): клиент Telegram Bot API"
```

---

### Task 5: Клавиатуры и разметка отчёта

**Files:**
- Create: `tz-demo/tools/bot/keyboard.mjs`
- Create: `tz-demo/tools/bot/format.mjs`
- Test: `tz-demo/tools/test/bot-keyboard.test.mjs`
- Test: `tz-demo/tools/test/bot-format.test.mjs`

**Interfaces:**
- Produces (keyboard.mjs):
  - `homeKeyboard(): object` — кнопки «Дом» и «Проверки».
  - `housesKeyboard(houses: Array<object>): object` — кнопка на каждый дом.
  - `partsKeyboard(parts: Array<object>): object` — кнопка на каждую часть.
  - `sectionsKeyboard(part: object, page: number): object` — разделы части по 8 на страницу.
  - `recordsKeyboard(section: object, marked: string[], page: number): object` — записи с чекбоксами по 8 на страницу.
  - `callbackOf(button: object): string` — значение `callback_data` кнопки.
- Produces (format.mjs):
  - `escapeHtml(text: string): string`
  - `reportHtml(answer: string): string` — markdown ответа агента в HTML Telegram, не длиннее `MESSAGE_LIMIT`.
  - `summaryHtml(rows: Array<{ id: string, verdict: string, report: boolean }>): string` — сводка по набору.

- [ ] **Step 1: Написать падающие тесты**

Создать `tz-demo/tools/test/bot-keyboard.test.mjs`:

```js
// Клавиатуры бота: меню, дома, части, разделы и записи с чекбоксами; адрес кнопки и его длина.
import test from 'node:test';
import assert from 'node:assert/strict';
import { callbackOf, homeKeyboard, housesKeyboard, partsKeyboard, recordsKeyboard, sectionsKeyboard } from '../bot/keyboard.mjs';

const PART = { id: 'R3-1', name: 'Глава 1. Архитектурные решения', short: 'Глава 1', sections: [
  { key: 'R3-1|1.3.10', title: 'Кондиционеры', records: [{ id: 'ТЗ5-0455', short: 'Кондиционеры' }] },
] };

test('меню: кнопки дома и проверок', () => {
  const keyboard = homeKeyboard();
  assert.deepEqual(keyboard.inline_keyboard.flat().map((button) => button.text), ['🏠 Дом', '📋 Проверки']);
  assert.deepEqual(keyboard.inline_keyboard.flat().map((button) => callbackOf(button)), ['house', 'checks']);
});

test('дома: кнопка на каждый дом', () => {
  const keyboard = housesKeyboard([{ quarter: 'Квартал 7', houses: [{ name: '7.3' }] }]);
  const button = keyboard.inline_keyboard.flat()[0];
  assert.equal(button.text, '7.3');
  assert.equal(callbackOf(button), 'h:Квартал 7|7.3');
});

test('части: кнопка на каждую часть с коротким именем', () => {
  const keyboard = partsKeyboard([PART]);
  const button = keyboard.inline_keyboard.flat()[0];
  assert.equal(button.text, 'Глава 1');
  assert.equal(callbackOf(button), 'l:R3-1|0');
});

test('разделы: страница из восьми разделов и переход по страницам', () => {
  const part = { id: 'R1', short: 'Раздел 1', sections: Array.from({ length: 10 }, (unused, index) => ({ key: `R1|1.${index + 1}`, title: `Раздел 1.${index + 1}`, records: [] })) };
  const first = sectionsKeyboard(part, 0).inline_keyboard.flat();
  assert.equal(first.filter((button) => callbackOf(button).startsWith('s:')).length, 8);
  assert.ok(first.some((button) => callbackOf(button) === 's:R1|1.1|0'));
  const second = sectionsKeyboard(part, 1).inline_keyboard.flat();
  assert.ok(second.some((button) => callbackOf(button) === 's:R1|1.9|0'));
});

test('записи: отмеченная помечена знаком, адрес несёт раздел и страницу', () => {
  const section = { key: 'R3-1|1.3.10', title: 'Кондиционеры', records: [
    { id: 'ТЗ5-0455', short: 'Кондиционеры' },
    { id: 'ТЗ5-0456', short: 'Вентиляция' },
  ] };
  const keyboard = recordsKeyboard(section, ['ТЗ5-0455'], 0);
  const buttons = keyboard.inline_keyboard.flat();
  assert.equal(buttons[0].text, '☑ ТЗ5-0455 · Кондиционеры');
  assert.equal(buttons[1].text, '☐ ТЗ5-0456 · Вентиляция');
  assert.equal(callbackOf(buttons[0]), 'm:ТЗ5-0455|0|R3-1|1.3.10');
});

test('адрес кнопки короче 64 байт', () => {
  const section = { key: 'R3-1|1.3.10', title: 'x', records: [{ id: 'ТЗ5-0455', short: 'y' }] };
  for (const button of recordsKeyboard(section, [], 0).inline_keyboard.flat()) {
    assert.ok(Buffer.byteLength(callbackOf(button), 'utf8') <= 64, callbackOf(button));
  }
});
```

Создать `tz-demo/tools/test/bot-format.test.mjs`:

```js
// Разметка отчёта и сводки для Telegram: экранирование, markdown, усечение, вердикты.
import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, reportHtml, summaryHtml } from '../bot/format.mjs';

test('экранирование: спецсимволы HTML становятся текстом', () => {
  assert.equal(escapeHtml('a < b & c > d'), 'a &lt; b &amp; c &gt; d');
});

test('отчёт: первая строка вердикта остаётся первой', () => {
  const html = reportHtml('соответствует\n- факт по п. 1.1');
  assert.ok(html.startsWith('соответствует'));
});

test('отчёт: markdown переводится в HTML Telegram', () => {
  const html = reportHtml('**жирно** и `код`');
  assert.match(html, /<b>жирно<\/b>/);
  assert.match(html, /<code>код<\/code>/);
});

test('отчёт: HTML в ответе агента экранируется', () => {
  assert.equal(reportHtml('<script>x</script>'), '&lt;script&gt;x&lt;/script&gt;');
});

test('отчёт: длинный ответ усекается с пометкой', () => {
  const html = reportHtml('а'.repeat(5000));
  assert.ok(html.length <= 4096);
  assert.match(html, /…$/);
});

test('сводка: строка на запись с вердиктом и признаком отчёта', () => {
  const html = summaryHtml([{ id: 'ТЗ5-0001', verdict: 'соответствует', report: true }, { id: 'ТЗ5-0002', verdict: 'отклонение', report: false }]);
  assert.match(html, /ТЗ5-0001/);
  assert.match(html, /соответствует/);
  assert.match(html, /отклонение/);
});

test('сводка: символы HTML в вердикте экранируются', () => {
  const html = summaryHtml([{ id: 'ТЗ5-0001', verdict: '<b>похоже</b>', report: false }]);
  assert.match(html, /&lt;b&gt;похоже&lt;\/b&gt;/);
});
```

- [ ] **Step 2: Запустить тесты и убедиться, что они падают**

Run: `node --test "tz-demo/tools/test/bot-keyboard.test.mjs" "tz-demo/tools/test/bot-format.test.mjs"`
Expected: FAIL — `Cannot find module '.../tz-demo/tools/bot/keyboard.mjs'` и `.../bot/format.mjs`.

- [ ] **Step 3: Написать модуль клавиатур**

Создать `tz-demo/tools/bot/keyboard.mjs`:

```js
// Клавиатуры бота: меню, дома, части, разделы и записи с чекбоксами.
// Адрес кнопки короткий и разбираемый: команда, «|», аргументы.

/** Сколько записей или разделов помещается на страницу. */
const PAGE_SIZE = 8;

/** Кнопка с адресом. */
const button = (text, data) => ({ text, ...(data ? { callback_data: data } : {}) });

/**
 * Адрес кнопки — значение `callback_data`.
 * @param {object} item кнопка.
 * @returns {string} адрес.
 */
export const callbackOf = (item) => item.callback_data ?? '';

/** Число страниц списка. */
const pagesOf = (items) => Math.max(1, Math.ceil(items.length / PAGE_SIZE));

/**
 * Меню бота.
 * @returns {object} клавиатура.
 */
export const homeKeyboard = () => ({ inline_keyboard: [[button('🏠 Дом', 'house')], [button('📋 Проверки', 'checks')]] });

/**
 * Клавиатура домов.
 * @param {Array<object>} houses кварталы с домами.
 * @returns {object} клавиатура.
 */
export const housesKeyboard = (houses) => ({
  inline_keyboard: houses.flatMap((quarter) => quarter.houses.map((house) => [button(house.name, `h:${quarter.quarter}|${house.name}`)])),
});

/**
 * Клавиатура частей дерева.
 * @param {Array<object>} parts части ревизии.
 * @returns {object} клавиатура.
 */
export const partsKeyboard = (parts) => ({
  inline_keyboard: parts.map((part) => [button(part.short, `l:${part.id}|0`)]),
});

/**
 * Клавиатура разделов части с постраничным просмотром.
 * @param {object} part часть ревизии.
 * @param {number} page номер страницы с нуля.
 * @returns {object} клавиатура.
 */
export const sectionsKeyboard = (part, page) => {
  const pages = pagesOf(part.sections);
  const current = Math.min(Math.max(0, page), pages - 1);
  const slice = part.sections.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);
  const rows = slice.map((section) => [button(section.title, `s:${section.key}|0`)]);
  if (pages > 1) {
    const nav = [];
    if (current > 0) nav.push(button('◀', `l:${part.id}|${current - 1}`));
    nav.push(button(`${current + 1}/${pages}`, `l:${part.id}|${current}`));
    if (current < pages - 1) nav.push(button('▶', `l:${part.id}|${current + 1}`));
    rows.push(nav);
  }
  rows.push([button('◀ Назад', 'menu')]);
  return { inline_keyboard: rows };
};

/**
 * Клавиатура записей раздела: чекбокс у каждой, запуск, очистка отметок и возврат к разделу.
 * @param {object} section раздел ревизии с ключом `<часть>|<раздел>`.
 * @param {string[]} marked отмеченные идентификаторы записей.
 * @param {number} page номер страницы с нуля.
 * @returns {object} клавиатура.
 */
export const recordsKeyboard = (section, marked, page) => {
  const [partId, number] = section.key.split('|');
  const pages = pagesOf(section.records);
  const current = Math.min(Math.max(0, page), pages - 1);
  const slice = section.records.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);
  const rows = slice.map((record) => [button(`${marked.includes(record.id) ? '☑' : '☐'} ${record.id} · ${record.short}`, `m:${record.id}|${current}|${partId}|${number}`)]);
  const actions = [];
  if (current > 0) actions.push(button('◀', `s:${partId}|${number}|${current - 1}`));
  if (current < pages - 1) actions.push(button('▶', `s:${partId}|${number}|${current + 1}`));
  if (marked.length) actions.push(button(`▶️ Запустить (${marked.length})`, 'run'));
  actions.push(button('🗑 Очистить', 'clear'));
  actions.push(button('◀ Назад', `l:${partId}|0`));
  rows.push(actions);
  return { inline_keyboard: rows };
};
```

- [ ] **Step 4: Написать модуль разметки**

Создать `tz-demo/tools/bot/format.mjs`:

```js
// Разметка отчёта агента и сводки для Telegram: экранирование, markdown → HTML, усечение.
import { MESSAGE_LIMIT } from './telegram.mjs';

/**
 * Экранирование текста для HTML Telegram.
 * @param {string} text исходный текст.
 * @returns {string} текст без управляющих символов HTML.
 */
export const escapeHtml = (text) => String(text)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

/**
 * Отчёт агента в HTML Telegram: markdown-жирный и моноширинный переводятся в теги, остальное экранируется.
 * @param {string} answer ответ агента.
 * @returns {string} текст не длиннее `MESSAGE_LIMIT`.
 */
export const reportHtml = (answer) => {
  const text = escapeHtml(String(answer ?? '').trim());
  const marked = text
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>');
  if (marked.length <= MESSAGE_LIMIT) return marked;
  return `${marked.slice(0, MESSAGE_LIMIT - 20).trimEnd()}…`;
};

/**
 * Сводка по набору проверок.
 * @param {Array<{id: string, verdict: string, report: boolean}>} rows строки сводки.
 * @returns {string} текст сводки.
 */
export const summaryHtml = (rows) => rows
  .map((row) => `${escapeHtml(row.id)} — ${escapeHtml(row.verdict)}${row.report ? ' · PDF' : ' · без отчёта'}`)
  .join('\n');
```

- [ ] **Step 5: Запустить тесты и убедиться, что они проходят**

Run: `node --test "tz-demo/tools/test/bot-keyboard.test.mjs" "tz-demo/tools/test/bot-format.test.mjs"`
Expected: PASS — 12 тестов.

- [ ] **Step 6: Закоммитить**

```bash
git add tz-demo/tools/bot/keyboard.mjs tz-demo/tools/bot/format.mjs tz-demo/tools/test/bot-keyboard.test.mjs tz-demo/tools/test/bot-format.test.mjs
git commit -m "feat(tz-bot): клавиатуры дерева и разметка отчёта"
```

---

### Task 6: Клиент сервера демо

**Files:**
- Create: `tz-demo/tools/bot/demo.mjs`
- Test: `tz-demo/tools/test/bot-demo.test.mjs`

**Interfaces:**
- Consumes: `createDemoServer` из `tz-demo/tools/serve.mjs`, `startFakeNw`, `AGENT`, `REPORT_PATH` из `tz-demo/tools/test/fake-nw.mjs`.
- Produces:
  - `createDemo({ baseUrl: string }): { agentTasks, typicalTask, agentSettings, createJob, jobs, report }`
  - `agentTasks(): Promise<{ version: string, limits: object, common: string, tasks: Record<string, { text: string, typical: boolean }> }>`
  - `typicalTask(recordId: string): Promise<{ text: string }>`
  - `agentSettings(): Promise<{ agentId: string }>`
  - `createJob({ recordId, agentId, task, quarter, house }): Promise<{ job: object }>`
  - `jobs(): Promise<Array<object>>`
  - `report(path: string): Promise<{ bytes: Uint8Array, name: string }>`

- [ ] **Step 1: Написать падающий тест**

Создать `tz-demo/tools/test/bot-demo.test.mjs`:

```js
// Клиент сервера демо: задачи, настройка агента, задание проверки, список заданий и файл отчёта.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoServer } from '../serve.mjs';
import { AGENT, REPORT_PATH, startFakeNw } from './fake-nw.mjs';
import { createDemo } from '../bot/demo.mjs';

const RECORDS = [{ id: 'ТЗ5-0001', short: 'Первая запись', cls: 'C', domain: 'Общие' }];

async function startDemo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-demo-'));
  const settingsPath = join(dir, 'agent-settings.json');
  writeFileSync(settingsPath, JSON.stringify({ agentId: AGENT }));
  const nw = await startFakeNw(t);
  const server = createDemoServer({
    nwUrl: nw.base, settingsPath, records: RECORDS, jobPollMs: 20, jobTimeoutMs: 5000,
  });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => {
    server.close(() => {
      rmSync(dir, { recursive: true, force: true });
      resolvePromise();
    });
  }));
  return createDemo({ baseUrl: `http://127.0.0.1:${server.address().port}` });
}

test('задачи: общая инструкция и тексты задач', async (t) => {
  const demo = await startDemo(t);
  const tasks = await demo.agentTasks();
  assert.equal(typeof tasks.common, 'string');
  assert.equal(typeof tasks.tasks, 'object');
});

test('настройка агента: идентификатор из файла', async (t) => {
  const demo = await startDemo(t);
  assert.equal((await demo.agentSettings()).agentId, AGENT);
});

test('задание: создаётся и доходит до готового', async (t) => {
  const demo = await startDemo(t);
  const created = await demo.createJob({ recordId: 'ТЗ5-0001', agentId: AGENT, task: 'Задача: ТЗ5-0001', quarter: 'Квартал 7', house: '7.3' });
  assert.equal(created.job.recordId, 'ТЗ5-0001');
  const deadline = Date.now() + 10000;
  let job = created.job;
  while (job.phase !== 'done' && job.phase !== 'failed' && Date.now() < deadline) {
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
    const jobs = await demo.jobs();
    job = jobs.find((item) => item.id === created.job.id) ?? job;
  }
  assert.equal(job.phase, 'done');
  assert.equal(job.reportPath, REPORT_PATH);
});

test('отчёт: файл приходит байтами', async (t) => {
  const demo = await startDemo(t);
  const report = await demo.report(REPORT_PATH);
  assert.ok(report.bytes.length > 0);
  assert.match(report.name, /\.pdf$/);
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node --test "tz-demo/tools/test/bot-demo.test.mjs"`
Expected: FAIL — `Cannot find module '.../tz-demo/tools/bot/demo.mjs'`.

- [ ] **Step 3: Написать модуль**

Создать `tz-demo/tools/bot/demo.mjs`:

```js
// Клиент сервера демо: задачи агента, настройка агента, задания проверки и файл отчёта.
// Модуль обращается к HTTP-контракту демо; Telegram здесь не знают.
export const createDemo = ({ baseUrl }) => {
  const json = async (path, init) => {
    const response = await fetch(new URL(path, baseUrl), init);
    const payload = await response.json().catch(() => undefined);
    if (!response.ok) {
      const error = new Error(typeof payload?.error === 'string' ? payload.error : `демо ответил ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return payload;
  };

  return {
    async agentTasks() {
      return json('/api/agent-tasks');
    },
    async typicalTask(recordId) {
      return json(`/api/agent-tasks/typical/${encodeURIComponent(recordId)}`);
    },
    async agentSettings() {
      return json('/api/agent-settings');
    },
    async createJob({ recordId, agentId, task, quarter, house }) {
      return json('/api/nw/jobs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recordId, agentId, task, quarter, house }),
      });
    },
    async jobs() {
      const payload = await json('/api/nw/jobs');
      return Array.isArray(payload?.jobs) ? payload.jobs : [];
    },
    async report(path) {
      const response = await fetch(new URL(`/api/nw/report?path=${encodeURIComponent(path)}&download=1`, baseUrl));
      if (!response.ok) throw new Error(`демо не отдал отчёт ${path}: HTTP ${response.status}`);
      return { bytes: new Uint8Array(await response.arrayBuffer()), name: path.split('/').at(-1) ?? 'отчёт.pdf' };
    },
  };
};
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `node --test "tz-demo/tools/test/bot-demo.test.mjs"`
Expected: PASS — 4 теста.

- [ ] **Step 5: Закоммитить**

```bash
git add tz-demo/tools/bot/demo.mjs tz-demo/tools/test/bot-demo.test.mjs
git commit -m "feat(tz-bot): клиент сервера демо"
```

---

### Task 7: Навигация, запуск проверок и доставка результатов

**Files:**
- Create: `tz-demo/tools/bot/bot.mjs`
- Test: `tz-demo/tools/test/bot-run.test.mjs`

**Interfaces:**
- Consumes: `createTelegram` (Task 4), `createDemo` (Task 6), `loadTree`/`loadHouses`/`findRecord` (Task 1), `buildPrompt`/`PROMPT_LIMIT` (Task 2), `createSessions` (Task 3), клавиатуры (Task 5), `reportHtml`/`summaryHtml`/`escapeHtml` (Task 5).
- Produces:
  - `createBot({ telegram, demo, tree, houses, sessions, agentId, allowedChats }): { handleUpdate(update: object): Promise<void>, jobs(): Promise<void> }`
  - `parseCallback(data: string): { command: string, args: string[] }`

**Notes:**
- Сбой доставки снимает задание и попадает в сводку строкой «результат не доставлен»; сводка длиннее 4000 знаков уходит несколькими сообщениями по границам строк.
- Недоступный сервер демо отклоняет запуск сообщением в чат, а не молчанием: пользователь должен узнать, почему проверка не началась.
- Вердикт сводки — первая строка ответа не длиннее 300 знаков; строка сводки длиннее 4000 знаков режется на куски, чтобы сообщение не превысило предел Telegram.

- [ ] **Step 1: Написать падающий тест**

Создать `tz-demo/tools/test/bot-run.test.mjs`:

```js
// Бот: меню, отметка проверок, запуск и доставка отчёта с PDF; чат вне белого списка получает отказ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoServer } from '../serve.mjs';
import { AGENT, startFakeNw } from './fake-nw.mjs';
import { createDemo } from '../bot/demo.mjs';
import { createBot } from '../bot/bot.mjs';
import { createSessions } from '../bot/session.mjs';

const TREE = {
  revision: 5,
  parts: [{
    id: 'R1',
    name: 'Раздел 1 «Общие данные»',
    short: 'Раздел 1',
    sections: [{ key: 'R1|1.1', title: 'Основания', records: [{ id: 'ТЗ5-0001', short: 'Первая запись', part: 'R1', section: '1.1', page: 6, domain: 'Общие', cls: 'C', rule: 'правило', quote: 'цитата' }] }],
  }],
};

const HOUSES = [{ quarter: 'Квартал 7', houses: [{ name: '7.3', sections: [] }] }];

const telegramDouble = () => {
  const sent = [];
  return {
    sent,
    getUpdates: async () => [],
    sendMessage: async ({ chatId, text }) => { sent.push({ kind: 'message', chatId, text }); return {}; },
    sendDocument: async ({ chatId, bytes, fileName, caption }) => { sent.push({ kind: 'document', chatId, fileName, caption, size: bytes.length }); return {}; },
    answerCallbackQuery: async () => ({}),
  };
};

// Свободный порт: сервер слушает и сразу закрывается — адрес заведомо недоступен.
const closedPort = async () => {
  const probe = createServer();
  await new Promise((resolvePromise) => probe.listen(0, '127.0.0.1', resolvePromise));
  const { port } = probe.address();
  await new Promise((resolvePromise) => probe.close(resolvePromise));
  return port;
};

async function startBot(t, { allowedChats = ['42'], demoBaseUrl } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-run-'));
  const nw = await startFakeNw(t);
  const server = createDemoServer({
    nwUrl: nw.base, records: [{ id: 'ТЗ5-0001', short: 'Первая запись', cls: 'C', domain: 'Общие' }], jobPollMs: 20, jobTimeoutMs: 5000,
  });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => {
    server.close(() => {
      rmSync(dir, { recursive: true, force: true });
      resolvePromise();
    });
  }));
  const telegram = telegramDouble();
  const bot = createBot({
    telegram,
    demo: createDemo({ baseUrl: demoBaseUrl ?? `http://127.0.0.1:${server.address().port}` }),
    tree: TREE,
    houses: HOUSES,
    sessions: createSessions({ path: join(dir, 'state.json') }),
    agentId: AGENT,
    allowedChats,
  });
  return { bot, telegram, nw };
}

const press = (bot, data, chatId = 42) => bot.handleUpdate({
  update_id: 1,
  callback_query: { id: 'cb', data, message: { chat: { id: chatId } } },
});

test('меню: /start присылает кнопки дома и проверок', async (t) => {
  const { bot, telegram } = await startBot(t);
  await bot.handleUpdate({ update_id: 1, message: { chat: { id: 42 }, text: '/start' } });
  assert.deepEqual(telegram.sent.map((item) => item.text), ['🏠 Дом\n📋 Проверки']);
});

test('чат вне белого списка: отказ с идентификатором чата', async (t) => {
  const { bot, telegram } = await startBot(t);
  await bot.handleUpdate({ update_id: 2, message: { chat: { id: 77 }, text: '/start' } });
  assert.equal(telegram.sent.length, 1);
  assert.match(telegram.sent[0].text, /77/);
});

test('дом: выбор дома сохраняется в состоянии чата', async (t) => {
  const { bot, telegram } = await startBot(t);
  await press(bot, 'h:Квартал 7|7.3');
  assert.ok(telegram.sent.length >= 1);
});

test('запуск: отмеченная проверка получает отчёт и PDF', async (t) => {
  const { bot, telegram } = await startBot(t);
  await press(bot, 'h:Квартал 7|7.3');
  await press(bot, 'm:ТЗ5-0001|0|R1|1.1');
  await press(bot, 'run');
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline && !telegram.sent.some((item) => item.kind === 'document')) {
    await bot.jobs();
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
  }
  assert.ok(telegram.sent.some((item) => item.kind === 'document'), 'PDF не отправлен');
  assert.ok(telegram.sent.some((item) => item.kind === 'document' && item.caption.includes('ТЗ5-0001')));
});

test('сбой доставки: задание снимается, сводка приходит с пометкой', async (t) => {
  const { bot, telegram } = await startBot(t);
  telegram.sendDocument = async () => { throw new Error('Telegram: документ не принят'); };
  await press(bot, 'h:Квартал 7|7.3');
  await press(bot, 'm:ТЗ5-0001|0|R1|1.1');
  await press(bot, 'run');
  const deadline = Date.now() + 10000;
  const summary = () => telegram.sent.find((item) => item.kind === 'message' && item.text.startsWith('Сводка'));
  while (Date.now() < deadline && !summary()) {
    await bot.jobs();
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
  }
  assert.ok(summary(), 'сводка не пришла');
  assert.match(summary().text, /результат не доставлен/);
});

test('длинный ответ: все сообщения не длиннее 4096, сводка — 4000', async (t) => {
  const { bot, telegram, nw } = await startBot(t);
  nw.state.runResult = { answer: 'а'.repeat(4090) };
  await press(bot, 'h:Квартал 7|7.3');
  await press(bot, 'm:ТЗ5-0001|0|R1|1.1');
  await press(bot, 'run');
  const deadline = Date.now() + 10000;
  const report = () => telegram.sent.find((item) => item.kind === 'message' && item.text.startsWith('ТЗ5-0001'));
  const summary = () => telegram.sent.find((item) => item.kind === 'message' && item.text.startsWith('Сводка'));
  while (Date.now() < deadline && !(report() && summary())) {
    await bot.jobs();
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
  }
  const message = report();
  assert.ok(message, 'отчёт не пришёл');
  assert.ok(message.text.length <= 4096, `длина ${message.text.length}`);
  assert.match(message.text, /…$/);
  const digest = summary();
  assert.ok(digest, 'сводка не пришла');
  assert.ok(digest.text.length <= 4000, `сводка ${digest.text.length}`);
  for (const item of telegram.sent.filter((entry) => entry.kind === 'message')) {
    assert.ok(item.text.length <= 4096, `сообщение ${item.text.length}`);
  }
});

test('демо недоступен: запуск отвечает отказом в чат', async (t) => {
  const port = await closedPort();
  const { bot, telegram } = await startBot(t, { demoBaseUrl: `http://127.0.0.1:${port}` });
  await press(bot, 'h:Квартал 7|7.3');
  await press(bot, 'm:ТЗ5-0001|0|R1|1.1');
  await press(bot, 'run');
  assert.ok(telegram.sent.some((item) => item.kind === 'message' && /недоступен/.test(item.text)), 'нет отказа');
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node --test "tz-demo/tools/test/bot-run.test.mjs"`
Expected: FAIL — `Cannot find module '.../tz-demo/tools/bot/bot.mjs'`.

- [ ] **Step 3: Написать модуль бота**

Создать `tz-demo/tools/bot/bot.mjs`:

```js
// Telegram-бот «Проверки NW»: меню, дерево требований ТЗ с отметками, запуск проверок и доставка результатов.
// Модуль связывает клиентов Telegram и демо; расчёт проверки лежит в tree.mjs, prompt.mjs и demo.mjs.
import { findRecord } from './tree.mjs';
import { PROMPT_LIMIT, buildPrompt } from './prompt.mjs';
import {
  homeKeyboard, housesKeyboard, partsKeyboard, recordsKeyboard, sectionsKeyboard,
} from './keyboard.mjs';
import { reportHtml, summaryHtml } from './format.mjs';

/**
 * Разбор адреса кнопки: команда до «:», аргументы через «|».
 * @param {string} data значение `callback_data`.
 * @returns {{command: string, args: string[]}} команда и аргументы.
 */
export const parseCallback = (data) => {
  const [head, ...args] = String(data ?? '').split('|');
  const at = head.indexOf(':');
  if (at < 0) return { command: head, args };
  return { command: head.slice(0, at), args: [head.slice(at + 1), ...args] };
};

/** Предел вердикта сводки в знаках. */
const VERDICT_LIMIT = 300;

/**
 * Вердикт из ответа агента: первая строка, усечённая до предела вердикта.
 * @param {string} answer ответ агента.
 * @returns {string} вердикт или «не проверено».
 */
const verdictOf = (answer) => {
  const first = String(answer ?? '').trim().split('\n')[0] ?? '';
  if (!first) return 'не проверено';
  const chars = Array.from(first);
  return chars.length > VERDICT_LIMIT ? `${chars.slice(0, VERDICT_LIMIT - 1).join('')}…` : first;
};

/** Предел текста одного сообщения при разбиении сводки. */
const CHUNK_LIMIT = 4000;

/**
 * Разбить текст на части не длиннее предела; строка длиннее предела режется на куски.
 * @param {string} text исходный текст.
 * @returns {string[]} части сообщения.
 */
const chunksOf = (text) => {
  const chunks = [];
  let current = '';
  const flush = () => {
    if (!current) return;
    chunks.push(current);
    current = '';
  };
  for (const line of String(text).split('\n')) {
    let rest = line;
    while (rest.length > CHUNK_LIMIT) {
      flush();
      chunks.push(rest.slice(0, CHUNK_LIMIT));
      rest = rest.slice(CHUNK_LIMIT);
    }
    if (current && current.length + 1 + rest.length > CHUNK_LIMIT) flush();
    current = current ? `${current}\n${rest}` : rest;
  }
  flush();
  return chunks;
};

/**
 * Бот: состояние чатов, навигация по дереву, запуск проверок и доставка результатов.
 * @param {object} options клиенты, дерево, дома, состояние, агент и белый список чатов.
 * @returns {object} обработчики апдейтов и опрос заданий.
 */
export const createBot = ({ telegram, demo, tree, houses, sessions, agentId, allowedChats }) => {
  const active = new Map();
  const rows = new Map();
  const allowed = new Set(allowedChats.map(String));

  const chatOf = (update) => update.message?.chat?.id ?? update.callback_query?.message?.chat?.id;
  const sectionOf = (key) => {
    const [partId] = String(key).split('|');
    const part = tree.parts.find((item) => item.id === partId);
    return part?.sections.find((item) => item.key === key);
  };
  const houseOf = (name) => houses.flatMap((quarter) => quarter.houses).find((item) => item.name === name);

  const reply = async (chatId, text, replyMarkup, parseMode) => {
    await telegram.sendMessage({
      chatId,
      text,
      ...(replyMarkup ? { replyMarkup } : {}),
      ...(parseMode ? { parseMode } : {}),
    });
  };

  const showHome = async (chatId) => {
    await reply(chatId, '🏠 Дом\n📋 Проверки', homeKeyboard());
  };

  const showHouses = async (chatId) => {
    await reply(chatId, 'Выберите дом', housesKeyboard(houses));
  };

  const showParts = async (chatId) => {
    await reply(chatId, 'Выберите раздел ТЗ', partsKeyboard(tree.parts));
  };

  const showSections = async (chatId, partId, page) => {
    const part = tree.parts.find((item) => item.id === partId);
    if (!part) return;
    await reply(chatId, `${part.short} · ${part.name}`, sectionsKeyboard(part, Number(page ?? 0)));
  };

  const showRecords = async (chatId, key, page) => {
    const section = sectionOf(key);
    if (!section) return;
    const session = sessions.get(chatId);
    await reply(chatId, `${section.title} · ${section.records.length} проверок`, recordsKeyboard(section, session.marked, Number(page ?? 0)));
  };

  const toggle = async (chatId, recordId, page, key) => {
    const session = sessions.get(chatId);
    const marked = session.marked.includes(recordId)
      ? session.marked.filter((item) => item !== recordId)
      : [...session.marked, recordId];
    sessions.patch(chatId, { marked });
    await showRecords(chatId, key, page);
  };

  const start = async (chatId) => {
    const session = sessions.get(chatId);
    if (!session.marked.length) {
      await reply(chatId, 'Отметьте хотя бы одну проверку.');
      return;
    }
    const house = houseOf(session.house);
    if (!house) {
      await reply(chatId, 'Сначала выберите дом.');
      return;
    }
    let tasks;
    try {
      tasks = await demo.agentTasks();
    } catch (error) {
      await reply(chatId, `Сервер демо недоступен — проверка не запущена: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    const batch = [...session.marked];
    rows.set(chatId, []);
    for (const recordId of batch) {
      const record = findRecord(tree, recordId);
      const part = tree.parts.find((item) => item.id === record?.part);
      if (!record || !part) continue;
      const text = tasks.tasks[recordId]?.text ?? (await demo.typicalTask(recordId)).text;
      const prompt = buildPrompt({ record, part, taskText: text, common: tasks.common, quarter: session.quarter, house });
      if (prompt.length > PROMPT_LIMIT) {
        await reply(chatId, `${recordId}: текст задачи длиннее ${PROMPT_LIMIT} знаков — проверка не запущена.`);
        continue;
      }
      try {
        const created = await demo.createJob({ recordId, agentId, task: prompt, quarter: session.quarter, house: session.house });
        active.set(created.job.id, { chatId, recordId });
      } catch (error) {
        await reply(chatId, `${recordId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    await reply(chatId, `Проверка запущена: ${batch.length} записей.`);
    sessions.patch(chatId, { marked: [] });
  };

  const deliver = async (tracked, job) => {
    const record = findRecord(tree, tracked.recordId);
    const session = sessions.get(tracked.chatId);
    const id = record?.id ?? tracked.recordId;
    await reply(tracked.chatId, reportHtml(`${id}\n${job.answer}`), undefined, 'HTML');
    if (!job.reportPath) {
      await reply(tracked.chatId, 'Отчёт не опубликован');
      return;
    }
    const report = await demo.report(job.reportPath);
    await telegram.sendDocument({
      chatId: tracked.chatId,
      bytes: report.bytes,
      fileName: report.name,
      caption: `${record?.id ?? tracked.recordId} · ${session.quarter} · дом ${session.house}`,
    });
  };

  const notify = async (chatId, text, parseMode) => {
    try {
      await reply(chatId, text, undefined, parseMode);
    } catch (error) {
      process.stderr.write(`Бот: сообщение в ${chatId} не отправлено: ${error instanceof Error ? error.message : String(error)}\n`);
    }
  };

  const jobs = async () => {
    if (!active.size) return;
    const list = await demo.jobs();
    for (const job of list) {
      const tracked = active.get(job.id);
      if (!tracked) continue;
      if (job.phase === 'done') {
        try {
          await deliver(tracked, job);
          rows.get(tracked.chatId)?.push({ id: tracked.recordId, verdict: verdictOf(job.answer), report: Boolean(job.reportPath) });
        } catch (error) {
          await notify(tracked.chatId, `${tracked.recordId}: результат не доставлен — ${error instanceof Error ? error.message : String(error)}`);
          rows.get(tracked.chatId)?.push({ id: tracked.recordId, verdict: 'результат не доставлен', report: false });
        }
        active.delete(job.id);
      } else if (job.phase === 'failed') {
        await notify(tracked.chatId, `${tracked.recordId}: ${job.error}`);
        active.delete(job.id);
        rows.get(tracked.chatId)?.push({ id: tracked.recordId, verdict: 'ошибка', report: false });
      }
    }
    const busy = new Set([...active.values()].map((tracked) => tracked.chatId));
    for (const [chatId, list2] of rows) {
      if (busy.has(chatId) || !list2.length) continue;
      for (const chunk of chunksOf(`Сводка по проверкам\n${summaryHtml(list2)}`)) {
        await notify(chatId, chunk, 'HTML');
      }
      rows.delete(chatId);
    }
  };

  const handleUpdate = async (update) => {
    const chatId = chatOf(update);
    if (chatId === undefined) return;
    if (!allowed.has(String(chatId))) {
      await reply(chatId, `Этот чат не в списке доступа. Ваш идентификатор: ${chatId}. Добавьте его в TELEGRAM_ALLOWED_CHATS.`);
      return;
    }
    if (update.message) {
      const text = String(update.message.text ?? '').trim();
      if (text === '/start' || text === '/menu') await showHome(chatId);
      else if (text === '/house') await showHouses(chatId);
      else if (text === '/checks') await showParts(chatId);
      else await reply(chatId, 'Не понимаю команду. Выберите пункт меню.');
      return;
    }
    if (update.callback_query) {
      await telegram.answerCallbackQuery({ id: update.callback_query.id });
      const { command, args } = parseCallback(update.callback_query.data);
      if (command === 'house') await showHouses(chatId);
      else if (command === 'checks') await showParts(chatId);
      else if (command === 'h') {
        sessions.patch(chatId, { quarter: args[0] ?? '', house: args[1] ?? '' });
        await showHome(chatId);
      } else if (command === 'l') await showSections(chatId, args[0], Number(args[1] ?? 0));
      else if (command === 's') await showRecords(chatId, `${args[0]}|${args[1]}`, Number(args[2] ?? 0));
      else if (command === 'm') await toggle(chatId, args[0], Number(args[1] ?? 0), `${args[2]}|${args[3]}`);
      else if (command === 'run') await start(chatId);
      else if (command === 'clear') {
        sessions.patch(chatId, { marked: [] });
        await showParts(chatId);
      } else if (command === 'menu') await showHome(chatId);
    }
  };

  return { handleUpdate, jobs };
};
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `node --test "tz-demo/tools/test/bot-run.test.mjs"`
Expected: PASS — 7 тестов.

- [ ] **Step 5: Закоммитить**

```bash
git add tz-demo/tools/bot/bot.mjs tz-demo/tools/test/bot-run.test.mjs
git commit -m "feat(tz-bot): навигация, запуск проверок и доставка результатов"
```

---

### Task 8: Собственный сервер демо и точка входа

**Files:**
- Create: `tz-demo/tools/bot/demo-server.mjs`
- Create: `tz-demo/tools/bot/demo-process.mjs`
- Create: `tz-demo/tools/bot/main.mjs`
- Create: `tz-demo/tools/bot/run.mjs`
- Test: `tz-demo/tools/test/bot-process.test.mjs`

**Interfaces:**
- Produces:
  - `startDemoServer({ port: number, nwUrl: string, script: string }): Promise<{ baseUrl: string, stop(): Promise<void> }>` — поднимает `node <script>` с `PORT` и `TZ_DEMO_NW_URL` в окружении и ждёт готовности.
  - `main({ env: Record<string, string | undefined> }): Promise<void>` — читает окружение, поднимает сервер демо, опрашивает Telegram.

**Notes:**
- Сервер демо бота запускается не файлом `serve.mjs` как программой, а отдельным входом `demo-server.mjs`: при запуске как программой `serve.mjs` снимает файл `tz-demo/data/restart.flag`, которым интерактивное демо помечает перезапуск, — этого вмешательства бот не делает.
- Маршрут `POST /api/restart` на сервере бота пишет собственный временный файл и не завершает процесс: иначе кнопка перезапуска на странице бота трогала бы флаг интерактивного демо и убивала сервер бота без надзорника.
- Если после старта сервера сборка бота падает (нет файлов дерева, демо не ответил), сервер останавливается до выхода: иначе дочерний процесс держит порт 8767 и следующий запуск упирается в занятый порт.
- `TZ_BOT_DEMO_PORT` и `PORT` проверяются как номер порта; пустое или нечисловое значение — отказ, а не случайный порт.

- [ ] **Step 1: Написать падающий тест**

Создать `tz-demo/tools/test/bot-process.test.mjs`:

```js
// Собственный сервер демо бота: запуск дочерним процессом, готовность, остановка.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { startDemoServer } from '../bot/demo-process.mjs';

const SCRIPT = resolve(import.meta.dirname, '..', 'bot', 'demo-server.mjs');

/** Свободный порт: сервер слушает и сразу закрывается. */
const freePort = async () => {
  const probe = createServer();
  await new Promise((resolvePromise) => probe.listen(0, '127.0.0.1', resolvePromise));
  const { port } = probe.address();
  await new Promise((resolvePromise) => probe.close(resolvePromise));
  return port;
};

test('сервер демо поднимается на свободном порту и отвечает', async (t) => {
  const port = await freePort();
  const server = await startDemoServer({ port, nwUrl: 'http://127.0.0.1:9', script: SCRIPT });
  t.after(() => server.stop());
  const response = await fetch(new URL('/api/agent-settings', server.baseUrl));
  assert.equal(response.status, 200);
});

test('порт занят — ошибка с номером порта', async (t) => {
  const port = await freePort();
  const first = await startDemoServer({ port, nwUrl: 'http://127.0.0.1:9', script: SCRIPT });
  t.after(() => first.stop());
  await assert.rejects(() => startDemoServer({ port, nwUrl: 'http://127.0.0.1:9', script: SCRIPT }), new RegExp(String(port)));
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node --test "tz-demo/tools/test/bot-process.test.mjs"`
Expected: FAIL — `Cannot find module '.../tz-demo/tools/bot/demo-process.mjs'`.

- [ ] **Step 3: Написать модуль**

Создать `tz-demo/tools/bot/demo-server.mjs`:

```js
// Сервер демо бота: копия сервера предпросмотра в отдельном процессе.
// Отдельный процесс нужен, чтобы состояние заданий не делилось с интерактивным демо;
// файл перезапуска интерактивного демо этот сервер не трогает: у бота свой файл и без выхода процесса.
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoServer } from '../serve.mjs';

const port = Number(process.env.PORT ?? 8767);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error(`PORT — не номер порта: ${process.env.PORT ?? ''}`);
  process.exit(1);
}
// Перезапуск страницы на сервере бота не завершает процесс: надзорника здесь нет,
// а флаг интерактивного демо трогать нельзя.
const keepRunning = () => {};
const server = createDemoServer({
  restartPath: join(tmpdir(), 'dsh-tz-bot-restart.flag'),
  onRestart: keepRunning,
});
server.on('error', (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  console.error(`Порт ${port} занят — задайте другой порт в TZ_BOT_DEMO_PORT.`);
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => console.log(`Демо бота: http://127.0.0.1:${port}/`));
```

Создать `tz-demo/tools/bot/demo-process.mjs`:

```js
// Собственный сервер демо бота: дочерний процесс, ожидание строки готовности, остановка при выходе.
// Сервер нужен отдельный, чтобы состояние заданий не делилось с интерактивным демо.
import { spawn } from 'node:child_process';

/** Предел ожидания строки готовности сервера. */
const READY_TIMEOUT_MS = 20000;

/**
 * Поднять сервер демо дочерним процессом и дождаться готовности.
 * @param {{port: number, nwUrl: string, script: string}} options порт, адрес сайта NW и путь к серверу.
 * @returns {Promise<{baseUrl: string, stop: Function}>} адрес сервера и остановка.
 */
export const startDemoServer = async ({ port, nwUrl, script }) => {
  const child = spawn(process.execPath, [script], {
    env: { ...process.env, PORT: String(port), TZ_DEMO_NW_URL: nwUrl },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  const exited = new Promise((resolvePromise) => child.once('exit', (code) => resolvePromise(code)));
  const stop = async () => {
    if (child.exitCode !== null) return;
    child.kill();
    await exited;
  };
  let diagnostics = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { diagnostics += chunk; });
  const ready = await new Promise((resolvePromise) => {
    const timer = setTimeout(() => resolvePromise(`Сервер демо не поднялся на порту ${port} за ${READY_TIMEOUT_MS / 1000} с`), READY_TIMEOUT_MS);
    const settle = (failure) => { clearTimeout(timer); resolvePromise(failure); };
    let stdout = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (stdout.includes(`Демо бота: ${baseUrl}/`)) settle(undefined);
    });
    child.once('exit', (code) => {
      const details = diagnostics.trim();
      settle(`Сервер демо на порту ${port} завершился с кодом ${code}${details ? `: ${details}` : ''}`);
    });
  });
  if (ready !== undefined) {
    await stop();
    throw new Error(ready);
  }
  return { baseUrl, stop };
};
```

- [ ] **Step 4: Написать точку входа**

Создать `tz-demo/tools/bot/main.mjs`:

```js
// Точка входа бота: окружение, сервер демо, опрос Telegram и раздача заданий.
import { resolve } from 'node:path';
import { createBot } from './bot.mjs';
import { createDemo } from './demo.mjs';
import { startDemoServer } from './demo-process.mjs';
import { createSessions } from './session.mjs';
import { createTelegram } from './telegram.mjs';
import { currentRevision, loadHouses, loadTree } from './tree.mjs';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');

/**
 * Точка входа бота.
 * @param {{env: Record<string, string | undefined>}} options окружение процесса.
 * @returns {Promise<void>} выполняется, пока бот работает.
 */
export const main = async ({ env }) => {
  const token = env.TELEGRAM_BOT_TOKEN ?? '';
  const allowed = (env.TELEGRAM_ALLOWED_CHATS ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  if (!token) throw new Error('Нет TELEGRAM_BOT_TOKEN — бот не запускается');
  if (!allowed.length) throw new Error('Пуст TELEGRAM_ALLOWED_CHATS — бот не запускается: без белого списка он открыт любому');
  const port = Number(env.TZ_BOT_DEMO_PORT ?? 8767);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`TZ_BOT_DEMO_PORT — не номер порта: ${env.TZ_BOT_DEMO_PORT ?? ''}`);
  }
  const nwUrl = env.TZ_DEMO_NW_URL ?? 'http://127.0.0.1:3081';
  const dataDir = resolve(ROOT, env.TZ_DEMO_DATA_DIR ?? 'tz-demo/data');
  const revision = Number(env.TZ_DEMO_REVISION ?? currentRevision(dataDir));

  let agentsUrl;
  try {
    agentsUrl = new URL('/plugins/checks/api/agents', nwUrl);
  } catch (error) {
    throw new Error(`TZ_DEMO_NW_URL — не адрес сайта: ${nwUrl} (${error instanceof Error ? error.message : String(error)})`);
  }
  const site = await fetch(agentsUrl).catch(() => null);
  if (!site) throw new Error(`Сайт NW недоступен по адресу ${nwUrl} — запустите его и повторите`);

  const server = await startDemoServer({ port, nwUrl, script: resolve(ROOT, 'tz-demo/tools/bot/demo-server.mjs') });
  const baseUrl = env.TZ_DEMO_BASE_URL ?? server.baseUrl;
  let telegram;
  let bot;
  try {
    telegram = createTelegram({ token });
    const demo = createDemo({ baseUrl });
    bot = createBot({
      telegram,
      demo,
      tree: loadTree({ dataDir, revision }),
      houses: loadHouses(dataDir),
      sessions: createSessions({ path: resolve(ROOT, env.TZ_BOT_STATE_PATH ?? '.bot-state.json') }),
      agentId: env.TZ_DEMO_AGENT_ID ?? (await demo.agentSettings()).agentId,
      allowedChats: allowed,
    });
  } catch (error) {
    await server.stop();
    throw error;
  }

  const stop = () => { void server.stop().then(() => process.exit(0)); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  let offset = 0;
  for (;;) {
    try {
      const updates = await telegram.getUpdates({ offset, timeout: 25 });
      for (const update of updates) {
        offset = update.update_id + 1;
        await bot.handleUpdate(update);
      }
      await bot.jobs();
    } catch (error) {
      process.stderr.write(`Бот: ${error instanceof Error ? error.message : String(error)}\n`);
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 2000));
    }
  }
};
```

Создать `tz-demo/tools/bot/run.mjs`:

```js
// Запуск бота из командной строки: окружение процесса и точка входа.
import { main } from './main.mjs';

await main({ env: process.env });
```

- [ ] **Step 5: Запустить тест и убедиться, что он проходит**

Run: `node --test "tz-demo/tools/test/bot-process.test.mjs"`
Expected: PASS — 2 теста.

- [ ] **Step 6: Закоммитить**

```bash
git add tz-demo/tools/bot/demo-server.mjs tz-demo/tools/bot/demo-process.mjs tz-demo/tools/bot/main.mjs tz-demo/tools/bot/run.mjs tz-demo/tools/test/bot-process.test.mjs
git commit -m "feat(tz-bot): собственный сервер демо и точка входа"
```

---

### Task 9: Запуск бота, документация и приём

**Files:**
- Create: `TZ-bot.bat`
- Create: `tz-demo/tools/bot/README.md`
- Modify: `.gitignore` — добавить `.bot-state.json`

- [ ] **Step 1: Создать запуск**

Создать `TZ-bot.bat` в корне репозитория:

```bat
@echo off
chcp 65001 >nul
title NW checks bot (окно не закрывать)
rem Telegram-бот «Проверки NW»: поднимает собственный сервер демо на порту 8767 и опрашивает Telegram.
rem Токен бота и белый список чатов читаются из .env.north-waterfront рядом с батником.
rem Остановка — закрыть это окно или Ctrl+C. Сайт NW на 3081 и демо на 8765/8766 не трогаются.
cd /d "%~dp0"
if not defined TZ_BOT_DEMO_PORT set "TZ_BOT_DEMO_PORT=8767"
if not defined TZ_DEMO_NW_URL set "TZ_DEMO_NW_URL=http://127.0.0.1:3081"
if not defined TZ_DEMO_DATA_DIR set "TZ_DEMO_DATA_DIR=%~dp0tz-demo\data"
rem Токен и белый список берём из файла окружения рядом с батником.
if not defined TELEGRAM_BOT_TOKEN if exist "%~dp0.env.north-waterfront" (
  for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "TELEGRAM_BOT_TOKEN=" "%~dp0.env.north-waterfront"`) do set "TELEGRAM_BOT_TOKEN=%%B"
)
if not defined TELEGRAM_ALLOWED_CHATS if exist "%~dp0.env.north-waterfront" (
  for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "TELEGRAM_ALLOWED_CHATS=" "%~dp0.env.north-waterfront"`) do set "TELEGRAM_ALLOWED_CHATS=%%B"
)
if not defined TELEGRAM_BOT_TOKEN (
  echo Не найден TELEGRAM_BOT_TOKEN в .env.north-waterfront — задайте переменную и повторите.
  pause
  exit /b 1
)
if not defined TELEGRAM_ALLOWED_CHATS (
  echo Не найден TELEGRAM_ALLOWED_CHATS в .env.north-waterfront — задайте переменную и повторите.
  pause
  exit /b 1
)
node tz-demo\tools\bot\run.mjs
if errorlevel 1 (
  echo Бот остановлен.
  pause
)
```

- [ ] **Step 2: Исключить состояние чатов из git**

В `.gitignore` добавить строку `.bot-state.json`.

- [ ] **Step 3: Описать бота**

Создать `tz-demo/tools/bot/README.md`:

```markdown
# Telegram-бот «Проверки NW»

Бот ведёт по дереву требований ТЗ с отметкой проверок, запускает выбранное настоящим агентом сайта NW и присылает в чат краткий отчёт и PDF-доказательство.

## Запуск

`TZ-bot.bat` в корне репозитория поднимает бота: он поднимает собственный сервер демо на порту 8767, ждёт готовности и опрашивает Telegram. Сайт NW должен быть запущен на `127.0.0.1:3081`.

Путь пользователя: меню → дом → часть → раздел → отметка проверок → «Запустить» → краткий отчёт и PDF-доказательство → сводка по набору.

## Переменные окружения

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | — | Токен бота; без него бот не запускается. |
| `TELEGRAM_ALLOWED_CHATS` | — | Белый список чатов через запятую; без него бот не запускается. |
| `TZ_BOT_DEMO_PORT` | `8767` | Порт собственного сервера демо. |
| `TZ_DEMO_NW_URL` | `http://127.0.0.1:3081` | Адрес сайта NW. |
| `TZ_DEMO_DATA_DIR` | `tz-demo/data` | Папка данных демо: дерево требований и список домов. |
| `TZ_DEMO_AGENT_ID` | — | Агент проверок; по умолчанию — из `GET /api/agent-settings`. |
| `TZ_DEMO_REVISION` | — | Номер ревизии ТЗ; по умолчанию — текущая. |
| `TZ_BOT_STATE_PATH` | `.bot-state.json` | Файл состояния чатов. |

Состояние чатов лежит в `.bot-state.json` в корне репозитория — вне `tz-demo/`, которую сервер демо раздаёт по HTTP.

## Модули

| Модуль | Назначение |
|---|---|
| `tree.mjs` | Дерево требований ТЗ и список домов из файлов данных демо. |
| `prompt.mjs` | Текст задачи агенту. |
| `session.mjs` | Состояние чатов. |
| `telegram.mjs` | Клиент Bot API. |
| `keyboard.mjs` | Клавиатуры дерева. |
| `format.mjs` | Разметка отчёта и сводки. |
| `demo.mjs` | Клиент сервера демо. |
| `demo-server.mjs` | Вход в собственный сервер демо. |
| `demo-process.mjs` | Собственный сервер демо. |
| `bot.mjs` | Навигация, запуск проверок, доставка результатов. |
| `main.mjs` | Точка входа. |

Тесты: `node --test "tz-demo/tools/test/bot-*.test.mjs"`.
```

- [ ] **Step 4: Прогнать все тесты бота**

Run: `node --test "tz-demo/tools/test/bot-*.test.mjs"`
Expected: PASS — все тесты бота зелёные.

- [ ] **Step 5: Принять на живом токене**

Run (в отдельном окне): `TZ-bot.bat`
Expected: порт 8767 слушает; ошибок в консоли нет.

В Telegram открыть `@NW_devbim_bot` и отправить `/start`.
Expected: меню «🏠 Дом / 📋 Проверки».

Отправить `/start` с чата вне белого списка.
Expected: отказ с идентификатором чата.

Выбрать дом 7.3 → часть → раздел → отметить проверку → «▶️ Запустить (1)».
Expected: сообщение «Проверка запущена: 1 записей.», затем краткий отчёт и PDF-документ, затем сводка.

- [ ] **Step 6: Закоммитить**

```bash
git add TZ-bot.bat tz-demo/tools/bot/README.md .gitignore
git commit -m "feat(tz-bot): запуск бота и документация"
```

---

## Проверка плана по спецификации

| Требование спецификации | Задача |
|---|---|
| Меню с выбором дома | 5, 7 |
| Дерево требований с чекбоксами, постраничный просмотр | 1, 5, 7 |
| Текст задачи как на странице «Проверки» | 2, 7 |
| Запуск через `POST /api/nw/jobs`, опрос `GET /api/nw/jobs` | 6, 7 |
| Отчёт текстом, PDF документом, сводка | 5, 7 |
| Собственный сервер демо на порту 8767 | 8, 9 |
| Белый список чатов, отказ с идентификатором | 7, 8 |
| Состояние чатов в `.bot-state.json` вне `tz-demo/` | 3, 9 |
| Ошибки: демо недоступен, 409, перезапуск, таймаут, длинный ответ, нет отчёта, отказ Telegram | 6, 7, 8 |
| Тесты без обращений к Telegram и сайту NW | 1–8 |

Пункты «расход прогона в сводке» и «отмена запущенной проверки» вне объёма и в плане отсутствуют.
