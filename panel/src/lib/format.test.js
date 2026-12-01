import test from 'node:test';
import assert from 'node:assert/strict';
import { formatIstanbul } from './format.js';

test('formatIstanbul uses Istanbul time and a dot separator', () => {
  assert.equal(formatIstanbul('2026-12-02T13:30:00Z', 'meeting'), 'Çarşamba 16.30');
  assert.equal(formatIstanbul('2027-03-19T06:00:00Z', 'datetime'), '19 Mart 2027 Cuma 09.00');
  assert.equal(formatIstanbul('2027-01-09T00:00:00Z', 'date'), '9 Ocak 2027');
});

test('formatIstanbul crosses the date line in Istanbul time', () => {
  assert.equal(formatIstanbul('2027-01-08T22:30:00Z', 'date'), '9 Ocak 2027');
  assert.equal(formatIstanbul('2027-01-08T22:05:00Z', 'meeting'), 'Cumartesi 01.05');
});
