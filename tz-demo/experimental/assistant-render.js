// Рендерер ответов ассистента: markdown, цитаты DOC6, источники, фрагменты, галерея и графики.
// Классический скрипт: выставляет window.TZAssistantRender и не зависит от сборки и фреймворков.
(function (global) {
  'use strict';

  const WARN_ICON = '<svg class="as-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 1.8 14.4 13H1.6Z"/><path d="M8 6v3.2"/><path d="M8 11.4h.01"/></svg>';
  const COPY_ICON = '<svg class="as-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5.2" y="5.2" width="8.3" height="8.3" rx="1.4"/><path d="M10.8 5.2V3.6a1.2 1.2 0 0 0-1.2-1.2H3.6a1.2 1.2 0 0 0-1.2 1.2v6a1.2 1.2 0 0 0 1.2 1.2h1.6"/></svg>';
  const DEEP_STEP_NAMES = {
    plan: 'план', direct: 'прямые ссылки', search: 'поиск', reflect: 'оценка полноты',
    search2: 'дозапрос', compute: 'расчёт (код)', synthesize: 'синтез ответа', done: 'готово', error: 'ошибка',
  };
  const TOKEN_RE = /!\[([^\]]*)\]\(((?:<[^>\n]*>|[^)\s]+))\)|\[([^\]\n]{1,160})\]\(([^)\s]+)\)|\*\*([^*\n]+)\*\*|`([^`\n]+)`|!([^!\n]{2,300})!|\*\(([^)\n]{2,200})\)\s*\*\s*\[(\d+)\]|\[(\d+)\]/g;
  // Маркер хранилища вложений сайта NW: agent передаёт локальный путь объекта,
  // а браузер получает его через прокси /api/nw/attachment.
  const ATTACHMENT_MARKER = '/attachments/v1/objects/';

  const esc = (value) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const att = (value) => esc(value).replace(/"/g, '&quot;');
  const baseHref = () => (typeof location !== 'undefined' && location.href ? location.href : 'http://127.0.0.1:8770/');

  // Путь объекта хранилища вложений: <корень>/attachments/v1/objects/<папка>/<файл>.
  // Возвращает прокси-адрес или пустую строку для остальных путей.
  const attachmentProxyUrl = (raw) => {
    const text = String(raw ?? '').replace(/\\/g, '/');
    const at = text.lastIndexOf(ATTACHMENT_MARKER);
    if (at < 0) return '';
    const parts = text.slice(at + ATTACHMENT_MARKER.length).split('/').filter(Boolean);
    if (parts.length !== 2 || parts.some((part) => part === '.' || part === '..')) return '';
    return `/api/nw/attachment?path=${encodeURIComponent(String(raw ?? '').trim())}`;
  };

  function safeLinkUrl(raw) {
    const value = String(raw ?? '').trim();
    if (!value) return '';
    if (/^https?:\/\//i.test(value)) return value;
    if (value.startsWith('/') && !value.startsWith('//')) return value;
    if (value.startsWith('#')) return value;
    return '';
  }

  function rewriteImageUrl(raw, mode) {
    const value = String(raw ?? '').trim().replace(/^<|>$/g, '');
    if (!value) return '';
    if (/^data:image\//i.test(value)) return value;
    if (mode === 'docs') {
      const attachment = attachmentProxyUrl(value);
      if (attachment) return attachment;
    }
    let parsed;
    const base = baseHref();
    try { parsed = new URL(value, base); } catch { return ''; }
    if (mode === 'norm') {
      if (parsed.pathname === '/figure' || parsed.pathname === '/api/assistant/norm/figure') {
        const query = new URLSearchParams();
        for (const key of ['doc', 'file']) {
          const item = parsed.searchParams.get(key);
          if (item) query.set(key, item);
        }
        return `/api/assistant/norm/figure?${query.toString()}`;
      }
      if (parsed.origin === new URL(base).origin) return parsed.pathname + parsed.search;
      return /^https?:\/\//i.test(value) ? value : '';
    }
    if (mode === 'docs') {
      if (/\/api\/nw\/attachment$/.test(parsed.pathname)) {
        const path = parsed.searchParams.get('path');
        if (path) return `/api/nw/attachment?path=${encodeURIComponent(path)}`;
      }
      if (parsed.origin === new URL(base).origin) return parsed.pathname + parsed.search + parsed.hash;
      return /^https?:\/\//i.test(value) ? value : '';
    }
    return /^(https?:\/\/|\/)/i.test(value) ? value : '';
  }

  function srcQuery(source) {
    if (!source || !source.code) return null;
    if (source.num) return `${source.code}, ${source.prefix || ''}${source.num}`;
    return source.prefix === 'титул' ? source.code : `${source.code}, ${source.prefix || ''}`;
  }

  function inline(source, sources, mode) {
    const text = String(source ?? '');
    let out = '';
    let last = 0;
    TOKEN_RE.lastIndex = 0;
    let match;
    while ((match = TOKEN_RE.exec(text))) {
      out += esc(text.slice(last, match.index));
      last = match.index + match[0].length;
      if (match[2] !== undefined) {
        const url = rewriteImageUrl(match[2], mode);
        out += url
          ? `<img class="as-embed" src="${att(url)}" alt="${att(match[1])}" loading="lazy">`
          : esc(match[0]);
      } else if (match[4] !== undefined) {
        const url = safeLinkUrl(match[4]);
        out += url
          ? `<a href="${att(url)}" target="_blank" rel="noopener noreferrer">${esc(match[3])}</a>`
          : esc(match[0]);
      } else if (match[5] !== undefined) {
        out += `<b>${esc(match[5])}</b>`;
      } else if (match[6] !== undefined) {
        out += `<code>${esc(match[6])}</code>`;
      } else if (match[7] !== undefined) {
        out += `<mark>${esc(match[7])}</mark>`;
      } else if (match[8] !== undefined) {
        if (mode !== 'norm') { out += esc(match[0]); continue; }
        out += `<span class="as-cite as-citelink" role="button" tabindex="0" data-q="${att(match[8])}" title="Открыть ссылку напрямую (без LLM)"><i>(${esc(match[8])})</i> <b>[${esc(match[9])}]</b></span>`;
      } else if (match[10] !== undefined) {
        if (mode !== 'norm') { out += esc(match[0]); continue; }
        const sourceRow = Array.isArray(sources) ? sources[Number(match[10]) - 1] : null;
        const query = sourceRow ? srcQuery(sourceRow) : null;
        out += `<span class="as-cite as-citelink" role="button" tabindex="0"${query ? ` data-q="${att(query)}"` : ''} title="Открыть источник напрямую (без LLM)">[${esc(match[10])}]</span>`;
      }
    }
    out += esc(text.slice(last));
    return out;
  }

  function mdTable(rows, sources, mode) {
    const split = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, '|').trim());
    const cells = rows.map(split);
    let html = '<div class="as-table-wrap"><table><tr>' + cells[0].map((cell) => `<th>${inline(cell, sources, mode)}</th>`).join('') + '</tr>';
    for (let index = 1; index < cells.length; index += 1) {
      if (cells[index].every((cell) => /^:?-{2,}:?$/.test(cell.trim()))) continue;
      html += '<tr>' + cells[index].map((cell) => `<td>${inline(cell, sources, mode)}</td>`).join('') + '</tr>';
    }
    return `${html}</table></div>`;
  }

  function codeBlockHtml(fence) {
    const code = fence.lines.join('\n');
    return `<div class="as-cb"><div class="as-cb-head"><span>${fence.lang ? esc(fence.lang) : 'код'}</span><button type="button" class="as-cb-copy" data-copy="${att(code)}" title="Скопировать код">${COPY_ICON}Копировать</button></div><pre><code>${esc(code)}</code></pre></div>`;
  }

  function md(source, options = {}) {
    const text = String(source ?? '');
    const mode = options.mode === 'docs' ? 'docs' : 'norm';
    const sources = Array.isArray(options.sources) ? options.sources : [];
    const out = [];
    let listTag = null;
    let table = [];
    let fence = null;
    const flushList = () => { if (listTag) { out.push(`</${listTag}>`); listTag = null; } };
    const flushTable = () => { if (table.length) { out.push(mdTable(table, sources, mode)); table = []; } };
    const renderInline = (value) => inline(value, sources, mode);
    for (const line of text.split(/\r?\n/)) {
      const fenceLine = line.match(/^\s*```(\w*)\s*$/);
      if (fenceLine) {
        if (fence) { out.push(codeBlockHtml(fence)); fence = null; }
        else { flushList(); flushTable(); fence = { lang: fenceLine[1], lines: [] }; }
        continue;
      }
      if (fence) { fence.lines.push(line); continue; }
      if (/^\s*\$\$.+\$\$\s*$/.test(line)) {
        flushList(); flushTable();
        out.push(`<div class="as-math">${esc(line.trim())}</div>`);
        continue;
      }
      if (/^\s*\|.*\|\s*$/.test(line)) { flushList(); table.push(line); continue; }
      flushTable();
      const heading = line.match(/^\s*(#{1,4})\s+(.*)$/);
      if (heading) {
        flushList();
        const level = Math.min(5, heading[1].length + 2);
        out.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
        continue;
      }
      const quote = line.match(/^\s*>\s?(.*)$/);
      if (quote) { flushList(); out.push(`<blockquote>${renderInline(quote[1])}</blockquote>`); continue; }
      const item = line.match(/^\s*(?:([-*])|(\d+)[.)])\s+(.*)$/);
      if (item) {
        const tag = item[1] ? 'ul' : 'ol';
        if (listTag !== tag) { flushList(); out.push(`<${tag}>`); listTag = tag; }
        out.push(`<li>${renderInline(item[3])}</li>`);
        continue;
      }
      flushList();
      if (line.trim()) out.push(`<p>${renderInline(line)}</p>`);
    }
    if (fence) out.push(codeBlockHtml(fence));
    flushList(); flushTable();
    return out.join('') || '<p></p>';
  }

  function deepReportHtml(meta) {
    const rows = [];
    if (Array.isArray(meta.subqueries) && meta.subqueries.length) rows.push(`<div><b>План поиска:</b> ${esc(meta.subqueries.join(' · '))}</div>`);
    if (Array.isArray(meta.direct) && meta.direct.length) rows.push(`<div><b>Прямые ссылки:</b> ${esc(meta.direct.join(' · '))}</div>`);
    if (Array.isArray(meta.followups) && meta.followups.length) rows.push(`<div><b>Дозапрос:</b> ${esc(meta.followups.join(' · '))}</div>`);
    if (meta.compute) rows.push(`<div><b>Расчёт:</b> ${meta.compute.ok ? esc(meta.compute.summary || 'готово') + (meta.compute.chart ? ' · график приложен' : '') : 'не получился — ' + esc(meta.compute.error || '?')} (${esc(meta.compute.seconds ?? '?')} с)</div>`);
    const steps = (Array.isArray(meta.steps) ? meta.steps : []).map((step) => `<li><span>${esc(DEEP_STEP_NAMES[step?.name] || step?.name || '')}</span> ${esc(step?.detail || '')}${step?.seconds != null ? ` · ${esc(step.seconds)} с` : ''}</li>`).join('');
    return `<div class="as-meta"><details><summary>Как исследовалось (${esc(meta.llm_calls ?? '?')} вызова LLM · поиск ${esc(meta.retrieve_s ?? '?')} с · LLM ${esc(meta.llm_s ?? '?')} с)</summary>${rows.join('')}<ul class="as-dsteps">${steps}</ul></details></div>`;
  }

  function normAnswerHtml(response) {
    if (!response || typeof response !== 'object') return '';
    if (response.error) return errorHtml(response.error);
    const sources = Array.isArray(response.sources) ? response.sources : [];
    let html = response.answer === null
      ? '<p class="as-thinking">Режим «только поиск» — LLM не вызывался, показаны найденные фрагменты.</p>'
      : `<div class="as-md">${md(response.answer || 'Не нашёл в корпусе.', { mode: 'norm', sources })}</div>`;
    const warnings = [];
    if (Array.isArray(response.dropped_citations) && response.dropped_citations.length) {
      warnings.push(`<p class="as-warn">${WARN_ICON}<span>${esc('Отброшены цитаты вне контекста: ' + response.dropped_citations.join('; '))}</span></p>`);
    }
    if (Array.isArray(response.grounding_issues) && response.grounding_issues.length) {
      const issues = response.grounding_issues
        .map((item) => (typeof item === 'string' ? item.trim() : JSON.stringify(item)))
        .filter(Boolean);
      if (issues.length) {
        warnings.push(`<div class="as-warn">${WARN_ICON}<div class="as-warn-body"><div class="as-warn-title">Замечания к опоре на источники:</div><div class="as-md">${md(issues.join(' '), { mode: 'norm', sources })}</div></div></div>`);
      }
    }
    if (warnings.length) html += warnings.join('');
    if (typeof response.chart_png === 'string' && response.chart_png) {
      html += `<div class="as-figrow"><a href="${att(response.chart_png)}" target="_blank" rel="noopener noreferrer"><img src="${att(response.chart_png)}" alt="График расчёта" loading="lazy"></a><div class="as-figcap">График расчёта — открыть в полном размере</div></div>`;
    }
    if (response.found !== false) {
      for (const figure of Array.isArray(response.figures) ? response.figures : []) {
        const src = rewriteImageUrl(figure?.image, 'norm');
        if (!src) continue;
        html += `<div class="as-figrow"><a href="${att(src)}" target="_blank" rel="noopener noreferrer"><img src="${att(src)}" alt="${att(figure.token || 'рисунок')}" loading="lazy"></a><div class="as-figcap">${esc(figure.token || 'рисунок')} — открыть в полном размере</div></div>`;
      }
    }
    if (sources.length) {
      const items = sources.map((source) => {
        const query = srcQuery(source);
        let text = `<span class="as-tok">${esc(source.code)}</span>`;
        if (source.title) text += ` <span class="as-ttl">«${esc(source.title)}»</span>`;
        text += `, ${esc(source.prefix || '')}${esc(source.num || '')}`;
        if (source.page) text += `, стр.${esc(source.page)}`;
        if (source.archive) text += ` <span class="as-arch">ред. ${esc(source.archive)} · архив</span>`;
        if (source.cancelled) {
          const title = 'документ не действует' + (source.replaced_by ? ' — заменён: ' + source.replaced_by : '');
          text += ` <span class="as-cnl" title="${att(title)}">отменён с ${esc(source.cancelled)}</span>`;
        }
        return query
          ? `<li class="as-citelink" role="button" tabindex="0" data-q="${att(query)}" title="Открыть напрямую (без LLM)">${text}</li>`
          : `<li>${text}</li>`;
      }).join('');
      html += `<div class="as-srcs"><div class="as-srcs-h">Источники</div><ol>${items}</ol></div>`;
    }
    const meta = response.meta && typeof response.meta === 'object' ? response.meta : {};
    if (meta.route === 'deep') html += deepReportHtml(meta);
    const bits = [];
    if (meta.total_s != null) {
      const parts = [];
      if (meta.retrieve_s != null) parts.push(`поиск ${meta.retrieve_s} с`);
      if (meta.llm_s != null) parts.push(`LLM ${meta.llm_s} с`);
      bits.push(`всего ${meta.total_s} с` + (parts.length ? ` (${parts.join(' · ')})` : ''));
    }
    if (meta.usage && meta.usage.total_tokens != null) bits.push(`${esc(meta.usage.total_tokens)} токенов`);
    if (Array.isArray(meta.doc_types) && meta.doc_types.length) bits.push(`типы: ${esc(meta.doc_types.join(', '))}`);
    if (meta.doc) bits.push(`документ: ${esc(meta.doc)}`);
    const hitsList = Array.isArray(response.hits) ? response.hits : [];
    const hits = hitsList.map((hit) => {
      const token = String(hit?.token || '');
      const direct = /^\[(.+)\]$/.test(token) ? token.slice(1, -1).trim() : null;
      const image = hit?.image ? rewriteImageUrl(hit.image, 'norm') : '';
      const kind = `· ${esc(hit?.kind || '')}${hit?.page_printed != null ? ` · стр.${esc(hit.page_printed)}` : ''}${hit?.status ? ` <span class="as-cnl" title="документ не действует — требования не применяются">${esc(hit.status)}</span>` : ''}`;
      return `<li>${direct
        ? `<span class="as-tok as-citelink" role="button" tabindex="0" data-q="${att(direct)}" title="Открыть напрямую (без LLM)">${esc(token)}</span>`
        : `<span class="as-tok">${esc(token)}</span>`} <span class="as-kind">${kind}</span><br><span class="as-hit-snippet">${esc(hit?.snippet || '')}</span>${image ? `<a href="${att(image)}" target="_blank" rel="noopener noreferrer"><img class="as-figthumb" src="${att(image)}" loading="lazy" alt="рисунок"></a>` : ''}</li>`;
    }).join('');
    if (bits.length || hitsList.length) {
      html += `<div class="as-meta"><div>${bits.join(' · ')}</div><details><summary>Найденные фрагменты (${hitsList.length})</summary><ul class="as-hits">${hits}</ul></details></div>`;
    }
    return html;
  }

  function docsAnswerHtml(answer) {
    return `<div class="as-md">${md(answer || '', { mode: 'docs' })}</div>`;
  }

  function errorHtml(message) {
    return `<p class="as-warn">${WARN_ICON}<span>${esc(message)}</span></p>`;
  }

  function citationQuery(element) {
    if (!element) return null;
    const attr = typeof element.getAttribute === 'function' ? element.getAttribute('data-q') : '';
    if (attr && attr.trim()) return attr.trim();
    const text = String(element.textContent || '').trim();
    let match = text.match(/^\((.+)\)\s*\[\d+\]$/);
    if (match) return match[1].trim();
    match = text.match(/^\((.+)\)$/);
    return match ? match[1].trim() : null;
  }

  global.TZAssistantRender = { esc, att, md, normAnswerHtml, docsAnswerHtml, errorHtml, citationQuery, srcQuery };
})(window);
