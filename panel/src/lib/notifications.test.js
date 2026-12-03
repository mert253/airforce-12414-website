import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bellLabel, filterInbox, inboxEmptyText, kindLabel, markAllMessage, safePanelLink, sortInbox, unreadCount,
} from './notifications.js';

const note = (id, read_at, created_at) => ({ id, read_at, created_at });

test('sortInbox puts unread first, then newest first', () => {
  const sorted = sortInbox([
    note(1, '2027-01-02T00:00:00Z', '2027-01-01T10:00:00Z'),
    note(2, null, '2027-01-01T11:00:00Z'),
    note(3, '2027-01-02T00:00:00Z', '2027-01-01T12:00:00Z'),
    note(4, null, '2027-01-01T13:00:00Z'),
  ]);
  assert.deepEqual(sorted.map((item) => item.id), [4, 2, 3, 1]);
});

test('sortInbox does not change its input', () => {
  const list = [note(1, '2027-01-02T00:00:00Z', '2027-01-01T10:00:00Z'), note(2, null, '2027-01-01T11:00:00Z')];
  sortInbox(list);
  assert.deepEqual(list.map((item) => item.id), [1, 2]);
});

test('unreadCount counts rows without read_at', () => {
  assert.equal(unreadCount([note(1, null), note(2, 'x'), note(3, null)]), 2);
  assert.equal(unreadCount([]), 0);
});

test('filterInbox keeps unread only for the unread view and never mutates', () => {
  const list = [note(1, null), note(2, 'x'), note(3, null)];
  assert.deepEqual(filterInbox(list, 'unread').map((item) => item.id), [1, 3]);
  assert.equal(filterInbox(list, 'all').length, 3);
  assert.equal(filterInbox(list, 'other').length, 3);
  assert.equal(list.length, 3);
});

test('inboxEmptyText explains each empty state', () => {
  assert.equal(inboxEmptyText('all', 0), 'Henüz bildiriminiz yok.');
  assert.equal(inboxEmptyText('unread', 0), 'Henüz bildiriminiz yok.');
  assert.match(inboxEmptyText('unread', 5), /Tümü/);
});

test('markAllMessage reports the real count', () => {
  assert.equal(markAllMessage(7), '7 bildirim okundu olarak işaretlendi.');
  assert.equal(markAllMessage(0), 'Okunmamış bildirim yoktu.');
});

test('bellLabel reads the count aloud in words', () => {
  assert.equal(bellLabel(3), '3 okunmamış bildirim');
  assert.equal(bellLabel(1), '1 okunmamış bildirim');
  assert.equal(bellLabel(0), 'Okunmamış bildirim yok');
});

test('kindLabel names known kinds and falls back safely', () => {
  assert.equal(kindLabel('task.assigned'), 'Görev atandı');
  assert.equal(kindLabel('meeting.changed'), 'Toplantı değişti');
  assert.equal(kindLabel('yeni.tur'), 'Bildirim');
  assert.equal(kindLabel('toString'), 'Bildirim');
  assert.equal(kindLabel(undefined), 'Bildirim');
});

test('safePanelLink keeps in-panel paths and refuses everything else', () => {
  assert.equal(safePanelLink('/panel/takvim/'), '/panel/takvim/');
  assert.equal(safePanelLink('https://example.test/'), '/panel/gelen/');
  assert.equal(safePanelLink('//evil.test/panel/'), '/panel/gelen/');
  assert.equal(safePanelLink('javascript:alert(1)'), '/panel/gelen/');
  assert.equal(safePanelLink(null), '/panel/gelen/');
});
