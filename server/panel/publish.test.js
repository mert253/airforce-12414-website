import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePublishInput } from './publish.js';
import { parseIds } from './publish-status.js';
import { HttpError } from '../lib/http.js';

const KEY = '0f8b2c4e-1a2b-4c3d-8e9f-0123456789ab';
const ARTICLE = '1f8b2c4e-1a2b-4c3d-8e9f-0123456789ab';
const VERSION = '2f8b2c4e-1a2b-4c3d-8e9f-0123456789ab';

const badRequest = (fn) => assert.throws(fn, (error) => error instanceof HttpError && error.status === 400 && error.code === 'bad_request');

test('parsePublishInput accepts a publish and a withdraw', () => {
  assert.deepEqual(parsePublishInput({ idempotencyKey: KEY, kind: 'publish', articleId: ARTICLE, lang: 'tr', versionId: VERSION }),
    { idempotencyKey: KEY, kind: 'publish', articleId: ARTICLE, lang: 'tr', versionId: VERSION });
  assert.deepEqual(parsePublishInput({ idempotencyKey: KEY.toUpperCase(), kind: 'withdraw', articleId: ARTICLE, lang: 'en', versionId: VERSION }),
    { idempotencyKey: KEY, kind: 'withdraw', articleId: ARTICLE, lang: 'en', versionId: null });
});

test('parsePublishInput refuses malformed bodies', () => {
  const ok = { idempotencyKey: KEY, kind: 'publish', articleId: ARTICLE, lang: 'tr', versionId: VERSION };
  badRequest(() => parsePublishInput({ ...ok, idempotencyKey: 'x' }));
  badRequest(() => parsePublishInput({ ...ok, idempotencyKey: undefined }));
  badRequest(() => parsePublishInput({ ...ok, kind: 'delete' }));
  badRequest(() => parsePublishInput({ ...ok, articleId: 42 }));
  badRequest(() => parsePublishInput({ ...ok, lang: 'de' }));
  badRequest(() => parsePublishInput({ ...ok, versionId: undefined }));
  badRequest(() => parsePublishInput(null));
});

test('parseIds accepts up to 20 positive integers', () => {
  assert.deepEqual(parseIds('1,2,2,30'), [1, 2, 30]);
  assert.equal(parseIds(Array.from({ length: 20 }, (_, i) => i + 1).join(',')).length, 20);
});

test('parseIds refuses anything else', () => {
  for (const raw of [null, '', '0', '-1', 'a', '1,,2', '1.5', ' 1', '1,', Array.from({ length: 21 }, (_, i) => i + 1).join(',')]) {
    badRequest(() => parseIds(raw));
  }
});
