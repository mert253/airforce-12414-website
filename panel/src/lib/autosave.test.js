import test from 'node:test';
import assert from 'node:assert/strict';
import { createAutosave } from './autosave.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('autosave merges patches, saves once after delay', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  const autosave = createAutosave({ lockVersion: 3, save: async (patch, lockVersion) => { calls.push({ patch, lockVersion }); return { lockVersion: lockVersion + 1 }; } });
  autosave.schedule({ title: 'Başlık' });
  autosave.schedule({ summary: 'Özet' });
  t.mock.timers.tick(1499);
  assert.equal(calls.length, 0);
  t.mock.timers.tick(1);
  await tick();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { patch: { title: 'Başlık', summary: 'Özet' }, lockVersion: 3 });
  assert.equal(autosave.state, 'saved');
  assert.equal(autosave.lockVersion, 4);
});

test('autosave stops and reports conflict', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const seen = [];
  const autosave = createAutosave({ lockVersion: 1, save: async () => { calls += 1; return { conflict: true }; } });
  autosave.subscribe((state) => seen.push(state));
  autosave.schedule({ title: 'a' });
  t.mock.timers.tick(1500);
  await tick();
  assert.equal(autosave.state, 'conflict');
  assert.deepEqual(autosave.pending, { title: 'a' }, 'the unsaved text is kept locally');
  autosave.schedule({ title: 'ab' });
  t.mock.timers.tick(5000);
  await autosave.flush();
  assert.equal(calls, 1);
  assert.deepEqual(autosave.pending, { title: 'ab' });
  assert.ok(seen.includes('saving') && seen.at(-1) === 'conflict');
});

test('flush saves pending changes at once and waits for the save', async () => {
  const calls = [];
  const autosave = createAutosave({ lockVersion: 1, delayMs: 60_000, save: async (patch, lockVersion) => { calls.push(patch); return { lockVersion: lockVersion + 1 }; } });
  autosave.schedule({ title: 'x' });
  await autosave.flush();
  assert.deepEqual(calls, [{ title: 'x' }]);
  assert.equal(autosave.state, 'saved');
  await autosave.flush();
  assert.equal(calls.length, 1, 'nothing pending, nothing saved');
});

test('changes made during a save go out in the next save with the new lock version', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  let release;
  const autosave = createAutosave({ lockVersion: 1, save: (patch, lockVersion) => {
    calls.push({ patch, lockVersion });
    return new Promise((resolve) => { release = () => resolve({ lockVersion: lockVersion + 1 }); });
  } });
  autosave.schedule({ title: 'a' });
  t.mock.timers.tick(1500);
  await tick();
  autosave.schedule({ summary: 'b' });
  release();
  await tick();
  t.mock.timers.tick(1500);
  await tick();
  assert.deepEqual(calls, [{ patch: { title: 'a' }, lockVersion: 1 }, { patch: { summary: 'b' }, lockVersion: 2 }]);
});

test('a failed save keeps the text and reports error; the next change retries', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let fail = true;
  const calls = [];
  const autosave = createAutosave({ lockVersion: 1, save: async (patch, lockVersion) => {
    calls.push(patch);
    if (fail) throw new Error('offline');
    return { lockVersion: lockVersion + 1 };
  } });
  autosave.schedule({ title: 'a' });
  t.mock.timers.tick(1500);
  await tick();
  assert.equal(autosave.state, 'error');
  assert.deepEqual(autosave.pending, { title: 'a' });
  fail = false;
  autosave.schedule({ summary: 'b' });
  t.mock.timers.tick(1500);
  await tick();
  assert.deepEqual(calls.at(-1), { title: 'a', summary: 'b' });
  assert.equal(autosave.state, 'saved');
});
