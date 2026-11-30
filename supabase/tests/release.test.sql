-- Publish queue and releases: start_next_release, the snapshot it builds, and
-- get_build_release (the function the static site build reads).
begin;
create extension if not exists pgtap with schema extensions;
\ir _helpers.psql

select plan(42);

-- Setup (as postgres): members, articles and approved versions created directly.
update public.members set season = app.current_season() - 1;
select tests.create_member('r-yazar@example.test', '{author}');
select tests.create_member('r-yayin@example.test', '{publisher}');
select tests.create_member('r-uye@example.test');

create table tests.ids (name text primary key, id uuid not null);
create table tests.rel (name text primary key, id bigint);
create table tests.req (name text primary key, id bigint not null);
grant usage on schema tests to service_role;
grant all on tests.ids, tests.rel to service_role;
grant select on tests.ids, tests.rel to anon, authenticated;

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
             values (p_slug, 'Takımdan', tests.member_id('r-yazar@example.test')) returning id)
  insert into tests.ids select p_name, id from a returning id
$$;

create function tests.version(p_name text, p_article text, p_lang text, p_title text, p_date date,
                              p_status text default 'approved', p_cover text default null) returns uuid
language sql
as $$
  with v as (
    insert into public.article_versions (article_id, lang, status, title, summary, paragraphs, publish_date,
                                         cover_asset_id, cover_alt, author_id, reviewed_by, reviewed_at)
    values (tests.id(p_article), p_lang, p_status, p_title, p_title || ' özeti', array[p_title || ' metni'], p_date,
            tests.id(p_cover), case when p_cover is null then '' else 'Kapak' end,
            tests.member_id('r-yazar@example.test'),
            case when p_status = 'approved' then tests.member_id('r-yayin@example.test') end,
            case when p_status = 'approved' then now() end)
    returning id)
  insert into tests.ids select p_name, id from v returning id
$$;

create function tests.request(p_kind text, p_article text, p_lang text, p_version text default null) returns bigint
language sql
as $$
  insert into public.publish_requests (idempotency_key, kind, article_id, lang, version_id, requested_by)
  values (gen_random_uuid(), p_kind, tests.id(p_article), p_lang, tests.id(p_version),
          tests.member_id('r-yayin@example.test'))
  returning id
$$;

create function tests.request_state(p_id bigint) returns text
language sql stable
as $$ select status || ':' || coalesce(error, '-') from public.publish_requests where id = p_id $$;

create function tests.slugs(p_snapshot jsonb) returns text[]
language sql immutable
as $$ select coalesce(array_agg(a ->> 'slug' order by o), '{}') from jsonb_array_elements(p_snapshot -> 'articles') with ordinality t(a, o) $$;

with m as (
  insert into public.media_assets (private_path, mime, width, height, visibility, consent_ref, public_path)
  values ('drafts/test/kapak.webp', 'image/webp', 1600, 1000, 'approved_external', 'OKUL-2', 'news/kapak-1a2b3c4d.webp')
  returning id
) insert into tests.ids select 'cover', id from m;
with m as (
  insert into public.media_assets (private_path, mime, width, height, visibility, consent_ref)
  values ('drafts/test/gizli.webp', 'image/webp', 1200, 800, 'approved_external', 'OKUL-3') returning id
) insert into tests.ids select 'cover-private', id from m;

select tests.article('a1', 'atolyede-bu-hafta');
select tests.article('a2', 'bolge-yarismasi');
select tests.article('a3', 'cevre-gunu');
select tests.article('a4', 'yalniz-ingilizce');
select tests.article('a5', 'kapaksiz-yayin');
select tests.version('a1-tr', 'a1', 'tr', 'Atölyede bu hafta', '2026-12-20', 'approved', 'cover');
select tests.version('a1-draft', 'a1', 'tr', 'DRAFT_MARKER_DO_NOT_SHIP', '2026-12-21', 'draft');
select tests.version('a2-tr', 'a2', 'tr', 'Bölge yarışması', '2026-12-22');
select tests.version('a3-tr', 'a3', 'tr', 'Çevre günü', '2026-12-22');
select tests.version('a4-en', 'a4', 'en', 'English only', '2026-12-23');
select tests.version('a5-tr', 'a5', 'tr', 'Kapak açık değil', '2026-12-24', 'approved', 'cover-private');

-- Who may call what
select tests.as_anon();
select throws_ok($$ select public.start_next_release() $$, '42501', null, 'anon cannot execute public.start_next_release');
select throws_ok($$ select app.start_next_release() $$, '42501', null, 'anon cannot execute app.start_next_release');
select is(public.get_build_release(), '{"releaseId":0,"articles":[]}'::jsonb,
  'get_build_release returns the empty release when nothing was built, and anon can call it');
select tests.as_member(tests.member_id('r-yayin@example.test'));
select throws_ok($$ select public.start_next_release() $$, '42501', null,
  'authenticated cannot execute public.start_next_release');
select throws_ok($$ select app.start_next_release() $$, '42501', null,
  'authenticated cannot execute app.start_next_release');
select tests.as_postgres();
select ok(has_function_privilege('service_role', 'public.start_next_release()', 'execute'),
  'service_role can execute public.start_next_release');
select ok(has_function_privilege('anon', 'public.get_build_release()', 'execute'), 'anon can execute get_build_release');

select is((select r.id from public.start_next_release() r), null::bigint, 'start_next_release returns null with an empty queue');

-- First release: one queued publish.
insert into tests.req values ('p1', tests.request('publish', 'a1', 'tr', 'a1-tr'));
set local role service_role;
insert into tests.rel select 'r1', r.id from public.start_next_release() r;
reset role;
select isnt(tests.rel_id('r1'), null, 'start_next_release builds a release from a queued publish (as service_role)');
select is((select status from public.releases where id = tests.rel_id('r1')), 'building', 'the new release is building');
select is(
  (select snapshot - 'createdAt' from public.releases where id = tests.rel_id('r1')),
  jsonb_build_object(
    'releaseId', tests.rel_id('r1'),
    'articles', jsonb_build_array(jsonb_build_object(
      'articleId', tests.id('a1'), 'slug', 'atolyede-bu-hafta', 'category', 'Takımdan',
      'tr', jsonb_build_object(
        'versionId', tests.id('a1-tr'), 'title', 'Atölyede bu hafta', 'summary', 'Atölyede bu hafta özeti',
        'paragraphs', jsonb_build_array('Atölyede bu hafta metni'), 'date', '2026-12-20', 'sourceUrl', null,
        'cover', jsonb_build_object('publicPath', 'news/kapak-1a2b3c4d.webp', 'width', 1600, 'height', 1000,
                                    'alt', 'Kapak')),
      'en', null))),
  'start_next_release builds snapshot from queued publish');
select matches((select snapshot ->> 'createdAt' from public.releases where id = tests.rel_id('r1')),
  '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$', 'createdAt is an ISO UTC timestamp');
select is(tests.request_state(tests.req_id('p1')), 'building:-', 'the included request is building');
select is((select version_id from public.desired_live where article_id = tests.id('a1') and lang = 'tr'),
  tests.id('a1-tr'), 'desired_live points at the published version');

-- Nothing starts while a release is in flight.
insert into tests.req values ('p2', tests.request('publish', 'a2', 'tr', 'a2-tr'));
insert into tests.req values ('p3', tests.request('publish', 'a3', 'tr', 'a3-tr'));
select is((select r.id from public.start_next_release() r), null::bigint,
  'start_next_release returns null while a release is in flight');
select is(tests.request_state(tests.req_id('p2')), 'queued:-', 'the queued request waits');

-- Next release: both queued requests together.
update public.releases set status = 'live', verified_at = now() where id = tests.rel_id('r1');
insert into tests.rel select 'r2', r.id from public.start_next_release() r;
select ok((select count(*) = 2 and bool_and(status = 'building' and release_id = tests.rel_id('r2'))
             from public.publish_requests where id in (tests.req_id('p2'), tests.req_id('p3'))),
  'two queued requests for different articles land in one release');
select is(tests.slugs((select snapshot from public.releases where id = tests.rel_id('r2'))),
  array['bolge-yarismasi', 'cevre-gunu', 'atolyede-bu-hafta'],
  'the snapshot keeps live articles, newest TR date first, then slug');

select tests.as_anon();
select is((public.get_build_release() ->> 'releaseId')::bigint, tests.rel_id('r2'),
  'get_build_release prefers building over live and is callable by anon');
select ok(strpos(public.get_build_release()::text, 'DRAFT_MARKER_DO_NOT_SHIP') = 0,
  'draft content never appears in get_build_release');
select tests.as_postgres();
select is((select count(*)::int from public.releases where snapshot::text like '%DRAFT_MARKER_DO_NOT_SHIP%'), 0,
  'no release snapshot contains draft content');

update public.releases set status = 'live', verified_at = now() where id = tests.rel_id('r2');
select is((public.get_build_release() ->> 'releaseId')::bigint, tests.rel_id('r2'),
  'without a building release, get_build_release returns the newest live one');

-- A newer approved version replaces the live one; the old one is superseded.
select tests.version('a1-tr2', 'a1', 'tr', 'Atölyede bu hafta (güncel)', '2026-12-20');
insert into tests.req values ('p4', tests.request('publish', 'a1', 'tr', 'a1-tr2'));
insert into tests.rel select 'r3', r.id from public.start_next_release() r;
select is((select status from public.article_versions where id = tests.id('a1-tr')), 'superseded',
  'the previous approved version of the newly published language is superseded');
select is((select status from public.article_versions where id = tests.id('a1-tr2')), 'approved',
  'the newly published version stays approved');
select is((select status from public.article_versions where id = tests.id('a1-draft')), 'draft',
  'the open draft is untouched');
select is((select a -> 'tr' ->> 'title' from public.releases r, jsonb_array_elements(r.snapshot -> 'articles') a
            where r.id = tests.rel_id('r3') and a ->> 'slug' = 'atolyede-bu-hafta'),
  'Atölyede bu hafta (güncel)', 'the snapshot carries the new version');
update public.releases set status = 'live', verified_at = now() where id = tests.rel_id('r3');

-- Requests that cannot be applied fail; with nothing valid, no release starts.
insert into tests.req values ('p5', tests.request('publish', 'a4', 'en', 'a4-en'));
insert into tests.req values ('p6', tests.request('publish', 'a1', 'tr', 'a1-draft'));
insert into tests.req values ('p7', tests.request('publish', 'a5', 'tr', 'a5-tr'));
insert into tests.req values ('p8', tests.request('publish', 'a2', 'tr', 'a3-tr'));
select is((select r.id from public.start_next_release() r), null::bigint,
  'no release starts when every queued request is invalid');
select is(tests.request_state(tests.req_id('p5')), 'failed:tr_required', 'publish en without live tr fails with tr_required');
select is(tests.request_state(tests.req_id('p6')), 'failed:version_not_approved',
  'publishing a draft fails with version_not_approved');
select is(tests.request_state(tests.req_id('p7')), 'failed:cover_not_public',
  'a cover without a public copy fails with cover_not_public');
select is(tests.request_state(tests.req_id('p8')), 'failed:version_mismatch',
  'a version of another article fails with version_mismatch');
select is((select count(*)::int from public.desired_live where article_id in (tests.id('a4'), tests.id('a5'))), 0,
  'failed requests leave desired_live alone');

-- EN with a live TR, then withdrawing TR takes both languages down.
select tests.version('a1-en', 'a1', 'en', 'This week in the workshop', '2026-12-20');
insert into tests.req values ('p9', tests.request('publish', 'a1', 'en', 'a1-en'));
insert into tests.rel select 'r4', r.id from public.start_next_release() r;
select is((select a -> 'en' ->> 'versionId' from public.releases r, jsonb_array_elements(r.snapshot -> 'articles') a
            where r.id = tests.rel_id('r4') and a ->> 'slug' = 'atolyede-bu-hafta'),
  tests.id('a1-en')::text, 'publish en with a live tr adds the en version');
update public.releases set status = 'live', verified_at = now() where id = tests.rel_id('r4');

insert into tests.req values ('p10', tests.request('withdraw', 'a1', 'tr'));
insert into tests.rel select 'r5', r.id from public.start_next_release() r;
select is(tests.slugs((select snapshot from public.releases where id = tests.rel_id('r5'))),
  array['bolge-yarismasi', 'cevre-gunu'], 'withdraw tr removes tr and en from snapshot');
select is((select count(*)::int from public.desired_live where article_id = tests.id('a1') and version_id is not null), 0,
  'withdraw tr clears both languages in desired_live');
update public.releases set status = 'live', verified_at = now() where id = tests.rel_id('r5');

-- Withdrawing EN keeps TR.
select tests.version('a2-en', 'a2', 'en', 'Regional event', '2026-12-22');
insert into tests.req values ('p11', tests.request('publish', 'a2', 'en', 'a2-en'));
insert into tests.rel select 'r6', r.id from public.start_next_release() r;
update public.releases set status = 'live', verified_at = now() where id = tests.rel_id('r6');
insert into tests.req values ('p12', tests.request('withdraw', 'a2', 'en'));
insert into tests.rel select 'r7', r.id from public.start_next_release() r;
select is((select (a -> 'en') = 'null'::jsonb and a -> 'tr' ->> 'versionId' = tests.id('a2-tr')::text
             from public.releases r, jsonb_array_elements(r.snapshot -> 'articles') a
            where r.id = tests.rel_id('r7') and a ->> 'slug' = 'bolge-yarismasi'),
  true, 'withdraw en removes only en');

-- Idempotency
insert into public.publish_requests (idempotency_key, kind, article_id, lang, version_id)
values ('11111111-1111-4111-8111-111111111111', 'publish', tests.id('a3'), 'tr', tests.id('a3-tr'));
select throws_ok($$ insert into public.publish_requests (idempotency_key, kind, article_id, lang, version_id)
                    values ('11111111-1111-4111-8111-111111111111', 'publish', tests.id('a3'), 'tr', tests.id('a3-tr')) $$,
  '23505', null, 'duplicate idempotency_key insert is rejected by unique index');
select throws_ok($$ insert into public.publish_requests (idempotency_key, kind, article_id, lang)
                    values (gen_random_uuid(), 'publish', tests.id('a3'), 'tr') $$,
  '23514', null, 'a publish request needs a version');

-- Readers
select tests.as_member(tests.member_id('r-yazar@example.test'));
select ok((select count(*) >= 7 from public.releases), 'authors can read releases');
select ok((select count(*) >= 12 from public.publish_requests), 'authors can read publish requests');
select tests.as_member(tests.member_id('r-uye@example.test'));
select is((select count(*)::int from public.releases), 0, 'plain member cannot read releases');
select is(public.get_build_release() ->> 'releaseId', tests.rel_id('r7')::text,
  'signed-in members can call get_build_release too');

select tests.as_postgres();
select * from finish();
rollback;
