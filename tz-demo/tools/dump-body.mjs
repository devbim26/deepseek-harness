#!/usr/bin/env node
// Печатает содержательную часть ТЗ компактно: только колонку требований, с маркерами подразделов и страниц.
// Фрагмент заголовка из левой колонки показывается в фигурных скобках: через такую строку цитату не переносить.
// Использование: node tz-demo/tools/dump-body.mjs [от-строки] [до-строки]
import { BODY, TEXT_PATH } from './lib.mjs';
import { readFileSync } from 'node:fs';

const [from, to] = [Number(process.argv[2] ?? BODY.first), Number(process.argv[3] ?? BODY.last)];
const COLUMN = 19;
const lines = readFileSync(TEXT_PATH, 'utf8').split(/\r?\n/);
const HEADING = /^(\d+(?:\.\d+){1,3})\s*(.*)$/;

const rows = [];
let section = null;
let expected = 6;
for (let n = from; n <= to; n += 1) {
  const line = lines[n - 1] ?? '';
  if (!line.trim()) continue;
  if (line.trim() === String(expected)) {
    rows.push({ n, page: expected });
    expected += 1;
    continue;
  }
  const left = line.slice(0, COLUMN).trim();
  const right = line.slice(COLUMN).trim();
  const heading = HEADING.exec(left);
  if (heading) {
    section = { num: heading[1], title: [heading[2]], n };
    rows.push({ n, section });
    if (!right) continue;
    rows.push({ n, right });
    continue;
  }
  if (left) (section?.title ?? []).push(left);
  // Строка только с обрывком заголовка разрывает текст: показываем её, чтобы не переносить через неё цитату.
  if (!right) rows.push({ n, left, right: '' });
  else rows.push({ n, left, right });
}

for (const row of rows) {
  if (row.page) console.log(`--- стр. ${row.page} ---`);
  else if (row.section) console.log(`\n## ${row.section.num} ${row.section.title.join(' ').replace(/\s+/g, ' ').trim()}`);
  else console.log(`${row.left ? `{${row.left}} ` : ''}${row.right}`);
}
