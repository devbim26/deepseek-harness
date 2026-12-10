// Разметка отчёта агента и сводки для Telegram: экранирование, markdown → HTML, усечение.
import { MESSAGE_LIMIT } from './telegram.mjs';

/**
 * Экранирование текста для HTML Telegram.
 * @param {string} text исходный текст.
 * @returns {string} текст без управляющих символов HTML.
 */
export const escapeHtml = (text) => String(text)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

/** Снять оборванный хвост: незакрытый тег, незавершённую сущность и одинокий старший суррогат. */
const trimBrokenTail = (html) => {
  let kept = html;
  const tag = kept.lastIndexOf('<');
  if (tag > kept.lastIndexOf('>')) kept = kept.slice(0, tag);
  const entity = kept.lastIndexOf('&');
  if (entity > kept.lastIndexOf(';')) kept = kept.slice(0, entity);
  const last = kept.charCodeAt(kept.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? kept.slice(0, -1) : kept;
};

/** Дописать закрывающие теги для `<b>` и `<code>`, оставшихся открытыми в усечённом префиксе. */
const closeTags = (html) => {
  const stack = [];
  for (const [tag] of html.matchAll(/<b>|<\/b>|<code>|<\/code>/g)) {
    if (tag === '</b>' || tag === '</code>') stack.pop();
    else stack.push(tag === '<b>' ? '</b>' : '</code>');
  }
  return `${html}${stack.reverse().join('')}`;
};

/**
 * Проверить вложенность тегов `<b>` и `<code>`: Telegram отвергает сообщение с перекрёстными тегами.
 * @param {string} html размеченный текст.
 * @returns {boolean} true — все теги закрыты и правильно вложены.
 */
const isBalanced = (html) => {
  const stack = [];
  for (const [tag] of html.matchAll(/<b>|<\/b>|<code>|<\/code>/g)) {
    if (tag === '</b>' || tag === '</code>') {
      if (stack.pop() !== tag) return false;
    } else stack.push(tag === '<b>' ? '</b>' : '</code>');
  }
  return stack.length === 0;
};

/**
 * Отчёт агента в HTML Telegram: markdown-жирный и моноширинный переводятся в теги, остальное экранируется.
 * @param {string} answer ответ агента.
 * @returns {string} текст не длиннее `MESSAGE_LIMIT`.
 */
export const reportHtml = (answer) => {
  const plain = escapeHtml(String(answer ?? '').trim());
  const marked = plain
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>');
  const text = isBalanced(marked) ? marked : plain;
  if (text.length <= MESSAGE_LIMIT) return text;
  const kept = trimBrokenTail(text.slice(0, MESSAGE_LIMIT - 20)).trimEnd();
  return `${closeTags(kept)}…`;
};

/**
 * Сводка по набору проверок.
 * @param {Array<{id: string, verdict: string, report: boolean}>} rows строки сводки.
 * @returns {string} текст сводки.
 */
export const summaryHtml = (rows) => rows
  .map((row) => `${escapeHtml(row.id)} — ${escapeHtml(row.verdict)}${row.report ? ' · PDF' : ' · без отчёта'}`)
  .join('\n');
