-- Final hardening of the panel's database rules.
--
--   1. version_snapshot: a cover is part of the snapshot only while it is approved for external
--      use and has a public copy. When consent is withdrawn the cleanup clears public_path;
--      the snapshot then carries "cover": null instead of a cover without a file.
--   2. update_member: deactivating a member revokes their pending invitations, so an old
--      invitation cannot bring them back.
--   3. review_note changes only together with in_review -> changes_requested (the publisher's
--      request). Authors cannot rewrite or clear it, and nobody edits it afterwards.
--   4. media_assets insert: the row must point into the uploader's own drafts/<uid>/ folder
--      and be a WebP or JPEG (what the panel's image preparation produces).

-- ---------------------------------------------------------------------------
-- 1. Snapshots never carry a cover that is not public.
-- ---------------------------------------------------------------------------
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
                       from public.media_assets m
                      where m.id = v.cover_asset_id
                        and m.visibility = 'approved_external'
                        and m.public_path is not null))
    from public.article_versions v
   where v.id = p_version
$$;

-- ---------------------------------------------------------------------------
-- 2. Deactivation revokes pending invitations.
-- ---------------------------------------------------------------------------
create or replace function app.update_member(
  p_actor uuid,
  p_member uuid,
  p_status text default null,
  p_grants public.grant_kind[] default null,
  p_subteams jsonb default null
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_member public.members;
  v_changes jsonb := '{}';
  v_revoked int;
begin
  select * into v_member from public.members m where m.id = p_member for update;
  if not found then raise exception 'member_not_found'; end if;

  if p_status is not null then
    if p_status not in ('active', 'inactive') then raise exception 'bad_status'; end if;
    if p_status = 'inactive' then
      if v_member.status = 'active' then
        update public.members set status = 'inactive', deactivated_at = now() where id = p_member;
        v_changes := v_changes || jsonb_build_object('status', 'inactive');
      end if;
      -- A pending invitation to the same address would reactivate the member on accept.
      update public.invitations i
         set revoked_at = now()
       where i.email = lower(v_member.email) and i.used_at is null and i.revoked_at is null;
      get diagnostics v_revoked = row_count;
      if v_revoked > 0 then
        v_changes := v_changes || jsonb_build_object('revokedInvitations', v_revoked);
      end if;
    elsif p_status = 'active' and (v_member.status <> 'active' or v_member.season <> app.current_season()) then
      -- Reactivating brings the member into the current season.
      update public.members
         set status = 'active', deactivated_at = null, season = app.current_season()
       where id = p_member;
      v_changes := v_changes || jsonb_build_object('status', 'active');
    end if;
  end if;

  if p_grants is not null then
    insert into public.member_grants (member_id, "grant", granted_by)
    select p_member, g, p_actor from unnest(p_grants) g
    on conflict (member_id, "grant") do nothing;
    delete from public.member_grants mg
     where mg.member_id = p_member and not (mg."grant" = any (p_grants));
    v_changes := v_changes || jsonb_build_object('grants', to_jsonb(p_grants));
  end if;

  if p_subteams is not null then
    if jsonb_typeof(p_subteams) <> 'array' then raise exception 'bad_subteams'; end if;
    delete from public.subteam_members sm where sm.member_id = p_member;
    insert into public.subteam_members (member_id, subteam, is_lead)
    select p_member, t ->> 'slug', coalesce((t ->> 'isLead')::boolean, false)
      from jsonb_array_elements(p_subteams) t;
    v_changes := v_changes || jsonb_build_object('subteams', p_subteams);
  end if;

  insert into public.audit_log (actor, action, target_type, target_id, details)
  values (p_actor, 'member.update', 'member', p_member::text, v_changes);
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. The review note belongs to the publisher's "changes requested" step.
-- Before-update triggers fire in name order: check_transition, guard_review_note, save_version.
-- ---------------------------------------------------------------------------
create function app.guard_review_note() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.review_note is distinct from old.review_note
     and not (old.status = 'in_review' and new.status = 'changes_requested') then
    raise exception 'review_note_locked';
  end if;
  return new;
end;
$$;

revoke all on function app.guard_review_note() from public, anon, authenticated;

create trigger article_versions_guard_review_note
  before update on public.article_versions
  for each row execute function app.guard_review_note();

-- ---------------------------------------------------------------------------
-- 4. media_assets rows point into the uploader's own drafts folder, WebP or JPEG only.
-- ---------------------------------------------------------------------------
drop policy media_assets_insert on public.media_assets;
create policy media_assets_insert on public.media_assets
  for insert to authenticated
  with check (uploaded_by = auth.uid()
              and visibility = 'team'
              and app.can_write_news()
              and private_path like ('drafts/' || auth.uid()::text || '/%')
              and mime in ('image/webp', 'image/jpeg'));
