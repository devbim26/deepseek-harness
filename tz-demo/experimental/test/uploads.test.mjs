// Страница «Загрузка документов» экспериментального интерфейса: объект, проектная документация
// и универсальный блок «Загрузка требований» с ТЗ как одним из видов требований.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const PAGE = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'uploads.html'), 'utf8');

const TZ_VERSIONS = [
  {
    n: 5,
    file: 'ТЗ по жилым домам. Ревизия 5 от 06.08.2026.pdf',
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
const responseOf = (status, payload) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => payload,
  text: async () => JSON.stringify(payload),
});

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

test('страница показывает объект, проектную документацию и универсальный блок требований с ТЗ', async (t) => {
  const dom = openPage(t);
  await settle();
  const { window } = dom;
  const document = window.document;
  assert.equal(window.__demoErrors, undefined, 'скрипт страницы отрабатывает без ошибок');
  assert.deepEqual([...document.querySelectorAll('main h2')].map((node) => node.textContent), [
    'Объект', 'Проектная документация', 'Загрузка требований',
  ]);
  assert.doesNotMatch(document.querySelector('main').textContent, /Загрузить новую версию ТЗ/, 'старой ТЗ-карточки с чипами нет');
  assert.equal(document.getElementById('object-sub').textContent, 'Квартал 3 · дом 3.3 · 1 раздел · 1 файл');
  assert.equal(document.getElementById('sections-sub').textContent, 'Дом 3.3 · 1 раздел · 1 файл');
  assert.equal(document.getElementById('requirements-sub').textContent, 'Компания · 1 требование · 1 файл');
  const row = document.querySelector('.requirement');
  assert.equal(row.dataset.key, 'tz');
  assert.equal(row.querySelector('.section-code').textContent, 'ТЗ');
  assert.equal(row.querySelector('.section-current').textContent, '№5');
  assert.match(row.querySelector('.section-meta').textContent, /^1 версия · последняя загрузка 25\.11\.2026 15:25 · Техническое задание$/);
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
  assert.equal(body.querySelector('.version-label').textContent, 'Ревизия №5');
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
  assert.equal(document.getElementById('requirement-target').textContent, 'ТЗ · Техническое задание · следующая версия: Ревизия №6');
  document.getElementById('requirement-cancel').click();
  assert.equal(document.getElementById('requirement-dialog').open, false);
});

test('блок требований поддерживает несколько видов требований из дерева сервера', async (t) => {
  const tree = {
    ...TREE,
    requirements: [
      { key: 'tz', code: 'ТЗ', title: 'Техническое задание', versions: TZ_VERSIONS, uploadUrl: '/api/uploads/tz' },
      { key: 'brief', code: 'БР', title: 'Бриф', versions: [], uploadUrl: '/api/uploads/brief' },
    ],
  };
  const dom = openPage(t, { tree });
  await settle();
  const document = dom.window.document;
  assert.equal(document.getElementById('requirements-sub').textContent, 'Компания · 2 требования · 1 файл');
  const rows = [...document.querySelectorAll('.requirement')];
  assert.deepEqual(rows.map((row) => row.dataset.key), ['tz', 'brief']);
  assert.deepEqual(rows.map((row) => row.querySelector('.section-code').textContent), ['ТЗ', 'БР']);
  assert.match(rows[1].querySelector('.section-meta').textContent, /^версий пока нет · Бриф$/);
  click(dom.window, rows[1].querySelector('.section-toggle'));
  assert.equal(rows[1].querySelector('.section-body').hidden, false);
  assert.match(rows[1].querySelector('.section-body').textContent, /Требования ещё не загружены/);
  assert.equal(rows[1].querySelector('.requirement-upload').disabled, false);
});

test('окно загрузки требования отправляет PDF на адрес вида требований и обновляет строку ТЗ', async (t) => {
  const requests = [];
  let uploaded = false;
  class FakeXHR {
    constructor() {
      this.upload = { addEventListener() {} };
      this.listeners = {};
      requests.push(this);
    }
    open(method, url) { this.method = method; this.url = url; }
    addEventListener(type, listener) { this.listeners[type] = listener; }
    send() { this.sent = true; }
    abort() { this.aborted = true; }
    respond(status, payload) {
      this.status = status;
      this.responseText = JSON.stringify(payload);
      this.listeners.load?.();
    }
  }
  const dom = openPage(t, {
    onFetch(url, init, method, getTree) {
      if (url.pathname === '/api/uploads' && uploaded) {
        const tree = getTree();
        tree.tz.versions = [
          ...tree.tz.versions,
          { ...TZ_VERSIONS[0], n: 6, file: 'ТЗ по жилым домам. Ревизия 6.pdf', uploadedAt: '18.12.2026 12:00' },
        ];
        return responseOf(200, { tree });
      }
      return null;
    },
  });
  const { window } = dom;
  window.XMLHttpRequest = FakeXHR;
  await settle();
  const document = window.document;
  const upload = document.querySelector('.requirement-upload');
  click(window, upload);
  assert.equal(document.getElementById('requirement-dialog').open, true);
  assert.equal(document.getElementById('requirement-dialog-title').textContent, 'Загрузка новой версии требования');
  assert.equal(document.getElementById('requirement-target').textContent, 'ТЗ · Техническое задание · следующая версия: Ревизия №6');
  const fileInput = document.getElementById('requirement-file');
  const start = document.getElementById('requirement-start');
  assert.equal(start.disabled, true);
  Object.defineProperty(fileInput, 'files', {
    configurable: true,
    value: [new window.File(['%PDF-1.4'], 'ТЗ по жилым домам. Ревизия 6.pdf', { type: 'application/pdf' })],
  });
  fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(start.disabled, false);
  click(window, start);
  await settle(20);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].url, '/api/uploads/tz');
  assert.equal(requests[0].sent, true);

  uploaded = true;
  requests[0].respond(201, { record: { n: 6, document_id: 'tz_2' } });
  await settle();
  assert.equal(document.getElementById('requirement-dialog').open, false);
  const row = document.querySelector('.requirement');
  assert.equal(row.querySelector('.section-current').textContent, '№6');
  assert.match(row.querySelector('.section-meta').textContent, /^2 версии · последняя загрузка 18\.12\.2026 12:00/);
  assert.equal(row.querySelector('.section-body').hidden, false, 'после загрузки строка раскрывается и показывает новую ревизию');
  assert.match(row.querySelector('.section-body').textContent, /Ревизия №6/);
  assert.match(document.getElementById('status-line').textContent, /Загружена новая версия требования ТЗ — Ревизия №6/);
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

test('TXT требования преобразуется в DOCX перед отправкой на /api/uploads/tz', async (t) => {
  const requests = [];
  class FakeXHR {
    constructor() {
      this.upload = { addEventListener() {} };
      this.listeners = {};
      requests.push(this);
    }
    open(method, url) { this.method = method; this.url = url; }
    addEventListener(type, listener) { this.listeners[type] = listener; }
    send(form) { this.form = form; this.sent = true; }
    abort() { this.aborted = true; }
  }
  const dom = openPage(t);
  const { window } = dom;
  window.XMLHttpRequest = FakeXHR;
  await settle();
  const document = window.document;
  click(window, document.getElementById('requirements-upload'));
  assert.equal(document.getElementById('requirement-dialog').open, true);
  const fileInput = document.getElementById('requirement-file');
  const text = 'Проверка звукоизоляции\nВторая строка <&>\tтаб';
  Object.defineProperty(fileInput, 'files', {
    configurable: true,
    value: [new window.File([text], 'проверка звкоизоляции.txt', { type: 'text/plain' })],
  });
  fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(document.getElementById('requirement-start').disabled, false);
  assert.equal(document.getElementById('requirement-hint').hidden, false);
  assert.match(document.getElementById('requirement-hint').textContent, /TXT будет преобразован в DOCX/);
  click(window, document.getElementById('requirement-start'));
  await settle(40);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].url, '/api/uploads/tz');
  assert.equal(requests[0].sent, true);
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
  document.getElementById('requirement-cancel').click();
  assert.equal(window.__demoErrors, undefined);
});
