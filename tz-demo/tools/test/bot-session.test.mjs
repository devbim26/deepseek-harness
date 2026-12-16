// Состояние чатов: дом, отмеченные записи; чтение и атомарная запись файла.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSessions } from '../bot/session.mjs';

const fixture = () => {
  const dir = mkdtempSync(join(tmpdir(), 'tz-bot-session-'));
  return { dir, path: join(dir, 'bot-state.json') };
};

test('состояние: дом и отмеченные записи по умолчанию пустые', (t) => {
  const { dir, path } = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sessions = createSessions({ path });
  const chat = sessions.get('42');
  assert.equal(chat.quarter, '');
  assert.equal(chat.house, '');
  assert.deepEqual(chat.marked, []);
});

test('состояние: отметка добавляется и снимается', (t) => {
  const { dir, path } = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sessions = createSessions({ path });
  sessions.patch('42', { house: '7.3', quarter: 'Квартал 7' });
  sessions.patch('42', { marked: ['ТЗ5-0001'] });
  assert.deepEqual(sessions.get('42').marked, ['ТЗ5-0001']);
  sessions.patch('42', { marked: [] });
  assert.deepEqual(sessions.get('42').marked, []);
});

test('состояние: перезагрузка читает сохранённое', (t) => {
  const { dir, path } = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const first = createSessions({ path });
  first.patch('42', { house: '7.3', quarter: 'Квартал 7', marked: ['ТЗ5-0001'] });
  const second = createSessions({ path });
  assert.equal(second.get('42').house, '7.3');
  assert.deepEqual(second.get('42').marked, ['ТЗ5-0001']);
});

test('состояние: файл — JSON с чатами', (t) => {
  const { dir, path } = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sessions = createSessions({ path });
  sessions.patch('42', { house: '7.3' });
  const saved = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(saved.chats['42'].house, '7.3');
});

test('дома: добавленный дом сохраняется и переживает перезапуск', (t) => {
  const { dir, path } = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const first = createSessions({ path });
  const added = first.houses.add({
    quarter: 'Квартал 8', name: '8.1', drawingName: 'Здание 8.1',
    developmentId: 'dev_8', houseId: 'house_81', sections: [],
  });
  assert.equal(added.added, true);
  assert.equal(first.houses.add({ quarter: 'Квартал 8', name: '8.1' }).added, false);
  assert.equal(first.houses.find('Квартал 8', '8.1').houseId, 'house_81');
  first.houses.update('Квартал 8', '8.1', { sections: [{ mark: 'АР', domain: 'АР', files: [] }] });
  const second = createSessions({ path });
  assert.equal(second.houses.list().length, 1);
  assert.equal(second.houses.find('Квартал 8', '8.1').drawingName, 'Здание 8.1');
  assert.equal(second.houses.find('Квартал 8', '8.1').sections[0].mark, 'АР');
});

test('дома: старый файл состояния без домов читается с пустым списком', (t) => {
  const { dir, path } = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path, JSON.stringify({ chats: {}, access: { grants: [], invites: {} } }));
  const sessions = createSessions({ path });
  assert.deepEqual(sessions.houses.list(), []);
});

test('доступ: приглашение многоразовое и переживает перезапуск', (t) => {
  const { dir, path } = fixture();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const first = createSessions({ path });
  first.access.createInvite('inv_abc', '42', 'boss');
  const second = createSessions({ path });
  assert.equal(second.access.isGranted(77), false);
  const invite = second.access.useInvite('inv_abc');
  assert.equal(invite.inviter, '42');
  assert.equal(invite.inviterUsername, 'boss');
  assert.equal(second.access.useInvite('inv_abc').inviter, '42');
  assert.equal(second.access.useInvite('inv_missing'), null);
  assert.equal(second.access.grant(77), true);
  assert.equal(second.access.grant(77), false);
  const third = createSessions({ path });
  assert.equal(third.access.isGranted(77), true);
});
