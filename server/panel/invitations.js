// Admin-only invitations: open one (the link with its token is shown only in this response),
// list the pending ones, revoke one.
import { HttpError, json, readJson } from '../lib/http.js';
import { requireMember } from '../lib/auth.js';
import { adminClient } from '../lib/supabase.js';
import { serverEnv } from '../lib/env.js';
import { createInviteToken } from '../lib/invite-token.js';
import { badRequest, failOn, isUuid, parseGrants, parseSubteams } from '../lib/member-input.js';

const INVITE_DAYS = 7;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseInvitationInput(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!EMAIL.test(email) || email.length > 254) throw badRequest('E-posta adresi geçersiz.');
  const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
  if (!displayName || displayName.length > 80) throw badRequest('Ad 1 ile 80 karakter arasında olmalı.');
  return { email, displayName, subteams: parseSubteams(body.subteams), grants: parseGrants(body.grants) };
}

export async function POST(request, env) {
  const actor = await requireMember(request, env, { grant: 'admin' });
  const input = parseInvitationInput(await readJson(request));
  const { publicSiteUrl } = serverEnv(env);
  const { token, hash } = await createInviteToken();
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString();
  const admin = adminClient(env);

  const { data, error } = await admin.from('invitations').insert({
    email: input.email,
    display_name: input.displayName,
    subteams: input.subteams,
    grants: input.grants,
    token_hash: hash,
    expires_at: expiresAt,
    created_by: actor.userId,
  }).select('id, expires_at').single();
  failOn(error);

  const audit = await admin.from('audit_log').insert({
    actor: actor.userId,
    action: 'invite.create',
    target_type: 'invitation',
    target_id: data.id,
    details: { email: input.email, displayName: input.displayName, grants: input.grants, subteams: input.subteams },
  });
  if (audit.error) {
    // No unaudited invitation may stay usable.
    await admin.from('invitations').update({ revoked_at: new Date().toISOString() }).eq('id', data.id);
    failOn(audit.error);
  }

  return json({
    invitationId: data.id,
    link: `${publicSiteUrl}/panel/davet/?t=${token}`,
    expiresAt: new Date(data.expires_at).toISOString(),
  }, 201);
}

export async function GET(request, env) {
  await requireMember(request, env, { grant: 'admin' });
  const { data, error } = await adminClient(env).from('invitations')
    .select('id, email, display_name, subteams, grants, expires_at, created_at, created_by')
    .is('used_at', null)
    .is('revoked_at', null)
    .order('created_at', { ascending: false });
  failOn(error);
  const now = Date.now();
  return json(data.map((row) => ({
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    subteams: row.subteams,
    grants: row.grants,
    createdAt: row.created_at,
    createdBy: row.created_by,
    expiresAt: row.expires_at,
    expired: new Date(row.expires_at).getTime() <= now,
  })));
}

export async function DELETE(request, env) {
  const actor = await requireMember(request, env, { grant: 'admin' });
  const id = new URL(request.url).searchParams.get('id');
  if (!isUuid(id)) throw badRequest('Davet kimliği geçersiz.');
  const admin = adminClient(env);

  const { data: revoked, error } = await admin.from('invitations')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', id).is('used_at', null).is('revoked_at', null)
    .select('id, email');
  failOn(error);

  if (!revoked.length) {
    const { data: row, error: readError } = await admin.from('invitations')
      .select('used_at, revoked_at').eq('id', id).maybeSingle();
    failOn(readError);
    if (!row) throw new HttpError(404, 'invite_not_found', 'Davet bulunamadı.');
    if (row.revoked_at) throw new HttpError(400, 'invite_revoked', 'Bu davet iptal edilmiş.');
    throw new HttpError(400, 'invite_used', 'Bu davet daha önce kullanılmış.');
  }

  const audit = await admin.from('audit_log').insert({
    actor: actor.userId,
    action: 'invite.revoke',
    target_type: 'invitation',
    target_id: id,
    details: { email: revoked[0].email },
  });
  failOn(audit.error);
  return json({ id, revoked: true });
}
