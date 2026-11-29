-- Functions the panel API calls with the secret key (service_role): accepting an invitation,
-- updating a member atomically, and finding an Auth user by e-mail. The real work is in the
-- private `app` schema; `public` wrappers expose them to PostgREST, for service_role only.
-- Errors are raised as their API code (`raise exception 'invite_used'`, SQLSTATE P0001).

-- ---------------------------------------------------------------------------
-- Auth user lookup (auth.admin.listUsers is paginated, so look the address up in SQL).
-- ---------------------------------------------------------------------------
create function app.find_auth_user_id(p_email text) returns uuid
language sql stable security definer set search_path = ''
as $$
  select u.id
    from auth.users u
   where lower(u.email) = lower(btrim(p_email))
     and u.is_sso_user = false
     and u.deleted_at is null
   order by u.created_at
   limit 1
$$;

-- ---------------------------------------------------------------------------
-- Accept an invitation. The row is locked, so a token is used exactly once.
-- ---------------------------------------------------------------------------
create function app.accept_invitation(p_hash text, p_email text, p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_invite public.invitations;
  v_email text := lower(btrim(p_email));
begin
  select * into v_invite from public.invitations i where i.token_hash = p_hash for update;
  if not found then raise exception 'invite_not_found'; end if;
  if v_invite.revoked_at is not null then raise exception 'invite_revoked'; end if;
  if v_invite.used_at is not null then raise exception 'invite_used'; end if;
  if v_invite.expires_at <= now() then raise exception 'invite_expired'; end if;
  if v_invite.email <> v_email then raise exception 'email_mismatch'; end if;
  -- The Auth user must own the invited address: the API cannot attach someone else's account.
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user and lower(u.email) = v_email) then
    raise exception 'user_mismatch';
  end if;

  insert into public.members as m (id, email, display_name, status, season, deactivated_at)
  values (p_user, v_email, v_invite.display_name, 'active', app.current_season(), null)
  on conflict (id) do update
    set email = excluded.email,
        display_name = excluded.display_name,
        status = 'active',
        season = excluded.season,
        deactivated_at = null;

  -- Replace subteams and grants with the invitation's sets. Grants: add the missing ones
  -- first, then drop the rest, so a kept admin grant never trips the last-admin guard.
  delete from public.subteam_members sm where sm.member_id = p_user;
  insert into public.subteam_members (member_id, subteam, is_lead)
  select p_user, t ->> 'slug', coalesce((t ->> 'isLead')::boolean, false)
    from jsonb_array_elements(v_invite.subteams) t;

  insert into public.member_grants (member_id, "grant", granted_by)
  select p_user, g, v_invite.created_by from unnest(v_invite.grants) g
  on conflict (member_id, "grant") do nothing;
  delete from public.member_grants mg
   where mg.member_id = p_user and not (mg."grant" = any (v_invite.grants));

  update public.invitations set used_at = now(), used_by = p_user where id = v_invite.id;

  insert into public.audit_log (actor, action, target_type, target_id, details)
  values (p_user, 'invite.accept', 'invitation', v_invite.id::text,
          jsonb_build_object('email', v_email, 'memberId', p_user,
                             'grants', to_jsonb(v_invite.grants), 'subteams', v_invite.subteams));
end;
$$;

-- ---------------------------------------------------------------------------
-- Update a member in one transaction. A null parameter leaves that part unchanged.
-- ---------------------------------------------------------------------------
create function app.update_member(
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
begin
  select * into v_member from public.members m where m.id = p_member for update;
  if not found then raise exception 'member_not_found'; end if;

  if p_status is not null then
    if p_status not in ('active', 'inactive') then raise exception 'bad_status'; end if;
    if p_status = 'inactive' and v_member.status = 'active' then
      update public.members set status = 'inactive', deactivated_at = now() where id = p_member;
      v_changes := v_changes || jsonb_build_object('status', 'inactive');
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

revoke all on function app.find_auth_user_id(text), app.accept_invitation(text, text, uuid),
  app.update_member(uuid, uuid, text, public.grant_kind[], jsonb) from public, anon, authenticated;
grant execute on function app.find_auth_user_id(text), app.accept_invitation(text, text, uuid),
  app.update_member(uuid, uuid, text, public.grant_kind[], jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- public wrappers for PostgREST (rpc), service_role only.
-- ---------------------------------------------------------------------------
create function public.find_auth_user_id(p_email text) returns uuid
language sql stable set search_path = ''
as $$ select app.find_auth_user_id(p_email) $$;

create function public.accept_invitation(p_hash text, p_email text, p_user uuid) returns void
language sql set search_path = ''
as $$ select app.accept_invitation(p_hash, p_email, p_user) $$;

create function public.update_member(
  p_actor uuid,
  p_member uuid,
  p_status text default null,
  p_grants public.grant_kind[] default null,
  p_subteams jsonb default null
) returns void
language sql set search_path = ''
as $$ select app.update_member(p_actor, p_member, p_status, p_grants, p_subteams) $$;

revoke all on function public.find_auth_user_id(text), public.accept_invitation(text, text, uuid),
  public.update_member(uuid, uuid, text, public.grant_kind[], jsonb) from public, anon, authenticated;
grant execute on function public.find_auth_user_id(text), public.accept_invitation(text, text, uuid),
  public.update_member(uuid, uuid, text, public.grant_kind[], jsonb) to service_role;
