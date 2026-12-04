import test from 'node:test';
import assert from 'node:assert/strict';
import {
  statusLabel, wouldCreateCycle, allowedStatusChanges, validateTask, canManageTask, unblockedIds, taskTabs,
  filterByStatus, mergedInto, selectTasks, isOverdueOpen, overdueCount,
} from './tasks.js';

test('statusLabel gives the Turkish word for every task status', () => {
  assert.equal(statusLabel('open'), 'Açık');
  assert.equal(statusLabel('in_progress'), 'Çalışılıyor');
  assert.equal(statusLabel('waiting'), 'Bekliyor');
  assert.equal(statusLabel('review'), 'Kontrolde');
  assert.equal(statusLabel('done'), 'Tamam');
  assert.equal(statusLabel('unknown'), 'unknown');
});

const lead = { id: 'l1', grants: [], subteams: [{ slug: 'mechanical', isLead: true }] };
const owner = { id: 'o1', grants: [], subteams: [{ slug: 'mechanical', isLead: false }] };
const pm = { id: 'p1', grants: ['pm'], subteams: [] };
const task = { id: 't1', subteam: 'mechanical', owner_id: 'o1', status: 'open', helper_ids: [] };

test('wouldCreateCycle detects indirect loops', () => {
  const edges = [['a', 'b'], ['b', 'c']];
  assert.equal(wouldCreateCycle(edges, 'c', 'a'), true);
  assert.equal(wouldCreateCycle(edges, 'a', 'c'), false);
  assert.equal(wouldCreateCycle(edges, 'a', 'a'), true);
  assert.equal(wouldCreateCycle([], 'a', 'b'), false);
});

test('owner cannot mark done; lead can', () => {
  const review = { ...task, status: 'review' };
  assert.deepEqual(allowedStatusChanges(review, owner), ['in_progress']);
  assert.deepEqual(allowedStatusChanges(review, lead).sort(), ['done', 'in_progress']);
  assert.deepEqual(allowedStatusChanges(review, pm).sort(), ['done', 'in_progress']);
});

test('owner follows the allowed status transitions', () => {
  assert.deepEqual(allowedStatusChanges(task, owner), ['in_progress']);
  assert.deepEqual(allowedStatusChanges({ ...task, status: 'in_progress' }, owner).sort(), ['review', 'waiting']);
  assert.deepEqual(allowedStatusChanges({ ...task, status: 'waiting' }, owner), ['in_progress']);
  assert.deepEqual(allowedStatusChanges({ ...task, status: 'done' }, owner), []);
});

test('a member who is not the owner changes nothing', () => {
  const other = { id: 'x', grants: [], subteams: [] };
  assert.deepEqual(allowedStatusChanges(task, other), []);
  assert.equal(canManageTask(task, lead), true);
  assert.equal(canManageTask(task, owner), false);
  assert.equal(canManageTask({ ...task, subteam: 'electrical' }, lead), false);
  assert.equal(canManageTask(task, pm), true);
});

test('validateTask requires done criteria and a waiting reason', () => {
  const ok = { title: 'Kablo', owner_id: 'o1', subteam: 'electrical', done_criteria: 'Takıldı', status: 'open' };
  assert.deepEqual(validateTask(ok), {});
  const errors = validateTask({ title: ' ', owner_id: '', subteam: '', done_criteria: '' });
  assert.deepEqual(Object.keys(errors).sort(), ['done_criteria', 'owner_id', 'subteam', 'title']);
  assert.equal(errors.done_criteria, 'Bitti ölçütünü yazın.');
  assert.ok(validateTask({ ...ok, status: 'waiting' }).waiting_on_subteam);
  assert.deepEqual(validateTask({ ...ok, status: 'waiting', waiting_on_subteam: 'mechanical' }), {});
  assert.deepEqual(validateTask({ ...ok, status: 'waiting', has_open_dependency: true }), {});
  assert.ok(validateTask({ ...ok, evidence_url: 'javascript:alert(1)' }).evidence_url);
  assert.deepEqual(validateTask({ ...ok, evidence_url: 'https://example.test/a' }), {});
});

test('a waiting task whose dependencies are all done is ready to start', () => {
  const tasks = [
    { id: 'e1', status: 'waiting' }, { id: 'e2', status: 'waiting' }, { id: 'e3', status: 'open' },
    { id: 'm1', status: 'done' }, { id: 'm2', status: 'in_progress' },
  ];
  const edges = [['e1', 'm1'], ['e2', 'm1'], ['e2', 'm2'], ['e3', 'm1']];
  assert.deepEqual([...unblockedIds(tasks, edges)], ['e1']);
});

test('taskTabs splits owned, helped and team tasks', () => {
  const tasks = [
    { id: 'a', subteam: 'mechanical', owner_id: 'o1', helper_ids: [] },
    { id: 'b', subteam: 'electrical', owner_id: 'z', helper_ids: ['o1'] },
    { id: 'c', subteam: 'mechanical', owner_id: 'z', helper_ids: [] },
    { id: 'd', subteam: 'electrical', owner_id: 'z', helper_ids: [] },
  ];
  const ids = (list) => list.map((item) => item.id);
  const asOwner = taskTabs(tasks, owner);
  assert.deepEqual(ids(asOwner.mine), ['a']);
  assert.deepEqual(ids(asOwner.helping), ['b']);
  assert.equal(asOwner.team, null);
  assert.deepEqual(ids(taskTabs(tasks, lead).team), ['a', 'c']);
  assert.deepEqual(ids(taskTabs(tasks, pm).team), ['a', 'b', 'c', 'd']);
});

test('filterByStatus keeps one status, or everything', () => {
  const list = [{ status: 'open' }, { status: 'done' }];
  assert.equal(filterByStatus(list, '').length, 2);
  assert.equal(filterByStatus(list, 'done').length, 1);
});

test('mergedInto points a closed duplicate to its canonical task, and only that', () => {
  const keep = '3f2b8c1e-9a4d-4c55-8e0b-1d2a3b4c5d6e';
  assert.equal(mergedInto({ status: 'done', evidence_url: 'merged:' + keep }), keep);
  assert.equal(mergedInto({ status: 'open', evidence_url: 'merged:' + keep }), null);
  assert.equal(mergedInto({ status: 'done', evidence_url: 'https://example.test/kanit' }), null);
  assert.equal(mergedInto({ status: 'done', evidence_url: 'merged:../../panel/uyeler' }), null);
  assert.equal(mergedInto({ status: 'done', evidence_url: null }), null);
});

test('selectTasks combines tab, status and Turkish title search in deadline order', () => {
  const me = { id: 'o1', grants: [], subteams: [] };
  const mk = (id, title, due, status = 'open', owner = 'o1') => ({ id, title, due_date: due, status, owner_id: owner, helper_ids: [] });
  const tasks = [
    mk('a', 'ışık testi', null), mk('b', 'IŞIK planı', '2026-05-02'), mk('c', 'Işık kablosu', '2026-05-02'),
    mk('d', 'İş akışı', '2026-05-01', 'done'), mk('e', 'Işık başkası', '2026-05-01', 'open', 'x'),
  ];
  assert.deepEqual(selectTasks(tasks, me, { query: '  IŞIK ' }).map((t) => t.id), ['c', 'b', 'a']);
  assert.deepEqual(selectTasks(tasks, me, { status: '' }).map((t) => t.id), ['d', 'c', 'b', 'a']);
  assert.deepEqual(selectTasks(tasks, me, { status: '', query: 'İŞ' }).map((t) => t.id), ['d']);
  assert.deepEqual(selectTasks(tasks, me, { tab: 'team' }).map((t) => t.id), ['c', 'b', 'a']);
  assert.deepEqual(selectTasks(tasks, me, { query: 'yok' }), []);
});

test('overdue filter skips done, undated and due-today tasks and combines with search', () => {
  const me = { id: 'u1', grants: [], subteams: [] };
  const t = (id, title, status, due_date) => ({ id, title, status, due_date, owner_id: 'u1', helper_ids: [] });
  const tasks = [
    t('1', 'Kanat çizimi', 'open', '2027-01-09'), t('2', 'Kanat testi', 'done', '2027-01-01'),
    t('3', 'Bugün biter', 'open', '2027-01-10'), t('4', 'Tarihsiz', 'open', null), t('5', 'Gövde', 'open', '2027-01-02'),
  ];
  assert.equal(isOverdueOpen(tasks[0], '2027-01-10'), true);
  assert.equal(isOverdueOpen(tasks[1], '2027-01-10'), false);
  assert.equal(isOverdueOpen(tasks[2], '2027-01-10'), false);
  assert.equal(isOverdueOpen(tasks[3], '2027-01-10'), false);
  assert.equal(overdueCount(tasks, '2027-01-10'), 2);
  const ids = (opts) => selectTasks(tasks, me, opts).map((x) => x.id);
  assert.deepEqual(ids({ overdueToday: '2027-01-10' }), ['5', '1']);
  assert.deepEqual(ids({ overdueToday: '2027-01-10', query: 'kanat' }), ['1']);
});
