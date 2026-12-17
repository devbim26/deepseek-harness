import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { buildEscalationPrompt, composeTask, flagAnswer, parseArgs, pickVerdict, siteModel, siteModels } from '../check-pipeline.mjs';

test('вердикт читается из первой строки ответа', () => {
  assert.equal(pickVerdict('**Вердикт: соответствует.**\nФакт'), 'соответствует');
  assert.equal(pickVerdict('**Вердикт: соответствует частично.**\nФакт'), 'частично');
  assert.equal(pickVerdict('**Вердикт: отклонение.**\nФакт'), 'не соответствует');
  assert.equal(pickVerdict('**Вердикт: отклонение в доступном АР.**\nФакт'), 'не соответствует');
  assert.equal(pickVerdict('**ТЗ5-0176 — не проверено.**'), 'не проверено');
  assert.equal(pickVerdict('Отчёт без вердикта'), null);
});

test('«неприменимо» не перебивает более строгий вердикт в той же строке', () => {
  const answer = '**Вердикт: отклонение: ЖБ-козырьков нет, требование к дому неприменимо.**';
  assert.equal(pickVerdict(answer), 'не соответствует');
});

test('ответ без адресов, кропов и вердикта идёт на эскалацию', () => {
  const reasons = flagAnswer('Нет данных.');
  assert.ok(reasons.includes('вердикт не распознан в первой строке ответа'));
  assert.ok(reasons.includes('в ответе нет адресов листов'));
  assert.ok(reasons.includes('в ответе нет вырезок-доказательств'));
});

test('заявление о неприменимости и вывод об отсутствии идут на эскалацию', () => {
  const reasons = flagAnswer([
    '**Вердикт: отклонение — железобетонных козырьков в документации дома 7.3 нет.**',
    'Ни в одном документе гравий не найден. Требование к дому неприменимо.',
    'КЗ-1: metal-каркас, аквапанель.',
  ].join('\n'));
  assert.ok(reasons.some((reason) => reason.includes('«неприменимо»')));
  assert.ok(reasons.some((reason) => reason.includes('опирается на поиск')));
});

test('ответ с фактами, адресами и кропами не требует эскалации', () => {
  const answer = [
    '**Вердикт: отклонение в доступном АР.**',
    'Основание: на листе 75 в схеме устройства козырька КЗ-1 выноска состава перечисляет снизу вверх монолитную ж/б плиту, стяжку М200, гидроизоляционный состав Remmers Kiesol MB и полимерную гидроизоляцию Remmers Multi-Baudicht 2K.',
    'Требуемый слой геотекстиля под посыпкой в выноске не обозначен, гравий не указан, цвет и фракция не заданы.',
    'Лист 75, схема КЗ-1: монолитная ж/б плита, стяжка, гидроизоляция; геотекстиль не указан.',
    '![C-01a](crops/C-01a.png)',
    'Запросить спецификацию покрытия и изменения АР изм. 1–5.',
  ].join('\n');
  assert.deepEqual(flagAnswer(answer), []);
});

test('вердикт «соответствует» при строке НЕТ — противоречие', () => {
  const answer = [
    '**Вердикт: соответствует.**',
    'Лист 75: проём П3 2100 мм — НЕТ.',
    '![C-01a](crops/C-01a.png)',
    'Подробности и адреса листов приведены в отчёте, запросить спецификацию покрытия не требуется.',
  ].join('\n');
  assert.ok(flagAnswer(answer).some((reason) => reason.includes('при строке со статусом НЕТ')));
});

test('задание второй сессии собирает шаблон, задачу и вывод первой модели', () => {
  const prompt = buildEscalationPrompt({
    template: 'ID={{ID}}\nTITLE={{TITLE}}\n---\n{{TASK}}\n---\n{{ANSWER}}',
    id: 'ТЗ5-0331',
    title: 'Козырьки',
    task: 'Задача: ТЗ5-0331 · Козырьки',
    answer: '**Вердикт: отклонение.**',
  });
  assert.equal(prompt, 'ID=ТЗ5-0331\nTITLE=Козырьки\n---\nЗадача: ТЗ5-0331 · Козырьки\n---\n**Вердикт: отклонение.**');
});

test('задача для агента собирает требование, правило, общую инструкцию и текст проверки', () => {
  const task = composeTask(
    { id: 'ТЗ5-0331', short: 'Козырьки', partName: 'Глава 1', section: '1.3.10', page: 21, quote: 'следует предусматривать слой геотекстиля', rule: 'Козырёк_ЖБ.покрытие = геотекстиль' },
    'Найди козырьки и покрытие.',
    'Проверяй по документации дома.',
    { quarter: 'Квартал 7', house: '7.3' },
  );
  assert.match(task, /^Задача: ТЗ5-0331 · Козырьки$/m);
  assert.match(task, /Объект: Квартал 7, дом 7\.3/);
  assert.match(task, /Требование ТЗ \(Глава 1, п\. 1\.3\.10, стр\. 21\): «следует предусматривать слой геотекстиля»/);
  assert.match(task, /Правило: Козырёк_ЖБ\.покрытие = геотекстиль/);
  assert.match(task, /Проверяй по документации дома\.\n\nНайди козырьки и покрытие\./);
});

test('модель сайта читается из первой записи NW_MODELS', () => {
  const env = 'DUMMY=1\r\nNW_MODELS=qwen/qwen4-35b-a3b,openai/gpt-6.1-sol\r\n';
  const path = 'C:/Users/Lenovo/AppData/Local/Temp/tz-demo-pipeline-env-test';
  writeFileSync(path, env);
  assert.equal(siteModel(path), 'qwen/qwen4-35b-a3b');
  assert.deepEqual(siteModels(path), ['qwen/qwen4-35b-a3b', 'openai/gpt-6.1-sol']);
  assert.equal(siteModel('C:/Users/Lenovo/AppData/Local/Temp/tz-demo-pipeline-env-missing'), '');
  assert.deepEqual(siteModels('C:/Users/Lenovo/AppData/Local/Temp/tz-demo-pipeline-env-missing'), []);
});

test('задание второй сессии укладывается в предел сайта и сохраняет задачу и вывод', () => {
  const task = `Задача: ТЗ5-0331 · Козырьки\n${'подробное текст задачи '.repeat(120)}`;
  const answer = `**Вердикт: не проверено.**\n${'| W-1 | АР л. 75 | кроп | факт | НЕТ |'.repeat(20)}\n![C-01a](C:/attachments/very/long/path/to/object)\nвывод модели`;
  const prompt = buildEscalationPrompt({ template: 'ID={{ID}}\n{{TASK}}\n---\n{{ANSWER}}', id: 'ТЗ5-0331', title: 'Козырьки', task, answer, budget: 2000 });
  assert.ok(prompt.length <= 2000, `промт ${prompt.length} символов — длиннее предела`);
  assert.ok(prompt.includes('ТЗ5-0331'));
  assert.ok(prompt.includes('Козырьки'));
  assert.ok(prompt.includes('не проверено'));
  assert.ok(prompt.includes('подробное текст задачи'));
});

test('аргументы командной строки разбираются в параметры', () => {
  const options = parseArgs(['--records', 'ТЗ5-0331,ТЗ5-0168', '--site', 'http://127.0.0.1:3081', '--force']);
  assert.equal(options.records, 'ТЗ5-0331,ТЗ5-0168');
  assert.equal(options.site, 'http://127.0.0.1:3081');
  assert.equal(options.force, 'true');
});
