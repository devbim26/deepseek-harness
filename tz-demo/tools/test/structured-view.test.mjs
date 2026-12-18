// Выбранные проверки страницы «Структурированное ТЗ» переживают перезагрузку: снимок правой части
// (глава, добавленные пункты, скрытые строки) хранится в sessionStorage и возвращается при открытии страницы.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { STRUCTURED_PART, structuredHtml } from '../structured.mjs';

const TEMPLATE = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'structured.html'), 'utf8');
const MANIFEST = { n: 5, name: 'ТЗ по жилым домам', date: '06.08.2026', pages: 292, firstTextPage: 6, textPages: 47, appendices: 38 };
const RECORD_ID = 'ТЗ5-0116';
const VIEW_KEY = 'tz-structured-view:Квартал 7:7.3';
const PAGE_URL = 'http://127.0.0.1:8766/';

// Минимальная ревизия главы с одной настроенной записью и подтверждённым результатом.
function pageHtml() {
  const record = {
    id: RECORD_ID, rev: 5, section: '1.1', title: 'Требования к объемно-планировочным решениям',
    part: STRUCTURED_PART, partName: 'Глава 1. Архитектурные решения', page: 12,
    domain: 'АР', cls: 'D', method: 'process', severity: 'approval', approval: true,
    short: 'Объёмно-планировочные решения согласованы с Заказчиком',
    rule: 'согласовано(Заказчик; объёмно-планировочные решения)',
    quote: 'Объемно-планировочные решения согласовать с Заказчиком',
  };
  const revision = {
    n: 5,
    parts: [{ id: STRUCTURED_PART, name: 'Глава 1. Архитектурные решения', short: 'Глава 1', topic: 'Архитектурные решения' }],
    outline: [{
      key: STRUCTURED_PART, num: 'Глава 1', title: 'Архитектурные решения', page: 12,
      children: [{ key: `${STRUCTURED_PART}|1.1`, num: '1.1', title: 'Объёмно-планировочные решения', page: 12, children: [] }],
    }],
    records: [record],
  };
  const result = {
    id: RECORD_ID, verdict: 'partial', fact: '2,70 м', evidence: 'АР · лист 14', note: '', jobId: 'job-1',
    checkedAt: '2026-12-06T16:15:04.828Z', answer: 'Соответствует частично', crops: [], house: '7.3',
  };
  const houses = [{ quarter: 'Квартал 7', short: '7', house: '7.3', materials: {} }];
  return structuredHtml(TEMPLATE, revision, MANIFEST, { configuredIds: [RECORD_ID], results: [result], houses });
}

// Страница без сервера: сеть отклоняется, как у открытого файла, а API браузера, которых нет в jsdom, подменены.
// Окно закрывается по завершении теста даже после упавшей проверки — иначе таймер опроса не даст процессу выйти.
function openPage(t, stored) {
  const dom = new JSDOM(pageHtml(), {
    url: PAGE_URL,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      window.fetch = () => Promise.reject(new TypeError('fetch failed'));
      window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
      window.HTMLElement.prototype.scrollIntoView = () => {};
      window.CSS = { escape: (value) => String(value).replace(/[^a-zA-Z0-9_-]/g, (char) => String.fromCharCode(92) + char) };
      if (window.HTMLDialogElement && !window.HTMLDialogElement.prototype.showModal) {
        window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
        window.HTMLDialogElement.prototype.close = function () { this.open = false; };
      }
      if (stored !== undefined) window.sessionStorage.setItem(VIEW_KEY, stored);
    },
  });
  t.after(() => dom.window.close());
  return dom;
}

const settle = () => new Promise((resolvePromise) => { setTimeout(resolvePromise, 30); });
const visibleIds = (document) => [...document.querySelectorAll('.requirement')].filter((node) => !node.hidden).map((node) => node.dataset.record);
const pressEnter = (window, node) => node.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

test('выбранные проверки и скрытые строки переживают перезагрузку страницы', async (t) => {
  const first = openPage(t);
  await settle();
  const window = first.window;
  const document = window.document;
  assert.equal(window.__demoErrors, undefined, 'скрипт страницы отрабатывает без ошибок');
  pressEnter(window, document.querySelector(`#outline-tree a[data-node="${STRUCTURED_PART}|1.1"]`));
  assert.deepEqual(visibleIds(document), [RECORD_ID]);
  assert.match(document.getElementById('result-count').textContent, /Выбрано 1 из 1 проверки/);
  document.querySelector(`.requirement[data-record="${RECORD_ID}"] [data-action="remove"]`).click();
  assert.deepEqual(visibleIds(document), []);
  assert.equal(document.getElementById('empty').hidden, false);
  const stored = window.sessionStorage.getItem(VIEW_KEY);
  assert.ok(stored, 'снимок правой части сохранён в sessionStorage');
  assert.deepEqual(JSON.parse(stored), { partId: STRUCTURED_PART, added: [`${STRUCTURED_PART}|1.1`], removed: [RECORD_ID] });

  const second = openPage(t, stored);
  await settle();
  const restored = second.window.document;
  assert.equal(second.window.__demoErrors, undefined, 'восстановление снимка отрабатывает без ошибок');
  assert.deepEqual(visibleIds(restored), []);
  assert.equal(restored.getElementById('empty').hidden, false);
  // Скрытая строка не входит в выбранные: пункт остаётся добавленным, а счётчик показывает 0.
  assert.match(restored.getElementById('result-count').textContent, /Выбрано 0 из 1 проверки/);
  assert.equal(restored.querySelector(`#outline-tree a[data-node="${STRUCTURED_PART}|1.1"]`).closest('.tree-node').getAttribute('aria-selected'), 'true');
});

test('битый или чужой снимок sessionStorage не мешает открыть страницу', async (t) => {
  const broken = openPage(t, '{не json');
  await settle();
  assert.equal(broken.window.__demoErrors, undefined);
  assert.equal(broken.window.document.getElementById('drop-empty').hidden, false);

  const foreign = openPage(t, JSON.stringify({ partId: 'R1-1', added: ['R1-1|1.1', 'R3-1|1.1'], removed: ['ТЗ5-0001'] }));
  await settle();
  const document = foreign.window.document;
  assert.equal(foreign.window.__demoErrors, undefined);
  assert.equal(document.getElementById('drop-empty').hidden, false);
  assert.deepEqual(visibleIds(document), []);
});
