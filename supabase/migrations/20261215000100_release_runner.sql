-- Release runner: the atomic state changes the server API makes while a release is built
-- and verified, plus three corrections to the news and storage migrations.
--
-- Release state machine (one release building at a time; public.start_next_release()):
--   building --finish_release(live)---> live    release.verified_at, its requests live
--   building --finish_release(failed)-> failed  release + requests failed with the error;
--            desired_live goes back to the newest live release's snapshot (empty when there
--            is none) and versions superseded by the failed release are approved again,
--            so the same version can be published again ("Tekrar dene").
--   claim_release_check(): lets exactly one poller verify per interval.
--   mark_release_triggered(): the deploy hook accepted the build.
-- All three are security definer (owner postgres), app.* with public wrappers executable by
-- service_role only.
--
-- Corrections
--   1. System mode is an allowlist of roles: current_user in (postgres, service_role,
--      supabase_admin) instead of "not anon/authenticated" (app.check_transition and
--      app.guard_media_update). Any other role setting app.system gets nothing.
--   2. superseded -> approved is allowed in system mode only (rollback of a failed release).
--   3. start_next_release supersedes only approved versions numbered LOWER than the newly
--      published one (a newer approved version stays approved) and records what it
--      superseded in releases.superseded_versions.

alter table public.releases add column superseded_versions uuid[] not null default '{}';

-- ---------------------------------------------------------------------------
-- 1 + 2: the review state machine with the allowlist and the rollback transition.
-- ---------------------------------------------------------------------------
create or replace function app.check_transition() returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_system boolean := coalesce(current_setting('app.system', true), '') = 'on'
                      and current_user in ('postgres', 'service_role', 'supabase_admin');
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

  elsif old.status = 'superseded' and new.status = 'approved' and v_system then
    null;

  else
    raise exception 'invalid_transition';
  end if;

  return new;
end;
$$;

create or replace function app.guard_media_update() returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_system boolean := coalesce(current_setting('app.system', true), '') = 'on'
                      and current_user in ('postgres', 'service_role', 'supabase_admin');
  v_approver boolean;
begin
  if (new.private_path, new.mime, new.width, new.height, new.uploaded_by, new.created_at)
     is distinct from
     (old.private_path, old.mime, old.width, old.height, old.uploaded_by, old.created_at) then
    raise exception 'media_immutable';
  end if;

  if v_system then
    return new;
  end if;

  if new.public_path is distinct from old.public_path then
    raise exception 'media_immutable';
  end if;

  v_approver := coalesce(app.can_approve_media(), false);

  if new.visibility is distinct from old.visibility
     and 'approved_external' in (new.visibility, old.visibility) then
    if not v_approver then
      raise exception 'consent_role_required';
    end if;
  elsif new.visibility = 'approved_external'
        and new.consent_ref is distinct from old.consent_ref and not v_approver then
    raise exception 'consent_role_required';
  end if;

  if new.visibility = 'approved_external' then
    if btrim(coalesce(new.consent_ref, '')) = '' then
      raise exception 'consent_ref_required';
    end if;
    if old.visibility <> 'approved_external' then
      new.consent_approved_by := auth.uid();
      new.consent_approved_at := now();
    else
      new.consent_approved_by := old.consent_approved_by;
      new.consent_approved_at := old.consent_approved_at;
    end if;
  else
    new.consent_approved_by := null;
    new.consent_approved_at := null;
  end if;

  return new;
end;
$$;

revoke all on function app.check_transition(), app.guard_media_update() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3: start_next_release, superseding only older approved versions.
-- ---------------------------------------------------------------------------
create or replace function app.start_next_release() returns public.releases
language plpgsql security definer set search_path = ''
as $$
declare
  r public.publish_requests;
  v public.article_versions;
  v_cover public.media_assets;
  v_error text;
  v_included bigint[] := '{}';
  v_superseded uuid[];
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

  -- Approved versions older than the newly published one (same article and language) are
  -- superseded; newer approved versions stay approved.
  with superseded as (
    update public.article_versions av
       set status = 'superseded'
      from public.desired_live d
      join public.article_versions nv on nv.id = d.version_id
     where d.article_id = av.article_id and d.lang = av.lang
       and av.status = 'approved' and av.number < nv.number
       and exists (select 1 from public.publish_requests pr
                    where pr.id = any (v_included) and pr.kind = 'publish'
                      and pr.article_id = d.article_id and pr.lang = d.lang)
    returning av.id
  )
  select coalesce(array_agg(s.id order by s.id), '{}') into v_superseded from superseded s;

  v_id := nextval('public.releases_id_seq');
  insert into public.releases (id, snapshot, status, created_at, superseded_versions)
  values (v_id, app.build_snapshot(v_id, v_at), 'building', v_at, v_superseded)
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

-- ---------------------------------------------------------------------------
-- Release runner functions
-- ---------------------------------------------------------------------------

-- The (article, language, version) rows a release snapshot puts live.
create function app.snapshot_live_rows(p_snapshot jsonb)
returns table (article_id uuid, lang text, version_id uuid)
language sql immutable set search_path = ''
as $$
  select (a ->> 'articleId')::uuid, 'tr'::text, (a -> 'tr' ->> 'versionId')::uuid
    from jsonb_array_elements(coalesce(p_snapshot -> 'articles', '[]'::jsonb)) a
   where jsonb_typeof(a -> 'tr') = 'object'
  union all
  select (a ->> 'articleId')::uuid, 'en'::text, (a -> 'en' ->> 'versionId')::uuid
    from jsonb_array_elements(coalesce(p_snapshot -> 'articles', '[]'::jsonb)) a
   where jsonb_typeof(a -> 'en') = 'object'
$$;

create function app.finish_release(p_release bigint, p_status text, p_error text default null) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_release public.releases;
  v_live jsonb;
  v_prev_system text := coalesce(current_setting('app.system', true), '');
begin
  if p_status is null or p_status not in ('live', 'failed') then
    raise exception 'invalid_status';
  end if;
  perform pg_advisory_xact_lock(12414);

  update public.releases rl
     set status = p_status,
         verified_at = case when p_status = 'live' then now() end,
         error = case when p_status = 'failed' then coalesce(nullif(btrim(p_error), ''), 'failed') end
   where rl.id = p_release and rl.status = 'building'
  returning * into v_release;
  if not found then
    return false;
  end if;

  update public.publish_requests pr
     set status = p_status, error = v_release.error, updated_at = now()
   where pr.release_id = p_release and pr.status = 'building';

  if p_status = 'live' then
    return true;
  end if;

  -- Failed: desired_live goes back to what the site serves, the newest live release.
  select rl.snapshot into v_live from public.releases rl where rl.status = 'live' order by rl.id desc limit 1;

  perform set_config('app.system', 'on', true);

  update public.desired_live d
     set version_id = null, updated_at = now()
   where d.version_id is not null
     and not exists (select 1 from app.snapshot_live_rows(v_live) t
                      where t.article_id = d.article_id and t.lang = d.lang and t.version_id = d.version_id);

  insert into public.desired_live (article_id, lang, version_id, updated_at)
  select t.article_id, t.lang, t.version_id, now() from app.snapshot_live_rows(v_live) t
  on conflict (article_id, lang) do update
    set version_id = excluded.version_id, updated_at = excluded.updated_at
    where public.desired_live.version_id is distinct from excluded.version_id;

  -- What the failed release superseded, and whatever is live again, is approved again.
  update public.article_versions av
     set status = 'approved'
   where av.status = 'superseded'
     and (av.id = any (v_release.superseded_versions)
          or av.id in (select d.version_id from public.desired_live d where d.version_id is not null));

  perform set_config('app.system', v_prev_system, true);
  return true;
end;
$$;

create function app.claim_release_check(p_release bigint, p_min_seconds int default 10) returns boolean
language sql security definer set search_path = ''
as $$
  with claimed as (
    update public.releases rl
       set last_checked_at = now()
     where rl.id = p_release and rl.status = 'building'
       and (rl.last_checked_at is null
            or rl.last_checked_at <= now() - make_interval(secs => greatest(coalesce(p_min_seconds, 10), 0)))
    returning rl.id
  )
  select exists (select 1 from claimed)
$$;

create function app.mark_release_triggered(p_release bigint) returns boolean
language sql security definer set search_path = ''
as $$
  with marked as (
    update public.releases rl set triggered_at = now()
     where rl.id = p_release and rl.status = 'building'
    returning rl.id
  )
  select exists (select 1 from marked)
$$;

revoke all on function app.snapshot_live_rows(jsonb), app.finish_release(bigint, text, text),
  app.claim_release_check(bigint, int), app.mark_release_triggered(bigint) from public, anon, authenticated;
grant execute on function app.finish_release(bigint, text, text), app.claim_release_check(bigint, int),
  app.mark_release_triggered(bigint) to service_role;

create function public.finish_release(p_release bigint, p_status text, p_error text default null) returns boolean
language plpgsql set search_path = ''
as $$
begin
  return app.finish_release(p_release, p_status, p_error);
end;
$$;

create function public.claim_release_check(p_release bigint, p_min_seconds int default 10) returns boolean
language plpgsql set search_path = ''
as $$
begin
  return app.claim_release_check(p_release, p_min_seconds);
end;
$$;

create function public.mark_release_triggered(p_release bigint) returns boolean
language plpgsql set search_path = ''
as $$
begin
  return app.mark_release_triggered(p_release);
end;
$$;

revoke all on function public.finish_release(bigint, text, text), public.claim_release_check(bigint, int),
  public.mark_release_triggered(bigint) from public, anon, authenticated;
grant execute on function public.finish_release(bigint, text, text), public.claim_release_check(bigint, int),
  public.mark_release_triggered(bigint) to service_role;
