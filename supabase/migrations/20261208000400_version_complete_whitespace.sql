-- Completeness treats any whitespace as empty, not only spaces: btrim() left a summary of a
-- tab, a newline or a no-break space (U+00A0) "complete" while the panel showed it as missing.
-- The character set is exactly JavaScript's String.prototype.trim() / \s, so
-- missingFields() in panel/src/lib/article-state.js applies the same rule.

create function app.is_blank(p text) returns boolean
language sql immutable set search_path = ''
as $$
  select p is null
      or p ~ E'^[ \\t\\n\\v\\f\\r\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]*$'
$$;

revoke all on function app.is_blank(text) from public, anon;
grant execute on function app.is_blank(text) to authenticated, service_role;

create or replace function app.version_is_complete(v public.article_versions) returns boolean
language sql immutable set search_path = ''
as $$
  select not app.is_blank(v.title)
     and not app.is_blank(v.summary)
     and exists (select 1 from unnest(coalesce(v.paragraphs, '{}')) p where not app.is_blank(p))
     and v.publish_date is not null
     and (v.cover_asset_id is null or not app.is_blank(v.cover_alt))
$$;

-- Published snapshots drop whitespace-only paragraphs by the same rule.
create or replace function app.version_snapshot(p_version uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
           'versionId', v.id,
           'title', v.title,
           'summary', v.summary,
           'paragraphs', coalesce((select jsonb_agg(p order by i)
                                     from unnest(v.paragraphs) with ordinality u(p, i)
                                    where not app.is_blank(p)), '[]'::jsonb),
           'date', to_char(v.publish_date, 'YYYY-MM-DD'),
           'sourceUrl', v.source_url,
           'cover', (select jsonb_build_object('publicPath', m.public_path, 'width', m.width,
                                               'height', m.height, 'alt', v.cover_alt)
                       from public.media_assets m where m.id = v.cover_asset_id))
    from public.article_versions v
   where v.id = p_version
$$;
