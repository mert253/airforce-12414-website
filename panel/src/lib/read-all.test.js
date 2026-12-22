import test from 'node:test';
import assert from 'node:assert/strict';
import { readAll } from './read-all.js';

const rows = Array.from({ length: 5 }, (_, id) => ({ id }));

test('readAll joins the pages and stops at a short one', async () => {
  const asked = [];
  const result = await readAll(async (from, to) => { asked.push([from, to]); return { data: rows.slice(from, to + 1), error: null }; }, 2);
  assert.deepEqual(result, { data: rows, error: null });
  assert.deepEqual(asked, [[0, 1], [2, 3], [4, 5]]);
});

test('readAll reports a failed page instead of a partial list', async () => {
  const error = { message: 'x' };
  assert.deepEqual(await readAll(async (from) => (from ? { data: null, error } : { data: rows.slice(0, 2), error: null }), 2), { data: null, error });
});
