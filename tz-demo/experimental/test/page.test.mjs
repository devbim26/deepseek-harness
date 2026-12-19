// Страница «Проверки» экспериментального интерфейса: сводка ТЗ, дерево, выбор проверок,
// сводка выбранных, карточки, отчёт и окно задачи агенту — на данных, имитирующих живое демо.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const PAGE = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'index.html'), 'utf8');

const record = (id, section, short, extra = {}) => ({
  id, section, title: 'Требования к объемно-планировочным решениям', page: 12, domain: 'АР', cls: 'A',
  severity: 'blocking', approval: false, short, rule: 'правило', quote: `Формулировка ${id}`, configured: true, ...extra,
});
const RESULT = (id, verdict, fact, checkedAt) => ({
  id, verdict, fact, evidence: 'АР · лист 14', note: 'Примечание', jobId: `job-${id}`, checkedAt, answer: `**Вердикт: ${fact}**\n\n| ID | Лист | Статус |\n|---|---|---|\n| H-1 | 14 | NO |`, crops: [], house: '7.3',
});
const DATA = {
  revision: { n: 5, name: 'ТЗ по жилым домам', date: '06.08.2026', pages: 292 },
  defaultPart: 'R3-1',
  houses: [{ quarter: 'Квартал 7', short: '7', house: '7.3', materials: { АР: 'выпуск (100 л.)' } }],
  chapters: [{
    part: { id: 'R3-1', name: 'Глава 1. Архитектурные решения', short: 'Глава 1', topic: 'Архитектурные решения' },
    outline: {
      key: 'R3-1', num: 'Глава 1', title: 'Архитектурные решения', page: 12,
      children: [
        { key: 'R3-1|1.1', num: '1.1', title: 'Требования к объемно-планировочным решениям', page: 12, children: [
          { key: 'R3-1|1.1.1', num: '1.1.1', title: 'Нумерация секций и квартир на этаже', page: 13, children: [] },
        ] },
        { key: 'R3-1|1.2', num: '1.2', title: 'Требования к цветовым решениям', page: 13, children: [] },
      ],
    },
    counts: {
      'R3-1': { total: 488, configured: 10 },
      'R3-1|1.1': { total: 29, configured: 4 },
      'R3-1|1.1.1': { total: 2, configured: 2 },
      'R3-1|1.2': { total: 11, configured: 0 },
    },
    stats: { total: 488, configured: 10, unchecked: 478, byHouse: { '7.3': { checked: 10, pass: 0, partial: 3, fail: 4, na: 0, nd: 3, pending: 0 } } },
    records: [
      record('ТЗ5-0133', '1.1', 'Высота потолков, проёмов и балок в МОП с учётом отделки — не ниже 2,5 м', { approval: true, result: RESULT('ТЗ5-0133', 'fail', 'Потолок 2,200 м вместо 2,500 м.', '2026-12-07T08:38:05.330Z') }),
      record('ТЗ5-0140', '1.1', 'Выход на эксплуатируемую кровлю — без перепада высоты пола', { result: RESULT('ТЗ5-0140', 'nd', 'проверка не выполнена', '2026-12-17T16:13:31.444Z') }),
      record('ТЗ5-0143', '1.1.1', 'Секции пронумерованы слева направо', { result: RESULT('ТЗ5-0143', 'nd', 'квота drawing5', '2026-12-17T16:21:19.721Z') }),
      record('ТЗ5-0144', '1.1.1', 'Квартиры на этаже пронумерованы', { result: RESULT('ТЗ5-0144', 'partial', 'Ряды квартир возрастают', '2026-12-05T12:15:38.242Z') }),
      record('ТЗ5-0200', '1.2', 'Цветовые решения фасадов', { configured: false }),
    ],
  }],
};
const TASK_IDS = ['ТЗ5-0133', 'ТЗ5-0140', 'ТЗ5-0143', 'ТЗ5-0144'];
const TASKS = {
  version: 'v1', limits: { task: 2000, common: 1500, prompt: 4000 }, file: 'data/agent-tasks.md', common: 'Общая инструкция.',
  tasks: Object.fromEntries(TASK_IDS.map((id) => [id, { text: `Проверь ${id} по документации дома.`, typical: true }])),
};
const responseOf = (status, payload) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => payload,
  text: async () => (typeof payload === 'string' ? payload : JSON.stringify(payload)),
});

function openPage(t, { stored, onFetch, documents = [], data = DATA } = {}) {
  const dom = new JSDOM(PAGE, {
    url: 'http://127.0.0.1:8770/',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === 'string' ? input : input.url, 'http://127.0.0.1:8770');
        const method = (init.method ?? 'GET').toUpperCase();
        if (onFetch) {
          const custom = await onFetch(url, init, method);
          if (custom) return custom;
        }
        if (url.pathname === '/api/experiment-data') return responseOf(200, { data, documents, builtAt: 1000, backend: 'http://127.0.0.1:8766' });
        if (url.pathname === '/api/agent-tasks') return responseOf(200, TASKS);
        if (url.pathname === '/api/agent-settings') return responseOf(200, { agentId: 'custom/agent-9' });
        if (url.pathname === '/api/uploads/houses') return responseOf(200, { quarters: [{ name: 'Квартал 7', short: '7', houses: ['7.3'] }, { name: 'Квартал 3', short: '3', houses: ['3.3'] }] });
        if (url.pathname === '/api/uploads') return responseOf(200, { tree: { quarters: [] } });
        if (url.pathname === '/api/uploads/materials') return responseOf(200, { materials: { АР: 'выпуск (100 л.)' } });
        if (url.pathname === '/api/nw/analyses') return responseOf(200, { analyses: [] });
        if (url.pathname === '/api/page-state') return responseOf(200, { builtAt: 1000, lastAnalysis: null });
        if (url.pathname === '/api/nw/jobs' && method === 'GET') return responseOf(200, { jobs: [] });
        throw new TypeError(`непредвиденный запрос ${method} ${url.pathname}`);
      };
      if (window.HTMLDialogElement && !window.HTMLDialogElement.prototype.showModal) {
        window.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
        window.HTMLDialogElement.prototype.close = function close() { this.open = false; };
      }
      if (stored !== undefined) window.sessionStorage.setItem('tz-experiment-view:Квартал 7:7.3', JSON.stringify(stored));
    },
  });
  t.after(() => dom.window.close());
  return dom;
}
const settle = (ms = 40) => new Promise((resolvePromise) => { setTimeout(resolvePromise, ms); });
const cards = (document) => [...document.querySelectorAll('.check-card')].map((node) => node.dataset.record);
const click = (window, node) => node.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

test('страница показывает сводку главы, дерево и выбранные проверки 1.1', async (t) => {
  const dom = openPage(t);
  await settle();
  const { window } = dom;
  const document = window.document;
  assert.equal(window.__demoErrors, undefined, 'скрипт страницы отрабатывает без ошибок');
  assert.equal(document.getElementById('revision-label').textContent, 'Проверка проектной документации по чек-листу');
  assert.equal(document.getElementById('revision-label').title, 'Ревизия 5 от 06.08.2026');
  assert.deepEqual([...document.querySelectorAll('.page-nav a')].map((node) => node.textContent.trim()), ['Проверки', 'Итоги', 'Загрузить']);
  assert.equal(document.querySelector('.page-nav a[aria-current="page"]').textContent.trim(), 'Проверки');
  assert.equal(document.querySelector('.topbar .object-pick'), document.querySelector('.object-pick'), 'выбор объекта перенесен в шапку');
  assert.deepEqual([...document.querySelector('.topbar-main-row').children].map((node) => node.className || node.id), ['topbar-left', 'system-title', 'app-version', 'page-nav'], 'порядок основной строки шапки: левая группа, заголовок, вкладки');
  assert.deepEqual([...document.querySelector('.topbar-left').children].map((node) => node.className || node.id), ['brand', 'object-pick'], 'в левой группе шапки бренд и выбор объекта');
  assert.equal(document.querySelector('.topbar-brand-row .devbim-brand').textContent, 'DevBIM', 'в верхнем ряду шапки по центру стоит эмблема DevBIM');
  assert.equal(document.querySelector('.topbar .app-version').textContent, 'version 0.7', 'под заголовком шапки указана версия');
  const topbarArt = document.querySelector('.topbar-art');
  assert.ok(topbarArt, 'у шапки есть архитектурный узор');
  assert.equal(topbarArt.getAttribute('aria-hidden'), 'true', 'узор шапки скрыт от вспомогательных технологий');
  assert.equal(topbarArt.getAttribute('focusable'), 'false');
  assert.equal(window.getComputedStyle(topbarArt).pointerEvents, 'none', 'узор не перехватывает клики');
  assert.ok(document.getElementById('tz-topbar-mask'), 'узор затухает к центру под заголовком');
  assert.ok(document.getElementById('tz-topbar-frame'), 'в шапке есть чертёжная рамка: карниз, линия земли и шкала');
  assert.ok(document.getElementById('tz-topbar-facade'), 'в шапке есть ритм пилястр и арок');
  assert.equal(document.querySelector('.brand-sep'), null);
  const tzCard = document.getElementById('tz-card');
  assert.equal(tzCard.tagName, 'BUTTON', 'сводная карточка проверок — кнопка по всей площади');
  assert.equal(tzCard.getAttribute('data-action'), 'open-documents');
  assert.match(tzCard.getAttribute('aria-label'), /^Выбрать документ требований: /);
  assert.equal(document.getElementById('documents-open'), null, 'кнопка «Документ» справа удалена');
  assert.equal(document.querySelector('.tz-head'), null);
  assert.equal(document.querySelector('.tz-check'), null, 'декоративная галочка справа удалена');
  const tzEdit = tzCard.querySelector('.tz-edit');
  assert.equal(tzEdit?.textContent, 'изменить', 'справа серая подпись изменить');
  assert.equal(tzEdit?.getAttribute('aria-hidden'), 'true');
  assert.equal(document.querySelector('.page-head'), null, 'отдельной строки под шапкой нет');
  assert.equal(document.querySelector('.harness-link'), null);
  assert.equal(document.getElementById('tz-title').textContent, 'ТЗ rev 5 north waterfront');
  assert.equal(document.getElementById('tz-chapter').textContent, 'Глава 1. Архитектурные решения');
  assert.deepEqual([...document.querySelectorAll('#tz-metrics .tz-metric b')].map((node) => node.textContent), ['488', '10', '478']);
  assert.deepEqual([...document.querySelectorAll('#tz-pills .status-pill')].map((node) => node.textContent.replace(/\s+/g, ' ').trim()), [
    '0 соответствует', '3 частично', '4 не соответствует', '3 нет данных',
  ]);
  assert.equal(document.querySelector('#tree [data-select="R3-1|1.1"]').closest('.tree-node').getAttribute('aria-selected'), 'true');
  const treeChecks = [...document.querySelectorAll('#tree .tree-check')];
  assert.ok(treeChecks.length > 0);
  assert.equal(document.querySelector('#tree .tree-check svg'), null, 'стрелки у требований заменены словами');
  for (const node of treeChecks) {
    assert.equal(node.querySelector('.tree-check-action')?.textContent, node.getAttribute('aria-pressed') === 'true' ? 'убрать из списка' : 'проверить');
  }
  assert.equal(document.getElementById('package-run').textContent, 'Запустить весь пакет (4)');
  assert.equal(document.getElementById('package-run').disabled, false, 'запуск доступен после загрузки задач и агента');
  assert.deepEqual(cards(document), ['ТЗ5-0133', 'ТЗ5-0140', 'ТЗ5-0143', 'ТЗ5-0144']);
  assert.equal(document.querySelectorAll('.sel-group').length, 2, 'группы 1.1 и 1.1.1');
  assert.match(document.getElementById('selected-summary').textContent, /Выбрано 4 проверки · разделов: 2/);
  assert.match(document.getElementById('selected-summary').textContent, /Проверено 4 · без проверки 0/);
  const first = document.querySelector('.check-card[data-record="ТЗ5-0133"]');
  assert.match(first.textContent, /Не соответствует/);
  assert.match(first.textContent, /07\.12\.2026 11:38/);
  assert.match(first.textContent, /Требует согласования/);
  assert.equal(document.querySelectorAll('[data-action="run-task"]').length, 0, 'одиночных кнопок запуска в карточках нет');
  assert.equal(document.querySelectorAll('.check-card .req-run').length, 0);
  assert.equal(document.querySelectorAll('[data-action="toggle-detail"]').length, 0, 'стрелок раскрытия в карточках нет');
  assert.equal(document.querySelectorAll('.req-toggle').length, 0);
  const reportLink = first.querySelector('[data-action="show-report"]');
  assert.equal(reportLink.textContent, 'Отчет');
  assert.equal(reportLink.className, 'report-link');
  assert.equal(first.querySelectorAll('.req-detail').length, 0, 'ответ в карточке не раскрывается на месте');
});

test('требование в дереве и корзина скрывают проверку, очистка списка сбрасывает выбор', async (t) => {
  const dom = openPage(t);
  await settle();
  const { window } = dom;
  const document = window.document;
  const leaf = document.querySelector('#tree [data-record-pick="ТЗ5-0133"]');
  click(window, leaf);
  assert.deepEqual(cards(document), ['ТЗ5-0140', 'ТЗ5-0143', 'ТЗ5-0144']);
  assert.equal(document.querySelector('#tree [data-record-pick="ТЗ5-0133"]').getAttribute('aria-pressed'), 'false');
  assert.equal(document.getElementById('package-run').textContent, 'Запустить весь пакет (3)');
  click(window, document.querySelector('#tree [data-record-pick="ТЗ5-0133"]'));
  assert.equal(cards(document).length, 4);

  click(window, document.querySelector('.check-card[data-record="ТЗ5-0140"] [data-action="dismiss"]'));
  assert.deepEqual(cards(document), ['ТЗ5-0133', 'ТЗ5-0143', 'ТЗ5-0144']);
  assert.equal(document.getElementById('package-run').textContent, 'Запустить весь пакет (3)');
  assert.match(document.getElementById('selected-summary').textContent, /Выбрано 3 проверки/);

  document.getElementById('clear-list').click();
  assert.deepEqual(cards(document), []);
  assert.equal(document.getElementById('package-run').disabled, true);
  assert.equal(document.getElementById('package-run').textContent, 'Запустить весь пакет');
  assert.match(document.getElementById('selected-list').textContent, /Список проверок пуст/);
  assert.equal(document.querySelector('#tree [data-select="R3-1|1.2"]').getAttribute('aria-pressed'), 'false');

  click(window, document.querySelector('#tree [data-select="R3-1|1.2"]'));
  assert.match(document.getElementById('selected-list').textContent, /Список проверок пуст/);
  assert.doesNotMatch(document.getElementById('selected-list').textContent, /Проверки в разделе не настроены/);
  assert.equal(document.querySelector('#tree [data-select="R3-1|1.2"]').getAttribute('aria-pressed'), 'false');
  click(window, document.querySelector('#tree [data-select="R3-1|1.1"]'));
  assert.equal(cards(document).length, 4, 'повторный выбор раздела возвращает его проверки');
});

test('выбор раздела с проверками только в подразделах не добавляет пустую группу', async (t) => {
  const dom = openPage(t, {
    stored: {
      selectedNodes: ['R3-1'], pickedRecords: [], hiddenRecords: [],
      openNodes: ['R3-1'], activeChapterId: 'R3-1',
    },
  });
  await settle();
  const { window } = dom;
  const document = window.document;
  assert.equal(window.__demoErrors, undefined);
  assert.deepEqual(cards(document), ['ТЗ5-0133', 'ТЗ5-0140', 'ТЗ5-0143', 'ТЗ5-0144']);
  assert.deepEqual([...document.querySelectorAll('.sel-group')].map((node) => node.dataset.group), ['R3-1|1.1', 'R3-1|1.1.1']);
  assert.doesNotMatch(document.getElementById('selected-list').textContent, /Проверки в разделе не настроены|Все проверки раздела скрыты/);
  assert.match(document.getElementById('selected-summary').textContent, /Выбрано 4 проверки · разделов: 2/);
});

test('удаление последней карточки снимает выбор раздела и не оставляет пустых групп', async (t) => {
  const dom = openPage(t);
  await settle();
  const { window } = dom;
  const document = window.document;
  for (const id of ['ТЗ5-0133', 'ТЗ5-0140', 'ТЗ5-0143', 'ТЗ5-0144']) {
    const trash = document.querySelector(`.check-card[data-record="${id}"] [data-action="dismiss"]`);
    assert.ok(trash, `карточка ${id} должна быть в списке`);
    click(window, trash);
  }
  assert.deepEqual(cards(document), []);
  assert.match(document.getElementById('selected-list').textContent, /Список проверок пуст/);
  assert.doesNotMatch(document.getElementById('selected-list').textContent, /Все проверки раздела скрыты|Проверки в разделе не настроены/);
  assert.match(document.getElementById('selected-summary').textContent, /Проверки не выбраны/);
  assert.equal(document.querySelector('#tree [data-select="R3-1|1.1"]').getAttribute('aria-pressed'), 'false');
  const stored = JSON.parse(window.sessionStorage.getItem('tz-experiment-view:Квартал 7:7.3'));
  assert.deepEqual(stored.selectedNodes, []);
  assert.deepEqual(stored.hiddenRecords, []);
  click(window, document.querySelector('#tree [data-select="R3-1|1.1"]'));
  assert.deepEqual(cards(document), ['ТЗ5-0133', 'ТЗ5-0140', 'ТЗ5-0143', 'ТЗ5-0144'], 'повторный выбор возвращает все проверки');
});

test('старый снимок выбора с пустыми разделами очищается при загрузке', async (t) => {
  const dom = openPage(t, {
    stored: {
      selectedNodes: ['R3-1|1.1', 'R3-1|1.2'],
      pickedRecords: [],
      hiddenRecords: ['ТЗ5-0133', 'ТЗ5-0140', 'ТЗ5-0143', 'ТЗ5-0144'],
      openNodes: ['R3-1', 'R3-1|1.1'],
      activeChapterId: 'R3-1',
    },
  });
  await settle();
  const { window } = dom;
  const document = window.document;
  assert.deepEqual(cards(document), []);
  assert.match(document.getElementById('selected-list').textContent, /Список проверок пуст/);
  assert.match(document.getElementById('selected-summary').textContent, /Проверки не выбраны/);
  assert.equal(document.querySelector('#tree [data-select="R3-1|1.1"]').getAttribute('aria-pressed'), 'false');
  const saved = JSON.parse(window.sessionStorage.getItem('tz-experiment-view:Квартал 7:7.3'));
  assert.deepEqual(saved.selectedNodes, []);
  assert.deepEqual(saved.hiddenRecords, []);
});

test('требования перетаскиваются в «выбрано», Ctrl+клик отмечает несколько для переноса', async (t) => {
  const dom = openPage(t);
  await settle();
  const { window } = dom;
  const document = window.document;
  click(window, document.querySelector('#tree [data-select="R3-1|1.1"]'));
  assert.deepEqual(cards(document), []);
  const check = (id) => document.querySelector(`#tree [data-record-pick="${id}"]`);
  const action = (id) => check(id).querySelector('.tree-check-action')?.textContent;
  assert.equal(action('ТЗ5-0133'), 'проверить');
  assert.equal(action('ТЗ5-0140'), 'проверить');
  const pane = document.getElementById('selected-pane');
  pane.getBoundingClientRect = () => ({ left: 600, top: 100, right: 1000, bottom: 700, width: 400, height: 600 });
  const drag = (source, x, y) => {
    source.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, cancelable: true, clientX: 110, clientY: 100 }));
    window.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    assert.ok(document.querySelector('.req-drag-ghost'), 'во время переноса виден маркер перетаскивания');
    assert.equal(pane.classList.contains('is-drop-target'), true, 'правая панель подсвечена как цель');
    window.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
  };

  drag(check('ТЗ5-0133'), 700, 300);
  assert.deepEqual(cards(document), ['ТЗ5-0133']);
  assert.equal(action('ТЗ5-0133'), 'убрать из списка');
  assert.equal(document.querySelector('.req-drag-ghost'), null);
  assert.equal(pane.classList.contains('is-drop-target'), false);
  await settle();

  click(window, check('ТЗ5-0133'));
  assert.deepEqual(cards(document), []);
  const ctrlClick = (node) => node.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
  ctrlClick(check('ТЗ5-0133'));
  ctrlClick(check('ТЗ5-0140'));
  assert.ok(check('ТЗ5-0133').classList.contains('is-marked'));
  assert.ok(check('ТЗ5-0140').classList.contains('is-marked'));
  assert.deepEqual(cards(document), [], 'Ctrl+клик только отмечает, не меняя выбор');

  drag(check('ТЗ5-0140'), 700, 300);
  assert.deepEqual(cards(document), ['ТЗ5-0133', 'ТЗ5-0140']);
  assert.equal(action('ТЗ5-0133'), 'убрать из списка');
  assert.equal(action('ТЗ5-0140'), 'убрать из списка');
  assert.equal(document.querySelectorAll('#tree .tree-check.is-marked').length, 0, 'после переноса отметки сняты');
  assert.equal(pane.classList.contains('is-drop-target'), false);
  assert.equal(document.querySelector('.req-drag-ghost'), null);
  await settle();
  assert.equal(window.__demoErrors, undefined);
});

test('кнопка «Отчет» открывает окно с ответом и основаниями, окно задачи агенту открывается', async (t) => {
  const dom = openPage(t);
  await settle();
  const { window } = dom;
  const document = window.document;
  const card = document.querySelector('.check-card[data-record="ТЗ5-0133"]');
  click(window, card.querySelector('[data-action="show-report"]'));
  assert.equal(document.getElementById('report-dialog').open, true);
  assert.equal(document.getElementById('report-title').textContent, 'Отчет проверки · ТЗ5-0133');
  const modal = document.getElementById('report-body');
  assert.match(modal.textContent, /Ответ агента/);
  assert.match(modal.textContent, /Правило проверки/);
  assert.match(modal.textContent, /Дословно в ТЗ/);
  assert.match(modal.textContent, /Источник факта/);
  assert.match(modal.textContent, /Потолок 2,200 м вместо 2,500 м\./);
  assert.ok(modal.querySelector('.md table'), 'таблица ответа агента отрисована');
  assert.ok(modal.querySelector('.req-toolbar-end .btn'), 'в окне доступны кнопки отчёта');
  document.querySelector('#report-dialog [data-action="close-report"]').click();
  assert.equal(document.getElementById('report-dialog').open, false);

  click(window, card.querySelector('[data-action="show-prompt"]'));
  assert.equal(document.getElementById('prompt-dialog').open, true);
  assert.equal(document.getElementById('prompt-title').textContent, 'Задача агенту · ТЗ5-0133');
  assert.equal(document.getElementById('prompt-task-text').value, 'Проверь ТЗ5-0133 по документации дома.');
  assert.match(document.getElementById('prompt-count').textContent, /2\s000/);
  const field = document.getElementById('prompt-task-text');
  field.value = `${field.value} Дополнительное уточнение.`;
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(document.getElementById('prompt-save').disabled, false);
  document.querySelector('#prompt-dialog [data-action="prompt-preview-toggle"]').click();
  assert.equal(document.getElementById('prompt-preview').hidden, false);
  assert.match(document.getElementById('prompt-preview').textContent, /Задача: ТЗ5-0133/);
  assert.match(document.getElementById('prompt-preview').textContent, /Материалы: АР — выпуск \(100 л\.\)/);
  document.querySelector('#prompt-dialog [data-action="close-prompt"]').click();
  assert.equal(document.getElementById('prompt-dialog').open, false);
});

test('смена дома меняет объект проверки: результаты другого дома неподтверждены', async (t) => {
  const dom = openPage(t);
  await settle();
  const { window } = dom;
  const document = window.document;
  const quarter = document.getElementById('quarter-select');
  quarter.value = 'Квартал 3';
  quarter.dispatchEvent(new window.Event('change', { bubbles: true }));
  await settle();
  assert.equal(document.getElementById('house-select').value, '3.3');
  assert.match(window.location.href, /quarter=%D0%9A%D0%B2%D0%B0%D1%80%D1%82%D0%B0%D0%BB\+3&house=3\.3/);
  assert.deepEqual([...document.querySelectorAll('#tz-metrics .tz-metric b')].map((node) => node.textContent), ['488', '0', '478']);
  assert.match(document.getElementById('selected-summary').textContent, /Проверено 0 · без проверки 4/);
  assert.match(document.querySelector('.check-card[data-record="ТЗ5-0133"]').textContent, /Ожидает проверки/);
});

test('пакетный запуск отправляет задания с промптами и показывает итог опроса', async (t) => {
  const sent = [];
  let seq = 0;
  const dom = openPage(t, {
    onFetch(url, init, method) {
      if (url.pathname === '/api/nw/jobs' && method === 'POST') {
        const body = JSON.parse(init.body);
        sent.push(body);
        seq += 1;
        return responseOf(201, { job: { id: `job-${seq}`, recordId: body.recordId, phase: 'queued' } });
      }
      if (url.pathname === '/api/nw/jobs' && method === 'GET' && sent.length) {
        return responseOf(200, {
          jobs: sent.map((body, index) => ({
            id: `job-${index + 1}`, recordId: body.recordId, phase: 'done', recordUpdated: true,
            reportPath: `/x/report-${index + 1}.pdf`, reportName: `Отчёт-${index + 1}.pdf`, updateNote: '',
          })),
        });
      }
      if (url.pathname === '/api/restart') return responseOf(200, { ok: true });
      if (url.pathname === '/api/page-state' && sent.length) return responseOf(200, { builtAt: 1000 });
      return null;
    },
  });
  await settle();
  const { window } = dom;
  const document = window.document;
  document.getElementById('package-run').click();
  await settle(2300);
  assert.equal(sent.length, 4);
  assert.deepEqual(sent.map((entry) => entry.recordId), ['ТЗ5-0133', 'ТЗ5-0140', 'ТЗ5-0143', 'ТЗ5-0144']);
  assert.equal(sent[0].agentId, 'custom/agent-9');
  assert.equal(sent[0].quarter, 'Квартал 7');
  assert.equal(sent[0].house, '7.3');
  assert.match(sent[0].task, /^Задача: ТЗ5-0133 · Высота потолков/);
  assert.match(sent[0].task, /Материалы: АР — выпуск \(100 л\.\)/);
  for (const card of document.querySelectorAll('.check-card')) {
    assert.match(card.querySelector('.req-run-note').textContent, /Проверка завершена · результат записи обновлён/);
  }
  assert.equal(document.getElementById('package-run').textContent, 'Запустить весь пакет (4)');
  assert.equal(document.getElementById('package-run').disabled, false);
  assert.match(document.getElementById('run-log').textContent, /Пакет завершён · проверено 4 из 4/);
  assert.equal(window.__demoErrors, undefined);
});

test('перегородка панелей регулирует ширину перетаскиванием и с клавиатуры', async (t) => {
  const dom = openPage(t);
  await settle();
  const { window } = dom;
  const document = window.document;
  const workspace = document.querySelector('.workspace');
  const split = document.getElementById('split-workspace');
  const left = document.getElementById('checks-pane');
  assert.equal(split.getAttribute('role'), 'separator');
  assert.equal(split.getAttribute('aria-orientation'), 'vertical');
  Object.defineProperty(workspace, 'clientWidth', { configurable: true, value: 1200 });
  Object.defineProperty(split, 'offsetWidth', { configurable: true, value: 24 });
  left.getBoundingClientRect = () => ({ width: Number.parseFloat(workspace.style.getPropertyValue('--left-w')) || 640 });

  split.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 640 }));
  assert.equal(document.body.classList.contains('col-drag'), true);
  window.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientX: 720 }));
  window.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, clientX: 720 }));
  assert.equal(document.body.classList.contains('col-drag'), false);
  assert.equal(workspace.style.getPropertyValue('--left-w'), '720px');
  assert.equal(split.getAttribute('aria-valuenow'), '720');

  // Пределы: левая панель не уже 320 px, правая — не уже 360 px при общей ширине 1176 px.
  split.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 720 }));
  window.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientX: -600 }));
  window.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true }));
  assert.equal(workspace.style.getPropertyValue('--left-w'), '320px');
  split.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 320 }));
  window.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientX: 2400 }));
  window.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true }));
  assert.equal(workspace.style.getPropertyValue('--left-w'), '816px');
  assert.equal(split.getAttribute('aria-valuemax'), '816');

  split.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }));
  assert.equal(workspace.style.getPropertyValue('--left-w'), '');
  split.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  assert.equal(workspace.style.getPropertyValue('--left-w'), '664px');
  split.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
  assert.equal(workspace.style.getPropertyValue('--left-w'), '');
  assert.equal(window.__demoErrors, undefined);
});

test('снимок выбора в sessionStorage восстанавливается после перезагрузки', async (t) => {
  const stored = {
    selectedNodes: ['R3-1|1.1'],
    pickedRecords: ['ТЗ5-0143'],
    hiddenRecords: ['ТЗ5-0133'],
    openNodes: ['R3-1', 'R3-1|1.1'],
    activeChapterId: 'R3-1',
  };
  const dom = openPage(t, { stored });
  await settle();
  const document = dom.window.document;
  assert.equal(dom.window.__demoErrors, undefined);
  assert.deepEqual(cards(document), ['ТЗ5-0140', 'ТЗ5-0143', 'ТЗ5-0144']);
  assert.equal(document.getElementById('package-run').textContent, 'Запустить весь пакет (3)');
});

test('без загруженной документации показывается подсказка и запуск анализа открывает окно ошибки', async (t) => {
  let posted = 0;
  const dom = openPage(t, {
    onFetch(url, init, method) {
      if (url.pathname === '/api/uploads/materials') return responseOf(200, { materials: {} });
      if (url.pathname === '/api/nw/jobs' && method === 'POST') {
        posted += 1;
        throw new Error('проверка не должна запускаться без документации');
      }
      return null;
    },
  });
  await settle();
  const { window } = dom;
  const document = window.document;
  assert.equal(window.__demoErrors, undefined, 'скрипт страницы отрабатывает без ошибок');
  assert.equal(document.getElementById('doc-markers').hidden, true, 'маркеров документации нет');
  const empty = document.getElementById('docs-empty');
  assert.equal(empty.hidden, false, 'показана подсказка загрузить документацию');
  assert.equal(empty.textContent, 'Загрузите документацию для анализа…');
  click(window, document.getElementById('package-run'));
  await settle(80);
  const dialog = document.getElementById('docs-error-dialog');
  assert.equal(dialog.open, true, 'открылось небольшое окно с ошибкой');
  assert.match(dialog.textContent, /Документация не загружена/);
  assert.match(dialog.textContent, /Загрузите документацию для анализа/);
  assert.equal(posted, 0, 'задания анализа не отправлены');
  click(window, dialog.querySelector('[data-action="close-docs-error"]'));
  assert.equal(dialog.open, false, 'окно ошибки закрывается');
  assert.equal(window.__demoErrors, undefined);
});

test('маркеры документации дома отключаются, запоминаются и блокируют проверку отключенного раздела', async (t) => {
  const dom = openPage(t, {
    onFetch(url, init, method) {
      if (url.pathname === '/api/uploads/materials') {
        const house = url.searchParams.get('house');
        return responseOf(200, {
          materials: house === '3.3'
            ? { АР: 'v1 (44 л.)' }
            : { АР: 'выпуск (100 л.)', ОВ: '1 (2 л.), v2 (74 л.)' },
        });
      }
      if (url.pathname === '/api/nw/jobs' && method === 'POST') throw new Error('проверка не должна запускаться при отключенном разделе');
      return null;
    },
  });
  await settle();
  const { window } = dom;
  const document = window.document;
  assert.equal(window.__demoErrors, undefined);
  let markers = [...document.querySelectorAll('#doc-markers .doc-marker')];
  assert.deepEqual(markers.map((node) => node.dataset.domain), ['АР', 'ОВ']);
  assert.deepEqual(markers.map((node) => node.getAttribute('aria-pressed')), ['true', 'true']);
  assert.equal(document.getElementById('doc-markers').hidden, false);

  click(window, markers[1]);
  markers = [...document.querySelectorAll('#doc-markers .doc-marker')];
  assert.equal(markers[1].getAttribute('aria-pressed'), 'false');
  assert.equal(markers[1].title, 'Включить документацию раздела ОВ');
  assert.equal(window.sessionStorage.getItem('tz-experiment-docs:Квартал 7:7.3'), JSON.stringify(['ОВ']));

  click(window, document.querySelector('.check-card[data-record="ТЗ5-0133"] [data-action="show-prompt"]'));
  document.querySelector('#prompt-dialog [data-action="prompt-preview-toggle"]').click();
  assert.match(document.getElementById('prompt-preview').textContent, /Документация дома: АР, ОВ \(отключена\)/);
  assert.match(document.getElementById('prompt-preview').textContent, /Материалы: АР — выпуск \(100 л\.\)/);
  document.querySelector('#prompt-dialog [data-action="close-prompt"]').click();

  click(window, document.querySelector('#doc-markers .doc-marker[data-domain="АР"]'));
  click(window, document.querySelector('.check-card[data-record="ТЗ5-0140"] [data-action="show-prompt"]'));
  document.querySelector('#prompt-dialog [data-action="prompt-preview-toggle"]').click();
  assert.match(document.getElementById('prompt-preview').textContent, /Материалы: АР — документация раздела отключена для проверки/);
  document.querySelector('#prompt-dialog [data-action="close-prompt"]').click();

  const quarter = document.getElementById('quarter-select');
  quarter.value = 'Квартал 3';
  quarter.dispatchEvent(new window.Event('change', { bubbles: true }));
  await settle(80);
  markers = [...document.querySelectorAll('#doc-markers .doc-marker')];
  assert.deepEqual(markers.map((node) => node.dataset.domain), ['АР']);
  assert.equal(markers[0].getAttribute('aria-pressed'), 'true', 'у другого дома свои маркеры');

  quarter.value = 'Квартал 7';
  quarter.dispatchEvent(new window.Event('change', { bubbles: true }));
  await settle(80);
  markers = [...document.querySelectorAll('#doc-markers .doc-marker')];
  assert.deepEqual(markers.map((node) => node.dataset.domain), ['АР', 'ОВ']);
  assert.deepEqual(markers.map((node) => node.getAttribute('aria-pressed')), ['false', 'false']);

  click(window, document.getElementById('package-run'));
  await settle(80);
  assert.match(document.querySelector('.check-card[data-record="ТЗ5-0133"] .req-run-note').textContent, /Документация раздела АР отключена для проверки/);
  assert.match(document.getElementById('package-status').textContent, /ошибок 4/);
  assert.equal(window.__demoErrors, undefined);
});

test('маркеры показывают все документы и версии дома, отключают отдельную версию и листаются стрелками', async (t) => {
  const krData = structuredClone(DATA);
  for (const item of krData.chapters[0].records) item.domain = 'КР';
  const documents = [
    { key: 'АР|doc_ar', section: 'АР', domain: 'АР', version: 1, label: 'v1', file: '21.08_2025-7.3-АР.pdf', sheets: 100, status: 'ready' },
    { key: 'КЖ1|doc_k1', section: 'КЖ1', domain: 'КР', version: 1, label: '1', file: '05-01-2026-1Пр-КЖ1.pdf', sheets: 17, status: 'ready' },
    { key: 'КЖ2|doc_k2', section: 'КЖ2', domain: 'КР', version: 1, label: '1', file: '05-01-2026-1Пр-КЖ2.pdf', sheets: 69, status: 'ready' },
    { key: 'ОВ|doc_ov1', section: 'ОВ', domain: 'ОВ', version: 1, label: '1', file: '21.08-2025-7.3-ОВ.pdf', sheets: 2, status: 'ready' },
    { key: 'ОВ|doc_ov2', section: 'ОВ', domain: 'ОВ', version: 2, label: 'v2', file: '21.08-2025-7.3-ОВ.pdf', sheets: 74, status: 'ready' },
  ];
  const dom = openPage(t, {
    data: krData,
    onFetch(url) {
      if (url.pathname === '/api/uploads/materials') {
        return responseOf(200, {
          materials: { АР: 'v1 (100 л.)', КР: 'КЖ1: 1 (17 л.); КЖ2: 1 (69 л.)', ОВ: '1 (2 л.), v2 (74 л.)' },
          documents,
        });
      }
      return null;
    },
  });
  await settle();
  const { window } = dom;
  const document = window.document;
  assert.equal(window.__demoErrors, undefined);
  let markers = [...document.querySelectorAll('#doc-markers .doc-marker')];
  assert.deepEqual(markers.map((node) => node.querySelector('.doc-marker-code').textContent),
    ['АР(1)', 'КЖ1(1)', 'КЖ2(1)', 'ОВ(1)', 'ОВ(2)']);
  assert.deepEqual(markers.map((node) => node.getAttribute('aria-pressed')), ['true', 'true', 'true', 'true', 'true']);
  assert.equal(markers[1].title, 'Отключить документацию раздела КЖ1 (версия 1) · 05-01-2026-1Пр-КЖ1.pdf');

  click(window, markers[1]);
  markers = [...document.querySelectorAll('#doc-markers .doc-marker')];
  assert.equal(markers[1].getAttribute('aria-pressed'), 'false');
  assert.equal(window.sessionStorage.getItem('tz-experiment-docs:Квартал 7:7.3'), JSON.stringify(['КЖ1|doc_k1']));

  click(window, document.querySelector('.check-card[data-record="ТЗ5-0133"] [data-action="show-prompt"]'));
  document.querySelector('#prompt-dialog [data-action="prompt-preview-toggle"]').click();
  let preview = document.getElementById('prompt-preview').textContent;
  assert.match(preview, /Документация дома: АР\(1\), КЖ1\(1\) \(отключена\), КЖ2\(1\), ОВ\(1\), ОВ\(2\)/);
  assert.match(preview, /Материалы: КР — КЖ2: 1 \(69 л\.\)/, 'отключённая версия не попадает в материалы домена');
  document.querySelector('#prompt-dialog [data-action="close-prompt"]').click();

  click(window, markers[2]);
  click(window, document.querySelector('.check-card[data-record="ТЗ5-0133"] [data-action="show-prompt"]'));
  document.querySelector('#prompt-dialog [data-action="prompt-preview-toggle"]').click();
  preview = document.getElementById('prompt-preview').textContent;
  assert.match(preview, /Материалы: КР — документация раздела отключена для проверки/);
  document.querySelector('#prompt-dialog [data-action="close-prompt"]').click();

  const prev = document.getElementById('doc-markers-prev');
  const next = document.getElementById('doc-markers-next');
  const track = document.getElementById('doc-markers-track');
  assert.equal(prev.hidden, true, 'без переполнения стрелки скрыты');
  let scrollLeft = 0;
  Object.defineProperty(track, 'scrollWidth', { configurable: true, value: 620 });
  Object.defineProperty(track, 'clientWidth', { configurable: true, value: 220 });
  Object.defineProperty(track, 'scrollLeft', { configurable: true, get: () => scrollLeft, set: (value) => { scrollLeft = value; } });
  window.dispatchEvent(new window.Event('resize'));
  assert.equal(prev.hidden, false, 'при переполнении строки появляются стрелки');
  assert.equal(next.hidden, false);
  assert.equal(prev.disabled, true, 'в начале ленты назад листать некуда');
  assert.equal(next.disabled, false);
  click(window, next);
  assert.equal(track.scrollLeft, 165);
  assert.equal(prev.disabled, false);
  track.scrollLeft = 500;
  track.dispatchEvent(new window.Event('scroll'));
  assert.equal(next.disabled, true, 'в конце ленты вперёд листать некуда');
  click(window, prev);
  assert.equal(track.scrollLeft, 335);
  assert.equal(window.__demoErrors, undefined);
});

test('маркеры берут документы по версиям из /api/uploads, если /api/uploads/materials не содержит documents', async (t) => {
  const dom = openPage(t, {
    onFetch(url) {
      if (url.pathname === '/api/uploads/materials') {
        return responseOf(200, { materials: { АР: 'v1 (100 л.)', КР: 'КЖ1: 1 (17 л.); КЖ2: 1 (69 л.)' } });
      }
      if (url.pathname === '/api/uploads') {
        return responseOf(200, {
          tree: {
            quarters: [{
              name: 'Квартал 7',
              houses: [{
                name: '7.3',
                sections: [
                  { code: 'АР', domain: 'АР', files: [{ label: 'v1', version: 1, file: 'АР.pdf', sheets: 100, documentId: 'doc_ar' }] },
                  { code: 'КЖ1', domain: 'КР', files: [{ label: '1', version: 1, file: 'КЖ1.pdf', sheets: 17, path: 'drawing5/doc_k1' }] },
                  { code: 'КЖ2', domain: 'КР', files: [{ label: '1', version: 1, file: 'КЖ2.pdf', sheets: 69, path: 'drawing5/doc_k2' }] },
                ],
              }],
            }],
          },
        });
      }
      return null;
    },
  });
  await settle();
  const { window } = dom;
  const markers = [...window.document.querySelectorAll('#doc-markers .doc-marker')];
  assert.deepEqual(markers.map((node) => node.querySelector('.doc-marker-code').textContent), ['АР(1)', 'КЖ1(1)', 'КЖ2(1)']);
  assert.equal(window.__demoErrors, undefined);
});

const OV_DOCUMENTS = [
  { key: 'ОВ|doc_ov1', section: 'ОВ', domain: 'ОВ', version: 1, label: '1', file: '21.08-2025-7.3-ОВ.pdf', sheets: 2, status: 'ready' },
  { key: 'ОВ|doc_ov2', section: 'ОВ', domain: 'ОВ', version: 2, label: 'v2', file: '21.08-2025-7.3-ОВ.pdf', sheets: 74, status: 'ready' },
];
const ONE_RECORD_VIEW = {
  selectedNodes: ['R3-1|1.1'], pickedRecords: [], hiddenRecords: ['ТЗ5-0140', 'ТЗ5-0143', 'ТЗ5-0144'],
  openNodes: ['R3-1', 'R3-1|1.1'], activeChapterId: 'R3-1',
};

test('карточка показывает отдельные статусы и отчёты по версиям документа', async (t) => {
  const ovData = structuredClone(DATA);
  for (const item of ovData.chapters[0].records) item.domain = 'ОВ';
  const record = ovData.chapters[0].records[0];
  delete record.result;
  record.results = [
    { ...RESULT('ТЗ5-0133', 'fail', 'Первая версия не проходит', '2026-12-18T10:00:00.000Z'), versionKey: 'ОВ|doc_ov1', versionLabel: 'ОВ(1)' },
    { ...RESULT('ТЗ5-0133', 'pass', 'Вторая версия проходит', '2026-12-18T11:00:00.000Z'), versionKey: 'ОВ|doc_ov2', versionLabel: 'ОВ(2)' },
  ];
  const dom = openPage(t, {
    data: ovData,
    stored: ONE_RECORD_VIEW,
    onFetch(url) {
      if (url.pathname === '/api/uploads/materials') {
        return responseOf(200, { materials: { ОВ: '1 (2 л.), v2 (74 л.)' }, documents: OV_DOCUMENTS });
      }
      return null;
    },
  });
  await settle();
  const { window } = dom;
  const document = window.document;
  assert.equal(window.__demoErrors, undefined);
  const card = document.querySelector('.check-card[data-record="ТЗ5-0133"]');
  const versions = [...card.querySelectorAll('.check-version')];
  assert.deepEqual(versions.map((node) => node.querySelector('.check-version-label').textContent), ['ОВ(1)', 'ОВ(2)']);
  assert.deepEqual(versions.map((node) => node.querySelector('.verdict').textContent), ['Не соответствует', 'Соответствует']);
  assert.match(card.querySelector('.check-side-top .verdict').textContent, /Не соответствует/);
  assert.match(document.getElementById('selected-summary').textContent, /Проверено 2 · без проверки 0/);

  click(window, versions[0]);
  assert.match(document.getElementById('report-body').textContent, /Версия документа\s*ОВ\(1\)/);
  assert.match(document.getElementById('report-body').textContent, /Первая версия не проходит/);
  document.querySelector('#report-dialog [data-action="close-report"]').click();
  click(window, versions[1]);
  assert.match(document.getElementById('report-body').textContent, /Версия документа\s*ОВ\(2\)/);
  assert.match(document.getElementById('report-body').textContent, /Вторая версия проходит/);
  document.querySelector('#report-dialog [data-action="close-report"]').click();
  assert.equal(window.__demoErrors, undefined);
});

test('пакетный запуск создаёт отдельное задание и промпт для каждой версии документа', async (t) => {
  const ovData = structuredClone(DATA);
  for (const item of ovData.chapters[0].records) {
    item.domain = 'ОВ';
    delete item.result;
    delete item.results;
  }
  const sent = [];
  let seq = 0;
  const dom = openPage(t, {
    data: ovData,
    stored: ONE_RECORD_VIEW,
    onFetch(url, init, method) {
      if (url.pathname === '/api/uploads/materials') {
        return responseOf(200, { materials: { ОВ: '1 (2 л.), v2 (74 л.)' }, documents: OV_DOCUMENTS });
      }
      if (url.pathname === '/api/nw/jobs' && method === 'POST') {
        const body = JSON.parse(init.body);
        sent.push(body);
        seq += 1;
        return responseOf(201, {
          job: { id: `job-${seq}`, recordId: body.recordId, versionKey: body.versionKey, versionLabel: body.versionLabel, phase: 'queued' },
        });
      }
      if (url.pathname === '/api/nw/jobs' && method === 'GET' && sent.length) {
        return responseOf(200, {
          jobs: sent.map((body, index) => ({
            id: `job-${index + 1}`, recordId: body.recordId, versionKey: body.versionKey, versionLabel: body.versionLabel,
            phase: 'done', recordUpdated: true, reportPath: '', reportName: '', updateNote: '',
          })),
        });
      }
      if (url.pathname === '/api/restart') return responseOf(200, { ok: true });
      if (url.pathname === '/api/page-state' && sent.length) return responseOf(200, { builtAt: 1000 });
      return null;
    },
  });
  await settle();
  const { window } = dom;
  const document = window.document;
  const versions = [...document.querySelectorAll('.check-card[data-record="ТЗ5-0133"] .check-version')];
  assert.deepEqual(versions.map((node) => node.querySelector('.check-version-label').textContent), ['ОВ(1)', 'ОВ(2)']);
  assert.deepEqual(versions.map((node) => node.querySelector('.verdict').textContent), ['Ожидает проверки', 'Ожидает проверки']);

  document.getElementById('package-run').click();
  await settle(2300);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent.map((entry) => [entry.recordId, entry.versionKey, entry.versionLabel]), [
    ['ТЗ5-0133', 'ОВ|doc_ov1', 'ОВ(1)'],
    ['ТЗ5-0133', 'ОВ|doc_ov2', 'ОВ(2)'],
  ]);
  assert.match(sent[0].task, /Проверяемый документ: ОВ\(1\)/);
  assert.match(sent[0].task, /Материалы: ОВ — 1 \(2 л\.\)(\n|$)/);
  assert.doesNotMatch(sent[0].task, /v2 \(74 л\.\)/);
  assert.match(sent[1].task, /Проверяемый документ: ОВ\(2\)/);
  assert.match(sent[1].task, /Материалы: ОВ — v2 \(74 л\.\)(\n|$)/);
  assert.doesNotMatch(sent[1].task, /1 \(2 л\.\)/);
  assert.match(document.getElementById('run-log').textContent, /Пакет завершён · проверено 2 из 2/);
  assert.equal(window.__demoErrors, undefined);
});

test('отключённая версия помечается в карточке и не запускается', async (t) => {
  const ovData = structuredClone(DATA);
  for (const item of ovData.chapters[0].records) {
    item.domain = 'ОВ';
    delete item.result;
    delete item.results;
  }
  const sent = [];
  const dom = openPage(t, {
    data: ovData,
    stored: ONE_RECORD_VIEW,
    onFetch(url, init, method) {
      if (url.pathname === '/api/uploads/materials') {
        return responseOf(200, { materials: { ОВ: '1 (2 л.), v2 (74 л.)' }, documents: OV_DOCUMENTS });
      }
      if (url.pathname === '/api/nw/jobs' && method === 'POST') {
        const body = JSON.parse(init.body);
        sent.push(body);
        return responseOf(201, { job: { id: `job-${sent.length}`, recordId: body.recordId, phase: 'queued' } });
      }
      if (url.pathname === '/api/nw/jobs' && method === 'GET' && sent.length) {
        return responseOf(200, {
          jobs: sent.map((body, index) => ({ id: `job-${index + 1}`, recordId: body.recordId, phase: 'done', recordUpdated: true, reportPath: '', reportName: '', updateNote: '' })),
        });
      }
      if (url.pathname === '/api/restart') return responseOf(200, { ok: true });
      if (url.pathname === '/api/page-state' && sent.length) return responseOf(200, { builtAt: 1000 });
      return null;
    },
  });
  await settle();
  const { window } = dom;
  const document = window.document;
  click(window, document.querySelector('#doc-markers .doc-marker[data-doc-key="ОВ|doc_ov2"]'));
  const versions = [...document.querySelectorAll('.check-card[data-record="ТЗ5-0133"] .check-version')];
  assert.deepEqual(versions.map((node) => node.querySelector('.check-version-label').textContent), ['ОВ(1)', 'ОВ(2)']);
  assert.deepEqual(versions.map((node) => node.querySelector('.verdict').textContent), ['Ожидает проверки', 'отключена']);
  assert.equal(versions[1].disabled, true, 'строка отключённой версии не открывает отчёт');
  document.getElementById('package-run').click();
  await settle(2300);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].versionKey, 'ОВ|doc_ov1');
  assert.match(sent[0].task, /Проверяемый документ: ОВ\(1\)/);
  assert.equal(window.__demoErrors, undefined);
});

const CHECK_DOCUMENT = {
  id: 'tz_20261218093922_9e1990',
  kind: 'document',
  documentId: 'tz_20261218093922_9e1990',
  name: 'Проверка звукоизоляции',
  short: 'ЗИ',
  revision: 1,
  title: 'Звукоизоляция перекрытий и акустика помещений',
  sourceFile: 'проверка звкоизоляции.docx',
  sourceVersion: 'v1',
  file: 'tz-demo/data/requirement-documents/tz_20261218093922_9e1990.json',
  tasksVersion: 'docv1',
  chapters: [{
    part: { id: 'ЗИ1', name: 'Проверка звукоизоляции', short: 'ЗИ', topic: 'Звукоизоляция перекрытий и акустика помещений' },
    outline: {
      key: 'ЗИ1', num: 'ЗИ', title: 'Проверка звукоизоляции', page: 1,
      children: [
        { key: 'ЗИ1|1.1', num: '1.1', title: 'Звукоизоляция перекрытий по воздушному шуму', page: 1, children: [] },
        { key: 'ЗИ1|1.2', num: '1.2', title: 'Акустика помещений', page: 1, children: [] },
      ],
    },
    counts: {
      'ЗИ1': { total: 2, configured: 2 },
      'ЗИ1|1.1': { total: 1, configured: 1 },
      'ЗИ1|1.2': { total: 1, configured: 1 },
    },
    stats: { total: 2, configured: 2, unchecked: 0, byHouse: {} },
    records: [
      {
        id: 'ЗИ1-0001', section: '1.1', title: 'Звукоизоляция перекрытий по воздушному шуму', page: 1,
        domain: 'АР', cls: 'A', severity: 'blocking', approval: false,
        short: 'Звукоизоляция перекрытий по воздушному шуму',
        rule: "Перекрытия.изоляция_воздушного_шума >= норма (СН 2.04.01-2020)",
        quote: 'Проверить звукоизоляцию перекрытий по воздужному шиму', configured: true,
      },
      {
        id: 'ЗИ1-0002', section: '1.2', title: 'Акустика помещений', page: 1,
        domain: 'АР', cls: 'B', severity: 'blocking', approval: false,
        short: 'Акустика помещений',
        rule: 'есть(акустический расчёт и мероприятия помещений)',
        quote: 'проверить акустику помещений', configured: true,
      },
    ],
  }],
  tasks: {
    'ЗИ1-0001': { text: 'Проверь звукоизоляцию перекрытий по воздушному шуму по документации дома.', typical: false },
    'ЗИ1-0002': { text: 'Проверь акустику помещений по документации дома.', typical: false },
  },
};

test('модальное окно документов переключает банер, дерево и выбор на проверку звукоизоляции', async (t) => {
  const dom = openPage(t, { documents: [structuredClone(CHECK_DOCUMENT)] });
  await settle();
  const { window } = dom;
  const document = window.document;
  assert.equal(window.__demoErrors, undefined);
  click(window, document.getElementById('tz-card'));
  const dialog = document.getElementById('documents-dialog');
  assert.equal(dialog.open, true);
  const options = [...document.querySelectorAll('#documents-body .document-option')];
  assert.deepEqual(options.map((node) => node.dataset.document), ['tz', 'tz_20261218093922_9e1990']);
  assert.match(options[0].textContent, /ТЗ rev 5 north waterfront/);
  assert.match(options[0].textContent, /10 настроенных проверок/);
  assert.match(options[1].textContent, /Проверка звукоизоляции/);
  assert.match(options[1].textContent, /проверка звкоизоляции\.docx · v1/);
  assert.match(options[1].textContent, /2 отдельные проверки/);

  click(window, options[1]);
  await settle();
  assert.equal(dialog.open, false);
  assert.match(window.location.href, /document=tz_20261218093922_9e1990/);
  assert.equal(document.getElementById('tz-title').textContent, 'Проверка звукоизоляции');
  assert.equal(document.getElementById('tz-cover-kicker').textContent, 'ЗИ');
  assert.equal(document.getElementById('tz-cover-num').textContent, '01');
  assert.match(document.getElementById('tz-chapter').textContent, /проверка звкоизоляции\.docx v1 · 2 отдельные проверки/);
  assert.deepEqual([...document.querySelectorAll('#tz-metrics .tz-metric b')].map((node) => node.textContent), ['2', '0', '0']);
  assert.match(document.getElementById('tz-pills').textContent, /2 ожидает/);
  assert.deepEqual([...document.querySelectorAll('#tree [data-record-pick]')].map((node) => node.dataset.recordPick), ['ЗИ1-0001', 'ЗИ1-0002']);
  assert.equal(document.querySelector('#tree [data-select="ЗИ1|1.1"]').closest('.tree-node').getAttribute('aria-selected'), 'true');
  assert.equal(document.querySelector('#tree [data-select="ЗИ1|1.2"]').closest('.tree-node').getAttribute('aria-selected'), 'true');
  assert.deepEqual(cards(document), ['ЗИ1-0001', 'ЗИ1-0002']);
  assert.equal(document.getElementById('package-run').textContent, 'Запустить весь пакет (2)');
  assert.match(document.getElementById('selected-summary').textContent, /Выбрано 2 проверки · разделов: 2/);
  const stored = JSON.parse(window.sessionStorage.getItem('tz-experiment-view:Квартал 7:7.3:doc:tz_20261218093922_9e1990'));
  assert.deepEqual(stored.selectedNodes.sort(), ['ЗИ1|1.1', 'ЗИ1|1.2']);

  click(window, document.getElementById('tz-card'));
  click(window, document.querySelector('#documents-body [data-document="tz"]'));
  await settle();
  assert.doesNotMatch(window.location.href, /document=/);
  assert.equal(document.getElementById('tz-title').textContent, 'ТЗ rev 5 north waterfront');
  assert.equal(document.getElementById('tz-cover-kicker').textContent, 'ТЗ');
  assert.deepEqual(cards(document), ['ТЗ5-0133', 'ТЗ5-0140', 'ТЗ5-0143', 'ТЗ5-0144']);
  assert.equal(window.__demoErrors, undefined);
});

test('проверка документа показывает свой промпт, сохраняет правку и возвращает типовую задачу', async (t) => {
  const requests = [];
  const initialTask = CHECK_DOCUMENT.tasks['ЗИ1-0001'].text;
  const dom = openPage(t, {
    documents: [structuredClone(CHECK_DOCUMENT)],
    onFetch(url, init, method) {
      const path = decodeURIComponent(url.pathname);
      if (path === '/api/document-tasks/ЗИ1-0001' && method === 'PUT') {
        const body = JSON.parse(init.body);
        requests.push({ path, method, body });
        return responseOf(200, {
          documentId: CHECK_DOCUMENT.documentId,
          recordId: 'ЗИ1-0001',
          tasks: { ...structuredClone(CHECK_DOCUMENT.tasks), 'ЗИ1-0001': { text: body.text, typical: false } },
          tasksVersion: 'docv2',
        });
      }
      if (path === '/api/document-tasks/typical/ЗИ1-0001' && method === 'GET') {
        requests.push({ path, method });
        return responseOf(200, { text: 'Что сделать: проверь требование «Звукоизоляция перекрытий по воздушному шуму».' });
      }
      return null;
    },
  });
  await settle();
  const { window } = dom;
  const document = window.document;
  click(window, document.getElementById('tz-card'));
  click(window, document.querySelector('#documents-body [data-document="tz_20261218093922_9e1990"]'));
  await settle();

  click(window, document.querySelector('.check-card[data-record="ЗИ1-0001"] [data-action="show-prompt"]'));
  assert.equal(document.getElementById('prompt-dialog').open, true);
  assert.equal(document.getElementById('prompt-title').textContent, 'Задача агенту · ЗИ1-0001');
  assert.match(document.getElementById('prompt-context').textContent, /Место в документе/);
  assert.equal(document.getElementById('prompt-task-text').value, initialTask);
  assert.match(document.getElementById('prompt-source').textContent, /^своя · tz-demo\/data\/requirement-documents\/tz_20261218093922_9e1990\.json$/);
  document.querySelector('#prompt-dialog [data-action="prompt-preview-toggle"]').click();
  assert.match(document.getElementById('prompt-preview').textContent, /Задача: ЗИ1-0001 · Звукоизоляция перекрытий по воздушному шуму/);
  assert.match(document.getElementById('prompt-preview').textContent, /Требование документа «Проверка звукоизоляции»/);
  assert.match(document.getElementById('prompt-preview').textContent, /Материалы: АР — выпуск \(100 л\.\)/);
  assert.match(document.getElementById('prompt-preview').textContent, /Общая инструкция:/);
  document.querySelector('#prompt-dialog [data-action="prompt-edit"]').click();

  const field = document.getElementById('prompt-task-text');
  field.value = `${field.value} Учти лифтовые шахты.`;
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
  document.querySelector('#prompt-dialog [data-action="prompt-save"]').click();
  await settle();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'PUT');
  assert.equal(requests[0].body.text, `${initialTask} Учти лифтовые шахты.`);
  assert.equal(requests[0].body.version, 'docv1');
  assert.match(document.getElementById('prompt-status').textContent, /Сохранено в tz-demo\/data\/requirement-documents\//);
  assert.equal(document.getElementById('prompt-task-text').value, requests[0].body.text);

  document.querySelector('#prompt-dialog [data-action="prompt-typical"]').click();
  await settle();
  assert.equal(requests[1].path, '/api/document-tasks/typical/ЗИ1-0001');
  assert.equal(document.getElementById('prompt-task-text').value, 'Что сделать: проверь требование «Звукоизоляция перекрытий по воздушному шуму».');
  document.querySelector('#prompt-dialog [data-action="close-prompt"]').click();

  click(window, document.querySelector('.check-card[data-record="ЗИ1-0001"] [data-action="show-report"]'));
  assert.match(document.getElementById('report-body').textContent, /Дословно в документе/);
  assert.match(document.getElementById('report-body').textContent, /воздужному шиму/);
  document.querySelector('#report-dialog [data-action="close-report"]').click();
  assert.equal(window.__demoErrors, undefined);
});

test('пакетный запуск проверок документа идёт через экспериментальный сервер и обновляет результат', async (t) => {
  const sent = [];
  let finished = false;
  const documentsForPage = () => {
    const copy = structuredClone(CHECK_DOCUMENT);
    if (!finished) return copy;
    const record = copy.chapters[0].records[0];
    record.result = RESULT('ЗИ1-0001', 'pass', "Звукоизоляция подтверждена: R'w 52 дБ.", '2026-12-18T10:00:00.000Z');
    record.report = { href: '/api/nw/report?path=%2Fx%2Freport-1.pdf', name: 'Отчёт-1.pdf', ready: true, size: 0 };
    copy.chapters[0].stats.byHouse = { '7.3': { checked: 1, pass: 1, partial: 0, fail: 0, na: 0, nd: 0, pending: 1 } };
    return copy;
  };
  const dom = openPage(t, {
    documents: [structuredClone(CHECK_DOCUMENT)],
    onFetch(url, init, method) {
      const path = decodeURIComponent(url.pathname);
      if (path === '/api/experiment-data') {
        return responseOf(200, { data: DATA, documents: [documentsForPage()], builtAt: 1000, backend: 'http://127.0.0.1:8766' });
      }
      if (path === '/api/experiment-jobs' && method === 'POST') {
        const body = JSON.parse(init.body);
        sent.push(body);
        return responseOf(201, { job: { id: `job-${sent.length}`, recordId: body.recordId, phase: 'queued' } });
      }
      if (path === '/api/experiment-jobs' && method === 'GET' && sent.length) {
        finished = true;
        return responseOf(200, {
          jobs: sent.map((body, index) => ({
            id: `job-${index + 1}`, recordId: body.recordId, phase: 'done', recordUpdated: true,
            reportPath: `/x/report-${index + 1}.pdf`, reportName: `Отчёт-${index + 1}.pdf`, updateNote: '',
          })),
        });
      }
      return null;
    },
  });
  await settle();
  const { window } = dom;
  const document = window.document;
  click(window, document.getElementById('tz-card'));
  click(window, document.querySelector('#documents-body [data-document="tz_20261218093922_9e1990"]'));
  await settle();
  document.getElementById('package-run').click();
  await settle(2300);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent.map((entry) => entry.recordId), ['ЗИ1-0001', 'ЗИ1-0002']);
  assert.equal(sent[0].agentId, 'custom/agent-9');
  assert.equal(sent[0].quarter, 'Квартал 7');
  assert.equal(sent[0].house, '7.3');
  assert.match(sent[0].task, /^Задача: ЗИ1-0001 · Звукоизоляция перекрытий по воздушному шуму/);
  assert.match(sent[0].task, /Требование документа «Проверка звукоизоляции»/);
  assert.match(sent[0].task, /Материалы: АР — выпуск \(100 л\.\)/);
  assert.match(document.getElementById('package-status').textContent, /Пакет завершён · проверено 2 из 2/);
  await settle(120);
  assert.deepEqual([...document.querySelectorAll('#tz-metrics .tz-metric b')].map((node) => node.textContent), ['2', '1', '0']);
  assert.match(document.querySelector('.check-card[data-record="ЗИ1-0001"]').textContent, /Соответствует/);
  assert.match(document.querySelector('.check-card[data-record="ЗИ1-0001"]').textContent, /Звукоизоляция подтверждена/);
  assert.equal(document.getElementById('package-run').textContent, 'Запустить весь пакет (2)');
  assert.equal(window.__demoErrors, undefined);
});

const SYSTEM_DOCS = [
  {
    key: 'ТЗ|tz_doc|v1', group: 'ТЗ', kind: 'tz', file: 'ТЗ по жилым домам. Ревизия 5 от 06.08.2026.pdf',
    version: 'v1', versionLabel: 'ревизия 5', documentId: 'tz_doc', pages: 292, available: true,
  },
  {
    key: 'АР|doc_ar|1', group: 'АР', kind: 'house', file: '21.08_2025-7.3-АР.pdf',
    version: '1', versionLabel: 'v1', documentId: 'doc_ar', sheets: 100, uploadedAt: '08.11.2026 13:18', available: true,
  },
  {
    key: 'ОВ|doc_ov|1', group: 'ОВ', kind: 'house', file: 'missing.pdf',
    version: '1', versionLabel: 'v1', documentId: 'doc_ov', sheets: 12, available: false,
  },
];
const SYSTEM_RESULT = {
  key: 'АР|doc_ar|1', group: 'АР', file: '21.08_2025-7.3-АР.pdf', version: '1', versionLabel: 'v1',
  documentId: 'doc_ar', status: 'done', checkedAt: '2026-12-18T12:00:00.000Z', taskId: 'task-1',
  mentions: 6, total: 3, counts: { active: 1, inactive: 1, notFound: 1 },
  standards: [
    { code: 'ГОСТ 12345-2001', name: '', status: 'not_found', is_active: false, pages: [4] },
    { code: 'СН 2.04.01-2020', name: 'Защита от шума', status: 'active', is_active: true, pages: [1, 2] },
    { code: 'ТКП 45-2.04-153-2009', name: 'Шум и вибрация', status: 'inactive', is_active: false, replacement_code: 'СН 2.04.01-2020', replacement_final: 'СН 2.04.01-2020', pages: [1, 2] },
  ],
};

test('системная проверка: модальное окно делит проверки, документы слева и статусы норм справа', async (t) => {
  let jobPhase = 'idle';
  const runBodies = [];
  const dom = openPage(t, {
    documents: [structuredClone(CHECK_DOCUMENT)],
    onFetch(url, init, method) {
      const path = decodeURIComponent(url.pathname);
      if (path === '/api/standards/state') {
        return responseOf(200, {
          quarter: 'Квартал 7', house: '7.3', documents: SYSTEM_DOCS,
          jobs: jobPhase === 'running'
            ? [{ id: 'std-1', key: 'АР|doc_ar|1', group: 'АР', file: '21.08_2025-7.3-АР.pdf', version: '1', versionLabel: 'v1', phase: 'running', progress: { currentPage: 2, totalPages: 3, found: 5 } }]
            : [],
          results: jobPhase === 'done' ? [SYSTEM_RESULT] : [],
        });
      }
      if (path === '/api/standards/run' && method === 'POST') {
        runBodies.push(JSON.parse(init.body));
        jobPhase = 'running';
        return responseOf(201, { jobs: [{ id: 'std-1', key: 'АР|doc_ar|1', phase: 'queued' }] });
      }
      return null;
    },
  });
  await settle();
  const { window } = dom;
  const document = window.document;
  assert.equal(window.__demoErrors, undefined);

  click(window, document.getElementById('tz-card'));
  const dialog = document.getElementById('documents-dialog');
  assert.equal(dialog.open, true);
  assert.deepEqual([...document.querySelectorAll('#documents-body .documents-group-title')].map((node) => node.textContent), [
    'Системные проверки', 'Пользовательские проверки',
  ]);
  const systemOptions = [...document.querySelectorAll('#documents-body .system-option')];
  assert.equal(systemOptions.length, 1);
  assert.equal(systemOptions[0].dataset.systemCheck, 'standards');
  assert.match(systemOptions[0].textContent, /Проверка актуальности норм/);
  assert.match(systemOptions[0].textContent, /standards\.dev-bim\.com/);
  assert.ok(systemOptions[0].querySelector('.system-cover svg'), 'у системной проверки в окне есть иллюстрация документа');
  assert.deepEqual([...document.querySelectorAll('#documents-body .document-option')].map((node) => node.dataset.document), ['tz', 'tz_20261218093922_9e1990']);

  click(window, systemOptions[0]);
  await settle();
  assert.equal(dialog.open, false);
  assert.match(window.location.href, /system=standards/);
  assert.doesNotMatch(window.location.href, /document=/);
  assert.equal(document.getElementById('tz-title').textContent, 'Проверка актуальности норм');
  assert.equal(document.getElementById('tz-cover-kicker').textContent, 'СН');
  assert.equal(document.getElementById('tz-cover-kicker').hidden, true, 'текст обложки заменён иллюстрацией');
  assert.equal(document.getElementById('tz-cover-art').hidden, false);
  const coverArt = document.querySelector('#tz-cover-art svg');
  assert.ok(coverArt, 'в банере системной проверки — графика документа');
  assert.ok(coverArt.querySelector('path[stroke="#8b99ab"]'), 'серая галочка');
  assert.ok(coverArt.querySelector('path[stroke="#e04646"]'), 'красный крестик');
  assert.equal(document.getElementById('checks-title').textContent, 'Документы');
  assert.equal(document.getElementById('selected-title').textContent, 'статусы проверок');
  assert.equal(document.getElementById('tree').hidden, true, 'дерева проверок в системном виде нет');
  assert.equal(document.getElementById('system-docs').hidden, false);
  assert.equal(document.getElementById('doc-markers').hidden, true);
  assert.equal(document.getElementById('package-run').hidden, true);
  assert.equal(document.getElementById('system-run').hidden, false);
  assert.equal(document.getElementById('system-run').disabled, true);
  const rows = [...document.querySelectorAll('#system-docs [data-system-doc]')];
  assert.deepEqual(rows.map((node) => node.dataset.systemDoc), ['ТЗ|tz_doc|v1', 'АР|doc_ar|1', 'ОВ|doc_ov|1']);
  assert.deepEqual([...document.querySelectorAll('#system-docs .system-doc-group')].map((node) => node.dataset.systemGroup), ['ТЗ', 'АР', 'ОВ']);
  assert.equal(rows[2].disabled, true, 'документ без локального файла не выбирается');
  assert.match(rows[0].textContent, /ревизия 5/);
  assert.match(rows[1].textContent, /21\.08_2025-7\.3-АР\.pdf/);
  assert.match(rows[1].textContent, /не проверен/);
  assert.match(document.getElementById('selected-list').textContent, /Статусы проверок пусты/);
  const runButtons = [...document.querySelectorAll('#system-docs [data-system-run-doc]')];
  assert.deepEqual(runButtons.map((node) => node.textContent), ['Проверить', 'Проверить', 'Проверить']);
  assert.equal(runButtons[2].disabled, true, 'у документа без локального файла нет запуска');

  click(window, rows[1]);
  const pickedRow = document.querySelector('#system-docs [data-system-doc="АР|doc_ar|1"]');
  assert.equal(pickedRow.getAttribute('aria-pressed'), 'true');
  assert.equal(document.getElementById('system-run').disabled, false);
  assert.equal(document.getElementById('system-run').textContent, 'Проверить актуальность (1)');

  document.getElementById('system-run').click();
  await settle(80);
  assert.equal(runBodies.length, 1);
  assert.deepEqual(runBodies[0], { quarter: 'Квартал 7', house: '7.3', documents: ['АР|doc_ar|1'] });
  assert.match(document.getElementById('system-docs').textContent, /проверяется 2\/3/);
  assert.match(document.getElementById('selected-list').textContent, /21\.08_2025-7\.3-АР\.pdf/);
  assert.match(document.getElementById('selected-list').textContent, /стр\. 2 из 3/);
  assert.match(document.getElementById('selected-summary').textContent, /1 в работе/);
  assert.ok(document.getElementById('run-log').classList.contains('is-running'), 'ход проверки идёт с волной');

  jobPhase = 'done';
  await settle(2300);
  assert.match(document.getElementById('selected-list').textContent, /Неактуальные стандарты \(1\)/);
  assert.match(document.getElementById('selected-list').textContent, /ТКП 45-2\.04-153-2009/);
  assert.match(document.getElementById('selected-list').textContent, /Заменён на: СН 2\.04\.01-2020/);
  assert.match(document.getElementById('selected-list').textContent, /стр\. 1, 2/);
  assert.match(document.getElementById('selected-list').textContent, /Не найдены в базе \(1\)/);
  assert.match(document.getElementById('selected-list').textContent, /Действующие стандарты \(1\)/);
  assert.match(document.getElementById('selected-list').textContent, /1 действующих/);
  assert.match(document.getElementById('selected-list').textContent, /1 неактуальных/);
  assert.match(document.getElementById('selected-list').textContent, /1 не найдено/);
  assert.match(document.getElementById('selected-summary').textContent, /Документов: 3 · проверено 1 · с неактуальными 1/);
  assert.match(document.getElementById('system-docs').textContent, /неактуальные: 1/);
  assert.match(document.getElementById('package-status').textContent, /Проверка завершена/);
  const card = document.querySelector('.system-card[data-system-result="АР|doc_ar|1"]');
  assert.ok(card.querySelector('[data-system-run-doc="АР|doc_ar|1"]'), 'в карточке есть кнопка «Проверить»');
  const resultDetails = card.querySelector('details.system-result-details');
  assert.ok(resultDetails, 'выдача проверки в свёрнутом блоке');
  assert.equal(resultDetails.open, false, 'список норм не раскрывается автоматически');
  assert.match(resultDetails.querySelector('summary').textContent, /Список норм \(3\)/);
  const reportButton = card.querySelector('[data-system-report="АР|doc_ar|1"]');
  assert.ok(reportButton, 'в карточке статуса есть кнопка «Отчет»');
  assert.equal(reportButton.textContent, 'Отчет');
  assert.ok(reportButton.classList.contains('report-link'));
  assert.ok(reportButton.closest('.system-card-summary-side'), 'кнопка «Отчет» стоит справа от сводки');
  assert.equal(reportButton.closest('.system-card-actions'), null, 'кнопка «Отчет» не в верхнем ряду действий');
  click(window, reportButton);
  const reportDialog = document.getElementById('report-dialog');
  assert.equal(reportDialog.open, true);
  assert.match(document.getElementById('report-title').textContent, /Отчет проверки актуальности норм · 21\.08_2025-7\.3-АР\.pdf/);
  const reportBody = document.getElementById('report-body');
  assert.match(reportBody.textContent, /Неактуальные стандарты \(1\)/);
  assert.match(reportBody.textContent, /ТКП 45-2\.04-153-2009/);
  assert.match(reportBody.textContent, /Заменён на: СН 2\.04\.01-2020/);
  assert.match(reportBody.textContent, /Действующие стандарты \(1\)/);
  assert.match(reportBody.textContent, /Задание сервиса/);
  assert.match(reportBody.textContent, /task-1/);
  click(window, reportDialog.querySelector('[data-action="close-report"]'));
  assert.equal(reportDialog.open, false);
  const dismiss = card.querySelector('[data-system-dismiss="АР|doc_ar|1"]');
  assert.ok(dismiss, 'в карточке есть крестик удаления из списка проверок');
  assert.equal(dismiss.getAttribute('title'), 'Убрать из списка проверок');

  click(window, dismiss);
  assert.equal(document.querySelector('.system-card[data-system-result="АР|doc_ar|1"]'), null);
  assert.match(document.getElementById('selected-list').textContent, /Статусы проверок пусты/);
  assert.match(document.getElementById('selected-summary').textContent, /Документов: 3 · проверено 0 · с неактуальными 0/);
  assert.match(document.querySelector('#system-docs [data-system-doc="АР|doc_ar|1"]').textContent, /не проверен/);

  const runAr = document.querySelector('#system-docs [data-system-run-doc="АР|doc_ar|1"]');
  assert.equal(runAr.textContent, 'Проверить');
  click(window, runAr);
  await settle(80);
  assert.equal(runBodies.length, 2);
  assert.deepEqual(runBodies[1], { quarter: 'Квартал 7', house: '7.3', documents: ['АР|doc_ar|1'] });
  assert.match(document.getElementById('selected-list').textContent, /стр\. 2 из 3/);
  assert.match(document.getElementById('system-docs').textContent, /Идёт…/);

  click(window, document.getElementById('tz-card'));
  const activeSystem = document.querySelector('#documents-body .system-option');
  assert.equal(activeSystem.getAttribute('aria-pressed'), 'true');
  click(window, document.querySelector('#documents-body [data-document="tz"]'));
  await settle();
  assert.doesNotMatch(window.location.href, /system=/);
  assert.equal(document.getElementById('tree').hidden, false);
  assert.equal(document.getElementById('system-docs').hidden, true);
  assert.equal(document.getElementById('package-run').hidden, false);
  assert.equal(document.getElementById('system-run').hidden, true);
  assert.equal(document.getElementById('selected-title').textContent, 'выбрано');
  assert.match(document.getElementById('tz-title').textContent, /ТЗ rev 5 north waterfront/);
  assert.equal(document.getElementById('tz-cover-art').hidden, true);
  assert.equal(document.getElementById('tz-cover-kicker').hidden, false);
  assert.equal(document.getElementById('documents-dialog').open, false);
  assert.equal(window.__demoErrors, undefined);
});
