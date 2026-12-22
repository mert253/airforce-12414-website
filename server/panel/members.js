// Admin-only member management: add a member with a first password, list everyone, change
// status, grants or subteams. Writes go through SQL functions so a replacement is atomic and
// the last-admin guard sees the final state; Auth bans follow the status so refresh tokens
// stop working too.
import { HttpError, json, readJson } from '../lib/http.js';
import { requireMember } from '../lib/auth.js';
import { adminClient } from '../lib/supabase.js';
import { refuseLeaked } from '../lib/leaked-password.js';
import { createInviteToken } from '../lib/invite-token.js';
import {
  badRequest, failOn, isUuid, LAST_ADMIN, MEMBER_COLUMNS, memberShape, parseGrants, parseNewMember, parseSubteams,
} from '../lib/member-input.js';

const BAN_FOREVER = '876000h';

// The admin creates the account directly. The membership itself is still written by
// accept_invitation (atomic, audited, last-admin aware) from a short-lived invitation row
// whose token never leaves this request.
export async function POST(request, env, deps = {}) {
  const actor = await requireMember(request, env, { grant: 'admin' });
  const input = parseNewMember(await readJson(request));
  const admin = deps.admin || adminClient(env);

  const { data: existing, error: existingError } = await admin.from('members')
    .select('id').eq('email', input.email).maybeSingle();
  failOn(existingError);
  if (existing) throw new HttpError(409, 'member_exists', 'Bu e-posta adresiyle bir üye zaten var.');
  await refuseLeaked(input.password, deps.fetchImpl);

  const { hash } = await createInviteToken();
  const { data: invite, error: inviteError } = await admin.from('invitations').insert({
    email: input.email,
    display_name: input.displayName,
    subteams: input.subteams,
    grants: input.grants,
    token_hash: hash,
    expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    created_by: actor.userId,
  }).select('id').single();
  failOn(inviteError);

  let createdUser = null;
  try {
    const audit = await admin.from('audit_log').insert({
      actor: actor.userId,
      action: 'member.create',
      target_type: 'invitation',
      target_id: invite.id,
      details: { email: input.email, displayName: input.displayName, grants: input.grants, subteams: input.subteams },
    });
    failOn(audit.error);

    const { data: found, error: findError } = await admin.rpc('find_auth_user_id', { p_email: input.email });
    failOn(findError);
    const authResult = found
      ? await admin.auth.admin.updateUserById(found, { password: input.password, ban_duration: 'none' })
      : await admin.auth.admin.createUser({ email: input.email, password: input.password, email_confirm: true });
    if (authResult.error) {
      if (authResult.error.code === 'weak_password') throw new HttpError(400, 'password_too_short', 'Şifre en az 10 karakter olmalı.');
      throw new Error(`auth: ${authResult.error.code || authResult.error.status} ${authResult.error.message}`);
    }
    const userId = found || authResult.data.user.id;
    if (!found) createdUser = userId;

    const accepted = await admin.rpc('accept_invitation', { p_hash: hash, p_email: input.email, p_user: userId });
    failOn(accepted.error, { last_admin: LAST_ADMIN });

    createdUser = null; // the membership exists from here on

    const { data, error: readError } = await admin.from('members').select(MEMBER_COLUMNS).eq('id', userId).single();
    failOn(readError);
    return json(memberShape(data), 201);
  } catch (error) {
    // Never leave a usable invitation, or an account without a membership, behind.
    if (createdUser) await admin.auth.admin.deleteUser(createdUser);
    await admin.from('invitations').update({ revoked_at: new Date().toISOString() }).eq('id', invite.id).is('used_at', null);
    throw error;
  }
}

export function parseMemberPatch(body) {
  if (!isUuid(body?.memberId)) throw badRequest('Üye kimliği geçersiz.');
  const patch = { memberId: body.memberId.toLowerCase(), status: null, grants: null, subteams: null };
  if (body.status !== undefined) {
    if (body.status !== 'active' && body.status !== 'inactive') throw badRequest('Durum geçersiz.');
    patch.status = body.status;
  }
  if (body.grants !== undefined) patch.grants = parseGrants(body.grants);
  if (body.subteams !== undefined) patch.subteams = parseSubteams(body.subteams);
  if (patch.status === null && patch.grants === null && patch.subteams === null) throw badRequest('Değişiklik yok.');
  return patch;
}

export async function GET(request, env) {
  await requireMember(request, env, { grant: 'admin' });
  const { data, error } = await adminClient(env).from('members')
    .select(MEMBER_COLUMNS).order('display_name').order('id');
  failOn(error);
  return json(data.map(memberShape));
}

export async function PATCH(request, env) {
  const actor = await requireMember(request, env, { grant: 'admin' });
  const patch = parseMemberPatch(await readJson(request));
  const admin = adminClient(env);

  const { error } = await admin.rpc('update_member', {
    p_actor: actor.userId,
    p_member: patch.memberId,
    p_status: patch.status,
    p_grants: patch.grants,
    p_subteams: patch.subteams,
  });
  failOn(error, {
    last_admin: LAST_ADMIN,
    member_not_found: [404, 'member_not_found', 'Üye bulunamadı.'],
  });

  if (patch.status) {
    const banned = await admin.auth.admin.updateUserById(patch.memberId, {
      ban_duration: patch.status === 'inactive' ? BAN_FOREVER : 'none',
    });
    if (banned.error) throw new Error(`auth ban: ${banned.error.code || banned.error.status} ${banned.error.message}`);
  }

  const { data, error: readError } = await admin.from('members')
    .select(MEMBER_COLUMNS).eq('id', patch.memberId).single();
  failOn(readError);
  return json(memberShape(data));
}
