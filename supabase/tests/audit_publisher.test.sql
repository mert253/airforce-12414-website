-- audit_log for the publish desk: a publisher reads the article rows (publish and withdraw
-- requests) and nothing else; an author reads none; admin still reads everything.
begin;
create extension if not exists pgtap with schema extensions;
\ir _helpers.psql

select plan(7);

update public.members set season = app.current_season() - 1;
select tests.create_member('t-admin@example.test', '{admin}', '[]');
select tests.create_member('t-yayin@example.test', '{publisher}', '[]');
select tests.create_member('t-yazar@example.test', '{author}', '[]');
delete from public.audit_log;
insert into public.audit_log (actor, action, target_type, target_id, details) values
  (tests.member_id('t-yayin@example.test'), 'publish.request', 'article', gen_random_uuid()::text, '{"lang":"tr"}'),
  (tests.member_id('t-yayin@example.test'), 'withdraw.request', 'article', gen_random_uuid()::text, '{"lang":"tr"}'),
  (tests.member_id('t-admin@example.test'), 'invite.create', 'invitation', gen_random_uuid()::text, '{}'),
  (tests.member_id('t-admin@example.test'), 'member.update', 'member', gen_random_uuid()::text, '{}');

select tests.as_member(tests.member_id('t-yayin@example.test'));
select is((select count(*)::int from public.audit_log), 2, 'publisher reads the article rows');
select is((select count(*)::int from public.audit_log where target_type <> 'article'), 0,
  'publisher reads no other audit rows');
select throws_ok($$ insert into public.audit_log (action, target_type) values ('forged', 'article') $$,
  '42501', null, 'publisher cannot write audit_log');

select tests.as_member(tests.member_id('t-yazar@example.test'));
select is((select count(*)::int from public.audit_log), 0, 'author reads no audit rows');
select is((select count(*)::int from public.audit_log where target_type = 'article'), 0,
  'author reads no article audit rows');

select tests.as_member(tests.member_id('t-admin@example.test'));
select is((select count(*)::int from public.audit_log), 4, 'admin reads every audit row');

select tests.as_anon();
select throws_ok($$ select count(*) from public.audit_log $$, '42501', null, 'anon reads nothing');

select * from finish();
rollback;
