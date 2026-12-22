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

23 Aralık 2026'da bu listenin çoğu kapatıldı (göç `20270114000100_panel_fixes` ve aynı PR). [sonraki-isler.md](sonraki-isler.md) içindeki ayrıntılar o tarihten öncesini anlatır; geçerli liste buradadır.

Açık kalanlar:

- Üye listesi yönetici denetiminden sonra servis anahtarıyla okunuyor; RLS ikinci katman olarak eklenebilir.
- Yedek betiğinde `SUPABASE_DB_URL` komut satırında görünüyor (yalnız yedeği alan bilgisayarda).
- Temizlik ile yeni yayın paketi arasında dar bir yarış penceresi var; en kötü durumda haber kapaksız yayımlanır.
- Altbilgi `content-visibility` yüksekliklerini Lighthouse ile yeniden ölç.
- Kullanılmayan dizinlere pilottan sonra yeniden bak.

Şifre belirlenirken sızdırılmış şifre listelerine (Have I Been Pwned) bakılır; şifrenin kendisi dışarı gitmez. Hizmet yanıt vermezse şifre kabul edilir.

## 6. Belge düzeltmeleri

- Yol haritasındaki ["Kesin kararlar" 5 ve 6](../superpowers/plans/2026-11-29-panel-00-yol-haritasi.md) yöneticinin e-posta ve ilk şifreyle hesap açtığını belirtiyor; davet yoktur. Bu belge düzeltmesi tamamlandı.
