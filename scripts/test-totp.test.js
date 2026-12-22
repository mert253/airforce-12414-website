import test from 'node:test';
import assert from 'node:assert/strict';
import { totp } from './test-totp.mjs';

test('totp matches the RFC 6238 SHA-1 vectors (last six digits)', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(totp(secret, 59_000), '287082');
  assert.equal(totp(secret, 1_111_111_109_000), '081804');
  assert.equal(totp(secret, 20_000_000_000_000), '353130');
});
