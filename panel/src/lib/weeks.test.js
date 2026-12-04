import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, canEditExcerpt, fridayCue, isFriday, missingNotes, recentWeeks, weekLabel, weekStart, writableSubteams,
} from './weeks.js';

test('weekStart for Sunday 23:30 Istanbul is the previous Monday', () => {
  assert.equal(weekStart(new Date('2027-01-17T20:30:00Z')), '2027-01-11');
});

test('weekStart for Monday 00:10 Istanbul is that Monday', () => {
  assert.equal(weekStart(new Date('2027-01-17T21:10:00Z')), '2027-01-18');
});

test('weekStart for a Wednesday, a Monday noon and Sunday noon', () => {
  assert.equal(weekStart(new Date('2027-01-13T09:00:00Z')), '2027-01-11');
  assert.equal(weekStart(new Date('2027-01-11T09:00:00Z')), '2027-01-11');
  assert.equal(weekStart(new Date('2027-01-17T09:00:00Z')), '2027-01-11');
});

test('weekStart crosses a month and a year boundary', () => {
  assert.equal(weekStart(new Date('2027-03-02T09:00:00Z')), '2027-03-01');
  assert.equal(weekStart(new Date('2027-01-01T09:00:00Z')), '2026-12-28');
});

test('addDays moves whole calendar days', () => {
  assert.equal(addDays('2027-01-11', 7), '2027-01-18');
  assert.equal(addDays('2027-01-04', -7), '2026-12-28');
});

test('isFriday uses the Istanbul date: Friday 23:30 yes, Saturday 00:10 no', () => {
  assert.equal(isFriday(new Date('2027-01-15T20:30:00Z')), true);
  assert.equal(isFriday(new Date('2027-01-15T21:10:00Z')), false);
  assert.equal(isFriday(new Date('2027-01-14T21:10:00Z')), true);
  assert.equal(isFriday(new Date('2027-01-13T12:00:00Z')), false);
});

test('missingNotes lists subteams without a note this week', () => {
  const notes = [
    { subteam: 'mekanik', week_start: '2027-01-11' },
    { subteam: 'yazilim', week_start: '2027-01-04' },
  ];
  assert.deepEqual(missingNotes(['mekanik', 'yazilim', 'elektrik'], notes, '2027-01-11'), ['yazilim', 'elektrik']);
  assert.deepEqual(missingNotes(['mekanik'], notes, '2027-01-11'), []);
  assert.deepEqual(missingNotes([], notes, '2027-01-11'), []);
});

test('recentWeeks lists this week and the three before it, newest first', () => {
  assert.deepEqual(recentWeeks(new Date('2027-01-13T09:00:00Z')), ['2027-01-11', '2027-01-04', '2026-12-28', '2026-12-21']);
  assert.deepEqual(recentWeeks(new Date('2027-01-13T09:00:00Z'), 2), ['2027-01-11', '2027-01-04']);
});

test('weekLabel names the Monday to Sunday range', () => {
  assert.equal(weekLabel('2027-01-11'), '11–17 Ocak');
  assert.equal(weekLabel('2026-12-28'), '28 Aralık – 3 Ocak');
});

test('writableSubteams are the member\'s own subteams; the excerpt belongs to the lead, pm and admin', () => {
  const profile = { grants: [], subteams: [{ slug: 'mekanik', isLead: true }, { slug: 'yazilim', isLead: false }] };
  assert.deepEqual(writableSubteams(profile), ['mekanik', 'yazilim']);
  assert.equal(canEditExcerpt(profile, 'mekanik'), true);
  assert.equal(canEditExcerpt(profile, 'yazilim'), false);
  assert.equal(canEditExcerpt({ grants: ['pm'], subteams: [{ slug: 'yazilim', isLead: false }] }, 'yazilim'), true);
  assert.equal(canEditExcerpt({ grants: ['admin'], subteams: [{ slug: 'yazilim', isLead: false }] }, 'yazilim'), true);
  assert.deepEqual(writableSubteams({ grants: ['pm'], subteams: [] }), []);
});

test('fridayCue: a lead is reminded on Friday only, per subteam they lead without a note', () => {
  const lead = { grants: [], subteams: [{ slug: 'mekanik', isLead: true }, { slug: 'yazilim', isLead: true }, { slug: 'elektrik', isLead: false }] };
  const notes = [{ subteam: 'mekanik', week_start: '2027-01-11' }];
  const friday = new Date('2027-01-15T09:00:00Z');
  assert.deepEqual(fridayCue(lead, notes, friday), ['yazilim']);
  assert.deepEqual(fridayCue(lead, notes, new Date('2027-01-14T09:00:00Z')), []);
  assert.deepEqual(fridayCue({ grants: [], subteams: [{ slug: 'mekanik', isLead: false }] }, [], friday), []);
  assert.deepEqual(fridayCue(lead, [{ subteam: 'yazilim', week_start: '2027-01-04' }], friday), ['mekanik', 'yazilim']);
});
