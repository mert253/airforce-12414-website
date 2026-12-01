// One-time invitation tokens. Only the SHA-256 hash is stored; the token itself appears once,
// in the link returned to the admin. Web Crypto only, so it runs on edge runtimes too.
const encoder = new TextEncoder();

function base64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export async function hashInviteToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function createInviteToken() {
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
  return { token, hash: await hashInviteToken(token) };
}

// Why an invitation cannot be accepted at `now`, most final state first; null when it can.
export function inviteProblem(invite, now) {
  if (!invite) return 'not_found';
  if (invite.revoked_at) return 'revoked';
  if (invite.used_at) return 'used';
  const expires = new Date(invite.expires_at).getTime();
  if (!Number.isFinite(expires) || expires <= now.getTime()) return 'expired';
  return null;
}
