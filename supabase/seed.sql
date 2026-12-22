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

-- admin@ has an authenticator already (admins need the second step). The fake secret is
-- SEED_ADMIN_TOTP in scripts/test-totp.mjs; `totp(SEED_ADMIN_TOTP)` prints the current code.
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, secret, created_at, updated_at)
values (gen_random_uuid(), '00000000-0000-4000-8000-000000000001', 'Panel', 'totp', 'verified',
        'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', now(), now());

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

-- Daily work (fake): one open task in each subteam. The electrical task waits on the mechanical
-- drawing, so it shows up in cross_team_waiting.
insert into public.tasks (id, title, subteam, owner_id, due_date, done_criteria, created_by) values
  ('00000000-0000-4000-8000-0000000000c1', 'Deneme şasi çizimi', 'mekanik', '00000000-0000-4000-8000-000000000005',
   current_date + 7, 'Çizim lider tarafından onaylandı.', '00000000-0000-4000-8000-000000000005'),
  ('00000000-0000-4000-8000-0000000000c2', 'Deneme kablo planı', 'elektrik', '00000000-0000-4000-8000-000000000004',
   current_date + 10, 'Kablo planı şasi çizimine göre çıkarıldı.', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-0000000000c3', 'Deneme otonom testi', 'yazilim', '00000000-0000-4000-8000-000000000002',
   current_date + 14, 'Otonom rutin sahada üç kez denendi.', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-0000000000c4', 'Deneme haftalık takvim', 'proje-yonetimi', '00000000-0000-4000-8000-000000000001',
   current_date + 5, 'Takvim takımla paylaşıldı.', '00000000-0000-4000-8000-000000000001');

insert into public.task_dependencies (task_id, depends_on) values
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000c1');

-- Whole-team meeting next Wednesday at 16.30 Istanbul time (a week later if today is Wednesday).
insert into public.meetings (id, title, starts_at, ends_at, location, agenda, created_by)
select '00000000-0000-4000-8000-0000000000d1', 'Deneme takım toplantısı', s.starts_at, s.starts_at + interval '90 minutes',
       'Robotik atölyesi', 'Haftalık durum ve bekleyen işler.', '00000000-0000-4000-8000-000000000001'
  from (
    select ((d.today + (case when (3 - extract(isodow from d.today)::int + 7) % 7 = 0 then 7
                             else (3 - extract(isodow from d.today)::int + 7) % 7 end))
            + time '16:30') at time zone 'Europe/Istanbul' as starts_at
      from (select (now() at time zone 'Europe/Istanbul')::date as today) d
  ) s;
