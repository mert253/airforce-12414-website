import test from 'node:test';
import assert from 'node:assert/strict';
import { POST } from './accept-invite.js';
import { hashInviteToken } from '../lib/invite-token.js';
import { HttpError } from '../lib/http.js';

const TOKEN = 'A'.repeat(43);
const EMAIL = 'davetli@example.test';
const USER = '3f8b2c4e-1a2b-4c3d-8e9f-0123456789ab';

function request(body) {
  return new Request('http://localhost/api/panel/accept-invite', { method: 'POST', body: JSON.stringify(body) });
}

// A fake admin client: the invitation row, find_auth_user_id answers in order, createUser's answer.
function fakeAdmin({ found = [null], create, acceptError = null }) {
  const calls = { rpc: [], createUser: 0, updateUserById: 0 };
  const lookups = [...found];
  const invite = { id: 'i1', email: EMAIL, expires_at: new Date(Date.now() + 86_400_000).toISOString(), used_at: null, revoked_at: null };
  const client = {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: invite, error: null }) }) }) }),
    rpc: async (name, args) => {
      calls.rpc.push([name, args]);
      if (name === 'find_auth_user_id') return { data: lookups.shift() ?? null, error: null };
      if (name === 'accept_invitation') return { data: null, error: acceptError };
      throw new Error(`unexpected rpc ${name}`);
    },
    auth: { admin: {
      createUser: async () => { calls.createUser += 1; return create; },
      updateUserById: async () => { calls.updateUserById += 1; return { data: { user: { id: USER } }, error: null }; },
    } },
  };
  return { client, calls };
}

test('a concurrent first accept (email_exists) looks the user up again and reaches invite_used', async () => {
  const { client, calls } = fakeAdmin({
    found: [null, USER],
    create: { data: { user: null }, error: { code: 'email_exists', status: 422, message: 'A user with this email address has already been registered' } },
    acceptError: { code: 'P0001', message: 'invite_used' },
  });
  await assert.rejects(POST(request({ token: TOKEN, email: EMAIL, password: 'uzun-bir-sifre-1' }), {}, { admin: client }),
    (error) => error instanceof HttpError && error.status === 400 && error.code === 'invite_used');
  assert.equal(calls.createUser, 1);
  assert.deepEqual(calls.rpc.map(([name]) => name), ['find_auth_user_id', 'find_auth_user_id', 'accept_invitation']);
  assert.deepEqual(calls.rpc[2][1], { p_hash: await hashInviteToken(TOKEN), p_email: EMAIL, p_user: USER });
});

test('email_exists without a user found on the second lookup is still an error', async () => {
  const { client } = fakeAdmin({
    found: [null, null],
    create: { data: { user: null }, error: { code: 'email_exists', status: 422, message: 'exists' } },
  });
  await assert.rejects(POST(request({ token: TOKEN, email: EMAIL, password: 'uzun-bir-sifre-1' }), {}, { admin: client }),
    (error) => !(error instanceof HttpError) && /email_exists/.test(error.message));
});

test('a new invitee gets an account and is accepted', async () => {
  const { client, calls } = fakeAdmin({ found: [null], create: { data: { user: { id: USER } }, error: null } });
  const response = await POST(request({ token: TOKEN, email: EMAIL, password: 'uzun-bir-sifre-1' }), {}, { admin: client });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { email: EMAIL });
  assert.equal(calls.rpc.at(-1)[1].p_user, USER);
});
