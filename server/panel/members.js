// Admin-only member management: list everyone, change status, grants or subteams.
// Writes go through one SQL function so a replacement is atomic and the last-admin guard
// sees the final state; Auth bans follow the status so refresh tokens stop working too.
import { json, readJson } from '../lib/http.js';
import { requireMember } from '../lib/auth.js';
import { adminClient } from '../lib/supabase.js';
import {
  badRequest, failOn, isUuid, LAST_ADMIN, MEMBER_COLUMNS, memberShape, parseGrants, parseSubteams,
} from '../lib/member-input.js';

const BAN_FOREVER = '876000h';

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
