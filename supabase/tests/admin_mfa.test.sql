-- Two-step sign-in: an admin session without aal2 reads nothing; other members are unaffected.
begin;
create extension if not exists pgtap with schema extensions;
\ir _helpers.psql

select plan(18);

update public.members set season = app.current_season() - 1;
select tests.create_member('m-admin@example.test', '{admin,publisher,media}', '[{"slug":"yazilim","isLead":true}]');
select tests.create_member('m-uye@example.test', '{author}', '[]');
select tests.create_member('m-kapali@example.test', '{admin}', '[]');
update public.members set status = 'inactive' where email = 'm-kapali@example.test';

-- password only
select tests.as_member(tests.member_id('m-admin@example.test'), 'aal1');
select ok(public.mfa_required(), 'an admin with a password-only session owes the second step');
select is((select count(*)::int from public.members), 0, 'aal1 admin reads no members, not even the own row');
select is((select count(*)::int from public.member_grants), 0, 'aal1 admin reads no grants');
select is((select count(*)::int from public.audit_log), 0, 'aal1 admin reads no audit rows');
select is((select count(*)::int from public.member_directory()), 0, 'aal1 admin gets an empty directory');
select is((select count(*)::int from public.subteams), 0, 'aal1 admin reads no subteams');
select ok(not app.has_grant('publisher'), 'the other grants of an aal1 admin do not work either');
select ok(not app.leads_subteam('yazilim'), 'an aal1 admin leads no subteam');
select throws_ok($$ insert into public.tasks (title, subteam, owner_id, done_criteria, due_date)
                    values ('x', 'yazilim', auth.uid(), 'x', current_date) $$,
  '42501', null, 'aal1 admin cannot write');

-- a token without the claim counts as aal1
select set_config('request.jwt.claims',
  json_build_object('sub', tests.member_id('m-admin@example.test'), 'role', 'authenticated')::text, true);
select ok(public.mfa_required(), 'a missing aal claim counts as password-only');

-- second step done
select tests.as_member(tests.member_id('m-admin@example.test'), 'aal2');
select ok(not public.mfa_required(), 'aal2 admin owes nothing');
select ok((select count(*) from public.members) >= 3, 'aal2 admin reads all members');
select ok(app.has_grant('publisher'), 'aal2 admin has the other grants');

-- everyone else signs in with the password alone
select tests.as_member(tests.member_id('m-uye@example.test'), 'aal1');
select ok(not public.mfa_required(), 'a member without the admin grant owes nothing');
select is((select count(*)::int from public.members), 1, 'a member reads the own row with aal1');

-- an inactive admin is reported as inactive, not as "second step missing"
select tests.as_member(tests.member_id('m-kapali@example.test'), 'aal1');
select ok(not public.mfa_required(), 'an inactive admin is not asked for a second step');
select is((select count(*)::int from public.members), 0, 'an inactive admin reads nothing');

select tests.as_anon();
select throws_ok($$ select public.mfa_required() $$, '42501', null, 'anon cannot call mfa_required');

select * from finish();
rollback;
