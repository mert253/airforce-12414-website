-- Private media: storage buckets, storage.objects policies and photo consent.
--
-- Buckets
--   media-private  private, at most 8 MB, webp/jpeg/png. Drafts live at drafts/<uid>/<uuid>.webp.
--                  insert: author | publisher, only into their own drafts/<uid>/ folder
--                  select: author | publisher | media | mentor | pm (previews use signed URLs)
--                  delete: publisher. No update policy: an uploaded object is never overwritten.
--   media-public   public read through the bucket flag; no client may write. Only the server
--                  API (service_role) copies approved photos into it.
--
-- Photo consent (media_assets)
--   update policy: publisher | media | mentor | pm. Column privileges limit clients to
--   visibility, consent_ref and credit; app.guard_media_update() enforces the rest:
--     - private_path, mime, width, height, uploaded_by, created_at, public_path never change
--       (public_path only through public.set_media_public_path(), see below);
--     - moving visibility to or from approved_external needs media | mentor | pm
--       (consent_role_required); a publisher alone cannot approve or un-approve;
--     - approved_external needs a non-empty consent_ref (consent_ref_required) and records
--       consent_approved_by = auth.uid(), consent_approved_at = now(); leaving it clears both;
--     - while a photo is approved, its consent_ref is part of the approval: only
--       media | mentor | pm may change it, and never to empty;
--     - team <-> review and credit edits are open to all four grants.
--
-- System mode (same mechanism as 20261208000100_news.sql)
--   A change counts as system code only when current_setting('app.system', true) = 'on' AND
--   current_user is not a client role (anon / authenticated). public.set_media_public_path()
--   is security definer, executable by service_role only, and turns app.system on with
--   set_config(..., true) for its own duration. app.guard_media_update() is security invoker
--   so current_user is the role that issued the UPDATE.

-- ---------------------------------------------------------------------------
-- Buckets
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('media-private', 'media-private', false, 8388608, array['image/webp', 'image/jpeg', 'image/png']),
  ('media-public', 'media-public', true, 8388608, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function app.can_manage_media() returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.has_grant('publisher') or app.has_grant('media') or app.has_grant('mentor') or app.has_grant('pm')
$$;

create function app.can_approve_media() returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.has_grant('media') or app.has_grant('mentor') or app.has_grant('pm')
$$;

revoke all on function app.can_manage_media(), app.can_approve_media() from public, anon;
grant execute on function app.can_manage_media(), app.can_approve_media() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- storage.objects policies
-- ---------------------------------------------------------------------------
create policy media_private_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'media-private'
    and app.can_write_news()
    and array_length(storage.foldername(name), 1) = 2
    and (storage.foldername(name))[1] = 'drafts'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

create policy media_private_select on storage.objects
  for select to authenticated
  using (bucket_id = 'media-private' and app.can_read_news());

create policy media_private_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'media-private' and app.has_grant('publisher'));

-- ---------------------------------------------------------------------------
-- media_assets: consent columns, update policy and the guard trigger
-- ---------------------------------------------------------------------------
alter table public.media_assets
  add column consent_approved_by uuid references public.members (id),
  add column consent_approved_at timestamptz;

create function app.guard_media_update() returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_system boolean := coalesce(current_setting('app.system', true), '') = 'on'
                      and current_user not in ('anon', 'authenticated');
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

revoke all on function app.guard_media_update() from public, anon, authenticated;

create trigger media_assets_guard_update
  before update on public.media_assets
  for each row execute function app.guard_media_update();

create policy media_assets_update on public.media_assets
  for update to authenticated
  using (app.can_manage_media())
  with check (app.can_manage_media());

grant update (visibility, consent_ref, credit) on public.media_assets to authenticated;

-- ---------------------------------------------------------------------------
-- set_media_public_path: the server API records where it copied an approved photo in
-- media-public (or clears it with null after removing the copy).
-- ---------------------------------------------------------------------------
create function app.set_media_public_path(p_asset uuid, p_public_path text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_visibility text;
  v_prev_system text := coalesce(current_setting('app.system', true), '');
begin
  select m.visibility into v_visibility from public.media_assets m where m.id = p_asset for update;
  if not found then
    raise exception 'media_not_found';
  end if;
  if p_public_path is not null then
    if v_visibility <> 'approved_external' then
      raise exception 'media_not_approved';
    end if;
    if p_public_path !~ '^[A-Za-z0-9][A-Za-z0-9_-]*(/[A-Za-z0-9][A-Za-z0-9_.-]*)*$' or p_public_path like '%..%' then
      raise exception 'invalid_path';
    end if;
  end if;

  perform set_config('app.system', 'on', true);
  update public.media_assets m set public_path = p_public_path where m.id = p_asset;
  perform set_config('app.system', v_prev_system, true);
end;
$$;

revoke all on function app.set_media_public_path(uuid, text) from public, anon, authenticated;
grant execute on function app.set_media_public_path(uuid, text) to service_role;

create function public.set_media_public_path(p_asset uuid, p_public_path text) returns void
language plpgsql set search_path = ''
as $$
begin
  perform app.set_media_public_path(p_asset, p_public_path);
end;
$$;

revoke all on function public.set_media_public_path(uuid, text) from public, anon, authenticated;
grant execute on function public.set_media_public_path(uuid, text) to service_role;
