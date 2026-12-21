// Страница «Загрузка документов» экспериментального интерфейса: объект, проектная документация
// и универсальный блок «Загрузка требований» с отдельными документами и их версиями.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const PAGE = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'uploads.html'), 'utf8');

const TZ_NAME = 'ТЗ по жилым домам. Ревизия 5 от 06.08.2026.pdf';
const TZ_VERSIONS = [
  {
    n: 5,
    file: TZ_NAME,
    path: 'drawing5/tz_1/v1',
    size: null,
    date: '25.11.2026',
    uploadedAt: '25.11.2026 15:25',
    pages: 292,
    href: null,
    seeded: false,
    documentId: 'tz_1',
    version: 'v1',
    status: 'ready',
    error: null,
  },
];
const HOUSE = {
  name: '3.3',
  houseId: 'house_3_3',
  developmentId: 'dev_3',
  sections: [{
    code: 'АР',
    domain: 'АР',
    common: false,
    files: [{
      label: 'v1',
      version: 1,
      file: '17.12.2026-3.3-АР.pdf',
      path: 'drawing5/doc_ar/v1',
      size: 1024,
      date: '17.12.2026',
      uploadedAt: '17.12.2026 12:40',
      sheets: 12,
      href: null,
      seeded: false,
      documentId: 'doc_ar',
      status: 'ready',
      error: null,
    }],
  }],
};
const TREE = {
  tz: { name: 'ТЗ по жилым домам', versions: TZ_VERSIONS },
  quarters: [{ name: 'Квартал 3', houses: [HOUSE] }],
  sections: ['АР'],
  unlisted: [],
};
const CHECK_VERSION = {
  ...TZ_VERSIONS[0],
  n: 6,
  file: 'проверка звкоизоляции.docx',
  path: 'drawing5/tz_2/v1',
  date: '18.12.2026',
  uploadedAt: '18.12.2026 09:39',
  pages: null,
  documentId: 'tz_2',
  version: 'v1',
};
const responseOf = (status, payload) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => payload,
  text: async () => JSON.stringify(payload),
});

function xhrClass(requests) {
  return class FakeXHR {
    constructor() {
      this.upload = { addEventListener() {} };
      this.listeners = {};
      requests.push(this);
    }
    open(method, url) { this.method = method; this.url = url; }
    addEventListener(type, listener) { this.listeners[type] = listener; }
    send(form) { this.form = form; this.sent = true; }
    abort() { this.aborted = true; }
    respond(status, payload) {
      this.status = status;
      this.responseText = JSON.stringify(payload);
      this.listeners.load?.();
    }
  };
}

function openPage(t, { tree = TREE, onFetch } = {}) {
  let currentTree = structuredClone(tree);
  const dom = new JSDOM(PAGE, {
    url: 'http://127.0.0.1:8770/uploads.html',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === 'string' ? input : input.url, 'http://127.0.0.1:8770');
        const method = (init.method ?? 'GET').toUpperCase();
        if (onFetch) {
          const custom = await onFetch(url, init, method, () => currentTree);
          if (custom) return custom;
        }
        if (url.pathname === '/api/uploads' && method === 'GET') return responseOf(200, { tree: currentTree });
        throw new TypeError(`непредвиденный запрос ${method} ${url.pathname}`);
      };
      if (window.HTMLDialogElement && !window.HTMLDialogElement.prototype.showModal) {
        window.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
        window.HTMLDialogElement.prototype.close = function close() { this.open = false; };
      }
    },
  });
  t.after(() => dom.window.close());
  return dom;
}

const settle = (ms = 40) => new Promise((resolvePromise) => { setTimeout(resolvePromise, ms); });
const click = (window, node) => node.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

test('страница показывает объект, проектную документацию и документы требований', async (t) => {
  const dom = openPage(t);
  await settle();
  const { window } = dom;
  const document = window.document;
  assert.equal(window.__demoErrors, undefined, 'скрипт страницы отрабатывает без ошибок');
  assert.equal(document.querySelector('.page-nav a[aria-current="page"]').textContent.trim(), 'Загрузить');
  assert.equal(document.querySelector('.topbar .system-title').textContent, 'Проверка проектной документации по чек-листу', 'заголовок шапки как на странице «Проверки»');
  assert.equal(window.getComputedStyle(document.querySelector('.topbar .system-title')).textTransform, 'none', 'заголовок шапки набирается без капса');
  assert.deepEqual([...document.querySelector('.topbar-main-row').children].map((node) => node.className || node.id), ['topbar-left', 'system-title', 'app-version', 'page-nav']);
  assert.ok(document.querySelector('.topbar-art'), 'чертёжный узор шапки един на всех страницах');
  assert.equal(document.querySelector('.topbar .object-pick'), null, 'выбор квартала и дома остаётся только на первой странице');
  assert.equal(document.querySelector('.brand-sep'), null);
  assert.equal(document.querySelector('.topbar-brand-row .devbim-brand').textContent, 'DevBIM', 'эмблема DevBIM по центру сверху');
  assert.equal(document.querySelector('.topbar .app-version').textContent, 'version 0.7', 'под заголовком шапки указана версия');
  assert.deepEqual([...document.querySelectorAll('main h2')].map((node) => node.textContent), [
    'Объект', 'Проектная документация', 'Загрузка требований',
  ]);
  assert.equal(document.getElementById('object-sub').textContent, 'Квартал 3 · дом 3.3 · 1 раздел · 1 файл');
  assert.equal(document.getElementById('sections-sub').textContent, 'Дом 3.3 · 1 раздел · 1 файл');
  assert.equal(document.getElementById('requirements-sub').textContent, 'Компания · 1 требование · 1 файл');
  const row = document.querySelector('.requirement');
  assert.equal(row.dataset.key, 'tz_1');
  assert.equal(row.querySelector('.requirement-name').textContent, TZ_NAME);
  assert.equal(row.querySelector('.section-current').textContent, 'v1');
  assert.match(row.querySelector('.section-meta').textContent, /^1 версия · последняя загрузка 25\.11\.2026 15:25$/);
  assert.equal(row.querySelector('.requirement-upload').textContent, 'Загрузить версию');
  const sectionUpload = document.getElementById('sections-upload');
  const requirementUpload = document.getElementById('requirements-upload');
  assert.equal(sectionUpload.textContent, 'Загрузить документы');
  assert.equal(requirementUpload.textContent, 'Загрузить документы');
  assert.equal(sectionUpload.disabled, false);
  assert.equal(requirementUpload.disabled, false);
  const body = row.querySelector('.section-body');
  assert.equal(body.hidden, true, 'строка требований свернута, как разделы проектной документации');

  click(window, row.querySelector('.section-toggle'));
  assert.equal(body.hidden, false);
  assert.equal(row.querySelector('.section-toggle').getAttribute('aria-expanded'), 'true');
  assert.equal(body.querySelector('.version-label').textContent, 'v1');
  assert.match(body.querySelector('.version-file').textContent, /ТЗ по жилым домам\. Ревизия 5 от 06\.08\.2026\.pdf/);
  assert.equal(body.querySelector('.version-sheets').textContent, '292 стр.');
  assert.equal(body.querySelector('.version-date').textContent, '25.11.2026 15:25');

  click(window, sectionUpload);
  assert.equal(document.getElementById('upload-dialog').open, true);
  assert.equal(document.getElementById('upload-target').textContent, 'Квартал 3 · дом 3.3');
  document.getElementById('upload-close').click();
  assert.equal(document.getElementById('upload-dialog').open, false);

  click(window, requirementUpload);
  assert.equal(document.getElementById('requirement-dialog').open, true);
  assert.equal(document.getElementById('requirement-dialog-title').textContent, 'Загрузка нового требования');
  assert.equal(document.getElementById('requirement-target').textContent, 'Компания · новый документ требований');
  document.getElementById('requirement-cancel').click();
  assert.equal(document.getElementById('requirement-dialog').open, false);

  click(window, row.querySelector('.requirement-upload'));
  assert.equal(document.getElementById('requirement-dialog').open, true);
  assert.equal(document.getElementById('requirement-dialog-title').textContent, 'Загрузка новой версии требования');
  assert.equal(document.getElementById('requirement-target').textContent, `${TZ_NAME} · следующая версия: v2`);
  document.getElementById('requirement-cancel').click();
  assert.equal(document.getElementById('requirement-dialog').open, false);
});

test('документы требований группируются по documentId и не склеиваются в ревизии ТЗ', async (t) => {
  const tree = structuredClone(TREE);
  tree.tz.versions = [TZ_VERSIONS[0], CHECK_VERSION];
  const dom = openPage(t, { tree });
  await settle();
  const document = dom.window.document;
  assert.equal(document.getElementById('requirements-sub').textContent, 'Компания · 2 требования · 2 файла');
  const rows = [...document.querySelectorAll('.requirement')];
  assert.deepEqual(rows.map((row) => row.dataset.key), ['tz_1', 'tz_2']);
  assert.deepEqual(rows.map((row) => row.querySelector('.requirement-name').textContent), [
    TZ_NAME, 'проверка звкоизоляции.docx',
  ]);
  assert.deepEqual(rows.map((row) => row.querySelector('.section-current').textContent), ['v1', 'v1']);
  assert.deepEqual(rows.map((row) => row.querySelector('.section-meta').textContent), [
    '1 версия · последняя загрузка 25.11.2026 15:25',
    '1 версия · последняя загрузка 18.12.2026 09:39',
  ]);

  const versioned = structuredClone(TREE);
  versioned.tz.versions = [
    TZ_VERSIONS[0],
    { ...TZ_VERSIONS[0], n: 6, version: 'v2', file: TZ_NAME, uploadedAt: '18.12.2026 11:00' },
  ];
  const dom2 = openPage(t, { tree: versioned });
  await settle();
  const rows2 = [...dom2.window.document.querySelectorAll('.requirement')];
  assert.equal(rows2.length, 1);
  assert.equal(rows2[0].querySelector('.section-current').textContent, 'v2');
  assert.match(rows2[0].querySelector('.section-meta').textContent, /^2 версии · последняя загрузка 18\.12\.2026 11:00$/);
  click(dom2.window, rows2[0].querySelector('.section-toggle'));
  assert.deepEqual([...rows2[0].querySelectorAll('.section-body .version-label')].map((node) => node.textContent), ['v2', 'v1']);
});

test('загрузка нового требования создаёт отдельный документ и отклоняет совпадающее имя', async (t) => {
  const requests = [];
  let uploaded = false;
  const dom = openPage(t, {
    onFetch(url, init, method, getTree) {
      if (url.pathname === '/api/uploads' && uploaded) {
        const tree = getTree();
        tree.tz.versions = [...tree.tz.versions, CHECK_VERSION];
        return responseOf(200, { tree });
      }
      return null;
    },
  });
  const { window } = dom;
  window.XMLHttpRequest = xhrClass(requests);
  await settle();
  const document = window.document;
  click(window, document.getElementById('requirements-upload'));
  assert.equal(document.getElementById('requirement-dialog-title').textContent, 'Загрузка нового требования');
  assert.equal(document.getElementById('requirement-target').textContent, 'Компания · новый документ требований');
  const fileInput = document.getElementById('requirement-file');
  const text = 'Проверка звукоизоляции\nВторая строка <&>\tтаб';
  Object.defineProperty(fileInput, 'files', {
    configurable: true,
    value: [new window.File([text], 'проверка звкоизоляции.txt', { type: 'text/plain' })],
  });
  fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(document.getElementById('requirement-hint').hidden, false);
  assert.match(document.getElementById('requirement-hint').textContent, /TXT будет преобразован в DOCX/);
  click(window, document.getElementById('requirement-start'));
  await settle(40);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].url, '/api/uploads/tz');
  const upload = requests[0].form.get('file');
  assert.equal(upload.name, 'проверка звкоизоляции.docx');
  assert.equal(upload.type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  const bytes = new Uint8Array(await upload.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04], 'файл начинается с локального заголовка ZIP');
  const zip = new TextDecoder().decode(bytes);
  assert.match(zip, /\[Content_Types\]\.xml/);
  assert.match(zip, /word\/document\.xml/);
  assert.match(zip, /Проверка звукоизоляции/);
  assert.match(zip, /Вторая строка &lt;&amp;&gt; {4}таб/);

  uploaded = true;
  requests[0].respond(201, { record: { document_id: 'tz_2', name: 'проверка звкоизоляции.docx', version: 'v1', status: 'ready' } });
  await settle(60);
  assert.equal(document.getElementById('requirement-dialog').open, false);
  const rows = [...document.querySelectorAll('.requirement')];
  assert.deepEqual(rows.map((row) => row.dataset.key), ['tz_1', 'tz_2']);
  assert.equal(document.getElementById('requirements-sub').textContent, 'Компания · 2 требования · 2 файла');
  assert.equal(rows[1].querySelector('.section-body').hidden, false, 'строка нового документа раскрывается');
  assert.match(document.getElementById('status-line').textContent, /Загружено новое требование «проверка звкоизоляции\.docx»/);

  click(window, document.getElementById('requirements-upload'));
  Object.defineProperty(fileInput, 'files', {
    configurable: true,
    value: [new window.File(['дубль'], 'проверка звкоизоляции.txt', { type: 'text/plain' })],
  });
  fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  click(window, document.getElementById('requirement-start'));
  await settle(30);
  assert.equal(requests.length, 1, 'новый документ с тем же именем не отправляется');
  assert.match(document.getElementById('requirement-error').textContent, /уже есть.*Загрузить версию/);
  document.getElementById('requirement-cancel').click();
  assert.equal(window.__demoErrors, undefined);
});

test('кнопка «Загрузить версию» отправляет файл под именем документа и добавляет v2', async (t) => {
  const requests = [];
  let uploaded = false;
  const dom = openPage(t, {
    onFetch(url, init, method, getTree) {
      if (url.pathname === '/api/uploads' && uploaded) {
        const tree = getTree();
        tree.tz.versions = [
          ...tree.tz.versions,
          { ...TZ_VERSIONS[0], n: 6, version: 'v2', file: TZ_NAME, uploadedAt: '18.12.2026 11:00' },
        ];
        return responseOf(200, { tree });
      }
      return null;
    },
  });
  const { window } = dom;
  window.XMLHttpRequest = xhrClass(requests);
  await settle();
  const document = window.document;
  click(window, document.querySelector('.requirement-upload'));
  assert.equal(document.getElementById('requirement-dialog-title').textContent, 'Загрузка новой версии требования');
  assert.equal(document.getElementById('requirement-target').textContent, `${TZ_NAME} · следующая версия: v2`);
  const fileInput = document.getElementById('requirement-file');
  Object.defineProperty(fileInput, 'files', {
    configurable: true,
    value: [new window.File(['%PDF-1.4'], 'ТЗ по жилым домам. Ревизия 6.pdf', { type: 'application/pdf' })],
  });
  fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  click(window, document.getElementById('requirement-start'));
  await settle(40);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/api/uploads/tz');
  assert.equal(requests[0].form.get('file').name, TZ_NAME, 'версия уходит под именем существующего документа');

  uploaded = true;
  requests[0].respond(201, { record: { document_id: 'tz_1', name: TZ_NAME, version: 'v2', status: 'ready' } });
  await settle(60);
  assert.equal(document.getElementById('requirement-dialog').open, false);
  const rows = [...document.querySelectorAll('.requirement')];
  assert.equal(rows.length, 1, 'новый документ не создался');
  assert.equal(rows[0].querySelector('.section-current').textContent, 'v2');
  assert.match(rows[0].querySelector('.section-meta').textContent, /^2 версии · последняя загрузка 18\.12\.2026 11:00$/);
  assert.equal(rows[0].querySelector('.section-body').hidden, false);
  assert.deepEqual([...rows[0].querySelectorAll('.section-body .version-label')].map((node) => node.textContent), ['v2', 'v1']);
  assert.match(document.getElementById('status-line').textContent, /Загружена новая версия требования «ТЗ по жилым домам\. Ревизия 5 от 06\.08\.2026\.pdf» — v2/);
  assert.equal(window.__demoErrors, undefined);
});

test('окно загрузки требования принимает PDF, DOCX, XLSX и TXT и отклоняет другие форматы', async (t) => {
  const dom = openPage(t);
  await settle();
  const { window } = dom;
  const document = window.document;
  const fileInput = document.getElementById('requirement-file');
  const start = document.getElementById('requirement-start');
  const error = document.getElementById('requirement-error');
  const hint = document.getElementById('requirement-hint');
  for (const name of ['.txt', '.docx', '.xlsx']) assert.match(fileInput.getAttribute('accept'), new RegExp(name.replace('.', '\\.')), `accept включает ${name}`);
  assert.doesNotMatch(fileInput.getAttribute('accept'), /(?:^|,)\.doc(?:,|$)/, 'старый .doc не принимается: Чертежи NW ожидают .docx');
  assert.equal(fileInput.hasAttribute('multiple'), false);

  click(window, document.getElementById('requirements-upload'));
  assert.equal(document.getElementById('requirement-dialog').open, true);
  const files = [
    ['Требования.txt', 'text/plain', true],
    ['Требования.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', true],
    ['Требования.pdf', 'application/pdf', true],
    ['Требования.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', true],
    ['Требования.doc', 'application/msword', false],
    ['Требования.csv', 'text/csv', false],
  ];
  for (const [name, type, supported] of files) {
    Object.defineProperty(fileInput, 'files', {
      configurable: true,
      value: [new window.File(['%PDF-1.4'], name, { type })],
    });
    fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(start.disabled, !supported, `${name}: кнопка загрузки ${supported ? 'доступна' : 'заблокирована'}`);
    assert.equal(error.hidden, supported, `${name}: сообщение об ошибке ${supported ? 'скрыто' : 'показано'}`);
    if (!supported) assert.match(error.textContent, /неподдерживаемый формат.*PDF, DOCX, XLSX или TXT/);
    assert.equal(hint.hidden, !(supported && /\.txt$/i.test(name)), `${name}: подсказка о преобразовании TXT`);
  }
  document.getElementById('requirement-cancel').click();
  assert.equal(window.__demoErrors, undefined);
});

test('у каждого файла своя строка загрузки с волной, временем и статусом загружено или ошибка', async (t) => {
  assert.equal(PAGE.includes('upload-live'), false, 'общей строки загрузки на странице нет');
  assert.equal(PAGE.includes('upload-summary'), false, 'общей строки загрузки в окне нет');
  const requests = [];
  let uploaded = false;
  const treeState = structuredClone(TREE);
  const dom = openPage(t, {
    onFetch(url, init, method) {
      if (url.pathname === '/api/uploads/plan' && method === 'POST') {
        const body = JSON.parse(init.body);
        return responseOf(200, {
          items: body.files.map((file, index) => ({
            ...file,
            section: 'АР',
            known: ['АР'],
            candidates: ['АР'],
            houseMark: '',
            date: '21.12.2026',
            sheets: null,
            target: { section: 'АР', version: index + 2 },
          })),
        });
      }
      if (url.pathname === '/api/uploads' && method === 'GET' && uploaded) return responseOf(200, { tree: treeState });
      return null;
    },
  });
  const { window } = dom;
  window.XMLHttpRequest = xhrClass(requests);
  await settle();
  const document = window.document;
  assert.equal(document.querySelector('.upload-live'), null);
  assert.equal(document.getElementById('upload-summary'), null);

  click(window, document.getElementById('sections-upload'));
  const input = document.getElementById('upload-file');
  const files = [
    new window.File(['%PDF-1.4 good'], '19.24-03-AP_Full.pdf', { type: 'application/pdf' }),
    new window.File(['%PDF-1.4 bad'], '19.24-03-АР_Bad.pdf', { type: 'application/pdf' }),
  ];
  Object.defineProperty(input, 'files', { configurable: true, value: files });
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
  await settle(40);
  click(window, document.getElementById('upload-start'));
  await settle(30);
  assert.equal(requests.length, 2, 'оба файла уходят на сервер');
  const activePlanLines = [...document.querySelectorAll('#plan-rows .upload-line.is-active')];
  assert.equal(activePlanLines.length, 2, 'в каждой строке плана своя активная волна');
  for (const line of activePlanLines) {
    assert.ok(line.querySelector('.upload-line-wave .upload-line-fill'), 'волна загрузки нарисована');
    assert.match(line.querySelector('.upload-line-status').textContent, /^Загрузка/);
    assert.match(line.querySelector('.upload-line-time').textContent, /^Время: \d{2}:\d{2}$/);
  }
  assert.equal(document.querySelectorAll('#sections .version-row .upload-line').length, 2, 'в разделе видны обе индивидуальные строки загрузки');

  treeState.quarters[0].houses[0].sections[0].files.push({
    label: 'изм. 2',
    version: 2,
    file: '19.24-03-AP_Full.pdf',
    path: 'drawing5/doc_ar2/v1',
    size: files[0].size,
    date: '21.12.2026',
    uploadedAt: '21.12.2026 12:00',
    sheets: null,
    href: null,
    seeded: false,
    documentId: 'doc_ar2',
    status: 'ready',
    error: null,
  });
  uploaded = true;
  requests[0].respond(201, { record: { documentId: 'doc_ar2', file: '19.24-03-AP_Full.pdf', version: 2, status: 'ready' } });
  requests[1].respond(500, { error: 'сервер отклонил файл' });
  await settle(100);

  const planLines = [...document.querySelectorAll('#plan-rows .upload-line')];
  assert.equal(planLines.length, 2);
  const donePlan = planLines.find((line) => line.classList.contains('is-done'));
  const errorPlan = planLines.find((line) => line.classList.contains('is-error'));
  assert.ok(donePlan && errorPlan, 'в плане есть загруженный файл и файл с ошибкой');
  assert.equal(donePlan.querySelector('.upload-line-status').textContent, 'Загружено');
  assert.match(donePlan.querySelector('.upload-line-time').textContent, /^Время: \d{2}:\d{2}$/);
  assert.equal(errorPlan.querySelector('.upload-line-status').textContent, 'Ошибка');
  assert.match(errorPlan.querySelector('.upload-line-reason').textContent, /сервер отклонил файл/);

  const doneRow = [...document.querySelectorAll('#sections .version-row')]
    .find((row) => row.querySelector('.upload-line.is-done'));
  const errorRow = [...document.querySelectorAll('#sections .version-row')]
    .find((row) => row.querySelector('.upload-line.is-error'));
  assert.ok(doneRow, 'загруженный документ показывает индивидуальную строку «Загружено»');
  assert.match(doneRow.querySelector('.version-file').textContent, /19\.24-03-AP_Full\.pdf/);
  assert.equal(doneRow.querySelector('.upload-line-status').textContent, 'Загружено');
  assert.ok(errorRow, 'незагруженный файл показывает индивидуальную строку «Ошибка»');
  assert.match(errorRow.querySelector('.version-file').textContent, /19\.24-03-АР_Bad\.pdf/);
  assert.equal(errorRow.querySelector('.upload-line-status').textContent, 'Ошибка');
  assert.match(errorRow.querySelector('.upload-line-reason').textContent, /сервер отклонил файл/);
  assert.match(document.getElementById('upload-error').textContent, /Не загружено файлов: 1/);
  assert.equal(window.__demoErrors, undefined);
});

test('единственная версия требования удаляется с подтверждением и убирает документ', async (t) => {
  let deleted = false;
  const dom = openPage(t, {
    onFetch(url, init, method, getTree) {
      if (url.pathname === '/api/uploads/tz/documents/tz_1/versions/v1' && method === 'DELETE') {
        deleted = true;
        const tree = getTree();
        tree.tz.versions = [];
        return responseOf(200, { deleted: true, document_id: 'tz_1', version: 'v1', document_deleted: true, tree });
      }
      return null;
    },
  });
  await settle();
  const { window } = dom;
  const document = window.document;
  const row = document.querySelector('.requirement');
  click(window, row.querySelector('.section-toggle'));
  const button = row.querySelector('.requirement-version-delete');
  assert.equal(button.title, `Удалить версию v1 требования «${TZ_NAME}»`);
  click(window, button);
  assert.equal(document.getElementById('confirm-dialog').open, true);
  assert.equal(document.getElementById('confirm-title').textContent, `Удалить версию v1 требования «${TZ_NAME}»?`);
  assert.match(document.getElementById('confirm-message').textContent, /единственная версия документа — требование будет удалено/);
  assert.equal(deleted, false, 'до подтверждения удаление не отправляется');
  click(window, document.getElementById('confirm-ok'));
  await settle(60);
  assert.equal(deleted, true);
  assert.equal(document.getElementById('confirm-dialog').open, false);
  assert.equal(document.querySelectorAll('.requirement').length, 0);
  assert.equal(document.getElementById('requirements-sub').textContent, 'Компания · 0 требований · 0 файлов');
  assert.match(document.getElementById('requirements').textContent, /Требования ещё не загружены/);
  assert.match(document.getElementById('status-line').textContent, /Требование «ТЗ по жилым домам\. Ревизия 5 от 06\.08\.2026\.pdf» удалено/);
  assert.equal(window.__demoErrors, undefined);
});

test('из документа с несколькими версиями удаляется только выбранная версия', async (t) => {
  const tree = structuredClone(TREE);
  tree.tz.versions = [
    TZ_VERSIONS[0],
    { ...TZ_VERSIONS[0], n: 6, version: 'v2', file: TZ_NAME, uploadedAt: '18.12.2026 11:00' },
  ];
  let deletedPath = '';
  const dom = openPage(t, {
    tree,
    onFetch(url, init, method, getTree) {
      if (url.pathname.startsWith('/api/uploads/tz/documents/tz_1/versions/') && method === 'DELETE') {
        deletedPath = url.pathname;
        const current = getTree();
        current.tz.versions = current.tz.versions.filter((version) => version.version !== 'v1');
        return responseOf(200, { deleted: true, document_id: 'tz_1', version: 'v1', document_deleted: false, tree: current });
      }
      return null;
    },
  });
  await settle();
  const { window } = dom;
  const document = window.document;
  const row = document.querySelector('.requirement');
  click(window, row.querySelector('.section-toggle'));
  const buttons = [...row.querySelectorAll('.requirement-version-delete')];
  assert.equal(buttons.length, 2, 'по кнопке удаления на каждую версию');
  assert.deepEqual(buttons.map((node) => node.dataset.version), ['v2', 'v1']);
  click(window, buttons[1]);
  assert.equal(document.getElementById('confirm-title').textContent, `Удалить версию v1 требования «${TZ_NAME}»?`);
  assert.match(document.getElementById('confirm-message').textContent, /остальные версии документа сохранятся/);
  click(window, document.getElementById('confirm-ok'));
  await settle(60);
  assert.equal(deletedPath, '/api/uploads/tz/documents/tz_1/versions/v1');
  assert.equal(document.getElementById('confirm-dialog').open, false);
  const rows = [...document.querySelectorAll('.requirement')];
  assert.equal(rows.length, 1, 'документ остался');
  assert.equal(rows[0].querySelector('.section-current').textContent, 'v2');
  assert.match(rows[0].querySelector('.section-meta').textContent, /^1 версия · последняя загрузка 18\.12\.2026 11:00$/);
  assert.equal(rows[0].querySelector('.section-body').hidden, false, 'раскрытая строка показывает оставшуюся версию');
  assert.deepEqual([...rows[0].querySelectorAll('.section-body .version-label')].map((node) => node.textContent), ['v2']);
  assert.match(document.getElementById('status-line').textContent, /Удалена версия v1 требования «ТЗ по жилым домам\. Ревизия 5 от 06\.08\.2026\.pdf»/);
  assert.equal(window.__demoErrors, undefined);
});
