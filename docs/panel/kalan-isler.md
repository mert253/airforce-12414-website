# Panel — kalan işlerin tam listesi (2 Aralık 2026)

Bu belge, `7007ce3` sürümünden sonra yapılması gereken her şeyi tek yerde toplar. Ayrıntılar ilgili plan dosyalarında (`docs/superpowers/plans/`) ve `docs/panel/sonraki-isler.md` içindedir.

## Şu ana kadar biten

- Plan 01 (temel ve haber masası) Görev 0–10 ve 12'nin yerel/CI kısmı: hesaplar, roller, RLS, özel medya, haber editörü, TR/EN önizleme, yayın paketi, geri çekme, yedek betiği.
- Plan 02 Görev 1: görev, bağımlılık, toplantı, duyuru ve kaynak şeması (`20261228000100_daily_work`), pgTAP testleriyle. Staging ve prod'a uygulandı; iki projenin şeması aynı.
- Üye ekleme değişti: davet bağlantısı kalktı. Yönetici, **Üyeler → Üye ekle** ile üyeyi ilk şifresiyle ekler; **Şifre belirle** ile şifreyi değiştirir. (Yol haritasındaki "Kesin kararlar" 5 ve 6 bununla değişti: davet ve WhatsApp ile bağlantı iletme artık yok.)
- Prod'da açık kayıt kapalı (`disable_signup: true`). Staging'de yöneticinin hesabı var (admin, mentor, yayın sorumlusu).
- CI (db, unit, e2e) `7007ce3` için yeşil; `npm test` 300 test geçiyor.

## 1. Hemen (kullanıcı tarafı)

Kısa saha provası için: [pilot-kontrolu.md](pilot-kontrolu.md).

1. Staging'deki geçici yönetici şifresi sohbette göründü: **Şifre belirle** ile değiştir.
2. Deneme üyesi ekle, o üyeyle giriş yap, yetkilerin doğru göründüğünü kontrol et.
3. Deneme haberi yaz; önizlemeyi ve yayın masasını dene.
4. Supabase panelinde elle yapılan ve araçla doğrulanamayan ayarları bir kez daha gözle kontrol et: en az şifre uzunluğu 10, Site URL ve yönlendirme adresleri (staging ve prod).

## 2. Plan 02 — günlük çalışma (hedef 28 Ara–8 Oca)

| Görev | Kapsam |
| --- | --- |
| 2 | Bildirim tetikleyicileri ve gelen kutusu |
| 3 | "Bugün" ekranı (bugünkü işler, toplantılar, duyurular) |
| 4 | İşlerim, görev formu ve bağımlılık |
| 5 | Takvim, toplantı, katılım ve kararlar |
| 6 | Duyurular ve kaynak rafı |
| 7 | Proje yönetimi "Bekleyen işler" (ekipler arası bekleyen) ekranı |
| 8 | Pilot kabulü (28 Ara–8 Oca): dört alt ekipten temsilciler bir toplantıyı ve ekipler arası bir görevi panelde tamamlar |

Not: Plan 02 ile Plan 01 Görev 11 paralel yürümez (ikisi de `vercel.json` ve panel kabuğuna dokunur).

## 3. Barındırma kesinleşince (zorunlu, canlıya çıkmadan önce)

1. Karar: Vercel mi Cloudflare mı.
2. Plan 01 Görev 11: panel ve API için barındırma kuralları ve güvenlik başlıkları (CSP panelin Supabase'e bağlanmasına ve önizleme çerçevesine izin verecek şekilde) — `docs/panel/barindirma.md`.
3. Plan 01 Görev 12 Adım 4–5: staging provası ve ilk gerçek yayın (`docs/panel/isletim.md`).
4. Barındırılan Supabase'te sistem fonksiyonlarının sahibi rolün izin listesinde olduğunu doğrula.
5. `fetch-release`'i barındırılan projenin anahtarıyla bir kez dene.
6. Altbilgi `content-visibility` yer tutucu yüksekliklerini yeniden ölç (Lighthouse ile).
7. Ortam değişkenlerini barındırmaya gir: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `DEPLOY_HOOK_URL`, `PUBLIC_SITE_URL`, `VITE_` önekli değerler.
8. PR #1'i `main`'e birleştir; production ancak bundan sonra `main`'e bağlanır (şimdilik Vercel `bakim` dalını yayınlıyor).

## 4. Sonraki planlar

| Plan | Kapsam | Dönem | Durum |
| --- | --- | --- | --- |
| 03 | Haftalık not, cuma kapanışı, nottan haber taslağı (Görev 1–4) | 11–24 Oca | Yazıldı |
| 04 | Parça kartı **veya** sponsor takibi pilotu (25 Ocak'ta seçilir) | 25 Oca–7 Şub | 25 Ocak'tan sonra yazılacak |
| 05 | Pit kontrol listesi, akü defteri, vardiya; scouting için hazır araç | 8–28 Şub | 7 Şubat'tan sonra yazılacak |

Kilometre taşları: 8 Oca Plan 02 pilotu biter (9 Oca kickoff) · 24 Oca Plan 03 · 7 Şub pilot modül · 28 Şub yarışma provası · **12 Mar özellik dondurma** · 19–21 Mar Ankara Regional.

## 5. Ertelenen küçük işler

### Güvenlik ve veri
- Fotoğraf onayı geri alınınca yeniden derleme tetiklenmiyor.
- Yazar, yayındaki haberin kategorisini incelemesiz değiştirebiliyor.
- Üye eklemede kayıt başarısız olursa Auth hesabı kalıyor (aynı adresle yeniden eklemek onu kullanır).
- Üye listesi servis anahtarıyla okunuyor; RLS ikinci katman olarak eklenebilir.
- `update_member` değişmeyen alanlar için de denetim kaydı yazıyor.
- Son yönetici koruması sezon devrini kapsamıyor.
- Yedek betiğinde `SUPABASE_DB_URL` komut satırında görünüyor.

### Yayın akışı
- Temizlik ile yeni paket arasında dar yarış penceresi; pakette yalnız ilk sorun kaydediliyor.
- `/en/journal/` İngilizce haber yokken de dizinlenebiliyor.
- Yerelde kapak indirme hatasında `public/assets/news/` yarım kalabiliyor.

### Arayüz
- Editör: `beforeunload` uyarısı, paragraf anahtarları, önizlemenin her çizimde gönderilmesi, görsel seçicide küçük resim, liste sayfalama ve hata yakalama.
- Medya: canlı kullanım uyarısı kayboluyor; salt okunur onay alanında gerekçe yok.
- Üyeler: Kaydet/Vazgeç sonrası odak; alt ekip yükleme hatası gösterilmiyor; boş girişte bağlantı hatası metni; girişten sonra derin bağlantı korunmuyor.
- Yayın masası: turda 200 isteğe kadar okuma; "Eksik kontroller" taslakları da listeliyor; yayından sonra odak `body`'ye düşüyor.

### Supabase önerileri
- 17 RLS kuralında `auth.uid()` → `(select auth.uid())`.
- 21 yabancı anahtara dizin.
- `audit_log` için iki SELECT kuralını birleştirme.
- Kullanılmayan dizinlere pilottan sonra yeniden bakma.
- Sızdırılmış şifre koruması kapalı (planın gerektirip gerektirmediği doğrulanmalı).

## 6. Belge düzeltmeleri

- Yol haritasındaki ["Kesin kararlar" 5 ve 6](../superpowers/plans/2026-11-29-panel-00-yol-haritasi.md) yöneticinin e-posta ve ilk şifreyle hesap açtığını belirtiyor; davet yoktur. Bu belge düzeltmesi tamamlandı.
