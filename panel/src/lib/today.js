// What the Bugün screen shows and in which order. Pure functions: the screen reads rows under RLS
// and hands them here. "Today" and "overdue" are decided on the Istanbul calendar date.
import { dayMonth, daysBetween, formatIstanbul, istanbulDate } from './format.js';

export { istanbulDate };

// The earliest meeting that is not cancelled and has not finished.
export function nextMeeting(meetings, now) {
  const upcoming = meetings
    .filter((meeting) => !meeting.cancelled_at && new Date(meeting.ends_at) > now)
    .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
  return upcoming[0] || null;
}

export function dueInfo(dueDate, today) {
  if (!dueDate) return { overdue: false, dueLabel: '' };
  const days = daysBetween(today, dueDate);
  if (days < 0) return { overdue: true, dueLabel: `Gecikti · ${-days} gün` };
  if (days === 0) return { overdue: false, dueLabel: 'Bugün' };
  if (days === 1) return { overdue: false, dueLabel: 'Yarın' };
  return { overdue: false, dueLabel: dayMonth(dueDate) };
}

// Open tasks the member owns or helps with (`helper_ids` lists the helpers' member ids):
// overdue first, then by due date, tasks without a date last.
export function myTaskCards(tasks, memberId, now) {
  const today = istanbulDate(now);
  return tasks
    .filter((task) => task.status !== 'done'
      && (task.owner_id === memberId || (task.helper_ids || []).includes(memberId)))
    .map((task) => ({ ...task, ...dueInfo(task.due_date, today) }))
    .sort((a, b) => {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
      if (!a.due_date || !b.due_date) return a.due_date ? -1 : b.due_date ? 1 : 0;
      return a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : 0;
    });
}

// Announcements that have started and not ended; critical + pinned, critical, pinned, then the rest.
export function activeAnnouncements(list, now) {
  const rank = (item) => (item.importance === 'critical' ? 0 : 2) + (item.pinned ? 0 : 1);
  return list
    .filter((item) => new Date(item.ends_at) > now && (!item.starts_at || new Date(item.starts_at) <= now))
    .sort((a, b) => rank(a) - rank(b) || new Date(b.starts_at || 0) - new Date(a.starts_at || 0));
}

// Resources whose last check is older than `days` (or missing): they get the "Kontrol edilmeli" label.
export function staleResources(resources, now, days = 90) {
  const today = istanbulDate(now);
  return resources.filter((item) => !item.last_checked_at || daysBetween(item.last_checked_at, today) > days);
}

// Cards in order. Everyone gets the meeting, their tasks (or, with none, the team's pinned
// resources) and the announcements; a publisher, pm and subteam lead get one extra card each.
export function homeSections(profile, { taskCount, noteMissing = false }) {
  const grants = profile.grants || [];
  const sections = ['meeting'];
  if (noteMissing) sections.push('note_missing');
  if (grants.includes('publisher')) sections.push('review_queue');
  if (grants.includes('pm')) sections.push('cross_team');
  if ((profile.subteams || []).some((team) => team.isLead)) sections.push('team_waiting');
  sections.push(taskCount > 0 ? 'my_tasks' : 'team_resources', 'announcements');
  return sections;
}

// "Mekanik" -> "Mekanikten": the Turkish ablative, by vowel and consonant harmony.
export function ablative(name) {
  const text = name.trim();
  const lower = text.toLocaleLowerCase('tr');
  const lastVowel = [...lower].reverse().find((ch) => 'aıoueiöü'.includes(ch));
  const back = lastVowel ? 'aıou'.includes(lastVowel) : false;
  if (lower.endsWith('yönetimi')) return `${text}nden`; // possessive: yönetiminden
  const endsVoiceless = 'fstkçşhp'.includes(lower.slice(-1));
  return `${text}${endsVoiceless ? 't' : 'd'}${back ? 'an' : 'en'}`;
}

// The line under a waiting task: who it waits for.
export function waitingText(task, subteamNames = {}) {
  if (task.status !== 'waiting') return '';
  const name = task.waiting_on_subteam && subteamNames[task.waiting_on_subteam];
  return name ? `${ablative(name)} yanıt bekliyor` : 'Başka bir işi bekliyor';
}

// Only https links become <a href>; anything else (javascript:, http:, text) stays plain text.
export function safeHttpsUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

// "CAD'i aç", "GitHub'ı aç", ... from the link's host; tasks do not store a kind.
export function evidenceLabel(url) {
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch { return 'Kanıtı aç'; }
  if (/(onshape|grabcad|fusion|autodesk|solidworks|cad)/.test(host)) return "CAD'i aç";
  if (host === 'github.com' || host.endsWith('.github.com')) return "GitHub'ı aç";
  if (host === 'drive.google.com' || host === 'docs.google.com') return "Drive'ı aç";
  return 'Kanıtı aç';
}

// Work that holds another subteam up: one per blocking task, or per waiting task when the
// row names no blocking task (`waiting_on_subteam`).
export function blockedCount(rows) {
  return new Set(rows.map((row) => row.blocking_task_id || `waiting:${row.task_id}`)).size;
}

// Ids of meetings the member has an unread "meeting.changed" notice for. A notice links to
// /panel/takvim/<id>/; older rows link to the list, so those are matched by their text
// `Toplantı değişti: <başlık> · <Gün 16.30>`, built from the same title and Istanbul time.
export function changedMeetingIds(meetings, notifications) {
  const unread = notifications.filter((item) => item.kind === 'meeting.changed' && !item.read_at);
  const links = new Set(unread.map((item) => item.link));
  const titles = new Set(unread.map((item) => item.title));
  return new Set(meetings
    .filter((meeting) => links.has(`/panel/takvim/${meeting.id}/`)
      || titles.has(`Toplantı değişti: ${meeting.title} · ${formatIstanbul(meeting.starts_at, 'meeting')}`))
    .map((meeting) => meeting.id));
}
