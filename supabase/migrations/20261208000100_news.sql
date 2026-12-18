-- News desk: articles, their versions per language, media assets, the desired live state,
-- the publish queue and releases.
--
-- Who may do what
--   read     articles, versions, media assets, media_usage: author | publisher | media | mentor | pm
--            desired_live, releases, publish_requests:       author | publisher
--   write    articles and versions: author | publisher, through RLS and column privileges
--            media_assets: insert only (author | publisher, as the uploader, team-only)
--            desired_live, releases, publish_requests: no client writes at all; the server API
--            (service_role) queues requests and public.start_next_release() applies them.
--   anon     only public.get_build_release(), which returns built snapshots (approved content).
--
-- System-only transitions (approved -> superseded)
--   A transition counts as a system transition only when BOTH hold:
--     1. current_setting('app.system', true) = 'on', and
--     2. current_user is not a client role (anon / authenticated).
--   The release function is security definer (owner postgres) and turns app.system on with
--   set_config(..., true) for its own duration (restored before it returns; an error rolls
--   the transaction back), so inside it current_user = postgres and the setting is on.
--   (A function-level `SET app.system` clause is refused for non-superusers: 42501.)
--   app.check_transition() is deliberately security INVOKER, so current_user is the role that issued the UPDATE. A client can call
--   set_config('app.system', 'on', ...) — any role may set a custom setting — but its
--   UPDATE still runs as `authenticated`, so condition 2 fails (pgTAP: "publisher setting
--   app.system still cannot supersede"). A client cannot become another role: PostgREST
--   only switches between anon/authenticated/service_role, and `authenticated` is not a
--   member of postgres or service_role.
--
-- Errors are raised as their API code (`raise exception 'missing_fields'`, SQLSTATE P0001).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.articles (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  category text not null check (category in ('Takımdan', 'Özel Günler', 'FRC Gelişmeleri', 'Teknik')),
  created_by uuid references public.members (id) default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  private_path text unique not null,
  mime text not null,
  width int not null check (width > 0),
  height int not null check (height > 0),
  credit text,
  visibility text not null default 'team' check (visibility in ('team', 'review', 'approved_external')),
  consent_ref text,
  public_path text,
  uploaded_by uuid references public.members (id) default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.article_versions (
  id uuid primary key default gen_random_uuid(),
  article_id uuid not null references public.articles (id),
  lang text not null check (lang in ('tr', 'en')),
  number int not null,
  status text not null default 'draft'
    check (status in ('draft', 'in_review', 'changes_requested', 'approved', 'superseded')),
  title text not null default '',
  summary text not null default '',
  paragraphs text[] not null default '{}',
  publish_date date,
  cover_asset_id uuid references public.media_assets (id),
  cover_alt text not null default '',
  source_url text,
  review_note text,
  author_id uuid references public.members (id) default auth.uid(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  based_on uuid references public.article_versions (id),
  lock_version int not null default 1,
  updated_at timestamptz not null default now(),
  unique (article_id, lang, number)
);

-- At most one open (editable or in review) version per article and language.
create unique index article_versions_one_open_idx on public.article_versions (article_id, lang)
  where status in ('draft', 'in_review', 'changes_requested');
create index article_versions_cover_idx on public.article_versions (cover_asset_id) where cover_asset_id is not null;

-- version_id null = withdrawn.
create table public.desired_live (
  article_id uuid not null references public.articles (id),
  lang text not null check (lang in ('tr', 'en')),
  version_id uuid references public.article_versions (id),
  updated_at timestamptz not null default now(),
  primary key (article_id, lang)
);

create index desired_live_version_idx on public.desired_live (version_id);

create table public.releases (
  id bigserial primary key,
  snapshot jsonb not null,
  status text not null check (status in ('building', 'live', 'failed')),
  created_at timestamptz not null default now(),
  triggered_at timestamptz,
  last_checked_at timestamptz,
  verified_at timestamptz,
  error text
);

create table public.publish_requests (
  id bigserial primary key,
  idempotency_key uuid unique not null,
  kind text not null check (kind in ('publish', 'withdraw')),
  article_id uuid not null references public.articles (id),
  lang text not null check (lang in ('tr', 'en')),
  version_id uuid references public.article_versions (id),
  requested_by uuid references public.members (id),
  status text not null default 'queued' check (status in ('queued', 'building', 'live', 'failed')),
  release_id bigint references public.releases (id),
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint publish_requests_publish_needs_version check (kind = 'withdraw' or version_id is not null)
);

create index publish_requests_queued_idx on public.publish_requests (id) where status = 'queued';

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function app.can_read_news() returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.has_grant('author') or app.has_grant('publisher') or app.has_grant('media')
      or app.has_grant('mentor') or app.has_grant('pm')
$$;

create function app.can_write_news() returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.has_grant('author') or app.has_grant('publisher')
$$;

create function app.version_is_live(p_version uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.desired_live d where d.version_id = p_version)
$$;

-- Everything a version needs before review and approval.
create function app.version_is_complete(v public.article_versions) returns boolean
language sql immutable set search_path = ''
as $$
  select btrim(coalesce(v.title, '')) <> ''
     and btrim(coalesce(v.summary, '')) <> ''
     and exists (select 1 from unnest(coalesce(v.paragraphs, '{}')) p where btrim(p) <> '')
     and v.publish_date is not null
     and (v.cover_asset_id is null or btrim(coalesce(v.cover_alt, '')) <> '')
$$;

revoke all on function app.can_read_news(), app.can_write_news(), app.version_is_live(uuid),
  app.version_is_complete(public.article_versions) from public, anon;
grant execute on function app.can_read_news(), app.can_write_news(), app.version_is_live(uuid),
  app.version_is_complete(public.article_versions) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- New versions: the database assigns number and lock_version; based_on must be a version
-- of the same article and language. security definer so number counts every version.
create function app.prepare_version() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.number := coalesce((select max(v.number) from public.article_versions v
                           where v.article_id = new.article_id and v.lang = new.lang), 0) + 1;
  new.lock_version := 1;
  new.updated_at := now();
  if new.based_on is not null and not exists (
    select 1 from public.article_versions b
     where b.id = new.based_on and b.article_id = new.article_id and b.lang = new.lang
  ) then
    raise exception 'invalid_based_on';
  end if;
  return new;
end;
$$;

-- Content may change only while the version is editable; identity columns never change.
create function app.save_version() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.article_id <> old.article_id or new.lang <> old.lang or new.number <> old.number
     or new.author_id is distinct from old.author_id or new.based_on is distinct from old.based_on then
    raise exception 'version_immutable';
  end if;
  if (new.title, new.summary, new.paragraphs, new.publish_date, new.cover_asset_id, new.cover_alt, new.source_url)
     is distinct from
     (old.title, old.summary, old.paragraphs, old.publish_date, old.cover_asset_id, old.cover_alt, old.source_url)
     and old.status not in ('draft', 'changes_requested') then
    raise exception 'version_immutable';
  end if;
  new.lock_version := old.lock_version + 1;
  new.updated_at := now();
  return new;
end;
$$;

-- The review state machine. security INVOKER on purpose: current_user must be the role
-- that issued the UPDATE (see "System-only transitions" at the top).
create function app.check_transition() returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_system boolean := coalesce(current_setting('app.system', true), '') = 'on'
                      and current_user not in ('anon', 'authenticated');
  v_publisher boolean;
  v_author boolean;
  v_visibility text;
begin
  if new.status = old.status then
    return new;
  end if;

  v_publisher := coalesce(app.has_grant('publisher'), false);
  v_author := coalesce(old.author_id = auth.uid(), false) and coalesce(app.has_grant('author'), false);

  if old.status in ('draft', 'changes_requested') and new.status = 'in_review' then
    if not (v_author or v_publisher) then
      raise exception 'invalid_transition';
    end if;
    if not app.version_is_complete(new) then
      raise exception 'missing_fields';
    end if;

  elsif old.status = 'in_review' and new.status = 'changes_requested' then
    if not v_publisher then
      raise exception 'invalid_transition';
    end if;
    if btrim(coalesce(new.review_note, '')) = '' then
      raise exception 'review_note_required';
    end if;

  elsif old.status = 'in_review' and new.status = 'approved' then
    if not v_publisher then
      raise exception 'invalid_transition';
    end if;
    if not app.version_is_complete(new) then
      raise exception 'missing_fields';
    end if;
    if new.cover_asset_id is not null then
      -- Read under the caller's RLS; an asset the publisher cannot see counts as not approved.
      select m.visibility into v_visibility from public.media_assets m where m.id = new.cover_asset_id;
      if v_visibility is distinct from 'approved_external' then
        raise exception 'cover_not_approved';
      end if;
    end if;
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();

  elsif old.status = 'approved' and new.status = 'superseded' and v_system then
    null;

  else
    raise exception 'invalid_transition';
  end if;

  return new;
end;
$$;

-- A published article keeps its URL.
create function app.guard_article_slug() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.slug <> old.slug and exists (select 1 from public.desired_live d where d.article_id = old.id) then
    raise exception 'slug_locked';
  end if;
  return new;
end;
$$;

revoke all on function app.prepare_version(), app.save_version(), app.check_transition(),
  app.guard_article_slug() from public, anon, authenticated;

create trigger article_versions_prepare
  before insert on public.article_versions
  for each row execute function app.prepare_version();

-- Before-update triggers fire in name order: check_transition, then save_version.
create trigger article_versions_check_transition
  before update on public.article_versions
  for each row execute function app.check_transition();

create trigger article_versions_save_version
  before update on public.article_versions
  for each row execute function app.save_version();

create trigger articles_guard_slug
  before update of slug on public.articles
  for each row execute function app.guard_article_slug();

-- ---------------------------------------------------------------------------
-- media_usage: where each asset is used, and whether that version is live.
-- ---------------------------------------------------------------------------
create view public.media_usage with (security_invoker = true) as
  select m.id as asset_id,
         v.article_id,
         a.slug,
         v.lang,
         v.id as version_id,
         v.status as version_status,
         app.version_is_live(v.id) as is_live
    from public.media_assets m
    join public.article_versions v on v.cover_asset_id = m.id
    join public.articles a on a.id = v.article_id;

-- ---------------------------------------------------------------------------
-- Row level security and privileges
-- ---------------------------------------------------------------------------
alter table public.articles enable row level security;
alter table public.media_assets enable row level security;
alter table public.article_versions enable row level security;
alter table public.desired_live enable row level security;
alter table public.releases enable row level security;
alter table public.publish_requests enable row level security;

create policy articles_select on public.articles
  for select to authenticated using (app.can_read_news());
create policy articles_insert on public.articles
  for insert to authenticated with check (created_by = auth.uid() and app.can_write_news());
create policy articles_update on public.articles
  for update to authenticated
  using ((created_by = auth.uid() and app.has_grant('author')) or app.has_grant('publisher'))
  with check ((created_by = auth.uid() and app.has_grant('author')) or app.has_grant('publisher'));

create policy media_assets_select on public.media_assets
  for select to authenticated using (app.can_read_news());
create policy media_assets_insert on public.media_assets
  for insert to authenticated
  with check (uploaded_by = auth.uid() and visibility = 'team' and app.can_write_news());

create policy article_versions_select on public.article_versions
  for select to authenticated using (app.can_read_news());
create policy article_versions_insert on public.article_versions
  for insert to authenticated
  with check (author_id = auth.uid() and status = 'draft' and app.can_write_news());
-- Which status changes are allowed is app.check_transition()'s job.
create policy article_versions_update on public.article_versions
  for update to authenticated
  using ((author_id = auth.uid() and app.has_grant('author')
          and status in ('draft', 'changes_requested', 'in_review'))
         or app.has_grant('publisher'))
  with check ((author_id = auth.uid() and app.has_grant('author')) or app.has_grant('publisher'));

create policy desired_live_select on public.desired_live
  for select to authenticated using (app.can_write_news());
create policy releases_select on public.releases
  for select to authenticated using (app.can_write_news());
create policy publish_requests_select on public.publish_requests
  for select to authenticated using (app.can_write_news());

-- Start from nothing, then grant exactly what the policies above need. Without the
-- privilege a write fails with 42501 instead of silently touching zero rows.
revoke all on public.articles, public.media_assets, public.article_versions, public.desired_live,
  public.releases, public.publish_requests, public.media_usage from anon, authenticated;
revoke all on sequence public.releases_id_seq, public.publish_requests_id_seq from anon, authenticated;

grant select on public.articles, public.media_assets, public.article_versions, public.desired_live,
  public.releases, public.publish_requests, public.media_usage to authenticated;
grant insert (slug, category, created_by), update (slug, category) on public.articles to authenticated;
grant insert (private_path, mime, width, height, credit, uploaded_by) on public.media_assets to authenticated;
grant insert (article_id, lang, title, summary, paragraphs, publish_date, cover_asset_id, cover_alt,
              source_url, author_id, based_on),
      update (title, summary, paragraphs, publish_date, cover_asset_id, cover_alt, source_url, status, review_note)
  on public.article_versions to authenticated;

-- ---------------------------------------------------------------------------
-- start_revision: a new draft from an approved or live version (security invoker, so
-- RLS and the insert policy apply to the caller). Returns the open version if one exists.
-- ---------------------------------------------------------------------------
create function public.start_revision(p_version uuid) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v public.article_versions;
  v_id uuid;
begin
  select * into v from public.article_versions av where av.id = p_version;
  if not found then
    raise exception 'version_not_found';
  end if;
  if v.status <> 'approved' and not app.version_is_live(v.id) then
    raise exception 'invalid_transition';
  end if;

  select av.id into v_id from public.article_versions av
   where av.article_id = v.article_id and av.lang = v.lang
     and av.status in ('draft', 'in_review', 'changes_requested');
  if found then
    return v_id;
  end if;

  begin
    insert into public.article_versions (article_id, lang, title, summary, paragraphs, publish_date,
                                         cover_asset_id, cover_alt, source_url, based_on, author_id)
    values (v.article_id, v.lang, v.title, v.summary, v.paragraphs, v.publish_date,
            v.cover_asset_id, v.cover_alt, v.source_url, v.id, auth.uid())
    returning id into v_id;
  exception when unique_violation then
    -- Someone opened a version at the same moment: return theirs.
    select av.id into v_id from public.article_versions av
     where av.article_id = v.article_id and av.lang = v.lang
       and av.status in ('draft', 'in_review', 'changes_requested');
    if v_id is null then
      raise;
    end if;
  end;
  return v_id;
end;
$$;

revoke all on function public.start_revision(uuid) from public, anon;
grant execute on function public.start_revision(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Snapshots
-- ---------------------------------------------------------------------------
create function app.version_snapshot(p_version uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
           'versionId', v.id,
           'title', v.title,
           'summary', v.summary,
           'paragraphs', coalesce((select jsonb_agg(p order by i)
                                     from unnest(v.paragraphs) with ordinality u(p, i)
                                    where btrim(p) <> ''), '[]'::jsonb),
           'date', to_char(v.publish_date, 'YYYY-MM-DD'),
           'sourceUrl', v.source_url,
           'cover', (select jsonb_build_object('publicPath', m.public_path, 'width', m.width,
                                               'height', m.height, 'alt', v.cover_alt)
                       from public.media_assets m where m.id = v.cover_asset_id))
    from public.article_versions v
   where v.id = p_version
$$;

-- The articles whose TR is in desired_live, newest TR date first, then slug.
create function app.build_snapshot(p_release bigint, p_at timestamptz) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
           'releaseId', p_release,
           'createdAt', to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
           'articles', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'articleId', a.id,
                      'slug', a.slug,
                      'category', a.category,
                      'tr', app.version_snapshot(tr.version_id),
                      'en', case when en.version_id is null then null else app.version_snapshot(en.version_id) end)
                    order by tv.publish_date desc, a.slug)
               from public.articles a
               join public.desired_live tr on tr.article_id = a.id and tr.lang = 'tr' and tr.version_id is not null
               join public.article_versions tv on tv.id = tr.version_id
               left join public.desired_live en on en.article_id = a.id and en.lang = 'en'
           ), '[]'::jsonb))
$$;

revoke all on function app.version_snapshot(uuid), app.build_snapshot(bigint, timestamptz)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- start_next_release: applies the queue to desired_live and starts one release.
-- ---------------------------------------------------------------------------
create function app.start_next_release() returns public.releases
language plpgsql security definer set search_path = ''
as $$
declare
  r public.publish_requests;
  v public.article_versions;
  v_cover public.media_assets;
  v_error text;
  v_included bigint[] := '{}';
  v_release public.releases;
  v_id bigint;
  v_at timestamptz := now();
  v_prev_system text := coalesce(current_setting('app.system', true), '');
begin
  perform pg_advisory_xact_lock(12414);

  if exists (select 1 from public.releases rl where rl.status = 'building') then
    return null;
  end if;

  perform set_config('app.system', 'on', true);

  for r in select * from public.publish_requests pr where pr.status = 'queued' order by pr.id for update loop
    v_error := null;

    if r.kind = 'publish' then
      select * into v from public.article_versions av where av.id = r.version_id;
      if not found or v.article_id <> r.article_id or v.lang <> r.lang then
        v_error := 'version_mismatch';
      elsif v.status <> 'approved' then
        v_error := 'version_not_approved';
      elsif r.lang = 'en' and not exists (
        select 1 from public.desired_live d
         where d.article_id = r.article_id and d.lang = 'tr' and d.version_id is not null
      ) then
        v_error := 'tr_required';
      elsif v.cover_asset_id is not null then
        select * into v_cover from public.media_assets m where m.id = v.cover_asset_id;
        if v_cover.visibility <> 'approved_external' then
          v_error := 'cover_not_approved';
        elsif v_cover.public_path is null then
          v_error := 'cover_not_public';
        end if;
      end if;

      if v_error is null then
        insert into public.desired_live (article_id, lang, version_id, updated_at)
        values (r.article_id, r.lang, r.version_id, now())
        on conflict (article_id, lang) do update
          set version_id = excluded.version_id, updated_at = excluded.updated_at;
      end if;
    else
      -- Withdrawing TR takes the article down in both languages.
      update public.desired_live d
         set version_id = null, updated_at = now()
       where d.article_id = r.article_id and (d.lang = r.lang or r.lang = 'tr');
    end if;

    if v_error is null then
      v_included := v_included || r.id;
    else
      update public.publish_requests pr set status = 'failed', error = v_error, updated_at = now()
       where pr.id = r.id;
    end if;
  end loop;

  if cardinality(v_included) = 0 then
    perform set_config('app.system', v_prev_system, true);
    return null;
  end if;

  -- The newly published language's older approved versions are superseded.
  update public.article_versions av
     set status = 'superseded'
    from public.desired_live d
   where d.article_id = av.article_id and d.lang = av.lang
     and av.status = 'approved' and av.id <> d.version_id
     and exists (select 1 from public.publish_requests pr
                  where pr.id = any (v_included) and pr.kind = 'publish'
                    and pr.article_id = d.article_id and pr.lang = d.lang);

  v_id := nextval('public.releases_id_seq');
  insert into public.releases (id, snapshot, status, created_at)
  values (v_id, app.build_snapshot(v_id, v_at), 'building', v_at)
  returning * into v_release;

  update public.publish_requests pr
     set status = 'building', release_id = v_id, updated_at = now()
   where pr.id = any (v_included);

  perform set_config('app.system', v_prev_system, true);
  return v_release;
end;
$$;

revoke all on function app.start_next_release() from public, anon, authenticated;
grant execute on function app.start_next_release() to service_role;

create function public.start_next_release() returns public.releases
language plpgsql set search_path = ''
as $$
begin
  return app.start_next_release();
end;
$$;

revoke all on function public.start_next_release() from public, anon, authenticated;
grant execute on function public.start_next_release() to service_role;

-- ---------------------------------------------------------------------------
-- get_build_release: what the static site build renders. Newest building release, else
-- newest live release, else an empty one. Snapshots only ever hold approved versions.
-- ---------------------------------------------------------------------------
create function public.get_build_release() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select rl.snapshot from public.releases rl where rl.status = 'building' order by rl.id desc limit 1),
    (select rl.snapshot from public.releases rl where rl.status = 'live' order by rl.id desc limit 1),
    '{"releaseId":0,"articles":[]}'::jsonb)
$$;

revoke all on function public.get_build_release() from public;
grant execute on function public.get_build_release() to anon, authenticated, service_role;
