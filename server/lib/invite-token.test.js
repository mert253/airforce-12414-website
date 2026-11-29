import test from 'node:test';
import assert from 'node:assert/strict';
import { createInviteToken, hashInviteToken, inviteProblem } from './invite-token.js';

test('createInviteToken yields 43-char base64url token and matching sha256 hash', async () => {
  const { token, hash } = await createInviteToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(hash, await hashInviteToken(token));
  assert.match(hash, /^[0-9a-f]{64}$/);
});

test('createInviteToken returns a different token every call', async () => {
  const seen = new Set();
  for (let i = 0; i < 20; i += 1) seen.add((await createInviteToken()).token);
  assert.equal(seen.size, 20);
});

test('hashInviteToken is the sha256 hex of the token', async () => {
  assert.equal(await hashInviteToken('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('inviteProblem orders revoked > used > expired', () => {
  const now = new Date('2026-12-05T10:00:00Z');
  assert.equal(inviteProblem(null, now), 'not_found');
  assert.equal(inviteProblem({ expires_at: '2026-12-05T09:59:59Z' }, now), 'expired');
  assert.equal(inviteProblem({ expires_at: '2026-12-12T00:00:00Z', used_at: '2026-12-04T00:00:00Z' }, now), 'used');
  assert.equal(inviteProblem({ expires_at: '2026-12-12T00:00:00Z', used_at: '2026-12-04T00:00:00Z', revoked_at: '2026-12-04T00:00:00Z' }, now), 'revoked');
  assert.equal(inviteProblem({ expires_at: '2026-12-12T00:00:00Z' }, now), null);
});

test('inviteProblem treats the expiry instant itself as expired', () => {
  const now = new Date('2026-12-05T10:00:00Z');
  assert.equal(inviteProblem({ expires_at: '2026-12-05T10:00:00Z' }, now), 'expired');
  assert.equal(inviteProblem({ expires_at: 'not a date' }, now), 'expired');
});
