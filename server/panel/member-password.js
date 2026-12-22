// Admin-only: set a member's password (there is no reset e-mail). Any admin may set anyone's,
// including their own. Every change is audited; the password itself never is.
import { HttpError, json, readJson } from '../lib/http.js';
import { requireMember } from '../lib/auth.js';
import { adminClient } from '../lib/supabase.js';
import { refuseLeaked } from '../lib/leaked-password.js';
import { badRequest, failOn, isUuid, parsePassword } from '../lib/member-input.js';

export function parsePasswordChange(body) {
  if (!isUuid(body?.memberId)) throw badRequest('Üye kimliği geçersiz.');
  return { memberId: body.memberId.toLowerCase(), password: parsePassword(body.password) };
}

export async function POST(request, env, deps = {}) {
  const actor = await requireMember(request, env, { grant: 'admin' });
  const { memberId, password } = parsePasswordChange(await readJson(request));
  const admin = deps.admin || adminClient(env);

  const { data: member, error } = await admin.from('members').select('id, email').eq('id', memberId).maybeSingle();
  failOn(error);
  if (!member) throw new HttpError(404, 'member_not_found', 'Üye bulunamadı.');
  await refuseLeaked(password, deps.fetchImpl);

  const updated = await admin.auth.admin.updateUserById(memberId, { password });
  if (updated.error) {
    if (updated.error.code === 'weak_password') throw new HttpError(400, 'password_too_short', 'Şifre en az 10 karakter olmalı.');
    throw new Error(`auth: ${updated.error.code || updated.error.status} ${updated.error.message}`);
  }

  const audit = await admin.from('audit_log').insert({
    actor: actor.userId,
    action: 'member.password',
    target_type: 'member',
    target_id: memberId,
    details: { email: member.email },
  });
  failOn(audit.error);
  return json({ memberId, changed: true });
}
