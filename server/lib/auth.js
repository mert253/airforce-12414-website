// Who is calling: verifies the Supabase access token and loads the member's standing.
import { HttpError } from './http.js';
import { adminClient, userClient } from './supabase.js';

export function bearerToken(request) {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get('authorization') || '');
  return match ? match[1] : null;
}

const notSignedIn = () => new HttpError(401, 'not_signed_in', 'Oturum açmanız gerekiyor.');
const inactive = () => new HttpError(403, 'membership_inactive', 'Üyeliğiniz etkin değil.');

// `clients` is for tests: { admin, user(jwt) }. Handlers pass only { grant }.
export async function requireMember(request, env, { grant, clients } = {}) {
  const jwt = bearerToken(request);
  if (!jwt) throw notSignedIn();

  const admin = clients?.admin ?? adminClient(env);
  const { data: auth, error: authError } = await admin.auth.getUser(jwt);
  const user = auth?.user;
  if (authError || !user?.id) throw notSignedIn();

  const [{ data: member, error: memberError }, { data: setting, error: settingError }] = await Promise.all([
    admin.from('members')
      .select('id, email, display_name, status, season, member_grants(grant), subteam_members(subteam, is_lead)')
      .eq('id', user.id)
      .maybeSingle(),
    admin.from('settings').select('value').eq('key', 'current_season').maybeSingle(),
  ]);
  if (memberError || settingError) throw new Error(`member lookup failed: ${(memberError || settingError).message}`);

  const season = Number(setting?.value);
  if (!member || member.status !== 'active' || !Number.isInteger(season) || member.season !== season) throw inactive();

  const grants = new Set((member.member_grants || []).map((row) => row.grant));
  if (grant && !grants.has(grant)) throw new HttpError(403, 'forbidden', 'Bu işlem için yetkiniz yok.');

  return {
    userId: member.id,
    email: member.email,
    displayName: member.display_name,
    grants,
    subteams: (member.subteam_members || []).map((row) => ({ slug: row.subteam, isLead: row.is_lead })),
    db: clients?.user ? clients.user(jwt) : userClient(env, jwt),
  };
}
