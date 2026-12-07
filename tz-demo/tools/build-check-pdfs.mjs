#!/usr/bin/env node
// Отдельные PDF-отчёты проверок прогона: нарезает приложение по разделам проверок.
//
//   node tz-demo/tools/build-check-pdfs.mjs <папка прогона>
//
// Каталог checks/ получает <id>.pdf на каждую проверку и _index.json с именами файлов
// и страницами. Страница «Итоги проверок» читает индекс и открывает отчёт только проверки,
// а не общее приложение прогона. Нарезка — по готовому PDF приложения, собранного
// build-run-pdfs.mjs с --break-sections: каждый раздел начинается с новой страницы.
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLS = dirname(fileURLToPath(import.meta.url));
// Python с reportlab и PyMuPDF — окружение скиллов report-pdf и concept-audit.
const PYTHON = 'C:/Program Files/Python311/python';

const [dir] = process.argv.slice(2);
if (!dir) throw new Error('Использование: build-check-pdfs.mjs <папка прогона>');
const runDir = resolve(dir);
const { run, checks, hidden } = JSON.parse(readFileSync(join(runDir, 'checks.json'), 'utf8'));
const appendix = run.outputs.appendix;
if (typeof appendix !== 'string' || !appendix.endsWith('.md')) {
  throw new Error(`прогон ${runDir}: run.outputs.appendix должен быть именем .md`);
}
const pdf = appendix.replace(/\.md$/, '.pdf');
const ids = checks.map((check) => check.id).join(',');
const outDir = join(runDir, 'checks');

// Каталог собран из прошлой нарезки: старые файлы не должны пережить новую сборку.
rmSync(outDir, { recursive: true, force: true });
// Скрытый прогон не попадает на страницу «Итоги проверок» — отдельные PDF ему не нужны.
if (hidden === true) {
  console.log(`прогон ${run.id} скрыт — PDF проверок не собираются`);
  process.exit(0);
}

const result = spawnSync(PYTHON, [
  join(TOOLS, 'pdf-section-split.py'), join(runDir, pdf), join(runDir, appendix), '-o', outDir, '--ids', ids,
], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
if (result.status !== 0) throw new Error(`PDF проверок:\n${result.stdout}${result.stderr}`);
console.log(result.stdout.trim());
console.log(join(outDir, '_index.json'));
