// Страница «Итоги проверок» экспериментального интерфейса: реальный журнал прогонов
// из /api/report-runs, фильтры, сортировка, документы и проверки выбранного прогона.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const PAGE = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'reports.html'), 'utf8');
const FIRST_RUN = '2026-12-05-7.3-first-batch';
const SECOND_RUN = '2026-11-26-3.3-demo';
const FIXED_NOW = new Date(2026, 11, 22, 12, 0, 0).getTime();
const PDF_PROTOCOL = '01_Протокол_прогона.pdf';
const PDF_APPENDIX = '02_Приложение_к_протоколу.pdf';

const runFileHref = (runId, ...parts) => `/runs/${encodeURIComponent(runId)}/${parts.map((part) => encodeURIComponent(part)).join('/')}`;
const relativeRunFileHref = (runId, ...parts) => `runs/${encodeURIComponent(runId)}/${parts.map((part) => encodeURIComponent(part)).join('/')}`;

function runsPayload() {
  const firstCheck = {
    id: 'П-01', status: 'не соответствует', tone: 'fail', title: 'Высота потолков МОП',
    domain: 'АР', section: '1.1', requirement: 'Не ниже 2,5 м', found: 'Показано 2,2 м',
    conclusion: 'Не соответствует', sheets: '17', remarks: ['Увеличить высоту'], request: [],
    registry: [{ id: 'ТЗ5-0133', quote: 'Не ниже 2.5м' }],
    targets: [{ id: 'ТЗ5-0133', page: 12, domain: 'АР', section: '1.1' }],
    facts: [
      {
        sheet: '7.3-АР.17',
        text: 'Проёмы 2100 мм',
        crops: [{ id: 'C-01a', caption: 'Ведомость', href: runFileHref(FIRST_RUN, 'crops', 'C-01a.png'), ready: true }],
      },
      {
        sheet: '7.3-АР.18',
        text: 'Потолок 2200 мм',
        crops: [{ id: 'C-02', caption: '', href: relativeRunFileHref(FIRST_RUN, 'crops', 'C-02.png'), ready: true }],
      },
      {
        sheet: '7.3-АР.19',
        text: 'Фрагмент плана',
        crops: [
          { id: 'C-03', caption: 'План этажа', href: runFileHref(FIRST_RUN, 'crops', 'C-03.png'), ready: false },
          { id: 'C-04', caption: 'Внешний адрес', href: 'https://example.com/C-04.png', ready: true },
        ],
      },
    ],
    comparison: { header: ['Требование', 'Факт'], rows: [['2500 мм', '2100 мм']] },
    report: { href: runFileHref(FIRST_RUN, 'checks', 'П-01.pdf'), name: 'П-01.pdf', ready: true, size: 1024 },
  };
  const secondCheck = {
    id: 'П-02', status: 'соответствует', tone: 'pass', title: 'Нумерация квартир',
    domain: 'АР', section: '1.2', requirement: 'Слева направо',
    found: 'Выполнено\n\n**Вердикт: соответствует.**\n\n| ID | Статус |\n|---|---|\n| H-1 | OK |\n\n- Пункт первый\n- Пункт второй\n\n![Кроп C01](<C:\\Users\\Lenovo\\.dsh-north-waterfront\\attachments\\v1\\objects\\80\\abc123>)\n\n<script>alert(1)</script>',
    conclusion: 'Соответствует', sheets: '7–15', remarks: [], request: ['Прислать план этажа'],
    registry: [{ id: 'ТЗ5-0144', quote: 'Слева направо' }],
    targets: [{ id: 'ТЗ5-0144', page: 13, domain: 'АР', section: '1.2' }],
    facts: [], comparison: null,
    report: { href: relativeRunFileHref(FIRST_RUN, 'checks', 'П-02.pdf'), name: 'П-02.pdf', ready: true, size: 512 },
  };
  const passingCheck = (id, title, reportReady = true) => ({
    id, status: 'соответствует', tone: 'pass', title,
    domain: 'КР', section: '2.1', requirement: 'Требование', found: 'Выполнено',
    conclusion: 'Соответствует', sheets: '3', remarks: [], request: [],
    registry: [{ id: `ТЗ-${id}`, quote: 'Цитата' }],
    targets: [{ id: `ТЗ-${id}`, page: 4, domain: 'КР', section: '2.1' }],
    facts: [], comparison: null,
    report: reportReady
      ? { href: relativeRunFileHref(SECOND_RUN, 'checks', `${id}.pdf`), name: `${id}.pdf`, ready: true, size: 128 }
      : { href: null, name: null, ready: false, size: null },
  });

  return {
    runs: [
      {
        id: FIRST_RUN, date: '05.12.2026', time: '14:42', rev: 5,
        object: 'Дом 7.3', complex: 'Квартал 7', tz: 'ТЗ, ревизия 5',
        checks: 2, hasRemarks: true,
        statusCounts: [
          { label: 'соответствует', count: 1, tone: 'pass' },
          { label: 'не соответствует', count: 1, tone: 'fail' },
          { label: 'частично', count: 0, tone: 'warn' },
          { label: 'не проверено', count: 0, tone: 'nd' },
        ],
        checkItems: [firstCheck, secondCheck],
        sections: [],
        passRate: 50,
        coverage: { checked: 2, registry: 2, blocking: 0, blockingChecked: 0, blockingCoverage: 0, configured: 2 },
        byDomain: [{ domain: 'АР', total: 2, pass: 1, fail: 1, partial: 0, unchecked: 0 }],
        byClass: [],
        problems: [{ id: 'П-01', title: 'Высота потолков МОП', status: 'не соответствует', tone: 'fail', domain: 'АР', section: '1.1', cls: '', recordId: 'ТЗ5-0133' }],
        documents: [
          { kind: 'protocol', kindLabel: 'Протокол', title: 'Протокол прогона', name: PDF_PROTOCOL, href: relativeRunFileHref(FIRST_RUN, PDF_PROTOCOL), ready: true, size: 100085 },
          { kind: 'appendix', kindLabel: 'Приложение', title: 'Приложение к протоколу', name: PDF_APPENDIX, href: relativeRunFileHref(FIRST_RUN, PDF_APPENDIX), ready: true, size: 1997412 },
        ],
        quarter: 'Квартал 7', house: '7.3',
      },
      {
        id: SECOND_RUN, date: '26.11.2026', time: '10:30', rev: 4,
        object: 'Дом 3.3', complex: 'Квартал 3', tz: 'ТЗ, ревизия 4',
        checks: 3, hasRemarks: false,
        statusCounts: [
          { label: 'соответствует', count: 3, tone: 'pass' },
          { label: 'не соответствует', count: 0, tone: 'fail' },
          { label: 'частично', count: 0, tone: 'warn' },
          { label: 'не проверено', count: 0, tone: 'nd' },
        ],
        checkItems: [
          passingCheck('П-03', 'Проверка кровли'),
          passingCheck('П-04', 'Проверка фасада', false),
          passingCheck('П-05', 'Проверка входных групп'),
        ],
        sections: [],
        passRate: 100,
        coverage: { checked: 3, registry: 3, blocking: 0, blockingChecked: 0, blockingCoverage: 0, configured: 3 },
        byDomain: [{ domain: 'КР', total: 3, pass: 3, fail: 0, partial: 0, unchecked: 0 }],
        byClass: [],
        problems: [],
        documents: [
          { kind: 'protocol', kindLabel: 'Протокол', title: 'Протокол прогона', name: PDF_PROTOCOL, href: relativeRunFileHref(SECOND_RUN, PDF_PROTOCOL), ready: true, size: 644 },
          { kind: 'appendix', kindLabel: 'Приложение', title: 'Приложение к протоколу', name: PDF_APPENDIX, href: relativeRunFileHref(SECOND_RUN, PDF_APPENDIX), ready: false, size: null },
        ],
        quarter: 'Квартал 3', house: '3.3',
      },
    ],
  };
}

function openPage(t, { fetch: fetchImpl, now = FIXED_NOW, deletion = false, deleteCheckFails = false } = {}) {
  const requests = [];
  const respond = fetchImpl ?? (deletion || deleteCheckFails
    ? deletionBackend({ failCheck: deleteCheckFails }).respond
    : async (url) => {
      if (url === '/api/report-runs') return { ok: true, status: 200, json: async () => runsPayload() };
      return { ok: false, status: 404, json: async () => ({ error: `неизвестный маршрут ${url}` }) };
    });
  const dom = new JSDOM(PAGE, {
    url: 'http://127.0.0.1:8770/reports.html',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      window.Date.now = () => now;
      window.fetch = async (url, options = {}) => {
        requests.push({ url: String(url), method: options.method ?? 'GET', options });
        return respond(url, options);
      };
      if (window.HTMLDialogElement && !window.HTMLDialogElement.prototype.showModal) {
        window.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
        window.HTMLDialogElement.prototype.close = function close() {
          const wasOpen = this.open;
          this.open = false;
          if (wasOpen) this.dispatchEvent(new window.Event('close'));
        };
      }
    },
  });
  t.after(() => dom.window.close());
  return { window: dom.window, requests, dom };
}

const waitFor = async (predicate) => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('условие не выполнилось');
};

const rows = (document) => [...document.querySelectorAll('.run-row')].map((node) => node.dataset.runId);
const change = (window, element, value, type = 'change') => {
  element.value = value;
  element.dispatchEvent(new window.Event(type, { bubbles: true }));
};
const click = (window, node) => node.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
const ddOf = (root, label) => {
  const dt = [...root.querySelectorAll('dt')].find((node) => node.textContent === label);
  return dt?.nextElementSibling?.textContent ?? null;
};
const docLinks = (row) => [...row.querySelectorAll('a.btn')].map((link) => ({
  href: link.getAttribute('href'),
  target: link.getAttribute('target'),
  download: link.getAttribute('download'),
  text: link.textContent.trim(),
}));

test('страница загружает реальный журнал и показывает данные прогонов', async (t) => {
  const { window, requests } = openPage(t);
  const { document } = window;
  await waitFor(() => document.querySelectorAll('.run-row').length === 2);
  assert.equal(window.__demoErrors, undefined, 'скрипт страницы отрабатывает без ошибок');
  assert.equal(document.querySelector('.page-nav').getAttribute('aria-label'), 'Разделы страницы');
  assert.equal(document.querySelector('.page-nav a[aria-current="page"]').textContent.trim(), 'Итоги');
  assert.equal(document.querySelector('.topbar .system-title').textContent, 'Проверка проектной документации по чек-листу', 'заголовок шапки как на странице «Проверки»');
  assert.equal(window.getComputedStyle(document.querySelector('.topbar .system-title')).textTransform, 'none', 'заголовок шапки набирается без капса');
  assert.deepEqual([...document.querySelector('.topbar-main-row').children].map((node) => node.className || node.id), ['topbar-left', 'system-title', 'app-version', 'page-nav']);
  assert.ok(document.querySelector('.topbar-art'), 'чертёжный узор шапки един на всех страницах');
  assert.equal(document.querySelector('.topbar .object-pick'), null, 'выбор квартала и дома остаётся только на первой странице');
  assert.equal(document.querySelector('.brand-sep'), null);
  assert.equal(document.querySelector('.topbar-brand-row .devbim-brand').textContent, 'DevBIM', 'эмблема DevBIM по центру сверху');
  assert.equal(document.querySelector('.topbar .app-version').textContent, 'version 0.7', 'под заголовком шапки указана версия');
  assert.equal(document.querySelector('.demo-badge'), null, 'признак демо-данных удалён');
  assert.doesNotMatch(document.body.textContent, /демо-данн/i, 'текста о демо-данных нет');
  assert.equal(document.querySelector('.summary'), null, 'верхней сводки со статистикой нет');
  assert.equal(document.getElementById('result-count').textContent, 'Показано 2 из 2');
  assert.deepEqual(rows(document), [FIRST_RUN, SECOND_RUN]);
  assert.deepEqual([...document.querySelectorAll('#filter-house option')].map((node) => node.textContent), ['Все дома', 'Квартал 3 · дом 3.3', 'Квартал 7 · дом 7.3']);
  assert.deepEqual([...document.querySelectorAll('#filter-section option')].map((node) => node.textContent), ['Все разделы', 'АР', 'КР']);
  assert.equal(document.getElementById('reset-filters').disabled, true, 'без фильтров сброс неактивен');
  assert.deepEqual(requests.map((request) => request.url), ['/api/report-runs'], 'журнал читается только из /api/report-runs');
  assert.equal(requests[0].options.cache, 'no-store');

  const first = document.querySelector('.run-row');
  assert.equal(first.dataset.runId, FIRST_RUN);
  assert.equal(first.querySelector('.run-number').textContent, `Пакет ${FIRST_RUN}`);
  assert.equal(first.querySelector('.run-date').textContent, '05.12.2026 · 14:42');
  assert.equal(first.querySelector('.run-date').getAttribute('datetime'), '2026-12-05T14:42');
  assert.equal(first.querySelector('.run-house').textContent, 'Квартал 7 · дом 7.3');
  assert.equal(first.querySelector('.run-tz').textContent, 'ТЗ, ревизия 5');
  assert.deepEqual([...first.querySelectorAll('.section-chip')].map((node) => node.textContent), ['АР']);
  assert.equal(first.querySelector('.run-total').textContent.replace(/\s+/g, ' ').trim(), '2 проверки');
  assert.equal(first.querySelector('.run-share').textContent, '50% ок');
  assert.deepEqual([...first.querySelectorAll('.status-pill')].map((node) => node.textContent.replace(/\s+/g, ' ').trim()), ['1 ок', '0 частично', '1 не ок', '0 не проверено']);
  assert.equal(first.querySelector('.verdict').textContent, 'С замечаниями');
  assert.equal(first.querySelector('.verdict').className, 'verdict is-warn');
  assert.equal(first.querySelector('.run-meta').textContent, 'Готово 2 из 2');
  assert.doesNotMatch(first.querySelector('.run-meta').textContent, /мин/);
  assert.equal(first.querySelector('.result-bar').getAttribute('role'), 'img');
  assert.match(first.querySelector('.result-bar').getAttribute('aria-label'), /ок 1, частично 0, не ок 1, не проверено 0 из 2/);

  const second = document.querySelectorAll('.run-row')[1];
  assert.equal(second.dataset.runId, SECOND_RUN);
  assert.equal(second.querySelector('.run-number').textContent, `Пакет ${SECOND_RUN}`);
  assert.equal(second.querySelector('.run-date').textContent, '26.11.2026 · 10:30');
  assert.equal(second.querySelector('.run-date').getAttribute('datetime'), '2026-11-26T10:30');
  assert.equal(second.querySelector('.run-house').textContent, 'Квартал 3 · дом 3.3');
  assert.equal(second.querySelector('.run-tz').textContent, 'ТЗ, ревизия 4');
  assert.deepEqual([...second.querySelectorAll('.section-chip')].map((node) => node.textContent), ['КР']);
  assert.equal(second.querySelector('.run-total').textContent.replace(/\s+/g, ' ').trim(), '3 проверки');
  assert.equal(second.querySelector('.run-share').textContent, '100% ок');
  assert.deepEqual([...second.querySelectorAll('.status-pill')].map((node) => node.textContent.replace(/\s+/g, ' ').trim()), ['3 ок', '0 частично', '0 не ок', '0 не проверено']);
  assert.equal(second.querySelector('.verdict').textContent, 'Без замечаний');
  assert.equal(second.querySelector('.verdict').className, 'verdict is-clean');
  assert.equal(second.querySelector('.run-meta').textContent, 'Готово 1 из 2');
});

test('сортировка переключает поля и направление', async (t) => {
  const { window } = openPage(t);
  const { document } = window;
  await waitFor(() => document.querySelectorAll('.run-row').length === 2);
  const sortButton = (field) => document.querySelector(`.sort-btn[data-sort="${field}"]`);

  assert.equal(sortButton('date').getAttribute('aria-pressed'), 'true');
  assert.equal(sortButton('date').classList.contains('is-desc'), true);
  click(window, sortButton('date'));
  assert.deepEqual(rows(document), [SECOND_RUN, FIRST_RUN], 'повторное нажатие меняет направление');
  assert.equal(sortButton('date').classList.contains('is-desc'), false);

  click(window, sortButton('house'));
  assert.equal(sortButton('house').getAttribute('aria-pressed'), 'true');
  assert.equal(sortButton('date').getAttribute('aria-pressed'), 'false');
  assert.deepEqual(rows(document), [SECOND_RUN, FIRST_RUN], 'сначала Квартал 3, внутри дома новые сверху');
  click(window, sortButton('house'));
  assert.deepEqual(rows(document), [FIRST_RUN, SECOND_RUN], 'обратный порядок домов');

  click(window, sortButton('section'));
  assert.deepEqual(rows(document), [FIRST_RUN, SECOND_RUN], 'сортировка по первому разделу');
  click(window, sortButton('checks'));
  assert.deepEqual(rows(document), [SECOND_RUN, FIRST_RUN], 'по числу проверок по убыванию');
  click(window, sortButton('fail'));
  assert.deepEqual(rows(document), [FIRST_RUN, SECOND_RUN], 'по числу не ок');
});

test('фильтры по дому, разделу, результату и поиск работают вместе', async (t) => {
  const { window } = openPage(t);
  const { document } = window;
  await waitFor(() => document.querySelectorAll('.run-row').length === 2);

  change(window, document.getElementById('filter-house'), 'Квартал 3|3.3');
  assert.deepEqual(rows(document), [SECOND_RUN]);
  assert.equal(document.getElementById('result-count').textContent, 'Показано 1 из 2');
  assert.equal(document.getElementById('reset-filters').disabled, false);

  click(window, document.getElementById('reset-filters'));
  assert.deepEqual(rows(document), [FIRST_RUN, SECOND_RUN]);
  assert.equal(document.getElementById('filter-house').value, '');
  assert.equal(document.getElementById('reset-filters').disabled, true);

  change(window, document.getElementById('filter-section'), 'КР');
  assert.deepEqual(rows(document), [SECOND_RUN], 'раздел КР отбирает прогоны, где он входит в byDomain');
  change(window, document.getElementById('filter-section'), 'АР');
  assert.deepEqual(rows(document), [FIRST_RUN]);
  change(window, document.getElementById('filter-section'), '');
  assert.deepEqual(rows(document), [FIRST_RUN, SECOND_RUN]);

  change(window, document.getElementById('filter-result'), 'clean');
  assert.deepEqual(rows(document), [SECOND_RUN], 'без замечаний — только полностью соответствующие прогоны');
  change(window, document.getElementById('filter-result'), 'remarks');
  assert.deepEqual(rows(document), [FIRST_RUN]);
  change(window, document.getElementById('filter-result'), 'stopped');
  assert.deepEqual(rows(document), []);
  assert.equal(document.getElementById('empty-state').hidden, false);
  change(window, document.getElementById('filter-result'), '');
  assert.deepEqual(rows(document), [FIRST_RUN, SECOND_RUN]);

  change(window, document.getElementById('search'), '  ДОМ 7.3  ', 'input');
  assert.deepEqual(rows(document), [FIRST_RUN], 'поиск без учёта регистра и пробелов находит пакет дома 7.3');
  change(window, document.getElementById('search'), 'кр', 'input');
  assert.deepEqual(rows(document), [SECOND_RUN], 'поиск находит прогоны с разделом КР');
  change(window, document.getElementById('search'), `пакет ${FIRST_RUN}`, 'input');
  assert.deepEqual(rows(document), [FIRST_RUN]);
  click(window, document.getElementById('reset-filters'));
  assert.equal(document.getElementById('search').value, '');
  assert.deepEqual(rows(document), [FIRST_RUN, SECOND_RUN]);
});

test('фильтр периода считается от текущего времени', async (t) => {
  const { window } = openPage(t);
  const { document } = window;
  await waitFor(() => document.querySelectorAll('.run-row').length === 2);
  const period = document.getElementById('filter-period');
  assert.deepEqual([...period.options].map((node) => node.textContent), ['За всё время', 'За последние 24 часа', 'За последнюю неделю', 'За последний месяц']);

  change(window, period, '24h');
  assert.deepEqual(rows(document), [], 'за 24 часа от 22.12.2026 прогонов нет');
  assert.equal(document.getElementById('result-count').textContent, 'Показано 0 из 2');
  assert.equal(document.getElementById('empty-state').hidden, false);
  assert.equal(document.getElementById('journal-state').hidden, true);
  assert.equal(document.getElementById('reset-filters').disabled, false);

  change(window, period, '7d');
  assert.deepEqual(rows(document), [], 'за неделю от 22.12.2026 прогонов нет');

  change(window, period, '30d');
  assert.deepEqual(rows(document), [FIRST_RUN, SECOND_RUN], 'за месяц попадают оба прогона');
  assert.equal(document.getElementById('result-count').textContent, 'Показано 2 из 2');
  assert.equal(document.getElementById('empty-state').hidden, true);

  click(window, document.querySelector('.sort-btn[data-sort="date"]'));
  assert.deepEqual(rows(document), [SECOND_RUN, FIRST_RUN], 'период сочетается с сортировкой по дате');

  click(window, document.getElementById('reset-filters'));
  assert.equal(period.value, '');
  assert.equal(document.getElementById('result-count').textContent, 'Показано 2 из 2');
  assert.equal(document.getElementById('reset-filters').disabled, true);
});

test('кнопка «Отчеты» открывает документы выбранного прогона', async (t) => {
  const { window } = openPage(t);
  const { document } = window;
  await waitFor(() => document.querySelectorAll('.run-row').length === 2);
  const dialog = document.getElementById('reports-dialog');
  assert.equal(document.getElementById('reports-open'), null, 'общей кнопки в шапке нет');
  assert.equal(document.querySelectorAll('.run-report-btn').length, 2, 'у каждого прогона своя кнопка «Отчеты»');
  assert.deepEqual([...document.querySelectorAll('.run-report-btn')].map((node) => node.textContent.trim()), ['Отчеты', 'Отчеты']);
  assert.equal(dialog.open, false);

  const firstButton = document.querySelector(`.run-row[data-run-id="${FIRST_RUN}"] .run-report-btn`);
  assert.equal(firstButton.getAttribute('aria-label'), `Отчеты пакета ${FIRST_RUN}`);
  assert.equal(firstButton.closest('.run-cell-action'), document.querySelector(`.run-row[data-run-id="${FIRST_RUN}"] .run-cell-action`), 'кнопка стоит справа в строке пакета');
  click(window, firstButton);
  assert.equal(dialog.open, true, 'клик открывает модальное окно');
  assert.equal(dialog.querySelector('.reports-note'), null, 'демонстрационного предупреждения нет');
  assert.equal(dialog.getAttribute('aria-describedby'), null);
  assert.equal(document.getElementById('reports-title').textContent, `Отчеты пакета ${FIRST_RUN}`);
  assert.equal(document.getElementById('reports-verdict').textContent, 'С замечаниями');
  assert.equal(document.getElementById('reports-verdict').className, 'verdict is-warn');
  assert.equal(document.getElementById('reports-meta').textContent, '05.12.2026 · 14:42 · Квартал 7 · дом 7.3');
  const summaryItems = [...dialog.querySelectorAll('.reports-summary-item')];
  assert.deepEqual(summaryItems.map((node) => node.querySelector('dt').textContent), ['Документ требований', 'Разделы', 'Проверки']);
  assert.equal(summaryItems[0].querySelector('dd').textContent, 'ТЗ, ревизия 5');
  assert.deepEqual([...summaryItems[1].querySelectorAll('.section-chip')].map((node) => node.textContent), ['АР']);
  assert.equal(summaryItems[2].querySelector('dd').textContent, '2 проверки · 50% ок');
  const cards = [...dialog.querySelectorAll('#reports-list .report-card')];
  assert.equal(cards.length, 1, 'окно показывает документы только выбранного прогона');
  assert.equal(cards[0].dataset.runId, FIRST_RUN);
  assert.equal(cards[0].querySelector('.report-card-title').textContent, 'Документы пакета');
  assert.equal(cards[0].querySelector('.report-card-meta').textContent, 'Готово 3 из 3');
  assert.equal(cards[0].querySelectorAll('.report-doc-icon').length, 3, 'у каждого документа своя иконка PDF');
  assert.deepEqual([...cards[0].querySelectorAll('.report-doc-type')].map((node) => node.textContent), ['Протокол прогона', 'Приложение к протоколу', 'Размеченный PDF']);
  assert.deepEqual([...cards[0].querySelectorAll('.report-doc-file')].map((node) => node.textContent), [PDF_PROTOCOL, PDF_APPENDIX, `Размеченный_${FIRST_RUN}.pdf`]);
  assert.deepEqual([...cards[0].querySelectorAll('.report-doc-state')].map((node) => node.textContent), ['PDF готов', 'PDF готов', 'PDF готов']);
  assert.equal(cards[0].querySelectorAll('button.btn-sm:disabled').length, 0);
  const docs = cards[0].querySelectorAll('.report-doc');
  assert.deepEqual(docLinks(docs[0]), [
    { href: runFileHref(FIRST_RUN, PDF_PROTOCOL), target: '_blank', download: null, text: 'Открыть' },
    { href: runFileHref(FIRST_RUN, PDF_PROTOCOL), target: null, download: PDF_PROTOCOL, text: 'Скачать' },
  ], 'протокол открывается и скачивается по локальной ссылке runs');
  assert.deepEqual(docLinks(docs[1]), [
    { href: runFileHref(FIRST_RUN, PDF_APPENDIX), target: '_blank', download: null, text: 'Открыть' },
    { href: runFileHref(FIRST_RUN, PDF_APPENDIX), target: null, download: PDF_APPENDIX, text: 'Скачать' },
  ]);
  const annotatedLinks = docLinks(docs[2]);
  assert.equal(annotatedLinks.length, 2, 'размеченный PDF прогона открывается и скачивается');
  assert.equal(annotatedLinks[0].href, `/api/annotated-pdf?package=${encodeURIComponent(FIRST_RUN)}&inline=1`);
  assert.equal(annotatedLinks[0].target, '_blank');
  assert.equal(annotatedLinks[0].text, 'Открыть');
  assert.equal(annotatedLinks[1].href, `/api/annotated-pdf?package=${encodeURIComponent(FIRST_RUN)}`);
  assert.equal(annotatedLinks[1].download, `Размеченный_${FIRST_RUN}.pdf`);
  assert.equal(annotatedLinks[1].text, 'Скачать');

  click(window, document.getElementById('reports-close'));
  assert.equal(dialog.open, false, 'кнопка «Закрыть» закрывает окно');

  document.getElementById('reports-body').scrollTop = 160;
  click(window, document.querySelector(`.run-row[data-run-id="${SECOND_RUN}"] .run-report-btn`));
  assert.equal(dialog.open, true);
  assert.equal(document.getElementById('reports-body').scrollTop, 0, 'повторное открытие начинает окно с верхнего края');
  assert.equal(document.getElementById('reports-title').textContent, `Отчеты пакета ${SECOND_RUN}`);
  assert.equal(document.getElementById('reports-verdict').textContent, 'Без замечаний');
  assert.equal(document.getElementById('reports-verdict').className, 'verdict is-clean');
  assert.equal(document.getElementById('reports-meta').textContent, '26.11.2026 · 10:30 · Квартал 3 · дом 3.3');
  assert.equal(dialog.querySelector('#reports-list .report-card-meta').textContent, 'Готово 2 из 3');
  assert.deepEqual([...dialog.querySelectorAll('.report-doc-state')].map((node) => node.textContent), ['PDF готов', 'PDF не сформирован', 'PDF готов'], 'у прогона без приложения видно отсутствие PDF');
  assert.equal(dialog.querySelector('.report-doc-state.is-missing'), dialog.querySelectorAll('.report-doc-state')[1]);
  const missingDoc = dialog.querySelectorAll('.report-doc')[1];
  assert.equal(missingDoc.classList.contains('is-missing'), true, 'отсутствующий документ помечен в строке');
  const disabledDocs = [...missingDoc.querySelectorAll('button.btn-sm:disabled')];
  assert.equal(disabledDocs.length, 2, 'кнопки отсутствующего PDF недоступны');
  assert.deepEqual(disabledDocs.map((node) => node.title), ['PDF не сформирован', 'PDF не сформирован']);
  assert.equal(missingDoc.querySelectorAll('a.btn').length, 0);
  assert.equal(dialog.querySelectorAll('.report-doc')[2].querySelector('a.btn-primary').getAttribute('href'), `/api/annotated-pdf?package=${encodeURIComponent(SECOND_RUN)}`, 'размеченный PDF прогона доступен и без приложения');
  click(window, dialog);
  assert.equal(dialog.open, false, 'клик по фону закрывает окно');

  change(window, document.getElementById('filter-section'), 'КР');
  assert.deepEqual(rows(document), [SECOND_RUN]);
  click(window, document.querySelector(`.run-row[data-run-id="${SECOND_RUN}"] .run-report-btn`));
  assert.equal(document.getElementById('reports-title').textContent, `Отчеты пакета ${SECOND_RUN}`, 'кнопки работают после перерисовки списка фильтрами');
});

test('окно показывает проверки выбранного прогона и их подробные отчёты', async (t) => {
  const { window } = openPage(t);
  const { document } = window;
  await waitFor(() => document.querySelectorAll('.run-row').length === 2);
  const dialog = document.getElementById('reports-dialog');
  const checkDialog = document.getElementById('check-dialog');

  click(window, document.querySelector(`.run-row[data-run-id="${FIRST_RUN}"] .run-report-btn`));
  await waitFor(() => document.querySelectorAll('#check-docs .check-doc').length === 2);
  assert.equal(window.__demoErrors, undefined, 'проверки прогона отрисовываются без ошибок');
  const section = document.querySelector('#check-docs .report-card');
  assert.equal(section.querySelector('.report-card-title').textContent, 'Документы проверок');
  assert.equal(section.querySelector('.report-card-meta').textContent, '2 проверки');
  const cards = [...section.querySelectorAll('.check-doc')];
  assert.deepEqual(cards.map((node) => node.dataset.checkId), ['П-01', 'П-02'], 'сначала проверки с замечаниями');

  const first = cards[0];
  assert.equal(first.querySelector('.check-doc-id').textContent, 'П-01');
  assert.equal(first.querySelector('.check-doc-title').textContent, 'Высота потолков МОП');
  assert.equal(first.querySelector('.check-doc-fact').textContent, 'Не соответствует');
  assert.equal(first.querySelector('.verdict').textContent, 'не соответствует');
  assert.equal(first.querySelector('.verdict').className, 'verdict is-fail');
  assert.deepEqual([...first.querySelectorAll('.check-doc-targets .tag')].map((node) => node.textContent), ['ТЗ5-0133 · стр. 12']);
  assert.equal(first.querySelector('.tag.approval'), null, 'поля согласования в реальной проверке нет');
  assert.equal(first.querySelector('.check-doc-time'), null);
  const firstLinks = [...first.querySelectorAll('.check-doc-actions a')];
  assert.equal(firstLinks.length, 1, 'у проверки один PDF — отчёт по проверке');
  assert.equal(firstLinks[0].getAttribute('href'), runFileHref(FIRST_RUN, 'checks', 'П-01.pdf'));
  assert.equal(firstLinks[0].getAttribute('download'), 'П-01.pdf');
  assert.equal(firstLinks[0].textContent.trim(), 'Отчет по проверке');
  assert.doesNotMatch(first.querySelector('.check-doc-actions').textContent, /Размеченный/, 'размеченный PDF вынесен в документы прогона');

  assert.equal(cards[1].querySelector('.tag.approval'), null);
  assert.equal(cards[1].querySelector('.verdict').textContent, 'соответствует');
  assert.equal(cards[1].querySelector('.verdict').className, 'verdict is-clean');
  assert.equal(cards[1].querySelector('.check-doc-actions a').getAttribute('href'), runFileHref(FIRST_RUN, 'checks', 'П-02.pdf'), 'относительный href отчёта приводится к абсолютному');

  click(window, first.querySelector('[data-action="open-check"]'));
  assert.equal(checkDialog.open, true, 'кнопка «Отчет» открывает окно проверки');
  assert.equal(document.getElementById('check-dialog-title').textContent, 'Отчет проверки · П-01');
  assert.equal(document.getElementById('check-dialog-verdict').textContent, 'не соответствует');
  assert.equal(document.getElementById('check-dialog-verdict').className, 'verdict is-fail');
  assert.equal(document.getElementById('check-dialog-meta').textContent, 'АР · п. 1.1');
  const body = document.getElementById('check-dialog-body');
  assert.equal(ddOf(body, 'ID'), 'П-01');
  assert.equal(ddOf(body, 'Статус'), 'не соответствует');
  assert.equal(ddOf(body, 'Листы'), '17');
  assert.equal(body.querySelector('[data-field="requirement"] .check-answer').textContent.trim(), 'Не ниже 2,5 м');
  assert.equal(body.querySelector('[data-field="found"] .check-answer').textContent.trim(), 'Показано 2,2 м');
  assert.equal(body.querySelector('[data-field="conclusion"] .check-answer').textContent.trim(), 'Не соответствует');
  const targetsText = body.querySelector('[data-field="targets"]').textContent;
  assert.match(targetsText, /ТЗ5-0133/);
  assert.match(targetsText, /стр\. 12/);
  const registryText = body.querySelector('[data-field="registry"]').textContent;
  assert.match(registryText, /ТЗ5-0133/);
  assert.match(registryText, /Не ниже 2\.5м/);
  const comparison = body.querySelector('[data-field="comparison"] table');
  assert.deepEqual([...comparison.querySelectorAll('thead th')].map((node) => node.textContent), ['Требование', 'Факт']);
  assert.deepEqual([...comparison.querySelectorAll('tbody tr')].map((row) => [...row.children].map((cell) => cell.textContent)), [['2500 мм', '2100 мм']]);
  const facts = body.querySelector('[data-field="facts"]');
  assert.match(facts.textContent, /Лист 7\.3-АР\.17/);
  assert.match(facts.textContent, /Проёмы 2100 мм/);
  assert.match(facts.textContent, /Лист 7\.3-АР\.18/);
  assert.match(facts.textContent, /Потолок 2200 мм/);
  assert.match(facts.textContent, /Лист 7\.3-АР\.19/);
  assert.match(facts.textContent, /Фрагмент плана/);
  const cropImages = [...facts.querySelectorAll('figure img')];
  assert.deepEqual(cropImages.map((image) => image.getAttribute('src')), [
    runFileHref(FIRST_RUN, 'crops', 'C-01a.png'),
    runFileHref(FIRST_RUN, 'crops', 'C-02.png'),
  ], 'вырезки берутся только из crop.href локального runs/');
  assert.deepEqual(cropImages.map((image) => image.getAttribute('alt')), ['Ведомость', 'C-02'], 'alt — подпись или идентификатор вырезки');
  assert.deepEqual([...facts.querySelectorAll('figcaption')].map((node) => node.textContent), ['Ведомость', 'План этажа']);
  assert.deepEqual([...facts.querySelectorAll('.crop-missing')].map((node) => node.textContent), ['Вырезка C-03 недоступна'], 'вырезка без файла не превращается в битую картинку');
  assert.equal(facts.querySelector('img[src*="example.com"]'), null, 'внешний адрес вырезки отклонён');
  assert.equal(facts.querySelector('a[href*="example.com"]'), null, 'внешняя ссылка вырезки отклонена');
  assert.match(body.querySelector('[data-field="remarks"]').textContent, /Увеличить высоту/);
  assert.equal(body.querySelector('[data-field="request"]'), null, 'пустой request не выдумывается');

  click(window, document.getElementById('check-dialog-close'));
  assert.equal(checkDialog.open, false, 'окно проверки закрывается кнопкой');
  click(window, first.querySelector('[data-action="open-check"]'));
  click(window, checkDialog);
  assert.equal(checkDialog.open, false, 'окно проверки закрывается кликом по фону');

  click(window, first.querySelector('[data-action="open-check"]'));
  assert.equal(checkDialog.open, true);
  click(window, document.getElementById('reports-close'));
  assert.equal(dialog.open, false);
  assert.equal(checkDialog.open, false, 'вместе с окном пакета закрывается и окно проверки');

  click(window, document.querySelector(`.run-row[data-run-id="${FIRST_RUN}"] .run-report-btn`));
  click(window, document.querySelector('#check-docs .check-doc[data-check-id="П-02"] [data-action="open-check"]'));
  assert.equal(checkDialog.open, true);
  assert.equal(document.getElementById('check-dialog-title').textContent, 'Отчет проверки · П-02');
  assert.equal(document.getElementById('check-dialog-verdict').textContent, 'соответствует');
  assert.equal(document.getElementById('check-dialog-verdict').className, 'verdict is-clean');
  assert.equal(document.getElementById('check-dialog-meta').textContent, 'АР · п. 1.2');
  const secondBody = document.getElementById('check-dialog-body');
  const answer = secondBody.querySelector('[data-field="found"] .check-answer');
  assert.ok(answer.querySelector('p strong'), 'жирный текст markdown отрисован');
  assert.equal(answer.querySelector('p strong').textContent, 'Вердикт: соответствует.');
  assert.equal(answer.querySelectorAll('.md-table-wrap table').length, 1, 'таблица markdown отрисована');
  assert.deepEqual([...answer.querySelectorAll('thead th')].map((node) => node.textContent), ['ID', 'Статус']);
  assert.equal(answer.querySelector('tbody tr td').textContent, 'H-1');
  assert.equal(answer.querySelector('tbody mark').textContent, 'OK', 'статусы в таблице подсвечены');
  assert.deepEqual([...answer.querySelectorAll('ul li')].map((node) => node.textContent), ['Пункт первый', 'Пункт второй']);
  const image = answer.querySelector('img[data-attachment="1"]');
  assert.ok(image, 'картинка вложения из ответа отрисована');
  assert.equal(image.getAttribute('alt'), 'Кроп C01');
  assert.equal(image.getAttribute('src'), `/api/nw/attachment?path=${encodeURIComponent('C:/Users/Lenovo/.dsh-north-waterfront/attachments/v1/objects/80/abc123')}`);
  assert.equal(answer.querySelector('script'), null, 'HTML из ответа не исполняется');
  assert.match(answer.textContent, /<script>alert\(1\)<\/script>/, 'HTML из ответа показан текстом');
  assert.doesNotMatch(answer.textContent, /\*\*Вердикт/, 'сырая markdown-разметка не показывается');
  assert.match(secondBody.querySelector('[data-field="request"]').textContent, /Прислать план этажа/);
  click(window, document.getElementById('check-dialog-close'));
  click(window, document.getElementById('reports-close'));

  click(window, document.querySelector(`.run-row[data-run-id="${SECOND_RUN}"] .run-report-btn`));
  await waitFor(() => document.querySelectorAll('#check-docs .check-doc').length === 3);
  assert.equal(document.getElementById('reports-title').textContent, `Отчеты пакета ${SECOND_RUN}`);
  const secondCards = [...document.querySelectorAll('#check-docs .check-doc')];
  assert.deepEqual(secondCards.map((node) => node.dataset.checkId), ['П-03', 'П-04', 'П-05'], 'показываются только проверки второго прогона');
  assert.equal(document.querySelector('#check-docs .check-doc[data-check-id="П-01"]'), null);
  const missingReport = document.querySelector('#check-docs .check-doc[data-check-id="П-04"] .check-doc-actions button.btn:disabled');
  assert.ok(missingReport, 'отсутствующий PDF проверки недоступен');
  assert.equal(missingReport.title, 'PDF не сформирован');
  click(window, document.getElementById('reports-close'));

  click(window, document.querySelector(`.run-row[data-run-id="${FIRST_RUN}"] .run-report-btn`));
  await waitFor(() => document.querySelectorAll('#check-docs .check-doc').length === 2);
  assert.equal(document.getElementById('reports-title').textContent, `Отчеты пакета ${FIRST_RUN}`);
  assert.deepEqual([...document.querySelectorAll('#check-docs .check-doc')].map((node) => node.dataset.checkId), ['П-01', 'П-02'], 'повторное открытие берёт checkItems выбранного прогона');
});

test('журнал показывает загрузку до ответа сервера', async (t) => {
  let resolveResponse;
  const { window } = openPage(t, {
    fetch: () => new Promise((resolve) => { resolveResponse = resolve; }),
  });
  const { document } = window;
  assert.equal(document.querySelectorAll('.run-row').length, 0);
  assert.equal(document.getElementById('journal-state').hidden, false);
  assert.match(document.getElementById('journal-state').textContent, /Загрузка журнала прогонов/);
  assert.equal(document.getElementById('result-count').textContent, 'Показано 0 из 0');
  assert.equal(document.getElementById('empty-state').hidden, true);
  assert.equal(typeof resolveResponse, 'function');
  resolveResponse({ ok: true, status: 200, json: async () => runsPayload() });
  await waitFor(() => document.querySelectorAll('.run-row').length === 2);
  assert.equal(document.getElementById('journal-state').hidden, true);
  assert.equal(window.__demoErrors, undefined);
});

test('ошибка журнала показывает причину и повторяет запрос', async (t) => {
  let mode = 'throw';
  const { window, requests } = openPage(t, {
    fetch: async () => {
      if (mode === 'throw') throw new Error('живой сервер недоступен');
      if (mode === 'status') return { ok: false, status: 503, json: async () => ({ error: 'сервис занят' }) };
      return { ok: true, status: 200, json: async () => runsPayload() };
    },
  });
  const { document } = window;
  await waitFor(() => document.querySelector('#journal-state .empty-title')?.textContent === 'Журнал прогонов недоступен');
  let state = document.getElementById('journal-state');
  assert.match(state.textContent, /живой сервер недоступен/);
  assert.equal(document.querySelectorAll('.run-row').length, 0);
  assert.equal(document.getElementById('empty-state').hidden, true);
  assert.equal(document.getElementById('result-count').textContent, 'Показано 0 из 0');
  assert.equal(window.__demoErrors, undefined);

  mode = 'status';
  click(window, state.querySelector('[data-action="retry-runs"]'));
  await waitFor(() => document.getElementById('journal-state').textContent.includes('сервис занят'));
  state = document.getElementById('journal-state');
  assert.match(state.textContent, /сервис занят/);

  mode = 'ok';
  click(window, state.querySelector('[data-action="retry-runs"]'));
  await waitFor(() => document.querySelectorAll('.run-row').length === 2);
  assert.equal(document.getElementById('journal-state').hidden, true);
  assert.equal(window.__demoErrors, undefined);
  assert.deepEqual(requests.map((request) => request.url), ['/api/report-runs', '/api/report-runs', '/api/report-runs']);
});

test('пустой журнал показывает сообщение без фильтров', async (t) => {
  const { window } = openPage(t, {
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ runs: [] }) }),
  });
  const { document } = window;
  await waitFor(() => document.getElementById('journal-state').textContent.includes('Прогонов пока нет'));
  assert.equal(document.querySelectorAll('.run-row').length, 0);
  assert.equal(document.getElementById('journal-state').hidden, false);
  assert.equal(document.getElementById('empty-state').hidden, true);
  assert.equal(document.getElementById('result-count').textContent, 'Показано 0 из 0');
  assert.equal(document.getElementById('reset-filters').disabled, true);
  assert.equal(window.__demoErrors, undefined);
});

test('пустой результат фильтра показывает сообщение и сбрасывает фильтры', async (t) => {
  const { window } = openPage(t);
  const { document } = window;
  await waitFor(() => document.querySelectorAll('.run-row').length === 2);
  assert.equal(document.getElementById('empty-state').hidden, true);

  change(window, document.getElementById('search'), 'несуществующий пакет', 'input');
  assert.deepEqual(rows(document), []);
  assert.equal(document.getElementById('result-count').textContent, 'Показано 0 из 2');
  assert.equal(document.getElementById('empty-state').hidden, false);
  assert.equal(document.getElementById('journal-state').hidden, true);

  click(window, document.getElementById('reset-empty'));
  assert.equal(document.getElementById('empty-state').hidden, true);
  assert.equal(document.getElementById('search').value, '');
  assert.deepEqual(rows(document), [FIRST_RUN, SECOND_RUN]);
});

test('полная дата в time задаёт datetime и сортировку', async (t) => {
  const payload = runsPayload();
  payload.runs[0].time = '20.11.2026 09:05';
  const { window } = openPage(t, {
    fetch: async (url) => (url === '/api/report-runs'
      ? { ok: true, status: 200, json: async () => payload }
      : { ok: false, status: 404, json: async () => ({ error: `неизвестный маршрут ${url}` }) }),
  });
  const { document } = window;
  await waitFor(() => document.querySelectorAll('.run-row').length === 2);
  assert.deepEqual(rows(document), [SECOND_RUN, FIRST_RUN], 'сортировка учитывает дату из time, а не run.date');
  const firstRow = document.querySelector(`.run-row[data-run-id="${FIRST_RUN}"]`);
  assert.equal(firstRow.querySelector('.run-date').textContent, '20.11.2026 · 09:05');
  assert.equal(firstRow.querySelector('.run-date').getAttribute('datetime'), '2026-11-20T09:05');
  click(window, firstRow.querySelector('.run-report-btn'));
  assert.equal(document.getElementById('reports-meta').textContent, '20.11.2026 · 09:05 · Квартал 7 · дом 7.3');
});

test('отсутствующие checks и passRate показываются как —, а не 0 или NaN', async (t) => {
  const source = runsPayload().runs[0];
  const missingPassRate = { ...source, id: '2026-12-04-no-pass', documents: [], checkItems: [], checks: 2 };
  delete missingPassRate.passRate;
  const missingChecks = { ...source, id: '2026-12-05-no-checks', documents: [], checkItems: [], passRate: 50 };
  delete missingChecks.checks;
  const { window } = openPage(t, {
    fetch: async (url) => (url === '/api/report-runs'
      ? { ok: true, status: 200, json: async () => ({ runs: [missingPassRate, missingChecks] }) }
      : { ok: false, status: 404, json: async () => ({ error: `неизвестный маршрут ${url}` }) }),
  });
  const { document } = window;
  await waitFor(() => document.querySelectorAll('.run-row').length === 2);

  const noPass = document.querySelector('.run-row[data-run-id="2026-12-04-no-pass"]');
  assert.equal(noPass.querySelector('.run-total').textContent.replace(/\s+/g, ' ').trim(), '2 проверки');
  assert.equal(noPass.querySelector('.run-share').textContent, '—');
  assert.doesNotMatch(noPass.textContent, /NaN|не число|0%/);
  click(window, noPass.querySelector('.run-report-btn'));
  assert.equal(document.querySelectorAll('#reports-summary .reports-summary-item dd')[2].textContent, '2 проверки · —');
  assert.doesNotMatch(document.getElementById('reports-summary').textContent, /NaN|не число|0%/);
  click(window, document.getElementById('reports-close'));

  const noChecks = document.querySelector('.run-row[data-run-id="2026-12-05-no-checks"]');
  assert.equal(noChecks.querySelector('.run-total').textContent, '—');
  assert.equal(noChecks.querySelector('.run-share').textContent, '50% ок');
  assert.doesNotMatch(noChecks.textContent, /NaN|не число|0 проверок/i);
  assert.doesNotMatch(noChecks.querySelector('.result-bar').getAttribute('aria-label'), /из 0\b/);
  assert.doesNotMatch(noChecks.getAttribute('aria-label'), /0 проверок|NaN|не число/);
  click(window, noChecks.querySelector('.run-report-btn'));
  assert.equal(document.querySelectorAll('#reports-summary .reports-summary-item dd')[2].textContent, '— · 50% ок');
});

test('строки статусов не склеиваются и используют нестандартные подписи', async (t) => {
  const payload = runsPayload();
  payload.runs = [{
    ...payload.runs[0],
    id: '2026-12-05-statuses',
    checks: 5,
    passRate: 20,
    statusCounts: [
      { label: 'ожидает подтверждения', count: 2, tone: 'nd' },
      { label: 'не проверено', count: 1, tone: 'nd' },
      { label: 'соответствует', count: 1, tone: 'pass' },
      { label: 'на согласовании', count: 1, tone: 'custom' },
    ],
  }];
  const { window } = openPage(t, {
    fetch: async (url) => (url === '/api/report-runs'
      ? { ok: true, status: 200, json: async () => payload }
      : { ok: false, status: 404, json: async () => ({ error: `неизвестный маршрут ${url}` }) }),
  });
  const { document } = window;
  await waitFor(() => document.querySelectorAll('.run-row').length === 1);
  const pills = [...document.querySelectorAll('.status-pill')];
  assert.deepEqual(pills.map((node) => node.textContent.replace(/\s+/g, ' ').trim()), [
    '1 ок', '2 ожидает подтверждения', '1 не проверено', '1 на согласовании',
  ], 'все строки statusCounts сохранены и упорядочены по тону');
  assert.deepEqual(pills.map((node) => node.className), [
    'status-pill is-pass', 'status-pill is-nd', 'status-pill is-nd', 'status-pill is-nd',
  ]);
  assert.equal(pills[0].getAttribute('title'), 'соответствует');
  assert.equal(pills[1].getAttribute('title'), 'ожидает подтверждения');
  assert.deepEqual([...document.querySelectorAll('.result-seg')].map((node) => node.className.match(/is-\w+/)[0]), ['is-pass', 'is-nd', 'is-nd', 'is-nd']);
  assert.equal(document.querySelector('.result-bar').getAttribute('aria-label'), 'Результаты: ок 1, частично 0, не ок 0, не проверено 3 из 5');
});

function deletionBackend({ failCheck = false, delayDelete = null, runs: initialRuns = runsPayload().runs } = {}) {
  let runs = initialRuns;
  const deletes = [];
  const respond = async (url, options = {}) => {
    const method = options.method ?? 'GET';
    if (url === '/api/report-runs' && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ runs }) };
    }
    if (method === 'DELETE') {
      deletes.push(url);
      if (delayDelete) await delayDelete;
      const checkMatch = /^\/api\/report-runs\/([^/]+)\/checks\/(.+)$/.exec(url);
      const runMatch = /^\/api\/report-runs\/([^/]+)$/.exec(url);
      if (runMatch) {
        const runId = decodeURIComponent(runMatch[1]);
        runs = runs.filter((run) => run.id !== runId);
        return { ok: true, status: 200, json: async () => ({ deleted: 'run', runId, recordIds: [] }) };
      }
      if (checkMatch) {
        const runId = decodeURIComponent(checkMatch[1]);
        const checkId = decodeURIComponent(checkMatch[2]);
        if (failCheck) return { ok: false, status: 500, json: async () => ({ error: 'пересборка не удалась' }) };
        runs = runs.flatMap((run) => {
          if (run.id !== runId) return [run];
          const checkItems = run.checkItems.filter((check) => check.id !== checkId);
          if (!checkItems.length) return [];
          return [{ ...run, checkItems, checks: checkItems.length }];
        });
        return { ok: true, status: 200, json: async () => ({ deleted: 'check', runId, checkId, recordIds: [] }) };
      }
    }
    return { ok: false, status: 404, json: async () => ({ error: `неизвестный маршрут ${url}` }) };
  };
  return { respond, deletes };
}

test('крестик пакета требует подтверждение и удаляет прогон только после согласия', async (t) => {
  const { window, requests } = openPage(t, { deletion: true });
  const { document } = window;
  await waitFor(() => document.querySelectorAll('.run-row').length === 2);
  const deleteButtons = [...document.querySelectorAll('[data-action="delete-run"]')];
  assert.equal(deleteButtons.length, 2, 'у каждого прогона свой крестик');
  assert.deepEqual(deleteButtons.map((button) => button.getAttribute('aria-label')), [
    `Удалить пакет ${FIRST_RUN}`, `Удалить пакет ${SECOND_RUN}`,
  ]);
  assert.equal(deleteButtons[0].title, 'Удалить пакет');
  assert.ok(deleteButtons.every((button) => button.closest('.run-cell-action') && !button.closest('[data-action="open-reports"]')), 'крестик не вложен в кнопку «Отчеты»');
  const dialog = document.getElementById('delete-dialog');

  click(window, deleteButtons[0]);
  assert.equal(dialog.open, true, 'крестик открывает окно подтверждения');
  assert.match(document.getElementById('delete-message').textContent, new RegExp(FIRST_RUN));
  assert.match(document.getElementById('delete-message').textContent, /странице «Проверки»/);
  assert.match(document.getElementById('delete-message').textContent, /Требования и задачи агенту сохранятся/);
  assert.equal(requests.filter((request) => request.method === 'DELETE').length, 0, 'до подтверждения запрос не отправляется');

  click(window, document.getElementById('delete-cancel'));
  assert.equal(dialog.open, false, 'отмена закрывает окно');
  assert.equal(requests.filter((request) => request.method === 'DELETE').length, 0, 'отмена не удаляет данные');

  click(window, document.querySelector(`.run-row[data-run-id="${FIRST_RUN}"] .run-report-btn`));
  assert.equal(document.getElementById('reports-dialog').open, true);
  click(window, document.querySelector(`.run-row[data-run-id="${FIRST_RUN}"] [data-action="delete-run"]`));
  click(window, document.getElementById('delete-ok'));
  await waitFor(() => document.querySelectorAll('.run-row').length === 1 && !dialog.open);
  const deleteRequest = requests.find((request) => request.method === 'DELETE');
  assert.equal(deleteRequest.url, `/api/report-runs/${FIRST_RUN}`);
  assert.equal(requests.filter((request) => request.method === 'DELETE').length, 1);
  const deleteIndex = requests.indexOf(deleteRequest);
  assert.ok(requests.slice(deleteIndex + 1).some((request) => request.url === '/api/report-runs' && request.method === 'GET'), 'после удаления журнал читается заново');
  assert.deepEqual(rows(document), [SECOND_RUN]);
  assert.equal(document.getElementById('reports-dialog').open, false, 'окно удалённого прогона закрывается');
  assert.equal(document.getElementById('result-count').textContent, 'Показано 1 из 1');
});

test('крестик проверки: подтверждение, ошибка без удаления строки и предупреждение о последней проверке', async (t) => {
  const { window, requests } = openPage(t, { deleteCheckFails: true });
  const { document } = window;
  await waitFor(() => document.querySelectorAll('.run-row').length === 2);
  click(window, document.querySelector(`.run-row[data-run-id="${FIRST_RUN}"] .run-report-btn`));
  await waitFor(() => document.querySelectorAll('#check-docs .check-doc').length === 2);
  const deleteButton = document.querySelector('#check-docs .check-doc[data-check-id="П-01"] [data-action="delete-check"]');
  assert.ok(deleteButton, 'у проверки есть крестик');
  assert.deepEqual([...document.querySelectorAll('#check-docs [data-action="delete-check"]')].map((button) => button.getAttribute('aria-label')), [
    'Удалить проверку П-01', 'Удалить проверку П-02',
  ]);
  assert.equal(deleteButton.closest('[data-action="open-check"]'), null, 'крестик не вложен в кнопку отчёта проверки');
  assert.equal(deleteButton.getAttribute('aria-label'), 'Удалить проверку П-01');
  const dialog = document.getElementById('delete-dialog');

  click(window, deleteButton);
  assert.equal(dialog.open, true);
  const message = document.getElementById('delete-message').textContent;
  assert.match(message, /Проверка П-01 будет удалена из прогона вместе с PDF и неиспользуемыми вырезками/);
  assert.match(message, /странице «Проверки»/);
  assert.match(message, /общие документы прогона пересоберутся/);
  click(window, document.getElementById('delete-cancel'));
  assert.equal(dialog.open, false);
  assert.equal(requests.filter((request) => request.method === 'DELETE').length, 0, 'отмена не отправляет DELETE');

  click(window, deleteButton);
  click(window, document.getElementById('delete-ok'));
  await waitFor(() => !document.getElementById('delete-error').hidden);
  assert.match(document.getElementById('delete-error').textContent, /пересборка не удалась/);
  assert.equal(document.querySelectorAll('#check-docs .check-doc').length, 2, 'ошибка не убирает проверку из списка');
  assert.equal(dialog.open, true, 'диалог остаётся открытым при ошибке');
  assert.equal(document.getElementById('reports-dialog').open, true);
  const failed = requests.filter((request) => request.method === 'DELETE');
  assert.equal(failed.length, 1);
  assert.equal(failed[0].url, `/api/report-runs/${FIRST_RUN}/checks/${encodeURIComponent('П-01')}`);
});

test('удаление проверки обновляет окно, а последняя проверка закрывает пакет', async (t) => {
  const { window, requests } = openPage(t, { deletion: true });
  const { document } = window;
  await waitFor(() => document.querySelectorAll('.run-row').length === 2);
  click(window, document.querySelector(`.run-row[data-run-id="${FIRST_RUN}"] .run-report-btn`));
  await waitFor(() => document.querySelectorAll('#check-docs .check-doc').length === 2);
  const dialog = document.getElementById('delete-dialog');

  click(window, document.querySelector('#check-docs .check-doc[data-check-id="П-01"] [data-action="delete-check"]'));
  click(window, document.getElementById('delete-ok'));
  await waitFor(() => document.querySelectorAll('#check-docs .check-doc').length === 1 && !dialog.open);
  assert.deepEqual([...document.querySelectorAll('#check-docs .check-doc')].map((node) => node.dataset.checkId), ['П-02']);
  assert.equal(document.getElementById('reports-dialog').open, true, 'окно пакета остаётся открытым');
  assert.ok(requests.some((request) => request.method === 'GET' && request.url === '/api/report-runs'));

  const lastButton = document.querySelector('#check-docs .check-doc[data-check-id="П-02"] [data-action="delete-check"]');
  click(window, lastButton);
  assert.equal(document.getElementById('delete-message').textContent, `Это последняя проверка: весь пакет ${FIRST_RUN} и его файлы будут удалены вместе со связанными актуальными результатами.`);
  click(window, document.getElementById('delete-ok'));
  await waitFor(() => document.querySelectorAll('.run-row').length === 1 && !dialog.open);
  assert.equal(document.getElementById('reports-dialog').open, false, 'удаление последней проверки закрывает пакет');
  assert.deepEqual(rows(document), [SECOND_RUN]);
  assert.equal(requests.filter((request) => request.method === 'DELETE').length, 2);
});

test('во время удаления повторный клик и закрытие окна заблокированы', async (t) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const backend = deletionBackend({ delayDelete: gate });
  const { window, requests } = openPage(t, { fetch: backend.respond });
  const { document } = window;
  await waitFor(() => document.querySelectorAll('.run-row').length === 2);
  const dialog = document.getElementById('delete-dialog');
  click(window, document.querySelector(`.run-row[data-run-id="${FIRST_RUN}"] [data-action="delete-run"]`));
  const ok = document.getElementById('delete-ok');
  click(window, ok);
  assert.equal(ok.disabled, true);
  assert.equal(ok.textContent, 'Удаление…');
  const cancelEvent = new window.Event('cancel', { cancelable: true });
  dialog.dispatchEvent(cancelEvent);
  assert.equal(cancelEvent.defaultPrevented, true, 'Esc не закрывает окно во время операции');
  click(window, document.getElementById('delete-cancel'));
  assert.equal(dialog.open, true, 'отмена не закрывает окно во время операции');
  click(window, ok);
  assert.equal(requests.filter((request) => request.method === 'DELETE').length, 1, 'повторный клик не отправляет второй DELETE');
  release();
  await waitFor(() => !dialog.open);
  assert.equal(ok.disabled, false);
  assert.equal(ok.textContent, 'Удалить');
  assert.deepEqual(backend.deletes, [`/api/report-runs/${FIRST_RUN}`]);
});
