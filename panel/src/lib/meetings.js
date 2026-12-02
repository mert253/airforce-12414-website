// Calendar and meeting rules. Pure functions: screens read rows under RLS and hand them here.
// Days are Istanbul calendar days; a form time is an Istanbul time (UTC+3 all year).
import { dayMonth, daysBetween, formatIstanbul, istanbulDate } from './format.js';

const WEEKDAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const OFFSET_MS = 3 * 3600 * 1000;

function dayLabel(date, today) {
  const days = daysBetween(today, date);
  if (days === 0) return 'Bugün';
  if (days === 1) return 'Yarın';
  return `${WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${dayMonth(date)}`;
}

// [{ date: 'YYYY-MM-DD', label, items }] in date order; items by start time.
export function groupByDay(meetings, now) {
  const today = istanbulDate(now);
  const days = new Map();
  for (const meeting of [...meetings].sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at))) {
    const date = istanbulDate(meeting.starts_at);
    if (!days.has(date)) days.set(date, { date, label: dayLabel(date, today), items: [] });
    days.get(date).items.push(meeting);
  }
  return [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

// '16.30–17.30' (Istanbul). The day heading already names the date, so it is only repeated when
// the meeting ends on a later day: '23.00 – 13 Ocak 01.00'. Without a usable end only the start shows.
export function meetingTimeRange(startsAt, endsAt) {
  const start = formatIstanbul(startsAt, 'time');
  if (!endsAt || Number.isNaN(new Date(endsAt).getTime()) || new Date(endsAt) <= new Date(startsAt)) return start;
  const end = formatIstanbul(endsAt, 'time');
  const endDate = istanbulDate(endsAt);
  if (endDate === istanbulDate(startsAt)) return `${start}–${end}`;
  return `${start} – ${dayMonth(endDate)} ${end}`;
}

// Meetings that have not finished and start within the next `days` Istanbul days (today included).
export function upcomingWithin(meetings, now, days) {
  const today = istanbulDate(now);
  return meetings.filter((meeting) => new Date(meeting.ends_at) > now
    && daysBetween(today, istanbulDate(meeting.starts_at)) < days);
}

export function rsvpSummary(rsvps) {
  const summary = { yes: 0, no: 0, maybe: 0 };
  for (const row of rsvps) if (row.response in summary) summary[row.response] += 1;
  return summary;
}

// Who said yes and was absent, and who came without answering. Leaders only (RLS limits the rows).
export function attendanceDiff(rsvps, attendance) {
  const came = new Set(attendance.filter((row) => row.attended).map((row) => row.member_id));
  const answered = new Set(rsvps.filter((row) => row.response).map((row) => row.member_id));
  return {
    said_yes_absent: rsvps.filter((row) => row.response === 'yes' && !came.has(row.member_id)).map((row) => row.member_id),
    attended_without_rsvp: [...came].filter((id) => !answered.has(id)),
  };
}

// '2027-01-13' + '00:30' (Istanbul) -> ISO UTC, or null when either part is empty or invalid.
export function istanbulInputToIso(date, time) {
  if (!date || !time) return null;
  const ms = Date.parse(`${date}T${time}:00Z`);
  return Number.isNaN(ms) ? null : new Date(ms - OFFSET_MS).toISOString();
}

export function isoToIstanbulInput(iso) {
  const shifted = new Date(new Date(iso).getTime() + OFFSET_MS).toISOString();
  return { date: shifted.slice(0, 10), time: shifted.slice(11, 16) };
}

const has = (profile, grant) => (profile.grants || []).includes(grant);
const isAdminOrPm = (profile) => has(profile, 'pm') || has(profile, 'admin');
const leadSlugs = (profile) => (profile.subteams || []).filter((team) => team.isLead).map((team) => team.slug);

export function canManageMeetings(profile) {
  return isAdminOrPm(profile) || leadSlugs(profile).length > 0;
}

// Mirrors app.can_manage_audience: pm/admin, or a lead of every invited subteam (never a whole-team meeting).
export function canManageMeeting(meeting, profile) {
  if (isAdminOrPm(profile)) return true;
  const leads = leadSlugs(profile);
  return (meeting.subteams || []).length > 0 && meeting.subteams.every((slug) => leads.includes(slug));
}

// Subteams a meeting or task may be created for; a whole-team meeting needs pm/admin.
export function manageableSubteams(profile, subteams) {
  if (isAdminOrPm(profile)) return subteams;
  const leads = leadSlugs(profile);
  return subteams.filter((team) => leads.includes(team.slug));
}

// draft: title, date, start, end, location, subteams (slugs; empty = whole team).
export function validateMeeting(draft, profile) {
  const errors = {};
  if (!String(draft.title || '').trim()) errors.title = 'Toplantı adını yazın.';
  if (!String(draft.location || '').trim()) errors.location = 'Yeri yazın.';
  if (!draft.date) errors.date = 'Tarihi seçin.';
  if (!draft.start) errors.start = 'Başlangıç saatini girin.';
  if (!draft.end) errors.end = 'Bitiş saatini girin.';
  else if (draft.start && draft.end <= draft.start) errors.end = 'Bitiş saati başlangıçtan sonra olmalı.';
  if (!isAdminOrPm(profile) && (draft.subteams || []).length === 0) errors.subteams = 'En az bir ekip seçin.';
  return errors;
}

// Invited members the viewer may mark: pm/admin any; a lead the members of the subteams they lead.
export function attendanceCandidates(directory, meeting, viewer) {
  const invited = meeting.subteams || [];
  const leads = leadSlugs(viewer);
  const inSubteam = (member, slugs) => (member.subteams || []).some((team) => slugs.includes(team.slug));
  return directory.filter((member) => (invited.length === 0 || inSubteam(member, invited))
    && (isAdminOrPm(viewer) || inSubteam(member, leads)));
}
