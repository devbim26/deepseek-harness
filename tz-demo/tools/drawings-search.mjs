#!/usr/bin/env node
// Поиск по текстовому слою чертежей (pdftotext -layout): лист и строки с совпадениями.
// Использование: node tz-demo/tools/drawings-search.mjs <файл.txt> <регулярное-выражение> [...] [--max N] [--context N]
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const file = args[0];
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const max = Number(option('--max', 12));
const context = Number(option('--context', 0));
const rest = args.slice(1);
const patterns = rest.filter((arg, i) => !arg.startsWith('--') && rest[i - 1]?.startsWith('--') !== true);
if (!file || !patterns.length) {
  console.error('Использование: node tz-demo/tools/drawings-search.mjs <файл.txt> <regex> [...] [--max N] [--context N]');
  process.exit(1);
}

const pages = readFileSync(file, 'utf8').split('\f');
const clean = (line) => line.replace(/\s+/g, ' ').trim();
for (const pattern of patterns) {
  const regex = new RegExp(pattern, 'i');
  const hits = [];
  pages.forEach((text, index) => {
    const lines = text.split(/\r?\n/);
    lines.forEach((line, i) => {
      if (regex.test(line)) hits.push({ page: index + 1, i, lines });
    });
  });
  console.log(`\n### /${pattern}/ — совпадений: ${hits.length}, листов: ${new Set(hits.map((h) => h.page)).size}`);
  for (const hit of hits.slice(0, max)) {
    const from = Math.max(0, hit.i - context);
    const to = Math.min(hit.lines.length - 1, hit.i + context);
    const text = hit.lines.slice(from, to + 1).map(clean).filter(Boolean).join(' ⏎ ');
    console.log(`  л.${hit.page}: ${text.slice(0, 260)}`);
  }
  if (hits.length > max) console.log(`  … ещё ${hits.length - max}`);
}
