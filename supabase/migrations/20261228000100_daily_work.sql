-- Daily work: tasks (with helpers and dependencies), meetings (RSVPs, attendance, decisions),
-- announcements (with acknowledgements) and the team resource shelf.
--
-- Clients write directly through RLS. As in the news desk, every table starts with no client
-- privileges and gets back only the columns its policies need, so a forbidden write fails with
-- 42501 instead of silently touching zero rows. Columns the database fills itself (created_by,
-- marked_by, timestamps) are never granted.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  subteam text not null references public.subteams (slug),
  owner_id uuid not null references public.members (id),
  due_date date,
  done_criteria text not null,
  status text not null default 'open' check (status in ('open', 'in_progress', 'waiting', 'review', 'done')),
  waiting_on_subteam text references public.subteams (slug),
  evidence_url text,
  created_by uuid references public.members (id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  done_at timestamptz
);

create index tasks_subteam_idx on public.tasks (subteam);
create index tasks_owner_idx on public.tasks (owner_id);

create table public.task_helpers (
  task_id uuid not null references public.tasks (id) on delete cascade,
  member_id uuid not null references public.members (id),
  primary key (task_id, member_id)
);

create index task_helpers_member_idx on public.task_helpers (member_id);

create table public.task_dependencies (
  task_id uuid not null references public.tasks (id) on delete cascade,
  depends_on uuid not null references public.tasks (id) on delete cascade,
  primary key (task_id, depends_on),
  check (task_id <> depends_on)
);

create index task_dependencies_depends_on_idx on public.task_dependencies (depends_on);

-- An empty subteams array means the whole team.
create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  location text not null,
  subteams text[] not null default '{}',
  agenda text default '',
  created_by uuid references public.members (id) default auth.uid(),
  cancelled_at timestamptz,
  cancel_reason text,
  updated_at timestamptz not null default now()
);

create index meetings_starts_at_idx on public.meetings (starts_at);

create table public.meeting_rsvps (
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  member_id uuid not null references public.members (id),
  response text check (response in ('yes', 'no', 'maybe')),
  updated_at timestamptz not null default now(),
  primary key (meeting_id, member_id)
);

create table public.meeting_attendance (
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  member_id uuid not null references public.members (id),
  attended boolean not null,
  marked_by uuid references public.members (id),
  marked_at timestamptz not null default now(),
  primary key (meeting_id, member_id)
);

create table public.decisions (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid references public.meetings (id),
  decision text not null,
  rationale text,
  owner_id uuid references public.members (id),
  revisit_when text,
  task_id uuid references public.tasks (id),
  created_at timestamptz not null default now()
);

create index decisions_meeting_idx on public.decisions (meeting_id);

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  body text not null,
  subteams text[] not null default '{}',
  importance text not null default 'normal' check (importance in ('normal', 'critical')),
  pinned boolean not null default false,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  created_by uuid references public.members (id) default auth.uid()
);

create index announcements_ends_at_idx on public.announcements (ends_at);

create table public.announcement_acks (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  member_id uuid not null references public.members (id),
  acked_at timestamptz not null default now(),
  primary key (announcement_id, member_id)
);

create table public.resources (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  url text not null check (url ~ '^https://'),
  subteam text references public.subteams (slug),
  owner_id uuid not null references public.members (id),
  season int not null default app.current_season(),
  pinned boolean not null default false,
  last_checked_at date not null default current_date,
  kind text check (kind in ('cad', 'code', 'doc', 'schema', 'other'))
);

create index resources_subteam_idx on public.resources (subteam);

-- ---------------------------------------------------------------------------
-- Helpers used by policies (security definer: they read rows RLS would hide)
-- ---------------------------------------------------------------------------
create function app.can_manage_subteam(s text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.leads_subteam(s) or app.has_grant('pm') or app.has_grant('admin')
$$;

-- The caller is in the audience: everyone for an empty list, otherwise members of a listed subteam.
create function app.in_audience(p_subteams text[]) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.is_active_member()
     and (cardinality(p_subteams) = 0
          or exists (select 1 from unnest(p_subteams) s where app.in_subteam(s)))
$$;

-- The caller may write for this audience: pm/admin always; a lead only when every listed
-- subteam is one they manage (a whole-team audience needs pm or admin).
create function app.can_manage_audience(p_subteams text[]) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.has_grant('pm') or app.has_grant('admin')
      or (cardinality(p_subteams) > 0
          and app.is_active_member()
          and not exists (select 1 from unnest(p_subteams) s where not app.can_manage_subteam(s)))
$$;

create function app.is_invited(m public.meetings) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.in_audience(m.subteams)
$$;

create function app.invited_to_meeting(p_meeting uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.meetings m where m.id = p_meeting and app.is_invited(m))
$$;

create function app.manages_meeting(p_meeting uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.meetings m where m.id = p_meeting and app.can_manage_audience(m.subteams))
$$;

-- pm/admin, or the lead of a subteam the member belongs to.
create function app.can_manage_member(p_member uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.has_grant('pm') or app.has_grant('admin')
      or exists (
        select 1 from public.subteam_members sm
         where sm.member_id = p_member and app.leads_subteam(sm.subteam)
      )
$$;

create function app.manages_task(p_task uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.tasks t where t.id = p_task and app.can_manage_subteam(t.subteam))
$$;

-- The caller owns the task or helps with it.
create function app.works_on_task(p_task uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.is_active_member()
     and (exists (select 1 from public.tasks t where t.id = p_task and t.owner_id = auth.uid())
          or exists (select 1 from public.task_helpers h where h.task_id = p_task and h.member_id = auth.uid()))
$$;

create function app.can_see_decision(p_meeting uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.is_active_member()
     and (p_meeting is null
          or exists (select 1 from public.meetings m
                      where m.id = p_meeting
                        and (app.in_audience(m.subteams) or app.can_manage_audience(m.subteams))))
$$;

create function app.can_record_decision(p_meeting uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case when p_meeting is null then app.has_grant('pm') or app.has_grant('admin')
              else app.manages_meeting(p_meeting) end
$$;

create function app.sees_announcement(p_announcement uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.announcements a
                  where a.id = p_announcement and a.starts_at <= now() and app.in_audience(a.subteams))
$$;

create function app.manages_announcement(p_announcement uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.announcements a
                  where a.id = p_announcement and app.can_manage_audience(a.subteams))
$$;

revoke all on function app.can_manage_subteam(text), app.in_audience(text[]), app.can_manage_audience(text[]),
  app.is_invited(public.meetings), app.invited_to_meeting(uuid), app.manages_meeting(uuid),
  app.can_manage_member(uuid), app.manages_task(uuid), app.works_on_task(uuid), app.can_see_decision(uuid),
  app.can_record_decision(uuid), app.sees_announcement(uuid), app.manages_announcement(uuid) from public;
grant execute on function app.can_manage_subteam(text), app.in_audience(text[]), app.can_manage_audience(text[]),
  app.is_invited(public.meetings), app.invited_to_meeting(uuid), app.manages_meeting(uuid),
  app.can_manage_member(uuid), app.manages_task(uuid), app.works_on_task(uuid), app.can_see_decision(uuid),
  app.can_record_decision(uuid), app.sees_announcement(uuid), app.manages_announcement(uuid)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create function app.touch_updated_at() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- updated_at, and done_at follows the status.
create function app.stamp_task() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  if new.status = 'done' then
    if tg_op = 'INSERT' or old.status <> 'done' then
      new.done_at := now();
    end if;
  else
    new.done_at := null;
  end if;
  return new;
end;
$$;

-- Owners and helpers (anyone signed in who does not manage the task's subteam) may change only
-- status and evidence_url. Security invoker, so current_user is the client role; the server and
-- seed (postgres, service_role) are not limited.
create function app.task_owner_update_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user = 'authenticated' and not app.can_manage_subteam(old.subteam)
     and (to_jsonb(new) - array['status', 'evidence_url', 'updated_at', 'done_at'])
         is distinct from (to_jsonb(old) - array['status', 'evidence_url', 'updated_at', 'done_at']) then
    raise exception 'field_not_allowed';
  end if;
  return new;
end;
$$;

-- A waiting task names the subteam it waits on, or has at least one open dependency.
create function app.check_task_waiting() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'waiting' and new.waiting_on_subteam is null and not exists (
    select 1 from public.task_dependencies d
      join public.tasks b on b.id = d.depends_on
     where d.task_id = new.id and b.status <> 'done'
  ) then
    raise exception 'waiting_needs_reason';
  end if;
  return new;
end;
$$;

-- A new edge task_id → depends_on closes a cycle when depends_on already reaches task_id.
create function app.reject_dependency_cycle() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Serialize edge inserts so two concurrent inserts cannot each close half of a cycle.
  perform pg_advisory_xact_lock(hashtext('app.reject_dependency_cycle'));

  if exists (
    with recursive reach (id) as (
      select d.depends_on from public.task_dependencies d where d.task_id = new.depends_on
      union
      select d.depends_on from public.task_dependencies d join reach r on d.task_id = r.id
    )
    select 1 from reach where reach.id = new.task_id
  ) then
    raise exception 'dependency_cycle';
  end if;
  return new;
end;
$$;

-- Every slug in an audience list is a real subteam (text[] cannot carry a foreign key).
create function app.check_audience() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from unnest(new.subteams) s
              where not exists (select 1 from public.subteams st where st.slug = s)) then
    raise exception 'unknown_subteam';
  end if;
  return new;
end;
$$;

-- A changed time or place invalidates earlier answers. The notification comes in a later migration.
create function app.meeting_time_changed() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.starts_at is distinct from old.starts_at
     or new.ends_at is distinct from old.ends_at
     or new.location is distinct from old.location then
    delete from public.meeting_rsvps r where r.meeting_id = new.id;
  end if;
  return new;
end;
$$;

create function app.check_rsvp() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.meetings m where m.id = new.meeting_id and m.cancelled_at is not null) then
    raise exception 'meeting_cancelled';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create function app.stamp_attendance() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.marked_by := coalesce(auth.uid(), new.marked_by);
  new.marked_at := now();
  return new;
end;
$$;

revoke all on function app.touch_updated_at(), app.stamp_task(), app.task_owner_update_guard(),
  app.check_task_waiting(), app.reject_dependency_cycle(), app.check_audience(), app.meeting_time_changed(),
  app.check_rsvp(), app.stamp_attendance() from public;

create trigger tasks_stamp
  before insert or update on public.tasks
  for each row execute function app.stamp_task();
create trigger tasks_owner_update_guard
  before update on public.tasks
  for each row execute function app.task_owner_update_guard();
create trigger tasks_check_waiting
  before insert or update of status, waiting_on_subteam on public.tasks
  for each row execute function app.check_task_waiting();

create trigger task_dependencies_reject_cycle
  before insert or update on public.task_dependencies
  for each row execute function app.reject_dependency_cycle();

create trigger meetings_check_audience
  before insert or update of subteams on public.meetings
  for each row execute function app.check_audience();
create trigger meetings_touch
  before update on public.meetings
  for each row execute function app.touch_updated_at();
create trigger meetings_time_changed
  after update of starts_at, ends_at, location on public.meetings
  for each row execute function app.meeting_time_changed();

create trigger meeting_rsvps_check
  before insert or update on public.meeting_rsvps
  for each row execute function app.check_rsvp();

create trigger meeting_attendance_stamp
  before insert or update on public.meeting_attendance
  for each row execute function app.stamp_attendance();

create trigger announcements_check_audience
  before insert or update of subteams on public.announcements
  for each row execute function app.check_audience();

-- ---------------------------------------------------------------------------
-- cross_team_waiting: unfinished tasks held up by another subteam, either through an
-- unfinished dependency in that subteam or by waiting_on_subteam.
-- ---------------------------------------------------------------------------
create view public.cross_team_waiting with (security_invoker = true) as
  select t.id as task_id,
         t.title,
         t.subteam,
         t.owner_id,
         t.due_date,
         t.subteam as blocked_subteam,
         b.id as blocking_task_id,
         b.title as blocking_title,
         b.subteam as blocking_subteam,
         b.owner_id as blocking_owner_id,
         'dependency'::text as reason
    from public.tasks t
    join public.task_dependencies d on d.task_id = t.id
    join public.tasks b on b.id = d.depends_on
   where t.status <> 'done'
     and b.status <> 'done'
     and b.subteam <> t.subteam
  union all
  select t.id,
         t.title,
         t.subteam,
         t.owner_id,
         t.due_date,
         t.subteam,
         null::uuid,
         null::text,
         t.waiting_on_subteam,
         null::uuid,
         'waiting_on'::text
    from public.tasks t
   where t.status <> 'done'
     and t.waiting_on_subteam is not null
     and t.waiting_on_subteam <> t.subteam;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.tasks enable row level security;
alter table public.task_helpers enable row level security;
alter table public.task_dependencies enable row level security;
alter table public.meetings enable row level security;
alter table public.meeting_rsvps enable row level security;
alter table public.meeting_attendance enable row level security;
alter table public.decisions enable row level security;
alter table public.announcements enable row level security;
alter table public.announcement_acks enable row level security;
alter table public.resources enable row level security;

-- Tasks are visible to every active member so cross-team waiting can be seen.
create policy tasks_select on public.tasks
  for select to authenticated using (app.is_active_member());
create policy tasks_insert on public.tasks
  for insert to authenticated with check (app.can_manage_subteam(subteam));
-- Owners and helpers pass here; app.task_owner_update_guard() limits which columns they change.
create policy tasks_update on public.tasks
  for update to authenticated
  using (app.can_manage_subteam(subteam) or app.works_on_task(id))
  with check (app.can_manage_subteam(subteam) or app.works_on_task(id));

create policy task_helpers_select on public.task_helpers
  for select to authenticated using (app.is_active_member());
create policy task_helpers_insert on public.task_helpers
  for insert to authenticated with check (app.manages_task(task_id));
create policy task_helpers_delete on public.task_helpers
  for delete to authenticated using (app.manages_task(task_id));

create policy task_dependencies_select on public.task_dependencies
  for select to authenticated using (app.is_active_member());
create policy task_dependencies_insert on public.task_dependencies
  for insert to authenticated with check (app.manages_task(task_id));
create policy task_dependencies_delete on public.task_dependencies
  for delete to authenticated using (app.manages_task(task_id));

create policy meetings_select on public.meetings
  for select to authenticated
  using (app.in_audience(subteams) or app.can_manage_audience(subteams));
create policy meetings_insert on public.meetings
  for insert to authenticated with check (app.can_manage_audience(subteams));
create policy meetings_update on public.meetings
  for update to authenticated
  using (app.can_manage_audience(subteams))
  with check (app.can_manage_audience(subteams));

create policy meeting_rsvps_select on public.meeting_rsvps
  for select to authenticated
  using ((member_id = auth.uid() and app.is_active_member()) or app.can_manage_member(member_id));
create policy meeting_rsvps_insert on public.meeting_rsvps
  for insert to authenticated
  with check (member_id = auth.uid() and app.invited_to_meeting(meeting_id));
create policy meeting_rsvps_update on public.meeting_rsvps
  for update to authenticated
  using (member_id = auth.uid() and app.is_active_member())
  with check (member_id = auth.uid() and app.invited_to_meeting(meeting_id));

create policy meeting_attendance_select on public.meeting_attendance
  for select to authenticated
  using ((member_id = auth.uid() and app.is_active_member()) or app.can_manage_member(member_id));
create policy meeting_attendance_insert on public.meeting_attendance
  for insert to authenticated with check (app.can_manage_member(member_id));
create policy meeting_attendance_update on public.meeting_attendance
  for update to authenticated
  using (app.can_manage_member(member_id))
  with check (app.can_manage_member(member_id));

create policy decisions_select on public.decisions
  for select to authenticated using (app.can_see_decision(meeting_id));
create policy decisions_insert on public.decisions
  for insert to authenticated with check (app.can_record_decision(meeting_id));
create policy decisions_update on public.decisions
  for update to authenticated
  using (app.can_record_decision(meeting_id))
  with check (app.can_record_decision(meeting_id));

-- Scheduled announcements stay hidden from the audience until starts_at; the people who may
-- write for that audience see them so they can edit them. Filtering by ends_at is the screen's job.
create policy announcements_select on public.announcements
  for select to authenticated
  using ((app.in_audience(subteams) and starts_at <= now()) or app.can_manage_audience(subteams));
create policy announcements_insert on public.announcements
  for insert to authenticated with check (app.can_manage_audience(subteams));
create policy announcements_update on public.announcements
  for update to authenticated
  using (app.can_manage_audience(subteams))
  with check (app.can_manage_audience(subteams));

create policy announcement_acks_select on public.announcement_acks
  for select to authenticated
  using ((member_id = auth.uid() and app.is_active_member()) or app.manages_announcement(announcement_id));
create policy announcement_acks_insert on public.announcement_acks
  for insert to authenticated
  with check (member_id = auth.uid() and app.sees_announcement(announcement_id));

create policy resources_select on public.resources
  for select to authenticated
  using (app.is_active_member()
         and (subteam is null or app.in_subteam(subteam) or app.has_grant('pm') or app.has_grant('admin')));
create policy resources_insert on public.resources
  for insert to authenticated
  with check ((owner_id = auth.uid() and app.is_active_member()
               and (subteam is null or app.in_subteam(subteam)))
              or app.can_manage_subteam(subteam));
create policy resources_update on public.resources
  for update to authenticated
  using ((owner_id = auth.uid() and app.is_active_member()) or app.can_manage_subteam(subteam))
  with check ((owner_id = auth.uid() and app.is_active_member()
               and (subteam is null or app.in_subteam(subteam)))
              or app.can_manage_subteam(subteam));
create policy resources_delete on public.resources
  for delete to authenticated
  using ((owner_id = auth.uid() and app.is_active_member()) or app.can_manage_subteam(subteam));

-- ---------------------------------------------------------------------------
-- Privileges: start from nothing, then grant exactly what the policies above need.
-- ---------------------------------------------------------------------------
revoke all on public.tasks, public.task_helpers, public.task_dependencies, public.meetings,
  public.meeting_rsvps, public.meeting_attendance, public.decisions, public.announcements,
  public.announcement_acks, public.resources, public.cross_team_waiting from anon, authenticated;

grant select on public.tasks, public.task_helpers, public.task_dependencies, public.meetings,
  public.meeting_rsvps, public.meeting_attendance, public.decisions, public.announcements,
  public.announcement_acks, public.resources, public.cross_team_waiting to authenticated;

grant insert (title, subteam, owner_id, due_date, done_criteria, status, waiting_on_subteam, evidence_url),
      update (title, subteam, owner_id, due_date, done_criteria, status, waiting_on_subteam, evidence_url)
  on public.tasks to authenticated;
grant insert, delete on public.task_helpers, public.task_dependencies to authenticated;
grant insert (title, starts_at, ends_at, location, subteams, agenda),
      update (title, starts_at, ends_at, location, subteams, agenda, cancelled_at, cancel_reason)
  on public.meetings to authenticated;
grant insert (meeting_id, member_id, response), update (response) on public.meeting_rsvps to authenticated;
grant insert (meeting_id, member_id, attended), update (attended) on public.meeting_attendance to authenticated;
grant insert (meeting_id, decision, rationale, owner_id, revisit_when, task_id),
      update (decision, rationale, owner_id, revisit_when, task_id)
  on public.decisions to authenticated;
grant insert (body, subteams, importance, pinned, starts_at, ends_at),
      update (body, subteams, importance, pinned, starts_at, ends_at)
  on public.announcements to authenticated;
grant insert (announcement_id, member_id) on public.announcement_acks to authenticated;
grant insert (title, url, subteam, owner_id, season, pinned, last_checked_at, kind),
      update (title, url, subteam, owner_id, season, pinned, last_checked_at, kind), delete
  on public.resources to authenticated;
