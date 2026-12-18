-- Plan 03 Tasks 1-2 (20270111000100_weekly_notes.sql): weekly notes, note_usages,
-- public.create_article_from_notes and public.merge_tasks. Synthetic team data only.
begin;
create extension if not exists pgtap with schema extensions;
\ir _helpers.psql

select plan(79);

update public.members set season = app.current_season() - 1;
select tests.create_member('w-pm@example.test', '{pm}');
select tests.create_member('w-admin@example.test', '{admin}');
select tests.create_member('w-yazar@example.test', '{author}');
select tests.create_member('w-yayin@example.test', '{publisher}');
select tests.create_member('w-medya@example.test', '{media}');
select tests.create_member('w-elider@example.test', '{}', '[{"slug":"elektrik","isLead":true}]');
select tests.create_member('w-euye@example.test', '{}', '[{"slug":"elektrik"}]');
select tests.create_member('w-ehelper@example.test', '{}', '[{"slug":"elektrik"}]');
select tests.create_member('w-mlider@example.test', '{}', '[{"slug":"mekanik","isLead":true}]');
select tests.create_member('w-muye@example.test', '{}', '[{"slug":"mekanik"}]');
select tests.create_member('w-yok@example.test');
select tests.create_member('w-eski@example.test', '{author}', '[{"slug":"elektrik"}]');
update public.members set status = 'inactive', deactivated_at = now() where email = 'w-eski@example.test';

create table tests.ids (name text primary key, id uuid not null);
grant select, insert on tests.ids to authenticated, anon;
create function tests.id(p_name text) returns uuid language sql stable
as $$ select i.id from tests.ids i where i.name = p_name $$;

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

create function tests.asset(p_name text, p_visibility text, p_public_path text) returns uuid
language sql
as $$
  with m as (
    insert into public.media_assets (private_path, mime, width, height, visibility, consent_ref, public_path)
    values ('drafts/test/' || p_name || '.webp', 'image/webp', 1600, 1000, p_visibility,
            case when p_visibility = 'approved_external' then 'OKUL-1' end, p_public_path)
    returning id)
  insert into tests.ids select 'asset-' || p_name, id from m returning id
$$;

create function tests.note(p_name text, p_subteam text, p_week date, p_excerpt text, p_asset text default null) returns uuid
language sql
as $$
  with n as (
    insert into public.weekly_notes (subteam, week_start, done, next, needs_help, public_excerpt, image_asset_id)
    values (p_subteam, p_week, 'INTERNAL_DONE', 'INTERNAL_NEXT',
            'INTERNAL_MARKER tedarik gecikti, ayse@example.test 0500 000 00 00', p_excerpt,
            case when p_asset is null then null else tests.id('asset-' || p_asset) end)
    returning id)
  insert into tests.ids select p_name, id from n returning id
$$;

create function tests.task(p_name text, p_subteam text, p_owner text, p_status text default 'open',
                           p_evidence text default null) returns uuid
language sql
as $$
  with t as (
    insert into public.tasks (title, subteam, owner_id, done_criteria, status, evidence_url, created_by, waiting_on_subteam)
    values (p_name, p_subteam, tests.member_id(p_owner), 'Bitti sayılır', p_status, p_evidence,
            tests.member_id('w-pm@example.test'), case when p_status = 'waiting' then 'mekanik' end)
    returning id)
  insert into tests.ids select p_name, id from t returning id
$$;

select tests.asset('team', 'team', null);
select tests.asset('review', 'review', null);
select tests.asset('nopath', 'approved_external', null);
select tests.asset('ok', 'approved_external', 'news/ok-12345678.webp');

-- ---------------------------------------------------------------------------
-- Notes: who writes what
-- ---------------------------------------------------------------------------
select tests.as_member(tests.member_id('w-euye@example.test'));
select lives_ok($$insert into public.weekly_notes (subteam, week_start, done, next, needs_help)
                   values ('elektrik', '2027-01-11', 'Pano bitti', 'Kablolama', 'Mekanikten plaka')$$,
  'member writes own subteam note');
select is((select author_id from public.weekly_notes where subteam = 'elektrik'), tests.member_id('w-euye@example.test'),
  'the database records the author');
select throws_ok($$insert into public.weekly_notes (subteam, week_start) values ('mekanik', '2027-01-11')$$,
  '42501', null, 'member cannot write another subteam note');
select tests.as_member(tests.member_id('w-yok@example.test'));
select throws_ok($$insert into public.weekly_notes (subteam, week_start) values ('elektrik', '2027-01-04')$$,
  '42501', null, 'active member outside every subteam cannot write');
select tests.as_member(tests.member_id('w-eski@example.test'));
select throws_ok($$insert into public.weekly_notes (subteam, week_start) values ('elektrik', '2027-01-04')$$,
  '42501', null, 'inactive member cannot write');
select tests.as_member(tests.member_id('w-euye@example.test'));
select throws_ok($$insert into public.weekly_notes (subteam, week_start) values ('elektrik', '2027-01-12')$$,
  '23514', null, 'week_start must be a Monday');
select throws_ok($$insert into public.weekly_notes (subteam, week_start) values ('elektrik', '2027-01-11')$$,
  '23505', null, 'one note per subteam and week');
select throws_ok($$insert into public.weekly_notes (subteam, week_start, author_id)
                    values ('elektrik', '2027-01-04', gen_random_uuid())$$,
  '42501', null, 'the client cannot choose the author');
select throws_ok($$update public.weekly_notes set updated_at = '2000-01-01' where subteam = 'elektrik'$$,
  '42501', null, 'the client cannot write updated_at');
select lives_ok($$update public.weekly_notes set done = 'Pano ve kablolama bitti' where subteam = 'elektrik'$$,
  'member edits the internal fields of own subteam note');
select throws_ok($$delete from public.weekly_notes$$, '42501', null, 'notes cannot be deleted by clients');

-- Only the lead edits the outward text (insert and update).
select throws_ok($$insert into public.weekly_notes (subteam, week_start, public_excerpt)
                    values ('elektrik', '2027-01-04', 'Dışarı metni')$$,
  'P0001', 'field_not_allowed', 'member cannot set the public excerpt on insert');
select throws_ok($$update public.weekly_notes set public_excerpt = 'Dışarı metni' where subteam = 'elektrik'$$,
  'P0001', 'field_not_allowed', 'only lead edits public excerpt');
select tests.as_member(tests.member_id('w-mlider@example.test'));
select is((select count(*)::int from public.weekly_notes), 1, 'every active member reads notes');
select is(tests.row_count($$update public.weekly_notes set public_excerpt = 'x' where subteam = 'elektrik'$$), 0,
  'a lead of another subteam touches no row of this note');
select tests.as_member(tests.member_id('w-elider@example.test'));
select lives_ok($$update public.weekly_notes set public_excerpt = 'Elektrik panosu tamamlandı.' where subteam = 'elektrik'$$,
  'the lead sets the public excerpt');
select tests.as_member(tests.member_id('w-pm@example.test'));
select is(tests.row_count($$update public.weekly_notes set public_excerpt = 'pm' where subteam = 'elektrik'$$), 0,
  'pm who is not in the subteam does not edit its note (plan: in_subteam only)');
select tests.as_anon();
select throws_ok($$select * from public.weekly_notes$$, '42501', null, 'anon has no access to notes');
select tests.as_postgres();
delete from public.weekly_notes;

-- ---------------------------------------------------------------------------
-- Draft from notes
-- ---------------------------------------------------------------------------
select tests.note('n-elektrik', 'elektrik', '2027-01-11', 'Elektrik panosu tamamlandı.');
select tests.note('n-mekanik', 'mekanik', '2027-01-11', '  Şasi kaynağı bitti.  ');
select tests.note('n-yazilim', 'yazilim', '2027-01-11', '');
select tests.note('n-bosluk', 'proje-yonetimi', '2027-01-11', E'  \n ');

select tests.as_member(tests.member_id('w-yazar@example.test'));
create temp table w_result (r jsonb);
grant all on w_result to authenticated;
insert into w_result select public.create_article_from_notes(
  array[tests.id('n-elektrik'), tests.id('n-mekanik'), tests.id('n-yazilim'), tests.id('n-bosluk')],
  'Haftanın notları', 'haftanin-notlari');
select tests.as_postgres();

select is((select paragraphs from public.article_versions where id = ((select r from w_result) ->> 'versionId')::uuid),
  array['Mekanik: Şasi kaynağı bitti.', 'Elektrik: Elektrik panosu tamamlandı.'],
  'one paragraph per note with an excerpt, in subteam order, excerpt trimmed');
select is((select summary from public.article_versions where id = ((select r from w_result) ->> 'versionId')::uuid),
  'Mekanik: Şasi kaynağı bitti.', 'summary is the first paragraph (at most 160 characters)');
select is((select position('INTERNAL' in to_jsonb(v)::text) + position('0500' in to_jsonb(v)::text)
             + position('example.test' in to_jsonb(v)::text)
             from public.article_versions v where v.id = ((select r from w_result) ->> 'versionId')::uuid), 0,
  'draft from notes copies only public excerpts');
select is((select jsonb_array_length((select r from w_result) -> 'skipped')), 2, 'two notes are reported as skipped');
select is((select array_agg(s ->> 'subteam' order by s ->> 'subteam') from jsonb_array_elements((select r from w_result) -> 'skipped') s),
  array['proje-yonetimi', 'yazilim'], 'notes without excerpt are skipped and reported (blank and whitespace-only)');
select is((select array_agg(distinct s ->> 'reason') from jsonb_array_elements((select r from w_result) -> 'skipped') s),
  array['no_excerpt'], 'the skip reason is no_excerpt');
select is((select a.category || '/' || v.lang || '/' || v.status || '/' || v.publish_date::text
             from public.article_versions v join public.articles a on a.id = v.article_id
            where v.id = ((select r from w_result) ->> 'versionId')::uuid),
  'Takımdan/tr/draft/' || (now() at time zone 'Europe/Istanbul')::date::text,
  'category, language, draft status and Istanbul date');
select is((select v.author_id || '/' || a.created_by from public.article_versions v join public.articles a on a.id = v.article_id
            where v.id = ((select r from w_result) ->> 'versionId')::uuid),
  tests.member_id('w-yazar@example.test') || '/' || tests.member_id('w-yazar@example.test'),
  'the caller is recorded as author and creator');
select is((select count(*)::int from public.article_versions where article_id = ((select r from w_result) ->> 'articleId')::uuid), 1,
  'only a TR draft is created');
select is((select array_agg(note_id order by note_id) from public.note_usages),
  (select array_agg(x order by x) from unnest(array[tests.id('n-elektrik'), tests.id('n-mekanik')]) x),
  'only the used notes are recorded in note_usages');
select is((select used_by from public.note_usages limit 1), tests.member_id('w-yazar@example.test'),
  'note_usages records who started the draft');

-- Covers: only an approved, public image counts.
select tests.note('c-team', 'mekanik', '2027-01-04', 'Takım içi görselli not.', 'team');
select tests.note('c-review', 'yazilim', '2027-01-04', 'İncelemedeki görselli not.', 'review');
select tests.note('c-nopath', 'elektrik', '2027-01-04', 'Yolu olmayan görselli not.', 'nopath');
select tests.note('c-ok', 'proje-yonetimi', '2027-01-04', 'Onaylı görselli not.', 'ok');
select tests.as_member(tests.member_id('w-yayin@example.test'));
create temp table w_cover (r jsonb);
grant all on w_cover to authenticated;
insert into w_cover select public.create_article_from_notes(array[tests.id('c-team')], 'Kapaksız', 'kapaksiz');
select is((select cover_asset_id::text from public.article_versions where id = ((select r from w_cover) ->> 'versionId')::uuid),
  null, 'team-only note image is not used as cover');
delete from w_cover;
insert into w_cover select public.create_article_from_notes(array[tests.id('c-review'), tests.id('c-nopath')], 'Kapaksız iki', 'kapaksiz-iki');
select is((select cover_asset_id::text from public.article_versions where id = ((select r from w_cover) ->> 'versionId')::uuid),
  null, 'review-only and path-less images are not used as cover');
delete from w_cover;
insert into w_cover select public.create_article_from_notes(
  array[tests.id('c-team'), tests.id('c-review'), tests.id('c-nopath'), tests.id('c-ok')], 'Kapaklı', 'kapakli');
select is((select cover_asset_id from public.article_versions where id = ((select r from w_cover) ->> 'versionId')::uuid),
  tests.id('asset-ok'), 'the first approved external image becomes the cover');
select is((select cover_alt from public.article_versions where id = ((select r from w_cover) ->> 'versionId')::uuid), '',
  'the editor still has to write the alt text');
select tests.as_postgres();

-- A note may be reused; it is allowed and both usages are visible.
select tests.as_member(tests.member_id('w-yazar@example.test'));
select lives_ok(format($$select public.create_article_from_notes(array[%L::uuid], 'Yine', 'yine')$$, tests.id('n-elektrik')),
  'a note already used in a draft can be used again');
select is((select count(*)::int from public.note_usages where note_id = tests.id('n-elektrik')), 2,
  'both usages are kept so the editor can see the warning');
select is((select count(*)::int from public.note_usages), 10, 'usages: 2 + 1 + 2 + 4 + 1 across the drafts');

-- Failures create nothing.
create temp table w_before as select (select count(*) from public.articles) a, (select count(*) from public.note_usages) u;
grant select on w_before to authenticated;
select throws_ok(format($$select public.create_article_from_notes(array[%L::uuid], 'Çakışan', 'yine')$$, tests.id('n-elektrik')),
  'P0001', 'slug_taken', 'a taken slug is reported');
select throws_ok(format($$select public.create_article_from_notes(array[%L::uuid], 'Boş', 'bos')$$, tests.id('n-yazilim')),
  'P0001', 'no_excerpt', 'when every note lacks an excerpt nothing is created');
select throws_ok($$select public.create_article_from_notes(array[gen_random_uuid()], 'Yok', 'yok')$$,
  'P0001', 'note_not_found', 'an unknown note is rejected');
select throws_ok($$select public.create_article_from_notes('{}', 'Yok', 'yok-2')$$, 'P0001', 'no_notes', 'at least one note is needed');
select throws_ok(format($$select public.create_article_from_notes(array[%L::uuid], '   ', 'bos-baslik')$$, tests.id('n-elektrik')),
  'P0001', 'title_required', 'a blank title is rejected');
select tests.as_postgres();
select is((select (select count(*) from public.articles) - a + (select count(*) from public.note_usages) - u from w_before), 0::bigint,
  'a failed call leaves no article and no usage behind');

-- Who may call it
select tests.as_member(tests.member_id('w-euye@example.test'));
select throws_ok(format($$select public.create_article_from_notes(array[%L::uuid], 'Üye', 'uye')$$, tests.id('n-elektrik')),
  '42501', null, 'plain member cannot create article from notes');
select tests.as_member(tests.member_id('w-medya@example.test'));
select throws_ok(format($$select public.create_article_from_notes(array[%L::uuid], 'Medya', 'medya')$$, tests.id('n-elektrik')),
  '42501', null, 'a media-only member cannot create article from notes');
select tests.as_member(tests.member_id('w-eski@example.test'));
select throws_ok(format($$select public.create_article_from_notes(array[%L::uuid], 'Eski', 'eski')$$, tests.id('n-elektrik')),
  '42501', null, 'an inactive author cannot create article from notes');
select tests.as_anon();
select throws_ok(format($$select public.create_article_from_notes(array[%L::uuid], 'Anon', 'anon')$$, tests.id('n-elektrik')),
  '42501', null, 'anon cannot call the function');

-- note_usages: read by the news desk, written only by the function.
select tests.as_member(tests.member_id('w-yazar@example.test'));
select is((select count(*)::int from public.note_usages), 10, 'the news desk reads note_usages');
select throws_ok(format($$insert into public.note_usages (note_id, article_id) values (%L, %L)$$,
  tests.id('n-mekanik'), (select id from public.articles limit 1)), '42501', null, 'clients cannot write note_usages');
select tests.as_member(tests.member_id('w-euye@example.test'));
select is((select count(*)::int from public.note_usages), 0, 'a plain member does not see note_usages');
select tests.as_postgres();

-- ---------------------------------------------------------------------------
-- merge_tasks
-- ---------------------------------------------------------------------------
select tests.task('keep', 'elektrik', 'w-euye@example.test');
select tests.task('drop', 'elektrik', 'w-ehelper@example.test', 'open', 'https://example.test/kanit');
select tests.task('dep-x', 'elektrik', 'w-euye@example.test');
select tests.task('dependent-y', 'elektrik', 'w-euye@example.test');
insert into public.task_dependencies (task_id, depends_on) values
  (tests.id('drop'), tests.id('dep-x')), (tests.id('keep'), tests.id('dep-x')), (tests.id('dependent-y'), tests.id('drop'));
insert into public.task_helpers (task_id, member_id) values
  (tests.id('drop'), tests.member_id('w-elider@example.test')), (tests.id('drop'), tests.member_id('w-euye@example.test')),
  (tests.id('keep'), tests.member_id('w-elider@example.test'));
insert into public.decisions (decision, task_id) values ('Panoyu birleştir', tests.id('drop'));
delete from public.notifications;
delete from public.audit_log;

select tests.as_member(tests.member_id('w-elider@example.test'));
select throws_ok(format($$select public.merge_tasks(%L, %L)$$, tests.id('keep'), tests.id('drop')), '42501', null,
  'a subteam lead cannot merge tasks');
select tests.as_member(tests.member_id('w-admin@example.test'));
select throws_ok(format($$select public.merge_tasks(%L, %L)$$, tests.id('keep'), tests.id('drop')), '42501', null,
  'admin alone cannot merge tasks (pm only)');
select tests.as_anon();
select throws_ok(format($$select public.merge_tasks(%L, %L)$$, tests.id('keep'), tests.id('drop')), '42501', null,
  'anon cannot merge tasks');
select tests.as_member(tests.member_id('w-pm@example.test'));
select lives_ok(format($$select public.merge_tasks(%L, %L)$$, tests.id('keep'), tests.id('drop')), 'pm merges two duplicate tasks');
select tests.as_postgres();

select is((select array_agg(depends_on::text order by depends_on) from public.task_dependencies where task_id = tests.id('keep')),
  array[tests.id('dep-x')::text], 'merged task moves dependencies: keep depends on dep-x once');
select is((select count(*)::int from public.task_dependencies where task_id = tests.id('dependent-y') and depends_on = tests.id('keep')), 1,
  'a task that waited on the duplicate now waits on the canonical task');
select is((select count(*)::int from public.task_dependencies where tests.id('drop') in (task_id, depends_on)), 0,
  'no edge keeps pointing at the duplicate');
select is((select array_agg(member_id::text order by member_id::text) from public.task_helpers where task_id = tests.id('keep')),
  array[tests.member_id('w-elider@example.test')::text],
  'helpers move to the canonical task without duplicates and never include its owner');
select is((select count(*)::int from public.task_helpers where task_id = tests.id('drop')), 0, 'the duplicate keeps no helpers');
select is((select status || '/' || coalesce(evidence_url, '') || '/' || (done_at is not null) from public.tasks where id = tests.id('drop')),
  'done/merged:' || tests.id('keep') || '/true', 'merged task moves dependencies and closes the duplicate');
select is((select evidence_url from public.tasks where id = tests.id('keep')), 'https://example.test/kanit',
  'an ordinary evidence link of the duplicate is kept on the canonical task when it has none');
select is((select task_id from public.decisions where decision = 'Panoyu birleştir'), tests.id('keep'),
  'decisions follow the canonical task');
select is((select count(*)::int from public.notifications where kind = 'task.unblocked'), 0,
  'closing the duplicate does not announce an unblock (edges moved first)');
select is((select recipient_id || '|' || link from public.notifications where kind = 'task.merged'),
  tests.member_id('w-ehelper@example.test') || '|/panel/islerim/' || tests.id('keep') || '/',
  'the duplicate owner is notified and linked to the canonical task');
select is((select actor || '|' || target_id || '|' || (details ->> 'keep') from public.audit_log where action = 'task.merge'),
  tests.member_id('w-pm@example.test') || '|' || tests.id('drop') || '|' || tests.id('keep'),
  'the merge is logged with the actor and both tasks');

-- Own evidence on the canonical task is never overwritten; direct links stay writable; the marker is not forgeable.
select tests.task('keep2', 'elektrik', 'w-euye@example.test', 'open', 'https://example.test/asil');
select tests.task('drop2', 'elektrik', 'w-euye@example.test', 'open', 'https://example.test/kopya');
select tests.as_member(tests.member_id('w-pm@example.test'));
select public.merge_tasks(tests.id('keep2'), tests.id('drop2'));
select tests.as_postgres();
select is((select evidence_url from public.tasks where id = tests.id('keep2')), 'https://example.test/asil',
  'the canonical task keeps its own evidence link');
select tests.task('own', 'elektrik', 'w-euye@example.test');
select tests.as_member(tests.member_id('w-euye@example.test'));
select lives_ok(format($$update public.tasks set evidence_url = 'https://example.test/pano' where id = %L$$, tests.id('own')),
  'an owner still records an ordinary evidence link');
select throws_ok(format($$update public.tasks set evidence_url = 'merged:%s' where id = %L$$, tests.id('keep'), tests.id('own')),
  'P0001', 'field_not_allowed', 'a client cannot write the merged marker');
select tests.as_member(tests.member_id('w-elider@example.test'));
select throws_ok(format($$insert into public.tasks (title, subteam, owner_id, done_criteria, evidence_url)
                          values ('Sahte', 'elektrik', %L, 'x', 'merged:%s')$$, tests.member_id('w-euye@example.test'), tests.id('keep')),
  'P0001', 'field_not_allowed', 'the marker cannot be set on insert either');
select tests.as_postgres();

-- Self links vanish.
select tests.task('s-keep', 'elektrik', 'w-euye@example.test');
select tests.task('s-drop', 'elektrik', 'w-euye@example.test');
insert into public.task_dependencies (task_id, depends_on) values (tests.id('s-keep'), tests.id('s-drop'));
update public.tasks set status = 'waiting' where id = tests.id('s-keep');
select tests.as_member(tests.member_id('w-pm@example.test'));
select lives_ok(format($$select public.merge_tasks(%L, %L)$$, tests.id('s-keep'), tests.id('s-drop')),
  'merging tasks that depend on each other works');
select tests.as_postgres();
select is((select count(*)::int from public.task_dependencies where tests.id('s-keep') in (task_id, depends_on)), 0,
  'the edge between the two merged tasks is dropped, not turned into a self link');

select is((select status from public.tasks where id = tests.id('s-keep')), 'open',
  'a canonical task that only waited on the duplicate is open again');

-- A merge that would close a cycle changes nothing.
select tests.task('c-keep', 'elektrik', 'w-euye@example.test');
select tests.task('c-mid', 'elektrik', 'w-euye@example.test');
select tests.task('c-drop', 'elektrik', 'w-euye@example.test');
insert into public.task_dependencies (task_id, depends_on) values (tests.id('c-keep'), tests.id('c-mid')), (tests.id('c-mid'), tests.id('c-drop'));
select tests.as_member(tests.member_id('w-pm@example.test'));
select throws_ok(format($$select public.merge_tasks(%L, %L)$$, tests.id('c-keep'), tests.id('c-drop')),
  'P0001', 'dependency_cycle', 'a merge that closes a cycle is rejected');
select tests.as_postgres();
select is((select status || '/' || coalesce(evidence_url, '-') from public.tasks where id = tests.id('c-drop')), 'open/-',
  'the rejected merge left the duplicate open (atomic)');
select is((select count(*)::int from public.task_dependencies where task_id = tests.id('c-mid') and depends_on = tests.id('c-drop')), 1,
  'the rejected merge left the edges as they were');

-- Scope and state checks.
select tests.task('m-task', 'mekanik', 'w-muye@example.test');
select tests.task('e-done', 'elektrik', 'w-euye@example.test', 'done');
select tests.as_member(tests.member_id('w-pm@example.test'));
select throws_ok(format($$select public.merge_tasks(%L, %L)$$, tests.id('c-keep'), tests.id('m-task')), 'P0001', 'merge_scope',
  'tasks of different subteams are not merged');
select throws_ok(format($$select public.merge_tasks(%L, %L)$$, tests.id('c-keep'), tests.id('c-keep')), 'P0001', 'merge_same_task',
  'a task cannot be merged into itself');
select throws_ok(format($$select public.merge_tasks(%L, %L)$$, tests.id('c-keep'), tests.id('e-done')), 'P0001', 'task_done',
  'a finished duplicate is not merged');
select throws_ok(format($$select public.merge_tasks(%L, %L)$$, tests.id('e-done'), tests.id('c-keep')), 'P0001', 'task_done',
  'a finished (or already merged) canonical task is not allowed');
select throws_ok(format($$select public.merge_tasks(%L, gen_random_uuid())$$, tests.id('c-keep')), 'P0001', 'task_not_found',
  'an unknown task is rejected');
select tests.as_postgres();

select * from finish();
rollback;
