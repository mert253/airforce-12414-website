import test from 'node:test';
import assert from 'node:assert/strict';
import { dayMonth, daysBetween, formatIstanbul, istanbulDate } from './format.js';

test('formatIstanbul long gives a human date with the weekday', () => {
  assert.equal(formatIstanbul('2026-12-03T09:00:00Z', 'long'), '3 Aralık 2026, Perşembe');
});

test('formatIstanbul uses Istanbul time and a dot separator', () => {
  assert.equal(formatIstanbul('2026-12-02T13:30:00Z', 'meeting'), 'Çarşamba 16.30');
  assert.equal(formatIstanbul('2027-03-19T06:00:00Z', 'datetime'), '19 Mart 2027 Cuma 09.00');
  assert.equal(formatIstanbul('2027-01-09T00:00:00Z', 'date'), '9 Ocak 2027');
});

test('formatIstanbul crosses the date line in Istanbul time', () => {
  assert.equal(formatIstanbul('2027-01-08T22:30:00Z', 'date'), '9 Ocak 2027');
  assert.equal(formatIstanbul('2027-01-08T22:05:00Z', 'meeting'), 'Cumartesi 01.05');
});

test('istanbulDate gives the Istanbul calendar date for a Date or an ISO string', () => {
  assert.equal(istanbulDate('2027-01-12T20:59:00Z'), '2027-01-12');
  assert.equal(istanbulDate('2027-01-12T21:00:00Z'), '2027-01-13');
  assert.equal(istanbulDate(new Date('2027-01-08T22:30:00Z')), '2027-01-09');
  assert.throws(() => istanbulDate('nope'), RangeError);
});

test('daysBetween counts calendar days and dayMonth names the day in Turkish', () => {
  assert.equal(daysBetween('2027-01-12', '2027-01-13'), 1);
  assert.equal(daysBetween('2027-01-13', '2027-01-12'), -1);
  assert.equal(daysBetween('2027-02-28', '2027-03-01'), 1);
  assert.equal(dayMonth('2027-01-12'), '12 Ocak');
  assert.equal(dayMonth('2027-12-03'), '3 Aralık');
});
