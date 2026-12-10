// Разметка отчёта и сводки для Telegram: экранирование, markdown, усечение, вердикты.
import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, reportHtml, summaryHtml } from '../bot/format.mjs';

test('экранирование: спецсимволы HTML становятся текстом', () => {
  assert.equal(escapeHtml('a < b & c > d'), 'a &lt; b &amp; c &gt; d');
});

test('отчёт: первая строка вердикта остаётся первой', () => {
  const html = reportHtml('соответствует\n- факт по п. 1.1');
  assert.ok(html.startsWith('соответствует'));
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

/** Проверить, что теги `<b>` и `<code>` закрыты и правильно вложены. */
const assertBalanced = (html) => {
  const stack = [];
  for (const [tag] of html.matchAll(/<b>|<\/b>|<code>|<\/code>/g)) {
    if (tag.startsWith('</')) assert.equal(stack.pop(), tag, html.slice(-40));
    else stack.push(tag === '<b>' ? '</b>' : '</code>');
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

test('отчёт: перекрёстная разметка отправляется экранированным текстом', () => {
  const html = reportHtml('**a `b** c`');
  assert.match(html, /\*\*a/);
  assert.doesNotMatch(html, /<b>|<code>/, html);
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
