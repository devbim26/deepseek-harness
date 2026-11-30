import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Разметка ответа агента живёт в странице демо: тест берёт её из исходника страницы и разбирает в Node.
const PAGE = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'index.html');
const FROM = '/* ---------- Разметка ответа агента ---------- */';
const TO = '/* ---------- Проверка агентом ---------- */';

const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const page = readFileSync(PAGE, 'utf8');
const source = page.slice(page.indexOf(FROM), page.indexOf(TO));
const { renderMarkdown } = new Function('esc', `${source}\nreturn { renderMarkdown };`)(esc);

const ATTACHMENT = 'C:/Users/Lenovo/.dsh-north-waterfront/attachments/v1/objects/c1/c1f880c8368f2205441304ec9b77714d04551f00014b92ed475dff66c006e39d';

test('ответ агента: таблица, жирный и абзац', () => {
  const html = renderMarkdown([
    '**Соответствует:** полнота не подтверждена.',
    '',
    '| ID | Лист | Статус |',
    '|---|---|---|',
    '| W-1 | л. 44 | OK |',
  ].join('\n'));
  assert.match(html, /<p><strong>Соответствует:<\/strong> полнота не подтверждена\.<\/p>/);
  assert.match(html, /<table>/);
  assert.match(html, /<th>ID<\/th><th>Лист<\/th><th>Статус<\/th>/);
  assert.match(html, /<td>W-1<\/td><td>л\. 44<\/td><td>OK<\/td>/);
});

test('ответ агента: список с вложенным пунктом и разделитель колонок', () => {
  const html = renderMarkdown('- пункт один\n- пункт два\n  - вложенный\n');
  assert.equal(html, '<ul><li>пункт один</li><li>пункт два<ul><li>вложенный</li></ul></li></ul>');
});

test('ответ агента: маркер и нумерация на одном уровне дают два списка', () => {
  const html = renderMarkdown('- пункт\n1. нумерованный\n');
  assert.equal(html, '<ul><li>пункт</li></ul><ol><li>нумерованный</li></ol>');
});

test('ответ агента: картинка файла вложения идёт через сервер демо', () => {
  const html = renderMarkdown(`![Кроп цоколя](<${ATTACHMENT}>)`);
  const url = `/api/nw/attachment?path=${encodeURIComponent(ATTACHMENT)}`;
  assert.match(html, new RegExp(`<a href="${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
  assert.match(html, /<img src="/);
  assert.match(html, /alt="Кроп цоколя"/);
});

test('ответ агента: ссылка на http открывается, ссылка на локальный файл остаётся текстом', () => {
  const http = renderMarkdown('[отчёт](https://example.com/отчёт.pdf)');
  assert.match(http, /<a href="https:\/\/example\.com\/отчёт\.pdf" target="_blank" rel="noopener">отчёт<\/a>/);
  const local = renderMarkdown('Опубликован [PDF-отчёт](<TZ5-0161_7.3.pdf>) в панели «Отчёты».');
  assert.match(local, /<span>PDF-отчёт<span class="md-path">TZ5-0161_7\.3\.pdf<\/span><\/span>/);
  assert.doesNotMatch(local, /<a href/);
});

test('ответ агента: HTML агента экранируется', () => {
  const html = renderMarkdown('<script>alert(1)</script> и <b>жирный</b>');
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;b&gt;жирный&lt;\/b&gt;/);
});

test('ответ агента: пустой ответ даёт пустую разметку', () => {
  assert.equal(renderMarkdown(''), '');
  assert.equal(renderMarkdown(null), '');
});
