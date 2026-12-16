// Текст задачи агенту: тот же порядок строк, что на странице «Проверки», и предел длины.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PROMPT_LIMIT, buildPrompt, buildQueryPrompt } from '../bot/prompt.mjs';

const RECORD = { id: 'ТЗ5-0001', section: '1.1', page: 6, domain: 'АР', short: 'Основание', rule: 'в составе проекта есть', quote: 'Решение № 1833' };
const PART = { id: 'R1', name: 'Раздел 1 «Общие данные»' };
const HOUSE = { name: '7.3', sections: [{ mark: 'АР', domain: 'АР', files: [{ label: 'выпуск', sheets: 100, file: 'a.pdf' }] }] };

test('текст задачи: строки идут в порядке страницы «Проверки»', () => {
  const prompt = buildPrompt({ record: RECORD, part: PART, taskText: 'Проверь требование', common: 'Общая инструкция', quarter: 'Квартал 7', house: HOUSE });
  assert.equal(prompt, [
    'Задача: ТЗ5-0001 · Основание',
    'Объект: Квартал 7, дом 7.3',
    'Требование ТЗ (Раздел 1 · п. 1.1 · стр. 6): «Решение № 1833»',
    'Правило: в составе проекта есть',
    'Материалы: АР — выпуск (100 л.)',
    '',
    'Проверь требование',
    '',
    'Общая инструкция:',
    'Общая инструкция',
  ].join('\n'));
});

test('текст задачи: комплекты раздела перечисляются с маркой, когда разделов несколько', () => {
  const house = { name: '7.3', sections: [
    { mark: 'АР', domain: 'АР', files: [{ label: 'выпуск', sheets: 100, file: 'a.pdf' }] },
    { mark: 'КЖ1', domain: 'АР', files: [{ label: 'выпуск', sheets: 17, file: 'b.pdf' }] },
  ] };
  const prompt = buildPrompt({ record: RECORD, part: PART, taskText: 'Проверь', common: 'Инструкция', quarter: 'Квартал 7', house });
  assert.match(prompt, /^Материалы: АР — АР: выпуск \(100 л\.\); КЖ1: выпуск \(17 л\.\)$/m);
});

test('текст задачи: без комплектов раздела — пометка об отсутствии', () => {
  const prompt = buildPrompt({ record: RECORD, part: PART, taskText: 'Проверь', common: 'Инструкция', quarter: 'Квартал 7', house: { name: '7.3', sections: [] } });
  assert.match(prompt, /^Материалы: АР — комплекты раздела АР не загружены$/m);
});

test('текст запроса: запрос, объект, все комплекты дома и поиск с адресами', () => {
  const house = { name: '7.3', sections: [
    { mark: 'АР', domain: 'АР', files: [{ label: 'выпуск', sheets: 100, file: 'a.pdf' }] },
    { mark: 'КЖ1', domain: 'АР', files: [{ label: 'выпуск', sheets: 17, file: 'b.pdf' }] },
  ] };
  const prompt = buildQueryPrompt({ query: 'найди все лючки', quarter: 'Квартал 7', house });
  assert.equal(prompt, [
    'Запрос: найди все лючки',
    'Объект: Квартал 7, дом 7.3',
    'Материалы: АР: выпуск (100 л.); КЖ1: выпуск (17 л.)',
    '',
    'Найди ответ на запрос в документации дома. Перечисли найденное с адресами (файл, лист, таблица или ось); если ничего не найдено — напиши, что не найдено.',
  ].join('\n'));
});

test('текст запроса: без комплектов дома — пометка об отсутствии', () => {
  const prompt = buildQueryPrompt({ query: 'найди все лючки', quarter: 'Квартал 7', house: { name: '7.3', sections: [] } });
  assert.match(prompt, /^Материалы: комплекты дома не загружены$/m);
});

test('предел собранного текста задачи — 4000 знаков', () => {
  assert.equal(PROMPT_LIMIT, 4000);
});
