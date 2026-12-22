-- News articles and versions: RLS, optimistic locking, the review state machine,
-- start_revision, the slug lock and the system-only transition guard.
begin;
create extension if not exists pgtap with schema extensions;
\ir _helpers.psql

select plan(75);

-- Setup (as postgres): only the members created here count as active.
update public.members set season = app.current_season() - 1;
select tests.create_member('n-yazar@example.test', '{author}');
select tests.create_member('n-yazar2@example.test', '{author}');
select tests.create_member('n-yayin@example.test', '{publisher}');
select tests.create_member('n-uye@example.test');
select tests.create_member('n-medya@example.test', '{media}');
select tests.create_member('n-mentor@example.test', '{mentor}');
select tests.create_member('n-pm@example.test', '{pm}');
select tests.create_member('n-eski@example.test', '{author}');
update public.members set status = 'inactive', deactivated_at = now() where email = 'n-eski@example.test';

create table tests.ids (name text primary key, id uuid not null);
grant select, insert on tests.ids to authenticated;

create function tests.id(p_name text) returns uuid
language sql stable
as $$ select i.id from tests.ids i where i.name = p_name $$;

-- Runs one statement and returns how many rows it touched.
create function tests.row_count(p_sql text) returns int
language plpgsql
as $$
declare
  v_count int;
begin
  execute p_sql;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

with m as (
  insert into public.media_assets (private_path, mime, width, height, visibility)
  values ('drafts/test/team.webp', 'image/webp', 1600, 1000, 'team') returning id
) insert into tests.ids select 'team-cover', id from m;
with m as (
  insert into public.media_assets (private_path, mime, width, height, visibility, consent_ref, public_path)
  values ('drafts/test/ok.webp', 'image/webp', 1600, 1000, 'approved_external', 'OKUL-1', 'news/ok-12345678.webp')
  returning id
) insert into tests.ids select 'ok-cover', id from m;

-- Structure
select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
      and c.relname in ('articles', 'media_assets', 'article_versions', 'desired_live', 'releases',
                        'publish_requests')),
  6, 'rls is enabled on every news table');
select ok((select c.reloptions @> array['security_invoker=true'] from pg_class c
            where c.oid = 'public.media_usage'::regclass), 'media_usage is a security_invoker view');

-- An author creates an article and its TR draft.
select tests.as_member(tests.member_id('n-yazar@example.test'));
select lives_ok($$
  with a as (insert into public.articles (slug, category) values ('atolye-taslak', 'Takımdan') returning id)
  insert into tests.ids select 'a1', id from a $$, 'author creates article');
select lives_ok($$
  with v as (insert into public.article_versions (article_id, lang, title) values (tests.id('a1'), 'tr', 'Atölye')
             returning id)
  insert into tests.ids select 'v1', id from v $$, 'author creates article and tr draft');
select is((select status || ':' || number || ':' || lock_version from public.article_versions where id = tests.id('v1')),
  'draft:1:1', 'a new draft is number 1, in draft, with lock_version 1');
select is((select created_by from public.articles where id = tests.id('a1')),
  tests.member_id('n-yazar@example.test'), 'created_by is the caller');
select throws_ok($$ insert into public.articles (slug, category, created_by)
                    values ('baskasinin', 'Takımdan', tests.member_id('n-yayin@example.test')) $$,
  '42501', null, 'author cannot create an article in someone else''s name');
select throws_ok($$ insert into public.articles (slug, category) values ('Kötü Slug', 'Takımdan') $$,
  '23514', null, 'slug must be lowercase kebab-case');
select throws_ok($$ insert into public.articles (slug, category) values ('kategori-yok', 'Duyuru') $$,
  '23514', null, 'category must be one of the four');
select throws_ok($$ insert into public.article_versions (article_id, lang, status) values (tests.id('a1'), 'en', 'approved') $$,
  '42501', null, 'author cannot insert a version that is not a draft');
select throws_ok($$ insert into public.article_versions (article_id, lang) values (tests.id('a1'), 'tr') $$,
  '23505', null, 'at most one open version per article and language');

-- Plain, inactive and anonymous users see nothing.
select tests.as_member(tests.member_id('n-uye@example.test'));
select is((select count(*)::int from public.articles), 0, 'plain member cannot see articles');
select is((select count(*)::int from public.article_versions), 0, 'plain member cannot see article_versions');
select is((select count(*)::int from public.media_usage), 0, 'plain member cannot see media_usage');
select is((select count(*)::int from public.media_assets), 0, 'plain member cannot see media_assets');
select is((select count(*)::int from public.releases), 0, 'plain member cannot see releases');
select is((select count(*)::int from public.desired_live), 0, 'plain member cannot see desired_live');
select is((select count(*)::int from public.publish_requests), 0, 'plain member cannot see publish_requests');
select tests.as_member(tests.member_id('n-eski@example.test'));
select is((select count(*)::int from public.articles), 0, 'inactive author cannot see articles');
select tests.as_anon();
select throws_ok($$ select count(*) from public.articles $$, '42501', null, 'anon cannot read articles');
select throws_ok($$ select count(*) from public.article_versions $$, '42501', null, 'anon cannot read article_versions');

-- Consent approvers (media, mentor, pm) read but cannot write.
select tests.as_member(tests.member_id('n-medya@example.test'));
select is((select count(*)::int from public.articles where id = tests.id('a1')), 1, 'media can read articles');
select is((select count(*)::int from public.article_versions where article_id = tests.id('a1')), 1,
  'media can read article versions');
select is((select count(*)::int from public.media_assets where id = tests.id('team-cover')), 1, 'media can read media_assets');
select throws_ok($$ insert into public.articles (slug, category) values ('medya-haberi', 'Takımdan') $$,
  '42501', null, 'media cannot create articles');
select throws_ok($$ insert into public.article_versions (article_id, lang) values (tests.id('a1'), 'en') $$,
  '42501', null, 'media cannot create versions');
select tests.as_member(tests.member_id('n-mentor@example.test'));
select is((select count(*)::int from public.articles where id = tests.id('a1')), 1, 'mentor can read articles');
select throws_ok($$ insert into public.articles (slug, category) values ('mentor-haberi', 'Takımdan') $$,
  '42501', null, 'mentor cannot create articles');
select tests.as_member(tests.member_id('n-pm@example.test'));
select is((select count(*)::int from public.articles where id = tests.id('a1')), 1, 'pm can read articles');
select throws_ok($$ insert into public.articles (slug, category) values ('pm-haberi', 'Takımdan') $$,
  '42501', null, 'pm cannot create articles');

-- Optimistic locking: the second save with the same lock_version touches nothing.
select tests.as_member(tests.member_id('n-yazar@example.test'));
select is(tests.row_count($$ update public.article_versions set title = 'Birinci'
                              where id = tests.id('v1') and lock_version = 1 $$), 1,
  'first save with lock_version 1 updates one row');
select is(tests.row_count($$ update public.article_versions set title = 'İkinci'
                              where id = tests.id('v1') and lock_version = 1 $$), 0,
  'concurrent save with stale lock_version updates zero rows');
select is((select title || ':' || lock_version from public.article_versions where id = tests.id('v1')), 'Birinci:2',
  'the stale save changed nothing and lock_version advanced to 2');

-- Submitting needs every field.
select throws_ok($$ update public.article_versions set status = 'in_review' where id = tests.id('v1') $$,
  'P0001', 'missing_fields', 'submit with missing fields fails');
update public.article_versions
   set summary = 'Kısa özet', paragraphs = array['İlk paragraf', ''], publish_date = '2026-12-20',
       cover_asset_id = tests.id('team-cover')
 where id = tests.id('v1');
select throws_ok($$ update public.article_versions set status = 'in_review' where id = tests.id('v1') $$,
  'P0001', 'missing_fields', 'a cover without alt text counts as a missing field');
update public.article_versions set cover_alt = 'Atölyede robot' where id = tests.id('v1');
select lives_ok($$ update public.article_versions set status = 'in_review' where id = tests.id('v1') $$,
  'author submits a complete draft');
select is((select status from public.article_versions where id = tests.id('v1')), 'in_review', 'version is in review');
select throws_ok($$ update public.article_versions set title = 'Değişti' where id = tests.id('v1') $$,
  'P0001', 'version_immutable', 'content is locked while in review');
select throws_ok($$ update public.article_versions set status = 'approved' where id = tests.id('v1') $$,
  'P0001', 'invalid_transition', 'author cannot approve');
select throws_ok($$ update public.article_versions set status = 'draft' where id = tests.id('v1') $$,
  'P0001', 'invalid_transition', 'in_review cannot go back to draft');

-- The publisher reviews.
select tests.as_member(tests.member_id('n-yayin@example.test'));
select throws_ok($$ update public.article_versions set status = 'changes_requested' where id = tests.id('v1') $$,
  'P0001', 'review_note_required', 'changes_requested needs a note');
select throws_ok($$ update public.article_versions set status = 'changes_requested', review_note = '   '
                    where id = tests.id('v1') $$,
  'P0001', 'review_note_required', 'a blank note is not a note');
select throws_ok($$ update public.article_versions set status = 'approved' where id = tests.id('v1') $$,
  'P0001', 'cover_not_approved', 'approve with team-only cover fails');
select lives_ok($$ update public.article_versions set status = 'changes_requested',
                     review_note = 'Kapak dış yayına onaylı değil.' where id = tests.id('v1') $$,
  'publisher requests changes with a note');

select tests.as_member(tests.member_id('n-yazar@example.test'));
select lives_ok($$ update public.article_versions set cover_asset_id = tests.id('ok-cover'), status = 'in_review'
                    where id = tests.id('v1') $$,
  'author edits and resubmits after changes were requested');

select tests.as_member(tests.member_id('n-yayin@example.test'));
select lives_ok($$ update public.article_versions set status = 'approved' where id = tests.id('v1') $$,
  'publisher approves a complete version with an approved cover');
select ok((select reviewed_by = tests.member_id('n-yayin@example.test') and reviewed_at is not null
             from public.article_versions where id = tests.id('v1')), 'approval records the reviewer and time');
select throws_ok($$ update public.article_versions set title = 'Değişti' where id = tests.id('v1') $$,
  'P0001', 'version_immutable', 'approved version is immutable');
select throws_ok($$ update public.article_versions set status = 'draft' where id = tests.id('v1') $$,
  'P0001', 'invalid_transition', 'approved cannot go back to draft');

-- approved -> superseded is system-only; a client setting app.system does not count.
select set_config('app.system', 'on', true);
select throws_ok($$ update public.article_versions set status = 'superseded' where id = tests.id('v1') $$,
  'P0001', 'invalid_transition', 'publisher setting app.system still cannot supersede');
select set_config('app.system', '', true);
select is((select status from public.article_versions where id = tests.id('v1')), 'approved',
  'the version is still approved after the spoof attempt');

-- Columns the database owns.
select throws_ok($$ update public.article_versions set author_id = tests.member_id('n-yayin@example.test')
                    where id = tests.id('v1') $$, '42501', null, 'clients cannot rewrite author_id');
select throws_ok($$ update public.article_versions set reviewed_by = tests.member_id('n-yayin@example.test')
                    where id = tests.id('v1') $$, '42501', null, 'clients cannot write reviewed_by');
select throws_ok($$ update public.article_versions set lock_version = 1 where id = tests.id('v1') $$,
  '42501', null, 'clients cannot write lock_version');
select throws_ok($$ delete from public.article_versions where id = tests.id('v1') $$,
  '42501', null, 'clients cannot delete versions');
select throws_ok($$ delete from public.articles where id = tests.id('a1') $$,
  '42501', null, 'clients cannot delete articles');
select throws_ok($$ insert into public.desired_live (article_id, lang, version_id) values (tests.id('a1'), 'tr', tests.id('v1')) $$,
  '42501', null, 'clients cannot write desired_live');
select throws_ok($$ insert into public.releases (snapshot, status) values ('{}', 'building') $$,
  '42501', null, 'clients cannot write releases');
select throws_ok($$ insert into public.publish_requests (idempotency_key, kind, article_id, lang, version_id)
                    values (gen_random_uuid(), 'publish', tests.id('a1'), 'tr', tests.id('v1')) $$,
  '42501', null, 'clients cannot write publish_requests');

-- start_revision
select tests.as_member(tests.member_id('n-yazar2@example.test'));
select lives_ok($$ insert into tests.ids values ('r1', public.start_revision(tests.id('v1'))) $$,
  'start_revision on an approved version');
select is((select status || ':' || number || ':' || (based_on = tests.id('v1')) || ':'
                  || (author_id = tests.member_id('n-yazar2@example.test')) || ':' || title || ':' || cover_alt
             from public.article_versions where id = tests.id('r1')),
  'draft:2:true:true:Birinci:Atölyede robot',
  'start_revision copies approved version into a new draft by the caller');
select is(public.start_revision(tests.id('v1')), tests.id('r1'),
  'start_revision returns the existing open draft on second call');
select throws_ok($$ select public.start_revision(tests.id('r1')) $$, 'P0001', 'invalid_transition',
  'start_revision refuses a version that is neither approved nor live');
select tests.as_member(tests.member_id('n-uye@example.test'));
select throws_ok($$ select public.start_revision(tests.id('v1')) $$, 'P0001', 'version_not_found',
  'plain member cannot start a revision');
select tests.as_anon();
select throws_ok($$ select public.start_revision(tests.id('v1')) $$, '42501', null, 'anon cannot execute start_revision');

-- media_assets: authors register uploads as team-only.
select tests.as_member(tests.member_id('n-yazar@example.test'));
select lives_ok($$
  with m as (insert into public.media_assets (private_path, mime, width, height)
             values ('drafts/' || auth.uid() || '/a.webp', 'image/webp', 800, 600) returning id)
  insert into tests.ids select 'own-asset', id from m $$, 'author registers an uploaded asset');
select is((select visibility || ':' || (uploaded_by = auth.uid()) from public.media_assets where id = tests.id('own-asset')),
  'team:true', 'a registered asset is team-only and records the uploader');
select throws_ok($$ insert into public.media_assets (private_path, mime, width, height, visibility)
                    values ('drafts/x/b.webp', 'image/webp', 800, 600, 'approved_external') $$,
  '42501', null, 'clients cannot register a pre-approved asset');
select tests.as_member(tests.member_id('n-medya@example.test'));
select throws_ok($$ insert into public.media_assets (private_path, mime, width, height)
                    values ('drafts/x/c.webp', 'image/webp', 800, 600) $$,
  '42501', null, 'media cannot register assets');

-- Slug lock
select tests.as_member(tests.member_id('n-yazar@example.test'));
select lives_ok($$ update public.articles set slug = 'atolyede-bu-hafta' where id = tests.id('a1') $$,
  'slug can change before the first publish');
select tests.as_postgres();
insert into public.desired_live (article_id, lang, version_id) values (tests.id('a1'), 'tr', tests.id('v1'));
select tests.as_member(tests.member_id('n-yazar@example.test'));
select throws_ok($$ update public.articles set slug = 'yeni-ad' where id = tests.id('a1') $$,
  'P0001', 'slug_locked', 'slug locked after first publish');
select throws_ok($$ update public.articles set category = 'Teknik' where id = tests.id('a1') $$,
  'P0001', 'category_locked', 'an author cannot change the category after publish');
select tests.as_member(tests.member_id('n-yazar2@example.test'));
select is(tests.row_count($$ update public.articles set category = 'Takımdan' where id = tests.id('a1') $$), 0,
  'an author cannot edit another author''s article');

-- media_usage shows where a cover is used and whether that version is live.
select tests.as_member(tests.member_id('n-medya@example.test'));
select is((select is_live from public.media_usage where asset_id = tests.id('ok-cover') and version_id = tests.id('v1')),
  true, 'media sees that the live version uses the cover');
select is((select count(*)::int from public.media_usage where asset_id = tests.id('ok-cover')), 2,
  'every version using the cover is listed');

select tests.as_postgres();
select * from finish();
rollback;
