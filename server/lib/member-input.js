// Shared validation and shapes for the invitation and member endpoints.
import { HttpError } from './http.js';

export const SUBTEAMS = ['mekanik', 'yazilim', 'elektrik', 'proje-yonetimi'];
export const GRANTS = ['author', 'publisher', 'pm', 'mentor', 'media', 'admin'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const badRequest = (message = 'İstek geçersiz.') => new HttpError(400, 'bad_request', message);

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
