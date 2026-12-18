-- Plan 02 Task 7: "Bekleyen işler" reminder. One new notification kind, task.reminder, written only
-- by public.remind_task(task), which a pm (and nobody else) may call. It notifies the task's owner
-- and returns nothing, so the caller learns no more than they could already read under RLS.
-- No e-mail or WhatsApp message is sent.
--
-- The plan names this app.remind_task; it lives in public because only public functions are
-- reachable through the API (like public.member_directory()).

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('task.assigned', 'task.review', 'task.unblocked', 'task.reminder',
                  'meeting.cancelled', 'meeting.changed', 'article.changes', 'article.review'));

create function public.remind_task(p_task uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_task record;
begin
  if not app.has_grant('pm') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select t.id, t.title, t.owner_id, t.status into v_task from public.tasks t where t.id = p_task;
  if not found then
    raise exception 'task_not_found';
  end if;
  if v_task.status = 'done' then
    raise exception 'task_done';
  end if;
  -- app.notify ignores an owner who is not an active member of this season, and the caller themself.
  perform app.notify(v_task.owner_id, 'task.reminder', 'Hatırlatma: ' || v_task.title,
                     '/panel/islerim/' || v_task.id || '/');
end;
$$;

revoke all on function public.remind_task(uuid) from public, anon;
grant execute on function public.remind_task(uuid) to authenticated, service_role;
