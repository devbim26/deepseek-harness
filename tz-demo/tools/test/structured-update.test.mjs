// Итог повторного анализа: разбор JSON-блока ответа, перевод вердикта в код карточки и замена
// результата одной записи в structured-results.json без потери остальных результатов.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fallbackResultFromAnswer, resultFromAnswer, updateStructuredResult } from '../structured-update.mjs';

const block = (body) => ['**Вердикт: соответствует частично.** Факт найден.', '', 'Запросить: узел.', '', '```json', body, '```'].join('\n');
const RESULT = '{"verdict":"соответствует частично","fact":"Ширина 1,8 м","evidence":"7.3-АР · лист 7","note":"Нужен узел порога."}';

test('итог-блок: вердикт, факт, доказательство и примечание отделяются от ответа', () => {
  const parsed = resultFromAnswer(block(RESULT));
  assert.equal(parsed.verdict, 'partial');
  assert.equal(parsed.fact, 'Ширина 1,8 м');
  assert.equal(parsed.evidence, '7.3-АР · лист 7');
  assert.equal(parsed.note, 'Нужен узел порога.');
  assert.equal(parsed.answer, '**Вердикт: соответствует частично.** Факт найден.\n\nЗапросить: узел.');
});

test('итог-блок: все русские вердикты переводятся в коды карточки', () => {
  const cases = [
    ['соответствует', 'pass'],
    ['соответствует частично', 'partial'],
    ['частично', 'partial'],
    ['не соответствует', 'fail'],
    ['отклонение', 'fail'],
    ['не проверено', 'nd'],
    ['неприменимо', 'na'],
    ['не применимо', 'na'],
    ['Вердикт: соответствует.', 'pass'],
  ];
  for (const [verdict, code] of cases) {
    const parsed = resultFromAnswer(block(JSON.stringify({ verdict, fact: 'Факт', evidence: 'Лист', note: '' })));
    assert.equal(parsed.verdict, code, verdict);
  }
});

test('итог-блок: пример из требования к формату не принимается за результат', () => {
  const example = JSON.stringify({
    verdict: 'соответствует | соответствует частично | не соответствует | не проверено | неприменимо',
    fact: 'найденный факт одной фразой', evidence: 'файл, лист, узел — адрес доказательства', note: 'чего не хватает и что запросить',
  });
  assert.throws(() => resultFromAnswer(block(example)), /вердикт .* не распознан/);
  assert.throws(() => resultFromAnswer(block(JSON.stringify({
    verdict: 'pass', fact: 'найденный факт одной фразой', evidence: '7.3-АР · лист 7', note: '',
  }))), /пример из требования/);
});

test('итог-блок: готовые коды карточки принимаются как есть', () => {
  for (const code of ['pass', 'partial', 'fail', 'nd', 'na']) {
    assert.equal(resultFromAnswer(block(JSON.stringify({ verdict: code, fact: 'Факт', evidence: 'Лист', note: '' }))).verdict, code);
  }
});

test('итог-блок: объект без ограждения тоже читается', () => {
  const parsed = resultFromAnswer(`Вывод готов.\n{${RESULT.slice(1)}`);
  assert.equal(parsed.verdict, 'partial');
  assert.equal(parsed.answer, 'Вывод готов.');
});

test('итог-блок: ответ без блока не обновляет результат', () => {
  assert.throws(() => resultFromAnswer('**Вердикт: соответствует.** Факт.'), /нет итог-блока/);
});

test('итог-блок: битый JSON и пустые поля отклоняются', () => {
  assert.throws(() => resultFromAnswer(block('{"verdict":')), /не читается как JSON/);
  assert.throws(() => resultFromAnswer(block(JSON.stringify({ verdict: 'неизвестно', fact: 'Ф', evidence: 'Л', note: '' }))), /не распознан/);
  assert.throws(() => resultFromAnswer(block(JSON.stringify({ verdict: 'pass', fact: '', evidence: 'Л', note: '' }))), /пустое поле fact/);
  assert.throws(() => resultFromAnswer(block(JSON.stringify({ verdict: 'pass', fact: 'Ф', evidence: ' ' , note: '' }))), /пустое поле evidence/);
});

test('итог-блок: ответ без текста, кроме блока, отклоняется', () => {
  assert.throws(() => resultFromAnswer(['```json', RESULT, '```'].join('\n')), /нет текста, кроме итог-блока/);
});

test('ответ без блока: поля собираются из текста агента', () => {
  const answer = [
    '**Итог: отклонение.** Проверены высоты потолков и проёмов МОП по АР дома 7.3.',
    '',
    '- Лист 94: потолки двух тамбуров — 2,480 м, ниже требования на 20 мм.',
    '- Лист 17: проём П3 — 2,100 м от чистого пола, ниже требования на 400 мм.',
    '- Высоты под всеми балками с окончательной отделкой не подтверждены; нужны дополнительные разрезы и узлы.',
  ].join('\n');
  const parsed = fallbackResultFromAnswer(answer);
  assert.equal(parsed.verdict, 'fail');
  assert.equal(parsed.fact, 'Лист 94: потолки двух тамбуров — 2,480 м, ниже требования на 20 мм.');
  assert.equal(parsed.evidence, 'Лист 94; Лист 17');
  assert.match(parsed.note, /нужны дополнительные разрезы/);
  assert.equal(parsed.answer, answer);
});

test('ответ без блока: без вердикта результат не собирается', () => {
  assert.throws(() => fallbackResultFromAnswer('Проверка выполнена, см. отчёт.'), /вердикт не распознан/);
});

test('результат записи: файл создаётся, запись добавляется и заменяется', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-structured-update-'));
  try {
    const path = join(dir, 'structured-results.json');
    const first = { id: 'ТЗ5-0001', verdict: 'pass', fact: 'Первый', evidence: 'Лист 1', note: '', jobId: 'run-1', answer: 'Ответ 1', crops: [] };
    const other = { id: 'ТЗ5-0002', verdict: 'fail', fact: 'Другой', evidence: 'Лист 2', note: '', jobId: 'run-2', answer: 'Ответ 2', crops: [] };
    updateStructuredResult(path, first);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), [first]);
    updateStructuredResult(path, other);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), [first, other]);
    const replacement = { ...first, verdict: 'partial', fact: 'Новый', jobId: 'run-3' };
    updateStructuredResult(path, replacement);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), [replacement, other]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('результат записи: версии одного требования хранятся и заменяются отдельно', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-structured-update-'));
  try {
    const path = join(dir, 'structured-results.json');
    const first = { id: 'ТЗ5-0001', versionKey: 'ОВ|doc1', versionLabel: 'ОВ(1)', verdict: 'fail', fact: 'Первый', evidence: 'Лист 1', note: '', jobId: 'run-1', answer: 'Ответ 1', crops: [] };
    const second = { id: 'ТЗ5-0001', versionKey: 'ОВ|doc2', versionLabel: 'ОВ(2)', verdict: 'pass', fact: 'Второй', evidence: 'Лист 2', note: '', jobId: 'run-2', answer: 'Ответ 2', crops: [] };
    updateStructuredResult(path, first);
    updateStructuredResult(path, second);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), [first, second]);
    const replacement = { ...second, verdict: 'partial', fact: 'Новый второй', jobId: 'run-3' };
    updateStructuredResult(path, replacement);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), [first, replacement]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('результат записи: файл не с массивом отклоняется', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-structured-update-'));
  try {
    const path = join(dir, 'structured-results.json');
    writeFileSync(path, '{"id":"ТЗ5-0001"}');
    assert.throws(() => updateStructuredResult(path, { id: 'ТЗ5-0001' }), /ожидался массив/);
    writeFileSync(path, 'не json');
    assert.throws(() => updateStructuredResult(path, { id: 'ТЗ5-0001' }), /не разбирается как JSON/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
