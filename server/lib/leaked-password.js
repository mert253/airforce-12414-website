// Refuses a password that is already in public breach lists (Have I Been Pwned, range API). Only the
// first five characters of its SHA-1 leave the server, never the password. When the service does not
// answer the password is accepted: adding a member must not depend on it.
import { HttpError } from './http.js';

const TIMEOUT_MS = 3000;

export async function isLeaked(password, fetchImpl = fetch) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(password)));
  const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
  try {
    const response = await fetchImpl(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
      headers: { 'Add-Padding': 'true' }, signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return false;
    // "SUFFIX:COUNT" lines; padding rows have a count of 0.
    return (await response.text()).split('\n').some((line) => {
      const [suffix, count] = line.trim().split(':');
      return suffix === hash.slice(5) && Number(count) > 0;
    });
  } catch {
    return false;
  }
}

export async function refuseLeaked(password, fetchImpl = fetch) {
  if (await isLeaked(password, fetchImpl)) {
    throw new HttpError(400, 'password_leaked', 'Bu şifre sızdırılmış şifre listelerinde var. Başka bir şifre belirleyin.');
  }
}
