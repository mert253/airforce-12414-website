---
name: haci-panel
description: A.I.R FORCE 12414 takım paneli (Preact/htm + Supabase RLS) üzerinde çalışırken kullan. Repo kuralları, güvenli sınırlar ve doğrulama komutlarını verir.
---

# A.I.R FORCE panel çalışma kılavuzu

Bu dosyanın kaynağı `docs/panel/claude-skill/SKILL.md`'dir (izlenen normal yol). Kullanıma almak, gizli `.claude` klasörüne kopyalamak ya da üçüncü taraf eklenti kurmak ayrı bir kullanıcı kararıdır; bu dosya bunu yapmaz.

## Önce oku
1. `docs/panel/uygulama-oncelikleri.md` — hangi iş doğrulanmış kod, hangisi gerçek pilot ya da barındırma bekliyor.
2. İlgili plan: `docs/superpowers/plans/2026-11-29-panel-0N-*.md`. Çakışmada sıra: açık kullanıcı kararı > `docs/panel/kalan-isler.md` > plan metni.

## Sabit sınırlar
- Yalnız çalışma dalında çalış. `main` ve eski panel dalı mutasyon hedefi değildir. Kullanıcı istemedikçe commit, push ya da dal değişikliği yapma.
- Dış servis, barındırılan Supabase, dağıtım, gerçek kullanıcı verisi ve gerçek kimlik bilgisi kullanma. Test verisi yapaydır (`@example.test`).
- Davet bağlantısı yok: yönetici üyeyi ilk şifreyle ekler. Otomatik WhatsApp ve e-posta yok; bildirimler yalnız panel içidir.
- Gerçek pilotu ya da barındırmayı "tamam" işaretleme. Otomatik test pilotun yerine geçmez; bekleyen işi "yapılmadı" diye yaz.
- Mevcut çalışan sayfaları ve Plan 01 özelliklerini koru.

## Kalıplar
- Arayüz: Preact + htm (`html` şablonları), rotalar `panel/src/app.js`, menü `panel/src/lib/nav.js`. Panel yolları `/` ile biter.
- Hesap ve seçici mantığı saf JS'tedir (`panel/src/lib/*.js`) ve `node:test` ile sınanır; ekranlar yalnız okur, çağırır ve gösterir.
- Yetki asıl olarak Supabase RLS'tedir; arayüzdeki gizleme kolaylıktır, aynı kural sunucuda yeniden denetlenir. Sınır sütun izinleri ve politikalarla çizilir; istemci yeni tablo ya da sütuna yalnız migration ile ulaşır.
- Tarih ve saat veritabanında `timestamptz`; ekranda daima `Europe/Istanbul`, `16.30` biçimi. "Bugün" ve "Gecikti" İstanbul tarihine göre hesaplanır.
- Arayüz metni Türkçe. Hata iletisinde veritabanı kodu gösterilmez (`errorText`).
- Yeni bildirim türü: `notifications_kind_check` migration'ı + `app.notify` ile yazan tetikleyici ya da pm'e özel `public.*` işlevi.

## Tests-first akışı
1. Davranış değişiyorsa önce başarısız test yaz (`panel/src/lib/*.test.js`, `supabase/tests/*.test.sql`) ve kırmızıyı gör.
2. Uygula, yeşile getir.
3. Doğrula: `npm test`, `npm run build`, `npm run check:build`; SQL değiştiyse `npm run test:db` (yerel Supabase gerekir). Çalıştırılmayan komutu "geçti" diye yazma; hangisinin çalıştığını açıkça belirt.
4. Playwright (`e2e/*.spec.js`) yalnız yerel Supabase ortamında çalışır; çalıştırılmadıysa bunu açıkça yaz.

## Kaçın
- Bağımlılık kurma, uzun dosyaları tekrar tekrar dökme; ilgili bölümü oku, mevcut kalıbı kullan.
- Güvenlik açığı sömürüsü, saldırgan hata ayıklama ya da zafiyet yeniden üretimi isteme. Normal işlevsel rol testleri serbesttir.
- Arayüz cilası (Unslope), Plan 03'ün ardından, işleyen akışlar ve testler bittikten sonra ayrı geçişte yapılır. Plan 04 ve 05, gerçek sahiplik ve seçim netleşene kadar başlamaz.
