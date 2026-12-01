// Shared validation and shapes for the member endpoints.
import { HttpError } from './http.js';

export const SUBTEAMS = ['mekanik', 'yazilim', 'elektrik', 'proje-yonetimi'];
export const GRANTS = ['author', 'publisher', 'pm', 'mentor', 'media', 'admin'];
export const MIN_PASSWORD = 10;
const MAX_PASSWORD_BYTES = 72; // bcrypt ignores everything after 72 bytes

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const badRequest = (message = 'İstek geçersiz.') => new HttpError(400, 'bad_request', message);

export function parsePassword(value) {
  if (typeof value !== 'string') throw badRequest('Şifre gerekli.');
  if ([...value].length < MIN_PASSWORD) {
    throw new HttpError(400, 'password_too_short', `Şifre en az ${MIN_PASSWORD} karakter olmalı.`);
  }
  if (new TextEncoder().encode(value).length > MAX_PASSWORD_BYTES) {
    throw new HttpError(400, 'password_too_long', 'Şifre en fazla 72 bayt olabilir.');
  }
  return value;
}

// A new member as the admin enters it: address, name, first password, subteams and grants.
export function parseNewMember(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!EMAIL.test(email) || email.length > 254) throw badRequest('E-posta adresi geçersiz.');
  const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
  if (!displayName || displayName.length > 80) throw badRequest('Ad 1 ile 80 karakter arasında olmalı.');
  return {
    email,
    displayName,
    password: parsePassword(body.password),
    subteams: parseSubteams(body.subteams),
    grants: parseGrants(body.grants),
  };
}

export function isUuid(value) {
  return typeof value === 'string' && UUID.test(value);
}

export function parseSubteams(value) {
  if (!Array.isArray(value) || value.length > SUBTEAMS.length) throw badRequest('Alt ekipler geçersiz.');
  const seen = new Set();
  return value.map((item) => {
    if (!item || typeof item !== 'object' || !SUBTEAMS.includes(item.slug) || typeof item.isLead !== 'boolean'
        || seen.has(item.slug)) {
      throw badRequest('Alt ekipler geçersiz.');
    }
    seen.add(item.slug);
    return { slug: item.slug, isLead: item.isLead };
  });
}

export function parseGrants(value) {
  if (!Array.isArray(value) || value.some((grant) => !GRANTS.includes(grant)) || new Set(value).size !== value.length) {
    throw badRequest('Yetkiler geçersiz.');
  }
  return [...value];
}

const bySubteam = (a, b) => SUBTEAMS.indexOf(a.slug) - SUBTEAMS.indexOf(b.slug);
const byGrant = (a, b) => GRANTS.indexOf(a) - GRANTS.indexOf(b);

export const MEMBER_COLUMNS = 'id, email, display_name, status, member_grants(grant), subteam_members(subteam, is_lead)';

export function memberShape(row) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    status: row.status,
    subteams: (row.subteam_members || []).map((item) => ({ slug: item.subteam, isLead: item.is_lead })).sort(bySubteam),
    grants: (row.member_grants || []).map((item) => item.grant).sort(byGrant),
  };
}

// Throws for a Supabase { error }, mapping our SQL `raise exception '<code>'` codes.
export function failOn(error, known = {}) {
  if (!error) return;
  const mapped = known[error.message];
  if (mapped) throw new HttpError(...mapped);
  throw new Error(`supabase: ${error.code || ''} ${error.message}`);
}

export const LAST_ADMIN = [409, 'last_admin', 'Takımda en az bir yönetici kalmalı.'];
