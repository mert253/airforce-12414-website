// Member management against a local Supabase stack (`supabase start`; CI's db job): adding a
// member with a first password, setting passwords, status and grants. Skipped unless
// SUPABASE_URL points at 127.0.0.1. Calls the router directly with Web Request objects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { handleApiRequest } from '../router.js';
import { SEED_ADMIN_TOTP, totp } from '../../scripts/test-totp.mjs';

const local = /^http:\/\/127\.0\.0\.1[:/]/.test(process.env.SUPABASE_URL || '');
const skip = local ? false : 'needs a local Supabase stack (SUPABASE_URL=http://127.0.0.1:…)';
// CI's db job exports the local stack; skipping there would be a silent pass.
test('CI runs these tests against the local stack', { skip: process.env.PANEL_DB_CI ? false : 'only in the CI db job' }, () => {
  assert.ok(local, 'SUPABASE_URL must point at the local stack in the db job');
});

const env = {
  SUPABASE_URL: process.env.SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
  PUBLIC_SITE_URL: 'http://127.0.0.1:4173',
};
const SEED_PASSWORD = 'panel-dev-sifre';
const ADMIN_ID = '00000000-0000-4000-8000-000000000001';
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

const service = () => createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, options);

async function signIn(email, password) {
  const client = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, options);
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  return error ? null : data.session.access_token;
}

// The admin's session after the second step.
async function signInAdmin() {
  const client = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, options);
  const signedIn = await client.auth.signInWithPassword({ email: 'admin@example.test', password: SEED_PASSWORD });
  if (signedIn.error) return null;
  const { data: factors } = await client.auth.mfa.listFactors();
  const { data, error } = await client.auth.mfa.challengeAndVerify({ factorId: factors.totp[0].id, code: totp(SEED_ADMIN_TOTP) });
  return error ? null : data.access_token;
}

async function call(method, path, { jwt, body } = {}) {
  const headers = {};
  if (jwt) headers.authorization = `Bearer ${jwt}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await handleApiRequest(new Request(`http://127.0.0.1:4173${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  }), env);
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

const unique = () => `uye-${crypto.randomUUID().slice(0, 8)}@example.test`;
const state = {};

async function addMember(email, extra = {}) {
  return call('POST', '/api/panel/members', {
    jwt: state.admin,
    body: {
      email, displayName: 'Deneme Üye', password: 'ilk-sifre-12345',
      subteams: [{ slug: 'mekanik', isLead: true }], grants: ['author'], ...extra,
    },
  });
}

test('seed users sign in', { skip }, async () => {
  state.admin = await signInAdmin();
  state.author = await signIn('yazar@example.test', SEED_PASSWORD);
  assert.ok(state.admin, 'admin signs in');
  assert.ok(state.author, 'author signs in');
});

test('adding members and setting passwords need a session and the admin grant', { skip }, async () => {
  const body = { email: unique(), displayName: 'X', password: 'uzun-bir-sifre-1', subteams: [], grants: [] };
  assert.equal((await call('POST', '/api/panel/members', { body })).status, 401);
  const forbidden = await call('POST', '/api/panel/members', { jwt: state.author, body });
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.body.error.code, 'forbidden');
  assert.equal((await call('GET', '/api/panel/members', { jwt: state.author })).status, 403);
  const password = await call('POST', '/api/panel/member-password', {
    jwt: state.author, body: { memberId: ADMIN_ID, password: 'uzun-bir-sifre-1' },
  });
  assert.equal(password.status, 403);
});

test('an admin session without the second step is refused by the API and by the database', { skip }, async () => {
  const jwt = await signIn('admin@example.test', SEED_PASSWORD);
  const response = await call('GET', '/api/panel/members', { jwt });
  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, 'mfa_required');
  const direct = (token) => createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    ...options, global: { headers: { Authorization: `Bearer ${token}` } },
  });
  assert.deepEqual((await direct(jwt).from('members').select('id')).data, []);
  assert.equal((await direct(jwt).rpc('mfa_required')).data, true);
  assert.ok((await direct(state.admin).from('members').select('id')).data.length > 1);
});

test('a short password → password_too_short; nothing is created', { skip }, async () => {
  const email = unique();
  const short = await addMember(email, { password: 'kisa' });
  assert.equal(short.status, 400);
  assert.equal(short.body.error.code, 'password_too_short');
  assert.equal(short.body.error.message, 'Şifre en az 10 karakter olmalı.');
  const { data } = await service().from('invitations').select('id').eq('email', email);
  assert.deepEqual(data, []);
});

test('admin adds a member who signs in at once with subteams and grants', { skip }, async () => {
  state.email = unique();
  state.password = 'ilk-sifre-12345';
  const created = await addMember(` ${state.email.toUpperCase()} `);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.email, state.email);
  assert.equal(created.body.displayName, 'Deneme Üye');
  assert.equal(created.body.status, 'active');
  assert.deepEqual(created.body.subteams, [{ slug: 'mekanik', isLead: true }]);
  assert.deepEqual(created.body.grants, ['author']);
  state.memberId = created.body.id;

  state.member = await signIn(state.email, state.password);
  assert.ok(state.member, 'new member signs in with the admin-chosen password');

  const { data: audit } = await service().from('audit_log').select('action, details, actor')
    .in('action', ['member.create', 'invite.accept']).contains('details', { email: state.email });
  assert.deepEqual(audit.map((row) => row.action).sort(), ['invite.accept', 'member.create']);
  assert.ok(!JSON.stringify(audit).includes(state.password), 'audit never holds the password');
});

test('the same address twice → 409 member_exists', { skip }, async () => {
  const again = await addMember(state.email, { password: 'baska-sifre-123' });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'member_exists');
  assert.ok(await signIn(state.email, state.password), 'a refused add leaves the password alone');
});

test('admin sets a new password; the old one stops working', { skip }, async () => {
  const newPassword = 'yeni-sifre-67890';
  const short = await call('POST', '/api/panel/member-password', {
    jwt: state.admin, body: { memberId: state.memberId, password: 'kisa' },
  });
  assert.equal(short.status, 400);
  const missing = await call('POST', '/api/panel/member-password', {
    jwt: state.admin, body: { memberId: '00000000-0000-4000-8000-0000000000ff', password: newPassword },
  });
  assert.equal(missing.status, 404);
  const changed = await call('POST', '/api/panel/member-password', {
    jwt: state.admin, body: { memberId: state.memberId, password: newPassword },
  });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(await signIn(state.email, state.password), null, 'the old password no longer signs in');
  state.password = newPassword;
  state.member = await signIn(state.email, newPassword);
  assert.ok(state.member, 'the new password signs in');
  const { data: audit } = await service().from('audit_log').select('action')
    .eq('action', 'member.password').eq('target_id', state.memberId);
  assert.equal(audit.length, 1);
});

test('PATCH members deactivates, bans and reactivates a member', { skip }, async () => {
  const off = await call('PATCH', '/api/panel/members', { jwt: state.admin, body: { memberId: state.memberId, status: 'inactive' } });
  assert.equal(off.status, 200, JSON.stringify(off.body));
  assert.equal(off.body.status, 'inactive');
  const { data: row } = await service().from('members').select('deactivated_at').eq('id', state.memberId).single();
  assert.ok(row.deactivated_at, 'deactivated_at is written');

  const stale = await call('GET', '/api/panel/members', { jwt: state.member });
  // Auth may already refuse the banned user's token (401); otherwise the member check does (403).
  assert.ok([401, 403].includes(stale.status), `stale token refused, got ${stale.status}`);
  if (stale.status === 403) assert.equal(stale.body.error.code, 'membership_inactive');
  assert.equal(await signIn(state.email, state.password), null, 'a deactivated member cannot sign in');

  const on = await call('PATCH', '/api/panel/members', {
    jwt: state.admin,
    body: { memberId: state.memberId, status: 'active', grants: ['author', 'pm'], subteams: [{ slug: 'yazilim', isLead: true }] },
  });
  assert.equal(on.status, 200, JSON.stringify(on.body));
  assert.equal(on.body.status, 'active');
  assert.deepEqual([...on.body.grants].sort(), ['author', 'pm']);
  assert.deepEqual(on.body.subteams, [{ slug: 'yazilim', isLead: true }]);
  assert.ok(await signIn(state.email, state.password), 'a reactivated member signs in again');
  const { data: after } = await service().from('members').select('deactivated_at').eq('id', state.memberId).single();
  assert.equal(after.deactivated_at, null);

  const { data: audit } = await service().from('audit_log').select('details')
    .eq('action', 'member.update').eq('target_id', state.memberId);
  assert.equal(audit.length, 2);
});

test('PATCH members cannot remove the last admin → 409 last_admin', { skip }, async () => {
  const response = await call('PATCH', '/api/panel/members', { jwt: state.admin, body: { memberId: ADMIN_ID, grants: ['mentor'] } });
  assert.equal(response.status, 409);
  assert.equal(response.body.error.code, 'last_admin');
  assert.equal(response.body.error.message, 'Takımda en az bir yönetici kalmalı.');
  const off = await call('PATCH', '/api/panel/members', { jwt: state.admin, body: { memberId: ADMIN_ID, status: 'inactive' } });
  assert.equal(off.status, 409);
  const kept = await call('PATCH', '/api/panel/members', { jwt: state.admin, body: { memberId: ADMIN_ID, grants: ['admin', 'mentor'] } });
  assert.equal(kept.status, 200, 'keeping the admin grant while replacing grants is fine');
  assert.ok(await signIn('admin@example.test', SEED_PASSWORD), 'the admin can still sign in');
});
