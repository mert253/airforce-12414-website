import test from 'node:test';
import assert from 'node:assert/strict';
import { staleResources } from './today.js';

test('staleResources flags a resource checked more than 90 days ago, not exactly 90', () => {
  const now = new Date('2027-01-13T10:00:00Z');
  const list = [
    { id: 'fresh', last_checked_at: '2026-10-15' }, // 90 days
    { id: 'old', last_checked_at: '2026-10-14' }, // 91 days
    { id: 'never', last_checked_at: null },
  ];
  assert.deepEqual(staleResources(list, now).map((r) => r.id), ['old', 'never']);
  assert.deepEqual(staleResources(list, now, 30).map((r) => r.id), ['fresh', 'old', 'never']);
});
