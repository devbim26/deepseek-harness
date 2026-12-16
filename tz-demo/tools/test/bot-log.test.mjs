// Файловый лог бота: дописывание строк с временем, создание каталога, дублирование ошибок в stderr.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLogger } from '../bot/logger.mjs';

test('лог: строки дописываются в файл, каталог создаётся', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-log-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'logs', 'tz-bot.log');
  const logger = createLogger({ path });
  logger.info('Первая строка', { chatId: 42 });
  logger.warn('Предупреждение', 'текст');
  logger.error('Ошибка', new Error('сбой'));
  logger.info('Без подробностей');
  const lines = readFileSync(path, 'utf8').trim().split('\n');
  assert.equal(lines.length, 4);
  assert.match(lines[0], /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z \[INFO\] Первая строка \{"chatId":42\}$/);
  assert.match(lines[1], /\[WARN\] Предупреждение текст$/);
  assert.match(lines[2], /\[ERROR\] Ошибка сбой$/);
  assert.match(lines[3], /\[INFO\] Без подробностей$/);
});

test('лог: предупреждения и ошибки дублируются в stderr, info — нет', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-log-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const chunks = [];
  const stderr = { write: (text) => chunks.push(text) };
  const logger = createLogger({ path: join(dir, 'bot.log'), stderr });
  logger.info('обычная запись');
  logger.warn('предупреждение');
  logger.error('ошибка');
  assert.equal(chunks.length, 2);
  assert.match(chunks[0], /\[WARN\] предупреждение/);
  assert.match(chunks[1], /\[ERROR\] ошибка/);
});

test('лог: без пути методы ничего не пишут и не падают', () => {
  const logger = createLogger();
  assert.equal(logger.path, '');
  logger.info('x');
  logger.warn('y');
  logger.error('z');
});
