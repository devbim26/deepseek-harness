// Разметка отчёта агента и сводки для Telegram: экранирование, markdown → HTML, усечение, вложения.
// Ответ агента недоверенный: текст сперва экранируется целиком, теги ставит только этот модуль;
// ссылки допускаются http(s), файлы вложений уходят из текста в media и скачиваются через демо.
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

// Адрес ссылки стоит внутри атрибута href — кавычки экранируются дополнительно.
const escapeHref = (text) => escapeHtml(text).replace(/"/g, '&quot;');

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

// Теги, которые модуль ставит в отчёт: Telegram понимает только их.
const TAG_PATTERN = /<a\b[^>]*>|<\/a>|<\/?(?:b|i|s|u|code|pre|blockquote)>/g;

/** Имя тега из его текстовой формы. */
const tagName = (tag) => /^<\/?([a-z]+)/.exec(tag)[1];

/** Дописать закрывающие теги для тегов, оставшихся открытыми в усечённом префиксе. */
const closeTags = (html) => {
  const stack = [];
  for (const [tag] of html.matchAll(TAG_PATTERN)) {
    if (tag.startsWith('</')) stack.pop();
    else stack.push(`</${tagName(tag)}>`);
  }
  return `${html}${stack.reverse().join('')}`;
};

/**
 * Проверить вложенность тегов: Telegram отвергает сообщение с перекрёстными тегами.
 * @param {string} html размеченный текст.
 * @returns {boolean} true — все теги закрыты и правильно вложены.
 */
const isBalanced = (html) => {
  const stack = [];
  for (const [tag] of html.matchAll(TAG_PATTERN)) {
    if (tag.startsWith('</')) {
      if (stack.pop() !== tagName(tag)) return false;
    } else stack.push(tagName(tag));
  }
  return stack.length === 0;
};

/** Усечь размеченный текст до предела сообщения, не разрывая теги и сущности. */
const truncate = (html) => {
  if (html.length <= MESSAGE_LIMIT) return html;
  const kept = trimBrokenTail(html.slice(0, MESSAGE_LIMIT - 20)).trimEnd();
  return `${closeTags(kept)}…`;
};

const MD_HEADING = /^(#{1,6})\s+(.*)$/;
const MD_RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const MD_QUOTE = /^>\s?(.*)$/;
const MD_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const MD_DIVIDER = /^\s*\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/;

// Файл вложения на диске сайта NW: путь вида <корень>/attachments/v1/objects/<папка>/<файл>.
// Обратные слэши приводятся к прямым — дедупликация идёт по нормализованному пути.
const attachmentSource = (value) => {
  const text = String(value ?? '').trim().replace(/\\/g, '/');
  const at = text.lastIndexOf('/attachments/v1/objects/');
  if (at < 0) return '';
  const rest = text.slice(at + '/attachments/v1/objects/'.length);
  return /^[^/]+\/[^/]+$/.test(rest) ? text : '';
};

// Адрес в ссылке: в угловых скобках — с пробелами, без них — до пробела или закрывающей скобки.
const mdTarget = (raw) => {
  const text = String(raw ?? '').trim();
  const angled = /^<([^<>]*)>$/.exec(text);
  return (angled ? angled[1] : text).trim();
};

// Жирный, курсив, зачёркивание и маркер-подчёркивание в уже экранированном тексте.
const mdEmphasis = (text) => text
  .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  .replace(/\*([^*\n]+)\*/g, '<i>$1</i>')
  .replace(/(^|[\s(«"])_([^_\n]+)_(?=[\s.,;:!?)»]|$)/g, '$1<i>$2</i>')
  .replace(/~~([^~\n]+)~~/g, '<s>$1</s>')
  .replace(/==([^=\n]+)==/g, '<u>$1</u>');

// Картинка: файл вложения уходит из текста в media, http(s) остаётся ссылкой, иной адрес — текстом.
const mdImage = ({ alt, target }, media) => {
  const address = mdTarget(target);
  const file = attachmentSource(address);
  if (file) {
    media.push({ path: file, alt: String(alt).trim(), kind: 'image' });
    return '';
  }
  if (/^https?:\/\//i.test(address)) {
    return `<a href="${escapeHref(address)}">${mdEmphasis(escapeHtml(String(alt).trim() || address))}</a>`;
  }
  return mdEmphasis(escapeHtml(alt));
};

// Ссылка: http(s) — тегом, файл вложения уходит из текста в media, иной адрес остаётся текстом.
const mdLink = ({ label, target }, media) => {
  const text = mdEmphasis(escapeHtml(label));
  const address = mdTarget(target);
  if (/^https?:\/\//i.test(address)) return `<a href="${escapeHref(address)}">${text}</a>`;
  const file = attachmentSource(address);
  if (file) {
    media.push({ path: file, alt: String(label).trim(), kind: 'file' });
    return '';
  }
  return text;
};

// Плейсхолдер элемента строки: NUL, номер, вид (c — код, i — картинка, l — ссылка), NUL.
const NUL = String.fromCharCode(0);
const PLACEHOLDER = new RegExp(`${NUL}(\\d+)([cil])${NUL}`, 'g');

// Разбор строки: код, картинки и ссылки выносятся в плейсхолдеры до экранирования,
// поэтому разметка внутри них никогда не сталкивается с разметкой текста снаружи.
const mdInline = (text, media) => {
  const codes = [];
  const images = [];
  const links = [];
  let out = String(text ?? '').replace(/`([^`\n]+)`/g, (_, code) => {
    codes.push(code);
    return `${NUL}${codes.length - 1}c${NUL}`;
  });
  out = out.replace(/!\[([^\]]*)\]\(([^)]*)\)/g, (_, alt, target) => {
    images.push({ alt, target });
    return `${NUL}${images.length - 1}i${NUL}`;
  });
  out = out.replace(/\[([^\]]*)\]\(([^)]*)\)/g, (_, label, target) => {
    links.push({ label, target });
    return `${NUL}${links.length - 1}l${NUL}`;
  });
  out = mdEmphasis(escapeHtml(out));
  const restored = out.replace(PLACEHOLDER, (_, index, kind) => {
    const at = Number(index);
    if (kind === 'c') return `<code>${escapeHtml(codes[at])}</code>`;
    if (kind === 'i') return mdImage(images[at], media);
    return mdLink(links[at], media);
  });
  // Плейсхолдер, попавший внутрь подписи картинки или ссылки, восстанавливается текстом — без тегов.
  return restored.replace(PLACEHOLDER, (_, index, kind) => {
    const at = Number(index);
    if (kind === 'c') return escapeHtml(codes[at]);
    if (kind === 'i') return escapeHtml(images[at].alt);
    return escapeHtml(links[at].label);
  });
};

// Ячейки строки таблицы: крайние вертикальные черты не входят в ячейки.
const mdCells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());

// Ответ агента блоками: код, заголовок, разделитель, цитата, таблица, список, абзац — в теги Telegram.
// Каждый блок — одна или несколько строк итогового текста; пустые после разбора блоки пропускаются.
const renderBlocks = (text, media) => {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }
    if (/^```/.test(line.trim())) {
      const code = [];
      index += 1;
      while (index < lines.length && !/^```/.test(lines[index].trim())) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1;
      out.push(`<pre>${escapeHtml(code.join('\n'))}</pre>`);
      continue;
    }
    const heading = MD_HEADING.exec(line);
    if (heading) {
      const inner = mdInline(heading[2], media);
      if (inner.trim()) out.push(`<b>${inner}</b>`);
      index += 1;
      continue;
    }
    if (MD_RULE.test(line)) {
      out.push('———');
      index += 1;
      continue;
    }
    if (MD_QUOTE.test(line)) {
      const quote = [];
      while (index < lines.length && MD_QUOTE.test(lines[index])) {
        quote.push(MD_QUOTE.exec(lines[index])[1]);
        index += 1;
      }
      out.push(`<blockquote>${quote.map((row) => mdInline(row, media)).join('\n')}</blockquote>`);
      continue;
    }
    if (line.includes('|') && index + 1 < lines.length && MD_DIVIDER.test(lines[index + 1])) {
      const head = mdCells(line);
      index += 2;
      const rows = [];
      while (index < lines.length && lines[index].trim() && lines[index].includes('|')) {
        rows.push(mdCells(lines[index]));
        index += 1;
      }
      out.push(`• <b>${head.map((cell) => mdInline(cell, media)).join(' · ')}</b>`);
      for (const row of rows) out.push(`• ${row.map((cell) => mdInline(cell, media)).join(' · ')}`);
      continue;
    }
    if (MD_ITEM.test(line)) {
      const rows = [];
      while (index < lines.length) {
        const item = MD_ITEM.exec(lines[index]);
        if (item) {
          rows.push({ indent: item[1].length, marker: item[2], text: item[3] });
          index += 1;
          continue;
        }
        if (!lines[index].trim()) break;
        if (rows.length && /^\s+/.test(lines[index])) {
          rows[rows.length - 1].text += ` ${lines[index].trim()}`;
          index += 1;
          continue;
        }
        break;
      }
      // Уровень пункта — положение его отступа среди всех отступов списка: два пробела на уровень.
      const indents = [...new Set(rows.map((row) => row.indent))].sort((a, b) => a - b);
      for (const row of rows) {
        const marker = /\d/.test(row.marker) ? row.marker : '•';
        out.push(`${'  '.repeat(indents.indexOf(row.indent))}${marker} ${mdInline(row.text, media)}`);
      }
      continue;
    }
    const paragraph = [];
    while (index < lines.length && lines[index].trim() && !MD_HEADING.test(lines[index]) && !MD_RULE.test(lines[index])
      && !MD_QUOTE.test(lines[index]) && !MD_ITEM.test(lines[index])
      && !(lines[index].includes('|') && index + 1 < lines.length && MD_DIVIDER.test(lines[index + 1]))) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    const rendered = paragraph.map((row) => mdInline(row, media)).filter((row) => row.trim()).join('\n');
    if (rendered) out.push(rendered);
    else if (!paragraph.length) index += 1;
  }
  return out.filter((block) => block.trim()).join('\n');
};

// Откат при перекрёстной разметке: весь ответ экранированным текстом, вложения при этом сохраняются —
// из текста убирается только их markdown-форма, подписи остаются.
const plainFallback = (text) => escapeHtml(String(text)
  .replace(/!\[([^\]]*)\]\(([^)]*)\)/g, (_, alt) => alt)
  .replace(/\[([^\]]*)\]\(([^)]*)\)/g, (_, label, target) => (attachmentSource(mdTarget(target)) ? label : `[${label}](${target})`)));

// Знак вердикта: первые две строки ответа (перед ответом может стоять идентификатор записи).
// Цветного маркера Telegram не имеет — акцент делается эмодзи; сам текст вердикта не меняется.
const VERDICTS = [
  [/^соответствует частично/i, '⚠️ '],
  [/^соответствует/i, '✅ '],
  [/^не соответствует/i, '⛔ '],
  [/^отклонение/i, '⛔ '],
  [/^не проверено/i, '❓ '],
];
const markVerdict = (text) => {
  const lines = text.split('\n');
  for (let index = 0; index < Math.min(lines.length, 2); index += 1) {
    const line = lines[index].trim();
    const verdict = VERDICTS.find(([pattern]) => pattern.test(line));
    if (verdict) {
      lines[index] = `${lines[index].slice(0, lines[index].indexOf(line[0] ?? ''))}${verdict[1]}${line}`;
      break;
    }
  }
  return lines.join('\n');
};

/**
 * Отчёт агента в HTML Telegram с выносом вложений.
 * @param {string} answer ответ агента в markdown.
 * @returns {{html: string, media: Array<{path: string, alt: string, kind: 'image' | 'file'}>}}
 *   html не длиннее `MESSAGE_LIMIT` и с валидной вложенностью тегов; media — файлы вложений в порядке ответа.
 */
export const renderReport = (answer) => {
  const text = markVerdict(String(answer ?? '').trim());
  const media = [];
  const rendered = renderBlocks(text, media);
  const html = isBalanced(rendered) ? rendered : plainFallback(text);
  return { html: truncate(html), media };
};

/**
 * Отчёт агента в HTML Telegram: обёртка над `renderReport` для вызовов без вложений.
 * @param {string} answer ответ агента.
 * @returns {string} текст не длиннее `MESSAGE_LIMIT`.
 */
export const reportHtml = (answer) => renderReport(answer).html;

/**
 * Сводка по набору проверок.
 * @param {Array<{id: string, verdict: string, report: boolean}>} rows строки сводки.
 * @returns {string} текст сводки.
 */
export const summaryHtml = (rows) => rows
  .map((row) => `${escapeHtml(row.id)} — ${escapeHtml(row.verdict)}${row.report ? ' · PDF' : ' · без отчёта'}`)
  .join('\n');

/** Цветовые иконки статусов: зелёная галочка, жёлтый, оранжевый, красный, серый. */
const STATUS_ICONS = [
  [/^соответствует\s+частично$/i, '🟡'],
  [/^частично$/i, '🟡'],
  [/^соответствует$/i, '✅'],
  [/^отклонение$/i, '🟠'],
  [/^не\s+соответствует$/i, '🔴'],
  [/^не\s+проверено$/i, '⚪'],
];

/**
 * Иконка статуса проверки для списка записей: без истории — пустой круг.
 * @param {unknown} status статус из истории прогонов.
 * @returns {string} цветовая иконка статуса.
 */
export const statusIcon = (status) => {
  const text = String(status ?? '').trim();
  if (!text) return '⚪';
  const found = STATUS_ICONS.find(([pattern]) => pattern.test(text));
  return found ? found[1] : '⚪';
};

/**
 * Статус проверки для карточки: цветовая иконка и текст.
 * @param {unknown} status статус из истории прогонов.
 * @returns {string} подпись с иконкой или пустая строка.
 */
export const statusLabel = (status) => {
  const text = String(status ?? '').trim();
  if (!text) return '';
  return `${statusIcon(text)} ${text}`;
};

/** Поле карточки: длинный текст усекается, чтобы карточка помещалась в сообщение. */
const cardField = (text) => {
  const chars = Array.from(String(text ?? '').trim());
  return chars.length > 400 ? `${chars.slice(0, 399).join('')}…` : chars.join('');
};

/**
 * Карточка записи с отчётом последнего прогона; без прогона — предложение запустить проверку.
 * @param {{id: string, short: string}} record запись реестра.
 * @param {{run: object, check: object} | null} entry последняя проверка из истории прогонов или null.
 * @returns {string} текст карточки в HTML Telegram.
 */
export const reportCard = (record, entry) => {
  const title = `${escapeHtml(record.id)} · ${escapeHtml(record.short)}`;
  if (!entry) return `${title}\nОтчёта нет — запустите проверку.`;
  const lines = [
    title,
    `Прогон ${escapeHtml(entry.run.date)} · ${escapeHtml(entry.check.id)} · ${escapeHtml(statusLabel(entry.check.status))}`,
  ];
  for (const [label, field] of [['Требование', 'requirement'], ['Найдено', 'found'], ['Вывод', 'conclusion']]) {
    const value = cardField(entry.check[field]);
    if (value) lines.push(`${label}: ${escapeHtml(value)}`);
  }
  const summary = cardField(entry.check.summary);
  if (summary) lines.push(`Краткий отчёт: ${escapeHtml(summary)}`);
  return lines.join('\n');
};

/**
 * Карточка проверки из реестра: текст проверки, требование ТЗ, описание (правило) и источник.
 * @param {{id: string, short: string, quote: string, rule: string, section: string, page: number}} record запись реестра.
 * @param {{short?: string}} part часть реестра для адреса.
 * @returns {string} текст карточки в HTML Telegram.
 */
export const infoCard = (record, part) => {
  const place = [part?.short, record.section ? `п. ${record.section}` : '', record.page ? `стр. ${record.page}` : ''].filter(Boolean).join(' · ');
  return [
    `<b>Текст проверки</b>\n${escapeHtml(record.short ?? '')}`,
    `<b>Требование ТЗ</b>\n«${escapeHtml(record.quote ?? '')}»`,
    `<b>Описание (правило проверки)</b>\n${escapeHtml(record.rule ?? '')}`,
    ...(place ? [`<b>Источник</b>\n${escapeHtml(place)}`] : []),
  ].join('\n\n');
};
