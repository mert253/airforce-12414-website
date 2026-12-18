-- Invitation acceptance, member updates and the auth user lookup: the SQL functions the
-- server API calls with the secret key, and that clients must never be able to call.
begin;
create extension if not exists pgtap with schema extensions;
\ir _helpers.psql

select plan(33);

-- Setup (as postgres): only the members created here count as active.
update public.members set season = app.current_season() - 1;
select tests.create_member('i-admin@example.test', '{admin}', '[]');

create function tests.auth_user(p_email text) returns uuid
language plpgsql
as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email, '',
          now(), '{"provider":"email","providers":["email"]}', '{}', now(), now());
  return v_id;
end;
$$;

create function tests.invite(p_hash text, p_email text, p_expires interval default interval '7 days',
                             p_grants public.grant_kind[] default '{author}',
                             p_subteams jsonb default '[{"slug":"mekanik","isLead":true}]')
returns uuid
language sql
as $$
  insert into public.invitations (email, display_name, subteams, grants, token_hash, expires_at, created_by)
  values (p_email, 'Davetli', p_subteams, p_grants, p_hash, now() + p_expires, tests.member_id('i-admin@example.test'))
  returning id
$$;

create table tests.ids (name text primary key, id uuid not null);
insert into tests.ids values ('yeni', tests.auth_user('i-yeni@example.test'));
select tests.invite('hash-yeni', 'i-yeni@example.test');

-- Clients cannot call the API's functions.
select tests.as_anon();
select throws_ok($$ select public.accept_invitation('hash-yeni', 'i-yeni@example.test', gen_random_uuid()) $$,
  '42501', null, 'anon cannot execute public.accept_invitation');
select throws_ok($$ select public.find_auth_user_id('i-yeni@example.test') $$,
  '42501', null, 'anon cannot execute public.find_auth_user_id');
select throws_ok($$ select public.update_member(gen_random_uuid(), gen_random_uuid(), 'inactive') $$,
  '42501', null, 'anon cannot execute public.update_member');
select throws_ok($$ select app.accept_invitation('hash-yeni', 'i-yeni@example.test', gen_random_uuid()) $$,
  '42501', null, 'anon cannot execute app.accept_invitation');
select tests.as_member(tests.member_id('i-admin@example.test'));
select throws_ok($$ select public.accept_invitation('hash-yeni', 'i-yeni@example.test', gen_random_uuid()) $$,
  '42501', null, 'authenticated cannot execute public.accept_invitation');
select throws_ok($$ select public.find_auth_user_id('i-yeni@example.test') $$,
  '42501', null, 'authenticated cannot execute public.find_auth_user_id');
select throws_ok($$ select public.update_member(gen_random_uuid(), gen_random_uuid(), 'inactive') $$,
  '42501', null, 'authenticated cannot execute public.update_member');
select throws_ok($$ select app.update_member(gen_random_uuid(), gen_random_uuid(), 'inactive') $$,
  '42501', null, 'authenticated cannot execute app.update_member');
select tests.as_postgres();

-- service_role may call the wrappers.
select ok(has_function_privilege('service_role', 'public.accept_invitation(text, text, uuid)', 'execute'),
  'service_role can execute public.accept_invitation');
select ok(has_function_privilege('service_role', 'public.find_auth_user_id(text)', 'execute'),
  'service_role can execute public.find_auth_user_id');
select ok(has_function_privilege('service_role',
  'public.update_member(uuid, uuid, text, public.grant_kind[], jsonb)', 'execute'),
  'service_role can execute public.update_member');

-- find_auth_user_id
select is(public.find_auth_user_id(' I-Yeni@Example.TEST '), (select id from tests.ids where name = 'yeni'),
  'find_auth_user_id matches the address case-insensitively');
select is(public.find_auth_user_id('nobody@example.test'), null, 'find_auth_user_id returns null for an unknown address');

-- accept_invitation: refusals
select throws_ok($$ select app.accept_invitation('no-such-hash', 'i-yeni@example.test', (select id from tests.ids where name = 'yeni')) $$,
  'P0001', 'invite_not_found', 'unknown hash raises invite_not_found');
select throws_ok($$ select app.accept_invitation('hash-yeni', 'baska@example.test', (select id from tests.ids where name = 'yeni')) $$,
  'P0001', 'email_mismatch', 'another address raises email_mismatch');
select tests.invite('hash-eski', 'i-yeni@example.test', interval '-1 minute');
select throws_ok($$ select app.accept_invitation('hash-eski', 'i-yeni@example.test', (select id from tests.ids where name = 'yeni')) $$,
  'P0001', 'invite_expired', 'expired invitation raises invite_expired');
select tests.invite('hash-iptal', 'i-yeni@example.test', interval '-1 minute');
update public.invitations set revoked_at = now() where token_hash = 'hash-iptal';
select throws_ok($$ select app.accept_invitation('hash-iptal', 'i-yeni@example.test', (select id from tests.ids where name = 'yeni')) $$,
  'P0001', 'invite_revoked', 'revoked beats expired');

-- accept_invitation: success, then the same hash again
select lives_ok($$ select app.accept_invitation('hash-yeni', 'I-Yeni@example.test', (select id from tests.ids where name = 'yeni')) $$,
  'accept_invitation succeeds once');
select is((select status from public.members where email = 'i-yeni@example.test'), 'active', 'accepted member is active');
select is((select season from public.members where email = 'i-yeni@example.test'), app.current_season(),
  'accepted member belongs to the current season');
select is((select array_agg(subteam || ':' || is_lead) from public.subteam_members
            where member_id = tests.member_id('i-yeni@example.test')), array['mekanik:true'],
  'accepted member gets the invitation subteams');
select is((select array_agg("grant"::text) from public.member_grants
            where member_id = tests.member_id('i-yeni@example.test')), array['author'],
  'accepted member gets the invitation grants');
select ok((select used_at is not null and used_by = tests.member_id('i-yeni@example.test')
             from public.invitations where token_hash = 'hash-yeni'), 'used_at and used_by are written');
select is((select count(*)::int from public.audit_log where action = 'invite.accept'
            and target_id = (select id::text from public.invitations where token_hash = 'hash-yeni')), 1,
  'invite.accept is audited');
select throws_ok($$ select app.accept_invitation('hash-yeni', 'i-yeni@example.test', (select id from tests.ids where name = 'yeni')) $$,
  'P0001', 'invite_used', 'the same hash a second time raises invite_used');

-- Re-invite replaces subteams and grants.
select tests.invite('hash-yeniden', 'i-yeni@example.test', interval '7 days', '{media,pm}', '[{"slug":"elektrik","isLead":false}]');
select app.accept_invitation('hash-yeniden', 'i-yeni@example.test', (select id from tests.ids where name = 'yeni'));
select is((select array_agg("grant"::text order by "grant"::text) from public.member_grants
            where member_id = tests.member_id('i-yeni@example.test')), array['media', 'pm'],
  're-invite replaces the grants');
select is((select array_agg(subteam) from public.subteam_members
            where member_id = tests.member_id('i-yeni@example.test')), array['elektrik'],
  're-invite replaces the subteams');

-- update_member
select app.update_member(tests.member_id('i-admin@example.test'), tests.member_id('i-yeni@example.test'), 'inactive');
select ok((select status = 'inactive' and deactivated_at is not null from public.members where email = 'i-yeni@example.test'),
  'update_member deactivates and writes deactivated_at');
select app.update_member(tests.member_id('i-admin@example.test'), tests.member_id('i-yeni@example.test'), 'active');
select ok((select status = 'active' and deactivated_at is null from public.members where email = 'i-yeni@example.test'),
  'update_member reactivates and clears deactivated_at');
select throws_ok($$ select app.update_member(tests.member_id('i-admin@example.test'), tests.member_id('i-admin@example.test'),
                                             null, '{mentor}') $$,
  'P0001', 'last_admin', 'update_member cannot drop the last admin grant');
select lives_ok($$ select app.update_member(tests.member_id('i-admin@example.test'), tests.member_id('i-admin@example.test'),
                                            null, '{admin,mentor}', '[{"slug":"yazilim","isLead":true}]') $$,
  'update_member keeps the admin grant while replacing the set');
select is((select array_agg("grant"::text order by "grant"::text) from public.member_grants
            where member_id = tests.member_id('i-admin@example.test')), array['admin', 'mentor'],
  'update_member replaced the grants');
select throws_ok($$ select app.update_member(tests.member_id('i-admin@example.test'), gen_random_uuid(), 'inactive') $$,
  'P0001', 'member_not_found', 'update_member on an unknown member raises member_not_found');

select * from finish();
rollback;
