// Invitation, acceptance and member management against a local Supabase stack
// (`supabase start`; CI's db job). Skipped unless SUPABASE_URL points at 127.0.0.1.
// Calls the router directly with Web Request objects, no HTTP server in between.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { handleApiRequest } from '../router.js';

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

const unique = () => `davet-${crypto.randomUUID().slice(0, 8)}@example.test`;
const tokenOf = (link) => new URL(link).searchParams.get('t');
const state = {};

async function invite(email, extra = {}) {
  const response = await call('POST', '/api/panel/invitations', {
    jwt: state.admin,
    body: { email, displayName: 'Deneme Davetli', subteams: [{ slug: 'mekanik', isLead: true }], grants: ['author'], ...extra },
  });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body;
}

test('seed users sign in', { skip }, async () => {
  state.admin = await signIn('admin@example.test', SEED_PASSWORD);
  state.author = await signIn('yazar@example.test', SEED_PASSWORD);
  assert.ok(state.admin, 'admin signs in');
  assert.ok(state.author, 'author signs in');
});

test('invitations need a session and the admin grant', { skip }, async () => {
  const body = { email: unique(), displayName: 'X', subteams: [], grants: [] };
  assert.equal((await call('POST', '/api/panel/invitations', { body })).status, 401);
  const forbidden = await call('POST', '/api/panel/invitations', { jwt: state.author, body });
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.body.error.code, 'forbidden');
  assert.equal((await call('GET', '/api/panel/invitations', { jwt: state.author })).status, 403);
  assert.equal((await call('GET', '/api/panel/members', { jwt: state.author })).status, 403);
});

test('admin opens an invitation and gets a one-time link', { skip }, async () => {
  state.email = unique();
  const created = await invite(state.email.toUpperCase());
  assert.match(created.invitationId, /^[0-9a-f-]{36}$/);
  assert.match(created.link, /^http:\/\/127\.0\.0\.1:4173\/panel\/davet\/\?t=[A-Za-z0-9_-]{43}$/);
  const days = (new Date(created.expiresAt) - Date.now()) / 86_400_000;
  assert.ok(days > 6.9 && days <= 7.01, `expires in ~7 days, got ${days}`);
  state.invitation = created;

  const list = await call('GET', '/api/panel/invitations', { jwt: state.admin });
  assert.equal(list.status, 200);
  const row = list.body.find((item) => item.id === created.invitationId);
  assert.ok(row, 'pending invitation is listed');
  assert.equal(row.email, state.email);
  assert.equal(row.expired, false);
  assert.ok(!JSON.stringify(list.body).includes(tokenOf(created.link)), 'token is never listed');
  assert.ok(!('token_hash' in row) && !('tokenHash' in row), 'hash is never listed');

  const { data: audit } = await service().from('audit_log').select('action, details')
    .eq('action', 'invite.create').eq('target_id', created.invitationId);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].details.email, state.email);
  assert.ok(!JSON.stringify(audit[0]).includes(tokenOf(created.link)), 'audit never holds the token');
});

test('accepting with the wrong email → email_mismatch; short password → password_too_short', { skip }, async () => {
  const token = tokenOf(state.invitation.link);
  const wrong = await call('POST', '/api/panel/accept-invite', { body: { token, email: unique(), password: 'uzun-bir-sifre-1' } });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error.code, 'email_mismatch');
  assert.equal(wrong.body.error.message, 'Bu davet başka bir e-posta adresi için.');

  const short = await call('POST', '/api/panel/accept-invite', { body: { token, email: state.email, password: 'kisa' } });
  assert.equal(short.status, 400);
  assert.equal(short.body.error.code, 'password_too_short');
  assert.equal(short.body.error.message, 'Şifre en az 10 karakter olmalı.');

  const malformed = await call('POST', '/api/panel/accept-invite', { body: { token } });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error.code, 'bad_request');

  const unknown = await call('POST', '/api/panel/accept-invite', { body: { token: 'A'.repeat(43), email: state.email, password: 'uzun-bir-sifre-1' } });
  assert.equal(unknown.status, 400);
  assert.equal(unknown.body.error.code, 'invite_not_found');
});

test('accepting with the right email creates the member with subteams and grants', { skip }, async () => {
  const token = tokenOf(state.invitation.link);
  state.password = 'ilk-sifre-12345';
  const accepted = await call('POST', '/api/panel/accept-invite', {
    body: { token, email: ` ${state.email.toUpperCase()} `, password: state.password },
  });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.deepEqual(accepted.body, { email: state.email });

  state.member = await signIn(state.email, state.password);
  assert.ok(state.member, 'new member signs in with the chosen password');

  const members = await call('GET', '/api/panel/members', { jwt: state.admin });
  assert.equal(members.status, 200);
  const row = members.body.find((item) => item.email === state.email);
  assert.ok(row, 'member is listed');
  state.memberId = row.id;
  assert.equal(row.displayName, 'Deneme Davetli');
  assert.equal(row.status, 'active');
  assert.deepEqual(row.subteams, [{ slug: 'mekanik', isLead: true }]);
  assert.deepEqual(row.grants, ['author']);

  const { data: invitation } = await service().from('invitations').select('used_at, used_by')
    .eq('id', state.invitation.invitationId).single();
  assert.ok(invitation.used_at);
  assert.equal(invitation.used_by, state.memberId);
  const { data: audit } = await service().from('audit_log').select('action')
    .eq('action', 'invite.accept').eq('target_id', state.invitation.invitationId);
  assert.equal(audit.length, 1);

  const list = await call('GET', '/api/panel/invitations', { jwt: state.admin });
  assert.ok(!list.body.some((item) => item.id === state.invitation.invitationId), 'used invitation is no longer pending');
});

test('the same token a second time → invite_used', { skip }, async () => {
  const again = await call('POST', '/api/panel/accept-invite', {
    body: { token: tokenOf(state.invitation.link), email: state.email, password: 'baska-sifre-123' },
  });
  assert.equal(again.status, 400);
  assert.equal(again.body.error.code, 'invite_used');
  assert.equal(again.body.error.message, 'Bu davet daha önce kullanılmış.');
  assert.ok(await signIn(state.email, state.password), 'a refused accept leaves the password alone');
});

test('an expired invitation → invite_expired', { skip }, async () => {
  const email = unique();
  const created = await invite(email);
  const { error } = await service().from('invitations')
    .update({ expires_at: new Date(Date.now() - 60_000).toISOString() }).eq('id', created.invitationId);
  assert.equal(error, null);
  const response = await call('POST', '/api/panel/accept-invite', { body: { token: tokenOf(created.link), email, password: 'uzun-bir-sifre-1' } });
  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'invite_expired');
  assert.equal(response.body.error.message, 'Davetin süresi dolmuş. Yöneticiden yeni davet isteyin.');
  const list = await call('GET', '/api/panel/invitations', { jwt: state.admin });
  assert.equal(list.body.find((item) => item.id === created.invitationId)?.expired, true);
});

test('a revoked invitation → invite_revoked', { skip }, async () => {
  const email = unique();
  const created = await invite(email);
  const revoked = await call('DELETE', `/api/panel/invitations?id=${created.invitationId}`, { jwt: state.admin });
  assert.equal(revoked.status, 200, JSON.stringify(revoked.body));
  const twice = await call('DELETE', `/api/panel/invitations?id=${created.invitationId}`, { jwt: state.admin });
  assert.equal(twice.status, 400);
  assert.equal(twice.body.error.code, 'invite_revoked');
  const used = await call('DELETE', `/api/panel/invitations?id=${state.invitation.invitationId}`, { jwt: state.admin });
  assert.equal(used.status, 400);
  assert.equal(used.body.error.code, 'invite_used');
  const response = await call('POST', '/api/panel/accept-invite', { body: { token: tokenOf(created.link), email, password: 'uzun-bir-sifre-1' } });
  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'invite_revoked');
  assert.equal(response.body.error.message, 'Bu davet iptal edilmiş.');
  const { data: audit } = await service().from('audit_log').select('action')
    .eq('action', 'invite.revoke').eq('target_id', created.invitationId);
  assert.equal(audit.length, 1);
});

test('re-inviting an existing member changes the password and replaces subteams and grants', { skip }, async () => {
  const created = await invite(state.email, { subteams: [{ slug: 'elektrik', isLead: false }], grants: ['media'] });
  const newPassword = 'yeni-sifre-67890';
  const accepted = await call('POST', '/api/panel/accept-invite', { body: { token: tokenOf(created.link), email: state.email, password: newPassword } });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.equal(await signIn(state.email, state.password), null, 'the old password no longer signs in');
  state.password = newPassword;
  state.member = await signIn(state.email, newPassword);
  assert.ok(state.member, 'the new password signs in');
  const members = await call('GET', '/api/panel/members', { jwt: state.admin });
  const row = members.body.find((item) => item.id === state.memberId);
  assert.deepEqual(row.subteams, [{ slug: 'elektrik', isLead: false }]);
  assert.deepEqual(row.grants, ['media']);
});

test('PATCH members deactivates, bans and reactivates a member', { skip }, async () => {
  const off = await call('PATCH', '/api/panel/members', { jwt: state.admin, body: { memberId: state.memberId, status: 'inactive' } });
  assert.equal(off.status, 200, JSON.stringify(off.body));
  assert.equal(off.body.status, 'inactive');
  const { data: row } = await service().from('members').select('deactivated_at').eq('id', state.memberId).single();
  assert.ok(row.deactivated_at, 'deactivated_at is written');

  const stale = await call('GET', '/api/panel/invitations', { jwt: state.member });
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
