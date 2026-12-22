-- Open items of docs/panel/kalan-isler.md that belong to the database.

-- ---------------------------------------------------------------------------
-- 1. Policies ask for the caller once per query, not once per row.
-- ---------------------------------------------------------------------------
alter policy announcement_acks_insert on public.announcement_acks
  with check (((member_id = (select auth.uid())) AND app.sees_announcement(announcement_id)));
alter policy announcement_acks_select on public.announcement_acks
  using ((((member_id = (select auth.uid())) AND app.is_active_member()) OR app.manages_announcement(announcement_id)));
alter policy article_versions_insert on public.article_versions
  with check (((author_id = (select auth.uid())) AND (status = 'draft'::text) AND app.can_write_news()));
alter policy article_versions_update on public.article_versions
  using ((((author_id = (select auth.uid())) AND app.has_grant('author'::grant_kind) AND (status = ANY (ARRAY['draft'::text, 'changes_requested'::text, 'in_review'::text]))) OR app.has_grant('publisher'::grant_kind)))
  with check ((((author_id = (select auth.uid())) AND app.has_grant('author'::grant_kind)) OR app.has_grant('publisher'::grant_kind)));
alter policy articles_insert on public.articles
  with check (((created_by = (select auth.uid())) AND app.can_write_news()));
alter policy articles_update on public.articles
  using ((((created_by = (select auth.uid())) AND app.has_grant('author'::grant_kind)) OR app.has_grant('publisher'::grant_kind)))
  with check ((((created_by = (select auth.uid())) AND app.has_grant('author'::grant_kind)) OR app.has_grant('publisher'::grant_kind)));
alter policy media_assets_insert on public.media_assets
  with check (((uploaded_by = (select auth.uid())) AND (visibility = 'team'::text) AND app.can_write_news() AND (private_path ~~ (('drafts/'::text || ((select auth.uid()))::text) || '/%'::text)) AND (mime = ANY (ARRAY['image/webp'::text, 'image/jpeg'::text]))));
alter policy meeting_attendance_select on public.meeting_attendance
  using ((((member_id = (select auth.uid())) AND app.is_active_member()) OR app.can_manage_member(member_id)));
alter policy meeting_rsvps_insert on public.meeting_rsvps
  with check (((member_id = (select auth.uid())) AND app.invited_to_meeting(meeting_id)));
alter policy meeting_rsvps_select on public.meeting_rsvps
  using ((((member_id = (select auth.uid())) AND app.is_active_member()) OR app.can_manage_member(member_id)));
alter policy meeting_rsvps_update on public.meeting_rsvps
  using (((member_id = (select auth.uid())) AND app.is_active_member()))
  with check (((member_id = (select auth.uid())) AND app.invited_to_meeting(meeting_id)));
alter policy member_grants_select on public.member_grants
  using ((((member_id = (select auth.uid())) AND app.is_active_member()) OR app.has_grant('admin'::grant_kind)));
alter policy members_select on public.members
  using ((((id = (select auth.uid())) AND app.is_active_member()) OR app.has_grant('admin'::grant_kind)));
alter policy notifications_select on public.notifications
  using (((recipient_id = (select auth.uid())) AND app.is_active_member()));
alter policy notifications_update on public.notifications
  using (((recipient_id = (select auth.uid())) AND app.is_active_member()))
  with check ((recipient_id = (select auth.uid())));
alter policy resources_delete on public.resources
  using ((((owner_id = (select auth.uid())) AND app.is_active_member()) OR app.can_manage_subteam(subteam)));
alter policy resources_insert on public.resources
  with check ((((owner_id = (select auth.uid())) AND app.is_active_member() AND ((subteam IS NULL) OR app.in_subteam(subteam))) OR app.can_manage_subteam(subteam)));
alter policy resources_update on public.resources
  using ((((owner_id = (select auth.uid())) AND app.is_active_member()) OR app.can_manage_subteam(subteam)))
  with check ((((owner_id = (select auth.uid())) AND app.is_active_member() AND ((subteam IS NULL) OR app.in_subteam(subteam))) OR app.can_manage_subteam(subteam)));
alter policy subteam_members_select on public.subteam_members
  using ((((member_id = (select auth.uid())) AND app.is_active_member()) OR app.has_grant('admin'::grant_kind)));

-- audit_log: one read rule instead of two that were both checked for every row.
drop policy audit_log_select on public.audit_log;
drop policy audit_log_select_article on public.audit_log;
create policy audit_log_select on public.audit_log
  for select to authenticated
  using (app.has_grant('admin') or (target_type = 'article' and app.has_grant('publisher')));

-- ---------------------------------------------------------------------------
-- 2. Indexes for the foreign keys that had none.
-- ---------------------------------------------------------------------------
create index announcement_acks_member_id_idx on public.announcement_acks (member_id);
create index announcements_created_by_idx on public.announcements (created_by);
create index article_versions_author_id_idx on public.article_versions (author_id);
create index article_versions_based_on_idx on public.article_versions (based_on);
create index articles_created_by_idx on public.articles (created_by);
create index decisions_owner_id_idx on public.decisions (owner_id);
create index decisions_task_id_idx on public.decisions (task_id);
create index invitations_created_by_idx on public.invitations (created_by);
create index media_assets_consent_approved_by_idx on public.media_assets (consent_approved_by);
create index media_assets_uploaded_by_idx on public.media_assets (uploaded_by);
create index meeting_attendance_marked_by_idx on public.meeting_attendance (marked_by);
create index meeting_attendance_member_id_idx on public.meeting_attendance (member_id);
create index meeting_rsvps_member_id_idx on public.meeting_rsvps (member_id);
create index meetings_created_by_idx on public.meetings (created_by);
create index note_usages_used_by_idx on public.note_usages (used_by);
create index publish_requests_article_id_idx on public.publish_requests (article_id);
create index publish_requests_release_id_idx on public.publish_requests (release_id);
create index publish_requests_requested_by_idx on public.publish_requests (requested_by);
create index publish_requests_version_id_idx on public.publish_requests (version_id);
create index resources_owner_id_idx on public.resources (owner_id);
create index tasks_created_by_idx on public.tasks (created_by);
create index tasks_waiting_on_subteam_idx on public.tasks (waiting_on_subteam);
create index weekly_notes_author_id_idx on public.weekly_notes (author_id);
create index weekly_notes_image_asset_id_idx on public.weekly_notes (image_asset_id);

-- ---------------------------------------------------------------------------
-- 3. The category of an article on the site changes the public page, so once it is live only a
--    publisher may change it. (The API role and postgres carry no member and are not limited.)
-- ---------------------------------------------------------------------------
create function app.guard_article_category() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.category is distinct from old.category
     and auth.uid() is not null
     and not app.has_grant('publisher')
     and exists (select 1 from public.desired_live d where d.article_id = old.id and d.version_id is not null) then
    raise exception 'category_locked';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_article_category() from public, anon, authenticated;

create trigger articles_guard_category
  before update of category on public.articles
  for each row execute function app.guard_article_category();

-- ---------------------------------------------------------------------------
-- 4. update_member records what changed, and nothing when nothing did.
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
  v_same boolean;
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
    select coalesce(array_agg(mg."grant" order by mg."grant"), '{}')
             = array(select distinct g from unnest(p_grants) g order by g)
      into v_same
      from public.member_grants mg where mg.member_id = p_member;
    if not v_same then
      insert into public.member_grants (member_id, "grant", granted_by)
      select p_member, g, p_actor from unnest(p_grants) g
      on conflict (member_id, "grant") do nothing;
      delete from public.member_grants mg
       where mg.member_id = p_member and not (mg."grant" = any (p_grants));
      v_changes := v_changes || jsonb_build_object('grants', to_jsonb(p_grants));
    end if;
  end if;

  if p_subteams is not null then
    if jsonb_typeof(p_subteams) <> 'array' then raise exception 'bad_subteams'; end if;
    select coalesce((select jsonb_object_agg(sm.subteam, sm.is_lead)
                       from public.subteam_members sm where sm.member_id = p_member), '{}')
         = coalesce((select jsonb_object_agg(t ->> 'slug', coalesce((t ->> 'isLead')::boolean, false))
                       from jsonb_array_elements(p_subteams) t), '{}')
      into v_same;
    if not v_same then
      delete from public.subteam_members sm where sm.member_id = p_member;
      insert into public.subteam_members (member_id, subteam, is_lead)
      select p_member, t ->> 'slug', coalesce((t ->> 'isLead')::boolean, false)
        from jsonb_array_elements(p_subteams) t;
      v_changes := v_changes || jsonb_build_object('subteams', p_subteams);
    end if;
  end if;

  if v_changes = '{}'::jsonb then return; end if;
  insert into public.audit_log (actor, action, target_type, target_id, details)
  values (p_actor, 'member.update', 'member', p_member::text, v_changes);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The season change cannot leave the team without an admin. Checked at commit, so moving the
--    members and the season in one transaction works in either order. A database that has no
--    admin yet (a new project) is left alone.
-- ---------------------------------------------------------------------------
create function app.require_season_admin() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.member_grants mg where mg."grant" = 'admin')
     and not exists (
       select 1 from public.member_grants mg
         join public.members m on m.id = mg.member_id
        where mg."grant" = 'admin' and m.status = 'active' and m.season = app.current_season()) then
    raise exception 'last_admin';
  end if;
  return null;
end;
$$;
revoke all on function app.require_season_admin() from public, anon, authenticated;

create constraint trigger settings_require_season_admin
  after update or delete on public.settings
  deferrable initially deferred
  for each row execute function app.require_season_admin();

create constraint trigger members_require_season_admin
  after update of season on public.members
  deferrable initially deferred
  for each row execute function app.require_season_admin();
