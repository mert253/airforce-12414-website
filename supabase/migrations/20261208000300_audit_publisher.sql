-- Yayın masası: the publisher reads the audit rows about articles (publish and withdraw
-- requests) for the version history. Every other audit row stays admin-only. Policies are
-- permissive, so this adds to audit_log_select (admin) without changing it.
create policy audit_log_select_article on public.audit_log
  for select to authenticated
  using (target_type = 'article' and app.has_grant('publisher'));

-- Requests audited before this change named the request; the history reads them by article.
update public.audit_log
   set target_type = 'article', target_id = details ->> 'articleId'
 where target_type = 'publish_request' and details ? 'articleId';
