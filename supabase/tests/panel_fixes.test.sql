begin;
create extension if not exists pgtap with schema extensions;
\ir _helpers.psql
select plan(13);

select tests.create_member('f-admin@example.test', '{admin}');
select tests.create_member('f-author@example.test', '{author}', '[{"slug":"mekanik","isLead":true}]');
select tests.create_member('f-pub@example.test', '{publisher}');
select tests.create_member('f-plain@example.test');

-- Category of a live article
insert into public.articles (id, slug, category, created_by)
values ('00000000-0000-4000-8000-00000000f001', 'f-haber', 'Teknik', tests.member_id('f-author@example.test'));
insert into public.article_versions (id, article_id, lang, title, author_id)
values ('00000000-0000-4000-8000-00000000f002', '00000000-0000-4000-8000-00000000f001', 'tr', 'F', tests.member_id('f-author@example.test'));

select tests.as_member(tests.member_id('f-author@example.test'));
select lives_ok($$update public.articles set category = 'Takımdan' where slug = 'f-haber'$$, 'an author changes the category before the article is live');
select tests.as_postgres();
insert into public.desired_live (article_id, lang, version_id) values ('00000000-0000-4000-8000-00000000f001', 'tr', '00000000-0000-4000-8000-00000000f002');
select tests.as_member(tests.member_id('f-author@example.test'));
select throws_ok($$update public.articles set category = 'Teknik' where slug = 'f-haber'$$, 'P0001', 'category_locked', 'an author cannot change it once live');
select tests.as_member(tests.member_id('f-pub@example.test'));
select lives_ok($$update public.articles set category = 'Teknik' where slug = 'f-haber'$$, 'a publisher can');
select tests.as_postgres();

-- Audit only real changes
select app.update_member(tests.member_id('f-admin@example.test'), tests.member_id('f-author@example.test'), 'active', '{author}', '[{"slug":"mekanik","isLead":true}]');
select is((select count(*)::int from public.audit_log where target_id = tests.member_id('f-author@example.test')::text), 0, 'saving the same values writes no record');
select app.update_member(tests.member_id('f-admin@example.test'), tests.member_id('f-author@example.test'), null, '{author,media}', '[{"slug":"mekanik","isLead":true}]');
select is((select details from public.audit_log where target_id = tests.member_id('f-author@example.test')::text), '{"grants":["author","media"]}'::jsonb, 'only the changed part is recorded');
select app.update_member(tests.member_id('f-admin@example.test'), tests.member_id('f-author@example.test'), null, null, '[{"slug":"mekanik","isLead":false}]');
select is((select is_lead from public.subteam_members where member_id = tests.member_id('f-author@example.test')), false, 'a changed lead flag is saved');
select app.update_member(tests.member_id('f-admin@example.test'), tests.member_id('f-author@example.test'), null, '{}', '[]');
select is((select count(*)::int from public.member_grants where member_id = tests.member_id('f-author@example.test')), 0, 'every grant can be removed');

-- Audit log read rule
insert into public.audit_log (action, target_type, target_id) values ('publish.request', 'article', 'x');
select tests.as_member(tests.member_id('f-pub@example.test'));
select is((select array_agg(distinct target_type) from public.audit_log), '{article}'::text[], 'a publisher reads article rows only');
select tests.as_member(tests.member_id('f-plain@example.test'));
select is((select count(*)::int from public.audit_log), 0, 'a plain member reads nothing');
select tests.as_member(tests.member_id('f-admin@example.test'));
select ok((select count(distinct target_type) from public.audit_log) > 1, 'an admin reads every type');
select tests.as_postgres();

-- Season
set constraints all immediate;
select throws_ok($$update public.settings set value = '2099' where key = 'current_season'$$, 'P0001', 'last_admin', 'the season cannot leave the admins behind');
set constraints all deferred;
update public.settings set value = '2099' where key = 'current_season';
update public.members set season = 2099 where email = 'f-admin@example.test';
select lives_ok($$set constraints all immediate$$, 'moving the admin in the same transaction works');
select is(app.current_season(), 2099, 'the season moved');

select * from finish();
rollback;
