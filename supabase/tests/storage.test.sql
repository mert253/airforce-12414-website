-- Private media: the two storage buckets, storage.objects policies, and photo consent on
-- media_assets (who may approve a photo for external use, and what is recorded).
begin;
create extension if not exists pgtap with schema extensions;
\ir _helpers.psql

select plan(63);

-- Setup (as postgres): only the members created here count as active.
update public.members set season = app.current_season() - 1;
select tests.create_member('s-yazar@example.test', '{author}');
select tests.create_member('s-yazar2@example.test', '{author}');
select tests.create_member('s-yayin@example.test', '{publisher}');
select tests.create_member('s-uye@example.test');
select tests.create_member('s-medya@example.test', '{media}');
select tests.create_member('s-mentor@example.test', '{mentor}');
select tests.create_member('s-pm@example.test', '{pm}');

grant usage on schema tests to service_role;
create table tests.ids (name text primary key, id uuid not null);
grant select, insert on tests.ids to authenticated, service_role;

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
grant execute on function tests.row_count(text) to authenticated, anon, service_role;

-- Counts objects by bucket regardless of the current role.
create function tests.object_count(p_bucket text) returns int
language sql stable security definer set search_path = ''
as $$ select count(*)::int from storage.objects o where o.bucket_id = p_bucket $$;

with m as (
  insert into public.media_assets (private_path, mime, width, height, uploaded_by)
  values ('drafts/test/m1.webp', 'image/webp', 1600, 1000, tests.member_id('s-yazar@example.test')) returning id
) insert into tests.ids select 'm1', id from m;
with m as (
  insert into public.media_assets (private_path, mime, width, height)
  values ('drafts/test/m2.webp', 'image/webp', 1600, 1000) returning id
) insert into tests.ids select 'm2', id from m;

-- ---------------------------------------------------------------------------
-- Buckets
-- ---------------------------------------------------------------------------
select is((select public from storage.buckets where id = 'media-private'), false, 'media-private is a private bucket');
select is((select file_size_limit from storage.buckets where id = 'media-private'), 8388608::bigint,
  'media-private accepts at most 8 MB');
select is((select allowed_mime_types from storage.buckets where id = 'media-private'),
  array['image/webp', 'image/jpeg', 'image/png'], 'media-private accepts webp, jpeg and png only');
select is((select public from storage.buckets where id = 'media-public'), true, 'media-public is publicly readable');

-- ---------------------------------------------------------------------------
-- media-private uploads
-- ---------------------------------------------------------------------------
-- storage.protect_delete() refuses SQL deletes unless the Storage API's flag is set. The API
-- sets it and then deletes as the caller, under the policies below; the tests do the same.
select set_config('storage.allow_delete_query', 'true', true);
select tests.as_member(tests.member_id('s-yazar@example.test'));
select lives_ok($$ insert into storage.objects (bucket_id, name)
                   values ('media-private', 'drafts/' || auth.uid() || '/11111111-1111-4111-8111-111111111111.webp') $$,
  'author uploads into their own drafts folder');
select throws_ok($$ insert into storage.objects (bucket_id, name)
                    values ('media-private', 'drafts/' || tests.member_id('s-yazar2@example.test') || '/x.webp') $$,
  '42501', null, 'author cannot upload into another user''s folder');
select throws_ok($$ insert into storage.objects (bucket_id, name)
                    values ('media-private', 'other/' || auth.uid() || '/x.webp') $$,
  '42501', null, 'author cannot upload outside drafts/');
select throws_ok($$ insert into storage.objects (bucket_id, name)
                    values ('media-private', 'drafts/' || auth.uid() || '/deeper/x.webp') $$,
  '42501', null, 'author cannot upload into a nested folder');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('media-public', 'news/x.webp') $$,
  '42501', null, 'author cannot write media-public');
select is(tests.row_count($$ update storage.objects set name = name where bucket_id = 'media-private' $$), 0,
  'author cannot overwrite uploaded objects');
select is(tests.row_count($$ delete from storage.objects where bucket_id = 'media-private' $$), 0,
  'author cannot delete uploaded objects');

select tests.as_member(tests.member_id('s-yayin@example.test'));
select lives_ok($$ insert into storage.objects (bucket_id, name)
                   values ('media-private', 'drafts/' || auth.uid() || '/22222222-2222-4222-8222-222222222222.webp') $$,
  'publisher uploads into their own drafts folder');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('media-public', 'news/y.webp') $$,
  '42501', null, 'publisher cannot write media-public');

select tests.as_member(tests.member_id('s-uye@example.test'));
select throws_ok($$ insert into storage.objects (bucket_id, name)
                    values ('media-private', 'drafts/' || auth.uid() || '/x.webp') $$,
  '42501', null, 'member cannot upload to media-private');
select is((select count(*)::int from storage.objects where bucket_id = 'media-private'), 0,
  'plain member cannot read media-private');

select tests.as_member(tests.member_id('s-medya@example.test'));
select throws_ok($$ insert into storage.objects (bucket_id, name)
                    values ('media-private', 'drafts/' || auth.uid() || '/x.webp') $$,
  '42501', null, 'media cannot upload to media-private');
select is((select count(*)::int from storage.objects where bucket_id = 'media-private'), 2, 'media can read media-private');
select is(tests.row_count($$ delete from storage.objects where bucket_id = 'media-private' $$), 0,
  'media cannot delete from media-private');
select tests.as_member(tests.member_id('s-mentor@example.test'));
select is((select count(*)::int from storage.objects where bucket_id = 'media-private'), 2, 'mentor can read media-private');
select tests.as_member(tests.member_id('s-pm@example.test'));
select is((select count(*)::int from storage.objects where bucket_id = 'media-private'), 2, 'pm can read media-private');
select tests.as_member(tests.member_id('s-yazar2@example.test'));
select is((select count(*)::int from storage.objects where bucket_id = 'media-private'), 2, 'author can read media-private');

select tests.as_anon();
select is((select count(*)::int from storage.objects where bucket_id = 'media-private'), 0, 'anon cannot read media-private');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('media-private', 'drafts/x/x.webp') $$,
  '42501', null, 'anon cannot upload to media-private');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('media-public', 'news/z.webp') $$,
  '42501', null, 'anon cannot write media-public');

select tests.as_member(tests.member_id('s-yayin@example.test'));
select is(tests.row_count($$ delete from storage.objects
                              where bucket_id = 'media-private' and name like '%/11111111-1111-4111-8111-111111111111.webp' $$), 1,
  'publisher deletes from media-private');
select tests.as_postgres();
select is(tests.object_count('media-private'), 1, 'only the deleted object is gone');
-- Browsers without a WebP encoder (WebKit) upload JPEG instead.
select tests.as_member(tests.member_id('s-yazar@example.test'));
select lives_ok($$ insert into storage.objects (bucket_id, name, metadata)
                   values ('media-private', 'drafts/' || auth.uid() || '/33333333-3333-4333-8333-333333333333.jpg',
                           '{"mimetype":"image/jpeg"}') $$,
  'author uploads a JPEG into their own drafts folder');
select tests.as_postgres();

-- ---------------------------------------------------------------------------
-- media_assets: who may change what
-- ---------------------------------------------------------------------------
select tests.as_member(tests.member_id('s-yazar@example.test'));
select is(tests.row_count(format($$ update public.media_assets set credit = 'Yazar' where id = %L $$, tests.id('m1'))), 0,
  'author cannot edit media assets');
select tests.as_member(tests.member_id('s-uye@example.test'));
select is(tests.row_count(format($$ update public.media_assets set credit = 'Üye' where id = %L $$, tests.id('m1'))), 0,
  'plain member cannot edit media assets');

select tests.as_member(tests.member_id('s-yayin@example.test'));
select lives_ok(format($$ update public.media_assets set visibility = 'review', credit = 'Takım arşivi',
                          consent_ref = 'OKUL-2026-014' where id = %L $$, tests.id('m1')),
  'publisher moves a photo from team to review and edits credit and consent_ref');
select is((select visibility || ':' || credit || ':' || consent_ref from public.media_assets where id = tests.id('m1')),
  'review:Takım arşivi:OKUL-2026-014', 'publisher edits are saved');
select lives_ok(format($$ update public.media_assets set visibility = 'team' where id = %L $$, tests.id('m1')),
  'publisher moves a photo from review back to team');
select throws_ok(format($$ update public.media_assets set visibility = 'approved_external' where id = %L $$, tests.id('m1')),
  'P0001', 'consent_role_required', 'publisher cannot set approved_external');

select tests.as_member(tests.member_id('s-medya@example.test'));
select lives_ok(format($$ update public.media_assets set visibility = 'approved_external' where id = %L $$, tests.id('m1')),
  'media can set approved_external');
select is((select consent_approved_by from public.media_assets where id = tests.id('m1')),
  tests.member_id('s-medya@example.test'), 'the approver is recorded');
select ok((select consent_approved_at between now() - interval '1 minute' and now() + interval '1 minute'
             from public.media_assets where id = tests.id('m1')), 'the approval time is recorded');
select throws_ok(format($$ update public.media_assets set consent_ref = '  ' where id = %L $$, tests.id('m1')),
  'P0001', 'consent_ref_required', 'an approved photo keeps a consent_ref');
select lives_ok(format($$ update public.media_assets set credit = 'Medya ekibi' where id = %L $$, tests.id('m1')),
  'media edits the credit of an approved photo');
select is((select consent_approved_by from public.media_assets where id = tests.id('m1')),
  tests.member_id('s-medya@example.test'), 'other edits keep the approver');

select tests.as_member(tests.member_id('s-yayin@example.test'));
select throws_ok(format($$ update public.media_assets set visibility = 'review' where id = %L $$, tests.id('m1')),
  'P0001', 'consent_role_required', 'publisher cannot take a photo out of approved_external');
select throws_ok(format($$ update public.media_assets set consent_ref = 'BASKA-1' where id = %L $$, tests.id('m1')),
  'P0001', 'consent_role_required', 'publisher cannot change the consent_ref of an approved photo');
select lives_ok(format($$ update public.media_assets set credit = 'Yayın' where id = %L $$, tests.id('m1')),
  'publisher edits the credit of an approved photo');
select throws_ok(format($$ update public.media_assets set consent_approved_by = auth.uid() where id = %L $$, tests.id('m2')),
  '42501', null, 'clients cannot write consent_approved_by');

select tests.as_member(tests.member_id('s-mentor@example.test'));
select lives_ok(format($$ update public.media_assets set visibility = 'review' where id = %L $$, tests.id('m1')),
  'mentor can take a photo out of approved_external');
select is((select (consent_approved_by is null and consent_approved_at is null)::text from public.media_assets
            where id = tests.id('m1')), 'true', 'un-approving clears approver and time');
select lives_ok(format($$ update public.media_assets set visibility = 'approved_external' where id = %L $$, tests.id('m1')),
  'mentor can set approved_external');
select is((select consent_approved_by from public.media_assets where id = tests.id('m1')),
  tests.member_id('s-mentor@example.test'), 'the mentor is recorded as approver');

select tests.as_member(tests.member_id('s-pm@example.test'));
select throws_ok(format($$ update public.media_assets set visibility = 'approved_external' where id = %L $$, tests.id('m2')),
  'P0001', 'consent_ref_required', 'missing consent_ref rejected');
select throws_ok(format($$ update public.media_assets set visibility = 'approved_external', consent_ref = ' '
                           where id = %L $$, tests.id('m2')),
  'P0001', 'consent_ref_required', 'blank consent_ref rejected');
select lives_ok(format($$ update public.media_assets set visibility = 'approved_external', consent_ref = 'OKUL-2026-015'
                          where id = %L $$, tests.id('m2')),
  'pm can set approved_external with a consent_ref');
select is((select consent_approved_by from public.media_assets where id = tests.id('m2')),
  tests.member_id('s-pm@example.test'), 'the pm is recorded as approver');
select throws_ok(format($$ update public.media_assets set public_path = 'news/kendi.webp' where id = %L $$, tests.id('m2')),
  '42501', null, 'client cannot change public_path');
select throws_ok(format($$ update public.media_assets set private_path = 'drafts/x/y.webp' where id = %L $$, tests.id('m2')),
  '42501', null, 'client cannot change private_path');
select set_config('app.system', 'on', true);
select throws_ok(format($$ update public.media_assets set public_path = 'news/kendi.webp' where id = %L $$, tests.id('m2')),
  '42501', null, 'client setting app.system still cannot change public_path');
select set_config('app.system', '', true);

-- The trigger guards the same columns for roles that bypass the column privileges.
select tests.as_postgres();
select throws_ok(format($$ update public.media_assets set public_path = 'news/elle.webp' where id = %L $$, tests.id('m2')),
  'P0001', 'media_immutable', 'public_path cannot change outside system code');
select throws_ok(format($$ update public.media_assets set width = 10 where id = %L $$, tests.id('m2')),
  'P0001', 'media_immutable', 'size cannot change after upload');
set local role service_role;
select throws_ok(format($$ update public.media_assets set public_path = 'news/servis.webp' where id = %L $$, tests.id('m2')),
  'P0001', 'media_immutable', 'service_role cannot set public_path with a plain update');
select lives_ok(format($$ select public.set_media_public_path(%L, 'news/onayli-12345678.webp') $$, tests.id('m2')),
  'service_role sets public_path through set_media_public_path');
select tests.as_postgres();
select is((select public_path from public.media_assets where id = tests.id('m2')), 'news/onayli-12345678.webp',
  'public_path is saved');
select is((select current_setting('app.system', true)), '', 'set_media_public_path restores app.system');

select tests.as_member(tests.member_id('s-mentor@example.test'));
select lives_ok(format($$ update public.media_assets set visibility = 'review' where id = %L $$, tests.id('m1')),
  'mentor un-approves m1 again');
set local role service_role;
select throws_ok(format($$ select public.set_media_public_path(%L, 'news/onaysiz-12345678.webp') $$, tests.id('m1')),
  'P0001', 'media_not_approved', 'only approved photos get a public_path');
select tests.as_member(tests.member_id('s-pm@example.test'));
select throws_ok(format($$ select public.set_media_public_path(%L, 'news/x.webp') $$, tests.id('m2')),
  '42501', null, 'members cannot call set_media_public_path');

select tests.as_postgres();
select * from finish();
rollback;
