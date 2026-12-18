// Plan 02 Task 7: the pm "Bekleyen işler" screen's selectors (tasks.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupBlockers, handoverNeeded, weekDeadlines } from './tasks.js';

test('one mechanical drawing blocking electrical and software shows waitingCount 2', () => {
  const rows = [
    { task_id: 'e1', subteam: 'elektrik', due_date: '2027-01-20', blocking_task_id: 'm1', blocking_title: 'Şasi çizimi', blocking_subteam: 'mekanik', blocking_owner_id: 'o1', reason: 'dependency' },
    { task_id: 'y1', subteam: 'yazilim', due_date: '2027-01-15', blocking_task_id: 'm1', blocking_title: 'Şasi çizimi', blocking_subteam: 'mekanik', blocking_owner_id: 'o1', reason: 'dependency' },
    { task_id: 'e2', subteam: 'elektrik', due_date: null, blocking_task_id: 'x1', blocking_title: 'Tek iş', blocking_subteam: 'yazilim', blocking_owner_id: 'o2', reason: 'dependency' },
  ];
  const groups = groupBlockers(rows, { o1: 'Ayşe', o2: 'Can' });
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0], {
    blockingTaskId: 'm1', blockingTitle: 'Şasi çizimi', blockingSubteam: 'mekanik', blockingOwnerId: 'o1',
    blockingOwnerName: 'Ayşe', waitingCount: 2, waitingSubteams: ['elektrik', 'yazilim'], oldestDue: '2027-01-15',
  });
  assert.equal(groups[1].waitingCount, 1);
  assert.equal(groups[1].oldestDue, null);
});

test('blockers sort by waiting count then earliest due; rows without a blocking task are skipped', () => {
  const row = (task, blocking, due) => ({ task_id: task, subteam: 'elektrik', due_date: due, blocking_task_id: blocking, blocking_title: blocking, blocking_subteam: 'mekanik', blocking_owner_id: null });
  const groups = groupBlockers([row('a', 'b1', '2027-02-01'), row('b', 'b2', '2027-01-10'), row('c', null, '2027-01-01')], {});
  assert.deepEqual(groups.map((g) => g.blockingTaskId), ['b2', 'b1']);
  assert.equal(groups[0].blockingOwnerName, '');
});

test('tasks of inactive owners are listed for handover', () => {
  const directory = [{ id: 'active' }];
  const tasks = [
    { id: 1, owner_id: 'active', status: 'open' },
    { id: 2, owner_id: 'gone', status: 'in_progress' },
    { id: 3, owner_id: 'gone', status: 'done' },
  ];
  assert.deepEqual(handoverNeeded(tasks, directory).map((t) => t.id), [2]);
});

test('weekDeadlines lists unfinished tasks due by Sunday (Istanbul), earliest first, overdue included', () => {
  // 2027-01-13 23:30 UTC is already Thursday 02:30 in Istanbul; that week ends Sunday 2027-01-17.
  const now = new Date('2027-01-13T23:30:00Z');
  const tasks = [
    { id: 'sun', status: 'open', due_date: '2027-01-17' },
    { id: 'mon', status: 'open', due_date: '2027-01-18' },
    { id: 'late', status: 'waiting', due_date: '2027-01-05' },
    { id: 'done', status: 'done', due_date: '2027-01-14' },
    { id: 'none', status: 'open', due_date: null },
    { id: 'thu', status: 'review', due_date: '2027-01-14' },
  ];
  assert.deepEqual(weekDeadlines(tasks, now).map((t) => t.id), ['late', 'thu', 'sun']);
});
