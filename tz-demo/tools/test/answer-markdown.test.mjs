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
const { renderMarkdown, renderMarkdownBlocks, splitAnswerBlocks, agentVerdict } = new Function('esc', `${source}\nreturn { renderMarkdown, renderMarkdownBlocks, splitAnswerBlocks, agentVerdict };`)(esc);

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

test('ответ агента: разметка — список блоков, текст разметки — те же блоки подряд', () => {
  const blocks = renderMarkdownBlocks('первый абзац\n\n| ID | Лист |\n|---|---|\n| W-1 | 58 |\n\n- пункт');
  assert.deepEqual(blocks, [
    '<p>первый абзац</p>',
    '<div class="md-table-wrap"><table><thead><tr><th>ID</th><th>Лист</th></tr></thead><tbody><tr><td>W-1</td><td>58</td></tr></tbody></table></div>',
    '<ul><li>пункт</li></ul>',
  ]);
  assert.equal(renderMarkdown('первый абзац\n\n- пункт'), '<p>первый абзац</p><ul><li>пункт</li></ul>');
});

test('ответ агента: основной вывод — первый блок, подробности — остальные блоки', () => {
  const { lead, more } = splitAnswerBlocks(renderMarkdownBlocks([
    '**Соответствует частично.** В АР предусмотрено ограничение.',
    '',
    'Адрес доказательства: комплект АР, лист 58.',
    '',
    '| ID | Лист |',
    '|---|---|',
    '| W-1 | 58 |',
  ].join('\n')));
  assert.deepEqual(lead, ['<p><strong>Соответствует частично.</strong> В АР предусмотрено ограничение.</p>']);
  assert.deepEqual(more, [
    '<p>Адрес доказательства: комплект АР, лист 58.</p>',
    '<div class="md-table-wrap"><table><thead><tr><th>ID</th><th>Лист</th></tr></thead><tbody><tr><td>W-1</td><td>58</td></tr></tbody></table></div>',
  ]);
});

test('ответ агента: заголовки перед первым блоком входят в основной вывод', () => {
  const { lead, more } = splitAnswerBlocks(renderMarkdownBlocks('#### Вердикт\nСоответствует.\n\nАдрес: лист 58.'));
  // Заголовок ответа сдвинут на три уровня вниз: «####» в ответе — h6 на странице.
  assert.deepEqual(lead, ['<h6>Вердикт</h6>', '<p>Соответствует.</p>']);
  assert.deepEqual(more, ['<p>Адрес: лист 58.</p>']);
});

test('ответ агента: один блок и пустой ответ — без подробностей', () => {
  assert.deepEqual(splitAnswerBlocks(renderMarkdownBlocks('Соответствует.')), { lead: ['<p>Соответствует.</p>'], more: [] });
  assert.deepEqual(splitAnswerBlocks(renderMarkdownBlocks('')), { lead: [], more: [] });
});

test('вердикт агента: читается из первой фразы ответа', () => {
  assert.equal(agentVerdict('**Соответствует частично.** В АР предусмотрено ограничение ≤ 1,7 м, но фактическая высота ручки не подтверждена.\n\nАдрес доказательства: лист 58.'), 'partial');
  assert.equal(agentVerdict('Частично соответствует — не хватает ведомости.'), 'partial');
  assert.equal(agentVerdict('Соответствует: высота ручки 1,5 м.'), 'pass');
  assert.equal(agentVerdict('Не соответствует. Высота ручки 1,9 м.'), 'fail');
  assert.equal(agentVerdict('**Вердикт:** ОТКЛОНЕНИЕ — ручка выше 1,7 м'), 'fail');
  assert.equal(agentVerdict('#### Вердикт\nСоответствует частично.\n\n- адрес: лист 15.'), 'partial');
  assert.equal(agentVerdict('- **Итог проверки:** СООТВЕТСТВУЕТ ЧАСТИЧНО\n- Адрес: лист 15.'), 'partial');
  assert.equal(agentVerdict('Не проверено: факт по требованию не найден ни в одном документе.'), 'na');
});

test('вердикт агента: поздние слова абзаца и другие блоки вердикт не задают', () => {
  assert.equal(agentVerdict('Соответствует. В старой ревизии условие не выполнено.'), 'pass');
  assert.equal(agentVerdict('Высота ручки 1,5 м по листу 58.\n\nВердикт: соответствует.'), '');
  assert.equal(agentVerdict(''), '');
  assert.equal(agentVerdict(null), '');
});
