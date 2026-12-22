-- Two-step sign-in for admins, part 1: tells the panel whether this session still owes the
-- second step. Restricts nothing, so it is safe to apply before the panel code is live.

-- True for an admin of the current season whose session is not aal2. Reads the tables
-- directly: app.is_active_member() itself depends on this answer (see the next migration).
create function app.mfa_required() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2'
     and exists (
       select 1
         from public.members m
         join public.member_grants mg on mg.member_id = m.id and mg."grant" = 'admin'
        where m.id = auth.uid()
          and m.status = 'active'
          and m.season = app.current_season()
     )
$$;

revoke all on function app.mfa_required() from public, anon;
grant execute on function app.mfa_required() to authenticated, service_role;

create function public.mfa_required() returns boolean
language sql stable set search_path = ''
as $$ select app.mfa_required() $$;

revoke all on function public.mfa_required() from public, anon;
grant execute on function public.mfa_required() to authenticated, service_role;
