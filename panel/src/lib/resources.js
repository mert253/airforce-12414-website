// Resource shelf rules. Only links are stored (the file itself stays in Drive, CAD or GitHub, §13).
import { safeHttpsUrl } from './today.js';

const KIND_LABELS = { cad: 'CAD', code: 'Kod', doc: 'Belge', schema: 'Şema', other: 'Diğer' };

export const RESOURCE_KINDS = Object.keys(KIND_LABELS);

export function resourceKindLabel(kind) {
  return KIND_LABELS[kind] || KIND_LABELS.other;
}

// `team` is '' (all), 'ortak' (no subteam) or a subteam slug. Pinned first, then by title.
export function filterResources(resources, team) {
  const visible = !team ? resources
    : team === 'ortak' ? resources.filter((item) => !item.subteam)
      : resources.filter((item) => item.subteam === team);
  return [...visible].sort((a, b) => (a.pinned === b.pinned ? a.title.localeCompare(b.title, 'tr') : a.pinned ? -1 : 1));
}

export function validateResource(draft) {
  const errors = {};
  if (!String(draft.title || '').trim()) errors.title = 'Kaynağın adını yazın.';
  if (!safeHttpsUrl(String(draft.url || '').trim())) errors.url = 'Bağlantı https:// ile başlamalı.';
  return errors;
}

// Mirrors resources_update: the owner, the subteam's lead, pm and admin. The server checks again.
export function canCheckResource(resource, profile) {
  const grants = profile.grants || [];
  return resource.owner_id === profile.id
    || grants.includes('pm') || grants.includes('admin')
    || (profile.subteams || []).some((team) => team.isLead && team.slug === resource.subteam);
}
