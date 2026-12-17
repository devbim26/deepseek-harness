#!/usr/bin/env node
// Полный сбор прогона: md-отчёты, проверки, приложение PDF, PDF проверок, страницы отчётов,
// протокол PDF.
//
//   node tz-demo/tools/build-run-pdfs.mjs <папка прогона>
//
// Сначала работают проверки трассируемости (build-run-report.mjs) и читаемости вырезок
// (crop-legibility.py). Приложение собирается дважды: после первой сборки берутся номера
// страниц отчётов для граф «Стр.» протокола и состава приложения. По устойчивому приложению
// build-check-pdfs.mjs нарезает отчёт каждой проверки отдельным PDF.
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLS = dirname(fileURLToPath(import.meta.url));
// Python с reportlab и PyMuPDF — окружение скиллов report-pdf и concept-audit.
const PYTHON = 'C:/Program Files/Python311/python';
const PASSES = 3;

const [dir] = process.argv.slice(2);
if (!dir) throw new Error('Использование: build-run-pdfs.mjs <папка прогона>');
const runDir = resolve(dir);
const { run } = JSON.parse(readFileSync(join(runDir, 'checks.json'), 'utf8'));
const { protocol, appendix } = run.outputs;
const pdf = (md) => md.replace(/\.md$/, '.pdf');
const pagesFile = join(runDir, '_pages.json');

function step(label, command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  if (result.status !== 0) throw new Error(`${label}:\n${result.stdout}${result.stderr}`);
  return result.stdout.trim();
}

// Оба PDF собираются поверх конвертера report-pdf (report-to-pdf.py); в приложении каждый
// отчёт начинается с новой страницы.
const buildPdf = (md, footer, options = []) => step(`${md} PDF`, PYTHON, [
  join(TOOLS, 'report-to-pdf.py'), join(runDir, md), '-o', join(runDir, pdf(md)), '--footer', footer, ...options,
]);
const buildAppendix = () => buildPdf(appendix, run.footers.appendix, ['--break-sections']);
const renderReports = () => step('отчёты md', process.execPath, [join(TOOLS, 'build-run-report.mjs'), runDir, '--pages', pagesFile]);
// Страницы отчётов берутся из готового PDF; результат сохранён в pagesFile для следующей сборки md.
const findPages = () => {
  step('страницы отчётов', PYTHON, [
    join(TOOLS, 'pdf-section-pages.py'), join(runDir, pdf(appendix)), join(runDir, appendix), '-o', pagesFile,
  ]);
  return readFileSync(pagesFile, 'utf8');
};

try {
  step('отчёты md', process.execPath, [join(TOOLS, 'build-run-report.mjs'), runDir]);
  step('читаемость вырезок', PYTHON, [join(TOOLS, 'crop-legibility.py'), runDir]);
  buildAppendix();
  let pages = findPages();
  let stable = false;
  for (let pass = 1; pass <= PASSES && !stable; pass += 1) {
    renderReports();
    buildAppendix();
    const after = findPages();
    stable = after === pages;
    pages = after;
  }
  if (!stable) throw new Error(`номера страниц отчётов не стабилизировались за ${PASSES} прохода`);
  step('PDF проверок', process.execPath, [join(TOOLS, 'build-check-pdfs.mjs'), runDir]);
  buildPdf(protocol, run.footers.protocol);
} finally {
  rmSync(pagesFile, { force: true });
}
console.log([protocol, appendix, run.outputs.audit].map((name) => join(runDir, name)).join('\n'));
