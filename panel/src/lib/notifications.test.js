import test from 'node:test';
import assert from 'node:assert/strict';
import { bellLabel, safePanelLink, sortInbox, unreadCount } from './notifications.js';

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

test('bellLabel reads the count aloud in words', () => {
  assert.equal(bellLabel(3), '3 okunmamış bildirim');
  assert.equal(bellLabel(1), '1 okunmamış bildirim');
  assert.equal(bellLabel(0), 'Okunmamış bildirim yok');
});

test('safePanelLink keeps in-panel paths and refuses everything else', () => {
  assert.equal(safePanelLink('/panel/takvim/'), '/panel/takvim/');
  assert.equal(safePanelLink('https://example.test/'), '/panel/gelen/');
  assert.equal(safePanelLink('//evil.test/panel/'), '/panel/gelen/');
  assert.equal(safePanelLink('javascript:alert(1)'), '/panel/gelen/');
  assert.equal(safePanelLink(null), '/panel/gelen/');
});
