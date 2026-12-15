// Разметка отчёта и сводки для Telegram: экранирование, markdown, усечение, вердикты, вложения.
import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, infoCard, renderReport, reportHtml, statusIcon, statusLabel, summaryHtml } from '../bot/format.mjs';

test('экранирование: спецсимволы HTML становятся текстом', () => {
  assert.equal(escapeHtml('a < b & c > d'), 'a &lt; b &amp; c &gt; d');
});

test('отчёт: первая строка вердикта остаётся первой и получает знак', () => {
  const html = reportHtml('соответствует\n- факт по п. 1.1');
  assert.ok(html.startsWith('✅ соответствует'));
});

test('отчёт: ==важное== подчёркивается', () => {
  const html = renderReport('Итог: ==сдвиг по п. 1.2== подтверждён').html;
  assert.equal(html, 'Итог: <u>сдвиг по п. 1.2</u> подтверждён');
});

test('отчёт: вердикт получает эмодзи по смыслу', () => {
  assert.ok(renderReport('соответствует\nтекст').html.startsWith('✅ соответствует'));
  assert.ok(renderReport('соответствует частично').html.startsWith('⚠️ соответствует частично'));
  assert.ok(renderReport('отклонение').html.startsWith('⛔ отклонение'));
  assert.ok(renderReport('не проверено').html.startsWith('❓ не проверено'));
});

test('отчёт: знак ставится к вердикту и после идентификатора записи', () => {
  assert.equal(renderReport('ТЗ5-0001\nсоответствует\nтекст').html, 'ТЗ5-0001\n✅ соответствует\nтекст');
});

test('статус проверки: цветные иконки и подпись для карточки', () => {
  assert.equal(statusIcon(''), '⚪');
  assert.equal(statusIcon('соответствует'), '✅');
  assert.equal(statusIcon('соответствует частично'), '🟡');
  assert.equal(statusIcon('частично'), '🟡');
  assert.equal(statusIcon('отклонение'), '🟠');
  assert.equal(statusIcon('не соответствует'), '🔴');
  assert.equal(statusIcon('не проверено'), '⚪');
  assert.equal(statusLabel('соответствует'), '✅ соответствует');
  assert.equal(statusLabel('соответствует частично'), '🟡 соответствует частично');
  assert.equal(statusLabel('частично'), '🟡 частично');
  assert.equal(statusLabel('не соответствует'), '🔴 не соответствует');
  assert.equal(statusLabel('отклонение'), '🟠 отклонение');
  assert.equal(statusLabel('не проверено'), '⚪ не проверено');
  assert.equal(statusLabel(''), '');
});

test('отчёт: без вердикта знак не добавляется', () => {
  assert.equal(renderReport('Итог\nтекст').html, 'Итог\nтекст');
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

/** Проверить, что все теги Telegram в отчёте закрыты и правильно вложены. */
const assertBalanced = (html) => {
  const stack = [];
  for (const [tag] of html.matchAll(/<a\b[^>]*>|<\/a>|<\/?(?:b|i|s|u|code|pre|blockquote)>/g)) {
    const name = /^<\/?([a-z]+)/.exec(tag)[1];
    if (tag.startsWith('</')) assert.equal(stack.pop(), name, html.slice(-40));
    else stack.push(name);
  }
  assert.deepEqual(stack, [], html.slice(-40));
};

test('отчёт: усечение сохраняет целые теги и закрывает открытые', () => {
  const html = reportHtml(`**жирно**${'а'.repeat(5000)}`);
  assert.ok(html.length <= 4096, String(html.length));
  assert.match(html, /…$/);
  assert.ok(html.includes('<b>жирно</b>'), html.slice(0, 40));
  assert.doesNotMatch(html, /<[^>]*…$/);
  assert.doesNotMatch(html, /&[^;]*…$/);
  assertBalanced(html);
});

test('отчёт: усечение внутри тега или сущности не оставляет обрывков', () => {
  const entity = reportHtml(`${'а'.repeat(4073)}<${'а'.repeat(100)}`);
  const tag = reportHtml(`${'а'.repeat(4074)}**жирно**${'а'.repeat(100)}`);
  for (const html of [entity, tag]) {
    assert.ok(html.length <= 4096, String(html.length));
    assert.match(html, /…$/);
    assert.doesNotMatch(html, /<[^>]*…$/);
    assert.doesNotMatch(html, /&[^;]*…$/);
    assertBalanced(html);
  }
  assert.ok(!entity.includes('&lt'), entity.slice(-20));
  assert.ok(!tag.includes('<'), tag.slice(-20));
});

test('отчёт: непарный жирный остаётся текстом, код размечается', () => {
  const html = reportHtml('**a `b** c`');
  assert.match(html, /\*\*a /);
  assert.match(html, /<code>b\*\* c<\/code>/);
  assertBalanced(html);
});

test('отчёт: перекрёстная разметка отправляется экранированным текстом', () => {
  const html = reportHtml('~~a *b~~ c*');
  assert.match(html, /~~a \*b~~ c\*/);
  assert.doesNotMatch(html, /<s>|<i>/, html);
  assertBalanced(html);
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

test('отчёт renderReport: заголовок становится жирной строкой', () => {
  assert.equal(renderReport('## Итог\n\nтекст').html, '<b>Итог</b>\nтекст');
  assert.equal(renderReport('# Верхний').html, '<b>Верхний</b>');
  assert.equal(renderReport('###### Нижний').html, '<b>Нижний</b>');
});

test('отчёт renderReport: маркированный и нумерованный списки', () => {
  assert.equal(renderReport('- один\n- два').html, '• один\n• два');
  assert.equal(renderReport('- один\n  - два').html, '• один\n  • два');
  assert.equal(renderReport('1. один\n2. два').html, '1. один\n2. два');
});

test('отчёт renderReport: цитата и разделитель', () => {
  assert.equal(renderReport('> важно\n> очень').html, '<blockquote>важно\nочень</blockquote>');
  assert.equal(renderReport('---').html, '———');
});

test('отчёт renderReport: таблица становится строками, заголовок жирным', () => {
  const { html } = renderReport('| A | B |\n|---|---|\n| 1 | 2 |');
  assert.equal(html, '• <b>A · B</b>\n• 1 · 2');
});

test('отчёт renderReport: ссылки, курсив, зачёркивание и блок кода', () => {
  assert.equal(renderReport('[сайт](https://example.com)').html, '<a href="https://example.com">сайт</a>');
  assert.equal(renderReport('*мягко* _тоже_ ~~чёрт~~').html, '<i>мягко</i> <i>тоже</i> <s>чёрт</s>');
  assert.equal(renderReport('```\na < b\n```').html, '<pre>a &lt; b</pre>');
});

test('отчёт renderReport: не-http ссылка остаётся текстом', () => {
  assert.equal(renderReport('[файл](ftp://example.com/x)').html, 'файл');
});

test('отчёт renderReport: HTML агента экранируется', () => {
  assert.equal(renderReport('<script>x</script>').html, '&lt;script&gt;x&lt;/script&gt;');
});

test('отчёт renderReport: картинка вложения уходит из текста в media', () => {
  const { html, media } = renderReport('Итог\n\n![схема](D:\\store\\attachments\\v1\\objects\\ab\\cd)');
  assert.equal(html, 'Итог');
  assert.deepEqual(media, [{ path: 'D:/store/attachments/v1/objects/ab/cd', alt: 'схема', kind: 'image' }]);
});

test('отчёт renderReport: ссылка на файл вложения уходит в media как документ', () => {
  const { html, media } = renderReport('[ведомость](D:/store/attachments/v1/objects/ab/ef)');
  assert.equal(html, '');
  assert.deepEqual(media, [{ path: 'D:/store/attachments/v1/objects/ab/ef', alt: 'ведомость', kind: 'file' }]);
});

test('карточка Info: текст проверки, требование, описание и источник', () => {
  const html = infoCard({
    id: 'ТЗ5-0001', short: 'Основание <для проверки>', quote: 'Решение № 1833', rule: 'в составе проекта есть(основание)', section: '1.1', page: 6,
  }, { short: 'Раздел 1' });
  assert.match(html, /Текст проверки/);
  assert.match(html, /Основание &lt;для проверки&gt;/);
  assert.match(html, /Требование ТЗ/);
  assert.match(html, /Решение № 1833/);
  assert.match(html, /Описание \(правило проверки\)/);
  assert.match(html, /в составе проекта есть\(основание\)/);
  assert.match(html, /Раздел 1 · п\. 1\.1 · стр\. 6/);
});

test('отчёт renderReport: внешняя картинка остаётся ссылкой и не скачивается', () => {
  const { html, media } = renderReport('![график](https://example.com/x.png)');
  assert.equal(html, '<a href="https://example.com/x.png">график</a>');
  assert.deepEqual(media, []);
});

test('отчёт renderReport: усечение сохраняет баланс всех тегов и пометку', () => {
  const answer = `## Итог\n\n> ${'цитата '.repeat(800)}\n\n${'**жирно** и `код` — '.repeat(300)}`;
  const { html } = renderReport(answer);
  assert.ok(html.length <= 4096, String(html.length));
  assert.match(html, /…$/);
  assert.doesNotMatch(html, /<[^>]*…$/);
  assert.doesNotMatch(html, /&[^;]*…$/);
  assertBalanced(html);
});
