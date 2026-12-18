-- Final hardening (20261222000100_final_hardening.sql): covers in snapshots, invitations of
-- deactivated members, the review note, and what a media_assets row may point at.
begin;
create extension if not exists pgtap with schema extensions;
\ir _helpers.psql

select plan(22);

-- Setup (as postgres)
update public.members set season = app.current_season() - 1;
select tests.create_member('f-admin@example.test', '{admin}');
select tests.create_member('f-yazar@example.test', '{author}');
select tests.create_member('f-yayin@example.test', '{publisher}');
select tests.create_member('f-uye@example.test');

create table tests.ids (name text primary key, id uuid not null);
grant select, insert on tests.ids to authenticated;

create function tests.id(p_name text) returns uuid
language sql stable
as $$ select i.id from tests.ids i where i.name = p_name $$;

create function tests.asset(p_name text, p_visibility text, p_public_path text) returns uuid
language sql
as $$
  with m as (
    insert into public.media_assets (private_path, mime, width, height, visibility, consent_ref, public_path)
    values ('drafts/test/' || p_name || '.webp', 'image/webp', 1600, 1000, p_visibility,
            case when p_visibility = 'approved_external' then 'OKUL-9' end, p_public_path)
    returning id)
  insert into tests.ids select p_name, id from m returning id
$$;

create function tests.version(p_name text, p_slug text, p_status text, p_cover text default null) returns uuid
language sql
as $$
  with a as (
    insert into public.articles (slug, category, created_by)
    values (p_slug, 'Takımdan', tests.member_id('f-yazar@example.test')) returning id
  ), v as (
    insert into public.article_versions (article_id, lang, status, title, summary, paragraphs, publish_date,
                                         cover_asset_id, cover_alt, author_id)
    select a.id, 'tr', p_status, 'Başlık', 'Özet', array['Metin'], date '2026-12-20',
           tests.id(p_cover), case when p_cover is null then '' else 'Kapak' end,
           tests.member_id('f-yazar@example.test')
      from a
    returning id)
  insert into tests.ids select p_name, id from v returning id
$$;

-- ---------------------------------------------------------------------------
-- 1. version_snapshot: only a public, externally approved cover is included.
-- ---------------------------------------------------------------------------
select tests.asset('c-public', 'approved_external', 'news/kapak-11aa22bb.webp');
select tests.asset('c-withdrawn', 'approved_external', null);
select tests.asset('c-team', 'team', null);
select tests.version('v-public', 'kapak-acik', 'approved', 'c-public');
select tests.version('v-withdrawn', 'kapak-geri', 'approved', 'c-withdrawn');
select tests.version('v-team', 'kapak-ekip', 'approved', 'c-team');
select tests.version('v-none', 'kapaksiz', 'approved');

select is(app.version_snapshot(tests.id('v-public')) -> 'cover' ->> 'publicPath', 'news/kapak-11aa22bb.webp',
  'a public approved cover is in the snapshot');
select is(app.version_snapshot(tests.id('v-withdrawn')) -> 'cover', 'null'::jsonb,
  'a cover whose public copy was removed is null in the snapshot');
select is(app.version_snapshot(tests.id('v-team')) -> 'cover', 'null'::jsonb,
  'a team-only cover is null in the snapshot');
select is(app.version_snapshot(tests.id('v-none')) -> 'cover', 'null'::jsonb,
  'a version without a cover has a null cover');
select set_config('app.system', 'on', true);
update public.media_assets set visibility = 'team', public_path = null where id = tests.id('c-public');
select set_config('app.system', '', true);
select is(app.version_snapshot(tests.id('v-public')) -> 'cover', 'null'::jsonb,
  'withdrawing consent removes the cover from later snapshots');

-- ---------------------------------------------------------------------------
-- 2. Deactivation revokes the member's pending invitations.
-- ---------------------------------------------------------------------------
insert into public.invitations (email, display_name, token_hash, expires_at, created_by)
values ('f-uye@example.test', 'Bekleyen', 'f-hash-pending', now() + interval '7 days', tests.member_id('f-admin@example.test')),
       ('f-uye@example.test', 'Kullanılmış', 'f-hash-used', now() + interval '7 days', tests.member_id('f-admin@example.test')),
       ('f-baska@example.test', 'Başka', 'f-hash-other', now() + interval '7 days', tests.member_id('f-admin@example.test'));
update public.invitations set used_at = now() where token_hash = 'f-hash-used';

select lives_ok($$ select app.update_member(tests.member_id('f-admin@example.test'), tests.member_id('f-uye@example.test'), 'inactive') $$,
  'admin deactivates a member');
select isnt((select revoked_at from public.invitations where token_hash = 'f-hash-pending'), null,
  'the pending invitation to the deactivated member is revoked');
select is((select revoked_at from public.invitations where token_hash = 'f-hash-used'), null,
  'a used invitation is left as it is');
select is((select revoked_at from public.invitations where token_hash = 'f-hash-other'), null,
  'invitations to other addresses are untouched');
select throws_ok($$ select app.accept_invitation('f-hash-pending', 'f-uye@example.test', tests.member_id('f-uye@example.test')) $$,
  'P0001', 'invite_revoked', 'the deactivated member cannot come back through the old invitation');
select is((select status from public.members where id = tests.member_id('f-uye@example.test')), 'inactive',
  'the member stays inactive');

-- ---------------------------------------------------------------------------
-- 3. The review note changes only with in_review -> changes_requested.
-- ---------------------------------------------------------------------------
select tests.version('v-review', 'not-kurali', 'in_review');

select tests.as_member(tests.member_id('f-yazar@example.test'));
select throws_ok($$ update public.article_versions set review_note = 'Kendi notum' where id = tests.id('v-review') $$,
  'P0001', 'review_note_locked', 'an author cannot write a review note');

select tests.as_member(tests.member_id('f-yayin@example.test'));
select throws_ok($$ update public.article_versions set review_note = 'Not' where id = tests.id('v-review') $$,
  'P0001', 'review_note_locked', 'a publisher cannot write a note without requesting changes');
select lives_ok($$ update public.article_versions set status = 'changes_requested', review_note = 'Özeti kısaltın.'
                    where id = tests.id('v-review') $$,
  'a publisher writes the note while requesting changes');

select tests.as_member(tests.member_id('f-yazar@example.test'));
select throws_ok($$ update public.article_versions set review_note = null where id = tests.id('v-review') $$,
  'P0001', 'review_note_locked', 'an author cannot clear the note');
select throws_ok($$ update public.article_versions set review_note = 'Düzelttim' where id = tests.id('v-review') $$,
  'P0001', 'review_note_locked', 'an author cannot rewrite the note');
select lives_ok($$ update public.article_versions set summary = 'Kısa özet', status = 'in_review' where id = tests.id('v-review') $$,
  'the author resubmits without touching the note');

select tests.as_postgres();
select throws_ok($$ update public.article_versions set review_note = 'Sonradan' where id = tests.id('v-public') $$,
  'P0001', 'review_note_locked', 'nobody edits the note of an approved version');

-- ---------------------------------------------------------------------------
-- 4. media_assets insert: own drafts folder, WebP or JPEG.
-- ---------------------------------------------------------------------------
select tests.as_member(tests.member_id('f-yazar@example.test'));
select lives_ok($$ insert into public.media_assets (private_path, mime, width, height, uploaded_by)
                   values ('drafts/' || auth.uid() || '/a.jpg', 'image/jpeg', 800, 600, auth.uid()) $$,
  'an author registers a JPEG in their own drafts folder');
select throws_ok($$ insert into public.media_assets (private_path, mime, width, height, uploaded_by)
                    values ('drafts/' || tests.member_id('f-yayin@example.test') || '/b.webp', 'image/webp', 800, 600, auth.uid()) $$,
  '42501', null, 'an author cannot register a file in someone else''s folder');
select throws_ok($$ insert into public.media_assets (private_path, mime, width, height, uploaded_by)
                    values ('news/c.webp', 'image/webp', 800, 600, auth.uid()) $$,
  '42501', null, 'an author cannot register a file outside drafts/');
select throws_ok($$ insert into public.media_assets (private_path, mime, width, height, uploaded_by)
                    values ('drafts/' || auth.uid() || '/d.png', 'image/png', 800, 600, auth.uid()) $$,
  '42501', null, 'an author cannot register a PNG');

select * from finish();
rollback;
