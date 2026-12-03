// Announcement authoring rules and the "who has read it" count. Pure functions; the database
// enforces the same scope (app.can_manage_audience) again.
import { istanbulDate } from './format.js';
import { manageableSubteams } from './meetings.js';

const has = (profile, grant) => (profile.grants || []).includes(grant);
const isAdminOrPm = (profile) => has(profile, 'pm') || has(profile, 'admin');
const leadSlugs = (profile) => (profile.subteams || []).filter((team) => team.isLead).map((team) => team.slug);

// Leads (for their own subteams), pm and admin write announcements.
export function canAuthorAnnouncements(profile) {
  return isAdminOrPm(profile) || leadSlugs(profile).length > 0;
}

// The subteams the author may address, and whether "whole team" (no subteam) is allowed.
export function announcementAudience(profile, subteams) {
  return { teams: manageableSubteams(profile, subteams), wholeTeam: isAdminOrPm(profile) };
}

// "Kimler görecek" sentence for the form. Empty selection means the whole team only when allowed.
export function audienceSummary(selected, teams, wholeTeamAllowed) {
  if (selected.length === 0) return wholeTeamAllowed ? 'Duyuruyu görecekler: tüm takım.' : 'Henüz ekip seçilmedi.';
  const names = selected.map((slug) => teams.find((team) => team.slug === slug)?.name || slug);
  return `Duyuruyu görecekler: ${names.join(', ')}.`;
}

// Ends seven days after the start date ('YYYY-MM-DD').
export function defaultEnds(startDate) {
  return new Date(Date.parse(`${startDate}T00:00:00Z`) + 7 * 86400000).toISOString().slice(0, 10);
}

export function todayInput(now = new Date()) {
  return istanbulDate(now);
}

// draft: body, subteams (slugs), startDate, endDate ('YYYY-MM-DD', Istanbul days).
export function validateAnnouncement(draft, profile) {
  const errors = {};
  if (!String(draft.body || '').trim()) errors.body = 'Duyuru metnini yazın.';
  if (!draft.startDate) errors.startDate = 'Başlangıç tarihini seçin.';
  if (!draft.endDate) errors.endDate = 'Bitiş tarihini seçin.';
  else if (draft.startDate && draft.endDate <= draft.startDate) errors.endDate = 'Bitiş tarihi başlangıçtan sonra olmalı.';
  const subteams = draft.subteams || [];
  if (!isAdminOrPm(profile)) {
    const leads = leadSlugs(profile);
    if (subteams.length === 0) errors.subteams = 'Duyurunun hangi ekibe gideceğini seçin.';
    else if (subteams.some((slug) => !leads.includes(slug))) errors.subteams = 'Yalnız lideri olduğunuz ekiplere duyuru yazabilirsiniz.';
  }
  return errors;
}

// Read count for a critical announcement. `directory` is member_directory() rows
// ({ id, display_name, subteams: [{ slug }] }); `acks` are announcement_acks rows for this announcement.
export function ackProgress(announcement, directory, acks) {
  const teams = announcement.subteams || [];
  const audience = directory.filter((member) => teams.length === 0
    || (member.subteams || []).some((team) => teams.includes(team.slug)));
  const readIds = new Set(acks.map((row) => row.member_id));
  const read = audience.filter((member) => readIds.has(member.id));
  const unread = audience.filter((member) => !readIds.has(member.id));
  return {
    total: audience.length,
    read: read.length,
    readNames: read.map((member) => member.display_name),
    unreadNames: unread.map((member) => member.display_name),
  };
}
