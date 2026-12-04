import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activeAnnouncements, ablative, blockedCount, changedMeetingIds, evidenceLabel, homeSections, istanbulDate,
  myTaskCards, nextMeeting, safeHttpsUrl, waitingText,
} from './today.js';

const task = (over) => ({ id: 't', owner_id: 'm', status: 'open', due_date: null, ...over });

test('istanbulDate is re-exported for the Bugün screen', () => {
  assert.equal(istanbulDate('2027-01-12T21:00:00Z'), '2027-01-13');
});

test('due today in Istanbul is not overdue at 23:59 local', () => {
  const [card] = myTaskCards([task({ due_date: '2027-01-12' })], 'm', new Date('2027-01-12T20:59:00Z'));
  assert.equal(card.overdue, false);
  assert.equal(card.dueLabel, 'Bugün');
});

test('a day later it is overdue by one day', () => {
  const [card] = myTaskCards([task({ due_date: '2027-01-12' })], 'm', new Date('2027-01-13T10:00:00Z'));
  assert.equal(card.overdue, true);
  assert.equal(card.dueLabel, 'Gecikti · 1 gün');
});

test('due labels: tomorrow, a later day, two days overdue and no date', () => {
  const now = new Date('2027-01-12T09:00:00Z');
  const cards = myTaskCards([
    task({ id: 'a', due_date: '2027-01-13' }),
    task({ id: 'b', due_date: '2027-01-20' }),
    task({ id: 'c', due_date: '2027-01-10' }),
    task({ id: 'd', due_date: null }),
  ], 'm', now);
  const label = (id) => cards.find((card) => card.id === id).dueLabel;
  assert.equal(label('a'), 'Yarın');
  assert.equal(label('b'), '20 Ocak');
  assert.equal(label('c'), 'Gecikti · 2 gün');
  assert.equal(label('d'), '');
});

test('myTaskCards keeps own and helped open tasks, overdue first, then by date, undated last', () => {
  const now = new Date('2027-01-12T09:00:00Z');
  const cards = myTaskCards([
    task({ id: 'late-date', due_date: '2027-02-01' }),
    task({ id: 'undated' }),
    task({ id: 'overdue-new', due_date: '2027-01-11' }),
    task({ id: 'overdue-old', due_date: '2027-01-05' }),
    task({ id: 'soon', due_date: '2027-01-14' }),
    task({ id: 'helped', owner_id: 'other', helper_ids: ['m'], due_date: '2027-01-30' }),
    task({ id: 'finished', status: 'done', due_date: '2027-01-01' }),
    task({ id: 'not-mine', owner_id: 'other', helper_ids: [] }),
  ], 'm', now);
  assert.deepEqual(cards.map((card) => card.id),
    ['overdue-old', 'overdue-new', 'soon', 'helped', 'late-date', 'undated']);
});

test('a finished task is never listed, so never overdue', () => {
  assert.deepEqual(myTaskCards([task({ status: 'done', due_date: '2020-01-01' })], 'm', new Date('2027-01-12T09:00:00Z')), []);
});

test('nextMeeting skips cancelled and finished meetings', () => {
  const now = new Date('2027-01-12T10:00:00Z');
  const meetings = [
    { id: 'finished', starts_at: '2027-01-12T07:00:00Z', ends_at: '2027-01-12T09:00:00Z', cancelled_at: null },
    { id: 'cancelled', starts_at: '2027-01-12T12:00:00Z', ends_at: '2027-01-12T13:00:00Z', cancelled_at: '2027-01-11T10:00:00Z' },
    { id: 'later', starts_at: '2027-01-14T12:00:00Z', ends_at: '2027-01-14T13:00:00Z', cancelled_at: null },
    { id: 'running', starts_at: '2027-01-12T09:30:00Z', ends_at: '2027-01-12T11:00:00Z', cancelled_at: null },
    { id: 'tomorrow', starts_at: '2027-01-13T09:00:00Z', ends_at: '2027-01-13T10:00:00Z', cancelled_at: null },
  ];
  assert.equal(nextMeeting(meetings, now).id, 'running');
  assert.equal(nextMeeting(meetings.slice(0, 2), now), null);
  assert.equal(nextMeeting([], now), null);
});

test('activeAnnouncements drops expired and pins critical first', () => {
  const now = new Date('2027-01-12T10:00:00Z');
  const base = { starts_at: '2027-01-01T00:00:00Z', ends_at: '2027-02-01T00:00:00Z', importance: 'normal', pinned: false };
  const list = activeAnnouncements([
    { ...base, id: 'normal' },
    { ...base, id: 'pinned', pinned: true },
    { ...base, id: 'critical', importance: 'critical' },
    { ...base, id: 'both', importance: 'critical', pinned: true },
    { ...base, id: 'expired', ends_at: '2027-01-12T10:00:00Z' },
    { ...base, id: 'scheduled', starts_at: '2027-01-13T00:00:00Z' },
  ], now);
  assert.deepEqual(list.map((item) => item.id), ['both', 'critical', 'pinned', 'normal']);
});

const member = { grants: [], subteams: [{ slug: 'elektrik', isLead: false }] };

test('member without tasks sees team resources instead', () => {
  assert.deepEqual(homeSections(member, { taskCount: 0 }), ['meeting', 'team_resources', 'announcements']);
  assert.deepEqual(homeSections(member, { taskCount: 2 }), ['meeting', 'my_tasks', 'announcements']);
});

test('pm sees cross-team waiting first after the meeting', () => {
  assert.deepEqual(homeSections({ grants: ['pm'], subteams: [] }, { taskCount: 1 }),
    ['meeting', 'cross_team', 'my_tasks', 'announcements']);
});

test('a lead sees team waiting and a publisher the review queue', () => {
  const lead = { grants: [], subteams: [{ slug: 'mekanik', isLead: true }] };
  assert.deepEqual(homeSections(lead, { taskCount: 1 }), ['meeting', 'team_waiting', 'my_tasks', 'announcements']);
  assert.deepEqual(homeSections({ grants: ['publisher'], subteams: [] }, { taskCount: 1 }),
    ['meeting', 'review_queue', 'my_tasks', 'announcements']);
  assert.deepEqual(homeSections({ grants: ['publisher', 'pm'], subteams: [lead.subteams[0]] }, { taskCount: 0 }),
    ['meeting', 'review_queue', 'cross_team', 'team_waiting', 'team_resources', 'announcements']);
});

test('ablative adds the Turkish "-den/-dan" ending', () => {
  assert.equal(ablative('Mekanik'), 'Mekanikten');
  assert.equal(ablative('Elektrik'), 'Elektrikten');
  assert.equal(ablative('Yazılım'), 'Yazılımdan');
  assert.equal(ablative('Proje yönetimi'), 'Proje yönetiminden');
});

test('waitingText names the subteam a waiting task waits on', () => {
  const names = { mekanik: 'Mekanik', 'proje-yonetimi': 'Proje yönetimi' };
  assert.equal(waitingText(task({ status: 'waiting', waiting_on_subteam: 'mekanik' }), names), 'Mekanikten yanıt bekliyor');
  assert.equal(waitingText(task({ status: 'waiting' }), names), 'Başka bir işi bekliyor');
  assert.equal(waitingText(task({ status: 'open', waiting_on_subteam: 'mekanik' }), names), '');
});

test('evidenceLabel names the kind of link and safeHttpsUrl refuses anything but https', () => {
  assert.equal(evidenceLabel('https://cad.onshape.com/documents/1'), "CAD'i aç");
  assert.equal(evidenceLabel('https://github.com/x/y'), "GitHub'ı aç");
  assert.equal(evidenceLabel('https://drive.google.com/file/d/1'), "Drive'ı aç");
  assert.equal(evidenceLabel('https://example.test/x'), 'Kanıtı aç');
  assert.equal(safeHttpsUrl('https://example.test/x'), 'https://example.test/x');
  assert.equal(safeHttpsUrl('https://example.test:443/ekip'), 'https://example.test/ekip');
  assert.equal(safeHttpsUrl('https://team:sample@example.test/ekip'), null);
  assert.equal(safeHttpsUrl('javascript:alert(1)'), null);
  assert.equal(safeHttpsUrl('http://example.test'), null);
  assert.equal(safeHttpsUrl(null), null);
});

test('blockedCount counts the work that holds another subteam up', () => {
  assert.equal(blockedCount([
    { task_id: 'a', blocking_task_id: 'x' },
    { task_id: 'b', blocking_task_id: 'x' },
    { task_id: 'c', blocking_task_id: 'y' },
    { task_id: 'd', blocking_task_id: null },
    { task_id: 'd', blocking_task_id: null },
  ]), 3);
  assert.equal(blockedCount([]), 0);
});

test('changedMeetingIds matches unread "meeting.changed" notices to meetings by title and time', () => {
  const meetings = [
    { id: 'a', title: 'Haftalık', starts_at: '2027-01-13T13:30:00Z' },
    { id: 'b', title: 'Haftalık', starts_at: '2027-01-14T13:30:00Z' },
    { id: 'c', title: 'Tasarım', starts_at: '2027-01-13T13:30:00Z' },
  ];
  const notes = [
    { kind: 'meeting.changed', read_at: null, title: 'Toplantı değişti: Haftalık · Çarşamba 16.30' },
    { kind: 'meeting.changed', read_at: '2027-01-12T00:00:00Z', title: 'Toplantı değişti: Tasarım · Çarşamba 16.30' },
    { kind: 'task.assigned', read_at: null, title: 'Size bir görev atandı: Haftalık' },
  ];
  assert.deepEqual([...changedMeetingIds(meetings, notes)], ['a']);
});

test('changedMeetingIds prefers the notice link, so a renamed meeting still shows as changed', () => {
  const meetings = [
    { id: 'm-1', title: 'Yeni ad', starts_at: '2027-01-13T13:30:00Z' },
    { id: 'm-2', title: 'Haftalık', starts_at: '2027-01-13T13:30:00Z' },
  ];
  const notes = [
    { kind: 'meeting.changed', read_at: null, title: 'Toplantı değişti: Eski ad · Çarşamba 16.30', link: '/panel/takvim/m-1/' },
    { kind: 'meeting.changed', read_at: '2027-01-12T00:00:00Z', title: 'x', link: '/panel/takvim/m-2/' },
  ];
  assert.deepEqual([...changedMeetingIds(meetings, notes)], ['m-1']);
});

test('a lead whose note is missing gets the card right after the meeting', () => {
  const lead = { grants: [], subteams: [{ slug: 'mekanik', isLead: true }] };
  assert.deepEqual(homeSections(lead, { taskCount: 1, noteMissing: true }),
    ['meeting', 'note_missing', 'team_waiting', 'my_tasks', 'announcements']);
  assert.deepEqual(homeSections(lead, { taskCount: 1, noteMissing: false }),
    ['meeting', 'team_waiting', 'my_tasks', 'announcements']);
});
