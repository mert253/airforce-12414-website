-- Identity and authorization: RLS on the member tables, the app.* helpers,
-- member_directory() and the last-admin guard.
begin;
create extension if not exists pgtap with schema extensions;
\ir _helpers.psql

select plan(56);

-- Setup (as postgres). Seed members are moved to the previous season so that only the
-- members created here count as active; everything is rolled back at the end.
update public.members set season = app.current_season() - 1;
select tests.create_member('t-admin@example.test', '{admin}', '[]');
select tests.create_member('t-yazar@example.test', '{author}', '[{"slug":"yazilim","isLead":false}]');
select tests.create_member('t-lider@example.test', '{}', '[{"slug":"elektrik","isLead":true}]');
insert into public.invitations (email, display_name, token_hash, expires_at, created_by)
values ('t-davet@example.test', 'Davetli', 'test-token-hash', now() + interval '7 days',
        tests.member_id('t-admin@example.test'));
insert into public.audit_log (actor, action, target_type, target_id)
values (tests.member_id('t-admin@example.test'), 'test.setup', 'member', 'x');

-- RLS is on for every identity table.
select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
      and c.relname in ('settings', 'subteams', 'members', 'subteam_members', 'member_grants',
                        'invitations', 'audit_log')),
  0, 'rls is enabled on every identity table');

-- anon reads nothing
select tests.as_anon();
select throws_ok($$ select count(*) from public.members $$, '42501', null, 'anon reads nothing: members');
select throws_ok($$ select count(*) from public.invitations $$, '42501', null, 'anon reads nothing: invitations');
select throws_ok($$ select count(*) from public.audit_log $$, '42501', null, 'anon reads nothing: audit_log');
select throws_ok($$ select count(*) from public.member_grants $$, '42501', null, 'anon reads nothing: member_grants');
select throws_ok($$ select count(*) from public.subteam_members $$, '42501', null, 'anon reads nothing: subteam_members');
select throws_ok($$ select count(*) from public.subteams $$, '42501', null, 'anon reads nothing: subteams');
select throws_ok($$ select count(*) from public.settings $$, '42501', null, 'anon reads nothing: settings');
select throws_ok($$ select * from public.member_directory() $$, '42501', null,
  'anon cannot call member_directory');

-- member reads own row only
select tests.as_member(tests.member_id('t-yazar@example.test'));
select is((select count(*)::int from public.members), 1, 'member reads own row only: one row');
select is((select email from public.members), 't-yazar@example.test', 'member reads own row only: own email');
select is((select count(*)::int from public.member_grants), 1, 'member reads only own grants');
select is((select count(*)::int from public.subteam_members), 1, 'member reads only own subteams');
select is((select count(*)::int from public.invitations), 0, 'member cannot read invitations');
select is((select count(*)::int from public.audit_log), 0, 'member cannot read audit_log');

-- admin reads everything
select tests.as_member(tests.member_id('t-admin@example.test'));
select ok((select count(*) from public.members) >= 3, 'admin reads all members');
select is((select count(*)::int from public.invitations), 1, 'admin reads invitations');

-- member directory hides email
select is(
  (select array(select u.name from unnest(p.proargnames, p.proargmodes) with ordinality as u(name, mode, ord)
                 where u.mode = 't' order by u.ord)
     from pg_proc p where p.oid = 'public.member_directory()'::regprocedure),
  array['id', 'display_name', 'subteams']::text[],
  'member directory hides email: columns are id, display_name, subteams');
select tests.as_member(tests.member_id('t-yazar@example.test'));
select is((select count(*)::int from public.member_directory()), 3,
  'member directory lists only active members of the current season');
select is(
  (select subteams from public.member_directory() where id = tests.member_id('t-lider@example.test')),
  '[{"slug":"elektrik","isLead":true}]'::jsonb,
  'member directory shows subteams with the lead flag');

-- inactive member with valid jwt reads nothing
select tests.as_postgres();
update public.members set status = 'inactive', deactivated_at = now()
 where id = tests.member_id('t-yazar@example.test');
select tests.as_member(tests.member_id('t-yazar@example.test'));
select is((select count(*)::int from public.member_directory()), 0,
  'inactive member with valid jwt reads nothing: directory');
select is(app.is_active_member(), false, 'inactive member with valid jwt reads nothing: not active');
select is((select count(*)::int from public.members), 0, 'inactive member with valid jwt reads nothing: members');
select is((select count(*)::int from public.member_grants), 0,
  'inactive member with valid jwt reads nothing: member_grants');
select is((select count(*)::int from public.subteam_members), 0,
  'inactive member with valid jwt reads nothing: subteam_members');
select is(app.has_grant('author'), false, 'inactive member has no grants');
select tests.as_postgres();
update public.members set status = 'active', deactivated_at = null
 where id = tests.member_id('t-yazar@example.test');

-- wrong season reads nothing
update public.members set season = 2026 where id = tests.member_id('t-yazar@example.test');
select tests.as_member(tests.member_id('t-yazar@example.test'));
select is(app.is_active_member(), false, 'wrong season reads nothing: not active');
select is(app.has_grant('author'), false, 'wrong season reads nothing: no grants');
select is((select count(*)::int from public.members), 0, 'wrong season reads nothing: members');
select tests.as_postgres();
update public.members set season = app.current_season() where id = tests.member_id('t-yazar@example.test');

-- clients cannot write identity tables (even an admin, without the secret key)
select tests.as_member(tests.member_id('t-admin@example.test'));
select throws_ok($$ insert into public.members (id, email, display_name, season)
                    values (gen_random_uuid(), 'x@example.test', 'X', 2027) $$,
  '42501', null, 'clients cannot write identity tables: insert members');
select throws_ok($$ update public.members set display_name = 'X' $$,
  '42501', null, 'clients cannot write identity tables: update members');
select throws_ok($$ delete from public.members $$,
  '42501', null, 'clients cannot write identity tables: delete members');
select throws_ok($$ insert into public.member_grants (member_id, "grant")
                    values (tests.member_id('t-yazar@example.test'), 'admin') $$,
  '42501', null, 'clients cannot write identity tables: insert member_grants');
select throws_ok($$ update public.member_grants set "grant" = 'admin' $$,
  '42501', null, 'clients cannot write identity tables: update member_grants');
select throws_ok($$ delete from public.member_grants $$,
  '42501', null, 'clients cannot write identity tables: delete member_grants');
select throws_ok($$ insert into public.subteam_members (member_id, subteam)
                    values (tests.member_id('t-admin@example.test'), 'mekanik') $$,
  '42501', null, 'clients cannot write identity tables: insert subteam_members');
select throws_ok($$ update public.subteam_members set is_lead = true $$,
  '42501', null, 'clients cannot write identity tables: update subteam_members');
select throws_ok($$ delete from public.subteam_members $$,
  '42501', null, 'clients cannot write identity tables: delete subteam_members');
select throws_ok($$ insert into public.invitations (email, display_name, token_hash, expires_at)
                    values ('y@example.test', 'Y', 'h', now()) $$,
  '42501', null, 'clients cannot write identity tables: insert invitations');
select throws_ok($$ update public.invitations set revoked_at = now() $$,
  '42501', null, 'clients cannot write identity tables: update invitations');
select throws_ok($$ delete from public.invitations $$,
  '42501', null, 'clients cannot write identity tables: delete invitations');
select throws_ok($$ insert into public.audit_log (action) values ('forged') $$,
  '42501', null, 'clients cannot write audit_log');
select throws_ok($$ update public.settings set value = '2026' $$,
  '42501', null, 'clients cannot write settings');
select throws_ok($$ insert into public.subteams (slug, name_tr, name_en, sort) values ('x', 'X', 'X', 9) $$,
  '42501', null, 'clients cannot write subteams');
select tests.as_anon();
select throws_ok($$ insert into public.members (id, email, display_name, season)
                    values (gen_random_uuid(), 'z@example.test', 'Z', 2027) $$,
  '42501', null, 'anon cannot write members');

-- last admin cannot be removed
select tests.as_postgres();
select throws_ok($$ delete from public.member_grants where "grant" = 'admin' $$,
  'P0001', 'last_admin', 'last admin cannot be removed: deleting the admin grant');
select throws_ok($$ update public.members set status = 'inactive'
                    where id = tests.member_id('t-admin@example.test') $$,
  'P0001', 'last_admin', 'last admin cannot be removed: deactivating the admin');
select tests.create_member('t-admin2@example.test', '{admin}', '[]');
select lives_ok($$ delete from public.member_grants
                   where "grant" = 'admin' and member_id = tests.member_id('t-admin@example.test') $$,
  'last admin cannot be removed: works once a second admin exists');
select is(
  (select count(*)::int from public.member_grants
    where "grant" = 'admin' and member_id = tests.member_id('t-admin@example.test')),
  0, 'the first admin grant is gone');
select throws_ok($$ update public.members set status = 'inactive'
                    where id = tests.member_id('t-admin2@example.test') $$,
  'P0001', 'last_admin', 'the remaining admin is now the last one');

-- lead helper
select tests.as_member(tests.member_id('t-lider@example.test'));
select is(app.leads_subteam('elektrik'), true, 'lead helper: leads elektrik');
select is(app.leads_subteam('mekanik'), false, 'lead helper: does not lead mekanik');
select is(app.in_subteam('elektrik'), true, 'in_subteam: member of elektrik');
select is(app.in_subteam('mekanik'), false, 'in_subteam: not a member of mekanik');
select tests.as_member(tests.member_id('t-yazar@example.test'));
select is(app.leads_subteam('yazilim'), false, 'lead helper: plain member is not the lead');
select tests.as_postgres();
update public.members set status = 'inactive' where id = tests.member_id('t-lider@example.test');
select tests.as_member(tests.member_id('t-lider@example.test'));
select is(app.leads_subteam('elektrik'), false, 'lead helper: inactive lead leads nothing');

select tests.as_postgres();
select * from finish();
rollback;
