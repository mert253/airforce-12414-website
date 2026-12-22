-- Signed-out callers never read the member tables. RLS already returned zero rows to them;
-- without the privilege the query is refused (42501), so a policy mistake cannot expose rows.
-- anon keeps only public.get_build_release(), which the site build calls.
revoke select on public.members, public.member_grants, public.subteam_members, public.subteams,
  public.settings, public.invitations, public.audit_log from anon;
