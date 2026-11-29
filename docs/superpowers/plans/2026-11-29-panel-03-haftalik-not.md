# Panel 03 — Haftalık Not ve Nottan Haber Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Her alt ekip cuma günü kısa bir not girer. Proje yönetimi eksik notları ve bekleyen işleri görür. Editör seçtiği notların **dışarıya uygun kısmından** tek dokunuşla haber taslağı başlatır.

**Architecture:** Haftalık not, iç kısım (`done`, `next`, `needs_help`) ve liderin yazdığı dış metin (`public_excerpt`) olarak iki ayrı alanda tutulur. Taslak üretimi `public.create_article_from_notes()` SQL fonksiyonuyla yapılır. Fonksiyon yalnız `public_excerpt` alanını ve dış yayına onaylı görseli kopyalar. Oluşan taslak Plan 01'in normal onay ve yayın akışına girer.

**Tech Stack:** Plan 01 ile aynı.

**Spec:** `docs/panel/takim-paneli-plani.md` §5 (Haftalık not, Cuma kapanışı), §6 (Taslak adımı), §16 P1·07. Önkoşul: Plan 01 ve Plan 02.

## Global Constraints

- Plan 01 ve 02'nin Global Constraints maddeleri geçerlidir.
- Hafta pazartesi başlar ve İstanbul tarihine göre hesaplanır. `week_start` her zaman pazartesidir.
- Her ekibin her hafta için tek notu olur.
- Dışarı yalnız `public_excerpt` alanı ile `visibility = 'approved_external'` görseli çıkabilir.

## Review Focus

1. **İç notun sızması:** `needs_help` alanındaki tedarik gecikmesi ya da bir kişinin iletişim bilgisi haber taslağına geçmemeli (§16 P1·07). → Görev 1 pgTAP `draft from notes copies only public excerpts`.
2. **Onaysız fotoğraf:** Nota eklenmiş `team` görünürlüklü bir fotoğraf haber kapağı olmamalı. → Görev 1 pgTAP `team-only note image is not used as cover`.
3. **Pazar gecesi girilen not:** Pazar 23.30'da (İstanbul) girilen not o haftaya yazılmalı, UTC'deki pazartesiye kaymamalı. → Görev 2 `weekStart for Sunday 23:30 Istanbul is the previous Monday`.
4. **Dış metni boş notlar:** Seçilen notlardan biri boş `public_excerpt` içeriyorsa taslağa boş paragraf girmemeli. Editör hangi ekibin dış metni olmadığını görmeli. → Görev 1 pgTAP `notes without excerpt are skipped and reported`.
5. **Aynı notun iki habere girmesi:** Bir not iki taslakta kullanılırsa editör bunu görmeli. Bu engellenmez ama uyarı verilir. → Görev 3 `note already used in a draft shows a warning`.

---

### Task 1: Haftalık not şeması ve taslak fonksiyonu

**Files:**
- Create: `supabase/migrations/20270111000100_weekly_notes.sql`, `supabase/tests/weekly_notes.test.sql`

**Interfaces:**
- Consumes: `subteams`, `app.can_manage_subteam()` (Plan 02), `articles`, `article_versions`, `media_assets` (Plan 01).
- Produces:
  - `public.weekly_notes(id uuid pk, subteam text references subteams not null, week_start date not null check (extract(isodow from week_start) = 1), done text not null default '', next text not null default '', needs_help text not null default '', public_excerpt text not null default '', image_asset_id uuid references media_assets, author_id uuid references members, updated_at timestamptz default now(), unique(subteam, week_start))`
  - `public.note_usages(note_id uuid references weekly_notes, article_id uuid references articles, created_at timestamptz default now(), primary key(note_id, article_id))`
  - RLS: select tüm etkin üyelere açık. Insert ve update yalnız `app.in_subteam(subteam)` olan kişiye açık. `public_excerpt` alanını yalnız `app.can_manage_subteam(subteam)` olan kişi değiştirebilir. Bu kural `app.note_excerpt_guard()` tetikleyicisiyle uygulanır.
  - `public.create_article_from_notes(p_note_ids uuid[], p_title text, p_slug text) returns jsonb` (security invoker; çağıran `author` veya `publisher` olmalı). Dönüş `{ articleId, versionId, skipped: [{ noteId, subteam, reason: 'no_excerpt' }] }`. Yeni makalenin kategorisi `Takımdan` olur. TR taslağın paragrafları seçilen notlardan şöyle üretilir: her not için bir paragraf `"<Ekip adı>: <public_excerpt>"`, sıra `subteams.sort` sırasıyla. Özet ilk paragrafın ilk 160 karakteridir. Tarih bugünün İstanbul tarihidir. Kapak, `approved_external` görseli olan ilk notun görselidir. Her kullanılan not `note_usages` tablosuna yazılır.

- [ ] **Step 1: Başarısız pgTAP testlerini yaz.**
  - `member writes own subteam note only`
  - `only lead edits public excerpt` → `field_not_allowed`
  - `week_start must be a Monday`
  - `draft from notes copies only public excerpts`: `needs_help` alanına `INTERNAL_MARKER` yazılır. Oluşan sürümün `paragraphs`, `summary` ve `title` alanlarında bu dize bulunmaz.
  - `team-only note image is not used as cover`
  - `notes without excerpt are skipped and reported`
  - `plain member cannot create article from notes`
- [ ] **Step 2: Çalıştır.** `npx supabase test db` FAIL.
- [ ] **Step 3: Göçü yaz.**
- [ ] **Step 4: Doğrula.** PASS.
- [ ] **Step 5: Commit** `feat(panel): haftalık notlar ve nottan haber taslağı fonksiyonu`

---

### Task 2: Not formu ve cuma kapanışı ekranı

**Files:**
- Create: `panel/src/lib/weeks.js`, `panel/src/lib/weeks.test.js`, `panel/src/screens/weekly-note.js`, `panel/src/screens/friday-close.js`
- Modify: `panel/src/lib/nav.js` ve testi (herkes için `Haftalık not /panel/haftalik/`; pm için `Cuma kapanışı /panel/cuma/`), `panel/src/lib/today.js` (lider için cuma günü `Bu haftanın notu eksik` kartı)

**Interfaces:**
- Produces:
  - `weekStart(now: Date) -> 'YYYY-MM-DD'` (İstanbul tarihine göre o haftanın pazartesisi)
  - `missingNotes(subteams: string[], notes: Note[], week: string) -> string[]`
  - `isFriday(now: Date) -> boolean` (İstanbul)

- [ ] **Step 1: Başarısız testleri yaz.**

```js
test('weekStart for Sunday 23:30 Istanbul is the previous Monday', () => {
  assert.equal(weekStart(new Date('2027-01-17T20:30:00Z')), '2027-01-11');
});
test('weekStart for Monday 00:10 Istanbul is that Monday', () => {
  assert.equal(weekStart(new Date('2027-01-17T21:10:00Z')), '2027-01-18');
});
test('missingNotes lists subteams without a note this week', ...);
```

- [ ] **Step 2: Çalıştır.** FAIL.
- [ ] **Step 3: Uygula.**
  - Not formu: `Bu hafta ne yaptık?`, `Sonraki adım`, `Başka ekipten ne bekliyoruz?` (iç alanlar; formda `Takım içinde kalır` etiketi taşır), isteğe bağlı görsel (Plan 01 `prepareImage`, görünürlüğü `team` olarak yüklenir). Lider için bir alan daha görünür: `Dışarıda paylaşılabilecek kısa metin`, altında `Haberde bu metin kullanılabilir. İsim, iletişim bilgisi ve iç sorunlar yazmayın.` uyarısı. Otomatik kayıt Plan 01 `createAutosave` ile yapılır.
  - Cuma kapanışı (pm): bu haftanın eksik notları, Plan 02'den `Başka ekibi durduran işler` özeti ve aynı sorunu kaydetmiş iki görevi birleştirme. Birleştirme için `public.merge_tasks(keep uuid, drop uuid)` (pm) yazılır. Fonksiyon bağımlılıkları ve yardımcıları `keep` görevine taşır, `drop` görevini `done` yapar, `evidence_url` alanına `merged:<keep>` yazar ve bildirim gönderir. Bu fonksiyon ve pgTAP testi `merged task moves dependencies and closes the duplicate` bu görevin göçüne eklenir.
- [ ] **Step 4: Doğrula.** `npm test` ve `npx supabase test db` PASS.
- [ ] **Step 5: Commit** `feat(panel): haftalık not formu ve cuma kapanışı`

---

### Task 3: Editörde "Haftalık notlardan başlat"

**Files:**
- Modify: `panel/src/lib/templates.js`, `panel/src/screens/news-list.js` (yeni haber penceresi)
- Create: `panel/src/screens/notes-picker.js`, `panel/src/lib/notes-picker.js`, `panel/src/lib/notes-picker.test.js`

**Interfaces:**
- Consumes: `create_article_from_notes` (Görev 1), `slugify` (Plan 01).
- Produces: `pickerRows(notes, usages, subteams) -> Array<{ noteId, subteam, week, excerpt, hasExcerpt: boolean, usedIn: string[] }>`.

- [ ] **Step 1: Başarısız testleri yaz.** Testler: `note already used in a draft shows a warning` (`usedIn` dolu), `rows without excerpt are disabled` (`hasExcerpt` false).
- [ ] **Step 2: Çalıştır.** FAIL.
- [ ] **Step 3: Uygula.** Yeni haber penceresindeki şablonlara `Haftalık notlardan` seçeneği eklenir. Seçici son dört haftayı listeler ve ekip ile hafta filtreleri sunar. Her satır yalnız dış metni gösterir; iç alanlar hiç yüklenmez. Bunun için sorgu yalnız `id, subteam, week_start, public_excerpt, image_asset_id` sütunlarını seçer. Dış metni olmayan satır devre dışıdır ve `Liderin dış metni yok` yazar. Daha önce kullanılan satırda `Şu haberde kullanıldı: <başlık>` uyarısı görünür. `Taslak oluştur` düğmesi fonksiyonu çağırır ve editörü açar. `skipped` listesi varsa editörün üstünde gösterilir.
- [ ] **Step 4: Doğrula.** `npm test` PASS.
- [ ] **Step 5: Commit** `feat(panel): haftalık notlardan haber taslağı başlatma`

---

### Task 4: İki haftalık kullanım kabulü (11–24 Oca)

- [ ] **Step 1: Kullanımı izle.** Dört ekipten en az üçü iki hafta üst üste not girer.
- [ ] **Step 2: Bir haber yayımla.** Editör bu notlardan en az bir haber taslağı başlatır, Plan 01 akışıyla yayımlar ve yayımlanan metinde iç not ya da onaysız fotoğraf bulunmadığını yayın sorumlusu kontrol eder.
- [ ] **Step 3: Sonucu yaz.** Sonuç `docs/panel/isletim.md` Prova kayıtlarına yazılır. 25 Ocak toplantısı için iki hafta boyunca tekrar eden sorular ve bekleme nedenleri listelenir (yol haritası, Plan 04 seçimi).
- [ ] **Step 4: Commit** `docs(panel): haftalık not kullanım sonuçları`
