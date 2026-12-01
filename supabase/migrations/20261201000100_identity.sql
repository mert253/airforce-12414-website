-- Panel identity and authorization: members, subteams, grants, invitations, audit log.
-- Clients (anon / authenticated) may only read, and only through RLS. Every write to these
-- tables goes through the server API with the secret key (service_role).

-- ---------------------------------------------------------------------------
-- Private helper schema (not in the API's exposed schemas)
-- ---------------------------------------------------------------------------
create schema app;
revoke all on schema app from public;
grant usage on schema app to anon, authenticated, service_role;
alter default privileges in schema app revoke execute on functions from public;

create type public.grant_kind as enum ('author', 'publisher', 'pm', 'mentor', 'media', 'admin');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.settings (
  key text primary key,
  value jsonb not null
);

insert into public.settings (key, value) values ('current_season', '2027'::jsonb);

create table public.subteams (
  slug text primary key check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name_tr text not null,
  name_en text not null,
  sort int not null
);

insert into public.subteams (slug, name_tr, name_en, sort) values
  ('mekanik', 'Mekanik', 'Mechanical', 1),
  ('yazilim', 'Yazılım', 'Software', 2),
  ('elektrik', 'Elektrik', 'Electrical', 3),
  ('proje-yonetimi', 'Proje yönetimi', 'Project management', 4);

create table public.members (
  id uuid primary key references auth.users (id),
  email text unique not null check (email = lower(email)),
  display_name text not null,
  status text not null default 'active' check (status in ('active', 'inactive')),
  season int not null,
  created_at timestamptz not null default now(),
  deactivated_at timestamptz
);

create table public.subteam_members (
  member_id uuid not null references public.members (id),
  subteam text not null references public.subteams (slug),
  is_lead boolean not null default false,
  primary key (member_id, subteam)
);

create index subteam_members_subteam_idx on public.subteam_members (subteam);

create table public.member_grants (
  member_id uuid not null references public.members (id),
  "grant" public.grant_kind not null,
  granted_by uuid,
  granted_at timestamptz not null default now(),
  primary key (member_id, "grant")
);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email)),
  display_name text not null,
  subteams jsonb not null default '[]' check (jsonb_typeof(subteams) = 'array'),
  grants public.grant_kind[] not null default '{}',
  token_hash text unique not null,
  expires_at timestamptz not null,
  created_by uuid references public.members (id),
  created_at timestamptz not null default now(),
  used_at timestamptz,
  used_by uuid,
  revoked_at timestamptz
);

create table public.audit_log (
  id bigserial primary key,
  actor uuid,
  action text not null,
  target_type text,
  target_id text,
  details jsonb not null default '{}',
  at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Helpers used by policies. security definer so they can read the member tables
-- without recursing into RLS; search_path is empty, so every name is qualified.
-- ---------------------------------------------------------------------------
create function app.current_season() returns int
language sql stable security definer set search_path = ''
as $$
  select (s.value #>> '{}')::int from public.settings s where s.key = 'current_season'
$$;

create function app.is_active_member() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.members m
     where m.id = auth.uid()
       and m.status = 'active'
       and m.season = app.current_season()
  )
$$;

create function app.has_grant(g public.grant_kind) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.is_active_member()
     and exists (select 1 from public.member_grants mg where mg.member_id = auth.uid() and mg."grant" = g)
$$;

create function app.in_subteam(s text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.is_active_member()
     and exists (select 1 from public.subteam_members sm where sm.member_id = auth.uid() and sm.subteam = s)
$$;

create function app.leads_subteam(s text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.is_active_member()
     and exists (
       select 1 from public.subteam_members sm
        where sm.member_id = auth.uid() and sm.subteam = s and sm.is_lead
     )
$$;

revoke all on function app.current_season(), app.is_active_member(), app.has_grant(public.grant_kind),
  app.in_subteam(text), app.leads_subteam(text) from public;
grant execute on function app.current_season(), app.is_active_member(), app.has_grant(public.grant_kind),
  app.in_subteam(text), app.leads_subteam(text) to anon, authenticated, service_role;

-- Team directory for signed-in members: names and subteams, never e-mail addresses.
create function public.member_directory()
returns table (id uuid, display_name text, subteams jsonb)
language sql stable security definer set search_path = ''
as $$
  select m.id,
         m.display_name,
         coalesce((
           select jsonb_agg(jsonb_build_object('slug', sm.subteam, 'isLead', sm.is_lead) order by st.sort)
             from public.subteam_members sm
             join public.subteams st on st.slug = sm.subteam
            where sm.member_id = m.id
         ), '[]'::jsonb)
    from public.members m
   where app.is_active_member()
     and m.status = 'active'
     and m.season = app.current_season()
   order by m.display_name, m.id
$$;

revoke all on function public.member_directory() from public, anon;
grant execute on function public.member_directory() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The team always keeps at least one active admin.
-- ---------------------------------------------------------------------------
create function app.guard_last_admin() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid;
begin
  if tg_table_name = 'member_grants' then
    if old."grant" <> 'admin'
       or (tg_op = 'UPDATE' and new."grant" = 'admin' and new.member_id = old.member_id) then
      if tg_op = 'DELETE' then return old; end if;
      return new;
    end if;
    v_member := old.member_id;
  else
    if not (old.status = 'active' and new.status = 'inactive')
       or not exists (select 1 from public.member_grants mg where mg.member_id = old.id and mg."grant" = 'admin') then
      return new;
    end if;
    v_member := old.id;
  end if;

  -- Serialize concurrent removals so two of them cannot each leave "the other" admin.
  perform pg_advisory_xact_lock(hashtext('app.guard_last_admin'));

  if not exists (
    select 1
      from public.member_grants mg
      join public.members m on m.id = mg.member_id
     where mg."grant" = 'admin'
       and m.id <> v_member
       and m.status = 'active'
       and m.season = app.current_season()
  ) then
    raise exception 'last_admin';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function app.guard_last_admin() from public;

create trigger member_grants_guard_last_admin
  before update or delete on public.member_grants
  for each row execute function app.guard_last_admin();

create trigger members_guard_last_admin
  before update of status on public.members
  for each row execute function app.guard_last_admin();

-- ---------------------------------------------------------------------------
-- Row level security: read-only for clients.
-- ---------------------------------------------------------------------------
alter table public.settings enable row level security;
alter table public.subteams enable row level security;
alter table public.members enable row level security;
alter table public.subteam_members enable row level security;
alter table public.member_grants enable row level security;
alter table public.invitations enable row level security;
alter table public.audit_log enable row level security;

create policy settings_select on public.settings
  for select to authenticated
  using (app.is_active_member());

create policy subteams_select on public.subteams
  for select to authenticated
  using (app.is_active_member());

create policy members_select on public.members
  for select to authenticated
  using ((id = auth.uid() and app.is_active_member()) or app.has_grant('admin'));

create policy subteam_members_select on public.subteam_members
  for select to authenticated
  using ((member_id = auth.uid() and app.is_active_member()) or app.has_grant('admin'));

create policy member_grants_select on public.member_grants
  for select to authenticated
  using ((member_id = auth.uid() and app.is_active_member()) or app.has_grant('admin'));

create policy invitations_select on public.invitations
  for select to authenticated
  using (app.has_grant('admin'));

create policy audit_log_select on public.audit_log
  for select to authenticated
  using (app.has_grant('admin'));

-- No client write policies, and no write privileges either: without the privilege a write
-- fails with 42501 instead of silently touching zero rows. TRUNCATE would bypass RLS.
revoke insert, update, delete, truncate, references, trigger
  on public.settings, public.subteams, public.members, public.subteam_members,
     public.member_grants, public.invitations, public.audit_log
  from anon, authenticated;
revoke all on sequence public.audit_log_id_seq from anon, authenticated;
