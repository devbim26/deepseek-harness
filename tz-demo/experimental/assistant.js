// Интерфейс ассистента: плавающая кнопка, выдвижная панель, режимы «Документация» и «Нормативная база»,
// запросы к /api/assistant/*, рендер ответов через TZAssistantRender и история чатов в localStorage.
(function () {
  'use strict';
  const R = window.TZAssistantRender;
  if (!R || window.__tzAssistantMounted) return;
  window.__tzAssistantMounted = true;

  const STORAGE_KEY = 'tz-assistant-v1';
  const MODE_KEY = 'tz-assistant-mode-v1';
  const MAX_CHAT_CHARS = 300 * 1024;
  const DEEP_STAGES = {
    plan: 'план', direct: 'прямые ссылки', search: 'поиск', reflect: 'оценка полноты',
    search2: 'дозапрос', compute: 'расчёт (код)', synthesize: 'синтез ответа', done: 'готово', error: 'ошибка',
  };
  const ICON = {
    spark: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.4 13.8 8.7 19.1 10.5 13.8 12.3 12 17.6 10.2 12.3 4.9 10.5 10.2 8.7Z"/><path d="M18.4 16.6v3M16.9 18.1h3"/></svg>',
    close: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="m4 4 8 8M12 4l-8 8"/></svg>',
    plus: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M8 3.2v9.6M3.2 8h9.6"/></svg>',
    history: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 8a4.8 4.8 0 1 0 1.4-3.4"/><path d="M3.2 3.2v2.6h2.6"/><path d="M8 5.4v2.8l1.8 1.1"/></svg>',
    send: '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.4 10 16.6 3.8 13.3 16.2 10.1 11.2Z"/><path d="m10.1 11.2 6.5-7.4"/></svg>',
    copy: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5.2" y="5.2" width="8.3" height="8.3" rx="1.4"/><path d="M10.8 5.2V3.6a1.2 1.2 0 0 0-1.2-1.2H3.6a1.2 1.2 0 0 0-1.2 1.2v6a1.2 1.2 0 0 0 1.2 1.2h1.6"/></svg>',
    refresh: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13.2 8a5.2 5.2 0 1 1-1.5-3.7"/><path d="M13.2 3.3v3h-3"/></svg>',
    book: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.8 3.2h3.4A1.8 1.8 0 0 1 8 5v7.8a1.8 1.8 0 0 0-1.8-1.8H2.8Z"/><path d="M13.2 3.2H9.8A1.8 1.8 0 0 0 8 5v7.8a1.8 1.8 0 0 1 1.8-1.8h3.4Z"/></svg>',
    back: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.6 3.4 5 8l4.6 4.6"/></svg>',
    trash: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 4.4h9.6M6.2 4.4V3h3.6v1.4M4.4 4.4l.6 8.2h6l.6-8.2"/></svg>',
  };

  const esc = R.esc;
  const att = R.att;
  const emptyStore = () => ({ active: { docs: null, norm: null }, chats: {} });

  function normalizeChat(chat) {
    return {
      id: String(chat.id),
      mode: chat.mode === 'norm' ? 'norm' : 'docs',
      title: typeof chat.title === 'string' && chat.title ? chat.title : 'Новый чат',
      createdAt: Number(chat.createdAt) || Date.now(),
      updatedAt: Number(chat.updatedAt) || Date.now(),
      quarter: typeof chat.quarter === 'string' && chat.quarter ? chat.quarter : null,
      house: typeof chat.house === 'string' && chat.house ? chat.house : null,
      docTypes: Array.isArray(chat.docTypes) ? chat.docTypes.filter((item) => typeof item === 'string') : [],
      doc: typeof chat.doc === 'string' && chat.doc ? chat.doc : null,
      answerMode: ['standard', 'deep', 'tree'].includes(chat.answerMode) ? chat.answerMode : 'standard',
      useContext: chat.useContext === true,
      draft: typeof chat.draft === 'string' ? chat.draft : '',
      messages: Array.isArray(chat.messages) ? chat.messages.filter((item) => item && typeof item === 'object' && (item.role === 'user' || item.role === 'assistant')) : [],
    };
  }

  function loadStore() {
    const store = emptyStore();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return store;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.chats || typeof parsed.chats !== 'object') return store;
      for (const [id, chat] of Object.entries(parsed.chats)) {
        if (!chat || typeof chat !== 'object' || (chat.mode !== 'docs' && chat.mode !== 'norm')) continue;
        store.chats[id] = normalizeChat({ ...chat, id });
      }
      for (const mode of ['docs', 'norm']) {
        const active = parsed.active?.[mode];
        if (typeof active === 'string' && store.chats[active]?.mode === mode) store.active[mode] = active;
      }
    } catch (error) {
      void error;
    }
    return store;
  }

  function trimResponse(response) {
    if (!response || typeof response !== 'object') return response;
    const out = {};
    for (const key of ['question', 'answer', 'found', 'sources', 'figures', 'citations', 'dropped_citations', 'grounded', 'grounding_issues', 'meta']) {
      if (response[key] !== undefined) out[key] = response[key];
    }
    if (Array.isArray(response.hits)) {
      out.hits = response.hits.slice(0, 40).map((hit) => ({ ...hit, snippet: typeof hit?.snippet === 'string' ? hit.snippet.slice(0, 600) : hit?.snippet }));
    }
    if (typeof response.chart_png === 'string' && response.chart_png.length <= 60000) out.chart_png = response.chart_png;
    return out;
  }

  function trimChat(chat) {
    const copy = { ...chat, messages: chat.messages.map((message) => (message.response ? { ...message, response: trimResponse(message.response) } : message)) };
    while (JSON.stringify(copy).length > MAX_CHAT_CHARS && copy.messages.length > 2) copy.messages = copy.messages.slice(1);
    return copy;
  }

  const store = loadStore();
  let activeMode = (() => { try { return localStorage.getItem(MODE_KEY) === 'norm' ? 'norm' : 'docs'; } catch { return 'docs'; } })();
  let panelOpen = false;
  let historyOpen = false;
  let catalogOpen = false;
  let catalogOpenCode = null;
  let catalogQuery = '';
  const pending = new Map();
  const loading = { config: false, houses: false, state: false, catalog: false };
  const status = { config: null, houses: null, housesError: '', typeCounts: null, typeError: '', catalogDocs: null, catalogError: '' };
  let saveTimer = null;
  let elapsedTimer = null;
  let toastTimer = null;
  let katexPromise = null;

  const api = async (path, { method = 'GET', body, signal } = {}) => {
    const headers = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    let response;
    try {
      response = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal });
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      throw new Error(`Сервер эксперимента недоступен: ${error?.message || String(error)}`);
    }
    let payload = null;
    try { payload = await response.json(); } catch { payload = null; }
    if (!response.ok) throw new Error(payload?.error || `Сервер ответил ${response.status}`);
    return payload ?? {};
  };

  function abortError() {
    const error = new Error('остановлено');
    error.name = 'AbortError';
    return error;
  }
  function sleep(ms, signal) {
    return new Promise((resolvePromise, reject) => {
      if (signal?.aborted) { reject(abortError()); return; }
      const timer = setTimeout(() => { cleanup(); resolvePromise(); }, ms);
      const onAbort = () => { clearTimeout(timer); cleanup(); reject(abortError()); };
      const cleanup = () => signal?.removeEventListener('abort', onAbort);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  function saveNow() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    const build = () => {
      const chats = {};
      for (const [id, chat] of Object.entries(store.chats)) chats[id] = trimChat(chat);
      return { active: { ...store.active }, chats };
    };
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(build())); return; } catch (error) {
        void error;
        const candidates = Object.values(store.chats)
          .filter((chat) => chat.id !== store.active.docs && chat.id !== store.active.norm)
          .sort((a, b) => a.updatedAt - b.updatedAt);
        if (!candidates.length) return;
        const oldest = candidates[0];
        delete store.chats[oldest.id];
        if (store.active[oldest.mode] === oldest.id) store.active[oldest.mode] = null;
      }
    }
  }
  function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => { saveTimer = null; saveNow(); }, 150);
  }

  const newId = () => `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const titleFrom = (text) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Новый чат';
  const touch = (chat) => { chat.updatedAt = Date.now(); };
  const isActiveChat = (chat) => store.active[chat.mode] === chat.id && activeMode === chat.mode;
  const refreshActive = (chat) => {
    if (!isActiveChat(chat)) return;
    renderMessages();
    updateComposer();
  };

  function ensureObject(chat) {
    const quarters = Array.isArray(status.houses?.quarters) ? status.houses.quarters : [];
    const flat = [];
    for (const quarter of quarters) {
      for (const house of Array.isArray(quarter?.houses) ? quarter.houses : []) flat.push({ quarter: quarter.name, house });
    }
    if (!flat.length) return;
    const sameQuarter = quarters.find((quarter) => quarter.name === chat.quarter);
    if (sameQuarter && Array.isArray(sameQuarter.houses) && sameQuarter.houses.length) {
      if (!sameQuarter.houses.includes(chat.house)) chat.house = sameQuarter.houses[0];
    } else {
      chat.quarter = flat[0].quarter;
      chat.house = flat[0].house;
    }
  }

  function createChat(mode, { activate = true } = {}) {
    const params = new URLSearchParams(location.search);
    const chat = normalizeChat({
      id: newId(), mode, title: 'Новый чат', createdAt: Date.now(), updatedAt: Date.now(),
      quarter: mode === 'docs' ? (params.get('quarter') || null) : null,
      house: mode === 'docs' ? (params.get('house') || null) : null,
    });
    store.chats[chat.id] = chat;
    if (activate) store.active[mode] = chat.id;
    if (mode === 'docs' && status.houses) ensureObject(chat);
    return chat;
  }

  function ensureActiveChat(mode = activeMode) {
    let id = store.active[mode];
    if (!id || !store.chats[id] || store.chats[id].mode !== mode) {
      const existing = Object.values(store.chats).filter((chat) => chat.mode === mode).sort((a, b) => b.updatedAt - a.updatedAt);
      if (existing.length) id = existing[0].id;
      else id = createChat(mode).id;
      store.active[mode] = id;
    }
    return store.chats[id];
  }
  const getActiveChat = () => ensureActiveChat(activeMode);

  const docTypeOf = (code) => { const match = String(code || '').match(/^[^\d]+(?=\d)/); return match ? match[0].trim() : null; };
  function typeCountsFromState(state) {
    const counts = {};
    for (const row of Array.isArray(state?.docs) ? state.docs : []) {
      const code = Array.isArray(row) ? row[0] : row?.code;
      const type = docTypeOf(code);
      if (type) counts[type] = (counts[type] || 0) + 1;
    }
    return counts;
  }

  function historyOf(chat, question) {
    const rows = [];
    for (const message of chat.messages) {
      if (message.role === 'user' && typeof message.text === 'string') rows.push({ role: 'user', text: message.text });
      else if (message.kind === 'norm' && typeof message.response?.answer === 'string') rows.push({ role: 'assistant', text: message.response.answer });
      else if (message.kind === 'docs' && typeof message.answer === 'string') rows.push({ role: 'assistant', text: message.answer });
    }
    if (question !== undefined && rows.length && rows[rows.length - 1].role === 'user' && rows[rows.length - 1].text === question) rows.pop();
    return rows.slice(-6);
  }

  function formatDate(timestamp) {
    try { return new Date(timestamp).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); }
    catch { return ''; }
  }

  async function loadConfig() {
    if (loading.config || status.config) return;
    loading.config = true;
    try { status.config = await api('/api/assistant/config'); }
    catch { status.config = { norm: { keyConfigured: true }, docs: { agentId: '' }, pollMs: 2000 }; }
    finally { loading.config = false; if (panelOpen) renderToolbar(); }
  }
  async function loadHouses() {
    if (loading.houses || status.houses) return;
    loading.houses = true;
    try {
      status.houses = await api('/api/uploads/houses');
      status.housesError = '';
      for (const chat of Object.values(store.chats)) if (chat.mode === 'docs') ensureObject(chat);
      saveNow();
    } catch (error) {
      status.housesError = error?.message || 'Не удалось загрузить объекты';
    } finally {
      loading.houses = false;
      if (panelOpen) { renderToolbar(); updateComposer(); }
    }
  }
  async function loadState() {
    if (loading.state || status.typeCounts) return;
    loading.state = true;
    try { status.typeCounts = typeCountsFromState(await api('/api/assistant/norm/state')); status.typeError = ''; }
    catch (error) { status.typeCounts = {}; status.typeError = error?.message || 'Не удалось загрузить типы ТНПА'; }
    finally { loading.state = false; if (panelOpen) renderToolbar(); }
  }
  async function loadCatalog() {
    if (loading.catalog || status.catalogDocs) return;
    loading.catalog = true;
    try { const body = await api('/api/assistant/norm/docs'); status.catalogDocs = Array.isArray(body?.docs) ? body.docs : []; status.catalogError = ''; }
    catch (error) { status.catalogError = error?.message || 'Каталог недоступен'; }
    finally { loading.catalog = false; if (panelOpen && catalogOpen) renderCatalog(); }
  }

  function ensureKatex() {
    if (window.renderMathInElement) return Promise.resolve();
    if (katexPromise) return katexPromise;
    katexPromise = new Promise((resolvePromise) => {
      const finish = () => resolvePromise();
      if (!document.querySelector('link[data-tz-katex]')) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css';
        link.dataset.tzKatex = '1';
        document.head.appendChild(link);
      }
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js';
      script.onload = () => {
        const auto = document.createElement('script');
        auto.src = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js';
        auto.onload = finish;
        auto.onerror = finish;
        document.head.appendChild(auto);
      };
      script.onerror = finish;
      document.head.appendChild(script);
    });
    return katexPromise;
  }
  function applyMath(root) {
    if (!root || !root.innerHTML.includes('as-math')) return;
    ensureKatex().then(() => {
      try {
        window.renderMathInElement?.(root, {
          delimiters: [{ left: '$$', right: '$$', display: true }, { left: '$', right: '$', display: false }],
          throwOnError: false,
        });
      } catch (error) { void error; }
    });
  }
  function byId(id) { return document.getElementById(id); }

  function growInput(input) {
    input.style.height = 'auto';
    input.style.height = `${Math.min(Math.max(40, input.scrollHeight || 0), 140)}px`;
  }

  function toast(message) {
    const element = byId('as-toast');
    if (!element) return;
    element.textContent = message;
    element.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { element.hidden = true; toastTimer = null; }, 2200);
  }

  function fallbackCopy(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try { document.execCommand('copy'); } catch (error) { void error; }
    area.remove();
  }
  async function copyText(text) {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(String(text));
      else fallbackCopy(String(text));
    } catch (error) {
      void error;
      fallbackCopy(String(text));
    }
    toast('Скопировано');
  }

  function updatePendingText(chatId) {
    const entry = pending.get(chatId);
    const chat = store.chats[chatId];
    if (!entry || !chat || !isActiveChat(chat)) return;
    const element = document.querySelector('#as-messages .as-pending-text');
    if (element) element.textContent = entry.text;
  }
  function updateElapsed() {
    const chat = getActiveChat();
    const entry = pending.get(chat.id);
    const element = document.querySelector('#as-messages .as-elapsed');
    if (entry && element) element.textContent = `${Math.max(0, Math.floor((Date.now() - entry.startedAt) / 1000))} с`;
  }
  function ensureElapsedTimer() {
    if (pending.size && !elapsedTimer) elapsedTimer = setInterval(updateElapsed, 250);
    if (!pending.size && elapsedTimer) { clearInterval(elapsedTimer); elapsedTimer = null; }
  }

  function renderTabs() {
    for (const button of document.querySelectorAll('#tz-assistant-root .as-tab')) {
      const selected = button.getAttribute('data-mode') === activeMode;
      button.setAttribute('aria-selected', String(selected));
      button.classList.toggle('is-active', selected);
    }
  }
  function renderHistory() {
    const box = byId('as-history');
    if (!box) return;
    box.hidden = !historyOpen;
    const toggle = document.querySelector('#tz-assistant-root [data-action="toggle-history"]');
    if (toggle) toggle.setAttribute('aria-expanded', String(historyOpen));
    if (!historyOpen) return;
    const chats = Object.values(store.chats).filter((chat) => chat.mode === activeMode).sort((a, b) => b.updatedAt - a.updatedAt);
    if (!chats.length) { box.innerHTML = '<p class="as-history-empty">Сохранённых чатов пока нет.</p>'; return; }
    const label = activeMode === 'docs' ? 'Документация' : 'Нормативная база';
    box.innerHTML = `<div class="as-history-head">История — ${label}</div>` + chats.map((chat) => `
      <div class="as-history-row${chat.id === store.active[activeMode] ? ' is-active' : ''}">
        <button type="button" class="as-history-open" data-action="history-open" data-id="${att(chat.id)}"><span class="as-history-title">${esc(chat.title || 'Новый чат')}</span><span class="as-history-date">${esc(formatDate(chat.updatedAt))}</span></button>
        <button type="button" class="as-history-del" data-action="history-delete" data-id="${att(chat.id)}" title="Удалить чат" aria-label="Удалить чат ${att(chat.title || '')}">${ICON.trash}</button>
      </div>`).join('');
  }
  function renderToolbar() {
    const box = byId('as-toolbar');
    if (!box) return;
    const chat = getActiveChat();
    if (activeMode === 'docs') {
      if (status.houses) ensureObject(chat);
      const quarters = Array.isArray(status.houses?.quarters) ? status.houses.quarters : [];
      const objects = quarters.map((quarter) => `<option value="${att(quarter.name)}"${quarter.name === chat.quarter ? ' selected' : ''}>${esc(quarter.name)}</option>`).join('');
      const current = quarters.find((quarter) => quarter.name === chat.quarter);
      const houses = (Array.isArray(current?.houses) ? current.houses : []).map((house) => `<option value="${att(house)}"${house === chat.house ? ' selected' : ''}>${esc(house)}</option>`).join('');
      const error = status.housesError ? `<span class="as-toolbar-err">${esc(status.housesError)} <button type="button" class="as-linkbtn" data-action="retry-houses">Повторить</button></span>` : '';
      const note = !status.houses && !status.housesError ? '<span class="as-tool-label">Загружаю объекты…</span>' : '';
      box.innerHTML = `<div class="as-tool-row"><label class="as-field"><span>Квартал</span><select data-field="quarter"${quarters.length ? '' : ' disabled'}>${objects || '<option value="">…</option>'}</select></label><label class="as-field"><span>Дом</span><select data-field="house"${current ? '' : ' disabled'}>${houses || '<option value="">…</option>'}</select></label>${note}${error}</div>`;
      return;
    }
    const counts = status.typeCounts && typeof status.typeCounts === 'object' ? status.typeCounts : {};
    const types = Object.keys(counts).sort((a, b) => a.localeCompare(b, 'ru'));
    const chips = `<button type="button" class="as-chip${chat.docTypes.length === 0 ? ' is-on' : ''}" data-action="type-chip" data-type="">все</button>` + types.map((type) => `<button type="button" class="as-chip${chat.docTypes.includes(type) ? ' is-on' : ''}" data-action="type-chip" data-type="${att(type)}">${esc(type)}<span class="as-chip-n">${esc(counts[type])}</span></button>`).join('');
    const modes = [['standard', 'Обычный'], ['deep', 'Дип-ресерч'], ['tree', 'Древо решений']].map(([value, label]) => `<button type="button" class="as-seg${chat.answerMode === value ? ' is-on' : ''}" data-action="answer-mode" data-mode-value="${value}" aria-pressed="${chat.answerMode === value}">${label}</button>`).join('');
    const docChip = chat.doc ? `<span class="as-docchip" title="Вопросы идут только по этому документу">${esc(chat.doc)}<button type="button" data-action="clear-doc" title="Снять фильтр документа" aria-label="Снять фильтр документа">×</button></span>` : '';
    const hint = status.config?.norm?.keyConfigured === false ? '<span class="as-hint" title="DOCEXP_CHAT_KEY не задан на сервере — DOC6 работает в гостевом режиме с лимитами">гостевой доступ</span>' : '';
    const error = status.typeError ? `<span class="as-toolbar-err">${esc(status.typeError)} <button type="button" class="as-linkbtn" data-action="retry-state">Повторить</button></span>` : '';
    box.innerHTML = `<div class="as-tool-row"><span class="as-tool-label">Типы ТНПА</span><div class="as-chips">${chips}</div></div><div class="as-tool-row"><span class="as-tool-label">Ответ</span><div class="as-seg-group" role="group" aria-label="Режим ответа">${modes}</div><label class="as-toggle"><input type="checkbox" data-field="use-context"${chat.useContext ? ' checked' : ''}><span>Учитывать контекст</span></label></div><div class="as-tool-row"><button type="button" class="as-toolbtn" data-action="catalog-open">${ICON.book}База документов</button>${docChip}${hint}${error}</div>`;
  }
  function docMatchesFilters(doc, docTypes, query) {
    const type = docTypeOf(doc.code);
    if (docTypes.length && !docTypes.includes(type)) return false;
    if (!query) return true;
    return `${doc.code || ''} ${doc.title || ''}`.toLowerCase().includes(query);
  }
  function catalogListHtml() {
    const chat = getActiveChat();
    if (status.catalogError) return `<p class="as-catalog-empty">Каталог недоступен: ${esc(status.catalogError)}</p>`;
    if (!status.catalogDocs) return '<p class="as-catalog-empty">Загружаю каталог…</p>';
    const query = catalogQuery.trim().toLowerCase();
    const docs = status.catalogDocs.filter((doc) => docMatchesFilters(doc, chat.docTypes, query));
    if (!docs.length) return '<p class="as-catalog-empty">Документы не найдены.</p>';
    return docs.map((doc) => {
      const open = catalogOpenCode === doc.code;
      const badges = doc.cancelled ? ` <span class="as-cnl" title="${att('документ не действует' + (doc.replaced_by ? ' — заменён: ' + doc.replaced_by : ''))}">отменён с ${esc(doc.cancelled)}</span>` : '';
      const head = `<button type="button" class="as-doc-card-head" data-action="catalog-card" data-code="${att(doc.code)}" aria-expanded="${open}"><span class="as-doc-code">${esc(doc.code)}</span><span class="as-doc-title">${esc(doc.title || '')}</span><span class="as-doc-meta">${doc.pages != null ? `стр. ${esc(doc.pages)} · ` : ''}${esc(doc.version_label || '')}${badges}</span></button>`;
      const body = open ? `<div class="as-doc-body"><p>${esc(doc.summary || 'Краткое содержание недоступно.')}</p><button type="button" class="as-linkbtn as-doc-ask" data-action="catalog-ask" data-code="${att(doc.code)}">Спросить по документу</button></div>` : '';
      return `<article class="as-doc-card${open ? ' is-open' : ''}">${head}${body}</article>`;
    }).join('');
  }
  function updateCatalogList() {
    const list = document.querySelector('#as-catalog .as-catalog-list');
    if (list) list.innerHTML = catalogListHtml();
  }
  function renderCatalog() {
    const box = byId('as-catalog');
    if (!box) return;
    box.hidden = !catalogOpen;
    if (!catalogOpen) return;
    box.innerHTML = `<div class="as-catalog-head"><button type="button" class="as-headbtn" data-action="catalog-close">${ICON.back}Назад</button><h3>База документов</h3></div><div class="as-catalog-search"><input type="search" data-field="catalog-search" placeholder="Поиск по шифру или названию" aria-label="Поиск по документам" value="${att(catalogQuery)}"></div><div class="as-catalog-list">${catalogListHtml()}</div>`;
  }
  function messageHtml(message, index, chat) {
    if (message.role === 'user') {
      const object = message.object ? `<span class="as-user-object">${esc(message.object.quarter)} · ${esc(message.object.house)}</span>` : '';
      return `<div class="as-msg as-user" data-role="user"><div class="as-bubble as-bubble-user"><div class="as-user-text">${esc(message.text || '')}</div>${object}</div></div>`;
    }
    let body;
    if (message.kind === 'docs') body = R.docsAnswerHtml(message.answer || '');
    else if (message.kind === 'norm') body = R.normAnswerHtml(message.response || {});
    else body = R.errorHtml(message.error || 'Ошибка');
    const last = index === chat.messages.length - 1;
    let actions = '';
    if (message.kind === 'norm') {
      actions = `<div class="as-acts"><button type="button" class="as-actbtn" data-action="copy-answer" data-index="${index}">${ICON.copy}Копировать</button>${last ? `<button type="button" class="as-actbtn" data-action="regen-answer" data-index="${index}">${ICON.refresh}Обновить</button>` : ''}</div>`;
    } else if (message.kind === 'docs') {
      actions = `<div class="as-acts"><button type="button" class="as-actbtn" data-action="copy-answer" data-index="${index}">${ICON.copy}Копировать</button></div>`;
    } else if (message.kind === 'error' && message.retry && last) {
      actions = `<div class="as-acts"><button type="button" class="as-actbtn" data-action="retry" data-index="${index}">${ICON.refresh}Повторить</button></div>`;
    }
    return `<div class="as-msg as-bot" data-role="assistant"><div class="as-ava as-ava-bot" aria-hidden="true">${ICON.spark}</div><div class="as-mbody"><div class="as-bubble as-bubble-bot">${body}</div>${actions}</div></div>`;
  }
  function renderMessages() {
    const box = byId('as-messages');
    if (!box) return;
    const chat = getActiveChat();
    const scroll = byId('as-scroll');
    const nearBottom = !scroll || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80;
    if (!chat.messages.length && !pending.has(chat.id)) {
      const title = activeMode === 'docs' ? 'Консультант по проектной документации' : 'Консультант по нормативной базе';
      const text = activeMode === 'docs'
        ? 'Спросите о документации выбранного дома — ассистент ответит со ссылками на файлы и листы.'
        : 'Спросите о строительных нормах — ответ придёт с цитатами, источниками и найденными фрагментами.';
      box.innerHTML = `<div class="as-empty"><div class="as-empty-mark" aria-hidden="true">${ICON.spark}</div><p class="as-empty-title">${title}</p><p class="as-empty-text">${text}</p></div>`;
    } else {
      const parts = chat.messages.map((message, index) => messageHtml(message, index, chat));
      const entry = pending.get(chat.id);
      if (entry) {
        parts.push(`<div class="as-msg as-bot as-pending-msg"><div class="as-ava as-ava-bot" aria-hidden="true">${ICON.spark}</div><div class="as-mbody"><div class="as-bubble as-bubble-bot"><div class="as-pending"><span class="as-spinner" aria-hidden="true"></span><span class="as-pending-text">${esc(entry.text)}</span><span class="as-elapsed" data-elapsed>0 с</span></div></div></div></div>`);
      }
      box.innerHTML = parts.join('');
    }
    if (nearBottom && scroll) scroll.scrollTop = scroll.scrollHeight;
    applyMath(box);
  }
  function updateComposer() {
    const chat = getActiveChat();
    const input = byId('as-input');
    const send = byId('as-send');
    if (!input || !send) return;
    if (input.value !== chat.draft) input.value = chat.draft;
    input.placeholder = activeMode === 'docs' ? 'Вопрос по проектной документации…' : 'Вопрос по нормам и нормативам…';
    const busy = pending.has(chat.id);
    send.classList.toggle('is-stop', busy);
    const label = send.querySelector('.as-send-label');
    if (label) label.textContent = busy ? 'Остановить' : 'Спросить';
    send.setAttribute('aria-label', busy ? 'Остановить ответ' : 'Спросить');
    growInput(input);
  }
  function renderAll() {
    if (!panelOpen) return;
    renderTabs();
    renderHistory();
    renderToolbar();
    renderCatalog();
    renderMessages();
    updateComposer();
    ensureElapsedTimer();
  }

  function setMode(mode) {
    if (mode !== 'docs' && mode !== 'norm') return;
    activeMode = mode;
    try { localStorage.setItem(MODE_KEY, mode); } catch (error) { void error; }
    historyOpen = false;
    catalogOpen = false;
    catalogOpenCode = null;
    ensureActiveChat(mode);
    if (mode === 'docs' && !status.houses) void loadHouses();
    if (mode === 'norm' && !status.typeCounts) void loadState();
    if (panelOpen) renderAll();
  }

  function toggleType(chat, type) {
    if (!type) chat.docTypes = [];
    else {
      const index = chat.docTypes.indexOf(type);
      if (index >= 0) chat.docTypes.splice(index, 1);
      else chat.docTypes.push(type);
    }
    touch(chat);
    saveNow();
    renderToolbar();
  }

  function stopRequest(chatId) {
    const entry = pending.get(chatId);
    if (!entry) return;
    pending.delete(chatId);
    try { entry.controller.abort(); } catch (error) { void error; }
    ensureElapsedTimer();
    const chat = store.chats[chatId];
    if (chat) {
      chat.messages.push({ role: 'assistant', kind: 'error', at: Date.now(), error: 'Остановлено вами — ответ не получен (запрос на сервере может дообрабатываться).' });
      touch(chat);
      saveNow();
      refreshActive(chat);
    }
    toast('Ответ остановлен');
  }

  function deleteChat(id) {
    const chat = store.chats[id];
    if (!chat) return;
    delete store.chats[id];
    if (pending.has(id)) {
      const entry = pending.get(id);
      pending.delete(id);
      try { entry.controller.abort(); } catch (error) { void error; }
    }
    if (store.active[chat.mode] === id) {
      const remaining = Object.values(store.chats).filter((item) => item.mode === chat.mode).sort((a, b) => b.updatedAt - a.updatedAt);
      if (remaining.length) store.active[chat.mode] = remaining[0].id;
      else { store.active[chat.mode] = null; ensureActiveChat(chat.mode); }
    }
    ensureElapsedTimer();
    saveNow();
    if (panelOpen) renderAll();
  }

  async function pollNormDeep(chat, runId, controller) {
    const pollMs = Math.max(1, Number(status.config?.pollMs) || 1200);
    for (;;) {
      const state = await api(`/api/assistant/norm/deep?run=${encodeURIComponent(runId)}`, { signal: controller.signal });
      if (!state) return null;
      if (state.running) {
        const entry = pending.get(chat.id);
        if (entry) {
          entry.text = 'Дип-ресерч: ' + (DEEP_STAGES[state.stage] || state.stage || 'поиск') + (state.stage_detail ? ' — ' + state.stage_detail : '');
          updatePendingText(chat.id);
        }
        await sleep(pollMs, controller.signal);
        continue;
      }
      if (state.result) return state.result;
      throw new Error(state.error || 'Дип-ресерч прервался без ответа');
    }
  }
  async function pollDocRun(chat, runId, controller) {
    const pollMs = Math.max(1, Number(status.config?.pollMs) || 2000);
    for (;;) {
      const state = await api(`/api/assistant/doc/run?id=${encodeURIComponent(runId)}`, { signal: controller.signal });
      if (state.status === 'done') return state.answer || '';
      if (state.status === 'failed') throw new Error(state.error || 'Консультант не закончил работу');
      const entry = pending.get(chat.id);
      if (entry) {
        entry.text = state.status === 'queued' ? 'Консультант в очереди…' : 'Консультант ищет по документации…';
        updatePendingText(chat.id);
      }
      await sleep(pollMs, controller.signal);
    }
  }

  async function runNormRequest(chat, question, { direct = false } = {}) {
    if (pending.has(chat.id)) return;
    const controller = new AbortController();
    pending.set(chat.id, {
      controller, mode: 'norm', startedAt: Date.now(),
      text: direct ? 'Открываю ссылку…' : chat.answerMode === 'deep' ? 'Дип-ресерч: план поиска…' : 'Ищу в корпусе…',
    });
    ensureElapsedTimer();
    refreshActive(chat);
    try {
      const history = !direct && chat.useContext ? historyOf(chat, question) : [];
      const payload = direct
        ? { question, doc: null }
        : {
            question,
            doc_types: chat.docTypes.length ? chat.docTypes : null,
            doc: chat.doc || null,
            deep: chat.answerMode === 'deep',
            tree: chat.answerMode === 'tree',
            use_history: chat.useContext,
            history,
          };
      let result = await api('/api/assistant/norm/ask', { method: 'POST', body: payload, signal: controller.signal });
      if (result && typeof result.run_id === 'string' && result.answer === undefined) {
        result = await pollNormDeep(chat, result.run_id, controller);
      }
      if (!result) return;
      if (result.error) throw new Error(String(result.error));
      chat.messages.push({ role: 'assistant', kind: 'norm', at: Date.now(), response: trimResponse(result) });
      touch(chat);
    } catch (error) {
      if (error?.name === 'AbortError' || controller.signal.aborted) return;
      chat.messages.push({ role: 'assistant', kind: 'error', at: Date.now(), error: error?.message || 'Не удалось получить ответ', retry: question, retryKind: direct ? 'direct' : 'norm' });
      touch(chat);
    } finally {
      if (pending.get(chat.id)?.controller === controller) pending.delete(chat.id);
      ensureElapsedTimer();
      saveNow();
      refreshActive(chat);
    }
  }
  async function runDocsRequest(chat, question) {
    if (pending.has(chat.id)) return;
    const controller = new AbortController();
    pending.set(chat.id, { controller, mode: 'docs', startedAt: Date.now(), text: 'Консультант ищет по документации…' });
    ensureElapsedTimer();
    refreshActive(chat);
    try {
      const history = historyOf(chat, question);
      const started = await api('/api/assistant/doc/ask', {
        method: 'POST',
        body: { question, history, quarter: chat.quarter, house: chat.house },
        signal: controller.signal,
      });
      const runId = started?.runId;
      if (typeof runId !== 'string' || !runId) throw new Error('Сервер не вернул идентификатор прогона');
      const answer = await pollDocRun(chat, runId, controller);
      if (answer === null) return;
      if (!String(answer).trim()) throw new Error('Консультант не вернул ответ');
      chat.messages.push({ role: 'assistant', kind: 'docs', at: Date.now(), answer: String(answer) });
      touch(chat);
    } catch (error) {
      if (error?.name === 'AbortError' || controller.signal.aborted) return;
      chat.messages.push({ role: 'assistant', kind: 'error', at: Date.now(), error: error?.message || 'Консультант не ответил', retry: question, retryKind: 'docs' });
      touch(chat);
    } finally {
      if (pending.get(chat.id)?.controller === controller) pending.delete(chat.id);
      ensureElapsedTimer();
      saveNow();
      refreshActive(chat);
    }
  }

  function askDocs(chat, question) {
    if (pending.has(chat.id)) { toast('Дождитесь завершения ответа'); return; }
    ensureObject(chat);
    if (!chat.quarter || !chat.house) { toast('Выберите квартал и дом'); return; }
    chat.messages.push({ role: 'user', text: question, at: Date.now(), object: { quarter: chat.quarter, house: chat.house } });
    if (!chat.title || chat.title === 'Новый чат') chat.title = titleFrom(question);
    chat.draft = '';
    touch(chat);
    saveNow();
    refreshActive(chat);
    void runDocsRequest(chat, question);
  }
  function askNorm(chat, question, { direct = false, pushUser = true } = {}) {
    if (pending.has(chat.id)) { toast('Дождитесь завершения ответа'); return; }
    if (pushUser) {
      chat.messages.push({ role: 'user', text: question, at: Date.now() });
      if (!chat.title || chat.title === 'Новый чат') chat.title = titleFrom(question);
      chat.draft = '';
      touch(chat);
      saveNow();
      refreshActive(chat);
    }
    void runNormRequest(chat, question, { direct });
  }
  function followCitation(query) {
    if (activeMode !== 'norm') return;
    const chat = getActiveChat();
    if (pending.has(chat.id)) { toast('Дождитесь завершения ответа'); return; }
    chat.messages.push({ role: 'user', text: query, at: Date.now() });
    if (!chat.title || chat.title === 'Новый чат') chat.title = titleFrom(query);
    touch(chat);
    saveNow();
    refreshActive(chat);
    void runNormRequest(chat, query, { direct: true });
  }
  function retryMessage(index, chat) {
    if (pending.has(chat.id)) { toast('Дождитесь завершения ответа'); return; }
    const message = chat.messages[index];
    if (!message || message.kind !== 'error' || !message.retry || index !== chat.messages.length - 1) return;
    chat.messages.splice(index, 1);
    const previous = chat.messages[index - 1];
    const hasUser = previous && previous.role === 'user' && previous.text === message.retry;
    if (!hasUser) chat.messages.push({ role: 'user', text: message.retry, at: Date.now() });
    touch(chat);
    saveNow();
    refreshActive(chat);
    if (message.retryKind === 'docs') void runDocsRequest(chat, message.retry);
    else void runNormRequest(chat, message.retry, { direct: message.retryKind === 'direct' });
  }
  function regenMessage(index, chat) {
    if (pending.has(chat.id)) { toast('Дождитесь завершения ответа'); return; }
    if (index !== chat.messages.length - 1) return;
    const message = chat.messages[index];
    const user = chat.messages[index - 1];
    if (!message || message.kind !== 'norm' || !user || user.role !== 'user') return;
    chat.messages.splice(index, 1);
    touch(chat);
    saveNow();
    refreshActive(chat);
    void runNormRequest(chat, user.text, { direct: false });
  }

  function onPanelClick(event) {
    const target = event.target;
    if (!target || !target.closest) return;
    const citation = target.closest('.as-citelink');
    if (citation) {
      const query = R.citationQuery(citation);
      if (query) { event.preventDefault(); followCitation(query); }
      return;
    }
    const codeCopy = target.closest('.as-cb-copy');
    if (codeCopy) { copyText(codeCopy.getAttribute('data-copy') || ''); return; }
    const node = target.closest('[data-action]');
    if (!node) return;
    const action = node.getAttribute('data-action');
    const chat = getActiveChat();
    if (action === 'close') { closePanel(); return; }
    if (action === 'new-chat') { createChat(activeMode); historyOpen = false; catalogOpen = false; saveNow(); if (panelOpen) renderAll(); byId('as-input')?.focus(); return; }
    if (action === 'toggle-history') { historyOpen = !historyOpen; renderHistory(); return; }
    if (action === 'mode') { setMode(node.getAttribute('data-mode')); return; }
    if (action === 'history-open') {
      const id = node.getAttribute('data-id');
      if (store.chats[id] && store.chats[id].mode === activeMode) {
        store.active[activeMode] = id; historyOpen = false; catalogOpen = false; saveNow(); if (panelOpen) renderAll();
      }
      return;
    }
    if (action === 'history-delete') { event.stopPropagation(); deleteChat(node.getAttribute('data-id')); return; }
    if (action === 'type-chip') { toggleType(chat, node.getAttribute('data-type') || ''); return; }
    if (action === 'answer-mode') { chat.answerMode = node.getAttribute('data-mode-value'); touch(chat); saveNow(); renderToolbar(); return; }
    if (action === 'clear-doc') { chat.doc = null; touch(chat); saveNow(); renderToolbar(); return; }
    if (action === 'catalog-open') { catalogOpen = true; catalogOpenCode = null; renderCatalog(); if (!status.catalogDocs) void loadCatalog(); return; }
    if (action === 'catalog-close') { catalogOpen = false; renderCatalog(); return; }
    if (action === 'catalog-card') {
      const code = node.getAttribute('data-code');
      catalogOpenCode = catalogOpenCode === code ? null : code;
      updateCatalogList();
      return;
    }
    if (action === 'catalog-ask') {
      chat.doc = node.getAttribute('data-code');
      touch(chat);
      catalogOpen = false;
      saveNow();
      renderCatalog();
      renderToolbar();
      byId('as-input')?.focus();
      return;
    }
    if (action === 'copy-answer') {
      const message = chat.messages[Number(node.getAttribute('data-index'))];
      copyText(message?.kind === 'norm' ? (message.response?.answer || '') : (message?.answer || ''));
      return;
    }
    if (action === 'regen-answer') { regenMessage(Number(node.getAttribute('data-index')), chat); return; }
    if (action === 'retry') { retryMessage(Number(node.getAttribute('data-index')), chat); return; }
    if (action === 'retry-houses') { status.housesError = ''; void loadHouses(); return; }
    if (action === 'retry-state') { status.typeError = ''; void loadState(); }
  }

  function onPanelChange(event) {
    const target = event.target;
    if (!target || !target.getAttribute) return;
    const field = target.getAttribute('data-field');
    if (!field || field === 'catalog-search') return;
    const chat = getActiveChat();
    if (field === 'quarter') {
      chat.quarter = target.value;
      chat.house = null;
      ensureObject(chat);
      touch(chat);
      saveNow();
      renderToolbar();
      updateComposer();
    } else if (field === 'house') {
      chat.house = target.value;
      touch(chat);
      saveNow();
      updateComposer();
    } else if (field === 'use-context') {
      chat.useContext = target.checked === true;
      touch(chat);
      saveNow();
    }
  }
  function onPanelInput(event) {
    const target = event.target;
    if (!target) return;
    if (target.id === 'as-input') {
      const chat = getActiveChat();
      chat.draft = target.value;
      scheduleSave();
      growInput(target);
      return;
    }
    if (target.getAttribute && target.getAttribute('data-field') === 'catalog-search') {
      catalogQuery = target.value;
      updateCatalogList();
    }
  }
  function onPanelKeydown(event) {
    const target = event.target;
    if (!target) return;
    if (target.id === 'as-input' && event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      byId('as-form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      return;
    }
    const citation = target.closest && target.closest('.as-citelink');
    if (citation && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      const query = R.citationQuery(citation);
      if (query) followCitation(query);
    }
  }
  function onFormSubmit(event) {
    event.preventDefault();
    const chat = getActiveChat();
    if (pending.has(chat.id)) { stopRequest(chat.id); return; }
    const question = chat.draft.trim();
    if (!question) return;
    if (activeMode === 'docs') askDocs(chat, question);
    else askNorm(chat, question);
  }

  function openPanel() {
    if (panelOpen) return;
    panelOpen = true;
    const fab = byId('as-fab');
    byId('as-panel').hidden = false;
    byId('as-backdrop').hidden = false;
    fab.setAttribute('aria-expanded', 'true');
    document.body.classList.add('as-assistant-locked');
    ensureActiveChat(activeMode);
    if (!status.config) void loadConfig();
    if (!status.houses) void loadHouses();
    if (!status.typeCounts) void loadState();
    document.addEventListener('keydown', onDocumentKeydown, true);
    renderAll();
    byId('as-input')?.focus();
  }
  function closePanel() {
    if (!panelOpen) return;
    panelOpen = false;
    byId('as-panel').hidden = true;
    byId('as-backdrop').hidden = true;
    const fab = byId('as-fab');
    fab.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('as-assistant-locked');
    document.removeEventListener('keydown', onDocumentKeydown, true);
    saveNow();
    fab.focus();
  }
  function onDocumentKeydown(event) {
    if (!panelOpen) return;
    if (event.key === 'Escape') {
      if (catalogOpen) { event.preventDefault(); catalogOpen = false; renderCatalog(); }
      else if (historyOpen) { event.preventDefault(); historyOpen = false; renderHistory(); }
      else { event.preventDefault(); closePanel(); }
      return;
    }
    if (event.key !== 'Tab') return;
    const panel = byId('as-panel');
    if (!panel) return;
    const focusables = [...panel.querySelectorAll('button:not([disabled]), select:not([disabled]), textarea:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')]
      .filter((element) => !element.closest('[hidden]') && !element.hidden);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  function mount() {
    if (byId('tz-assistant-root')) return;
    const root = document.createElement('div');
    root.id = 'tz-assistant-root';
    root.className = 'as-root';
    root.innerHTML = `
      <button type="button" class="as-fab" id="as-fab" aria-label="Ассистент по документации" aria-controls="as-panel" aria-expanded="false" title="Ассистент по документации">${ICON.spark}</button>
      <div class="as-backdrop" id="as-backdrop" hidden></div>
      <aside class="as-panel" id="as-panel" role="dialog" aria-modal="true" aria-labelledby="as-title" hidden>
        <header class="as-head">
          <div class="as-brand">
            <span class="as-mark" aria-hidden="true">${ICON.spark}</span>
            <div><h2 class="as-title" id="as-title">Ассистент</h2><p class="as-sub">проектная и нормативная документация</p></div>
          </div>
          <div class="as-head-actions">
            <button type="button" class="as-headbtn" data-action="new-chat" title="Новый чат">${ICON.plus}<span>Новый чат</span></button>
            <button type="button" class="as-headbtn" data-action="toggle-history" title="История чатов" aria-expanded="false" aria-controls="as-history">${ICON.history}<span>История</span></button>
            <button type="button" class="as-iconbtn" data-action="close" title="Закрыть" aria-label="Закрыть ассистента">${ICON.close}</button>
          </div>
        </header>
        <div class="as-tabs" role="tablist" aria-label="Режим ассистента">
          <button type="button" class="as-tab" role="tab" data-action="mode" data-mode="docs" aria-selected="true">Документация</button>
          <button type="button" class="as-tab" role="tab" data-action="mode" data-mode="norm" aria-selected="false">Нормативная база</button>
        </div>
        <div class="as-history" id="as-history" hidden></div>
        <div class="as-toolbar" id="as-toolbar"></div>
        <div class="as-scroll" id="as-scroll"><div class="as-messages" id="as-messages" role="log" aria-live="polite"></div></div>
        <form class="as-form" id="as-form">
          <textarea class="as-input" id="as-input" rows="1" placeholder="Задайте вопрос…" aria-label="Вопрос ассистенту"></textarea>
          <button type="submit" class="as-send" id="as-send"><span class="as-send-label">Спросить</span>${ICON.send}</button>
        </form>
        <div class="as-catalog" id="as-catalog" hidden></div>
        <div class="as-toast" id="as-toast" role="status" hidden></div>
      </aside>`;
    document.body.appendChild(root);
    byId('as-fab').addEventListener('click', openPanel);
    byId('as-backdrop').addEventListener('click', closePanel);
    const panel = byId('as-panel');
    panel.addEventListener('click', onPanelClick);
    panel.addEventListener('change', onPanelChange);
    panel.addEventListener('input', onPanelInput);
    panel.addEventListener('keydown', onPanelKeydown);
    byId('as-form').addEventListener('submit', onFormSubmit);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();
