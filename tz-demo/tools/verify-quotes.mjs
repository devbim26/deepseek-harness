#!/usr/bin/env node
// Проверяет файлы реестра требований против исходного текста ТЗ.
// Использование: node tz-demo/tools/verify-quotes.mjs tz-demo/data/raw/part-01.json [...]
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, loadSource, validateFile } from './lib.mjs';

const files = process.argv.slice(2).map((path) => resolve(ROOT, path));
if (!files.length) {
  console.error('Использование: node tz-demo/tools/verify-quotes.mjs <файл.json> [...]');
  process.exit(1);
}

const source = loadSource();
let totalErrors = 0;
for (const file of files) {
  if (!existsSync(file)) {
    console.log(`${file}: ФАЙЛ НЕ НАЙДЕН`);
    totalErrors += 1;
    continue;
  }
  const { fatal, records } = validateFile(file, source);
  if (fatal) {
    console.log(`${file}: ${fatal}`);
    totalErrors += 1;
    continue;
  }
  const errors = records.flatMap((r) => r.errors.map((text) => ({ r, text })));
  const warnings = records.flatMap((r) => r.warnings.map((text) => ({ r, text })));
  console.log(`${file}: записей ${records.length}, ошибок ${errors.length}, предупреждений ${warnings.length}`);
  for (const { r, text } of errors) {
    console.log(`  ОШИБКА  запись №${r.n}: ${text}${r.rec?.quote ? ` | цитата: «${String(r.rec.quote).slice(0, 90)}»` : ''}`);
  }
  for (const { r, text } of warnings) {
    console.log(`  ПРЕДУПР запись №${r.n} (${r.rec.section}): ${text} | rule: ${r.rec.rule}`);
  }
  totalErrors += errors.length;
}

console.log(totalErrors ? `ИТОГ: ошибок ${totalErrors} — исправьте и запустите снова.` : 'ИТОГ: ошибок 0.');
process.exit(totalErrors ? 1 : 0);
