import test from 'node:test';
import assert from 'node:assert/strict';
import { statusLabel } from './tasks.js';

test('statusLabel gives the Turkish word for every task status', () => {
  assert.equal(statusLabel('open'), 'Açık');
  assert.equal(statusLabel('in_progress'), 'Çalışılıyor');
  assert.equal(statusLabel('waiting'), 'Bekliyor');
  assert.equal(statusLabel('review'), 'Kontrolde');
  assert.equal(statusLabel('done'), 'Tamam');
  assert.equal(statusLabel('unknown'), 'unknown');
});
