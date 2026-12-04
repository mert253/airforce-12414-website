-- In-panel notifications (§5). Rows are written only by the security definer triggers below;
-- a member reads their own rows and may set read_at, nothing else. No e-mail is sent.
--
-- Kinds (verified against the tables of 20261208000100_news and 20261228000100_daily_work):
--   task.assigned    tasks.owner_id changed (or a task was created for someone else)  -> new owner
--   task.review      tasks.status -> review                                           -> created_by
--   task.unblocked   a task a dependent task waits on became done                     -> dependent task's owner
--   meeting.cancelled meetings.cancelled_at set                                       -> invited members
--   meeting.changed  starts_at, ends_at or location changed (not when cancelled)      -> invited members
--   article.changes  article_versions.status -> changes_requested                     -> author_id
--   article.review   article_versions.status -> in_review                             -> every active publisher
--
-- The person who made the change is never notified, and only active members of the current
-- season receive anything. `link` opens the detail screen the recipient can already read under
-- RLS: /panel/islerim/<task>/ (task.unblocked: the waiting task), /panel/takvim/<meeting>/ or
-- /panel/haberler/<article>/. The panel still accepts older list links.

create table public.notifications (
  id bigserial primary key,
  recipient_id uuid not null references public.members (id),
  kind text not null check (kind in ('task.assigned', 'task.review', 'task.unblocked',
                                     'meeting.cancelled', 'meeting.changed', 'article.changes', 'article.review')),
  title text not null,
  link text not null check (link like '/panel/%'),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

-- The inbox lists a member's rows newest first, unread on top.
create index notifications_recipient_idx on public.notifications (recipient_id, read_at, id desc);

alter table public.notifications enable row level security;

create policy notifications_select on public.notifications
  for select to authenticated
  using (recipient_id = auth.uid() and app.is_active_member());
create policy notifications_update on public.notifications
  for update to authenticated
  using (recipient_id = auth.uid() and app.is_active_member())
  with check (recipient_id = auth.uid());

revoke all on public.notifications from anon, authenticated;
revoke all on sequence public.notifications_id_seq from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ---------------------------------------------------------------------------
-- Writers (not callable by clients)
-- ---------------------------------------------------------------------------

-- Writes one notification unless the recipient is unknown, the actor, or not an active member.
create function app.notify(p_recipient uuid, p_kind text, p_title text, p_link text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_recipient is null or p_recipient is not distinct from auth.uid() then
    return;
  end if;
  insert into public.notifications (recipient_id, kind, title, link)
  select m.id, p_kind, p_title, p_link
    from public.members m
   where m.id = p_recipient and m.status = 'active' and m.season = app.current_season();
end;
$$;

-- Members who are invited to a meeting: everyone for an empty list, otherwise members of a listed subteam.
create function app.notify_invitees(p_subteams text[], p_kind text, p_title text, p_link text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid;
begin
  for v_member in
    select m.id from public.members m
     where m.status = 'active' and m.season = app.current_season()
       and (cardinality(p_subteams) = 0
            or exists (select 1 from public.subteam_members sm
                        where sm.member_id = m.id and sm.subteam = any (p_subteams)))
  loop
    perform app.notify(v_member, p_kind, p_title, p_link);
  end loop;
end;
$$;

-- "Çarşamba 16.30" in Istanbul time. Day names are fixed here, not taken from lc_time.
create function app.istanbul_when(p_at timestamptz) returns text
language sql immutable set search_path = ''
as $$
  select (array['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'])
           [extract(isodow from p_at at time zone 'Europe/Istanbul')::int]
         || ' ' || to_char(p_at at time zone 'Europe/Istanbul', 'HH24.MI')
$$;

-- ---------------------------------------------------------------------------
-- Task triggers
-- ---------------------------------------------------------------------------
create function app.notify_task_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_dependent record;
begin
  if tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id then
    perform app.notify(new.owner_id, 'task.assigned', 'Size bir görev atandı: ' || new.title,
                       '/panel/islerim/' || new.id || '/');
  end if;

  if tg_op = 'UPDATE' and new.status = 'review' and old.status <> 'review' then
    perform app.notify(new.created_by, 'task.review', 'Kontrol bekliyor: ' || new.title,
                       '/panel/islerim/' || new.id || '/');
  end if;

  -- One notice per waiting task, linking to that task (not to the one that was finished).
  if tg_op = 'UPDATE' and new.status = 'done' and old.status <> 'done' then
    for v_dependent in
      select t.id, t.owner_id
        from public.task_dependencies d
        join public.tasks t on t.id = d.task_id
       where d.depends_on = new.id and t.status <> 'done'
    loop
      perform app.notify(v_dependent.owner_id, 'task.unblocked',
                         'Beklediğiniz iş tamamlandı: ' || new.title, '/panel/islerim/' || v_dependent.id || '/');
    end loop;
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Meeting triggers
-- ---------------------------------------------------------------------------
create function app.notify_meeting_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.cancelled_at is not null and old.cancelled_at is null then
    perform app.notify_invitees(new.subteams, 'meeting.cancelled', 'Toplantı iptal: ' || new.title,
                                '/panel/takvim/' || new.id || '/');
  elsif new.cancelled_at is null
        and (new.starts_at is distinct from old.starts_at
             or new.ends_at is distinct from old.ends_at
             or new.location is distinct from old.location) then
    perform app.notify_invitees(new.subteams, 'meeting.changed',
                                'Toplantı değişti: ' || new.title || ' · ' || app.istanbul_when(new.starts_at),
                                '/panel/takvim/' || new.id || '/');
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Article triggers
-- ---------------------------------------------------------------------------
create function app.notify_article_status() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_title text := coalesce(nullif(btrim(new.title), ''), 'Başlıksız haber');
  v_link text := '/panel/haberler/' || new.article_id || '/';
  v_publisher uuid;
begin
  if new.status = old.status then
    return null;
  end if;

  if new.status = 'changes_requested' then
    perform app.notify(new.author_id, 'article.changes', 'Haberiniz için düzeltme istendi: ' || v_title, v_link);
  elsif new.status = 'in_review' then
    for v_publisher in
      select mg.member_id from public.member_grants mg where mg."grant" = 'publisher'
    loop
      perform app.notify(v_publisher, 'article.review', 'İnceleme bekliyor: ' || v_title, v_link);
    end loop;
  end if;
  return null;
end;
$$;

revoke all on function app.notify(uuid, text, text, text), app.notify_invitees(text[], text, text, text),
  app.istanbul_when(timestamptz), app.notify_task_change(), app.notify_meeting_change(),
  app.notify_article_status() from public, anon, authenticated;

create trigger tasks_notify
  after insert or update of owner_id, status on public.tasks
  for each row execute function app.notify_task_change();

create trigger meetings_notify
  after update of starts_at, ends_at, location, cancelled_at on public.meetings
  for each row execute function app.notify_meeting_change();

create trigger article_versions_notify
  after update of status on public.article_versions
  for each row execute function app.notify_article_status();
