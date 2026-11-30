// Accepting an invitation (no session): the invitee proves the link and the address, sets a
// password, and becomes an active member with the invitation's subteams and grants. Accepting
// a new invitation as an existing user is also how a password is reset.
import { HttpError, json, readJson } from '../lib/http.js';
import { adminClient } from '../lib/supabase.js';
import { hashInviteToken, inviteProblem, INVITE_TOKEN_PATTERN } from '../lib/invite-token.js';
import { failOn, LAST_ADMIN } from '../lib/member-input.js';

const MIN_PASSWORD = 10;
const MAX_PASSWORD_BYTES = 72; // bcrypt ignores everything after 72 bytes

const PROBLEMS = {
  invite_expired: [400, 'invite_expired', 'Davetin süresi dolmuş. Yöneticiden yeni davet isteyin.'],
  invite_used: [400, 'invite_used', 'Bu davet daha önce kullanılmış.'],
  invite_revoked: [400, 'invite_revoked', 'Bu davet iptal edilmiş.'],
  invite_not_found: [400, 'invite_not_found', 'Davet bulunamadı.'],
  email_mismatch: [400, 'email_mismatch', 'Bu davet başka bir e-posta adresi için.'],
  last_admin: LAST_ADMIN,
};
const fail = (code) => new HttpError(...PROBLEMS[code]);
const tooShort = () => new HttpError(400, 'password_too_short', `Şifre en az ${MIN_PASSWORD} karakter olmalı.`);

function parse(body) {
  const { token, email, password } = body;
  if (typeof token !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
    throw new HttpError(400, 'bad_request', 'Davet bağlantısı, e-posta ve şifre gerekli.');
  }
  if ([...password].length < MIN_PASSWORD) throw tooShort();
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) {
    throw new HttpError(400, 'password_too_long', 'Şifre en fazla 72 bayt olabilir.');
  }
  return { token: token.trim(), email: email.trim().toLowerCase(), password };
}

// `deps.admin` replaces the secret-key client in unit tests.
export async function POST(request, env, deps = {}) {
  const { token, email, password } = parse(await readJson(request));
  if (!INVITE_TOKEN_PATTERN.test(token)) throw fail('invite_not_found');
  const hash = await hashInviteToken(token);
  const admin = deps.admin || adminClient(env);

  const { data: invite, error } = await admin.from('invitations')
    .select('id, email, expires_at, used_at, revoked_at').eq('token_hash', hash).maybeSingle();
  failOn(error);
  const problem = inviteProblem(invite, new Date());
  if (problem) throw fail(`invite_${problem}`);
  if (invite.email !== email) throw fail('email_mismatch');

  const { data: found, error: findError } = await admin.rpc('find_auth_user_id', { p_email: email });
  failOn(findError);
  let userId = found;
  const authResult = userId
    ? await admin.auth.admin.updateUserById(userId, { password, ban_duration: 'none' })
    : await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (authResult.error) {
    if (authResult.error.code === 'weak_password') throw tooShort();
    // Two first accepts at the same moment: the other one created the account. Continue with it;
    // accept_invitation then answers invite_used to whichever request comes second.
    if (!userId && authResult.error.code === 'email_exists') {
      const again = await admin.rpc('find_auth_user_id', { p_email: email });
      failOn(again.error);
      userId = again.data;
    }
    if (!userId) throw new Error(`auth: ${authResult.error.code || authResult.error.status} ${authResult.error.message}`);
  }
  userId ||= authResult.data.user.id;

  const accepted = await admin.rpc('accept_invitation', { p_hash: hash, p_email: email, p_user: userId });
  failOn(accepted.error, PROBLEMS);
  return json({ email });
}
