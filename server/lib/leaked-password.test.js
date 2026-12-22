import test from 'node:test';
import assert from 'node:assert/strict';
import { isLeaked, refuseLeaked } from './leaked-password.js';

// SHA-1('password') = 5BAA6 1E4C9B93F3F0682250B6CF8331B7EE68FD8
const SUFFIX = '1E4C9B93F3F0682250B6CF8331B7EE68FD8';
const answer = (body, status = 200) => async () => new Response(body, { status });

test('a listed password is refused and only the hash prefix is sent', async () => {
  let asked;
  assert.equal(await isLeaked('password', async (url) => { asked = url; return new Response(`AAA:1\r\n${SUFFIX}:42\r\n`); }), true);
  assert.equal(asked, 'https://api.pwnedpasswords.com/range/5BAA6');
  await assert.rejects(refuseLeaked('password', answer(`${SUFFIX}:42`)), { status: 400, code: 'password_leaked' });
});

test('an unlisted password, a padding row and an unreachable service pass', async () => {
  assert.equal(await isLeaked('password', answer('AAA:1')), false);
  assert.equal(await isLeaked('password', answer(`${SUFFIX}:0`)), false);
  assert.equal(await isLeaked('password', answer('', 503)), false);
  assert.equal(await isLeaked('password', async () => { throw new Error('offline'); }), false);
});
