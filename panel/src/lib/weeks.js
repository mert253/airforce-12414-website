// Weeks for the weekly note. A week starts on Monday and is counted on the Istanbul calendar, so a
// note written Sunday 23.30 there belongs to that week, not to the UTC Monday after it.
import { dayMonth, istanbulDate } from './format.js';

const DAY = 86400000;
const has = (profile, grant) => (profile.grants || []).includes(grant);

// 'YYYY-MM-DD' plus whole calendar days (no time zone involved).
export function addDays(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

function weekday(date) {
  return new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
}

// The Monday of the Istanbul week that `now` falls in.
export function weekStart(now) {
  const today = istanbulDate(now);
  return addDays(today, -((weekday(today) + 6) % 7));
}

export function isFriday(now) {
  return weekday(istanbulDate(now)) === 5;
}

// This week and the `count - 1` before it, newest first.
export function recentWeeks(now, count = 4) {
  const current = weekStart(now);
  return Array.from({ length: count }, (_, index) => addDays(current, -7 * index));
}

// '2027-01-11' -> '11–17 Ocak'; across a month, '28 Aralık – 3 Ocak'.
export function weekLabel(week) {
  const end = addDays(week, 6);
  const [, startMonth, startDay] = week.split('-').map(Number);
  const endMonth = Number(end.split('-')[1]);
  return startMonth === endMonth ? `${startDay}–${dayMonth(end)}` : `${dayMonth(week)} – ${dayMonth(end)}`;
}

// Subteam slugs without a note for `week`, in the order given.
export function missingNotes(subteams, notes, week) {
  const written = new Set(notes.filter((note) => note.week_start === week).map((note) => note.subteam));
  return subteams.filter((slug) => !written.has(slug));
}

// A note is written for the member's own subteams.
export function writableSubteams(profile) {
  return (profile.subteams || []).map((team) => team.slug);
}

// The outward text belongs to the subteam lead (pm and admin too); the database checks it again.
export function canEditExcerpt(profile, subteam) {
  return has(profile, 'pm') || has(profile, 'admin')
    || (profile.subteams || []).some((team) => team.slug === subteam && team.isLead);
}

// Friday cue for a lead: the subteams they lead whose note for this week is still missing.
export function fridayCue(profile, notes, now) {
  if (!isFriday(now)) return [];
  const led = (profile.subteams || []).filter((team) => team.isLead).map((team) => team.slug);
  return missingNotes(led, notes, weekStart(now));
}
