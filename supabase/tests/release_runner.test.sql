-- Release runner: finish_release (live / failed with rollback of desired_live),
-- claim_release_check, mark_release_triggered, the narrowed supersede rule of
-- start_next_release and the system-mode role allowlist.
begin;
create extension if not exists pgtap with schema extensions;
\ir _helpers.psql

select plan(49);

-- Setup (as postgres)
update public.members set season = app.current_season() - 1;
select tests.create_member('rr-yazar@example.test', '{author}');
select tests.create_member('rr-yayin@example.test', '{publisher}');

create table tests.ids (name text primary key, id uuid not null);
create table tests.rel (name text primary key, id bigint);
create table tests.req (name text primary key, id bigint not null);
grant usage on schema tests to service_role;
grant all on tests.ids, tests.rel, tests.req to service_role;
grant select on tests.ids, tests.rel, tests.req to anon, authenticated;

create function tests.id(p_name text) returns uuid
language sql stable
as $$ select i.id from tests.ids i where i.name = p_name $$;

create function tests.rel_id(p_name text) returns bigint
language sql stable
as $$ select r.id from tests.rel r where r.name = p_name $$;

create function tests.req_id(p_name text) returns bigint
language sql stable
as $$ select r.id from tests.req r where r.name = p_name $$;

create function tests.article(p_name text, p_slug text) returns uuid
language sql
as $$
  with a as (insert into public.articles (slug, category, created_by)
             values (p_slug, 'Takımdan', tests.member_id('rr-yazar@example.test')) returning id)
  insert into tests.ids select p_name, id from a returning id
$$;

create function tests.version(p_name text, p_article text, p_lang text, p_title text) returns uuid
language sql
as $$
  with v as (
    insert into public.article_versions (article_id, lang, status, title, summary, paragraphs, publish_date,
                                         author_id, reviewed_by, reviewed_at)
    values (tests.id(p_article), p_lang, 'approved', p_title, p_title || ' özeti', array[p_title || ' metni'],
            '2026-12-20', tests.member_id('rr-yazar@example.test'), tests.member_id('rr-yayin@example.test'), now())
    returning id)
  insert into tests.ids select p_name, id from v returning id
$$;

create function tests.request(p_name text, p_kind text, p_article text, p_lang text, p_version text default null) returns bigint
language sql
as $$
  with r as (
    insert into public.publish_requests (idempotency_key, kind, article_id, lang, version_id, requested_by)
    values (gen_random_uuid(), p_kind, tests.id(p_article), p_lang, tests.id(p_version),
            tests.member_id('rr-yayin@example.test'))
    returning id)
  insert into tests.req select p_name, id from r returning id
$$;

create function tests.start(p_name text) returns bigint
language sql
as $$ insert into tests.rel select p_name, r.id from public.start_next_release() r returning id $$;

create function tests.status(p_version text) returns text
language sql stable
as $$ select status from public.article_versions where id = tests.id(p_version) $$;

create function tests.live(p_article text, p_lang text) returns uuid
language sql stable
as $$ select version_id from public.desired_live where article_id = tests.id(p_article) and lang = p_lang $$;

create function tests.request_state(p_name text) returns text
language sql stable
as $$ select status || ':' || coalesce(error, '-') from public.publish_requests where id = tests.req_id(p_name) $$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------
select tests.as_anon();
select throws_ok($$ select public.finish_release(1, 'live', null) $$, '42501', null, 'anon cannot execute public.finish_release');
select throws_ok($$ select public.claim_release_check(1, 10) $$, '42501', null, 'anon cannot execute public.claim_release_check');
select throws_ok($$ select public.mark_release_triggered(1) $$, '42501', null, 'anon cannot execute public.mark_release_triggered');
select tests.as_member(tests.member_id('rr-yayin@example.test'));
select throws_ok($$ select public.finish_release(1, 'live', null) $$, '42501', null, 'authenticated cannot execute public.finish_release');
select throws_ok($$ select public.claim_release_check(1, 10) $$, '42501', null, 'authenticated cannot execute public.claim_release_check');
select throws_ok($$ select public.mark_release_triggered(1) $$, '42501', null, 'authenticated cannot execute public.mark_release_triggered');
select throws_ok($$ select app.finish_release(1, 'live', null) $$, '42501', null, 'authenticated cannot execute app.finish_release');
select tests.as_postgres();
select ok(has_function_privilege('service_role', 'public.finish_release(bigint, text, text)', 'execute')
          and has_function_privilege('service_role', 'public.claim_release_check(bigint, integer)', 'execute')
          and has_function_privilege('service_role', 'public.mark_release_triggered(bigint)', 'execute'),
  'service_role can execute the release runner wrappers');

-- ---------------------------------------------------------------------------
-- A first release goes live: a1 (TR + EN) and a2 (TR).
-- ---------------------------------------------------------------------------
select tests.article('a1', 'rr-atolye');
select tests.article('a2', 'rr-bolge');
select tests.version('a1-tr1', 'a1', 'tr', 'Atölye 1');
select tests.version('a2-tr1', 'a2', 'tr', 'Bölge 1');
select tests.request('p1', 'publish', 'a1', 'tr', 'a1-tr1');
select tests.request('p2', 'publish', 'a2', 'tr', 'a2-tr1');
select tests.start('r1');

set local role service_role;
select is(public.mark_release_triggered(tests.rel_id('r1')), true, 'mark_release_triggered reports the building release');
reset role;
select isnt((select triggered_at from public.releases where id = tests.rel_id('r1')), null, 'mark_release_triggered sets triggered_at');

-- claim_release_check is exclusive inside the interval.
set local role service_role;
select is(public.claim_release_check(tests.rel_id('r1'), 10), true, 'the first poller claims the check');
select is(public.claim_release_check(tests.rel_id('r1'), 10), false, 'a second poller within 10 s does not');
reset role;
update public.releases set last_checked_at = now() - interval '11 seconds' where id = tests.rel_id('r1');
set local role service_role;
select is(public.claim_release_check(tests.rel_id('r1')), true, 'after the interval the check can be claimed again (default 10 s)');
reset role;
select ok((select last_checked_at > now() - interval '1 second' from public.releases where id = tests.rel_id('r1')),
  'a claim records last_checked_at');

set local role service_role;
select is(public.finish_release(tests.rel_id('r1'), 'live', null), true, 'finish_release live reports the change');
reset role;
select is((select status || ':' || (verified_at is not null)::text || ':' || coalesce(error, '-')
             from public.releases where id = tests.rel_id('r1')), 'live:true:-', 'finish_release live: release live, verified_at set');
select is(tests.request_state('p1') || ' ' || tests.request_state('p2'), 'live:- live:-', 'finish_release live: its requests are live');
set local role service_role;
select is(public.finish_release(tests.rel_id('r1'), 'failed', 'late'), false, 'a finished release cannot be finished again');
select is(public.claim_release_check(tests.rel_id('r1'), 0), false, 'a release that is not building cannot be claimed');
select is(public.mark_release_triggered(tests.rel_id('r1')), false, 'mark_release_triggered ignores a finished release');
reset role;
select is((select status from public.releases where id = tests.rel_id('r1')), 'live', 'the live release stays live');
select throws_ok($$ select app.finish_release(1, 'building', null) $$, 'P0001', 'invalid_status', 'finish_release only accepts live or failed');

select tests.version('a1-en1', 'a1', 'en', 'Workshop 1');
select tests.request('p3', 'publish', 'a1', 'en', 'a1-en1');
select tests.start('r2');
select public.finish_release(tests.rel_id('r2'), 'live', null);

-- ---------------------------------------------------------------------------
-- Supersede only lower-numbered approved versions.
-- ---------------------------------------------------------------------------
select tests.version('a1-tr2', 'a1', 'tr', 'Atölye 2');
select tests.version('a1-tr3', 'a1', 'tr', 'Atölye 3');
select tests.request('p4', 'publish', 'a1', 'tr', 'a1-tr2');
select tests.request('p5', 'withdraw', 'a2', 'tr');
select tests.start('r3');
select is(tests.status('a1-tr1'), 'superseded', 'the older live version is superseded');
select is(tests.status('a1-tr2'), 'approved', 'the newly published version stays approved');
select is(tests.status('a1-tr3'), 'approved', 'a newer approved version is not superseded');
select is(tests.status('a1-en1'), 'approved', 'the other language is untouched');
select is((select superseded_versions from public.releases where id = tests.rel_id('r3')), array[tests.id('a1-tr1')],
  'the release records which versions it superseded');

-- ---------------------------------------------------------------------------
-- The release fails: desired_live goes back to the last live release, superseded
-- versions are approved again, the failed request's version stays approved.
-- ---------------------------------------------------------------------------
set local role service_role;
select is(public.finish_release(tests.rel_id('r3'), 'failed', 'deploy_hook_failed'), true, 'finish_release failed reports the change');
reset role;
select is((select status || ':' || coalesce(error, '-') || ':' || (verified_at is null)::text from public.releases where id = tests.rel_id('r3')),
  'failed:deploy_hook_failed:true', 'the release is failed with its error');
select is(tests.request_state('p4') || ' ' || tests.request_state('p5'), 'failed:deploy_hook_failed failed:deploy_hook_failed',
  'its requests are failed with the same error');
select is(tests.live('a1', 'tr'), tests.id('a1-tr1'), 'revert restores previous live content (TR)');
select is(tests.live('a1', 'en'), tests.id('a1-en1'), 'revert keeps the live EN version');
select is(tests.live('a2', 'tr'), tests.id('a2-tr1'), 'revert restores a withdrawn article');
select is(tests.status('a1-tr1'), 'approved', 'the restored live version is approved again');
select is(tests.status('a1-tr2'), 'approved', 'the failed request''s version stays approved so it can be retried');
select is((public.get_build_release() ->> 'releaseId')::bigint, tests.rel_id('r2'),
  'get_build_release serves the previous live release again');

-- Retry: a new request for the same version builds and goes live.
select tests.request('p6', 'publish', 'a1', 'tr', 'a1-tr2');
select tests.start('r4');
select is(tests.request_state('p6'), 'building:-', 'a retry after a failed release is accepted');
select public.finish_release(tests.rel_id('r4'), 'live', null);
select is(tests.live('a1', 'tr'), tests.id('a1-tr2'), 'the retried version is live');

-- A failed release with no live release before it empties desired_live.
delete from public.publish_requests;
delete from public.releases;
select tests.article('a3', 'rr-ilk');
select tests.version('a3-tr1', 'a3', 'tr', 'İlk');
select tests.request('p7', 'publish', 'a3', 'tr', 'a3-tr1');
select tests.start('r5');
select public.finish_release(tests.rel_id('r5'), 'failed', 'build_timeout');
select is((select count(*)::int from public.desired_live where version_id is not null), 0,
  'with no live release, a failed release leaves desired_live empty');
select is(public.get_build_release() ->> 'releaseId', '0', 'and get_build_release is the empty release');

-- ---------------------------------------------------------------------------
-- superseded -> approved is system-only.
-- ---------------------------------------------------------------------------
select tests.version('a3-tr2', 'a3', 'tr', 'İlk 2');
select set_config('app.system', 'on', true);
update public.article_versions set status = 'superseded' where id = tests.id('a3-tr1');
select set_config('app.system', '', true);
select tests.as_member(tests.member_id('rr-yayin@example.test'));
select set_config('app.system', 'on', true);
select throws_ok($$ update public.article_versions set status = 'approved' where id = tests.id('a3-tr1') $$,
  'P0001', 'invalid_transition', 'a publisher setting app.system cannot restore a superseded version');
select set_config('app.system', '', true);
select tests.as_postgres();
select throws_ok($$ update public.article_versions set status = 'approved' where id = tests.id('a3-tr1') $$,
  'P0001', 'invalid_transition', 'outside system mode superseded -> approved is refused');
select set_config('app.system', 'on', true);
update public.article_versions set status = 'approved' where id = tests.id('a3-tr1');
select set_config('app.system', '', true);
select is(tests.status('a3-tr1'), 'approved', 'system mode may restore a superseded version');

-- ---------------------------------------------------------------------------
-- System mode is an allowlist of roles: any other role is refused even with app.system on.
-- ---------------------------------------------------------------------------
create role tests_rogue nologin;
grant tests_rogue to postgres;
grant usage on schema public, app, tests to tests_rogue;
grant select on tests.ids to tests_rogue;
grant select, update on public.article_versions, public.media_assets to tests_rogue;
grant execute on function app.has_grant(public.grant_kind) to tests_rogue;
-- The triggers call auth.uid(); give tests_rogue the same access the client roles have.
do $$
begin
  begin
    grant usage on schema auth to tests_rogue;
    grant execute on function auth.uid() to tests_rogue;
  exception when others then
    null;
  end;
  if not (has_schema_privilege('tests_rogue', 'auth', 'usage')
          and has_function_privilege('tests_rogue', 'auth.uid()', 'execute')) then
    grant authenticated to tests_rogue;
  end if;
end;
$$;
select ok(has_schema_privilege('tests_rogue', 'auth', 'usage') and has_function_privilege('tests_rogue', 'auth.uid()', 'execute'),
  'tests_rogue can call auth.uid() like a client role (test precondition)');
create policy tests_rogue_versions on public.article_versions for all to tests_rogue using (true) with check (true);
create policy tests_rogue_media on public.media_assets for all to tests_rogue using (true) with check (true);
with m as (
  insert into public.media_assets (private_path, mime, width, height, visibility, consent_ref)
  values ('drafts/test/rr.webp', 'image/webp', 1200, 800, 'approved_external', 'OKUL-RR') returning id
) insert into tests.ids select 'rr-cover', id from m;

-- pgTAP's own bookkeeping is not reachable for tests_rogue, so the attempts run as that
-- role and record their outcome; the assertions run as postgres.
create table tests.attempts (name text primary key, outcome text not null);
grant insert on tests.attempts to tests_rogue;
create function tests.try(p_sql text) returns text
language plpgsql
as $f$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$f$;
grant execute on function tests.try(text) to tests_rogue;

set local role tests_rogue;
select set_config('app.system', 'on', true);
insert into tests.attempts values
  ('supersede', tests.try($$ update public.article_versions set status = 'superseded' where id = tests.id('a3-tr2') $$)),
  ('public_path', tests.try($$ update public.media_assets set public_path = 'news/rr.webp' where id = tests.id('rr-cover') $$));
select set_config('app.system', '', true);
reset role;
select is((select outcome from tests.attempts where name = 'supersede'), 'P0001 invalid_transition',
  'a role outside the allowlist cannot supersede in system mode');
select is((select outcome from tests.attempts where name = 'public_path'), 'P0001 media_immutable',
  'a role outside the allowlist cannot set public_path in system mode');

-- service_role (the server API) may set public_path through the wrapper.
set local role service_role;
select lives_ok($$ select public.set_media_public_path(tests.id('rr-cover'), 'news/rr-cover-1a2b3c4d.webp') $$,
  'service_role sets public_path through set_media_public_path');
select lives_ok($$ select public.set_media_public_path(tests.id('rr-cover'), null) $$,
  'service_role clears public_path through set_media_public_path');
reset role;
select is((select public_path from public.media_assets where id = tests.id('rr-cover')), null, 'public_path cleared');

select * from finish();
rollback;
