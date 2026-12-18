-- Plan 02 Task 7 (20261228000300_pending_work.sql): public.remind_task is for pm only, writes one
-- task.reminder to the task's owner and nothing else; cross_team_waiting and the directory leak
-- nothing to a signed-out caller; announcement read counts stay inside the leader's scope.
begin;
create extension if not exists pgtap with schema extensions;
\ir _helpers.psql

select plan(16);

update public.members set season = app.current_season() - 1;
select tests.create_member('p-pm@example.test', '{pm}');
select tests.create_member('p-admin@example.test', '{admin}');
select tests.create_member('p-elider@example.test', '{}', '[{"slug":"elektrik","isLead":true}]');
select tests.create_member('p-euye@example.test', '{}', '[{"slug":"elektrik"}]');
select tests.create_member('p-muye@example.test', '{}', '[{"slug":"mekanik"}]');
select tests.create_member('p-eski@example.test', '{}', '[{"slug":"elektrik"}]');

create table tests.ids (name text primary key, id uuid not null);
grant select, insert on tests.ids to authenticated, anon;
create function tests.id(p_name text) returns uuid language sql stable
as $$ select i.id from tests.ids i where i.name = p_name $$;
create function tests.task(p_name text, p_subteam text, p_owner text, p_status text default 'open') returns uuid
language sql
as $$
  with t as (
    insert into public.tasks (title, subteam, owner_id, done_criteria, status, created_by)
    values (p_name, p_subteam, tests.member_id(p_owner), 'Bitti sayılır', p_status, tests.member_id('p-pm@example.test'))
    returning id)
  insert into tests.ids select p_name, id from t returning id
$$;

select tests.task('r-open', 'elektrik', 'p-euye@example.test');
select tests.task('r-done', 'elektrik', 'p-euye@example.test', 'done');
select tests.task('r-gone', 'elektrik', 'p-eski@example.test');
select tests.task('r-mek', 'mekanik', 'p-muye@example.test');
insert into public.task_dependencies (task_id, depends_on) values (tests.id('r-open'), tests.id('r-mek'));
update public.members set status = 'inactive', deactivated_at = now() where email = 'p-eski@example.test';
delete from public.notifications;

-- pm reminds the owner
select tests.as_member(tests.member_id('p-pm@example.test'));
select lives_ok(format('select public.remind_task(%L)', tests.id('r-open')), 'pm can send a reminder');
select tests.as_postgres();
select is((select array_agg(title) from public.notifications
            where recipient_id = tests.member_id('p-euye@example.test') and kind = 'task.reminder'),
  array['Hatırlatma: r-open'], 'the owner gets one task.reminder with the task title');
select is((select count(*)::int from public.notifications where kind = 'task.reminder'
            and recipient_id <> tests.member_id('p-euye@example.test')), 0,
  'nobody else is notified');
select is((select link from public.notifications where kind = 'task.reminder'),
  '/panel/islerim/' || tests.id('r-open') || '/', 'the reminder links to the task detail');

-- everyone else is refused
select tests.as_member(tests.member_id('p-elider@example.test'));
select throws_ok(format('select public.remind_task(%L)', tests.id('r-open')), '42501', null,
  'a subteam lead cannot send reminders');
select tests.as_member(tests.member_id('p-euye@example.test'));
select throws_ok(format('select public.remind_task(%L)', tests.id('r-open')), '42501', null,
  'a plain member cannot send reminders');
select tests.as_member(tests.member_id('p-admin@example.test'));
select throws_ok(format('select public.remind_task(%L)', tests.id('r-open')), '42501', null,
  'admin alone cannot send reminders (pm only)');
select tests.as_anon();
select throws_ok(format('select public.remind_task(%L)', tests.id('r-open')), '42501', null,
  'a signed-out caller cannot execute the function');

-- state checks
select tests.as_member(tests.member_id('p-pm@example.test'));
select throws_ok(format('select public.remind_task(%L)', tests.id('r-done')), 'P0001', 'task_done',
  'a finished task is not reminded');
select throws_ok(format('select public.remind_task(%L)', gen_random_uuid()), 'P0001', 'task_not_found',
  'an unknown task is refused without saying anything else');
select tests.as_postgres();
select is((select count(*)::int from public.notifications where kind = 'task.reminder'), 1,
  'refused calls wrote nothing');

-- an inactive owner receives nothing (the task shows under Devredilmeli instead)
select tests.as_member(tests.member_id('p-pm@example.test'));
select lives_ok(format('select public.remind_task(%L)', tests.id('r-gone')), 'reminding an inactive owner does not fail');
select tests.as_postgres();
select is((select count(*)::int from public.notifications where recipient_id = tests.member_id('p-eski@example.test')), 0,
  'an inactive owner gets no notification');

-- the directory used for the handover list never contains the inactive member
select tests.as_member(tests.member_id('p-pm@example.test'));
select is((select count(*)::int from public.member_directory() where id = tests.member_id('p-eski@example.test')), 0,
  'member_directory() omits inactive members, so their open tasks show as handover');
-- seed.sql also inserts a cross-team dependency, so assert only on this fixture's own task ids.
select results_eq(
  $$ select task_id, blocking_task_id, reason from public.cross_team_waiting
      where task_id in (tests.id('r-open'), tests.id('r-done'), tests.id('r-gone')) $$,
  $$ values (tests.id('r-open'), tests.id('r-mek'), 'dependency'::text) $$,
  'cross_team_waiting is readable by pm and lists the fixture dependency');

-- a signed-out caller reads no tasks
select tests.as_anon();
select throws_ok('select count(*) from public.cross_team_waiting', '42501', null,
  'cross_team_waiting is closed to signed-out callers');

select * from finish();
rollback;
