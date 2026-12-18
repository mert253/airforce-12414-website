-- Plan 03 Tasks 1-2: weekly notes, note usage, "draft from notes" and the task merge used by the
-- Friday close.
--
-- Weekly notes: every active member reads them; a member writes only their own subteams' notes;
-- only a lead (or pm/admin who is also in the subteam) writes public_excerpt, the one field that
-- may leave the team. needs_help and the other inner fields never reach a draft: the draft
-- function reads public_excerpt and an approved external image and nothing else.
--
-- Like the rest of the panel, the tables start with no client privileges and get back only the
-- columns the policies need. author_id and updated_at are filled by the database.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.weekly_notes (
  id uuid primary key default gen_random_uuid(),
  subteam text not null references public.subteams (slug),
  week_start date not null check (extract(isodow from week_start) = 1),
  done text not null default '',
  next text not null default '',
  needs_help text not null default '',
  public_excerpt text not null default '',
  image_asset_id uuid references public.media_assets (id),
  author_id uuid references public.members (id) default auth.uid(),
  updated_at timestamptz not null default now(),
  unique (subteam, week_start)
);

create index weekly_notes_week_idx on public.weekly_notes (week_start desc);

-- Which drafts used which note. Written only by public.create_article_from_notes.
create table public.note_usages (
  note_id uuid not null references public.weekly_notes (id),
  article_id uuid not null references public.articles (id),
  used_by uuid references public.members (id) default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (note_id, article_id)
);

create index note_usages_article_idx on public.note_usages (article_id);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
-- Only someone who manages the subteam writes the outward text. Security invoker, so current_user
-- is the client role; the server and seed (postgres, service_role) are not limited.
create function app.note_excerpt_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated')
     and new.public_excerpt is distinct from (case when tg_op = 'INSERT' then ''::text else old.public_excerpt end)
     and not app.can_manage_subteam(new.subteam) then
    raise exception 'field_not_allowed';
  end if;
  return new;
end;
$$;

-- Only the merge function writes the "merged:<task>" marker into evidence_url; an ordinary
-- evidence link is untouched. (current_user is the client role in a client's own statement.)
create function app.guard_merge_marker() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated')
     and new.evidence_url like 'merged:%'
     and (tg_op = 'INSERT' or new.evidence_url is distinct from old.evidence_url) then
    raise exception 'field_not_allowed';
  end if;
  return new;
end;
$$;

revoke all on function app.note_excerpt_guard(), app.guard_merge_marker() from public, anon, authenticated;

create trigger weekly_notes_excerpt_guard
  before insert or update on public.weekly_notes
  for each row execute function app.note_excerpt_guard();
create trigger weekly_notes_touch
  before update on public.weekly_notes
  for each row execute function app.touch_updated_at();
create trigger tasks_merge_marker_guard
  before insert or update of evidence_url on public.tasks
  for each row execute function app.guard_merge_marker();

-- ---------------------------------------------------------------------------
-- Row level security and privileges
-- ---------------------------------------------------------------------------
alter table public.weekly_notes enable row level security;
alter table public.note_usages enable row level security;

create policy weekly_notes_select on public.weekly_notes
  for select to authenticated using (app.is_active_member());
create policy weekly_notes_insert on public.weekly_notes
  for insert to authenticated with check (app.in_subteam(subteam));
create policy weekly_notes_update on public.weekly_notes
  for update to authenticated
  using (app.in_subteam(subteam))
  with check (app.in_subteam(subteam));

-- The news desk sees where a note was used; nobody writes it directly.
create policy note_usages_select on public.note_usages
  for select to authenticated using (app.can_read_news());

revoke all on public.weekly_notes, public.note_usages from anon, authenticated;
grant select on public.weekly_notes, public.note_usages to authenticated;
grant insert (subteam, week_start, done, next, needs_help, public_excerpt, image_asset_id),
      update (done, next, needs_help, public_excerpt, image_asset_id)
  on public.weekly_notes to authenticated;

-- ---------------------------------------------------------------------------
-- create_article_from_notes
--
-- Security definer on purpose: note_usages has no client write path, so the function itself checks
-- the caller (an active author or publisher) and records them as author and creator. It reads only
-- subteams.name_tr and, from each note, public_excerpt and image_asset_id. The cover is the first
-- used note's image whose asset is approved_external and already has a public path.
-- ---------------------------------------------------------------------------
create function public.create_article_from_notes(p_note_ids uuid[], p_title text, p_slug text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_trim constant text := E'^[ \\t\\n\\v\\f\\r\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+|[ \\t\\n\\v\\f\\r\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+$';
  v_ids uuid[];
  v_used uuid[];
  v_paragraphs text[];
  v_cover uuid;
  v_skipped jsonb;
  v_article uuid;
  v_version uuid;
begin
  if not (app.is_active_member() and app.can_write_news()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_ids := array(select distinct x from unnest(coalesce(p_note_ids, '{}')) x where x is not null);
  if cardinality(v_ids) = 0 then
    raise exception 'no_notes';
  end if;
  if app.is_blank(p_title) then
    raise exception 'title_required';
  end if;
  if p_slug is null or p_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    raise exception 'invalid_slug';
  end if;
  if (select count(*) from public.weekly_notes n where n.id = any (v_ids)) <> cardinality(v_ids) then
    raise exception 'note_not_found';
  end if;
  if exists (select 1 from public.articles a where a.slug = p_slug) then
    raise exception 'slug_taken';
  end if;

  select coalesce(array_agg(s.name_tr || ': ' || regexp_replace(n.public_excerpt, v_trim, '', 'g')
                            order by s.sort, n.week_start, n.id), '{}'),
         coalesce(array_agg(n.id order by s.sort, n.week_start, n.id), '{}')
    into v_paragraphs, v_used
    from public.weekly_notes n
    join public.subteams s on s.slug = n.subteam
   where n.id = any (v_ids) and not app.is_blank(n.public_excerpt);

  if cardinality(v_used) = 0 then
    raise exception 'no_excerpt';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('noteId', n.id, 'subteam', n.subteam, 'reason', 'no_excerpt')
                            order by s.sort, n.week_start, n.id), '[]'::jsonb)
    into v_skipped
    from public.weekly_notes n
    join public.subteams s on s.slug = n.subteam
   where n.id = any (v_ids) and app.is_blank(n.public_excerpt);

  select n.image_asset_id into v_cover
    from public.weekly_notes n
    join public.subteams s on s.slug = n.subteam
    join public.media_assets m on m.id = n.image_asset_id
   where n.id = any (v_used)
     and m.visibility = 'approved_external' and m.public_path is not null
   order by s.sort, n.week_start, n.id
   limit 1;

  insert into public.articles (slug, category, created_by)
  values (p_slug, 'Takımdan', auth.uid())
  returning id into v_article;

  insert into public.article_versions (article_id, lang, title, summary, paragraphs, publish_date,
                                       cover_asset_id, cover_alt, author_id)
  values (v_article, 'tr', btrim(p_title), left(v_paragraphs[1], 160), v_paragraphs,
          (now() at time zone 'Europe/Istanbul')::date, v_cover, '', auth.uid())
  returning id into v_version;

  insert into public.note_usages (note_id, article_id, used_by)
  select u, v_article, auth.uid() from unnest(v_used) u;

  return jsonb_build_object('articleId', v_article, 'versionId', v_version, 'skipped', v_skipped);
end;
$$;

revoke all on function public.create_article_from_notes(uuid[], text, text) from public, anon;
grant execute on function public.create_article_from_notes(uuid[], text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- merge_tasks: two tasks that record the same problem become one. pm only, same subteam only.
--
-- One transaction: dependency edges and helpers move to the canonical task (no self link, no
-- duplicate; an edge that would close a cycle makes the whole call fail through the cycle
-- trigger), decisions follow, then the duplicate is closed and marked "merged:<keep>" so the panel
-- can point to the canonical task. The duplicate's ordinary evidence link moves to the canonical
-- task when that has none. The duplicate's owner is notified; the merge is written to audit_log
-- with the actor and both tasks.
-- ---------------------------------------------------------------------------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('task.assigned', 'task.review', 'task.unblocked', 'task.reminder', 'task.merged',
                  'meeting.cancelled', 'meeting.changed', 'article.changes', 'article.review'));

create function public.merge_tasks(p_keep uuid, p_drop uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_keep public.tasks;
  v_drop public.tasks;
  v_out uuid[];
  v_in uuid[];
  v_helpers int;
begin
  if not app.has_grant('pm') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_keep is not distinct from p_drop then
    raise exception 'merge_same_task';
  end if;

  perform 1 from public.tasks t where t.id in (p_keep, p_drop) order by t.id for update;
  select * into v_keep from public.tasks t where t.id = p_keep;
  if not found then
    raise exception 'task_not_found';
  end if;
  select * into v_drop from public.tasks t where t.id = p_drop;
  if not found then
    raise exception 'task_not_found';
  end if;
  -- A merged task is done, so it can be neither side of another merge.
  if v_keep.status = 'done' or v_drop.status = 'done' then
    raise exception 'task_done';
  end if;
  if v_keep.subteam <> v_drop.subteam then
    raise exception 'merge_scope';
  end if;

  v_out := array(select d.depends_on from public.task_dependencies d
                  where d.task_id = p_drop and d.depends_on <> p_keep);
  v_in := array(select d.task_id from public.task_dependencies d
                 where d.depends_on = p_drop and d.task_id <> p_keep);
  delete from public.task_dependencies d where p_drop in (d.task_id, d.depends_on);
  insert into public.task_dependencies (task_id, depends_on)
    select p_keep, x from unnest(v_out) x on conflict do nothing;
  insert into public.task_dependencies (task_id, depends_on)
    select y, p_keep from unnest(v_in) y on conflict do nothing;

  with moved as (
    insert into public.task_helpers (task_id, member_id)
      select p_keep, h.member_id from public.task_helpers h
       where h.task_id = p_drop and h.member_id <> v_keep.owner_id
    on conflict do nothing
    returning 1)
  select count(*) into v_helpers from moved;
  delete from public.task_helpers h where h.task_id = p_drop;

  update public.decisions d set task_id = p_keep where d.task_id = p_drop;

  if v_keep.evidence_url is null and v_drop.evidence_url is not null then
    update public.tasks t set evidence_url = v_drop.evidence_url where t.id = p_keep;
  end if;
  -- It waited on the duplicate and has no other reason left: it is simply open again.
  update public.tasks t set status = 'open'
   where t.id = p_keep and t.status = 'waiting' and t.waiting_on_subteam is null
     and not exists (select 1 from public.task_dependencies d
                       join public.tasks b on b.id = d.depends_on
                      where d.task_id = t.id and b.status <> 'done');

  update public.tasks t set status = 'done', evidence_url = 'merged:' || p_keep where t.id = p_drop;

  perform app.notify(v_drop.owner_id, 'task.merged', 'Görev birleştirildi: ' || v_drop.title,
                     '/panel/islerim/' || p_keep || '/');
  insert into public.audit_log (actor, action, target_type, target_id, details)
  values (auth.uid(), 'task.merge', 'task', p_drop::text,
          jsonb_build_object('keep', p_keep, 'drop', p_drop, 'subteam', v_keep.subteam,
                             'dependencies', cardinality(v_out), 'dependents', cardinality(v_in),
                             'helpers', v_helpers));

  return jsonb_build_object('keep', p_keep, 'drop', p_drop);
end;
$$;

revoke all on function public.merge_tasks(uuid, uuid) from public, anon;
grant execute on function public.merge_tasks(uuid, uuid) to authenticated, service_role;
