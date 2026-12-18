-- Daily work (20261228000100_daily_work.sql): tasks, dependencies, cross-team waiting,
-- meetings, RSVPs, attendance, announcements and the resource shelf.
begin;
create extension if not exists pgtap with schema extensions;
\ir _helpers.psql

select plan(68);

-- Setup (as postgres). Seed members drop out of the current season so they do not interfere.
update public.members set season = app.current_season() - 1;
select tests.create_member('d-uye@example.test', '{}', '[{"slug":"elektrik"}]');
select tests.create_member('d-elider@example.test', '{}', '[{"slug":"elektrik","isLead":true}]');
select tests.create_member('d-muye@example.test', '{}', '[{"slug":"mekanik"}]');
select tests.create_member('d-mlider@example.test', '{}', '[{"slug":"mekanik","isLead":true}]');
select tests.create_member('d-yuye@example.test', '{}', '[{"slug":"yazilim"}]');
select tests.create_member('d-pm@example.test', '{pm}');

create table tests.ids (name text primary key, id uuid not null);
grant select, insert on tests.ids to authenticated;

create function tests.id(p_name text) returns uuid
language sql stable
as $$ select i.id from tests.ids i where i.name = p_name $$;

create function tests.task(p_name text, p_subteam text, p_owner text) returns uuid
language sql
as $$
  with t as (
    insert into public.tasks (title, subteam, owner_id, done_criteria, created_by)
    values (p_name, p_subteam, tests.member_id(p_owner), 'Bitti sayılır', tests.member_id('d-pm@example.test'))
    returning id)
  insert into tests.ids select p_name, id from t returning id
$$;

create function tests.meeting(p_name text, p_subteams text[]) returns uuid
language sql
as $$
  with m as (
    insert into public.meetings (title, starts_at, ends_at, location, subteams, created_by)
    values (p_name, now() + interval '2 days', now() + interval '2 days 90 minutes', 'Robotik atölyesi',
            p_subteams, tests.member_id('d-pm@example.test'))
    returning id)
  insert into tests.ids select p_name, id from m returning id
$$;

select tests.task('t-mek', 'mekanik', 'd-muye@example.test');
select tests.task('t-ele', 'elektrik', 'd-uye@example.test');
select tests.task('t-a', 'mekanik', 'd-muye@example.test');
select tests.task('t-b', 'mekanik', 'd-muye@example.test');
select tests.task('t-c', 'mekanik', 'd-muye@example.test');
select tests.task('t-d', 'mekanik', 'd-muye@example.test');
insert into public.task_helpers (task_id, member_id) values (tests.id('t-ele'), tests.member_id('d-yuye@example.test'));

-- ---------------------------------------------------------------------------
-- 1. member reads all tasks but cannot create
-- ---------------------------------------------------------------------------
select tests.as_member(tests.member_id('d-yuye@example.test'));
select is((select count(*)::int from public.tasks where id in (tests.id('t-mek'), tests.id('t-ele'))), 2,
  'member reads all tasks, including other subteams');
select is((select count(*)::int from public.task_helpers where task_id = tests.id('t-ele')), 1,
  'member reads task helpers');
select throws_ok($$ insert into public.tasks (title, subteam, owner_id, done_criteria)
                    values ('Kendi işim', 'yazilim', tests.member_id('d-yuye@example.test'), 'Bitti') $$,
  '42501', null, 'member cannot create a task');
select tests.as_anon();
select throws_ok($$ select count(*) from public.tasks $$, '42501', null, 'anon cannot read tasks');

-- ---------------------------------------------------------------------------
-- 2. lead creates task in own subteam only
-- ---------------------------------------------------------------------------
select tests.as_member(tests.member_id('d-mlider@example.test'));
select lives_ok($$
  with t as (insert into public.tasks (title, subteam, owner_id, done_criteria, due_date)
             values ('Şasi çizimi', 'mekanik', tests.member_id('d-muye@example.test'), 'Çizim onaylı', date '2027-01-10')
             returning id)
  insert into tests.ids select 't-lead', id from t $$, 'lead creates a task in own subteam');
select is((select created_by from public.tasks where id = tests.id('t-lead')),
  tests.member_id('d-mlider@example.test'), 'created_by is the caller');
select is((select status from public.tasks where id = tests.id('t-lead')), 'open', 'a new task is open');
select throws_ok($$ insert into public.tasks (title, subteam, owner_id, done_criteria)
                    values ('Kablo', 'elektrik', tests.member_id('d-uye@example.test'), 'Bitti') $$,
  '42501', null, 'mechanical lead cannot open an electrical task');
select throws_ok($$ update public.tasks set subteam = 'elektrik' where id = tests.id('t-lead') $$,
  '42501', null, 'lead cannot move a task into a subteam they do not lead');
select tests.as_member(tests.member_id('d-pm@example.test'));
select lives_ok($$ insert into public.tasks (title, subteam, owner_id, done_criteria)
                   values ('Takvim', 'proje-yonetimi', tests.member_id('d-pm@example.test'), 'Takvim paylaşıldı') $$,
  'pm creates a task in any subteam');

-- ---------------------------------------------------------------------------
-- 3. owner can change status and evidence but not due date
-- ---------------------------------------------------------------------------
select tests.as_member(tests.member_id('d-uye@example.test'));
select lives_ok($$ update public.tasks set status = 'in_progress', evidence_url = 'https://example.test/kanit'
                   where id = tests.id('t-ele') $$, 'owner changes status and evidence');
select is((select status || ' ' || evidence_url from public.tasks where id = tests.id('t-ele')),
  'in_progress https://example.test/kanit', 'status and evidence were saved');
select throws_ok($$ update public.tasks set due_date = date '2027-02-01' where id = tests.id('t-ele') $$,
  'P0001', 'field_not_allowed', 'owner cannot change the due date');
select throws_ok($$ update public.tasks set title = 'Başka' where id = tests.id('t-ele') $$,
  'P0001', 'field_not_allowed', 'owner cannot change the title');
select throws_ok($$ insert into public.task_helpers (task_id, member_id)
                    values (tests.id('t-ele'), tests.member_id('d-muye@example.test')) $$,
  '42501', null, 'owner cannot add helpers');
select tests.as_member(tests.member_id('d-yuye@example.test'));
select lives_ok($$ update public.tasks set status = 'review' where id = tests.id('t-ele') $$,
  'helper changes status');
select tests.as_member(tests.member_id('d-muye@example.test'));
update public.tasks set status = 'done' where id = tests.id('t-ele');
select tests.as_postgres();
select is((select status from public.tasks where id = tests.id('t-ele')), 'review',
  'a member who neither owns nor helps leaves the task unchanged');
select tests.as_member(tests.member_id('d-elider@example.test'));
select lives_ok($$ update public.tasks set due_date = date '2027-02-01', status = 'in_progress'
                   where id = tests.id('t-ele') $$, 'lead changes any field');
select tests.as_member(tests.member_id('d-uye@example.test'));
update public.tasks set status = 'done' where id = tests.id('t-ele');
select ok((select done_at is not null from public.tasks where id = tests.id('t-ele')), 'done sets done_at');
update public.tasks set status = 'in_progress' where id = tests.id('t-ele');
select ok((select done_at is null from public.tasks where id = tests.id('t-ele')), 'reopening clears done_at');

-- ---------------------------------------------------------------------------
-- 4. dependency cycle is rejected (A→B, B→C, C→A)
-- ---------------------------------------------------------------------------
select tests.as_member(tests.member_id('d-mlider@example.test'));
select lives_ok($$ insert into public.task_dependencies (task_id, depends_on) values (tests.id('t-a'), tests.id('t-b')) $$,
  'A depends on B');
select lives_ok($$ insert into public.task_dependencies (task_id, depends_on) values (tests.id('t-b'), tests.id('t-c')) $$,
  'B depends on C');
select throws_ok($$ insert into public.task_dependencies (task_id, depends_on) values (tests.id('t-c'), tests.id('t-a')) $$,
  'P0001', 'dependency_cycle', 'C depending on A closes a cycle and is rejected');
select throws_ok($$ insert into public.task_dependencies (task_id, depends_on) values (tests.id('t-a'), tests.id('t-a')) $$,
  '23514', null, 'a task cannot depend on itself');
select throws_ok($$ insert into public.task_dependencies (task_id, depends_on) values (tests.id('t-ele'), tests.id('t-a')) $$,
  '42501', null, 'mechanical lead cannot add a dependency to an electrical task');

-- ---------------------------------------------------------------------------
-- 5. waiting needs a reason
-- ---------------------------------------------------------------------------
select throws_ok($$ update public.tasks set status = 'waiting' where id = tests.id('t-d') $$,
  'P0001', 'waiting_needs_reason', 'waiting without a subteam or an open dependency is rejected');
select lives_ok($$ update public.tasks set status = 'waiting' where id = tests.id('t-a') $$,
  'waiting on an open dependency is allowed');
select lives_ok($$ update public.tasks set status = 'waiting', waiting_on_subteam = 'elektrik' where id = tests.id('t-d') $$,
  'waiting on another subteam is allowed');

-- ---------------------------------------------------------------------------
-- 6. cross_team_waiting lists electrical task blocked by open mechanical task
--    and drops it when mechanical is done
-- ---------------------------------------------------------------------------
select tests.as_member(tests.member_id('d-elider@example.test'));
select lives_ok($$ insert into public.task_dependencies (task_id, depends_on) values (tests.id('t-ele'), tests.id('t-mek')) $$,
  'electrical lead makes the electrical task depend on the mechanical one');
select tests.as_member(tests.member_id('d-yuye@example.test'));
select results_eq(
  $$ select task_id, subteam, blocked_subteam, blocking_task_id, blocking_subteam, blocking_owner_id, reason
       from public.cross_team_waiting where task_id = tests.id('t-ele') $$,
  $$ values (tests.id('t-ele'), 'elektrik'::text, 'elektrik'::text, tests.id('t-mek'), 'mekanik'::text,
             tests.member_id('d-muye@example.test'), 'dependency'::text) $$,
  'the electrical task is listed as blocked by the open mechanical task');
select results_eq(
  $$ select blocking_task_id, blocking_subteam, reason from public.cross_team_waiting where task_id = tests.id('t-d') $$,
  $$ values (null::uuid, 'elektrik'::text, 'waiting_on'::text) $$,
  'a task waiting on another subteam is listed');
select is((select count(*)::int from public.cross_team_waiting where task_id = tests.id('t-a')), 0,
  'a dependency inside the same subteam is not cross-team');
select tests.as_member(tests.member_id('d-mlider@example.test'));
update public.tasks set status = 'done' where id = tests.id('t-mek');
select tests.as_member(tests.member_id('d-yuye@example.test'));
select is((select count(*)::int from public.cross_team_waiting where task_id = tests.id('t-ele')), 0,
  'the electrical task drops out once the mechanical task is done');

-- ---------------------------------------------------------------------------
-- 7. uninvited member cannot see subteam meeting
-- ---------------------------------------------------------------------------
select tests.as_postgres();
select tests.meeting('m-mek', '{mekanik}');
select tests.meeting('m-all', '{}');
select tests.meeting('m-cancel', '{}');
update public.meetings set cancelled_at = now(), cancel_reason = 'Atölye kapalı' where id = tests.id('m-cancel');

select tests.as_member(tests.member_id('d-uye@example.test'));
select is((select count(*)::int from public.meetings where id = tests.id('m-mek')), 0,
  'electrical member cannot see a mechanical meeting');
select is((select count(*)::int from public.meetings where id = tests.id('m-all')), 1,
  'every member sees a whole-team meeting');
select tests.as_member(tests.member_id('d-muye@example.test'));
select is((select count(*)::int from public.meetings where id = tests.id('m-mek')), 1,
  'mechanical member sees the mechanical meeting');
select tests.as_member(tests.member_id('d-pm@example.test'));
select is((select count(*)::int from public.meetings where id = tests.id('m-mek')), 1, 'pm sees every meeting');
select tests.as_member(tests.member_id('d-elider@example.test'));
select throws_ok($$ insert into public.meetings (title, starts_at, ends_at, location, subteams)
                    values ('Mekanik', now(), now() + interval '1 hour', 'Atölye', '{mekanik}') $$,
  '42501', null, 'electrical lead cannot create a mechanical meeting');
select throws_ok($$ insert into public.meetings (title, starts_at, ends_at, location)
                    values ('Herkes', now(), now() + interval '1 hour', 'Atölye') $$,
  '42501', null, 'a lead cannot create a whole-team meeting');
select lives_ok($$ insert into public.meetings (title, starts_at, ends_at, location, subteams)
                   values ('Elektrik', now(), now() + interval '1 hour', 'Atölye', '{elektrik}') $$,
  'electrical lead creates an electrical meeting');

-- ---------------------------------------------------------------------------
-- 8. member answers own rsvp only; cancelled meeting refuses rsvp
-- ---------------------------------------------------------------------------
select tests.as_member(tests.member_id('d-uye@example.test'));
select lives_ok($$ insert into public.meeting_rsvps (meeting_id, member_id, response)
                   values (tests.id('m-all'), tests.member_id('d-uye@example.test'), 'yes') $$,
  'member answers own rsvp');
select lives_ok($$ update public.meeting_rsvps set response = 'maybe' where meeting_id = tests.id('m-all') $$,
  'member changes own rsvp');
select throws_ok($$ insert into public.meeting_rsvps (meeting_id, member_id, response)
                    values (tests.id('m-all'), tests.member_id('d-muye@example.test'), 'no') $$,
  '42501', null, 'member cannot answer for someone else');
select throws_ok($$ insert into public.meeting_rsvps (meeting_id, member_id, response)
                    values (tests.id('m-mek'), tests.member_id('d-uye@example.test'), 'yes') $$,
  '42501', null, 'member cannot answer a meeting they are not invited to');
select throws_ok($$ insert into public.meeting_rsvps (meeting_id, member_id, response)
                    values (tests.id('m-cancel'), tests.member_id('d-uye@example.test'), 'yes') $$,
  'P0001', 'meeting_cancelled', 'a cancelled meeting refuses rsvps');
select tests.as_member(tests.member_id('d-muye@example.test'));
insert into public.meeting_rsvps (meeting_id, member_id, response)
values (tests.id('m-all'), tests.member_id('d-muye@example.test'), 'no');
select is((select count(*)::int from public.meeting_rsvps where meeting_id = tests.id('m-all')), 1,
  'member sees only own rsvp');
select tests.as_member(tests.member_id('d-elider@example.test'));
select is((select array_agg(member_id) from public.meeting_rsvps where meeting_id = tests.id('m-all')),
  array[tests.member_id('d-uye@example.test')], 'lead sees the rsvps of own subteam only');
select tests.as_member(tests.member_id('d-pm@example.test'));
select is((select count(*)::int from public.meeting_rsvps where meeting_id = tests.id('m-all')), 2, 'pm sees every rsvp');

-- ---------------------------------------------------------------------------
-- 9. time change clears rsvps
-- ---------------------------------------------------------------------------
select lives_ok($$ update public.meetings set agenda = 'Robot tartımı' where id = tests.id('m-all') $$,
  'pm edits the agenda of a whole-team meeting');
select tests.as_postgres();
select is((select count(*)::int from public.meeting_rsvps where meeting_id = tests.id('m-all')), 2,
  'an agenda change keeps rsvps');
select tests.as_member(tests.member_id('d-pm@example.test'));
update public.meetings set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour'
 where id = tests.id('m-all');
select tests.as_postgres();
select is((select count(*)::int from public.meeting_rsvps where meeting_id = tests.id('m-all')), 0,
  'a time change clears rsvps');
insert into public.meeting_rsvps (meeting_id, member_id, response)
values (tests.id('m-all'), tests.member_id('d-uye@example.test'), 'yes');
update public.meetings set location = 'Spor salonu' where id = tests.id('m-all');
select is((select count(*)::int from public.meeting_rsvps where meeting_id = tests.id('m-all')), 0,
  'a location change clears rsvps');

-- ---------------------------------------------------------------------------
-- 10. member sees own attendance only; lead marks attendance of own subteam
-- ---------------------------------------------------------------------------
insert into public.meeting_attendance (meeting_id, member_id, attended)
values (tests.id('m-all'), tests.member_id('d-muye@example.test'), true);
select tests.as_member(tests.member_id('d-elider@example.test'));
select lives_ok($$ insert into public.meeting_attendance (meeting_id, member_id, attended)
                   values (tests.id('m-all'), tests.member_id('d-uye@example.test'), false) $$,
  'lead marks attendance of own subteam');
select is((select marked_by from public.meeting_attendance
            where meeting_id = tests.id('m-all') and member_id = tests.member_id('d-uye@example.test')),
  tests.member_id('d-elider@example.test'), 'marked_by is the lead');
select throws_ok($$ insert into public.meeting_attendance (meeting_id, member_id, attended)
                    values (tests.id('m-mek'), tests.member_id('d-muye@example.test'), true) $$,
  '42501', null, 'electrical lead cannot mark a mechanical member');
select is((select count(*)::int from public.meeting_attendance where meeting_id = tests.id('m-all')), 1,
  'lead sees attendance of own subteam only');
select tests.as_member(tests.member_id('d-uye@example.test'));
select is((select count(*)::int from public.meeting_attendance where meeting_id = tests.id('m-all')), 1,
  'member sees own attendance only');
update public.meeting_attendance set attended = true where meeting_id = tests.id('m-all');
select tests.as_postgres();
select is((select attended from public.meeting_attendance
            where meeting_id = tests.id('m-all') and member_id = tests.member_id('d-uye@example.test')),
  false, 'member cannot mark own attendance');

-- ---------------------------------------------------------------------------
-- 11. future announcement is hidden until starts_at
-- ---------------------------------------------------------------------------
select tests.as_postgres();
with a as (
  insert into public.announcements (body, subteams, starts_at, ends_at) values
    ('Bugün atölye açık', '{}', now() - interval '1 hour', now() + interval '7 days'),
    ('Yarın tartım', '{}', now() + interval '1 day', now() + interval '7 days'),
    ('Mekanik toplanıyor', '{mekanik}', now() - interval '1 hour', now() + interval '7 days')
  returning id, body)
insert into tests.ids
select case body when 'Bugün atölye açık' then 'a-now' when 'Yarın tartım' then 'a-future' else 'a-mek' end, id from a;
select tests.as_member(tests.member_id('d-uye@example.test'));
select is((select array_agg(body order by body) from public.announcements
            where id in (tests.id('a-now'), tests.id('a-future'), tests.id('a-mek'))),
  array['Bugün atölye açık'], 'member sees started announcements for their audience only');
select throws_ok($$ insert into public.announcements (body, ends_at) values ('Herkese', now() + interval '1 day') $$,
  '42501', null, 'member cannot write announcements');
select lives_ok($$ insert into public.announcement_acks (announcement_id, member_id)
                   values (tests.id('a-now'), tests.member_id('d-uye@example.test')) $$,
  'member acknowledges a visible announcement');
select tests.as_member(tests.member_id('d-mlider@example.test'));
select throws_ok($$ insert into public.announcements (body, subteams, ends_at) values ('Elektrik', '{elektrik}', now() + interval '1 day') $$,
  '42501', null, 'mechanical lead cannot announce to electrical');
select lives_ok($$ insert into public.announcements (body, subteams, ends_at) values ('Mekanik', '{mekanik}', now() + interval '1 day') $$,
  'mechanical lead announces to own subteam');

-- ---------------------------------------------------------------------------
-- 12. private subteam resource hidden from other subteam
-- ---------------------------------------------------------------------------
select tests.as_member(tests.member_id('d-muye@example.test'));
select lives_ok($$
  with r as (insert into public.resources (title, url, subteam, owner_id, season, kind)
             values ('Şasi CAD', 'https://example.test/cad', 'mekanik', tests.member_id('d-muye@example.test'), 2027, 'cad')
             returning id)
  insert into tests.ids select 'r-mek', id from r $$, 'member adds a resource to own subteam');
select lives_ok($$
  with r as (insert into public.resources (title, url, owner_id, season, kind)
             values ('Kural kitabı', 'https://example.test/kurallar', tests.member_id('d-muye@example.test'), 2027, 'doc')
             returning id)
  insert into tests.ids select 'r-all', id from r $$, 'member adds a team-wide resource');
select throws_ok($$ insert into public.resources (title, url, owner_id, season)
                    values ('Eski', 'http://example.test/eski', tests.member_id('d-muye@example.test'), 2027) $$,
  '23514', null, 'resource links must be https');
select tests.as_member(tests.member_id('d-uye@example.test'));
select is((select array_agg(title) from public.resources where id in (tests.id('r-mek'), tests.id('r-all'))),
  array['Kural kitabı'], 'electrical member sees the team-wide resource but not the mechanical one');
select tests.as_member(tests.member_id('d-pm@example.test'));
select is((select count(*)::int from public.resources where id in (tests.id('r-mek'), tests.id('r-all'))), 2,
  'pm sees every resource');

select * from finish();
rollback;
