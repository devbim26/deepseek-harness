// Страница «Итоги проверок» экспериментального интерфейса: список прогонов пакетов, сводка,
// фильтры и сортировка на демонстрационных данных шаблона.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const PAGE = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'reports.html'), 'utf8');

function openPage(t) {
  const dom = new JSDOM(PAGE, {
    url: 'http://127.0.0.1:8770/reports.html',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      if (window.HTMLDialogElement && !window.HTMLDialogElement.prototype.showModal) {
        window.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
        window.HTMLDialogElement.prototype.close = function close() { this.open = false; };
      }
    },
  });
  t.after(() => dom.window.close());
  return dom;
}

const rows = (document) => [...document.querySelectorAll('.run-row')].map((node) => node.dataset.package);
const change = (window, element, value, type = 'change') => {
  element.value = value;
  element.dispatchEvent(new window.Event(type, { bubbles: true }));
};
const click = (window, node) => node.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

test('страница показывает сводку и 12 пакетов по дате от новых к старым', (t) => {
  const { window } = openPage(t);
  const document = window.document;
  assert.equal(window.__demoErrors, undefined, 'скрипт страницы отрабатывает без ошибок');
  assert.equal(document.querySelector('.page-nav a[aria-current="page"]').textContent.trim(), 'Итоги');
  assert.equal(document.querySelector('.topbar .system-title').textContent, 'Проверка проектной документации по чек-листу', 'заголовок шапки как на странице «Проверки»');
  assert.equal(window.getComputedStyle(document.querySelector('.topbar .system-title')).textTransform, 'none', 'заголовок шапки набирается без капса');
  assert.deepEqual([...document.querySelector('.topbar-main-row').children].map((node) => node.className || node.id), ['topbar-left', 'system-title', 'app-version', 'page-nav']);
  assert.ok(document.querySelector('.topbar-art'), 'чертёжный узор шапки един на всех страницах');
  assert.equal(document.querySelector('.topbar .object-pick'), null, 'выбор квартала и дома остаётся только на первой странице');
  assert.equal(document.querySelector('.brand-sep'), null);
  assert.equal(document.querySelector('.topbar-brand-row .devbim-brand').textContent, 'DevBIM', 'эмблема DevBIM по центру сверху');
  assert.equal(document.querySelector('.topbar .app-version').textContent, 'version 0.7', 'под заголовком шапки указана версия');
  assert.equal(document.querySelector('.demo-badge').textContent.trim(), 'демо-данные', 'шаблон явно помечен как демо');
  assert.equal(document.querySelector('.summary'), null, 'верхней сводки со статистикой нет');
  assert.equal(document.getElementById('result-count').textContent, 'Показано 12 из 12');
  assert.deepEqual(rows(document), ['28', '27', '26', '25', '24', '23', '22', '21', '20', '19', '18', '17']);
  assert.equal(document.querySelectorAll('#filter-house option').length, 3, 'все дома плюс два дома из данных');
  assert.deepEqual([...document.querySelectorAll('#filter-section option')].map((node) => node.textContent), ['Все разделы', 'АР', 'ВК', 'КР', 'ОВ']);
  assert.equal(document.getElementById('reset-filters').disabled, true, 'без фильтров сброс неактивен');

  const first = document.querySelector('.run-row');
  assert.equal(first.querySelector('.run-number').textContent, 'Пакет № 28');
  assert.equal(first.querySelector('.run-date').textContent, '18.12.2026 · 16:42');
  assert.equal(first.querySelector('.run-house').textContent, 'Квартал 7 · дом 7.3');
  assert.equal(first.querySelector('.run-tz').textContent, 'ТЗ, ревизия 5');
  assert.deepEqual([...first.querySelectorAll('.section-chip')].map((node) => node.textContent), ['АР', 'КР', 'ОВ', 'ВК']);
  assert.equal(first.querySelector('.run-total').textContent.replace(/\s+/g, ' ').trim(), '110 проверок');
  assert.deepEqual([...first.querySelectorAll('.status-pill')].map((node) => node.textContent.replace(/\s+/g, ' ').trim()), ['68 ок', '7 частично', '25 не ок', '10 не проверено']);
  assert.equal(first.querySelector('.verdict').textContent, 'С замечаниями');
  assert.equal(first.querySelector('.run-meta').textContent, '42 мин · протокол + приложение');
  assert.equal(first.querySelector('.result-bar').getAttribute('role'), 'img');
  assert.match(first.querySelector('.result-bar').getAttribute('aria-label'), /ок 68, частично 7, не ок 25, не проверено 10 из 110/);
});

test('сортировка переключает поля и направление', (t) => {
  const { window } = openPage(t);
  const { document } = window;
  const sortButton = (field) => document.querySelector(`.sort-btn[data-sort="${field}"]`);

  assert.equal(sortButton('date').getAttribute('aria-pressed'), 'true');
  assert.equal(sortButton('date').classList.contains('is-desc'), true);
  click(window, sortButton('date'));
  assert.deepEqual(rows(document), ['17', '18', '19', '20', '21', '22', '23', '24', '25', '26', '27', '28'], 'повторное нажатие меняет направление');
  assert.equal(sortButton('date').classList.contains('is-desc'), false);

  click(window, sortButton('house'));
  assert.equal(sortButton('house').getAttribute('aria-pressed'), 'true');
  assert.equal(sortButton('date').getAttribute('aria-pressed'), 'false');
  assert.deepEqual(rows(document).slice(0, 4), ['26', '25', '21', '18'], 'сначала Квартал 3, внутри дома новые сверху');
  click(window, sortButton('house'));
  assert.deepEqual(rows(document).slice(0, 4), ['28', '27', '24', '23'], 'обратный порядок домов');

  click(window, sortButton('section'));
  assert.deepEqual(rows(document).slice(0, 3), ['28', '27', '26'], 'сортировка по первому разделу');
  click(window, sortButton('checks'));
  assert.deepEqual(rows(document), ['28', '18', '26', '19', '25', '24', '27', '20', '23', '21', '22', '17'], 'по числу проверок по убыванию');
  click(window, sortButton('fail'));
  assert.deepEqual(rows(document).slice(0, 3), ['28', '26', '27'], 'по числу не ок');
});

test('фильтры по дому, разделу, результату и поиск работают вместе', (t) => {
  const { window } = openPage(t);
  const { document } = window;

  change(window, document.getElementById('filter-house'), 'Квартал 3|3.3');
  assert.deepEqual(rows(document), ['26', '25', '21', '18']);
  assert.equal(document.getElementById('result-count').textContent, 'Показано 4 из 12');
  assert.equal(document.getElementById('reset-filters').disabled, false);

  change(window, document.getElementById('filter-section'), 'АР');
  assert.deepEqual(rows(document), ['26', '18']);
  change(window, document.getElementById('filter-result'), 'stopped');
  assert.deepEqual(rows(document), ['18']);
  assert.equal(document.getElementById('reset-filters').disabled, false);

  click(window, document.getElementById('reset-filters'));
  assert.deepEqual(rows(document), ['28', '27', '26', '25', '24', '23', '22', '21', '20', '19', '18', '17']);
  assert.equal(document.getElementById('filter-house').value, '');
  assert.equal(document.getElementById('reset-filters').disabled, true);

  change(window, document.getElementById('filter-result'), 'clean');
  assert.deepEqual(rows(document), ['25', '22'], 'без замечаний — только полностью соответствующие пакеты');
  change(window, document.getElementById('filter-result'), '');
  change(window, document.getElementById('filter-section'), 'КР');
  assert.deepEqual(rows(document), ['28', '25', '24', '19', '18'], 'раздел КР отбирает пакеты, где он входит в состав');
  change(window, document.getElementById('filter-section'), '');

  change(window, document.getElementById('search'), '  ДОМ 7.3  ', 'input');
  assert.equal(rows(document).length, 8, 'поиск без учёта регистра и пробелов находит все пакеты дома 7.3');
  change(window, document.getElementById('search'), 'кр', 'input');
  assert.deepEqual(rows(document), ['28', '25', '24', '19', '18'], 'поиск находит пакеты с разделом КР');
  change(window, document.getElementById('search'), 'пакет 18', 'input');
  assert.deepEqual(rows(document), ['18']);
});

test('фильтр периода отбирает последние 24 часа, неделю и месяц', (t) => {
  const { window } = openPage(t);
  const { document } = window;
  const period = document.getElementById('filter-period');
  assert.deepEqual([...period.options].map((node) => node.textContent), ['За всё время', 'За последние 24 часа', 'За последнюю неделю', 'За последний месяц']);

  change(window, period, '24h');
  assert.deepEqual(rows(document), ['28', '27', '26'], 'за 24 часа от свежего пакета');
  assert.equal(document.getElementById('result-count').textContent, 'Показано 3 из 12');
  assert.equal(document.getElementById('reset-filters').disabled, false);

  change(window, period, '7d');
  assert.deepEqual(rows(document), ['28', '27', '26', '25', '24', '23', '22'], 'за неделю');
  assert.equal(document.getElementById('result-count').textContent, 'Показано 7 из 12');

  click(window, document.querySelector('.sort-btn[data-sort="date"]'));
  assert.deepEqual(rows(document), ['22', '23', '24', '25', '26', '27', '28'], 'период сочетается с сортировкой по дате');

  change(window, period, '30d');
  assert.equal(rows(document).length, 12, 'за месяц попадают все демо-пакеты');

  click(window, document.getElementById('reset-filters'));
  assert.equal(period.value, '');
  assert.equal(document.getElementById('result-count').textContent, 'Показано 12 из 12');
  assert.equal(document.getElementById('reset-filters').disabled, true);
});

test('кнопка «Отчеты» в строке пакета открывает его модальные отчёты', (t) => {
  const { window } = openPage(t);
  const { document } = window;
  const dialog = document.getElementById('reports-dialog');
  assert.equal(document.getElementById('reports-open'), null, 'общей кнопки в шапке нет');
  assert.equal(document.querySelectorAll('.run-report-btn').length, 12, 'у каждого пакета своя кнопка «Отчеты»');
  assert.deepEqual([...document.querySelectorAll('.run-report-btn')].map((node) => node.textContent.trim()), Array(12).fill('Отчеты'));
  assert.equal(dialog.open, false);

  const firstButton = document.querySelector('.run-row[data-package="28"] .run-report-btn');
  assert.equal(firstButton.getAttribute('aria-label'), 'Отчеты пакета № 28');
  assert.equal(firstButton.closest('.run-cell-action'), document.querySelector('.run-row[data-package="28"] .run-cell-action'), 'кнопка стоит справа в строке пакета');
  click(window, firstButton);
  assert.equal(dialog.open, true, 'клик открывает модальное окно');
  assert.equal(document.getElementById('reports-title').textContent, 'Отчеты пакета № 28');
  assert.equal(document.getElementById('reports-meta').textContent, '18.12.2026 · 16:42 · Квартал 7 · дом 7.3 · 2 файла');
  assert.match(dialog.querySelector('.reports-note').textContent, /демо-данных/i, 'демо-статус PDF явно указан');
  const cards = [...dialog.querySelectorAll('.report-card')];
  assert.equal(cards.length, 1, 'окно показывает отчёты только выбранного пакета');
  assert.equal(cards[0].dataset.package, '28');
  assert.equal(cards[0].querySelector('.report-card-title').textContent, 'ТЗ, ревизия 5');
  assert.equal(cards[0].querySelector('.report-card-meta').textContent, 'Разделы: АР, КР, ОВ, ВК');
  assert.deepEqual([...cards[0].querySelectorAll('.report-doc-type')].map((node) => node.textContent), ['Протокол прогона', 'Приложение к протоколу']);
  assert.deepEqual([...cards[0].querySelectorAll('.report-doc-file')].map((node) => node.textContent), ['01_Протокол_прогона_Пакет-28.pdf', '02_Приложение_к_протоколу_Пакет-28.pdf']);
  assert.deepEqual([...cards[0].querySelectorAll('.report-doc-state')].map((node) => node.textContent), ['PDF готов', 'PDF готов']);
  assert.equal(cards[0].querySelectorAll('button.btn-sm:disabled').length, 4, 'демо-кнопки открытия и скачивания недоступны');

  click(window, document.getElementById('reports-close'));
  assert.equal(dialog.open, false, 'кнопка «Закрыть» закрывает окно');

  click(window, document.querySelector('.run-row[data-package="20"] .run-report-btn'));
  assert.equal(dialog.open, true);
  assert.equal(document.getElementById('reports-title').textContent, 'Отчеты пакета № 20');
  assert.equal(document.getElementById('reports-meta').textContent, '08.12.2026 · 14:22 · Квартал 7 · дом 7.3 · 1 файл');
  assert.deepEqual([...dialog.querySelectorAll('.report-doc-state')].map((node) => node.textContent), ['PDF готов', 'PDF не создан'], 'у пакета без приложения видно его отсутствие');
  assert.equal(dialog.querySelector('.report-doc-state.is-missing'), dialog.querySelectorAll('.report-doc-state')[1]);
  click(window, dialog);
  assert.equal(dialog.open, false, 'клик по фону закрывает окно');

  change(window, document.getElementById('filter-period'), '24h');
  click(window, document.querySelector('.run-row[data-package="27"] .run-report-btn'));
  assert.equal(document.getElementById('reports-title').textContent, 'Отчеты пакета № 27', 'кнопки работают после перерисовки списка фильтрами');
});

test('пустой результат показывает сообщение и сбрасывает фильтры', (t) => {
  const { window } = openPage(t);
  const { document } = window;
  assert.equal(document.getElementById('empty-state').hidden, true);

  change(window, document.getElementById('search'), 'несуществующий пакет', 'input');
  assert.deepEqual(rows(document), []);
  assert.equal(document.getElementById('result-count').textContent, 'Показано 0 из 12');
  assert.equal(document.getElementById('empty-state').hidden, false);

  click(window, document.getElementById('reset-empty'));
  assert.equal(document.getElementById('empty-state').hidden, true);
  assert.equal(document.getElementById('search').value, '');
  assert.deepEqual(rows(document), ['28', '27', '26', '25', '24', '23', '22', '21', '20', '19', '18', '17']);
});
