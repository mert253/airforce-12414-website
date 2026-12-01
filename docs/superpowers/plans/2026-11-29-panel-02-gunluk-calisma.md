# Panel 02 — Günlük Çalışma Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Üye telefonu açtığında sıradaki toplantısını, kendi işini ve ekibinin güncel kaynağını tek ekranda görsün. Kaptan veya proje yönetimi, hangi işin başka bir ekibi durdurduğunu bir bakışta görsün.

**Architecture:** Plan 01'in kimlik ve RLS katmanının üzerine görev, bağımlılık, toplantı, katılım, duyuru, kaynak ve bildirim tabloları eklenir. Ekranlar Supabase'ten RLS ile doğrudan okur. Hesap işleri saf JS seçicilerinde yapılır ve node:test ile sınanır. Bildirimler veritabanı tetikleyicileriyle panel içi gelen kutusuna yazılır. Bu planda e-posta gönderilmez.

**Tech Stack:** Plan 01 ile aynı.

**Spec:** `docs/panel/takim-paneli-plani.md` §4, §5, §7, §16 P0·05–06, §17 "Telefonda iş". Önkoşul: Plan 01 tamamlanmış olmalı (Görev 12 provası geçmiş).

## Global Constraints

- Plan 01'in Global Constraints maddeleri geçerlidir.
- Görev durumları birebir şunlardır: `open` → `Açık`, `in_progress` → `Çalışılıyor`, `waiting` → `Bekliyor`, `review` → `Kontrolde`, `done` → `Tamam`.
- Katılım yanıtları: `yes` → `Katılacağım`, `no` → `Katılamayacağım`, `maybe` → `Belirsiz`.
- Her görevin tek sorumlusu vardır (`owner_id not null`).
- Geciken iş renkle birlikte `Gecikti` yazısıyla da gösterilir.
- Üye başkalarının ayrıntılı katılım kaydını göremez (§7).

## Review Focus

1. **Gece yarısı ve saat dilimi:** İstanbul'da 23.30'da biten bir toplantı UTC'de ertesi güne düşebilir. "Bugün" ve "Gecikti" hesabı İstanbul tarihine göre yapılmalı. → Görev 3 `due today in Istanbul is not overdue at 23:59 local`.
2. **Bağımlılık döngüsü:** A işi B'yi, B işi A'yı beklerse iki iş de sonsuza kadar "Bekliyor" görünür. Döngü oluşturan bağımlılık hem arayüzde hem veritabanında reddedilmeli. → Görev 1 pgTAP `dependency cycle is rejected`, Görev 4 `wouldCreateCycle`.
3. **İptal edilen ya da saati değişen toplantı:** Üye eski saati görmemeli, eski "Katılacağım" yanıtı yeni saate taşınmamalı. → Görev 1 pgTAP `time change clears rsvps and notifies invitees`.
4. **Kapatılan üyenin açık işleri:** Sorumlusu kapatılan iş sahipsiz kalmamalı. Proje yönetimi ekranında `Devredilmeli` diye görünmeli. → Görev 7 `tasks of inactive owners are listed for handover`.
5. **Süresi biten duyuru:** Bitiş tarihi geçen duyuru ana ekrandan kalkmalı. Kritik duyurunun okundu onayı yalnız kritik olanlarda istenmeli. → Görev 3 `activeAnnouncements drops expired and pins critical first`.

---

## Dosya yapısı

```
supabase/migrations/20261228000100_daily_work.sql
supabase/migrations/20261228000200_notifications.sql
supabase/tests/daily_work.test.sql, notifications.test.sql
panel/src/lib/today.js, tasks.js, meetings.js
panel/src/screens/home.js (Bugün; Plan 01'deki sürüm değişir)
panel/src/screens/my-work.js, task-form.js, task-detail.js
panel/src/screens/calendar.js, meeting-form.js, meeting-detail.js
panel/src/screens/announcements.js, resources.js, inbox.js, blockers.js
e2e/daily-work.spec.js
```

---

### Task 1: Görev, toplantı, duyuru ve kaynak şeması

**Files:**
- Create: `supabase/migrations/20261228000100_daily_work.sql`, `supabase/tests/daily_work.test.sql`
- Modify: `supabase/seed.sql`

**Interfaces:**
- Consumes: `members`, `subteams`, `app.is_active_member()`, `app.has_grant()`, `app.in_subteam()`, `app.leads_subteam()` (Plan 01 Görev 2).
- Produces (SQL):
  - `public.tasks(id uuid pk, title text not null, subteam text references subteams not null, owner_id uuid references members not null, due_date date, done_criteria text not null, status text not null default 'open' check (status in ('open','in_progress','waiting','review','done')), waiting_on_subteam text references subteams, evidence_url text, created_by uuid references members, created_at timestamptz default now(), updated_at timestamptz default now(), done_at timestamptz)`. Kural: `status = 'waiting'` ise `waiting_on_subteam` veya en az bir açık bağımlılık bulunmalı.
  - `public.task_helpers(task_id uuid references tasks on delete cascade, member_id uuid references members, primary key(task_id, member_id))`
  - `public.task_dependencies(task_id uuid references tasks on delete cascade, depends_on uuid references tasks on delete cascade, primary key(task_id, depends_on), check (task_id <> depends_on))`. Tetikleyici `app.reject_dependency_cycle()` döngü varsa `dependency_cycle` hatası verir. Kontrol özyinelemeli CTE ile yapılır.
  - `public.meetings(id uuid pk, title text not null, starts_at timestamptz not null, ends_at timestamptz not null check (ends_at > starts_at), location text not null, subteams text[] not null default '{}', agenda text default '', created_by uuid references members, cancelled_at timestamptz, cancel_reason text, updated_at timestamptz default now())`. Boş `subteams` tüm takım anlamına gelir.
  - `public.meeting_rsvps(meeting_id uuid references meetings on delete cascade, member_id uuid references members, response text check (response in ('yes','no','maybe')), updated_at timestamptz default now(), primary key(meeting_id, member_id))`
  - `public.meeting_attendance(meeting_id uuid references meetings on delete cascade, member_id uuid references members, attended boolean not null, marked_by uuid references members, marked_at timestamptz default now(), primary key(meeting_id, member_id))`
  - `public.decisions(id uuid pk, meeting_id uuid references meetings, decision text not null, rationale text, owner_id uuid references members, revisit_when text, task_id uuid references tasks, created_at timestamptz default now())`
  - `public.announcements(id uuid pk, body text not null, subteams text[] not null default '{}', importance text not null default 'normal' check (importance in ('normal','critical')), pinned boolean default false, starts_at timestamptz default now(), ends_at timestamptz not null, created_by uuid references members)`
  - `public.announcement_acks(announcement_id uuid references announcements on delete cascade, member_id uuid references members, acked_at timestamptz default now(), primary key(announcement_id, member_id))`
  - `public.resources(id uuid pk, title text not null, url text not null check (url ~ '^https://'), subteam text references subteams, owner_id uuid references members not null, season int not null, pinned boolean default false, last_checked_at date not null default current_date, kind text check (kind in ('cad','code','doc','schema','other')))`
  - `app.is_invited(m public.meetings) returns boolean`: `cardinality(m.subteams) = 0` veya çağıran kişi `m.subteams` içindeki bir ekipte.
  - `app.can_manage_subteam(s text) returns boolean`: `leads_subteam(s) or has_grant('pm') or has_grant('admin')`.
  - Tetikleyici `app.meeting_time_changed()`: `starts_at`, `ends_at` veya `location` değişince `meeting_rsvps` silinir. Bildirim Görev 2'de eklenir.
  - Görünüm `public.cross_team_waiting` (`security_invoker = true`): `(task_id, title, subteam, owner_id, due_date, blocked_subteam, blocking_task_id, blocking_title, blocking_subteam, blocking_owner_id, reason: 'dependency'|'waiting_on')`. Kapsadığı işler: tamamlanmamış ve başka bir ekibin tamamlanmamış işine bağımlı olan işler, ayrıca `waiting_on_subteam` alanı kendi ekibinden farklı olan işler.
  - RLS:
    - `tasks`, `task_dependencies`, `task_helpers`: select tüm etkin üyelere açık (ekipler arası bekleyen işin görülmesi için gerekir). Insert ve tüm alanlarda update yalnız `app.can_manage_subteam(subteam)` için. Sorumlu ve yardımcılar yalnız `status` ve `evidence_url` alanlarını değiştirebilir. Bu kısıt `app.task_owner_update_guard()` tetikleyicisiyle uygulanır, başka alan değişirse `field_not_allowed` hatası verir.
    - `meetings`: select `is_invited` veya yönetici. Yazma `can_manage_subteam` (her davetli ekip için) veya pm.
    - `meeting_rsvps`: select kendi satırı + `can_manage_subteam` olan ekiplerin satırları + pm. Insert/update yalnız kendi satırı ve davetliyse. İptal edilmiş toplantıya yanıt `meeting_cancelled` hatası verir.
    - `meeting_attendance`: select kendi satırı + yönetici. Yazma yalnız yönetici.
    - `announcements`: select hedef kitle ve `starts_at <= now()`. Yazma `can_manage_subteam` (hedef ekipler) veya pm.
    - `resources`: select etkin üye ve (`subteam is null` veya `in_subteam(subteam)` veya pm). Yazma sahibi veya ekibin yöneticisi.

- [ ] **Step 1: Başarısız pgTAP testlerini yaz.**
  - `member reads all tasks but cannot create`
  - `lead creates task in own subteam only` (mekanik lideri `elektrik` işi açamaz)
  - `owner can change status and evidence but not due date` → `field_not_allowed`
  - `dependency cycle is rejected` (A→B, B→C, C→A)
  - `waiting needs a reason`
  - `cross_team_waiting lists electrical task blocked by open mechanical task and drops it when mechanical is done`
  - `uninvited member cannot see subteam meeting`
  - `member answers own rsvp only; cancelled meeting refuses rsvp`
  - `time change clears rsvps`
  - `member sees own attendance only; lead marks attendance of own subteam`
  - `future announcement is hidden until starts_at` (bitiş tarihine göre süzme ekranda yapılır, Görev 3)
  - `private subteam resource hidden from other subteam`
- [ ] **Step 2: Çalıştır.** `npx supabase test db` FAIL.
- [ ] **Step 3: Göçü yaz.** Seed verisine dört ekipte birer açık görev eklenir. Mekanik işi elektrik işini bloklar. Bir de gelecek çarşamba 16.30'da (`Europe/Istanbul`) robotik atölyesinde toplantı eklenir.
- [ ] **Step 4: Doğrula.** `npx supabase db reset && npx supabase test db` PASS.
- [ ] **Step 5: Commit** `feat(panel): görev, bağımlılık, toplantı, duyuru ve kaynak şeması`

---

### Task 2: Bildirim tetikleyicileri ve gelen kutusu

**Files:**
- Create: `supabase/migrations/20261228000200_notifications.sql`, `supabase/tests/notifications.test.sql`, `panel/src/screens/inbox.js`
- Modify: `panel/src/app.js` (üst çubukta okunmamış sayısı)

**Interfaces:**
- Produces:
  - `public.notifications(id bigserial pk, recipient_id uuid references members not null, kind text not null, title text not null, link text not null check (link like '/panel/%'), created_at timestamptz default now(), read_at timestamptz)`. RLS: select ve `read_at` update yalnız `recipient_id = auth.uid()`. Insert yalnız security definer tetikleyicilerle yapılır.
  - Tetikleyiciler ve metinleri (§5):

| Olay | Alıcı | `kind` | `title` |
| --- | --- | --- | --- |
| `tasks.owner_id` değişti | yeni sorumlu | `task.assigned` | `Size bir görev atandı: <başlık>` |
| `tasks.status` → `review` | işi açan kişi | `task.review` | `Kontrol bekliyor: <başlık>` |
| Bağımlı olunan iş `done` oldu | bağımlı işin sorumlusu | `task.unblocked` | `Beklediğiniz iş tamamlandı: <başlık>` |
| `meetings.cancelled_at` dolduruldu | davetliler | `meeting.cancelled` | `Toplantı iptal: <başlık>` |
| `meetings` saat veya yer değişti | davetliler | `meeting.changed` | `Toplantı değişti: <başlık> · <yeni saat>` |
| `article_versions.status` → `changes_requested` | yazar | `article.changes` | `Haberiniz için düzeltme istendi: <başlık>` |
| `article_versions.status` → `in_review` | tüm publisher'lar | `article.review` | `İnceleme bekliyor: <başlık>` |

  - Tetikleyiciler değişikliği yapan kişiye bildirim yazmaz. Saat metni `to_char(starts_at at time zone 'Europe/Istanbul', 'TMDay HH24.MI')` ile üretilir. Göç içinde `lc_time` ayarı yerine gün adları sabit bir Türkçe dizi ile çevrilir (`Pazartesi` … `Pazar`).

- [ ] **Step 1: Başarısız pgTAP testlerini yaz.** Tablodaki her satır için bir test yazılır. Ayrıca: `actor is not notified of own change` ve `member cannot read another member's notifications`.
- [ ] **Step 2: Çalıştır.** FAIL.
- [ ] **Step 3: Uygula.** Gelen kutusu ekranı (`/panel/gelen/`): okunmamışlar üstte, `Tümünü okundu say` düğmesi, her satır `link` adresine gider ve açılınca `read_at` yazılır. Üst çubuktaki zil okunmamış sayısını gösterir ve sayı yazıyla da okunur (`3 okunmamış bildirim`).
- [ ] **Step 4: Doğrula.** `npx supabase test db` PASS.
- [ ] **Step 5: Commit** `feat(panel): panel içi bildirimler`

---

### Task 3: "Bugün" ekranı

**Files:**
- Create: `panel/src/lib/today.js`, `panel/src/lib/today.test.js`
- Modify: `panel/src/screens/home.js`, `panel/src/lib/format.js` (Istanbul tarih yardımcıları)

**Interfaces:**
- Consumes: Görev 1 tabloları, `formatIstanbul` (Plan 01 Görev 4).
- Produces:
  - `istanbulDate(iso: string | Date) -> 'YYYY-MM-DD'`
  - `nextMeeting(meetings: Meeting[], now: Date) -> Meeting | null`: iptal edilmemiş, `ends_at > now` olanlar arasında en erken başlayan toplantı.
  - `myTaskCards(tasks: Task[], memberId: string, now: Date) -> Array<Task & { overdue: boolean, dueLabel: string }>`: sorumlusu veya yardımcısı olunan, `done` olmayan işler. Sıralama: önce gecikenler, sonra `due_date` artan, tarihsizler en sonda. `dueLabel` değerleri: `Bugün`, `Yarın`, `Gecikti · 2 gün`, `12 Ocak`.
  - `activeAnnouncements(list: Announcement[], now: Date) -> Announcement[]`: `ends_at > now`; sıralama kritik + sabit, kritik, sabit, diğerleri.
  - `homeSections(profile: Profile) -> Array<'meeting'|'my_tasks'|'announcements'|'team_resources'|'team_waiting'|'cross_team'|'review_queue'>`. Kurallar: herkes `meeting`, `my_tasks`, `announcements` alır. İşi olmayan üyede `my_tasks` yerine `team_resources` gelir. Ekip lideri `team_waiting` alır. pm `cross_team` alır. publisher `review_queue` alır.

- [ ] **Step 1: Başarısız testleri yaz.**

```js
test('due today in Istanbul is not overdue at 23:59 local', () => {
  const [card] = myTaskCards([{ id: 't', owner_id: 'm', status: 'open', due_date: '2027-01-12' }], 'm', new Date('2027-01-12T20:59:00Z'));
  assert.equal(card.overdue, false);
  assert.equal(card.dueLabel, 'Bugün');
});
test('a day later it is overdue by one day', ...); // 2027-01-13T10:00:00Z (İstanbul 13 Ocak 13.00) → 'Gecikti · 1 gün'
test('nextMeeting skips cancelled and finished meetings', ...);
test('activeAnnouncements drops expired and pins critical first', ...);
test('member without tasks sees team resources instead', () => {
  assert.deepEqual(homeSections({ grants: [], subteams: [{ slug: 'elektrik', isLead: false }] }, { taskCount: 0 }), ['meeting', 'team_resources', 'announcements']);
});
test('pm sees cross-team waiting first after the meeting', ...); // ['meeting','cross_team','my_tasks','announcements']
```

`homeSections` imzası testlere uyacak biçimde şudur: `homeSections(profile, { taskCount: number })`.
- [ ] **Step 2: Çalıştır.** FAIL.
- [ ] **Step 3: Uygula.** Kartlar (§4):
  - Toplantı kartı: `Çarşamba 16.30 · Robotik atölyesi`. Tek dokunuşla `Katılacağım`. Diğer iki seçenek açılır listede yer alır. Değişen toplantıda `Saat değişti` etiketi görünür.
  - Görev kartı: başlık, durum etiketi, `dueLabel`. Bekliyorsa `Mekanikten yanıt bekliyor` yazar. Kanıt bağlantısı varsa `CAD'i aç` gibi tür etiketiyle gösterilir.
  - Sabit duyuru kartı. Kritik duyuruda `Okudum` düğmesi `announcement_acks` yazar.
  - Lider kartı: `Ekibinizde bekleyen N iş`. pm kartı: `Başka ekibi durduran N iş` (Görev 7 ekranına gider).
  - Boş durumlar: `Bu hafta size atanmış iş yok.` metni ve altında ekibin sabit kaynakları gösterilir.
- [ ] **Step 4: Doğrula.** `npm test` PASS. Seed verisiyle dört rolün Bugün ekranı 375 px'te elle kontrol edilir.
- [ ] **Step 5: Commit** `feat(panel): role göre Bugün ekranı`

---

### Task 4: İşlerim, görev formu ve bağımlılık

**Files:**
- Create: `panel/src/lib/tasks.js`, `panel/src/lib/tasks.test.js`, `panel/src/screens/my-work.js`, `task-form.js`, `task-detail.js`

**Interfaces:**
- Produces:
  - `wouldCreateCycle(edges: Array<[taskId, dependsOn]>, from: string, to: string) -> boolean`
  - `statusLabel(status) -> string` (Global Constraints eşlemesi)
  - `allowedStatusChanges(task, profile) -> string[]`: sorumlu `open→in_progress`, `in_progress→waiting|review`, `waiting→in_progress` ve `review→in_progress` geçişlerini yapabilir. `review→done` yalnız `can_manage_subteam` olan kişi için açıktır.
  - `validateTask(draft) -> Record<field, message>`: `title`, `owner_id`, `subteam`, `done_criteria` zorunludur. `waiting` için neden zorunludur. Mesajlar Türkçedir, örneğin `Bitti ölçütünü yazın.`

- [ ] **Step 1: Başarısız testleri yaz.**

```js
test('wouldCreateCycle detects indirect loops', () => {
  const edges = [['a', 'b'], ['b', 'c']];
  assert.equal(wouldCreateCycle(edges, 'c', 'a'), true);
  assert.equal(wouldCreateCycle(edges, 'a', 'c'), false);
});
test('owner cannot mark done; lead can', ...);
test('validateTask requires done criteria and a waiting reason', ...);
```

- [ ] **Step 2: Çalıştır.** FAIL.
- [ ] **Step 3: Uygula.**
  - İşlerim (`/panel/islerim/`) sekmeleri: `Bana atanan`, `Yardım ettiğim`, ve lider için `Ekibim`. Durum filtresi vardır.
  - Görev formu: başlık, ekip, sorumlu (`member_directory()` ile, ekip üyeleri üstte), yardımcılar, hedef tarih, bitti ölçütü, bağımlılık arama, `Bekleniyor: <ekip>`.
  - Görev detayı: durum düğmeleri (`allowedStatusChanges`), kanıt bağlantısı, bu işi bekleyen işler ve bu işin beklediği işler.
  - Mekanikten elektriğe devir (§16 P0·05): mekanik işi `done` olunca bağımlı elektrik işi `Bekliyor` durumundan çıkmaz, kendiliğinden durum değiştirmez. Sorumluya `task.unblocked` bildirimi gider ve kartta `Beklenen iş tamamlandı · Başla` düğmesi görünür.
- [ ] **Step 4: Doğrula.** `npm test` PASS.
- [ ] **Step 5: Commit** `feat(panel): görevler, bağımlılıklar ve ekipler arası devir`

---

### Task 5: Takvim, toplantı, katılım ve kararlar

**Files:**
- Create: `panel/src/lib/meetings.js`, `panel/src/lib/meetings.test.js`, `panel/src/screens/calendar.js`, `meeting-form.js`, `meeting-detail.js`

**Interfaces:**
- Produces:
  - `groupByDay(meetings, now) -> Array<{ date: 'YYYY-MM-DD', label: string, items: Meeting[] }>`. Gün başlıkları İstanbul tarihine göre gruplanır: `Bugün`, `Yarın`, `Cuma 15 Ocak`.
  - `rsvpSummary(rsvps) -> { yes: number, no: number, maybe: number }`
  - `attendanceDiff(rsvps, attendance) -> { said_yes_absent: string[], attended_without_rsvp: string[] }`. Yalnız lider ekranında kullanılır.

- [ ] **Step 1: Başarısız testleri yaz.** Testler: `groupByDay` için 23.30 İstanbul toplantısının doğru güne düşmesi; `rsvpSummary`; `attendanceDiff` için "8 kişi geleceğini bildirdi, 6 kişi katıldı" örneği (§5).
- [ ] **Step 2: Çalıştır.** FAIL.
- [ ] **Step 3: Uygula.**
  - Takvim (`/panel/takvim/`): önümüzdeki 14 günün listesi. Ay görünümü yapılmaz (YAGNI).
  - Toplantı formu (lider/pm): başlık, başlangıç, bitiş, yer, davetli ekipler, gündem. Saatler `Europe/Istanbul` olarak girilir ve formda `Saatler İstanbul saatidir.` yazar.
  - Toplantı detayı: kendi yanıtın, lider için yanıt özeti ve toplantı sonrası `Katılımı işaretle` listesi (varsayılan: `yes` diyenler işaretli gelir), `İptal et` (neden zorunlu), `Karar ekle` (karar, gerekçe, uygulayan, yeniden değerlendirme koşulu, isteğe bağlı `Görev aç`).
  - İptal edilen toplantı listede üstü çizili ve `İptal edildi · <neden>` yazısıyla görünür. Yanıt düğmeleri kapanır (§16 P0·06).
- [ ] **Step 4: Doğrula.** `npm test` PASS.
- [ ] **Step 5: Commit** `feat(panel): takvim, katılım yanıtı, doğrulanmış katılım ve kararlar`

---

### Task 6: Duyurular ve kaynak rafı

**Files:**
- Create: `panel/src/screens/announcements.js`, `panel/src/screens/resources.js`
- Modify: `panel/src/lib/nav.js` (`Diğer` altına `Duyurular /panel/duyurular/` ve `Kaynaklar /panel/kaynaklar/` herkes için eklenir), `panel/src/lib/nav.test.js`

**Interfaces:**
- Consumes: `activeAnnouncements` (Görev 3), `menuFor` (Plan 01).
- Produces: `staleResources(resources, now, days = 90) -> Resource[]` (`today.js` içinde; `last_checked_at` 90 günden eskiyse `Kontrol edilmeli` etiketi gösterilir).

- [ ] **Step 1: Başarısız testleri yaz.** `menuFor` beklentileri güncellenir: herkes için `['announcements','resources', ..., 'logout']` sırası. `staleResources` 90 gün sınırında test edilir.
- [ ] **Step 2: Çalıştır.** FAIL.
- [ ] **Step 3: Uygula.** Duyuru formu: hedef ekipler, önem, sabitle, başlangıç ve bitiş (bitiş zorunlu, varsayılan 7 gün). Kritik duyurularda lider kimlerin okuduğunu sayıyla görür, isim listesi açılabilir. Kaynak rafı: ekip filtresi, sabitler üstte, her kaynakta sahibi, türü ve son kontrol tarihi. `Kontrol ettim` düğmesi tarihi bugüne çeker. Yalnız `https://` bağlantılar kabul edilir. Dosyanın aslı Drive, CAD ya da GitHub'da kalır, panelde yalnız bağlantı tutulur (§13).
- [ ] **Step 4: Doğrula.** `npm test` PASS.
- [ ] **Step 5: Commit** `feat(panel): duyurular ve ekip kaynak rafı`

---

### Task 7: Proje yönetimi "Bekleyen işler" ekranı

**Files:**
- Create: `panel/src/screens/blockers.js`
- Modify: `panel/src/lib/tasks.js`, `panel/src/lib/tasks.test.js`, `panel/src/lib/nav.js` (pm için `Bekleyen işler /panel/bekleyen/`)

**Interfaces:**
- Consumes: `cross_team_waiting` görünümü (Görev 1), `member_directory()` (Plan 01).
- Produces:
  - `groupBlockers(rows) -> Array<{ blockingTaskId, blockingTitle, blockingSubteam, blockingOwnerName, waitingCount, waitingSubteams: string[], oldestDue: string|null }>`. Sıralama: bekleyen iş sayısı azalan, sonra en yakın teslim.
  - `handoverNeeded(tasks, directory) -> Task[]`: sorumlusu `member_directory()` sonucunda bulunmayan (yani etkin olmayan) ve tamamlanmamış işler.

- [ ] **Step 1: Başarısız testleri yaz.**
  - `one mechanical drawing blocking electrical and software shows waitingCount 2` (§ özet örneği: mekanik çizim kesinleşmediği için elektrik montajı ve yazılım testi bekliyor)
  - `tasks of inactive owners are listed for handover`
- [ ] **Step 2: Çalıştır.** FAIL.
- [ ] **Step 3: Uygula.** Ekranın üst bölümü `Başka ekibi durduran işler`dir: her kartta engelleyen iş, sorumlusu, bekleyen ekipler ve en eski teslim tarihi bulunur. Kartta `Sorumluya hatırlat` düğmesi `task.reminder` bildirimi yazar (bunun için `app.remind_task(task uuid)` security definer fonksiyonu yalnız pm için tanımlanır). Alt bölüm `Devredilmeli` listesidir. Üçüncü bölüm `Bu hafta teslimi olanlar`dır.
- [ ] **Step 4: Doğrula.** `npm test` PASS.
- [ ] **Step 5: Commit** `feat(panel): ekipler arası bekleyen işler ve devir listesi`

---

### Task 8: Pilot kabulü (28 Ara–8 Oca)

**Files:**
- Create: `e2e/daily-work.spec.js`
- Modify: `docs/panel/isletim.md` (Prova kayıtları)

- [ ] **Step 1: Playwright senaryosunu yaz.** Senaryo, 375×812 görüş alanında Android Chrome cihaz öykünmesiyle çalışır:
  - Elektrik üyesi giriş yapar → Bugün ekranında toplantıyı görür → `Katılacağım` der → kendi görevini açar → kanıt bağlantısına dokunur → geri döner.
  - Mekanik lideri işi `done` yapar → elektrik üyesinin gelen kutusunda `Beklediğiniz iş tamamlandı` görünür.
  - Lider toplantı saatini değiştirir → üyenin yanıtı sıfırlanır ve kartta `Saat değişti` görünür.
  - Lider toplantıyı iptal eder → yanıt düğmeleri kapanır.
  - Her adımda `scrollWidth <= 375` kontrol edilir.
- [ ] **Step 2: Çalıştır.** `npm run test:e2e -- daily-work` PASS.
- [ ] **Step 3: Gerçek pilotu yap** (§17 "Telefonda iş"). Dört alt ekipten birer temsilci, bir içerik sorumlusu ve bir mentor katılır. Gözlemci her kişinin kendi görevini yardımsız bulma süresini kaydeder. Geçiş ölçütü: en az 5/6 kişi 30 saniye içinde bulur. Bir toplantı ve bir ekipler arası görev gerçek kullanımla tamamlanır.
- [ ] **Step 4: Sonucu yaz.** `docs/panel/isletim.md` Prova kayıtları tablosuna süreler, takılan adımlar, sorun sahipleri ve tekrar test tarihleri yazılır.
- [ ] **Step 5: Commit** `test(panel): günlük çalışma pilotu ve kabul senaryosu`
