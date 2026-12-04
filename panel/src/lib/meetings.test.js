import test from 'node:test';
import assert from 'node:assert/strict';
import {
  groupByDay, rsvpSummary, attendanceDiff, upcomingWithin, istanbulInputToIso, isoToIstanbulInput,
  validateMeeting, canManageMeetings, canManageMeeting, manageableSubteams, attendanceCandidates, meetingTimeRange,
} from './meetings.js';

const now = new Date('2027-01-12T09:00:00Z'); // Tuesday 12 Jan, 12.00 Istanbul

test('groupByDay groups by the Istanbul date and names today and tomorrow', () => {
  const groups = groupByDay([
    { id: 'late', starts_at: '2027-01-12T20:30:00Z' }, // 23.30 Istanbul, still Tuesday
    { id: 'early', starts_at: '2027-01-12T10:00:00Z' },
    { id: 'next', starts_at: '2027-01-13T10:00:00Z' },
    { id: 'far', starts_at: '2027-01-15T10:00:00Z' },
  ], now);
  assert.deepEqual(groups.map((g) => [g.date, g.label]), [
    ['2027-01-12', 'Bugün'], ['2027-01-13', 'Yarın'], ['2027-01-15', 'Cuma 15 Ocak'],
  ]);
  assert.deepEqual(groups[0].items.map((m) => m.id), ['early', 'late']);
});

test('a meeting at 00.30 Istanbul belongs to the next day, not the UTC day', () => {
  const [group] = groupByDay([{ id: 'x', starts_at: '2027-01-12T21:30:00Z' }], now);
  assert.equal(group.date, '2027-01-13');
  assert.equal(group.label, 'Yarın');
});

test('meetingTimeRange uses Istanbul hours and names the end day only across midnight', () => {
  assert.equal(meetingTimeRange('2027-01-12T13:30:00Z', '2027-01-12T14:30:00Z'), '16.30–17.30');
  assert.equal(meetingTimeRange('2027-01-12T20:00:00Z', '2027-01-12T22:00:00Z'), '23.00 – 13 Ocak 01.00');
  assert.equal(meetingTimeRange('2027-01-12T13:30:00Z', null), '16.30');
  assert.equal(meetingTimeRange('2027-01-12T13:30:00Z', 'invalid'), '16.30');
});

test('upcomingWithin keeps the next 14 days and drops finished meetings', () => {
  const list = [
    { id: 'past', starts_at: '2027-01-12T06:00:00Z', ends_at: '2027-01-12T07:00:00Z' },
    { id: 'now', starts_at: '2027-01-12T08:00:00Z', ends_at: '2027-01-12T10:00:00Z' },
    { id: 'in13', starts_at: '2027-01-25T10:00:00Z', ends_at: '2027-01-25T11:00:00Z' },
    { id: 'in20', starts_at: '2027-02-01T10:00:00Z', ends_at: '2027-02-01T11:00:00Z' },
  ];
  assert.deepEqual(upcomingWithin(list, now, 14).map((m) => m.id), ['now', 'in13']);
});

test('rsvpSummary counts the three answers', () => {
  assert.deepEqual(rsvpSummary([
    { response: 'yes' }, { response: 'yes' }, { response: 'no' }, { response: 'maybe' }, { response: null },
  ]), { yes: 2, no: 1, maybe: 1 });
});

test('attendanceDiff: 8 said yes, 6 came', () => {
  const rsvps = Array.from({ length: 8 }, (_, i) => ({ member_id: `m${i}`, response: 'yes' }));
  rsvps.push({ member_id: 'n1', response: 'no' });
  const attendance = [0, 1, 2, 3, 4, 5].map((i) => ({ member_id: `m${i}`, attended: true }));
  attendance.push({ member_id: 'm6', attended: false }, { member_id: 'w1', attended: true });
  assert.deepEqual(attendanceDiff(rsvps, attendance), {
    said_yes_absent: ['m6', 'm7'],
    attended_without_rsvp: ['w1'],
  });
});

test('Istanbul form times convert to UTC and back', () => {
  assert.equal(istanbulInputToIso('2027-01-13', '00:30'), '2027-01-12T21:30:00.000Z');
  assert.deepEqual(isoToIstanbulInput('2027-01-12T21:30:00.000Z'), { date: '2027-01-13', time: '00:30' });
  assert.equal(istanbulInputToIso('', '10:00'), null);
});

test('validateMeeting needs a title, a place, times in order, and a lead needs a team', () => {
  const ok = { title: 'Haftalık', date: '2027-01-13', start: '16:30', end: '17:30', location: 'Atölye', subteams: ['mechanical'] };
  const lead = { grants: [], subteams: [{ slug: 'mechanical', isLead: true }] };
  assert.deepEqual(validateMeeting(ok, lead), {});
  assert.deepEqual(Object.keys(validateMeeting({ ...ok, title: '', location: '' }, lead)).sort(), ['location', 'title']);
  assert.ok(validateMeeting({ ...ok, end: '16:30' }, lead).end);
  assert.ok(validateMeeting({ ...ok, subteams: [] }, lead).subteams);
  assert.deepEqual(validateMeeting({ ...ok, subteams: [] }, { grants: ['pm'], subteams: [] }), {});
});

test('who may create meetings and for which teams', () => {
  const lead = { grants: [], subteams: [{ slug: 'mechanical', isLead: true }, { slug: 'electrical', isLead: false }] };
  const all = [{ slug: 'mechanical' }, { slug: 'electrical' }, { slug: 'software' }];
  assert.equal(canManageMeetings(lead), true);
  assert.equal(canManageMeetings({ grants: [], subteams: [{ slug: 'x', isLead: false }] }), false);
  assert.equal(canManageMeetings({ grants: ['admin'], subteams: [] }), true);
  assert.deepEqual(manageableSubteams(lead, all).map((s) => s.slug), ['mechanical']);
  assert.equal(manageableSubteams({ grants: ['pm'], subteams: [] }, all).length, 3);
});

test('canManageMeeting needs every invited subteam, or pm/admin', () => {
  const lead = { grants: [], subteams: [{ slug: 'mechanical', isLead: true }, { slug: 'electrical', isLead: false }] };
  assert.equal(canManageMeeting({ subteams: ['mechanical'] }, lead), true);
  assert.equal(canManageMeeting({ subteams: ['mechanical', 'electrical'] }, lead), false);
  assert.equal(canManageMeeting({ subteams: [] }, lead), false);
  assert.equal(canManageMeeting({ subteams: [] }, { grants: ['pm'], subteams: [] }), true);
});

test('attendanceCandidates lists invited members the viewer can manage', () => {
  const directory = [
    { id: 'a', display_name: 'Ada', subteams: [{ slug: 'mechanical', isLead: false }] },
    { id: 'b', display_name: 'Bora', subteams: [{ slug: 'electrical', isLead: false }] },
    { id: 'c', display_name: 'Can', subteams: [{ slug: 'mechanical', isLead: true }] },
  ];
  const lead = { id: 'c', grants: [], subteams: [{ slug: 'mechanical', isLead: true }] };
  const ids = (list) => list.map((m) => m.id);
  assert.deepEqual(ids(attendanceCandidates(directory, { subteams: ['mechanical'] }, lead)), ['a', 'c']);
  assert.deepEqual(ids(attendanceCandidates(directory, { subteams: [] }, lead)), ['a', 'c']);
  assert.deepEqual(ids(attendanceCandidates(directory, { subteams: [] }, { id: 'p', grants: ['pm'], subteams: [] })), ['a', 'b', 'c']);
});
