-- Two-step sign-in for admins, part 2: RLS refuses an admin session without the second step.
-- Every policy and member function goes through app.is_active_member(), so the rule lives here.
--
-- APPLY TO PRODUCTION LAST: only after the panel code is live and every admin has signed in
-- with a second step. Otherwise the admins are locked out.
create or replace function app.is_active_member() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.members m
     where m.id = auth.uid()
       and m.status = 'active'
       and m.season = app.current_season()
  ) and not app.mfa_required()
$$;
