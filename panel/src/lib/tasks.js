// Task vocabulary shared by screens. Plan 02 Task 4 adds the cycle check, allowed status changes
// and validation here; only the status words are needed so far.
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

// Who may create tasks (the insert policy is can_manage_subteam): leads, pm and admin.
export function canCreateTasks(profile) {
  return has(profile, 'pm') || has(profile, 'admin') || (profile.subteams || []).some((team) => team.isLead);
}

export function filterByStatus(tasks, status) {
  return status ? tasks.filter((task) => task.status === status) : tasks;
}
