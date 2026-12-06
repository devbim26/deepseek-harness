#!/usr/bin/env node
// Сборка протокола прогона, приложения с полными отчётами и машиночитаемого отчёта (md, json)
// из одного источника — checks.json папки прогона. Перед сборкой проверяется трассируемость:
// записи реестра существуют, цитаты ТЗ найдены в тексте ТЗ дословно, каждая вырезка индекса
// вписана в одну проверку и лежит в crops/.
//
//   node tz-demo/tools/build-run-report.mjs <папка прогона> [--pages <страницы.json>]
//
// --pages — номера страниц отчётов в приложении ({ "П-01": 3 }) после первой сборки PDF;
// без него графы «Стр.» остаются пустыми.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadRevision, loadSource, normalize, readRegistry } from './lib.mjs';

const ASSUMPTIONS_HEADING = 'Допущения и не вошедшие материалы';

const args = process.argv.slice(2);
const pagesFlag = args.indexOf('--pages');
const pagesPath = pagesFlag === -1 ? null : args[pagesFlag + 1];
const rest = pagesFlag === -1 ? args : [...args.slice(0, pagesFlag), ...args.slice(pagesFlag + 2)];
if (rest.length !== 1 || (pagesFlag !== -1 && (!pagesPath || pagesPath.startsWith('--')))) {
  throw new Error('Использование: build-run-report.mjs <папка прогона> [--pages <страницы.json>]');
}
const runDir = resolve(rest[0]);
const pages = pagesPath ? JSON.parse(readFileSync(pagesPath, 'utf8')) : {};

// Конвертер report-pdf трактует одиночное «*» как разметку, «|» — как границу ячейки; символов
// ⌀ и ∅ в шрифте PDF нет. Явное жирное выделение «**…**» допускается. Знак минус заменяется
// дефисом, чтобы отметки печатались любым шрифтом.
const UNSAFE = /[*⌀∅]/u;
function md(value, what) {
  const symbol = UNSAFE.exec(value.replace(/\*\*(.+?)\*\*/g, '$1'));
  if (symbol) throw new Error(`${what}: недопустимый символ «${symbol}»`);
  return value.replace(/\u2212/g, '-');
}
function table(header, rows, what) {
  const line = (cells, n) => `| ${cells.map((c, i) => {
    if (c.includes('|')) throw new Error(`${what}, строка ${n + 1}, графа ${i + 1}: «|» внутри ячейки`);
    return md(c, `${what}, строка ${n + 1}, графа ${i + 1}`);
  }).join(' | ')} |`;
  return [line(header, 0), `|${header.map(() => '---').join('|')}|`, ...rows.map((r, i) => line(r, i + 1))];
}

const data = JSON.parse(readFileSync(join(runDir, 'checks.json'), 'utf8'));
const cropIndex = JSON.parse(readFileSync(join(runDir, 'crops', '_index.json'), 'utf8'));
// Реестр и текст ТЗ — ревизии прогона: run.rev связывает прогон с ревизией ТЗ, по которой он шёл.
if (!Number.isInteger(data.run?.rev)) throw new Error('checks.json: в run нет rev — номера ревизии ТЗ прогона');
const revision = loadRevision(data.run.rev);
const records = readRegistry(revision);
if (!records) throw new Error(`Нет реестра ревизии ${revision.n} — соберите его: node tz-demo/tools/build-registry.mjs ${revision.n}`);
const registry = new Map(records.map((r) => [r.id, r]));
const source = loadSource(revision);
const { first, last } = revision.config.body;
const { run, documents, checks, findings_summary: findings, assumptions, excluded } = data;
const OUT = run.outputs;

// ТЗ набрано с OCR: кириллические и латинские буквы-двойники в одном слове неразличимы.
const fold = (text) => normalize(text).replace(/[авсенкмортху]/g, (ch) => 'abcehkmoptxy'['авсенкмортху'.indexOf(ch)]);
const bodyFolded = source.lines.slice(first - 1, last).map(fold);
const bodyJoined = bodyFolded.join('');
const lineStarts = [0];
for (const line of bodyFolded) lineStarts.push(lineStarts.at(-1) + line.length);
// Страница ТЗ, на которой начинается цитата; буквы-двойники и различия OCR не учитываются.
// Цитата может состоять из нескольких фрагментов — они ищутся по порядку: между частями
// одного предложения в тексте ТЗ стоит обрывок заголовка из левой колонки или номер страницы.
function tzPage(text, what) {
  let from = 0;
  let first = -1;
  for (const part of [text].flat()) {
    const at = bodyJoined.indexOf(fold(part), from);
    if (at < 0) throw new Error(`${what}: текст не найден в ТЗ дословно: «${part}»`);
    first = first < 0 ? at : first;
    from = at;
  }
  const line = lineStarts.findLastIndex((start) => start <= first);
  return source.pageOf(first + line);
}

// Страницы ТЗ для каждой проверки: по одной на запись реестра и (если есть) на полный абзац tz_text.
const tz = new Map();
for (const check of checks) {
  if (!run.statuses.includes(check.status)) throw new Error(`${check.id}: недопустимый статус «${check.status}»`);
  tz.set(check.id, {
    pages: check.registry.map((record) => {
      const entry = registry.get(record.id);
      if (!entry) throw new Error(`${check.id}: записи ${record.id} нет в реестре`);
      // Цитата отчёта дословно содержит цитату реестра — может быть шире (полное предложение).
      if (!record.quote.includes(entry.quote)) {
        throw new Error(`${check.id}: цитата ${check.id} не содержит цитату записи ${record.id} из реестра`);
      }
      if (entry.section !== check.section) {
        throw new Error(`${check.id}: пункт ТЗ ${check.section} расходится с реестром (${entry.section})`);
      }
      return tzPage(record.quote, check.id);
    }),
    textPage: check.tz_text ? tzPage(check.tz_text, check.id) : null,
  });
}

// Вырезка вписывается ровно в один факт; вырезка без факта в отчёт не попадает — это ошибка.
const used = new Map();
for (const check of checks) {
  for (const fact of check.facts) {
    for (const crop of fact.crops) {
      const meta = cropIndex[crop.id];
      if (used.has(crop.id)) throw new Error(`Вырезка ${crop.id} вписана дважды`);
      if (!meta) throw new Error(`Вырезки ${crop.id} нет в crops/_index.json`);
      if (!existsSync(join(runDir, 'crops', `${crop.id}.png`))) throw new Error(`Нет файла crops/${crop.id}.png`);
      used.set(crop.id, { ...meta, caption: md(crop.caption, `подпись ${crop.id}`) });
    }
  }
}
for (const id of Object.keys(cropIndex)) {
  if (!used.has(id)) throw new Error(`Вырезка ${id} не вписана ни в одну проверку`);
}

const count = (status) => checks.filter((c) => c.status === status).length;
const totals = run.statuses.map((s) => `${s} — ${count(s)}`).join(', ');
// Числительные формы по числу: 1 вырезка, 2 вырезки, 28 вырезок.
const plural = (n, one, few, many) => {
  const m10 = n % 10;
  const m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
};
const cropWord = (n) => plural(n, 'вырезка', 'вырезки', 'вырезок');
// Родительный падеж: 1 проверка, 2 проверки, 28 проверок.
const checkWord = (n) => plural(n, 'проверка', 'проверки', 'проверок');
// Дательный падеж после «по»: 1 проверке, 2 и более — проверкам.
const checkDative = (n) => (n === 1 ? 'проверке' : 'проверкам');
const cropCount = (check) => check.facts.reduce((n, f) => n + f.crops.length, 0);
const contentsRows = () => checks.map((c) => [
  c.id, c.title, c.domain, c.status, String(cropCount(c)), pages[c.id] ? String(pages[c.id]) : '',
]);
const contentsHeader = ['Отчёт', 'Проверка', 'Раздел', 'Статус', 'Вырезок', 'Стр.'];

const protocol = [
  `# ${run.protocol_title}`,
  '',
  ...table(['Параметр', 'Значение'], [
    ['Объект', run.object],
    ['Комплекс', run.complex],
    ['Источник требований', `${run.tz}; ${run.registry}`],
    ['Проверяемая документация', `Рабочая документация, стадия С: комплекты ${documents.map((d) => d.set).join(', ')}`],
    ['Состав прогона', `${checks.length} ${checkWord(checks.length)}: ${[...new Set(checks.map((c) => c.domain))]
      .map((d) => `${d} — ${checks.filter((c) => c.domain === d).length}`).join(', ')}`],
    ['Дата прогона', run.date],
    ['Приложение', `Полные отчёты по ${checks.length} ${checkDative(checks.length)}, ${used.size} ${cropWord(used.size)} с листов`],
  ], 'сведения о прогоне'),
  '',
  '## 1. Что тестировалось',
  '',
  `Прогон показывает работу системы контроля документации на реальных данных. ${checks.length} требований ТЗ сверены с чертежами: по каждому — требование из реестра, факт с листа чертежа и статус.`,
  '',
  ...table(['Комплект', 'Файл', 'Листов', 'Выпуск', 'Проверенные листы'],
    documents.map((d) => [d.set, d.file.split('/').pop(), String(d.sheets), d.issued, d.checked]), 'документация'),
  '',
  `**Метод.** ${run.method} Статусы: ${run.statuses.join(', ')}.`,
  '',
  '**Что не проверялось.** Графика чертежей (размеры и отметки, нанесённые линиями), полнота комплектов, листы, не указанные в таблице итогов.',
  '',
  '## 2. Итоги',
  '',
  `Из ${checks.length} ${checkWord(checks.length)}: ${totals}. Графа «Стр.» — страница полного отчёта в приложении.`,
  '',
  // Графы рассчитаны под автоподбор ширины конвертера: идентификаторы записей (ТЗ5-0698) стоят
  // первыми на строке своей графы и не разрываются по дефису.
  ...table(['Проверка', '№ пункта ТЗ', 'Реестр требований', 'Лист', 'Что установлено', 'Статус', 'Стр.'],
    checks.map((c) => [
      `${c.id}. ${c.title}`,
      c.section,
      c.registry.map((r) => r.id).join(', '),
      `${c.domain}: ${c.sheets}`,
      c.found,
      `**${c.status}**`,
      pages[c.id] ? String(pages[c.id]) : '',
    ]), 'итоги'),
  '',
  'Форма таблицы итогов — предложение: состав граф и формулировки статусов согласуются отдельно.',
  '',
  '## 3. Замечания',
  '',
  ...table(['Приоритет', 'Проверки', 'Замечание'],
    findings.map((f) => [f.priority, f.checks.join(', '), f.text]), 'замечания'),
  '',
  '## 4. Что запросить',
  '',
  ...checks.filter((c) => c.request.length).flatMap((c) => c.request.map((r) => `- ${c.id}: ${r}`)),
  '',
  '## 5. Границы прогона',
  '',
  ...assumptions.map((a) => `- ${a}`),
].join('\n') + '\n';

const requirementLines = (check) => {
  const ids = check.registry.map((r) => r.id).join(', ');
  const place = tz.get(check.id);
  if (check.tz_text) return [`> ТЗ, стр. ${place.textPage} (${ids}): «${[check.tz_text].flat().join(' ')}»`];
  return check.registry.map((r, i) => `> ТЗ, стр. ${place.pages[i]} (${r.id}): «${r.quote}»`);
};

const checkMd = (check) => [
  `## ${check.id} · ${check.title}`,
  '',
  ...table(['Пункт ТЗ', 'Записи реестра', 'Комплект', 'Листы', 'Статус'],
    [[check.section, check.registry.map((r) => r.id).join(', '), `7.3-${check.domain}`, check.sheets, check.status]],
    `${check.id}, шапка`),
  '',
  ...table(['Вырезка', 'Лист, стр.', 'Область на листе, 0–1000', 'Факт'],
    check.facts.flatMap((fact) => fact.crops.map((crop) => {
      const meta = used.get(crop.id);
      return [crop.id, `${fact.sheet}, стр. ${meta.page}`, `[${meta.rect.join(',')}]`, meta.caption];
    })), `${check.id}, вырезки`),
  '',
  '**Требование (ТЗ, дословно):**',
  ...requirementLines(check),
  '',
  '**Что установлено:**',
  ...check.facts.flatMap((fact, i) => [
    `**Факт ${i + 1}.** Лист ${fact.sheet}: ${fact.text}`,
    ...fact.crops.map((crop) => `![${crop.id} · ${fact.sheet} · ${used.get(crop.id).caption}](crops/${crop.id}.png)`),
  ]),
  ...(check.comparison
    ? ['', '**Сверка с ТЗ:**', '', ...table(check.comparison.header, check.comparison.rows, `${check.id}, сверка`)]
    : []),
  '',
  `**Вывод:** ${check.conclusion}`,
  '',
  '**Замечания:**',
  ...check.remarks.map((r) => `- ${r}`),
  ...(check.request.length ? ['', '**Запросить / согласовать:**', ...check.request.map((r) => `- ${r}`)] : []),
  '',
];

const appendix = [
  `# ${run.appendix_title}`,
  '',
  `${run.object}. ${run.tz}. ${checks.length} ${checkWord(checks.length)}: ${totals}.`,
  '',
  '## Состав приложения',
  '',
  ...table(contentsHeader, contentsRows(), 'состав приложения'),
  '',
  '**Как читать отчёты.** В каждом отчёте: требование из ТЗ дословно, факты с листов чертежей, вырезки-доказательства, сверка с ТЗ, вывод и что запросить. Таблица вырезок стоит в начале отчёта: идентификатор, лист и страница файла, область на листе в долях от левого верхнего угла по шкале 0–1000. Подпись под вырезкой: идентификатор, лист, факт.',
  '',
  ...checks.flatMap(checkMd),
  `## ${ASSUMPTIONS_HEADING}`,
  '',
  '**Допущения:**',
  ...assumptions.map((a) => `- ${a}`),
  '',
  '**Не вошедшие материалы:**',
  ...excluded.map((a) => `- ${a}`),
].join('\n') + '\n';

const audit = {
  project: run.object,
  complex: run.complex,
  date: run.date,
  tz: run.tz,
  source_documents: documents.map((d) => ({
    set: d.set, file: d.file, sheets: d.sheets, issued: d.issued, checked_sheets: d.checked,
  })),
  method: run.method,
  checks: checks.map((c) => ({
    id: c.id,
    section: c.section,
    registry: c.registry.map((r) => r.id),
    requirement: c.requirement,
    status: c.status,
    finding: c.conclusion,
    evidence: c.facts.flatMap((f) => f.crops.map((crop) => {
      const meta = used.get(crop.id);
      return {
        crop: `crops/${crop.id}.png`, sheet: f.sheet, file: meta.file, page: meta.page, rect: meta.rect,
        fact: meta.caption, text: f.text,
      };
    })),
    remarks: c.remarks,
    recommendation: c.request,
  })),
  findings_summary: findings,
  assumptions: [...assumptions, ...excluded],
};

writeFileSync(join(runDir, OUT.protocol), md(protocol, 'протокол'));
writeFileSync(join(runDir, OUT.appendix), md(appendix, 'приложение'));
writeFileSync(join(runDir, OUT.audit), `${JSON.stringify(audit, null, 1)}\n`);
console.log(`проверок: ${checks.length}; ${cropWord(used.size)}: ${used.size}; итоги: ${totals}`);
console.log(Object.values(OUT).map((name) => join(runDir, name)).join('\n'));
