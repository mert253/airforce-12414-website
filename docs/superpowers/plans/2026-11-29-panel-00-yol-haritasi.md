# A.I.R FORCE 12414 Takım Paneli — Yol Haritası

> **For agentic workers:** Bu dosya uygulama sırasını ve ortak kararları tutar. Kodlama görevleri alt planlardadır. Alt planları uygularken REQUIRED SUB-SKILL: superpowers:subagent-driven-development (önerilen) veya superpowers:executing-plans.

**Amaç:** Herkese açık siteyi bozmadan `/panel/` altında üyelerin günlük işini, haber masasını ve sezon kayıtlarını tek girişte toplayan bir panel kurmak.

**Mimari:** Vite MPA site aynen kalır. Panel ayrı bir Vite girişi olur (`panel/index.html`). Panel Preact ve htm ile yazılır, JSX derlemesi gerekmez. Veri, kimlik ve dosyalar Supabase'te (Postgres + RLS + Auth + Storage) tutulur. Yetki isteyen işler barındırmadan bağımsız Web `Request`/`Response` uç noktalarından geçer (`server/panel/*`, adres `/api/panel/*`). Haberler derleme anında son onaylı "yayın paketinden" (release snapshot) okunur ve mevcut haber şablonuyla statik HTML'e dönüşür.

**Teknoloji:** Vite 8, Node 24, Preact 10 + htm + preact-iso, @supabase/supabase-js 2, Supabase CLI (yerel Postgres + pgTAP), barındırmadan bağımsız Web `Request`/`Response` uç noktaları, node:test, Playwright.

**Kaynak belge:** `docs/panel/takim-paneli-plani.md` (19 bölümlük ürün planı, 29 Kasım 2026). Bölüm numaraları aşağıda `§n` olarak geçer.

---

## Alt planlar ve sıra

| # | Plan dosyası | Kapsam (§16 iş listesi) | Hedef dönem | Geçiş ölçütü |
| --- | --- | --- | --- | --- |
| 01 | `2026-11-29-panel-01-temel-ve-haber-masasi.md` | P0·01–04: hesaplar (yönetici ilk şifreyle ekler), roller, özel medya, haber editörü, TR/EN önizleme, gerçek yayın, geri çekme | 30 Kas–27 Ara | İçerik sorumlusu telefondan gerçek bir haber yayımlar ve "Haberi aç" ile canlı sayfayı açar. Deneme haberi geri çekilir. |
| 02 | `2026-11-29-panel-02-gunluk-calisma.md` | P0·05–06: Bugün, görev, bağımlılık, toplantı, katılım, duyuru, kaynak, gelen kutusu | 28 Ara–8 Oca | Dört alt ekipten temsilciler bir toplantıyı ve ekipler arası bir görevi panelde tamamlar. |
| 03 | `2026-11-29-panel-03-haftalik-not.md` | P1·07: haftalık not, cuma kapanışı, nottan haber taslağı | 11–24 Oca | En az üç ekip iki hafta not girer. Bir nottan haber taslağı çıkar ve iç not dışarı sızmaz. |
| 04 | Yazılmadı. 25 Ocak toplantısından sonra yazılır. | P1·08: parça kartı **veya** sponsor takibi pilotu | 25 Oca–7 Şub | Atanan sorumlu kaydı iki hafta günceller. Bir kayıt sonuca ulaşır. |
| 05 | Yazılmadı. 7 Şubat'tan sonra yazılır. | P1·09: pit kontrol listesi, akü defteri, vardiya. Scouting için hazır araç kullanılır. | 8–28 Şub | İki cihazla iki maç internetsiz kaydedilir. Kâğıt yedek denenir. |

Plan 01 bitmeden Plan 02'ye geçilmez. Plan 02 ile Plan 01'in 8–12. görevleri paralel yürüyemez, çünkü ikisi de `vercel.json` ve panel kabuğunu değiştirir. Plan 04 ve 05'i şimdiden ayrıntılandırmıyoruz. Kaynak belge (§8, §9, §16 P1·08) hangisinin seçileceğini gerçek kullanıma bırakıyor.

## Takvim (kickoff ve Ankara'dan geriye)

| Tarih | Kilometre taşı |
| --- | --- |
| 30 Kas (Pzt) | Plan 01 Görev 0: hesaplar ve kararlar. Görev 1 başlar. |
| 13 Ara (Paz) | Plan 01 Görev 0–6 bitmiş olmalı. Üye, yazar ve yayın sorumlusu farklı izinlerle giriş yapabilmeli (§15 ilk satır). |
| 27 Ara (Paz) | Plan 01 kabul provası (Görev 12). Gerçek haber yayında. |
| 8 Oca (Cum) | Plan 02 pilotu biter. 9 Ocak kickoff. |
| 24 Oca (Paz) | Plan 03 tamam. 25 Ocak toplantısında parça mı sponsor mu seçilir. |
| 7 Şub (Paz) | Seçilen pilot modül ve iki haftalık kullanım tamam. |
| 28 Şub (Paz) | Yarışma provası (Plan 05) tamam. |
| 12 Mar (Cum) | **Özellik dondurma.** Bundan sonra yalnız hata düzeltmesi. |
| 19–21 Mar | Ankara Regional. Yalnız kritik düzeltme. |

## Kesin kararlar (tüm alt planlar için geçerli)

1. **Adresler:** Panel `/panel/` altında, API `/api/panel/` altında olur. Panel içi her rota `/` ile biter (`/panel/haberler/` gibi), çünkü site `trailingSlash` kuralı kullanıyor.
2. **Haber adresleri:** Görünen ad **Haberler / News** olur. Adresler `/gunluk/<slug>/` ve `/en/journal/<slug>/` olarak kalır. `/haberler/` → `/gunluk/` yönlendirmeleri korunur (§6, §13).
3. **Tek doğruluk kaynağı:** Haberler yalnız panelden gelir. `site-config.js` içindeki `news` dizisi boş kalır. İkisi birden doluysa derleme hata verir.
4. **Panel dili:** Panel arayüzü ilk sezonda yalnız Türkçe olur. İçerik TR ve EN olarak ayrı yönetilir.
5. **Kimlik:** Supabase Auth, **e-posta + şifre** ile çalışır (30 Kas kararı; OTP ve SMTP kullanılmaz). Davet bağlantısı ve davet kabulü yoktur. Açık kayıt kapalıdır. Hesabı yalnız yönetici açar ve ilk şifreyi o belirler (2 Aralık akışı; eski davet metinleri geçersizdir). Şifre yenileme için yönetici `Şifre belirle` ile yeni şifre verir.
6. **Üye ekleme:** Yönetici üyeyi panelden e-posta ve kendi belirlediği şifreyle ekler, bilgiyi takımın mevcut kanalından (WhatsApp) iletir. Davet bağlantısı kullanılmaz. Panel hiçbir otomatik dış mesaj göndermez: otomatik WhatsApp yok, otomatik e-posta yok; bildirimler yalnız panel içidir. WhatsApp'a bilgiyi yönetici elle iletir. Böylece dış mesajlaşma maliyeti olmaz (§5).
7. **Yetki:** Supabase RLS asıl yetki katmanıdır. Arayüzdeki gizleme yalnız kolaylık içindir. Her politika `app.is_active_member()` kontrolünden geçer. Kapatılan üyenin geçerli oturumu da veri okuyamaz.
8. **Gizli değerler:** `SUPABASE_SECRET_KEY` ve `DEPLOY_HOOK_URL` yalnız sunucu ortamında bulunur. Tarayıcıya yalnız `VITE_` önekli değerler gider.
9. **Saat dilimi:** Veritabanında `timestamptz` tutulur. Ekranda her zaman `Europe/Istanbul` gösterilir ve saat `16.30` biçiminde yazılır.
10. **Görsel kimlik:** Sitenin lacivert, altın ve gümüş renkleri kullanılır. Başlıklar Barlow Condensed, metin Inter olur. 375 px genişlikte dokunma alanı en az 44 px olur. Durum yalnız renkle değil, yazıyla da belirtilir (§4).
11. **Public repo kuralı:** Taslak, üye listesi, sponsor kişisi, ham medya ve izin belgesi repoya, statik çıktıya, site haritasına veya tarayıcı paketine girmez (§13 dağıtım sınırı). `supabase/seed.sql` yalnız uydurma örnek veri içerir.

## Kararlar (30 Kasım 2026)

| Karar | Sonuç | Etkilediği yer |
| --- | --- | --- |
| Giriş yöntemi ve SMTP | E-posta + şifre. OTP yok, SMTP gerekmez. | Plan 01 Görev 0, 3, 4 |
| Supabase üretim planı | Free ile başlanır (staging + prod, iki ücretsiz proje). Duraklama riski ve Supabase yedeğinin olmaması kabul edildi; yedek betiği (Görev 12) düzenli çalıştırılır. Pro, Mart 2027 öncesi ya da duraklama sorun olursa yeniden değerlendirilir. | Plan 01 Görev 0, 12 |
| Yedek konumu | Okulun onayladığı Google Drive klasörü. Şifreli döküm (`age`) kullanılır, anahtar mentorda durur. GitHub Actions artefaktı **kullanılmaz**, çünkü repo herkese açık. | Plan 01 Görev 12 |
| Fotoğraf yayın onayı | Medya sorumlusu, mentor veya kaptandan **biri** onaylar (`media`, `mentor`, `pm` yetkileri). Onaylayan ve zaman kayda geçer. Yayın sorumlusu tek başına onaylayamaz. Panelde `consent_ref` alanına yalnız okul kaydının referansı yazılır, belge yüklenmez. | Plan 01 Görev 6 |
| Barındırma | Vercel şimdilik yalnız `bakim` dalındaki bakım sayfasını yayınlar. İleride Cloudflare olabilir. Panel API'si barındırmadan bağımsız yazılır. Canlı yayın işleri (Görev 11, Görev 12 Adım 4–5) barındırma kesinleşince yapılır. | Plan 01 Görev 11, 12 |

## Açık kararlar

| Karar | Varsayılan | Etkilediği yer |
| --- | --- | --- |
| Pilot modül (Plan 04) | 25 Ocak'ta seçilir. Mekanik çizim veya sipariş bekliyorsa parça kartı seçilir. Sponsor dönüşleri kaçıyorsa sponsor takibi seçilir. | Plan 04 |
| Scouting aracı | Önce Team 102 ScoutRadioz/Voyager denenir, olmazsa 3061 SPOT. İkisi de tıkanırsa kâğıt ve tek tablo kullanılır. Panelde scouting kodu yazılmaz (§12). | Plan 05 |

## Ortamlar

| Ortam | Supabase | Barındırma | Kullanım |
| --- | --- | --- | --- |
| Yerel | `npx supabase start` (Docker) + `supabase/seed.sql` | `npm run dev` / `npm run preview` (Vite + yerel API ara katmanı) | Geliştirme, Playwright |
| CI | `supabase start` (GitHub Actions) | — | pgTAP, entegrasyon ve e2e testleri |
| Önizleme | `af12414-staging` projesi | Barındırma kesinleşince | Editör ve üye provası, uydurma veri |
| Üretim | `af12414-prod` projesi (Frankfurt, `eu-central-1`) | Barındırma kesinleşince; `main` + derleme tetikleme adresi | Gerçek kullanım |

Ortam değişkenlerinin tam listesi Plan 01 Görev 0'da.

## Kapasite ve kesme sırası

Kaynak belgedeki tahmin: Plan 01 için 32–44, Plan 02 için 18–26, Plan 03 ve pilot için 12–18 kişi-saat. Toplam ilk sezon 94–136 kişi-saat (§15). İki öğrencinin haftada beşer saatiyle Plan 01 yaklaşık dört hafta sürer.

13 Aralık'ta Görev 6 bitmemişse sırayla şunlar ertelenir:
1. Masaüstü/telefon önizleme geçişi (yalnız telefon önizlemesi kalır).
2. Medya kullanım listesi ekranı (veritabanı görünümü kalır, ekran Ocak'a kalır).
3. Haber şablonları (boş taslak kalır).

Şunlar **asla ertelenmez:** RLS testleri, kapatılan üyenin erişememesi, çift dokunuşun tek yayın üretmesi, başarısız derlemede eski sitenin yayında kalması, çevirisiz EN sayfasının üretilmemesi.

## Sonraki modüller için giriş koşulu (Plan 04, 05 ve P2)

Bir modül için plan yazılmadan önce üç şey yazılı olmalı: kullanacak sorumlu, bugün harcanan zahmet (iki haftalık gözlem) ve kabul senaryosu (§19 seçim yöntemi). P2 adayları: zamanlı yayın, albüm/galeri yönetimi, stok ve satın alma, eğitim yolları (§10), pit TV otomasyonu, sezonlar arası arama, e-posta özeti. Haber sonrası içerik türleri §18'deki sırayla açılır: etkinlik ve galeri, sponsor dosyaları, takım/robot ve kaynaklar. Her biri Plan 01'deki sürüm, onay ve yayın paketi modelini kullanır. Yeni yayın hattı yazılmaz.
