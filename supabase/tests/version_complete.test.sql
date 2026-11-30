-- Version completeness treats any whitespace as empty: tab, newline and NBSP (U+00A0) too,
-- the same rule as missingFields() in panel/src/lib/article-state.js.
begin;
create extension if not exists pgtap with schema extensions;

select plan(17);

create function pg_temp.complete(p_patch jsonb) returns boolean
language sql
as $$
  select app.version_is_complete(jsonb_populate_record(null::public.article_versions,
    '{"title":"Başlık","summary":"Özet","paragraphs":["Paragraf"],"publish_date":"2026-12-20","cover_alt":""}'::jsonb || p_patch))
$$;

select ok(pg_temp.complete('{}'), 'a filled version is complete');
select ok(pg_temp.complete(jsonb_build_object('cover_asset_id', gen_random_uuid(), 'cover_alt', 'Robot')),
  'a cover with alternative text is complete');

select ok(not pg_temp.complete(jsonb_build_object('title', E'\t')), 'tab-only title is empty');
select ok(not pg_temp.complete(jsonb_build_object('title', E'\n')), 'newline-only title is empty');
select ok(not pg_temp.complete(jsonb_build_object('title', E' ')), 'NBSP-only title is empty');

select ok(not pg_temp.complete(jsonb_build_object('summary', E'\t')), 'tab-only summary is empty');
select ok(not pg_temp.complete(jsonb_build_object('summary', E'\n')), 'newline-only summary is empty');
select ok(not pg_temp.complete(jsonb_build_object('summary', E' ')), 'NBSP-only summary is empty');

select ok(not pg_temp.complete(jsonb_build_object('paragraphs', jsonb_build_array(E'\t', E'\n', E' '))),
  'whitespace-only paragraphs are empty');
select ok(pg_temp.complete(jsonb_build_object('paragraphs', jsonb_build_array(E'\n', E' metin'))),
  'one paragraph with text is enough');

select ok(not pg_temp.complete(jsonb_build_object('cover_asset_id', gen_random_uuid(), 'cover_alt', E'\t')), 'tab-only cover_alt is empty');
select ok(not pg_temp.complete(jsonb_build_object('cover_asset_id', gen_random_uuid(), 'cover_alt', E'\n')), 'newline-only cover_alt is empty');
select ok(not pg_temp.complete(jsonb_build_object('cover_asset_id', gen_random_uuid(), 'cover_alt', E' ')), 'NBSP-only cover_alt is empty');

select ok(app.is_blank(E' \t\r\n 　﻿'), 'is_blank: mixed whitespace');
select ok(app.is_blank(null) and app.is_blank(''), 'is_blank: null and empty');
select ok(not app.is_blank(E' a '), 'is_blank: text between NBSPs');

-- Published snapshots drop whitespace-only paragraphs with the same rule.
select ok(pg_get_functiondef('app.version_snapshot(uuid)'::regprocedure) ~ 'app\.is_blank\(p\)',
  'version_snapshot filters paragraphs with app.is_blank');

select * from finish();
rollback;
