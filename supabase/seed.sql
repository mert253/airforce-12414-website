-- Local development and CI only: fake members, never loaded into a hosted project.
-- Every member signs in with the fake dev password `panel-dev-sifre` (local stack only).
--
--   admin@example.test   admin, mentor
--   yazar@example.test   author          · yazilim
--   yayin@example.test   publisher
--   uye@example.test     (no grants)     · elektrik
--   lider@example.test   (no grants)     · mekanik (lead)
--   medya@example.test   media

create temporary table fake_members (id uuid primary key, email text not null, display_name text not null);
insert into fake_members (id, email, display_name) values
  ('00000000-0000-4000-8000-000000000001', 'admin@example.test', 'Deneme Yönetici'),
  ('00000000-0000-4000-8000-000000000002', 'yazar@example.test', 'Deneme Yazar'),
  ('00000000-0000-4000-8000-000000000003', 'yayin@example.test', 'Deneme Yayıncı'),
  ('00000000-0000-4000-8000-000000000004', 'uye@example.test', 'Deneme Üye'),
  ('00000000-0000-4000-8000-000000000005', 'lider@example.test', 'Deneme Lider'),
  ('00000000-0000-4000-8000-000000000006', 'medya@example.test', 'Deneme Medya');

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                        confirmation_token, recovery_token, email_change_token_new, email_change)
select '00000000-0000-0000-0000-000000000000', f.id, 'authenticated', 'authenticated', f.email,
       extensions.crypt('panel-dev-sifre', extensions.gen_salt('bf')), now(),
       '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
  from fake_members f;

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select f.id::text, f.id, jsonb_build_object('sub', f.id::text, 'email', f.email, 'email_verified', true),
       'email', now(), now(), now()
  from fake_members f;

insert into public.members (id, email, display_name, season)
select f.id, f.email, f.display_name, app.current_season()
  from fake_members f;

drop table fake_members;

insert into public.member_grants (member_id, "grant") values
  ('00000000-0000-4000-8000-000000000001', 'admin'),
  ('00000000-0000-4000-8000-000000000001', 'mentor'),
  ('00000000-0000-4000-8000-000000000002', 'author'),
  ('00000000-0000-4000-8000-000000000003', 'publisher'),
  ('00000000-0000-4000-8000-000000000006', 'media');

insert into public.subteam_members (member_id, subteam, is_lead) values
  ('00000000-0000-4000-8000-000000000002', 'yazilim', false),
  ('00000000-0000-4000-8000-000000000004', 'elektrik', false),
  ('00000000-0000-4000-8000-000000000005', 'mekanik', true);

-- News desk (fake): one TR draft by yazar@, one approved TR article reviewed by yayin@.
-- Nothing is in desired_live, so no release exists until someone publishes.
insert into public.articles (id, slug, category, created_by) values
  ('00000000-0000-4000-8000-0000000000a1', 'deneme-taslak-haber', 'Takımdan', '00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-0000000000a2', 'deneme-onayli-haber', 'Teknik', '00000000-0000-4000-8000-000000000003');

insert into public.article_versions (id, article_id, lang, status, title, summary, paragraphs, publish_date,
                                     author_id, reviewed_by, reviewed_at) values
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1', 'tr', 'draft',
   'Deneme taslak haber', 'Yerel geliştirme için uydurma bir taslak.', array['Bu metin yalnız yerel denemeler içindir.'],
   null, '00000000-0000-4000-8000-000000000002', null, null),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000a2', 'tr', 'approved',
   'Deneme onaylı haber', 'Yerel geliştirme için uydurma, onaylanmış bir haber.',
   array['Bu metin yalnız yerel denemeler içindir.', 'Gerçek bir etkinliği anlatmaz.'],
   '2026-12-01', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003', now());

-- Privacy check (e2e/privacy.spec.js): a draft whose title carries a marker that must never reach
-- the static build. It stays a draft; no test publishes it.
insert into public.articles (id, slug, category, created_by) values
  ('00000000-0000-4000-8000-0000000000a3', 'deneme-gizli-taslak', 'Takımdan', '00000000-0000-4000-8000-000000000002');

insert into public.article_versions (id, article_id, lang, status, title, summary, paragraphs, publish_date,
                                     author_id, reviewed_by, reviewed_at) values
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a3', 'tr', 'draft',
   'Deneme gizli taslak DRAFT_MARKER_DO_NOT_SHIP', 'Yayına çıkmaması gereken uydurma bir taslak.',
   array['Bu metin yalnız gizlilik testi içindir.'], null, '00000000-0000-4000-8000-000000000002', null, null);
