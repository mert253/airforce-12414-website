// Task vocabulary shared by screens. Plan 02 Task 4 adds the cycle check, allowed status changes
// and validation here; only the status words are needed so far.
import { istanbulDate } from './format.js';

const STATUS_LABELS = {
  open: 'Açık',
  in_progress: 'Çalışılıyor',
  waiting: 'Bekliyor',
  review: 'Kontrolde',
  done: 'Tamam',
};

export const STATUSES = Object.keys(STATUS_LABELS);

export function statusLabel(status) {
  return STATUS_LABELS[status] || status;
}

const has = (profile, grant) => (profile.grants || []).includes(grant);

// Mirrors app.can_manage_subteam: the subteam's lead, a pm or an admin. The server checks again.
export function canManageTask(task, profile) {
  return has(profile, 'pm') || has(profile, 'admin')
    || (profile.subteams || []).some((team) => team.isLead && team.slug === task.subteam);
}

// Adding "from waits for to" closes a loop when `to` already (directly or not) waits for `from`.
// `edges` are [taskId, dependsOn] pairs. The database rejects the same loop; this explains it earlier.
export function wouldCreateCycle(edges, from, to) {
  if (from === to) return true;
  const next = new Map();
  for (const [task, dependsOn] of edges) {
    if (!next.has(task)) next.set(task, []);
    next.get(task).push(dependsOn);
  }
  const seen = new Set();
  const stack = [to];
  while (stack.length > 0) {
    const id = stack.pop();
    if (id === from) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(next.get(id) || []));
  }
  return false;
}

const OWNER_STEPS = {
  open: ['in_progress'],
  in_progress: ['waiting', 'review'],
  waiting: ['in_progress'],
  review: ['in_progress'],
  done: [],
};

// Statuses the member may move the task to. The owner takes the work steps; only a person who
// manages the subteam (lead, pm, admin) may close a task under review.
export function allowedStatusChanges(task, profile) {
  const manager = canManageTask(task, profile);
  if (task.owner_id !== profile.id && !manager) return [];
  const steps = [...(OWNER_STEPS[task.status] || [])];
  if (task.status === 'review' && manager) steps.push('done');
  return steps;
}

function isHttps(value) {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

// draft: title, owner_id, subteam, done_criteria, status, waiting_on_subteam, evidence_url and
// has_open_dependency (a waiting task needs a team it waits on or an open dependency).
export function validateTask(draft) {
  const errors = {};
  if (!String(draft.title || '').trim()) errors.title = 'Görev adını yazın.';
  if (!draft.owner_id) errors.owner_id = 'Sorumluyu seçin.';
  if (!draft.subteam) errors.subteam = 'Ekibi seçin.';
  if (!String(draft.done_criteria || '').trim()) errors.done_criteria = 'Bitti ölçütünü yazın.';
  if (draft.status === 'waiting' && !draft.waiting_on_subteam && !draft.has_open_dependency) {
    errors.waiting_on_subteam = 'Bekleme nedenini seçin: hangi ekibi bekliyor?';
  }
  const evidence = String(draft.evidence_url || '').trim();
  if (evidence && !isHttps(evidence)) errors.evidence_url = 'Kanıt bağlantısı https:// ile başlamalı.';
  return errors;
}

// Waiting tasks whose every dependency is done: the owner can start. Nothing changes by itself.
export function unblockedIds(tasks, edges) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const ids = new Set();
  for (const task of tasks) {
    if (task.status !== 'waiting') continue;
    const needs = edges.filter(([id]) => id === task.id).map(([, dependsOn]) => byId.get(dependsOn));
    if (needs.length > 0 && needs.every((other) => other && other.status === 'done')) ids.add(task.id);
  }
  return ids;
}

// My Work tabs. `team` is null unless the member leads a subteam (or is pm/admin).
export function taskTabs(tasks, profile) {
  const leadTeams = (profile.subteams || []).filter((team) => team.isLead).map((team) => team.slug);
  const all = has(profile, 'pm') || has(profile, 'admin');
  return {
    mine: tasks.filter((task) => task.owner_id === profile.id),
    helping: tasks.filter((task) => task.owner_id !== profile.id && (task.helper_ids || []).includes(profile.id)),
    team: all || leadTeams.length > 0 ? tasks.filter((task) => all || leadTeams.includes(task.subteam)) : null,
  };
}

// A duplicate closed by public.merge_tasks carries `merged:<canonical task id>` in evidence_url.
// Only that exact shape on a finished task counts; any other evidence value is an ordinary link.
const MERGED = /^merged:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
export function mergedInto(task) {
  if (task.status !== 'done' || typeof task.evidence_url !== 'string') return null;
  return MERGED.exec(task.evidence_url)?.[1] || null;
}

// Who may create tasks (the insert policy is can_manage_subteam): leads, pm and admin.
export function canCreateTasks(profile) {
  return has(profile, 'pm') || has(profile, 'admin') || (profile.subteams || []).some((team) => team.isLead);
}

// cross_team_waiting rows -> one card per blocking task (rows that name only a team, with no
// blocking task, are not cards). Most waiting work first, then the nearest due date.
// `ownerNames` maps member id -> display name (from member_directory()).
export function groupBlockers(rows, ownerNames = {}) {
  const groups = new Map();
  for (const row of rows) {
    if (!row.blocking_task_id) continue;
    if (!groups.has(row.blocking_task_id)) {
      groups.set(row.blocking_task_id, {
        blockingTaskId: row.blocking_task_id,
        blockingTitle: row.blocking_title,
        blockingSubteam: row.blocking_subteam,
        blockingOwnerId: row.blocking_owner_id,
        blockingOwnerName: ownerNames[row.blocking_owner_id] || '',
        waiting: new Set(),
        waitingSubteams: [],
        oldestDue: null,
      });
    }
    const group = groups.get(row.blocking_task_id);
    group.waiting.add(row.task_id);
    if (row.subteam && !group.waitingSubteams.includes(row.subteam)) group.waitingSubteams.push(row.subteam);
    if (row.due_date && (!group.oldestDue || row.due_date < group.oldestDue)) group.oldestDue = row.due_date;
  }
  return [...groups.values()]
    .map(({ waiting, ...group }) => ({ ...group, waitingCount: waiting.size }))
    .sort((a, b) => b.waitingCount - a.waitingCount
      || (a.oldestDue && b.oldestDue ? (a.oldestDue < b.oldestDue ? -1 : a.oldestDue > b.oldestDue ? 1 : 0) : a.oldestDue ? -1 : b.oldestDue ? 1 : 0));
}

// Unfinished tasks whose owner is not in member_directory() (that lists active members only).
export function handoverNeeded(tasks, directory) {
  const active = new Set(directory.map((member) => member.id));
  return tasks.filter((task) => task.status !== 'done' && !active.has(task.owner_id));
}

// Unfinished tasks due up to this week's Sunday (Istanbul calendar), overdue ones included, earliest first.
export function weekDeadlines(tasks, now) {
  const today = istanbulDate(now);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const end = new Date(Date.parse(`${today}T00:00:00Z`) + ((7 - weekday) % 7) * 86400000).toISOString().slice(0, 10);
  return tasks
    .filter((task) => task.status !== 'done' && task.due_date && task.due_date <= end)
    .sort((a, b) => (a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : 0));
}

export function filterByStatus(tasks, status) {
  return status ? tasks.filter((task) => task.status === status) : tasks;
}

const foldTitle = (value) => String(value || '').normalize('NFC').trim().toLocaleLowerCase('tr');

// Deadline order: dated tasks first (earliest first), ties by title then id so the list never shuffles.
export function byDeadline(a, b) {
  const left = a.due_date || '9999';
  const right = b.due_date || '9999';
  if (left !== right) return left < right ? -1 : 1;
  return String(a.title || '').localeCompare(String(b.title || ''), 'tr') || String(a.id).localeCompare(String(b.id));
}

// One selection for İşlerim: tab, then status ('active' = not done, '' = all, or one status),
// then a Turkish case-insensitive title search; deadline order.
// Open task whose due date (YYYY-MM-DD) is before `today` (the Istanbul date).
export function isOverdueOpen(task, today) {
  return Boolean(task.due_date) && Boolean(today) && task.status !== 'done' && task.due_date < today;
}

export function overdueCount(tasks, today) {
  return tasks.filter((task) => isOverdueOpen(task, today)).length;
}

export function selectTasks(tasks, profile, { tab = 'mine', status = 'active', query = '', overdueToday = '' } = {}) {
  const tabs = taskTabs(tasks, profile);
  const inTab = tabs[tab] || tabs.mine;
  const byStatus = (status === 'active' ? inTab.filter((task) => task.status !== 'done') : filterByStatus(inTab, status))
    .filter((task) => !overdueToday || isOverdueOpen(task, overdueToday));
  const needle = foldTitle(query);
  return (needle ? byStatus.filter((task) => foldTitle(task.title).includes(needle)) : byStatus).sort(byDeadline);
}
