-- In-panel notifications (20261228000200_notifications.sql): one test per row of the trigger table,
-- plus "the actor is not notified of their own change" and the recipient-only read/update rules.
begin;
create extension if not exists pgtap with schema extensions;
\ir _helpers.psql

select plan(46);

-- Setup (as postgres): only the members created here count as active.
update public.members set season = app.current_season() - 1;
select tests.create_member('b-uye@example.test', '{}', '[{"slug":"elektrik"}]');
select tests.create_member('b-elider@example.test', '{}', '[{"slug":"elektrik","isLead":true}]');
select tests.create_member('b-muye@example.test', '{}', '[{"slug":"mekanik"}]');
select tests.create_member('b-mlider@example.test', '{}', '[{"slug":"mekanik","isLead":true}]');
select tests.create_member('b-yuye@example.test', '{}', '[{"slug":"yazilim"}]');
select tests.create_member('b-pm@example.test', '{pm}');
select tests.create_member('b-yazar@example.test', '{author}');
select tests.create_member('b-yayin@example.test', '{publisher}');
select tests.create_member('b-yayin2@example.test', '{publisher}');
select tests.create_member('b-eski-yayin@example.test', '{publisher}');
select tests.create_member('b-yazar-yayin@example.test', '{author,publisher}');
select tests.create_member('b-eski-uye@example.test', '{}', '[{"slug":"elektrik"}]');
update public.members set status = 'inactive', deactivated_at = now()
 where email in ('b-eski-yayin@example.test', 'b-eski-uye@example.test');

create table tests.ids (name text primary key, id uuid not null);
grant select, insert on tests.ids to authenticated;

create function tests.id(p_name text) returns uuid
language sql stable
as $$ select i.id from tests.ids i where i.name = p_name $$;

-- Notifications of one kind for one member, newest first (read as postgres, so RLS does not hide any).
create function tests.titles(p_email text, p_kind text) returns text[]
language sql stable
as $$
  select coalesce(array_agg(n.title order by n.id desc), '{}')
    from public.notifications n
   where n.recipient_id = tests.member_id(p_email) and n.kind = p_kind
$$;

create function tests.task(p_name text, p_subteam text, p_owner text, p_creator text) returns uuid
language sql
as $$
  with t as (
    insert into public.tasks (title, subteam, owner_id, done_criteria, created_by)
    values (p_name, p_subteam, tests.member_id(p_owner), 'Bitti sayılır', tests.member_id(p_creator))
    returning id)
  insert into tests.ids select p_name, id from t returning id
$$;

create function tests.meeting(p_name text, p_subteams text[]) returns uuid
language sql
as $$
  with m as (
    insert into public.meetings (title, starts_at, ends_at, location, subteams, created_by)
    values (p_name, timestamptz '2027-01-13 13:30+00', timestamptz '2027-01-13 15:00+00', 'Robotik atölyesi',
            p_subteams, tests.member_id('b-pm@example.test'))
    returning id)
  insert into tests.ids select p_name, id from m returning id
$$;

-- Tasks created as postgres with a creator: the owner is notified of the assignment, so clear
-- those rows and start each section from an empty inbox.
select tests.task('t-assign', 'elektrik', 'b-uye@example.test', 'b-pm@example.test');
select tests.task('t-review', 'mekanik', 'b-muye@example.test', 'b-mlider@example.test');
select tests.task('t-own', 'proje-yonetimi', 'b-pm@example.test', 'b-pm@example.test');
select tests.task('t-mek', 'mekanik', 'b-muye@example.test', 'b-mlider@example.test');
select tests.task('t-ele', 'elektrik', 'b-uye@example.test', 'b-elider@example.test');
select tests.task('t-ele-done', 'elektrik', 'b-yuye@example.test', 'b-elider@example.test');
insert into public.task_dependencies (task_id, depends_on) values
  (tests.id('t-ele'), tests.id('t-mek')),
  (tests.id('t-ele-done'), tests.id('t-mek'));
update public.tasks set status = 'done' where id = tests.id('t-ele-done');
delete from public.notifications;

-- ---------------------------------------------------------------------------
-- task.assigned
-- ---------------------------------------------------------------------------
select tests.as_member(tests.member_id('b-pm@example.test'));
update public.tasks set owner_id = tests.member_id('b-yuye@example.test') where id = tests.id('t-assign');
select tests.as_postgres();
select is(tests.titles('b-yuye@example.test', 'task.assigned'), array['Size bir görev atandı: t-assign'],
  'task.assigned: the new owner is notified when the owner changes');
select is(tests.titles('b-uye@example.test', 'task.assigned'), '{}'::text[],
  'task.assigned: the previous owner gets nothing');
select is((select link from public.notifications where kind = 'task.assigned'),
  '/panel/islerim/' || tests.id('t-assign') || '/', 'task.assigned: links to the task detail');

select tests.as_member(tests.member_id('b-elider@example.test'));
insert into public.tasks (title, subteam, owner_id, done_criteria)
  values ('Yeni kablo işi', 'elektrik', tests.member_id('b-uye@example.test'), 'Bitti');
select tests.as_postgres();
select is(tests.titles('b-uye@example.test', 'task.assigned'), array['Size bir görev atandı: Yeni kablo işi'],
  'task.assigned: a new task notifies its owner');

select tests.as_member(tests.member_id('b-pm@example.test'));
update public.tasks set title = 'Yeni başlık' where id = tests.id('t-assign');
select tests.as_postgres();
select is(cardinality(tests.titles('b-yuye@example.test', 'task.assigned')), 1,
  'task.assigned: editing another field does not notify again');

-- ---------------------------------------------------------------------------
-- task.review
-- ---------------------------------------------------------------------------
select tests.as_member(tests.member_id('b-muye@example.test'));
update public.tasks set status = 'review' where id = tests.id('t-review');
select tests.as_postgres();
select is(tests.titles('b-mlider@example.test', 'task.review'), array['Kontrol bekliyor: t-review'],
  'task.review: the person who opened the task is notified');
select is(tests.titles('b-muye@example.test', 'task.review'), '{}'::text[],
  'task.review: the owner who sent it to review is not notified');
select is((select link from public.notifications where kind = 'task.review'),
  '/panel/islerim/' || tests.id('t-review') || '/', 'task.review: links to the task detail');

-- ---------------------------------------------------------------------------
-- actor is not notified of own change
-- ---------------------------------------------------------------------------
select tests.as_member(tests.member_id('b-pm@example.test'));
update public.tasks set status = 'review' where id = tests.id('t-own');
update public.tasks set owner_id = tests.member_id('b-pm@example.test') where id = tests.id('t-assign');
select tests.as_postgres();
select is(tests.titles('b-pm@example.test', 'task.review'), '{}'::text[],
  'actor is not notified of own change: sending own task to review');
select is(tests.titles('b-pm@example.test', 'task.assigned'), '{}'::text[],
  'actor is not notified of own change: assigning a task to oneself');

-- ---------------------------------------------------------------------------
-- task.unblocked
-- ---------------------------------------------------------------------------
select tests.as_member(tests.member_id('b-mlider@example.test'));
update public.tasks set status = 'done' where id = tests.id('t-mek');
select tests.as_postgres();
select is(tests.titles('b-uye@example.test', 'task.unblocked'), array['Beklediğiniz iş tamamlandı: t-mek'],
  'task.unblocked: the owner of the dependent task is notified');
select is((select link from public.notifications where kind = 'task.unblocked'),
  '/panel/islerim/' || tests.id('t-ele') || '/', 'task.unblocked: links to the waiting task, not the finished one');
select is(tests.titles('b-yuye@example.test', 'task.unblocked'), '{}'::text[],
  'task.unblocked: the owner of an already finished dependent task is not');
select is((select status from public.tasks where id = tests.id('t-ele')), 'open',
  'task.unblocked: the dependent task does not change status by itself');
select is(tests.titles('b-mlider@example.test', 'task.unblocked'), '{}'::text[],
  'actor is not notified of own change: finishing a task');

-- ---------------------------------------------------------------------------
-- meeting.cancelled, meeting.changed
-- ---------------------------------------------------------------------------
select tests.meeting('m-ele', array['elektrik']);
select tests.meeting('m-all', '{}');
select tests.meeting('m-loc', array['elektrik']);
select tests.meeting('m-late', array['mekanik']);

select tests.as_member(tests.member_id('b-pm@example.test'));
update public.meetings set cancelled_at = now(), cancel_reason = 'Salon kapalı' where id = tests.id('m-ele');
select tests.as_postgres();
select is(tests.titles('b-uye@example.test', 'meeting.cancelled'), array['Toplantı iptal: m-ele'],
  'meeting.cancelled: an invited member is notified');
select is(tests.titles('b-elider@example.test', 'meeting.cancelled'), array['Toplantı iptal: m-ele'],
  'meeting.cancelled: the invited subteam lead is notified');
select is(tests.titles('b-muye@example.test', 'meeting.cancelled'), '{}'::text[],
  'meeting.cancelled: a member of an uninvited subteam is not');
select is(tests.titles('b-pm@example.test', 'meeting.cancelled'), '{}'::text[],
  'actor is not notified of own change: cancelling a meeting');
select is(tests.titles('b-eski-uye@example.test', 'meeting.cancelled'), '{}'::text[],
  'meeting.cancelled: an inactive member of the subteam is not notified');
select is((select array_agg(distinct link) from public.notifications where kind = 'meeting.cancelled'),
  array['/panel/takvim/' || tests.id('m-ele') || '/'], 'meeting.cancelled: links to the meeting detail');

select tests.as_member(tests.member_id('b-pm@example.test'));
update public.meetings set starts_at = timestamptz '2027-01-20 13:30+00', ends_at = timestamptz '2027-01-20 15:00+00'
 where id = tests.id('m-all');
select tests.as_postgres();
select is(tests.titles('b-yuye@example.test', 'meeting.changed'),
  array['Toplantı değişti: m-all · Çarşamba 16.30'],
  'meeting.changed: a whole-team meeting notifies every member with the new Istanbul time');
select is(tests.titles('b-pm@example.test', 'meeting.changed'), '{}'::text[],
  'actor is not notified of own change: changing a meeting');
select is((select array_agg(distinct link) from public.notifications where kind = 'meeting.changed'),
  array['/panel/takvim/' || tests.id('m-all') || '/'], 'meeting.changed: links to the meeting detail');

select tests.as_member(tests.member_id('b-pm@example.test'));
update public.meetings set location = 'Sınıf 12' where id = tests.id('m-loc');
select tests.as_postgres();
select is(tests.titles('b-uye@example.test', 'meeting.changed'),
  array['Toplantı değişti: m-loc · Çarşamba 16.30', 'Toplantı değişti: m-all · Çarşamba 16.30'],
  'meeting.changed: a new location alone notifies the invitees');
select is(tests.titles('b-muye@example.test', 'meeting.changed'), array['Toplantı değişti: m-all · Çarşamba 16.30'],
  'meeting.changed: a member of an uninvited subteam only gets the whole-team meeting');

select tests.as_member(tests.member_id('b-pm@example.test'));
update public.meetings set starts_at = timestamptz '2027-01-13 21:30+00', ends_at = timestamptz '2027-01-13 22:30+00'
 where id = tests.id('m-late');
select tests.as_postgres();
select is((tests.titles('b-muye@example.test', 'meeting.changed'))[1],
  'Toplantı değişti: m-late · Perşembe 00.30',
  'meeting.changed: 21.30 UTC is shown on the next Istanbul day');

select tests.as_member(tests.member_id('b-pm@example.test'));
update public.meetings set title = 'Başka ad', agenda = 'Yeni gündem' where id = tests.id('m-loc');
select tests.as_postgres();
select is(cardinality(tests.titles('b-uye@example.test', 'meeting.changed')), 2,
  'meeting.changed: a new title or agenda alone does not notify');

select tests.as_member(tests.member_id('b-pm@example.test'));
update public.meetings set location = 'Sınıf 13' where id = tests.id('m-ele');
select tests.as_postgres();
select is(cardinality(tests.titles('b-uye@example.test', 'meeting.changed')), 2,
  'meeting.changed: a cancelled meeting that is edited does not send a change notice');

-- ---------------------------------------------------------------------------
-- article.review, article.changes
-- ---------------------------------------------------------------------------
with a as (insert into public.articles (slug, category, created_by)
           values ('b-haber', 'Takımdan', tests.member_id('b-yazar@example.test')) returning id)
insert into tests.ids select 'article', id from a;
with v as (insert into public.article_versions (article_id, lang, title, summary, paragraphs, publish_date, author_id)
           values (tests.id('article'), 'tr', 'Atölyede bu hafta', 'Kısa özet', array['Metin.'], date '2027-01-05',
                   tests.member_id('b-yazar@example.test')) returning id)
insert into tests.ids select 'version', id from v;
with a as (insert into public.articles (slug, category, created_by)
           values ('b-haber-2', 'Teknik', tests.member_id('b-yazar-yayin@example.test')) returning id)
insert into tests.ids select 'article2', id from a;
with v as (insert into public.article_versions (article_id, lang, title, summary, paragraphs, publish_date, author_id)
           values (tests.id('article2'), 'tr', 'Kendi haberim', 'Kısa özet', array['Metin.'], date '2027-01-05',
                   tests.member_id('b-yazar-yayin@example.test')) returning id)
insert into tests.ids select 'version2', id from v;

select tests.as_member(tests.member_id('b-yazar@example.test'));
update public.article_versions set status = 'in_review' where id = tests.id('version');
select tests.as_postgres();
select is(tests.titles('b-yayin@example.test', 'article.review'), array['İnceleme bekliyor: Atölyede bu hafta'],
  'article.review: a publisher is notified');
select is(tests.titles('b-yayin2@example.test', 'article.review'), array['İnceleme bekliyor: Atölyede bu hafta'],
  'article.review: every publisher is notified');
select is(tests.titles('b-eski-yayin@example.test', 'article.review'), '{}'::text[],
  'article.review: an inactive publisher is not');
select is(tests.titles('b-yazar@example.test', 'article.review'), '{}'::text[],
  'article.review: the author without the publisher grant is not');

select tests.as_member(tests.member_id('b-yazar-yayin@example.test'));
update public.article_versions set status = 'in_review' where id = tests.id('version2');
select tests.as_postgres();
select is(tests.titles('b-yazar-yayin@example.test', 'article.review'), array['İnceleme bekliyor: Atölyede bu hafta'],
  'actor is not notified of own change: a publisher sending their own article to review keeps only the earlier alert for the other author''s article');

select tests.as_member(tests.member_id('b-yayin@example.test'));
update public.article_versions set status = 'changes_requested', review_note = 'Başlığı kısaltın.'
 where id = tests.id('version');
select tests.as_postgres();
select is(tests.titles('b-yazar@example.test', 'article.changes'),
  array['Haberiniz için düzeltme istendi: Atölyede bu hafta'],
  'article.changes: the author is notified');
select is(tests.titles('b-yayin@example.test', 'article.changes'), '{}'::text[],
  'article.changes: the reviewer is not');
select is((select link from public.notifications where kind = 'article.changes'),
  '/panel/haberler/' || tests.id('article') || '/', 'article.changes: links to the article');

-- ---------------------------------------------------------------------------
-- Reading and marking read
-- ---------------------------------------------------------------------------
select tests.as_member(tests.member_id('b-uye@example.test'));
select ok((select count(*) from public.notifications) > 0
          and (select bool_and(recipient_id = tests.member_id('b-uye@example.test')) from public.notifications),
  'member cannot read another member''s notifications');
select lives_ok($$ update public.notifications set read_at = now() where read_at is null $$,
  'member marks own notifications read');
select is((select count(*)::int from public.notifications where read_at is null), 0,
  'every own notification is now read');
select throws_ok($$ update public.notifications set title = 'Başka' $$, '42501', null,
  'member cannot change anything but read_at');
select throws_ok($$ insert into public.notifications (recipient_id, kind, title, link)
                    values (auth.uid(), 'task.assigned', 'Sahte', '/panel/') $$, '42501', null,
  'member cannot write a notification');
select tests.as_postgres();
select is((select count(*)::int from public.notifications
            where recipient_id <> tests.member_id('b-uye@example.test') and read_at is not null), 0,
  'marking read touches only the member''s own rows');
select tests.as_anon();
select throws_ok($$ select count(*) from public.notifications $$, '42501', null, 'anon cannot read notifications');
select tests.as_postgres();
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.notifications'::regclass),
  'rls is enabled on notifications');
select throws_ok($$ insert into public.notifications (recipient_id, kind, title, link)
                    values (tests.member_id('b-uye@example.test'), 'task.assigned', 'x', 'https://example.test/') $$,
  '23514', null, 'a notification link must stay inside the panel');

select * from finish();
rollback;
