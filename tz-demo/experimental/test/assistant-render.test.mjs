// Рендерер ответов ассистента: markdown, подсветка, цитаты DOC6, источники, галерея,
// переписывание URL картинок на прокси и экранирование недоверенного текста.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const RENDER = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'assistant-render.js'), 'utf8');

function openRender(url = 'http://127.0.0.1:8770/index.html') {
  const dom = new JSDOM(`<!DOCTYPE html><html><body><script>${RENDER}</script></body></html>`, {
    url,
    runScripts: 'dangerously',
  });
  return { window: dom.window, R: dom.window.TZAssistantRender };
}

test('md: заголовки, списки, таблицы, код, ссылки, mark и экранирование', () => {
  const { R } = openRender();
  const html = R.md('## Заголовок\n\n- один\n- два\n\n| Ключ | Значение |\n|---|---|\n| A | **1** |\n\n```js\nconst a = 1 < 2;\n```\n\n[сайт](https://example.com) <script>alert(1)</script> !важно!', { mode: 'docs' });
  assert.match(html, /<h4>Заголовок<\/h4>/);
  assert.match(html, /<ul><li>один<\/li><li>два<\/li><\/ul>/);
  assert.match(html, /<table>.*<th>Ключ<\/th>.*<td>A<\/td><td><b>1<\/b><\/td>/s);
  assert.match(html, /<div class="as-cb">.*<code>const a = 1 &lt; 2;<\/code>/s);
  assert.match(html, /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer">сайт<\/a>/);
  assert.match(html, /<mark>важно<\/mark>/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /data-copy="const a = 1 &lt; 2;"/);
});

test('normAnswerHtml: цитаты, mark, источники, галерея и переписывание ссылок', () => {
  const { R } = openRender();
  const response = {
    answer: 'См. *(СН 2.04.01-2020, п.15.1, стр.36)* [1] и [1]. !Жёсткое требование!',
    found: true,
    sources: [
      { code: 'СН 2.04.01-2020', title: 'Защита от шума', prefix: 'п.', num: '15.1', page: 36 },
      { code: 'ТКП 45-2.04-153-2009', prefix: 'п.', num: '5.2', page: 8, cancelled: '01.11.2018', replaced_by: 'СН 2.04.01-2020' },
    ],
    figures: [{ token: 'рис. 7.1', image: '/figure?doc=cn_20401&file=figures/img_1.png' }],
    hits: [{ token: '[СН 2.04.01-2020, п.15.1, стр.36]', kind: 'point', page_printed: 36, snippet: 'Допускаемый уровень шума' }],
    meta: { total_s: 4.2, retrieve_s: 0.4, llm_s: 3.1, usage: { total_tokens: 950 } },
    dropped_citations: ['СН 9.99.99-2020, п.1'],
  };
  const html = R.normAnswerHtml(response);
  assert.match(html, /class="as-cite as-citelink"[^>]*data-q="СН 2\.04\.01-2020, п\.15\.1, стр\.36"/);
  assert.match(html, /<i>\(СН 2\.04\.01-2020, п\.15\.1, стр\.36\)<\/i> <b>\[1\]<\/b>/);
  assert.match(html, /<mark>Жёсткое требование<\/mark>/);
  assert.match(html, /<div class="as-srcs"><div class="as-srcs-h">Источники<\/div>/);
  assert.match(html, /data-q="ТКП 45-2\.04-153-2009, п\.5\.2"/);
  assert.match(html, /отменён с 01\.11\.2018/);
  assert.match(html, /src="\/api\/assistant\/norm\/figure\?doc=cn_20401&amp;file=figures%2Fimg_1\.png"/);
  assert.match(html, /Отброшены цитаты вне контекста: СН 9\.99\.99-2020, п\.1/);
  assert.match(html, /всего 4\.2 с \(поиск 0\.4 с · LLM 3\.1 с\)/);
  assert.match(html, /950 токенов/);
  assert.match(html, /Найденные фрагменты \(1\)/);
  const dom = new JSDOM(`<div class="as-bubble">${html}</div>`);
  const first = dom.window.document.querySelector('.as-citelink');
  assert.equal(R.citationQuery(first), 'СН 2.04.01-2020, п.15.1, стр.36');
});

test('normAnswerHtml: замечания к опоре на источники рендерятся как markdown', () => {
  const { R } = openRender();
  const response = {
    answer: 'См. *(СН 2.04.01-2020, п.9.2, стр.15)* [1].',
    found: true,
    sources: [{ code: 'СН 2.04.01-2020', title: 'Защита от шума', prefix: 'п.', num: '9.2', page: 15 }],
    grounding_issues: [
      '**Нормативные значения по таблице 9.2** (примеры):\n\n| Конструкция | $R_{w,норм}$, дБ |\n|---|---|\n| Перекрытия между помещениями квартир (кат.',
      'А/Б/В) | 54/52/50 |',
    ],
  };
  const html = R.normAnswerHtml(response);
  assert.match(html, /Замечания к опоре на источники/);
  assert.match(html, /<b>Нормативные значения по таблице 9\.2<\/b>/);
  assert.match(html, /<table>.*<th>Конструкция<\/th>.*<td>Перекрытия между помещениями квартир \(кат\. А\/Б\/В\)<\/td><td>54\/52\/50<\/td>/s);
  assert.doesNotMatch(html, /\*\*Нормативные/);
  assert.doesNotMatch(html, /кат\.; А/);
});

test('docsAnswerHtml: markdown, вложения NW через прокси и ссылки', () => {
  const { R } = openRender('http://127.0.0.1:8770/index.html?quarter=7');
  const html = R.docsAnswerHtml('**Ответ:** толщина 150 мм (АР, лист 14).\n\n![Схема](/api/nw/attachment?path=img/1.png)\n\n[лист](https://example.com/a?x=1&y=2)');
  assert.match(html, /<div class="as-md">/);
  assert.match(html, /<b>Ответ:<\/b> толщина 150 мм/);
  assert.match(html, /<img class="as-embed" src="\/api\/nw\/attachment\?path=img%2F1\.png"/);
  assert.match(html, /href="https:\/\/example\.com\/a\?x=1&amp;y=2" target="_blank" rel="noopener noreferrer"/);
  const attachmentPath = 'C:\\Users\\Lenovo\\.dsh-north-waterfront\\attachments\\v1\\objects\\77\\777a1a03ccec50cec3f17a2969a7d3613d145d143547f58199d131ff983f1417';
  const attachmentHtml = R.docsAnswerHtml(`![Указания по уплотнению грунта](<${attachmentPath}>)`);
  assert.match(attachmentHtml, /src="\/api\/nw\/attachment\?path=C%3A%5CUsers%5CLenovo%5C\.dsh-north-waterfront%5Cattachments%5Cv1%5Cobjects%5C77%5C777a/);
  const invalidAttachment = R.docsAnswerHtml(`![Файл](<C:\\temp\\attachments\\v1\\objects\\..\\secret.png>)`);
  assert.doesNotMatch(invalidAttachment, /api\/nw\/attachment/);
  const spacedAttachment = R.docsAnswerHtml(`![Схема](<C:\\Users\\Lenovo\\.dsh-north-waterfront\\attachments\\v1\\objects\\77\\some file.png>)`);
  assert.match(spacedAttachment, /src="\/api\/nw\/attachment\?path=[^"]*some%20file\.png"/);
  assert.equal(R.errorHtml('<bad>').includes('&lt;bad&gt;'), true);
  assert.equal(R.srcQuery({ code: 'СН 2.04.01-2020', prefix: 'титул' }), 'СН 2.04.01-2020');
  assert.equal(R.srcQuery({ code: 'СН 2.04.01-2020', prefix: 'п.', num: '15.1' }), 'СН 2.04.01-2020, п.15.1');
});
