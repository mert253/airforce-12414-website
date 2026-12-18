# Panel 01 — Temel ve Haber Masası Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Davetle giriş yapan üyeler, rolleri ve özel medya alanı olan bir `/panel/` kurmak. İçerik yazarı TR/EN haberi telefondan hazırlar. Yayın sorumlusu belirli bir sürümü onaylar ve yayımlar. Panel, canlı sitede doğru sürümü gördükten sonra "Yayında" der.

**Architecture:** Kimlik, haber sürümleri ve yayın kuyruğu Supabase Postgres'te durur. Erişimi RLS ve pgTAP testleri korur. Yayın isteği `start_next_release()` SQL fonksiyonuyla değişmez bir `releases.snapshot` üretir ve Vercel deploy hook'unu tetikler. Derleme `scripts/fetch-release.mjs` ile bu paketi okur ve mevcut haber şablonunu besler. Doğrulama, panel durum sorgusu sırasında canlı `release.json` ve haber sayfasındaki sürüm işaretiyle yapılır.

**Tech Stack:** Vite 8 (rolldown), Node 24, Preact 10 + htm + preact-iso, @supabase/supabase-js 2, Supabase CLI + pgTAP, Vercel Functions (Web imzası), node:test, Playwright.

> **Revizyon 1 (30 Kas 2026) geçerlidir:** `docs/superpowers/plans/2026-11-30-panel-01-revizyon.md`. Bu plandaki bir görev metni revizyonla çelişirse revizyon esas alınır (e-posta + şifre girişi, `server/` dizini, barındırmadan bağımsız API, `public` RPC sarmalayıcıları, `media` yetkisi, Görev 11 ertelendi).

**Spec:** `docs/panel/takim-paneli-plani.md` (§4, §6, §7, §13, §14, §15, §16 P0·01–04, §17). Ortak kararlar: `docs/superpowers/plans/2026-11-29-panel-00-yol-haritasi.md`.

## Global Constraints

- Node `24.x` (`package.json` `engines.node`). Mevcut `npm test`, `npm run build`, `npm run check:deploy` geçmeye devam eder.
- Panel kodu herkese açık sayfalarda yüklenmez. Hiçbir herkese açık HTML, `supabase` dizesini içeren bir betiğe bağlanmaz.
- Panel rotaları `/panel/...​/` biçiminde, sonu `/` ile biter. API rotaları `/api/panel/<ad>` biçimindedir ve sonunda `/` yoktur.
- Alt ekip kimlikleri: `mekanik`, `yazilim`, `elektrik`, `proje-yonetimi`.
- Haber kategorileri (veritabanında TR değer): `Takımdan`, `Özel Günler`, `FRC Gelişmeleri`, `Teknik` (`content-pages.js` `journalCategories` ile aynı).
- Slug deseni: `^[a-z0-9]+(?:-[a-z0-9]+)*$`. Slug ilk yayından sonra değişmez.
- Arayüz metinleri birebir şöyle: `İncelemeye gönder`, `Düzeltme iste`, `Onayla`, `Yayımla`, `Yayımlanıyor…`, `Yayında · Haberi aç`, `Yayınlanamadı · Tekrar dene`, `Yayından kaldır`, `Çevirisi eksik`.
- Görünen bölüm adı `Haberler` / `News`. Adresler `/gunluk/` ve `/en/journal/` olarak kalır.
- Davet süresi 7 gün. Doğrulama zaman aşımı 15 dakika. Durum sorgusu en sık 10 saniyede bir yapılır.
- Ekran saati `Europe/Istanbul`. Veritabanı `timestamptz`.

## Review Focus

1. **Üretim derlemesi Supabase'e ulaşamazsa** boş haber listesiyle yayına çıkmamalı. Derleme hata vermeli ve son iyi dağıtım yayında kalmalı. → Görev 8, `fetch-release` testi `fails production build when snapshot cannot be read`.
2. **Yalnız TR'si yayında olan haber** için EN detay sayfası, `hreflang="en"`, site haritasında EN bağlantısı ve dil düğmesiyle EN'e giden bağlantı üretilmemeli. Dil düğmesi `/en/journal/` listesine gitmeli. → Görev 8, `tr-only article has no english page, alternate or sitemap link`.
3. **İki yayın sorumlusu aynı anda** farklı haberleri yayımlarsa yalnız bir paket derlemede olmalı, ikinci istek sıraya girmeli ve iki haber sonunda canlıya çıkmalı. Eski paket yeniyi geri döndürmemeli. → Görev 5 pgTAP `start_next_release returns null while a release is in flight` ve Görev 9 `second request waits and goes live in the next release`.
4. **Kapatılan üye** oturum süresi dolmadan da hiçbir panel satırını okuyamamalı. → Görev 2 pgTAP `inactive member with valid jwt reads nothing`.
5. **Mevcut sondaki-eğik-çizgi yönlendirmesi** `/api/panel/...` POST isteklerini 308 ile yönlendirmemeli. `/panel/haberler/abc` gibi derin bir bağlantı 404 yerine paneli açmalı. → Görev 11, `check:deploy` maddeleri `api is not redirected` ve `panel deep link serves the app`.

---

## Dosya yapısı

```
server/
  router.js                handleApiRequest(request, env)   (/api/panel/<ad> → server/panel/<ad>.js)
  lib/http.js              json(), problem(), readJson()
  lib/env.js               serverEnv(env)
  lib/supabase.js          adminClient(env), userClient(env, jwt)
  lib/auth.js              requireMember(request, env, options)
  lib/invite-token.js      createInviteToken(), hashInviteToken(), inviteProblem()
  lib/node-adapter.js      toWebRequest(), sendWebResponse()   (yalnız Node: Vite dev/preview ara katmanı)
  lib/verify-live.js       verifyRelease(), checksForRequests()
  lib/release-runner.js    advanceQueue(), checkInFlight()
  lib/public-media.js      ensurePublicCovers(), cleanupPublicMedia()
  panel/health.js           GET
  panel/invitations.js      GET, POST, DELETE
  panel/accept-invite.js    POST
  panel/members.js          GET, PATCH
  panel/publish.js          POST
  panel/publish-status.js   GET
panel/
  index.html, preview.html
  src/main.js, src/app.js, src/preview.js, src/panel.css
  src/lib/supabase.js, api.js, session.js, nav.js, format.js,
          slug.js, article-state.js, autosave.js, image-prep.js, templates.js
  src/screens/login.js, invite.js, home.js, more.js, members.js,
              news-list.js, news-editor.js, news-desk.js, media.js
  src/components/bottom-nav.js, status-pill.js, field.js
supabase/
  config.toml
  migrations/20261201000100_identity.sql
  migrations/20261208000100_news.sql
  migrations/20261208000200_storage.sql
  tests/_helpers.psql, identity.test.sql, news.test.sql, release.test.sql, storage.test.sql
  seed.sql
scripts/
  fetch-release.mjs, check-build.mjs
  fixtures/release.sample.json
release-content.js          loadReleasedNews(), toNewsRecords(), validateSnapshot()
e2e/  playwright.config.js, login.spec.js, news-lifecycle.spec.js, privacy.spec.js
docs/panel/isletim.md       yedek, geri yükleme, acil kaldırma, hesap devri
```

Değişen dosyalar: `package.json`, `vite.config.js`, `vercel.json`, `.gitignore`, `.env.example` (yeni), `content-pages.js`, `site-pages.js`, `seo-utils.js`, `scripts/check-deploy.mjs`, `ICERIK.md`, `README.md`, ilgili `*.test.js` dosyaları.

---

### Task 0: Hesaplar, ayarlar ve kararlar (mentor + yazılım, kod yok)

**Files:**
- Create: `.env.example`
- Modify: `README.md` (Panel bölümü: ortamlar ve değişkenler)

- [ ] **Step 1: Yol haritasındaki "Açık kararlar" tablosunu mentorla kapat.** Her satırın kararını ve sahibini `README.md` Panel bölümüne yaz.
- [ ] **Step 2: İki Supabase projesi aç:** `af12414-staging` ve `af12414-prod`, bölge `eu-central-1`. Proje sahipliği okulun hesabında olsun ve iki yönetici (mentor ve bir öğrenci) eklensin.
- [ ] **Step 3: Her iki projede Auth ayarlarını yap.** "Allow new users to sign up" kapalı. Email OTP açık. OTP uzunluğu 6, süresi 600 saniye. Custom SMTP'yi Görev 0'da seçilen sağlayıcıyla gir. "Magic Link" e-posta şablonunu `{{ .Token }}` kodunu gösteren Türkçe metinle değiştir: konu `AIR FORCE panel giriş kodunuz`. Site URL: üretimde `https://air-force-12414-v2.vercel.app/panel/`, alan adı bağlanınca `https://team12414.com/panel/`.
- [ ] **Step 4: Vercel'de `main` dalı için bir Deploy Hook oluştur.** Adı `panel-publish` olsun.
- [ ] **Step 5: Vercel ortam değişkenlerini gir.**

| Değişken | Production | Preview | Kim okur |
| --- | --- | --- | --- |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | prod | staging | panel tarayıcı paketi |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | prod | staging | derleme (`fetch-release`) ve API |
| `SUPABASE_SECRET_KEY` | prod | staging | yalnız API |
| `DEPLOY_HOOK_URL` | hook | (boş) | yalnız API |
| `PUBLIC_SITE_URL` | `https://air-force-12414-v2.vercel.app` | önizleme adresi | API doğrulaması |

- [ ] **Step 6: `.env.example` dosyasını yaz.** Yukarıdaki adlar boş değerlerle yer alsın ve yerel değerler `npx supabase status` çıktısından nasıl alınır yazsın. `.gitignore` zaten `.env*` dosyalarını hariç tutuyor ve `.env.example` dosyasına izin veriyor.
- [ ] **Step 7: Doğrula.** Staging projesinde panelden davetsiz bir adresle kod istenir ve hata alınır ("Signups not allowed"). Yöneticinin kendi adresine gelen kod 1 dakika içinde ulaşır.
- [ ] **Step 8: Commit**

```bash
git add .env.example README.md
git commit -m "docs: panel ortamları ve ortam değişkenleri"
```

---

### Task 1: Panel iskeleti, yerel API ara katmanı ve yapı denetimi

**Files:**
- Modify: `package.json`, `vite.config.js`, `.gitignore`
- Create: `panel/index.html`, `panel/src/main.js`, `panel/src/app.js`, `panel/src/panel.css`, `server/panel/health.js`, `server/lib/http.js`, `server/lib/node-adapter.js`, `scripts/check-build.mjs`, `supabase/config.toml` (`npx supabase init` ile)
- Test: `server/lib/node-adapter.test.js`, `server/lib/http.test.js`, `site-integrity.test.js`

**Interfaces:**
- Produces: `json(body: unknown, status = 200, headers = {}) -> Response` (her zaman `Cache-Control: no-store`). `problem(status: number, code: string, message: string) -> Response` gövdesi `{ error: { code, message } }`. `readJson(request) -> Promise<object>` bozuk JSON'da `HttpError(400, 'bad_json')` fırlatır. `class HttpError extends Error { status; code }`. `toWebRequest(req: IncomingMessage, origin: string) -> Request`. `sendWebResponse(res: ServerResponse, response: Response) -> Promise<void>`. Her API dosyası `GET`/`POST`/`PATCH`/`DELETE` adlı `async (request: Request) => Response` fonksiyonları dışa aktarır.

- [ ] **Step 1: Bağımlılıkları ekle.** `dependencies`: `preact@^10`, `htm@^3`, `preact-iso@^2`, `@supabase/supabase-js@^2`. `devDependencies`: `supabase` (CLI), `@playwright/test`. `engines.node`: `"24.x"`. Betikler:

```json
"test": "node --test \"*.test.js\" \"server/**/*.test.js\" \"panel/**/*.test.js\" \"scripts/**/*.test.js\"",
"build": "node scripts/fetch-release.mjs && vite build",
"check:build": "node scripts/check-build.mjs",
"db:start": "supabase start", "db:reset": "supabase db reset", "test:db": "supabase test db",
"test:e2e": "playwright test -c e2e/playwright.config.js"
```

`scripts/fetch-release.mjs` Görev 8'de yazılır. Bu görevde yalnız `.release/news.json` dosyasına `{"releaseId":0,"articles":[]}` yazan bir saplama olarak ekle.

- [ ] **Step 2: Başarısız testleri yaz.**

```js
// server/lib/node-adapter.test.js
test('toWebRequest keeps method, path, query, headers and body', async () => { /* sahte IncomingMessage: POST /api/panel/x?a=1, authorization başlığı, {"k":1} gövdesi */
  assert.equal(request.method, 'POST');
  assert.equal(new URL(request.url).pathname, '/api/panel/x');
  assert.equal(new URL(request.url).searchParams.get('a'), '1');
  assert.equal(request.headers.get('authorization'), 'Bearer t');
  assert.deepEqual(await request.json(), { k: 1 });
});
test('sendWebResponse copies status, headers and body', ...); // 201, x-test: 1, "ok"
// server/lib/http.test.js
test('json sets no-store and content type', ...); // cache-control === 'no-store', content-type application/json; charset=utf-8
test('readJson rejects broken json with 400 bad_json', ...);
// site-integrity.test.js
test('panel is not a public page and robots disallow panel and api', () => {
  assert.ok(!pages.some(page => page.path.startsWith('/panel/')));
  assert.match(generateRobotsTxt('https://team12414.com'), /Disallow: \/panel\/\nDisallow: \/api\//);
});
```

- [ ] **Step 3: Çalıştır, başarısız olduğunu gör.** `npm test`, beklenen: yukarıdaki dört test FAIL.
- [ ] **Step 4: Uygula.**
  - `seo-utils.js` `generateRobotsTxt`: `Allow: /` satırından sonra `Disallow: /panel/` ve `Disallow: /api/` ekle.
  - `vite.config.js`: `build.rolldownOptions.input` dizisine `panel/index.html` ve `panel/preview.html` eklenir. `panel/preview.html` dosyası Görev 7'de yazılır, bu görevde boş kabuk olur. `configureServer` içinde `notFoundMiddleware`'den **önce** iki ara katman eklenir:
    1. `/api/panel/<ad>` isteği → `server.ssrLoadModule('/api/panel/<ad>.js')` ile modül yüklenir, istek yöntemine göre dışa aktarılan fonksiyon çağrılır, yanıt `sendWebResponse` ile yazılır. Fonksiyon yoksa 405, dosya yoksa 404 döner.
    2. `/panel/` ile başlayan ve dosya uzantısı olmayan HTML isteği → `panel/index.html` `server.transformIndexHtml` ile sunulur.
    `configurePreviewServer` için ikinci kuralın `dist/panel/index.html` karşılığını ekle. Yerel API ortam değişkenlerini `loadEnv(mode, root, '')` ile `process.env`'e aktarır.
  - `panel/index.html`: `<html lang="tr">`, viewport, `<meta name="robots" content="noindex, nofollow">`, `<title>AIR FORCE Panel</title>`, `<div id="app"></div>`, `<script type="module" src="/panel/src/main.js">`.
  - `panel/src/main.js`: `render(html\`<${App} />\`, document.getElementById('app'))`. `app.js` bu görevde "Panel hazırlanıyor" yazan tek bir ekran gösterir.
  - `panel/src/panel.css`: site tokenlarıyla (`--navy`, `--gold`, `--silver`) yazılır. Font dosyaları `/assets/fonts/` altından `@font-face` ile yüklenir. En küçük dokunma alanı `min-height: 44px`.
  - `server/panel/health.js`: `GET` → `json({ ok: true })`.
  - `.gitignore`: `.release/`, `/public/assets/news/`, `/gunluk/*/` (yalnız alt klasörler; `gunluk/index.html` repoda kalır), `/e2e/.results/`, `supabase/.temp/`.
- [ ] **Step 5: `scripts/check-build.mjs` yaz.** `dist/` altında `dist/panel/` dışındaki her `.html` dosyasında `<script ... src="X">` bağlantılarını bulur. `X` dosyasının içinde `supabase` veya `preact` dizesi varsa adı yazar ve `exit 1` ile çıkar. Ayrıca `dist/` altındaki hiçbir dosyada `DRAFT_MARKER_DO_NOT_SHIP` dizesi olmamalı. Bu dize Görev 8 fikstüründe taslak sürüme konur.
- [ ] **Step 6: Doğrula.** `npm test` PASS. `npm run build && npm run check:build` → `ok` ve çıkış kodu 0. `npm run dev` ile `http://127.0.0.1:5173/panel/haberler/` adresi panel kabuğunu açar. `curl -s http://127.0.0.1:5173/api/panel/health` → `{"ok":true}`.
- [ ] **Step 7: Commit**

```bash
git add -A package.json package-lock.json vite.config.js .gitignore panel server scripts supabase/config.toml seo-utils.js site-integrity.test.js
git commit -m "feat(panel): ayrı panel girişi, yerel API ara katmanı ve yapı denetimi"
```

---

### Task 2: Kimlik ve yetki şeması (RLS + pgTAP)

**Files:**
- Create: `supabase/migrations/20261201000100_identity.sql`, `supabase/tests/_helpers.psql`, `supabase/tests/identity.test.sql`, `supabase/seed.sql`
- Modify: `.github/workflows/panel.yml` (yeni; `npm ci && npm test && npm run build && npm run check:build`, ayrı iş olarak `supabase/setup-cli` + `supabase start` + `supabase test db`)

**Interfaces:**
- Produces (SQL):
  - `create schema app;` (API'ye açılmaz)
  - `type public.grant_kind as enum ('author','publisher','pm','mentor','admin')`
  - `public.settings(key text pk, value jsonb)`: satır `('current_season', '2027')`
  - `public.subteams(slug text pk, name_tr text, name_en text, sort int)`: dört satır
  - `public.members(id uuid pk references auth.users, email text unique not null, display_name text not null, status text check (status in ('active','inactive')) default 'active', season int not null, created_at timestamptz default now(), deactivated_at timestamptz)`
  - `public.subteam_members(member_id uuid references members, subteam text references subteams, is_lead boolean default false, primary key(member_id, subteam))`
  - `public.member_grants(member_id uuid references members, grant public.grant_kind, granted_by uuid, granted_at timestamptz default now(), primary key(member_id, grant))`
  - `public.invitations(id uuid pk default gen_random_uuid(), email text not null check (email = lower(email)), display_name text not null, subteams jsonb not null default '[]', grants public.grant_kind[] not null default '{}', token_hash text unique not null, expires_at timestamptz not null, created_by uuid references members, created_at timestamptz default now(), used_at timestamptz, used_by uuid, revoked_at timestamptz)`. `subteams` biçimi: `[{"slug":"elektrik","isLead":false}]`
  - `public.audit_log(id bigserial pk, actor uuid, action text not null, target_type text, target_id text, details jsonb default '{}', at timestamptz default now())`
  - `app.current_season() returns int`, `app.is_active_member() returns boolean`, `app.has_grant(g public.grant_kind) returns boolean`, `app.in_subteam(s text) returns boolean`, `app.leads_subteam(s text) returns boolean`. Hepsi `stable security definer set search_path = ''` ve `auth.uid()` kullanır. `has_grant`, `in_subteam` ve `leads_subteam` önce `is_active_member()` kontrol eder.
  - `public.member_directory() returns table(id uuid, display_name text, subteams jsonb)`: yalnız etkin üyeleri döndürür. Çağıran etkin üye değilse boş döner. E-posta döndürmez.
  - Tetikleyici `app.guard_last_admin()`: `member_grants` üzerinde `admin` silinirken ya da `members.status` `inactive` olurken, geriye etkin başka admin kalmıyorsa `raise exception 'last_admin'`.

- [ ] **Step 1: Test yardımcılarını yaz** (`_helpers.psql`): `tests.create_member(email text, grants grant_kind[], subteams jsonb) returns uuid` (`auth.users` ve `members` satırı açar), `tests.as_member(id uuid)` (`set local role authenticated` ve `request.jwt.claims` içinde `sub`), `tests.as_anon()`.
- [ ] **Step 2: Başarısız pgTAP testlerini yaz** (`identity.test.sql`, `\ir _helpers.psql`, `select plan(N)`):
  - `anon reads nothing`: anon için `members`, `invitations`, `audit_log` sayımları 0.
  - `member reads own row only`: `members` sayısı 1 ve `email` kendi adresi.
  - `member directory hides email`: `member_directory()` sütunları `id, display_name, subteams`.
  - `inactive member with valid jwt reads nothing`: üye `inactive` yapılır, aynı `sub` ile `member_directory()` 0 satır, `app.is_active_member()` false.
  - `wrong season reads nothing`: `members.season = 2026` → `is_active_member()` false.
  - `clients cannot write identity tables`: authenticated rol için `members`, `member_grants`, `subteam_members`, `invitations` tablolarında insert/update/delete `throws_ok` ile reddedilir.
  - `last admin cannot be removed`: tek admin varken `delete from member_grants where grant='admin'` → `last_admin`. İkinci admin eklendikten sonra silme başarılı olur.
  - `lead helper`: `elektrik` lideri için `app.leads_subteam('elektrik')` true, `app.leads_subteam('mekanik')` false.
- [ ] **Step 3: Çalıştır.** `npx supabase start && npx supabase test db` → FAIL (tablolar yok).
- [ ] **Step 4: Göçü yaz.** Her tabloda `enable row level security`. `members` select politikası: `id = auth.uid() and app.is_active_member()` **veya** `app.has_grant('admin')`. `member_grants` ve `subteam_members` select: kendi satırı (`member_id = auth.uid() and app.is_active_member()`) veya admin. `audit_log` ve `invitations` select: yalnız `app.has_grant('admin')`. Kimlik tablolarına istemci yazma politikası **yok**. Yazma yalnız `SUPABASE_SECRET_KEY` ile API'den yapılır. `app` şemasında `revoke all on schema app from public; grant usage on schema app to authenticated, anon`.
- [ ] **Step 5: `seed.sql` yaz** (yalnız yerel): şu uydurma üyeler açılır: `admin@example.test` (admin, mentor), `yazar@example.test` (author, yazilim), `yayin@example.test` (publisher), `uye@example.test` (elektrik), `lider@example.test` (mekanik lideri).
- [ ] **Step 6: Doğrula.** `npx supabase db reset && npx supabase test db` → tüm testler PASS.
- [ ] **Step 7: Commit**

```bash
git add supabase .github/workflows/panel.yml
git commit -m "feat(panel): üyelik, alt ekip ve yetki şeması; RLS testleri"
```

---

### Task 3: Davet, kabul ve üyelik yönetimi API'si

**Files:**
- Create: `server/lib/env.js`, `server/lib/supabase.js`, `server/lib/auth.js`, `server/lib/invite-token.js`, `server/panel/invitations.js`, `server/panel/accept-invite.js`, `server/panel/members.js`, `supabase/migrations/20261201000200_accept_invitation.sql`
- Test: `server/lib/invite-token.test.js`, `server/lib/auth.test.js`, `server/panel/invitations.integration.test.js`

**Interfaces:**
- Consumes: Görev 2 tabloları, `json`, `problem`, `readJson`, `HttpError` (Görev 1).
- Produces:
  - `serverEnv() -> { supabaseUrl, publishableKey, secretKey, deployHookUrl, publicSiteUrl }`. Eksik zorunlu değer için `HttpError(500, 'server_misconfigured')` fırlatır.
  - `adminClient() -> SupabaseClient` (secret key, `auth.persistSession: false`). `userClient(jwt: string) -> SupabaseClient` (publishable key ve `Authorization: Bearer jwt` başlığı; RLS uygulanır).
  - `requireMember(request: Request, { grant?: GrantKind } = {}) -> Promise<{ userId: string, email: string, displayName: string, grants: Set<GrantKind>, subteams: Array<{ slug: string, isLead: boolean }>, db: SupabaseClient }>`. `db` = `userClient(jwt)`. Başlık yoksa ya da token geçersizse `HttpError(401, 'not_signed_in')`. Üye etkin değilse ya da sezon güncel değilse `HttpError(403, 'membership_inactive')`. Yetki yoksa `HttpError(403, 'forbidden')`.
  - `createInviteToken() -> { token: string, hash: string }`: 32 rastgele bayt, base64url. `hash` = sha256 hex.
  - `hashInviteToken(token: string) -> string`.
  - `inviteProblem(invite, now: Date) -> null | 'expired' | 'used' | 'revoked' | 'not_found'`.
  - `POST /api/panel/invitations` (admin) gövdesi `{ email, displayName, subteams: [{slug,isLead}], grants: GrantKind[] }` → `201 { invitationId, link, expiresAt }`. `link` = `${publicSiteUrl}/panel/davet/?t=<token>`. Token yalnız bu yanıtta görünür.
  - `GET /api/panel/invitations` (admin) → bekleyen davetler, token hash'i olmadan.
  - `DELETE /api/panel/invitations?id=` (admin) → `revoked_at` yazılır.
  - `POST /api/panel/accept-invite` (oturumsuz) gövdesi `{ token, email }` → `200 { email }`. Hata kodları: `invite_expired | invite_used | invite_revoked | invite_not_found | email_mismatch` (hepsi 400).
  - `GET /api/panel/members` (admin) → `[{ id, email, displayName, status, subteams, grants }]`. `PATCH /api/panel/members` (admin) gövdesi `{ memberId, status?, grants?, subteams? }` → güncel satır.
  - Her yazma işlemi `audit_log`'a `{ actor, action: 'invite.create' | 'invite.revoke' | 'invite.accept' | 'member.update', target_type, target_id, details }` yazar.

- [ ] **Step 1: Başarısız birim testlerini yaz.**

```js
test('createInviteToken yields 43-char base64url token and matching sha256 hash', () => {
  const { token, hash } = createInviteToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(hash, hashInviteToken(token));
  assert.match(hash, /^[0-9a-f]{64}$/);
});
test('inviteProblem orders revoked > used > expired', () => {
  const now = new Date('2026-12-05T10:00:00Z');
  assert.equal(inviteProblem(null, now), 'not_found');
  assert.equal(inviteProblem({ expires_at: '2026-12-05T09:59:59Z' }, now), 'expired');
  assert.equal(inviteProblem({ expires_at: '2026-12-12T00:00:00Z', used_at: '2026-12-04T00:00:00Z' }, now), 'used');
  assert.equal(inviteProblem({ expires_at: '2026-12-12T00:00:00Z', used_at: '2026-12-04T00:00:00Z', revoked_at: '2026-12-04T00:00:00Z' }, now), 'revoked');
  assert.equal(inviteProblem({ expires_at: '2026-12-12T00:00:00Z' }, now), null);
});
// auth.test.js: requireMember sahte istemcilerle
test('requireMember: missing header → 401 not_signed_in', ...);
test('requireMember: inactive member → 403 membership_inactive', ...);
test('requireMember: missing grant → 403 forbidden', ...);
```

Entegrasyon testi (`*.integration.test.js`) `SUPABASE_URL` `127.0.0.1` değilse `test.skip` olur. Senaryolar: admin davet açar, link döner. Kabulde yanlış e-posta `email_mismatch` verir. Doğru e-posta ile `members` satırı ve alt ekipler oluşur. Aynı token ikinci kez `invite_used` verir. Süresi geçmiş davet `invite_expired` verir. Admin olmayan biri davet açmaya çalışınca 403 alır.

- [ ] **Step 2: Çalıştır.** `npm test` FAIL. `npx supabase start` açıkken `node --test server/panel/invitations.integration.test.js` FAIL.
- [ ] **Step 3: Uygula.**
  - Kabul akışı sırası: hash ile davet bulunur → `inviteProblem` kontrol edilir → e-posta küçük harfe çevrilip davetteki adresle karşılaştırılır → `auth.admin.listUsers` ile kullanıcı aranır, yoksa `auth.admin.createUser({ email, email_confirm: true })` → `members` upsert (`status: 'active'`, `season: current_season`) → `subteam_members` ve `member_grants` yazılır → `used_at` ve `used_by` doldurulur. Davet satırı `select ... for update` ile kilitlenerek tek kullanım garanti edilir. Bunun için `app.accept_invitation(p_hash text, p_email text, p_user uuid) returns void` SQL fonksiyonu `20261201000200_accept_invitation.sql` göçünde yazılır ve yalnız `service_role` çağırabilir. Hata kodlarını (`invite_expired` vb.) `raise exception` ile verir.
  - Üye kapatma (`status: 'inactive'`) sırasında `deactivated_at` yazılır ve `auth.admin.updateUserById(id, { ban_duration: '876000h' })` çağrılır. Böylece yenileme jetonu da çalışmaz. Yeniden açmada `ban_duration: 'none'` kullanılır.
  - Hatalar `problem(status, code, mesaj)` ile döner. Türkçe mesajlar: `Davetin süresi dolmuş. Yöneticiden yeni davet isteyin.`, `Bu davet daha önce kullanılmış.`, `Bu davet iptal edilmiş.`, `Davet bulunamadı.`, `Bu davet başka bir e-posta adresi için.`
- [ ] **Step 4: Doğrula.** Birim ve entegrasyon testleri PASS.
- [ ] **Step 5: Commit** `feat(panel): davet, kabul ve üyelik yönetimi API'si`

---

### Task 4: Panel kabuğu, giriş, davet kabulü ve üye yönetimi ekranları

**Files:**
- Create: `panel/src/lib/supabase.js`, `api.js`, `session.js`, `nav.js`, `format.js`; `panel/src/screens/login.js`, `invite.js`, `home.js`, `more.js`, `members.js`; `panel/src/components/bottom-nav.js`, `field.js`, `status-pill.js`; `e2e/playwright.config.js`, `e2e/login.spec.js`, `e2e/helpers.js`
- Modify: `panel/src/app.js`, `site-pages.js` (altbilgiye `Üye girişi` / `Member login` bağlantısı, hedef `/panel/`)
- Test: `panel/src/lib/nav.test.js`, `panel/src/lib/format.test.js`, `site-integrity.test.js`

**Interfaces:**
- Consumes: Görev 3 uç noktaları.
- Produces:
  - `supabase` (tek istemci; `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`).
  - `apiFetch(path: string, { method = 'GET', body } = {}) -> Promise<any>`. Oturum jetonunu `Authorization` başlığına koyar. `!ok` yanıtta `ApiError { status, code, message }` fırlatır.
  - `useSession() -> { status: 'loading'|'signed_out'|'ready'|'inactive', profile: Profile|null }`. `Profile = { id, displayName, grants: GrantKind[], subteams: [{slug,isLead}] }`. Profil `members`, `member_grants` ve `subteam_members` tablolarındaki kendi satırlarından RLS ile okunur (Görev 2 politikaları).
  - `menuFor(profile: Profile) -> { tabs: Array<{ id, label, path }>, more: Array<{ id, label, path }> }`. `tabs` her zaman `Bugün /panel/`, `İşlerim /panel/islerim/`, `Takvim /panel/takvim/`, `Diğer /panel/diger/` olur. İşlerim ve Takvim Plan 02'ye kadar "Yakında" ekranı gösterir. `more` içeriği: `author` veya `publisher` → `Haberler /panel/haberler/`. `publisher` → `Yayın masası /panel/yayin/` ve `Medya /panel/medya/`. `admin` → `Üyeler /panel/uyeler/`. Herkes → `Çıkış`.
  - `formatIstanbul(iso: string, style: 'meeting'|'date'|'datetime') -> string`. Saat `16.30` biçiminde yazılır.

- [ ] **Step 1: Başarısız testleri yaz.**

```js
test('menuFor gives four tabs to every member and role items under Diğer', () => {
  const base = { id: 'u', displayName: 'A', grants: [], subteams: [{ slug: 'elektrik', isLead: false }] };
  assert.deepEqual(menuFor(base).tabs.map(t => t.label), ['Bugün', 'İşlerim', 'Takvim', 'Diğer']);
  assert.deepEqual(menuFor(base).more.map(i => i.id), ['logout']);
  assert.deepEqual(menuFor({ ...base, grants: ['author'] }).more.map(i => i.id), ['news', 'logout']);
  assert.deepEqual(menuFor({ ...base, grants: ['publisher', 'admin'] }).more.map(i => i.id), ['news', 'desk', 'media', 'members', 'logout']);
});
test('formatIstanbul uses Istanbul time and a dot separator', () => {
  assert.equal(formatIstanbul('2026-12-02T13:30:00Z', 'meeting'), 'Çarşamba 16.30');
  assert.equal(formatIstanbul('2027-03-19T06:00:00Z', 'datetime'), '19 Mart 2027 Cuma 09.00');
  assert.equal(formatIstanbul('2027-01-09T00:00:00Z', 'date'), '9 Ocak 2027');
});
// site-integrity.test.js
test('footer links to the member login in both languages', ...); // TR "Üye girişi" ve EN "Member login" → href="/panel/"
```

- [ ] **Step 2: Çalıştır.** `npm test` FAIL.
- [ ] **Step 3: Uygula.**
  - Giriş ekranı (`/panel/giris/`) iki adımlıdır: e-posta → `supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } })`, ardından 6 haneli kod → `verifyOtp({ email, token, type: 'email' })`. Kod alanında `inputmode="numeric"` ve `autocomplete="one-time-code"` kullanılır. Hata metinleri: `Bu adresle kayıtlı bir üyelik yok. Davet bağlantınızı kullanın.` ve `Kod hatalı ya da süresi dolmuş.`
  - Davet ekranı (`/panel/davet/`): `t` parametresi okunur ve hemen `history.replaceState` ile adresten silinir. E-posta alınır, `accept-invite` çağrılır, sonra giriş ekranının kod adımına geçilir.
  - `app.js`: `preact-iso` `LocationProvider` + `Router`. `status === 'signed_out'` → `/panel/giris/` (davet rotası hariç). `inactive` → `Üyeliğiniz etkin değil. Takım yöneticisiyle görüşün.` mesajı ve çıkış düğmesi.
  - Alt menü yalnız 900 px altında görünür. Masaüstünde aynı öğeler sol menüde yer alır (§4).
  - Üyeler ekranı (admin): davet formu (e-posta, ad, alt ekipler ve lider işareti, yetkiler), "Bağlantıyı kopyala" düğmesi, bekleyen davetler ve iptal, üye listesi, kapat/aç ve yetki düzenleme. Son admini kaldırma denemesinde `last_admin` hatası `Takımda en az bir yönetici kalmalı.` metniyle gösterilir.
- [ ] **Step 4: Playwright testini yaz** (`e2e/login.spec.js`). Yerel Supabase'in Mailpit'ten (`http://127.0.0.1:54324/api/v1/messages`) kodu okuyan `latestOtp(email)` yardımcısı kullanılır.
  - `invite → accept → code → Bugün`: admin davet açar, link yeni sayfada açılır, e-posta girilir, kod girilir, `Bugün` başlığı görünür.
  - `deactivated member is shown inactive screen`: admin üyeyi kapatır, üye sayfayı yenileyince etkin değil mesajını görür.
  - `375px has no horizontal overflow`: `document.documentElement.scrollWidth <= 375`.
- [ ] **Step 5: Doğrula.** `npm test` PASS. `npm run dev` ve `npx supabase start` açıkken `npm run test:e2e -- login` PASS.
- [ ] **Step 6: Commit** `feat(panel): giriş, davet kabulü, rol menüsü ve üye yönetimi`

---

### Task 5: Haber, sürüm ve yayın kuyruğu şeması

**Files:**
- Create: `supabase/migrations/20261208000100_news.sql`, `supabase/tests/news.test.sql`, `supabase/tests/release.test.sql`
- Modify: `supabase/seed.sql` (bir taslak, bir onaylı haber)

**Interfaces:**
- Consumes: Görev 2 yardımcıları.
- Produces (SQL):
  - `public.articles(id uuid pk, slug text unique not null check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'), category text not null check (category in ('Takımdan','Özel Günler','FRC Gelişmeleri','Teknik')), created_by uuid references members, created_at timestamptz default now())`
  - `public.media_assets(id uuid pk, private_path text unique not null, mime text not null, width int not null, height int not null, credit text, visibility text not null default 'team' check (visibility in ('team','review','approved_external')), consent_ref text, public_path text, uploaded_by uuid references members, created_at timestamptz default now())`
  - `public.article_versions(id uuid pk, article_id uuid references articles, lang text check (lang in ('tr','en')), number int not null, status text not null default 'draft' check (status in ('draft','in_review','changes_requested','approved','superseded')), title text default '', summary text default '', paragraphs text[] default '{}', publish_date date, cover_asset_id uuid references media_assets, cover_alt text default '', source_url text, review_note text, author_id uuid references members, reviewed_by uuid, reviewed_at timestamptz, based_on uuid references article_versions, lock_version int not null default 1, updated_at timestamptz default now(), unique(article_id, lang, number))`. Kısmi benzersizlik: her `(article_id, lang)` için en fazla bir açık sürüm olur (`status in ('draft','in_review','changes_requested')`).
  - `public.desired_live(article_id uuid references articles, lang text, version_id uuid references article_versions, updated_at timestamptz default now(), primary key(article_id, lang))`. `version_id is null` geri çekilmiş anlamına gelir.
  - `public.releases(id bigserial pk, snapshot jsonb not null, status text not null check (status in ('building','live','failed')), created_at timestamptz default now(), triggered_at timestamptz, last_checked_at timestamptz, verified_at timestamptz, error text)`
  - `public.publish_requests(id bigserial pk, idempotency_key uuid unique not null, kind text check (kind in ('publish','withdraw')), article_id uuid references articles, lang text check (lang in ('tr','en')), version_id uuid references article_versions, requested_by uuid references members, status text not null default 'queued' check (status in ('queued','building','live','failed')), release_id bigint references releases, error text, created_at timestamptz default now(), updated_at timestamptz default now())`
  - `public.media_usage` görünümü (`security_invoker = true`): `(asset_id, article_id, slug, lang, version_id, version_status, is_live boolean)`.
  - `app.save_version()` tetikleyicisi (before update): içerik sütunları (`title, summary, paragraphs, publish_date, cover_asset_id, cover_alt, source_url`) yalnız eski durum `draft` veya `changes_requested` iken değişebilir, aksi halde `version_immutable` hatası verir. `lock_version` her güncellemede 1 artar ve `updated_at = now()` yazılır.
  - `app.check_transition()` tetikleyicisi: izinli geçişler `draft→in_review`, `changes_requested→in_review` (yazar ya da yayın sorumlusu), `in_review→changes_requested` (yalnız publisher, `review_note` boş olamaz) ve `in_review→approved` (yalnız publisher; `reviewed_by = auth.uid()` ve `reviewed_at = now()` yazılır). `approved→superseded` yalnız sistem tarafından yapılır. Başka geçişler `invalid_transition` verir. `approved` için kapak varsa görseli `approved_external` olmalıdır, değilse `cover_not_approved` hatası verilir. `missing_fields` hatası için `title`, `summary`, en az bir boş olmayan paragraf ve `publish_date` gerekir. Kapak varsa `cover_alt` da gerekir.
  - `public.start_revision(p_version uuid) returns uuid` (security invoker): onaylı ya da yayındaki sürümü yeni bir `draft` olarak kopyalar (`number + 1`, `based_on`). Açık sürüm zaten varsa onun kimliğini döndürür.
  - `app.start_next_release() returns public.releases` (security definer, yalnız `service_role` çağırabilir). `pg_advisory_xact_lock(12414)` alır. `building` durumunda paket varsa `null` döndürür. Yoksa `queued` istekleri `id` sırasıyla `desired_live`'a uygular. Uygulama kuralları: `publish` → `(article, lang) = version`. `withdraw tr` → hem `tr` hem `en` `null` olur. `withdraw en` → `en` `null` olur. TR'si `desired_live`'da olmayan bir `publish en` isteği `failed` olur, hata `tr_required`. İsteklerin sürümü `approved` değilse hata `version_not_approved` olur. Ardından snapshot üretilir, `releases` satırı `building` olarak eklenir ve dahil edilen istekler `building` + `release_id` olarak işaretlenir. Hiç geçerli istek yoksa `null` döner. Yeni yayımlanan dilin eski `approved` sürümü `superseded` olur.
  - `public.get_build_release() returns jsonb` (security definer, `anon` çağırabilir): en yeni `building` paketi, yoksa en yeni `live` paketi, o da yoksa `{"releaseId":0,"articles":[]}` döndürür.
  - Snapshot biçimi (Görev 8 ve 9 bu biçimi kullanır):

```json
{ "releaseId": 12, "createdAt": "2026-12-20T14:03:00Z",
  "articles": [ { "articleId": "uuid", "slug": "atolyede-bu-hafta", "category": "Takımdan",
    "tr": { "versionId": "uuid", "title": "…", "summary": "…", "paragraphs": ["…"], "date": "2026-12-20",
            "sourceUrl": null, "cover": { "publicPath": "news/<asset>-<sha8>.webp", "width": 1600, "height": 1000, "alt": "…" } },
    "en": null } ] }
```

  - RLS: `articles`, `article_versions`, `media_usage` select → `has_grant('author') or has_grant('publisher')`. `articles` insert → author veya publisher (`created_by = auth.uid()`). `article_versions` insert → author veya publisher (`author_id = auth.uid()`, `status = 'draft'`). Update → (`author_id = auth.uid()` ve eski durum `draft`/`changes_requested`/`in_review`) veya publisher. `desired_live`, `releases`, `publish_requests` select → author veya publisher. Bu üç tabloya istemci yazamaz. `articles.slug` güncellemesi, makalenin `desired_live` satırı varken `slug_locked` hatası verir.

- [ ] **Step 1: Başarısız pgTAP testlerini yaz.** `news.test.sql`:
  - `plain member cannot see articles` (uye@ → 0 satır)
  - `author creates article and tr draft`
  - `concurrent save with stale lock_version updates zero rows`: iki güncelleme `where lock_version = 1`; ikincisi 0 satır günceller.
  - `approved version is immutable` → `version_immutable`
  - `author cannot approve` → `invalid_transition`
  - `changes_requested needs a note`
  - `submit with missing fields fails` → `missing_fields`
  - `approve with team-only cover fails` → `cover_not_approved`
  - `start_revision copies approved version into a new draft and returns existing open draft on second call`
  - `slug locked after first publish`

  `release.test.sql`:
  - `start_next_release builds snapshot from queued publish`
  - `start_next_release returns null while a release is in flight`
  - `two queued requests for different articles land in one release`
  - `publish en without live tr fails with tr_required`
  - `withdraw tr removes tr and en from snapshot`
  - `duplicate idempotency_key insert is rejected by unique index`
  - `get_build_release prefers building over live and is callable by anon`
  - `draft content never appears in get_build_release`: taslak başlığı `DRAFT_MARKER_DO_NOT_SHIP` olur ve sonuç JSON'unda bu dize bulunmaz.
- [ ] **Step 2: Çalıştır.** `npx supabase test db` FAIL.
- [ ] **Step 3: Göçü yaz** ve testleri geçir.
- [ ] **Step 4: Doğrula.** `npx supabase db reset && npx supabase test db` PASS.
- [ ] **Step 5: Commit** `feat(panel): haber sürümleri, onay kuralları ve yayın kuyruğu şeması`

---

### Task 6: Özel medya alanı ve görsel hazırlama

**Files:**
- Create: `supabase/migrations/20261208000200_storage.sql`, `supabase/tests/storage.test.sql`, `panel/src/lib/image-prep.js`, `panel/src/screens/media.js`
- Test: `panel/src/lib/image-prep.test.js`

**Interfaces:**
- Consumes: `media_assets`, `media_usage` (Görev 5).
- Produces:
  - Kova `media-private` (özel, en fazla 8 MB, `image/webp`, `image/jpeg`, `image/png`). Yol biçimi: `drafts/<uid>/<uuid>.webp`.
  - Kova `media-public` (herkese açık okuma, istemci yazamaz). Yalnız API yazar (Görev 9).
  - Storage RLS: `media-private` insert yalnız author veya publisher için ve yolun ikinci parçası `auth.uid()` olmalı. Select yalnız author veya publisher için. Delete yalnız publisher için.
  - `fitWithin(width: number, height: number, max = 1600) -> { width, height }` (oran korunur, büyütme yapılmaz).
  - `prepareImage(file: File) -> Promise<{ blob: Blob, width: number, height: number }>`: tarayıcıda `createImageBitmap` ve `OffscreenCanvas` kullanır, çıktı WebP 0.82. EXIF verisi yeniden çizim sırasında atılır, böylece konum bilgisi gitmez.
  - Medya ekranı (`/panel/medya/`, publisher): görsel listesi, görünürlük (`Yalnız ekip` / `Yayın kontrolünde` / `Dış yayına onaylı`), `consent_ref` ve kaynak alanları, "Kullanıldığı yerler" listesi (`media_usage`; her satır haberi ve canlı olup olmadığını gösterir). Önizleme `createSignedUrl(path, 300)` ile yapılır.

- [ ] **Step 1: Başarısız testleri yaz.**

```js
test('fitWithin keeps ratio and never upscales', () => {
  assert.deepEqual(fitWithin(4000, 2500), { width: 1600, height: 1000 });
  assert.deepEqual(fitWithin(1200, 3000), { width: 640, height: 1600 });
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
});
```

`storage.test.sql`: `member cannot upload to media-private`, `author cannot upload into another user's folder`, `author cannot write media-public`, `anon cannot read media-private`.
- [ ] **Step 2: Çalıştır.** FAIL.
- [ ] **Step 3: Uygula.** `visibility` değişikliği yalnız publisher için açıktır. Bu kural `media_assets` update politikasıyla uygulanır. Görünürlük `approved_external` dışına çekilirse ve görsel `is_live` bir sürümde kullanılıyorsa ekran şu uyarıyı gösterir: `Bu görsel yayındaki bir haberde. Haberi görselsiz yeniden yayımlayın ya da yayından kaldırın.` Uyarıda ilgili haberlerin bağlantıları yer alır.
- [ ] **Step 4: Doğrula.** `npm test` ve `npx supabase test db` PASS.
- [ ] **Step 5: Commit** `feat(panel): özel medya kovası, görsel küçültme ve kullanım listesi`

---

### Task 7: Haber listesi, editör, şablonlar ve önizleme

**Files:**
- Create: `panel/src/lib/slug.js`, `article-state.js`, `autosave.js`, `templates.js`; `panel/src/screens/news-list.js`, `news-editor.js`; `panel/preview.html`, `panel/src/preview.js`
- Test: `panel/src/lib/slug.test.js`, `article-state.test.js`, `autosave.test.js`

**Interfaces:**
- Consumes: Görev 5 tabloları ve `start_revision`, Görev 6 `prepareImage`, `content-pages.js` `renderContent('article', item, lang)`.
- Produces:
  - `slugify(title: string) -> string`
  - `missingFields(version) -> Array<'title'|'summary'|'paragraphs'|'publish_date'|'cover_alt'>` (veritabanındaki `missing_fields` kuralıyla aynı)
  - `statusLabel(status) -> string`: `draft: 'Taslak'`, `in_review: 'İncelemede'`, `changes_requested: 'Düzeltme istendi'`, `approved: 'Onaylandı'`, `superseded: 'Eski sürüm'`
  - `languageState({ tr, en, live }) -> { tr: LangState, en: LangState }`. `LangState = 'yok' | 'taslak' | 'incelemede' | 'onaylı' | 'yayında' | 'yayında, yeni taslak var'`
  - `createAutosave({ save: (patch, lockVersion) => Promise<{ lockVersion } | { conflict: true }>, delayMs = 1500 }) -> { schedule(patch), flush(): Promise<void>, subscribe(fn), state }`. `state`: `'idle'|'saving'|'saved'|'conflict'|'error'`. Bekleyen değişiklikler birleştirilir. Çakışmada sonraki kayıtlar durur, `conflict` durumuna geçilir ve kullanıcının metni yerel olarak korunur.
  - `articleTemplates`: `[{ id: 'bos', label: 'Boş yazı', category: 'Takımdan', paragraphs: [] }, { id: 'ozel-gun', label: 'Özel gün', category: 'Özel Günler', paragraphs: ['…'] }, { id: 'frc', label: 'FRC gelişmesi', category: 'FRC Gelişmeleri', paragraphs: ['…'] }, { id: 'teknik', label: 'Teknik yazı', category: 'Teknik', paragraphs: ['…'] }]`. "Haftalık notlardan" seçeneği Plan 03'te eklenir.
  - Önizleme mesajı: `postMessage({ type: 'af-preview', lang, item }, location.origin)`. `item`, `siteConfig.news` kaydının biçimindedir. `preview.html` site CSS dosyalarını (`/styles.css`, `/content-extras.css`, `/page-redesign.css`, `/redesign.css`) yükler, gelen `item` için `renderContent('article', item, lang)` çıktısını sayfa başlığıyla çizer ve yalnız `event.origin === location.origin` mesajlarını kabul eder.

- [ ] **Step 1: Başarısız testleri yaz.**

```js
test('slugify handles Turkish letters and punctuation', () => {
  assert.equal(slugify('Atölyede Bu Hafta!'), 'atolyede-bu-hafta');
  assert.equal(slugify('İlk Robotumuz: Pegasus'), 'ilk-robotumuz-pegasus');
  assert.equal(slugify('  Şubat — Çğüöış  '), 'subat-cguois');
  assert.equal(slugify('!!!'), '');
});
test('missingFields lists required fields and cover_alt only with a cover', () => {
  assert.deepEqual(missingFields({ title: '', summary: '', paragraphs: [' '], publish_date: null }), ['title', 'summary', 'paragraphs', 'publish_date']);
  assert.deepEqual(missingFields({ title: 'a', summary: 'b', paragraphs: ['c'], publish_date: '2026-12-20', cover_asset_id: 'x', cover_alt: '' }), ['cover_alt']);
});
test('languageState shows a new draft on top of a live version', ...); // tr live + tr draft → 'yayında, yeni taslak var'; en yok → 'yok'
test('autosave merges patches, saves once after delay', async (t) => { t.mock.timers.enable({ apis: ['setTimeout'] }); /* schedule({title}), schedule({summary}) → 1500 ms → save bir kez, patch iki alanı içerir */ });
test('autosave stops and reports conflict', ...); // save → {conflict:true}; state === 'conflict'; sonraki schedule save çağırmaz
```

- [ ] **Step 2: Çalıştır.** FAIL.
- [ ] **Step 3: Uygula.**
  - Liste (`/panel/haberler/`): filtreler durum, dil, yazar ve kategori olur. `Çevirisi eksik` filtresi TR'si onaylı ya da yayında olup EN'i `yok` veya `taslak` olan haberleri gösterir. Son seçilen filtre `localStorage`'da tutulur (try/catch ile). Her satırda TR ve EN durum etiketleri görünür.
  - Yeni haber: şablon seçilir, başlık girilir, slug önerilir ve düzenlenebilir. Slug alınmışsa `Bu adres başka bir haberde kullanılıyor.` hatası gösterilir.
  - Editör (`/panel/haberler/<id>/`): `TR` ve `EN` sekmeleri, her sekmede kendi eksik alan sayısı. Alanlar: başlık, özet, tarih, paragraflar (ekle/sil/sırala), kapak (yükle veya seç; alternatif metin, kaynak), kaynak bağlantısı. Kategori makale düzeyindedir. Kayıt `createAutosave` ile yapılır. Güncelleme `update(patch).eq('id', id).eq('lock_version', known).select('lock_version')` biçimindedir ve 0 satır dönerse çakışma sayılır. Çakışma metni: `Bu taslak başka bir yerde değişti. Metniniz kaybolmadı.` Düğmeler: `Son sürümü aç` ve `Benim metnimi kopyala`.
  - Onaylı ya da yayındaki sürüm salt okunur gösterilir ve `Düzeltme taslağı aç` düğmesi `start_revision` çağırır.
  - Durum düğmeleri: yazar için `İncelemeye gönder`. Publisher için `Düzeltme iste` (not zorunlu) ve `Onayla`. `Onayla` düğmesi eksik alan varsa devre dışıdır ve nedenini yazar.
  - Önizleme: `Telefon (375)` / `Masaüstü (1280)` geçişi, `iframe src="/panel/preview.html"` ve `postMessage`. Her dilin kendi önizlemesi vardır.
- [ ] **Step 4: Doğrula.** `npm test` PASS. Seed verisiyle `yazar@example.test` girişi yapılır, TR taslak açılır, iki sekmede aynı taslak düzenlenir ve ikinci sekmede çakışma mesajı görülür. Tarayıcı yenilenince son kaydedilmiş metin açılır (§16 P0·03).
- [ ] **Step 5: Commit** `feat(panel): haber listesi, sürüm editörü, otomatik kayıt ve TR/EN önizleme`

---

### Task 8: Derlemenin yayın paketinden haber üretmesi

**Files:**
- Create: `release-content.js`, `scripts/fixtures/release.sample.json`, `release-content.test.js`, `scripts/fetch-release.test.js`
- Modify: `scripts/fetch-release.mjs` (saplama gerçek uygulamaya dönüşür), `vite.config.js`, `content-pages.js`, `site-pages.js`, `seo-utils.js`, `site-config.js` (`news: []` üstüne kural yorumu), `ICERIK.md`, `vercel.json` (`/release.json` için `Cache-Control: no-store`), mevcut testlerdeki "Takım Günlüğü" beklentileri
- Test: `content-pages.test.js`, `site-integrity.test.js`, `seo-utils.test.js`

**Interfaces:**
- Consumes: Görev 5 snapshot biçimi ve `get_build_release()`.
- Produces:
  - `validateSnapshot(json) -> string[]` (sorun listesi; boş dizi geçerli demektir). Kontroller: `releaseId` tamsayı ≥ 0 olmalı; her makalede slug deseni, kategori listesi ve `tr` nesnesi bulunmalı; `en` null ya da nesne olmalı; her dilde `versionId`, `title`, `summary`, `date` (YYYY-MM-DD) ve `paragraphs` (dizi) bulunmalı; `cover.publicPath` `^news/[a-z0-9-]+\.webp$` desenine uymalı.
  - `toNewsRecords(snapshot) -> NewsRecord[]`. `NewsRecord = { status: 'published', slug, category, date, title, summary, paragraphs, image: '/assets/news/<dosya>' | '', imageAlt, imageWidth, imageHeight, url, versionId, languages: ['tr'] | ['tr','en'], en?: { title, summary, paragraphs, imageAlt, url, versionId } }`.
  - `loadReleasedNews({ file = '.release/news.json', configNews = siteConfig.news } = {}) -> { releaseId: number, news: NewsRecord[] }`. Dosya yoksa `{ releaseId: 0, news: [] }` döner. `configNews` boş değilse ve paket haber içeriyorsa `Error('Haberler panelden yönetiliyor; site-config.js news dizisini boşaltın.')` fırlatır.
  - `fetch-release.mjs` davranışı:
    - `RELEASE_FIXTURE=sample` ise fikstürü kopyalar.
    - `SUPABASE_URL` yoksa ve `VERCEL_ENV === 'production'` ise `exit 1` ile çıkar. Değilse boş paket yazar.
    - Aksi halde `POST ${SUPABASE_URL}/rest/v1/rpc/get_build_release` çağrısı `apikey` başlığıyla yapılır. Herhangi bir ağ, HTTP veya `validateSnapshot` hatası **her ortamda** `exit 1` demektir.
    - Kapaklar `${SUPABASE_URL}/storage/v1/object/public/media-public/<publicPath>` adresinden `public/assets/news/` altına indirilir. İndirme hatası `exit 1` demektir.
    - Sonuç `.release/news.json` dosyasına yazılır.
  - `availableIn(item, lang) -> boolean` (`content-pages.js`): `!Array.isArray(item.languages) || item.languages.includes(lang)`.
  - Sayfa kaydına `alternateLangs: string[]` alanı eklenir (`site-pages.js` sayfa nesnesi). Haber detayında bu alan `item.languages` olur, diğer sayfalarda `['tr','en']`.
  - Haber detay sayfası `<head>` içine `<meta name="af-content-version" content="<versionId>">` alır.
  - Derleme çıktısı `dist/release.json` dosyasını içerir: `{ "releaseId": <n>, "builtAt": "<ISO>" }`.

- [ ] **Step 1: Başarısız testleri yaz.**

```js
// release-content.test.js
test('toNewsRecords maps tr and en with cover', ...); // image '/assets/news/x-1a2b3c4d.webp', languages ['tr','en'], en.versionId
test('validateSnapshot rejects bad slug, missing tr and foreign cover path', ...);
test('loadReleasedNews refuses when site-config news is also filled', ...);
// scripts/fetch-release.test.js (betik alt süreç olarak çalıştırılır; sahte sunucu node:http ile 127.0.0.1'de açılır)
test('fails production build when snapshot cannot be read', ...); // VERCEL_ENV=production, SUPABASE_URL=http://127.0.0.1:<kapalı port> → exit 1, .release/news.json yazılmaz
test('fails when snapshot is invalid', ...);
test('writes empty release locally without supabase env', ...);
// content-pages.test.js / site-integrity.test.js (siteConfig.news fikstür kayıtlarıyla geçici doldurulur)
test('tr-only article has no english page, alternate or sitemap link', () => {
  // pages: '/gunluk/sadece-tr/' var, '/en/journal/sadece-tr/' yok
  // TR sayfa HTML: hreflang="en" yok; dil düğmesi href="/en/journal/"
  // generateSitemapXml: sadece-tr için hreflang="en" yok
  // EN liste ve EN ana sayfa kartları 'sadece-tr' içermez
});
test('article page carries the content version marker', ...); // <meta name="af-content-version" content="v-tr-1">
test('english article page carries the english version marker', ...);
test('news section is labelled Haberler and News but keeps journal urls', ...); // breadcrumb 'Haberler', EN 'News', href '/gunluk/', '/en/journal/'
```

- [ ] **Step 2: Çalıştır.** `npm test` FAIL.
- [ ] **Step 3: Uygula.**
  - `vite.config.js`: `site-config.js` statik import edilir. `const released = loadReleasedNews(); siteConfig.news = released.news;` satırı **`site-pages.js` import edilmeden önce** çalışmalıdır. Bu nedenle `site-pages.js` ve `seo-utils.js` artık `const { pages, renderPage } = await import('./site-pages.js')` ile dinamik yüklenir. `content-pages.js` modül yüklenirken `contentRoutes` hesapladığı için sıra önemlidir. `generateBundle` içinde `release.json` yayımlanır.
  - `content-pages.js`: `buildContentRoutes` haber döngüsünde `lang === 'en' && !availableIn(entry, 'en')` olan kaydı atlar. `news()` listesi ve ana sayfa haber kartları (`site-pages.js`) aynı filtreyi kullanır. Etiketler şöyle değişir: `Takım Günlüğü` → `Haberler`, `Team journal` → `News`, `Takım Günlüğü’ne dön` → `Haberlere dön`, `Back to the journal` → `Back to news`. Rota meta açıklamaları "haberler" diliyle güncellenir. Menüdeki `Gündem` grubu korunur.
  - `site-pages.js`: `hreflang` alternatifleri ve dil düğmesi `alternateLangs` alanına uyar. Karşı dil yoksa düğme karşı dilin haber listesine (`/en/journal/` veya `/gunluk/`) gider. `seo-utils.js` `generateSitemapXml` yalnız `alternateLangs` içindeki diller için `xhtml:link` yazar.
  - `ICERIK.md`: "Haberler" bölümü şunu anlatır: haberler panelden yönetilir, `site-config.js` `news` dizisi boş kalır, yerel deneme `RELEASE_FIXTURE=sample npm run build` ile yapılır.
  - Fikstür (`release.sample.json`): üç makale bulunur. `iki-dilli` TR ve EN içerir ve kapaklıdır. `sadece-tr` yalnız TR içerir. `teknik-not` kapaksızdır. Görseller için `public/assets/news/` altına yazılacak küçük örnek WebP fikstürü `scripts/fixtures/news/` altından kopyalanır.
- [ ] **Step 4: Doğrula.** `npm test` PASS. `RELEASE_FIXTURE=sample npm run build && npm run check:build` → başarılı. `dist/gunluk/sadece-tr/index.html` var, `dist/en/journal/sadece-tr/` yok. `dist/release.json` içinde `releaseId` var. Fikstürsüz `npm run build` çıktısında haber listesi boş durum metnini gösterir ve mevcut sayfalar değişmez.
- [ ] **Step 5: Commit** `feat: haberler panel yayın paketinden derlenir; dil bazlı yayın ve sürüm işareti`

---

### Task 9: Yayın API'si, kuyruk ilerletme ve canlı doğrulama

**Files:**
- Create: `server/lib/verify-live.js`, `server/lib/release-runner.js`, `server/lib/public-media.js`, `server/panel/publish.js`, `server/panel/publish-status.js`
- Test: `server/lib/verify-live.test.js`, `server/lib/release-runner.test.js`, `server/panel/publish.integration.test.js`

**Interfaces:**
- Consumes: `requireMember` (Görev 3), `app.start_next_release()` ve snapshot biçimi (Görev 5), `af-content-version` işareti ve `release.json` (Görev 8).
- Produces:
  - `checksForRequests(requests: Array<{ kind, lang, slug, versionId? }>) -> Check[]`. `Check = { path: string, expect: 'version', versionId: string } | { path: string, expect: 'absent' }`. Kurallar: `publish tr` → `/gunluk/<slug>/` sürüm. `publish en` → `/en/journal/<slug>/` sürüm. `withdraw en` → `/en/journal/<slug>/` absent. `withdraw tr` → iki adres de absent.
  - `verifyRelease({ siteUrl, releaseId, checks, fetchImpl = fetch }) -> Promise<{ state: 'pending'|'live'|'failed', problems: string[] }>`. Önce `GET ${siteUrl}/release.json?r=<releaseId>` (`cache: 'no-store'`) yapılır. Canlı `releaseId` beklenenden küçükse sonuç `pending` olur. Eşit ya da büyükse her kontrol çalıştırılır: `version` için 200 yanıt ve HTML'de `content="<versionId>"` gerekir; `absent` için 404 gerekir. Herhangi biri tutmazsa sonuç `failed` olur ve `problems` dolar. Aynı anda tek paket derlendiği için canlı `releaseId` beklenenden büyük olamaz. Büyük görülürse sonuç `failed` olur ve sorun `unexpected_release` olarak yazılır.
  - `releaseTimedOut(release, now: Date, limitMs = 900000) -> boolean`.
  - `ensurePublicCovers(admin, versionIds: string[]) -> Promise<void>`: kapağı olan ve `public_path` alanı boş olan görseller `media-private` kovasından indirilir, `media-public/news/<assetId>-<sha256 ilk 8>.webp` yoluna yüklenir ve `public_path` yazılır.
  - `cleanupPublicMedia(admin) -> Promise<number>`: `desired_live` içindeki sürümlerin hiçbirinde kullanılmayan `public_path` dosyalarını siler, alanı `null` yapar ve silinen sayıyı döndürür.
  - `advanceQueue(admin, env) -> Promise<{ releaseId: number } | null>`: kuyruktaki isteklerin sürümleri için `ensurePublicCovers` çağrılır, ardından `rpc('start_next_release')`. Paket dönerse deploy hook'a `POST` atılır. Hook başarılıysa `triggered_at = now()` yazılır. Başarısızsa paket ve istekler `failed` olur, hata `deploy_hook_failed`.
  - `checkInFlight(admin, env, now) -> Promise<void>`: `building` paket yoksa ya da `last_checked_at` 10 saniyeden yeniyse hiçbir şey yapmaz. Aksi halde `verifyRelease` çağrılır. `live` sonucunda paket ve istekler `live` olur, `verified_at` yazılır, `cleanupPublicMedia` ve ardından `advanceQueue` çağrılır. `failed` sonucunda ya da `releaseTimedOut` durumunda paket ve istekler `failed` olur ve `error` yazılır. Ardından `desired_live` son `live` paketin içeriğine geri döndürülür ve `advanceQueue` çağrılır.
  - `POST /api/panel/publish` (publisher) gövdesi `{ idempotencyKey: uuid, kind: 'publish'|'withdraw', articleId, lang: 'tr'|'en', versionId?: uuid }` → `202 { requestId, status }`. Aynı `idempotencyKey` gelirse var olan istek döner, ikinci istek açılmaz. `publish` için sürüm `approved` olmalı ve aynı makale ile dile ait olmalı, aksi halde `400 version_not_approved`. Ardından `advanceQueue` çağrılır. `audit_log` eylemleri: `publish.request` ve `withdraw.request`.
  - `GET /api/panel/publish-status?ids=1,2` (author veya publisher) → önce `checkInFlight` çağrılır, sonra `{ requests: [{ id, status, error, liveUrl }] }` döner. `liveUrl` yalnız `live` durumundaki `publish` isteklerinde doludur: `${publicSiteUrl}/gunluk/<slug>/` veya `${publicSiteUrl}/en/journal/<slug>/`.
  - Hata mesajları (Türkçe, UI bunları gösterir): `deploy_hook_failed` → `Derleme başlatılamadı.`; zaman aşımı → `Derleme 15 dakikada canlıya çıkmadı.`; doğrulama → `Canlı sayfada beklenen sürüm görünmedi: <yol>`.

- [ ] **Step 1: Başarısız testleri yaz.**

```js
test('checksForRequests: withdraw tr removes both languages', () => {
  const checks = checksForRequests([{ kind: 'withdraw', lang: 'tr', slug: 'x' }]);
  assert.deepEqual(checks, [{ path: '/gunluk/x/', expect: 'absent' }, { path: '/en/journal/x/', expect: 'absent' }]);
});
test('verifyRelease is pending while the old release is live', ...);   // release.json {releaseId: 4}, beklenen 5 → pending
test('verifyRelease is live when marker matches', ...);               // 5, sayfa content="v1" → live
test('verifyRelease fails when page shows another version', ...);     // 5, content="v0" → failed, problems[0] yolu içerir
test('verifyRelease fails when withdrawn page still answers 200', ...);
test('releaseTimedOut after 15 minutes from triggered_at', ...);
// publish.integration.test.js (yerel Supabase + 127.0.0.1'de sahte deploy hook + sahte canlı site)
test('double tap with same idempotency key creates one request and one release', ...);
test('second request waits and goes live in the next release', ...);
test('failed build keeps previous live release and allows retry with a new key', ...);
test('non-publisher gets 403', ...);
```

- [ ] **Step 2: Çalıştır.** FAIL.
- [ ] **Step 3: Uygula.** API bütün yazmalar için `adminClient()` kullanır. İstek sahibinin yetkisi önce `requireMember(request, { grant: 'publisher' })` ile doğrulanır (§13). Sahte canlı site testi için `PUBLIC_SITE_URL` sahte sunucuya yönlendirilir.
- [ ] **Step 4: Doğrula.** `npm test` PASS. `node --test server/panel/publish.integration.test.js` PASS.
- [ ] **Step 5: Commit** `feat(panel): tekil yayın istekleri, sıralı derleme ve canlı sürüm doğrulaması`

---

### Task 10: Yayın masası ekranı

**Files:**
- Create: `panel/src/screens/news-desk.js`
- Create: `supabase/migrations/20261208000300_audit_publisher.sql`
- Modify: `panel/src/screens/news-editor.js` (yayın düğmeleri), `panel/src/screens/home.js` (publisher için Bugün'de "İnceleme bekleyen N haber" kartı), `panel/src/lib/article-state.js`
- Test: `panel/src/lib/article-state.test.js`, `e2e/news-lifecycle.spec.js`

**Interfaces:**
- Consumes: Görev 9 uç noktaları, Görev 7 `languageState`.
- Produces: `publishButtonState(request: { status, error, liveUrl } | null) -> { label: string, disabled: boolean, href?: string }`. Durum eşlemesi: `null` → `Yayımla`. `queued` ve `building` → `Yayımlanıyor…` (devre dışı). `live` → `Yayında · Haberi aç` (`href = liveUrl`). `failed` → `Yayınlanamadı · Tekrar dene`.

- [ ] **Step 1: Başarısız testleri yaz.** `publishButtonState` için dört durumun tam etiketleri yazılır.
- [ ] **Step 2: Çalıştır.** FAIL.
- [ ] **Step 3: Uygula.**
  - Yayın masası (`/panel/yayin/`) üç kuyruk gösterir (§18): `İnceleme bekliyor` (`in_review` sürümler), `Eksik kontroller` (TR yayında ama EN yok; kapak var ama görünürlüğü `approved_external` değil; alternatif metin eksik), `Son yayınlar` (son 10 istek, durumuyla). Her satır ilgili editöre ve varsa canlı sayfaya bağlanır.
  - `Yayımla` düğmesine basılınca bir onay penceresi açılır. Pencere açılırken `crypto.randomUUID()` ile `idempotencyKey` üretilir. Pencere içinde tekrar basmak aynı anahtarı kullanır. Ardından `publish-status` sorgusu 10 saniyede bir yapılır ve `live` ya da `failed` gelince durur. Sayfa yeniden açılırsa son istek `publish_requests` tablosundan okunur ve sorgu kaldığı yerden sürer.
  - `Yayından kaldır` onay metinleri: TR için `Türkçe ve İngilizce sayfa birlikte kalkar.`, EN için `Yalnız İngilizce sayfa kalkar.`
  - TR'si yayında olmayan haberin EN sekmesinde `Yayımla` devre dışıdır ve şu metni gösterir: `Önce Türkçe sürüm yayımlanmalı.`
  - Sürüm geçmişi: her dil için sürüm numarası, durum, onaylayan ve tarih listelenir. `audit_log`'dan yayın ve kaldırma kayıtları da gösterilir. `20261208000300_audit_publisher.sql` göçü `audit_log` select politikasını bu satırlar için publisher'a da açar: `target_type = 'article' and app.has_grant('publisher')`.
- [ ] **Step 4: Playwright testini yaz** (`e2e/news-lifecycle.spec.js`, sahte deploy hook ve `vite preview` ile). Akış: yazar TR taslağı açar ve doldurur → `İncelemeye gönder` → yayın sorumlusu `Düzeltme iste` → yazar düzeltir → `Onayla` → `Yayımla` düğmesine iki kez hızlı basılır → istek sayısı 1 → `Yayımlanıyor…` → sahte hook `RELEASE_FIXTURE` olmadan paketle derleme yapar → `Yayında · Haberi aç` → EN eklenir ve yayımlanır → TR yayından kaldırılır → iki adres de 404 döner. Sahte hook `npm run build && vite preview` komutunu yerel Supabase'e bağlı çalıştıran bir test yardımcısıdır (`e2e/helpers.js` `fakeDeployHook()`).
- [ ] **Step 5: Doğrula.** `npm test` ve `npm run test:e2e -- news-lifecycle` PASS.
- [ ] **Step 6: Commit** `feat(panel): yayın masası, gerçek yayın durumu ve geri çekme`

---

### Task 11: Vercel yönlendirmeleri, başlıklar ve dağıtım denetimi

**Files:**
- Modify: `vercel.json`, `scripts/check-deploy.mjs`, `site-integrity.test.js` (vercel.json kuralları testi)

**Interfaces:**
- Consumes: panel ve API yolları, Görev 0'daki iki Supabase proje adresi.

- [ ] **Step 1: Başarısız testleri yaz** (`site-integrity.test.js`, `vercel.json` dosyasını okuyarak):
  - `slash redirect rule skips api`: sondaki eğik çizgi kuralı `src` alanı `/api/panel/publish` ile eşleşmemeli, `/takim` ile eşleşmeli.
  - `panel falls back to the app after filesystem`: `handle: filesystem` satırından sonra ve 404 kurallarından önce `{"src": "/panel/(.*)", "dest": "/panel/index.html"}` bulunmalı.
  - `panel csp allows only the two supabase projects`: panel CSP'sinin `connect-src` ve `img-src` değerleri yalnız `'self'` ile iki `https://<ref>.supabase.co` adresini içermeli. Genel CSP değişmemeli.
  - `panel and api are noindex and no-store`.
- [ ] **Step 2: `check:deploy` maddelerini ekle:**
  - `api is not redirected`: `GET /api/panel/health` isteği 200 dönmeli ve gövde `{"ok":true}` olmalı.
  - `panel deep link serves the app`: `GET /panel/haberler/abc/` isteği 200 dönmeli ve gövde `id="app"` içermeli.
  - `panel has its own csp`: `/panel/` CSP'si `connect-src` içinde `supabase.co` içermeli; `/` CSP'si `supabase` içermemeli.
  - `panel is noindex`: `x-robots-tag` `noindex` içermeli.
  - `release.json is not cached`: `cache-control` `no-store` olmalı.
- [ ] **Step 3: Çalıştır.** `npm test` FAIL.
- [ ] **Step 4: `vercel.json` dosyasını güncelle.** Değişiklikler hem `headers` dizisinde hem `routes` dizisinde birebir yapılır (dosya ikisini de taşıyor).
  - Sondaki eğik çizgi kuralı: `"src": "^/(?!api/)((?:[^/.]+/)*[^/.]+)$"`.
  - Genel başlık kuralından sonra `/panel/(.*)` için `continue: true` ile şu başlıklar eklenir: `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data: blob: https://<prod>.supabase.co https://<staging>.supabase.co; connect-src 'self' https://<prod>.supabase.co https://<staging>.supabase.co; frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'; form-action 'self'`, `X-Frame-Options: SAMEORIGIN`, `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store`.
  - `/api/(.*)` için: `X-Robots-Tag: noindex`, `Cache-Control: no-store`.
  - `/release.json` için: `Cache-Control: no-store`.
  - `handle: filesystem` satırından sonra panel SPA geri dönüşü eklenir.
- [ ] **Step 5: Doğrula.** `npm test` PASS. PR önizleme dağıtımında `npm run check:deploy -- <önizleme-adresi>` tüm maddeleri `ok` gösterir. Başlık kurallarının birleşmesi Vercel'de beklenenden farklı çıkarsa (genel CSP panel CSP'sini ezerse) genel kural `src: "^/(?!panel/).*"` ile panelden ayrılır ve test yeniden çalıştırılır.
- [ ] **Step 6: Commit** `feat(hosting): panel ve API için yönlendirme, CSP ve dağıtım denetimleri`

---

### Task 12: Kabul provası, işletim belgesi ve ilk gerçek yayın

**Files:**
- Create: `docs/panel/isletim.md`, `e2e/privacy.spec.js`, `scripts/backup.mjs`
- Modify: `.github/workflows/panel.yml` (e2e işi), `README.md`

**Interfaces:**
- Consumes: Görev 1–11.
- Produces: `npm run backup` → `supabase db dump --data-only` ve `media-private` kovasındaki dosyaların listesi + indirilmesi → tek `tar` dosyası → `age -r <mentor açık anahtarı>` ile şifreleme → `./.backup/af12414-<tarih>.tar.age`. `.backup/` gitignore'a eklenir.

- [ ] **Step 1: `e2e/privacy.spec.js` testini yaz.**
  - `anon sees no panel data`: oturumsuz bir istemci `articles`, `members` ve `media_assets` tablolarında 0 satır görür. `media-private` imzasız URL'si 400 veya 403 döner.
  - `other subteam member sees no news drafts`: üye hesabı `/panel/haberler/` adresine gidince menüde Haberler yoktur ve doğrudan sorgu 0 satır döner.
  - `build output has no draft or member data`: seed verisiyle derleme yapılır, `dist/` içinde `DRAFT_MARKER_DO_NOT_SHIP` ve `@example.test` dizeleri bulunmaz.
- [ ] **Step 2: Çalıştır ve geçir.** `npm run test:e2e` PASS. CI e2e işi `supabase start`, `npm run build`, `vite preview` ve `playwright test` adımlarıyla çalışır.
- [ ] **Step 3: `docs/panel/isletim.md` yaz.** Başlıklar: haftalık yedek ve yarışma haftası günlük yedek (§14); aylık geri yükleme provası (staging'e bir haber ve bir özel dosya geri yüklenir, izinleri kontrol edilir); acil kaldırma (panel çalışmıyorsa Vercel'de son iyi dağıtıma "Promote" veya Supabase SQL ile `withdraw` isteği açıp deploy hook'u elle tetiklemek); başarısız yayın (hata metni, `Tekrar dene`, Vercel build logu); hesap devri (iki admin kuralı, mezun olan kişinin yetkilerinin devri); gizli değerlerin yenilenmesi (secret key ve deploy hook sızarsa).
- [ ] **Step 4: Staging'de §17 provasını yap.** Gözlemci süreyi ve takılan adımları not eder. Yazılımı geliştirmeyen bir öğrenci akışı telefondan tamamlar.
  - Üye girişi: davetin süresi dolar, yeni davet gönderilir, üye iki alt ekibe eklenir, sonra kapatılır. Yalnız etkin üyelikte veri açılır.
  - Haber yaşam döngüsü: ilk kez kullanan editör hazır metin ve görselle TR taslağı 5 dakika içinde hazırlar. Onaydan sonra çıkan URL doğru sürümü gösterir.
  - Hata ve kurtarma: deploy hook adresi geçici olarak bozulur, `Yayınlanamadı` görünür ve eski haber canlı kalır. Adres düzeltilir, `Tekrar dene` çalışır. Yedekten bir dosya geri yüklenir.
  - Regresyon: `npm test`, `npm run build`, `npm run check:build`, `npm run check:deploy -- <adres>`.
- [ ] **Step 5: Üretimde ilk gerçek yayın.** İçerik sorumlusu gerçek bir haberi (onaylı görsel ile) telefondan yayımlar ve `Yayında · Haberi aç` ile canlı sayfayı açar. Bir deneme haberi yayımlanır ve geri çekilir. Sonuç ve süreler `docs/panel/isletim.md` sonundaki "Prova kayıtları" tablosuna yazılır.
- [ ] **Step 6: Commit** `docs(panel): işletim belgesi, gizlilik e2e testleri ve kabul provası`

---

## Self-review notları

- **Kapsam (§16 P0·01–04):** P0·01 → Görev 0, 2, 3, 4. P0·02 → Görev 2, 5, 6. P0·03 → Görev 6, 7. P0·04 → Görev 5, 8, 9, 10, 11. §17 senaryoları → Görev 12. §6'daki "fotoğrafın nerede kullanıldığı" → Görev 6 `media_usage`. §14'teki yedek → Görev 12.
- **Bilinçli olarak Plan 01 dışında bırakılanlar:** bildirim gelen kutusu (Plan 02), haftalık nottan taslak (Plan 03), zamanlı yayın ve sosyal medya özeti (§6, ikinci aşama).
- **Tür tutarlılığı:** Snapshot alan adları (`releaseId`, `articles[].tr.versionId`, `cover.publicPath`) Görev 5, 8 ve 9'da aynıdır. `GrantKind` değerleri Görev 2 enum'u ile `menuFor` testinde aynıdır.
