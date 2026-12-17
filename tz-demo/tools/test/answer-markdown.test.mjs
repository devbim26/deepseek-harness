import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_COMMON } from '../agent-tasks.mjs';

// Разметка ответа агента живёт в страницах демо: тест берёт её из исходников страниц и разбирает в Node.
// Обе страницы автономны и повторяют разбор, поэтому общие случаи проверяются на обоих разборах сразу.
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');
const PAGES = [
  {
    name: 'рабочее демо',
    file: 'index.html',
    from: '/* ---------- Разметка ответа агента ---------- */',
    to: '/* ---------- Проверка агентом ---------- */',
    returns: '{ renderMarkdown, renderMarkdownBlocks, answerDetailFlags, agentVerdict }',
  },
  {
    name: 'структурированное ТЗ',
    file: 'structured.html',
    from: '/* ---------- Разметка ответа агента ---------- */',
    to: '/* ---------- Детали записи ---------- */',
    returns: '{ renderMarkdown, renderMarkdownBlocks, reportChips }',
  },
  {
    name: 'итоги проверок',
    file: 'reports.html',
    from: '/* ---------- Разметка ответа агента ---------- */',
    to: '/* ---------- Повторный анализ ---------- */',
    returns: '{ renderMarkdown, renderMarkdownBlocks, reportChips }',
  },
];

const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const OPEN_ICON = '<svg data-open></svg>';

// Разбор страницы получает esc и значок ссылки — то, что страница объявляет рядом с разметкой.
// hostLocation подменяет location страницы: от него зависит абсолютный адрес файла вложения.
function loadPage(page, hostLocation) {
  const html = readFileSync(resolve(SRC, page.file), 'utf8');
  const from = html.indexOf(page.from);
  const to = html.indexOf(page.to);
  assert.ok(from >= 0 && to > from, `${page.file}: разметка ответа между маркерами не найдена`);
  const source = html.slice(from, to);
  return new Function('esc', 'OPEN_ICON', 'location', `${source}\nreturn ${page.returns};`)(esc, OPEN_ICON, hostLocation);
}

const pages = PAGES.map((page) => ({ ...page, renderer: loadPage(page) }));

const ATTACHMENT = 'C:/Users/Lenovo/.dsh-north-waterfront/attachments/v1/objects/c1/c1f880c8368f2205441304ec9b77714d04551f00014b92ed475dff66c006e39d';

for (const page of pages) {
  const { renderMarkdown, renderMarkdownBlocks } = page.renderer;

  test(`${page.name}: ответ агента — таблица, жирный и абзац`, () => {
    const html = renderMarkdown([
      '**Сводка:** проверены листы 44 и 45.',
      '',
      '| ID | Лист | Отметка |',
      '|---|---|---|',
      '| W-1 | л. 44 | 12 мм |',
    ].join('\n'));
    assert.match(html, /<p><strong>Сводка:<\/strong> проверены листы 44 и 45\.<\/p>/);
    assert.match(html, /<table>/);
    assert.match(html, /<th>ID<\/th><th>Лист<\/th><th>Отметка<\/th>/);
    assert.match(html, /<td>W-1<\/td><td>л\. 44<\/td><td>12 мм<\/td>/);
  });

  test(`${page.name}: ответ агента — список с вложенным пунктом`, () => {
    const html = renderMarkdown('- пункт один\n- пункт два\n  - вложенный\n');
    assert.equal(html, '<ul><li>пункт один</li><li>пункт два<ul><li>вложенный</li></ul></li></ul>');
  });

  test(`${page.name}: ответ агента — маркер и нумерация на одном уровне дают два списка`, () => {
    const html = renderMarkdown('- пункт\n1. нумерованный\n');
    assert.equal(html, '<ul><li>пункт</li></ul><ol><li>нумерованный</li></ol>');
  });

  test(`${page.name}: ответ агента — картинка файла вложения идёт через сервер демо`, () => {
    const html = renderMarkdown(`![Кроп цоколя](<${ATTACHMENT}>)`);
    const url = `/api/nw/attachment?path=${encodeURIComponent(ATTACHMENT)}`;
    assert.match(html, new RegExp(`<a href="${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
    assert.match(html, /<img src="/);
    assert.match(html, /alt="Кроп цоколя"/);
  });

  test(`${page.name}: ответ агента — ссылка на http открывается`, () => {
    const http = renderMarkdown('[отчёт](https://example.com/отчёт.pdf)');
    assert.match(http, /<a href="https:\/\/example\.com\/отчёт\.pdf" target="_blank" rel="noopener">отчёт<\/a>/);
  });

  test(`${page.name}: ответ агента — HTML агента экранируется`, () => {
    const html = renderMarkdown('<script>alert(1)</script> и <b>жирный</b>');
    assert.doesNotMatch(html, /<script>/);
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(html, /&lt;b&gt;жирный&lt;\/b&gt;/);
  });

  test(`${page.name}: ответ агента — пустой ответ даёт пустую разметку`, () => {
    assert.equal(renderMarkdown(''), '');
    assert.equal(renderMarkdown(null), '');
  });

  test(`${page.name}: ответ агента — разметка совпадает с блоками подряд`, () => {
    const blocks = renderMarkdownBlocks('первый абзац\n\n| ID | Лист |\n|---|---|\n| W-1 | 58 |\n\n- пункт');
    assert.equal(blocks.length, 3);
    assert.equal(blocks.join(''), renderMarkdown('первый абзац\n\n| ID | Лист |\n|---|---|\n| W-1 | 58 |\n\n- пункт'));
  });
}

// Общие случаи обеих страниц: разбор в автономных страницах не должен расходиться.
// Ключевые слова сюда не входят: жёлтый маркер — особенность структурированного ТЗ, её случай проверяется ниже.
test('обе страницы дают одинаковую разметку общих случаев', () => {
  const samples = [
    '**Сводка:** проверены поэтажные планы.',
    '| ID | Лист | Отметка |\n|---|---|---|\n| W-1 | 44 | 12 мм |',
    '- пункт один\n  - вложенный\n1. нумерованный\n',
    '#### Сводка\nДанные по листам.\n\n> цитата\n\n`код`\n\n---',
  ];
  for (const sample of samples) {
    const [control, structured] = pages.map((page) => page.renderer.renderMarkdownBlocks(sample));
    assert.deepEqual(structured, control, `разметка ответа разошлась на «${sample.slice(0, 40)}»`);
  }
});

test('рабочее демо: ссылка на локальный файл остаётся текстом', () => {
  const local = pages[0].renderer.renderMarkdown('Опубликован [PDF-отчёт](<TZ5-0161_7.3.pdf>) в панели «Отчёты».');
  assert.match(local, /<span>PDF-отчёт<span class="md-path">TZ5-0161_7\.3\.pdf<\/span><\/span>/);
  assert.doesNotMatch(local, /<a href/);
});

test('структурированное ТЗ: ссылка на PDF-отчёт становится кнопкой «Итогов проверок»', () => {
  const html = pages[1].renderer.renderMarkdown('Опубликован [PDF-отчёт](<ТЗ5-0144_7.3.pdf>) — поэтажные ряды.');
  assert.match(html, /<a class="md-file" href="TZ-reports\.html" target="_blank" rel="noopener"/);
  assert.match(html, /<span class="md-file-icon" aria-hidden="true">PDF<\/span>/);
  assert.match(html, /<span>PDF-отчёт<\/span><span class="md-file-name">ТЗ5-0144_7\.3\.pdf<\/span>/);
  assert.match(html, /<svg data-open><\/svg>/);
  assert.doesNotMatch(html, /md-path/);
});

test('структурированное ТЗ: имя файла не повторяет подпись ссылки', () => {
  const html = pages[1].renderer.renderMarkdown('[ТЗ5-0144_7.3.pdf](<ТЗ5-0144_7.3.pdf>)');
  assert.match(html, /<span>ТЗ5-0144_7\.3\.pdf<\/span><svg data-open>/);
  assert.doesNotMatch(html, /md-file-name/);
});

test('структурированное ТЗ: ключевые слова под жёлтым маркером', () => {
  const { renderMarkdown } = pages[1].renderer;
  const html = renderMarkdown([
    '**Вердикт: соответствует частично.** Полная проверка не закрыта.',
    '',
    '**Ограничение:** учёт изменений не подтверждён. Запросить ведомость.',
    '',
    'Проём ниже требования 2500 мм.',
    '',
    'Отметка +2,480 не признана чистой высотой.',
  ].join('\n'));
  assert.match(html, /<mark>соответствует частично<\/mark>/);
  assert.match(html, /<mark>не закрыта<\/mark>/);
  assert.match(html, /<strong><mark>Ограничение<\/mark>:/);
  assert.match(html, /<mark>не подтверждён<\/mark>/);
  assert.match(html, /<mark>Запросить<\/mark>/);
  assert.match(html, /<mark>ниже требования<\/mark>/);
  assert.match(html, /<mark>не признана<\/mark>/);
});

test('структурированное ТЗ: статусы строк таблицы под маркером', () => {
  const { renderMarkdown } = pages[1].renderer;
  const html = renderMarkdown('| ID | Статус |\n|---|---|\n| W-1 | OK |\n| W-2 | PART(нет размера) |\n| W-3 | NO |\n| W-4 | НЕТ |\n| W-5 | NO — НЕТ |\n');
  assert.match(html, /<td><mark>OK<\/mark><\/td>/);
  assert.match(html, /<td><mark>PART\(нет размера\)<\/mark><\/td>/);
  assert.match(html, /<td><mark>NO<\/mark><\/td>/);
  assert.match(html, /<td><mark>НЕТ<\/mark><\/td>/);
  assert.match(html, /<td><mark>NO<\/mark> — <mark>НЕТ<\/mark><\/td>/);
});

test('структурированное ТЗ: слово «нет» в тексте не считается статусом', () => {
  const { renderMarkdown } = pages[1].renderer;
  const html = renderMarkdown('В комплекте нет проекта кондиционирования; статус строки — НЕТ.');
  assert.doesNotMatch(html, /<mark>нет<\/mark>/);
  assert.doesNotMatch(html, /<mark>НЕТ<\/mark>/);
});

test('структурированное ТЗ: код и подписи ссылок маркер не затрагивает', () => {
  const { renderMarkdown } = pages[1].renderer;
  const html = renderMarkdown('`соответствует` и [не подтверждён](https://example.com/ok)');
  assert.match(html, /<code>соответствует<\/code>/);
  assert.doesNotMatch(html, /<code><mark>/);
  assert.match(html, /<a href="https:\/\/example\.com\/ok"[^>]*>не подтверждён<\/a>/);
  assert.doesNotMatch(html, /<a[^>]*><mark>/);
});

test('рабочее демо: жёлтый маркер ключевых слов не ставится', () => {
  const html = pages[0].renderer.renderMarkdown('**Вердикт: соответствует частично.**');
  assert.doesNotMatch(html, /<mark>/);
});

test('структурированное ТЗ: картинка отдельной строкой — рисунок с подписью', () => {
  const html = pages[1].renderer.renderMarkdown(`![C-DP — расположение П3 и П4](<${ATTACHMENT}>)`);
  const url = `/api/nw/attachment?path=${encodeURIComponent(ATTACHMENT)}`;
  assert.match(html, /^<figure class="md-figure">/);
  assert.match(html, new RegExp(`<a href="${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
  assert.match(html, /<figcaption>C-DP — расположение П3 и П4<\/figcaption><\/figure>$/);
});

test('рабочее демо: пояснение — текст, подробности — таблицы, код и картинки на своих местах', () => {
  const { answerDetailFlags, renderMarkdownBlocks } = pages[0].renderer;
  const blocks = renderMarkdownBlocks([
    '**Соответствует частично.** В АР предусмотрено ограничение.',
    '',
    '| ID | Лист |',
    '|---|---|',
    '| W-1 | 58 |',
    '',
    '#### Вердикт',
    'Адрес доказательства: комплект АР, лист 58.',
    '',
    '```js',
    '1',
    '```',
    '',
    '> Цитата ТЗ.',
    '',
    '![крон](https://nw.example/kron-58.png)',
  ].join('\n'));
  assert.deepEqual(answerDetailFlags(blocks), [false, true, false, false, true, false, true]);
});

test('рабочее демо: ответ без текста целиком считается пояснением', () => {
  const { answerDetailFlags, renderMarkdownBlocks } = pages[0].renderer;
  assert.deepEqual(answerDetailFlags(renderMarkdownBlocks('| ID | Лист |\n|---|---|\n| W-1 | 58 |')), [false]);
  assert.deepEqual(answerDetailFlags(renderMarkdownBlocks('![крон](https://nw.example/kron-58.png)')), [false]);
  assert.deepEqual(answerDetailFlags(renderMarkdownBlocks('')), []);
  // Картинка с локальным путём остаётся текстом — это не подробность.
  assert.deepEqual(answerDetailFlags(renderMarkdownBlocks('![крон](sheet-58.png)')), [false]);
});

test('рабочее демо: вердикт агента читается из первого абзаца ответа', () => {
  const { agentVerdict } = pages[0].renderer;
  assert.equal(agentVerdict('**Соответствует частично.** В АР предусмотрено ограничение ≤ 1,7 м, но фактическая высота ручки не подтверждена.\n\nАдрес доказательства: лист 58.'), 'partial');
  assert.equal(agentVerdict('Частично соответствует — не хватает ведомости.'), 'partial');
  assert.equal(agentVerdict('Соответствует: высота ручки 1,5 м.'), 'pass');
  assert.equal(agentVerdict('Не соответствует. Высота ручки 1,9 м.'), 'fail');
  assert.equal(agentVerdict('**Вердикт:** ОТКЛОНЕНИЕ — ручка выше 1,7 м'), 'fail');
  assert.equal(agentVerdict('#### Вердикт\nСоответствует частично.\n\n- адрес: лист 15.'), 'partial');
  assert.equal(agentVerdict('- **Итог проверки:** СООТВЕТСТВУЕТ ЧАСТИЧНО\n- Адрес: лист 15.'), 'partial');
  assert.equal(agentVerdict('Не проверено: факт по требованию не найден ни в одном документе.'), 'na');
});

test('рабочее демо: номер записи и подпись перед вердиктом не мешают', () => {
  const { agentVerdict } = pages[0].renderer;
  assert.equal(agentVerdict('ТЗ5-0002 — соответствует частично. Строительный проект подтверждён; отдельная стадия Архитектурного проекта не подтверждена.\n\n| ID | Лист | Крон | Установлено | Статус |'), 'partial');
  assert.equal(agentVerdict('ТЗ5-0002: отклонение.\n\n| ID |'), 'fail');
  assert.equal(agentVerdict('Не соответствует частично: ведомость есть, расчёта нет.'), 'partial');
});

test('рабочее демо: слова общей инструкции — первые в ответе — распознаются', () => {
  const { agentVerdict } = pages[0].renderer;
  const expected = { соответствует: 'pass', 'соответствует частично': 'partial', отклонение: 'fail', 'не проверено': 'na' };
  const line = DEFAULT_COMMON.split('\n').find((item) => item.startsWith('6. '));
  assert.deepEqual(line.match(/«([^»]+)»/g).map((word) => word.slice(1, -1)), Object.keys(expected));
  assert.match(line, /первой строкой/);
  for (const [word, verdict] of Object.entries(expected)) {
    assert.equal(agentVerdict(`${word}.\nВысота ручки 1,5 м, лист 58.`), verdict, word);
  }
});

test('рабочее демо: поздние слова абзаца и другие блоки вердикт не задают', () => {
  const { agentVerdict } = pages[0].renderer;
  assert.equal(agentVerdict('Соответствует. В старой ревизии условие не выполнено.'), 'pass');
  assert.equal(agentVerdict('Соответствует: высота ручки 1,5 м; в старой ревизии условие не выполнено.'), 'pass');
  assert.equal(agentVerdict('Высота ручки 1,5 м по листу 58.\n\nВердикт: соответствует.'), '');
  assert.equal(agentVerdict(''), '');
  assert.equal(agentVerdict(null), '');
});

test('структурированное ТЗ: в blob-отчёте адрес вложения абсолютный', () => {
  const page = pages.find((item) => item.name === 'структурированное ТЗ');
  const { renderMarkdown } = loadPage(page, { protocol: 'http:', origin: 'http://127.0.0.1:8790' });
  const html = renderMarkdown(`![Кроп цоколя](<${ATTACHMENT}>)`);
  const url = `http://127.0.0.1:8790/api/nw/attachment?path=${encodeURIComponent(ATTACHMENT)}`;
  assert.ok(html.includes(`src="${url}"`), 'картинка получает адрес с хостом: в blob-документе путь от корня не разрешается');
});

test('чип на PDF в ответе ведёт на отчёт проверки, а не на страницу реестра', () => {
  const structured = pages.find((page) => page.name === 'структурированное ТЗ').renderer;
  const registry = pages.find((page) => page.name === 'итоги проверок').renderer;
  const answer = 'Опубликован [PDF-отчёт](<ТЗ5-0160_7.3.pdf>) в панели «Отчёты».';
  const structuredHtml = structured.reportChips(structured.renderMarkdown(answer), { ready: true, href: 'runs/run/checks/П-05.pdf' });
  assert.ok(structuredHtml.includes('href="runs/run/checks/П-05.pdf"'), 'чип ведёт на PDF проверки');
  assert.equal(structuredHtml.includes('title="PDF-отчёт прогона — «Итоги проверок»"'), false);
  const registryHtml = registry.reportChips(registry.renderMarkdown(answer), '/api/nw/report?path=NW%2F7.pdf');
  assert.ok(registryHtml.includes('href="/api/nw/report?path=NW%2F7.pdf"'), 'чип ведёт на опубликованный отчёт');
});
