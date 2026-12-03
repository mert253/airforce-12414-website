# Uygulama öncelikleri ve durum listesi

Kaynaklar: ürün planı ([takim-paneli-plani.md](takim-paneli-plani.md)), durum belgesi ([kalan-isler.md](kalan-isler.md)) ve `docs/superpowers/plans/` altındaki uygulama planları. Çakışmada sıra: açık son kullanıcı kararı > 2 Aralık durum belgesi ([kalan-isler.md](kalan-isler.md)) > uygulama planı ve ürün belgesinin eski metni. Orijinal 19 bölümlük ürün planı tarihsel kaynak olarak korunur.

Üç ayrı durum vardır ve karışmaz:
- **Doğrulanmış kod:** yerel `npm test`, `npm run build`, `npm run check:build` ve yalıtılmış pgTAP ile geçti.
- **Gerçek pilot bekliyor:** insanlarla yapılacak prova. Yerel ya da otomatik test bunu tamamlamaz.
- **Barındırma bekliyor:** ortam adresleri, Vercel/Cloudflare kararı ve açık onay gerekir. Mevcut bakım yayını ve üretim değiştirilmez.

## Sabit kurallar
- Davet bağlantısı yok; yönetici üyeyi ilk şifreyle ekler. Otomatik WhatsApp ve otomatik e-posta yok; bildirimler yalnız panel içidir.
- GitHub `main` ve eski panel dalı mutasyon hedefi değildir.
- Sitede çalışan sayfalar ve yeni bağlantıların uçları korunur.

## P0 — günlük iş (Plan 02)

Staging ön kontrol listesi: [pilot-kontrolu.md](pilot-kontrolu.md).

| Görev | Doğrulanmış kod | Gerçek pilot | Barındırma |
| --- | --- | --- | --- |
| 2 Bildirim / gelen kutusu | [x] | [ ] bekliyor | [ ] bekliyor |
| 3 Bugün | [x] | [ ] bekliyor | [ ] bekliyor |
| 4 İşlerim, görev, bağımlılık | [x] | [ ] bekliyor | [ ] bekliyor |
| 5 Takvim, toplantı, katılım, karar | [x] | [ ] bekliyor | [ ] bekliyor |
| 6 Duyurular, kritik okundu onayı, kaynak rafı | [x] | [ ] bekliyor | [ ] bekliyor |
| 7 Bekleyen işler (yalnız pm), devir, hafta teslimleri, hatırlatma | [x] | [ ] bekliyor | [ ] bekliyor |
| 8 Playwright senaryosu (`e2e/daily-work.spec.js`) | [x] [375 px GitHub testi geçti](https://github.com/mert253/airforce-12414-website/actions/runs/47004169707) | [ ] yapılmadı | — |

Ayrıntılar:
- Görev 6: duyuru formu ekip kapsamıyla sınırlı (lider yalnız kendi ekibine; tüm takım pm/admin). Kritik duyuruda okuyan sayısı ve isim listesi yalnız yöneten kişiye. Kaynak rafı: ekip filtresi, sabitler üstte, sahibi, türü, son kontrol, 90 günden eski için `Kontrol edilmeli`, yalnız `https://`.
- Görev 7: `public.remind_task(uuid)` yalnız pm içindir (plandaki `app.` adı yerine `public.`, çünkü API yalnız public işlevlere ulaşır). Yalnız görevin sorumlusuna panel içi `task.reminder` yazar; kapatılmış sorumluya yazmaz. pgTAP: `supabase/tests/pending_work.test.sql`.
- Görev 8, adım 3 (gerçek pilot) ve sonuç tablosu: `isletim.md` "Prova kayıtları"nda **yapılmadı** olarak duruyor.

## P0 — canlıya çıkış ön koşulları (hepsi bekliyor)
- [ ] Staging geçici admin şifresi sahibi tarafından döndürülür.
- [ ] Ayrı test üyesi / alt ekip / rol, devre dışı üye ve TR/EN deneme haberinin özel önizlemesi doğrulanır.
- [ ] Ortam adresleri ve barındırma (Vercel/Cloudflare) kararı kesinleşir; açık onay alınır.

## P1 — haftalık not ve nottan haber (Plan 03)
| Görev | Doğrulanmış kod | Gerçek pilot | Barındırma |
| --- | --- | --- | --- |
| 1 Haftalık not şeması, `create_article_from_notes` | [x] pgTAP: `weekly_notes.test.sql` | [ ] bekliyor | [ ] bekliyor |
| 2 Not formu, hafta sınırı, Cuma kapanışı, görev birleştirme (`merge_tasks`) | [x] SQL ve uygulama testleri; haftalık not ekranında üye/lider ve mobil hafta geçişi Chromium’da geçti | [ ] bekliyor | [ ] bekliyor |
| 3 "Haftalık notlardan" seçici ve gerçek taslak | [x] `notes-picker` testleri ve SQL; [375 px tarayıcı testi](https://github.com/mert253/airforce-12414-website/actions/runs/47020849395) açılışı, filtreleri ve not seçmeden taslak düğmesinin pasif kaldığını doğruladı. Taslak oluşturma akışı tarayıcıda denenmedi. | [ ] bekliyor | [ ] bekliyor |
| 4 İki haftalık kullanım kabulü | — | [ ] yapılmadı | — |

Ayrıntılar:
- Taslağa yalnız `public_excerpt` ve `approved_external` + herkese açık yolu olan görsel geçer; iç alanlar (`done`, `next`, `needs_help`) seçicide hiç yüklenmez. Dış metni boş notlar atlanır ve editörün üstünde bildirilir; daha önce kullanılan not uyarı verir ama engellenmez.
- `public.merge_tasks(keep, drop)` yalnız pm içindir ve yalnız aynı ekibin açık görevlerini birleştirir. Bağımlılıklar ve yardımcılar tek işlemde `keep` görevine geçer, döngü ya da kendine bağlantı oluşmaz, kopya `done` olur ve `merged:<keep>` işaretini alır (istemci bu işareti yazamaz; sıradan kanıt bağlantıları korunur).
- Boşluk: not formunda görsel yüklenmez. `media_assets` ekleme yetkisi yalnız `author`/`publisher` üyelerinde olduğundan sıradan ekip üyesi görsel kaydedemez; ayrı karar gerekir. Haftalık notlara görsel şimdilik yalnız veritabanında alan olarak durur.
- Dış mesaj gönderilmez; bildirimler yalnız panel içidir. Haftalık not ekranı Playwright ile sınandı; Cuma kapanışı ve seçiciyle taslak oluşturma için uçtan uca prova kaydı yok.
- Birim, yalıtılmış veritabanı, Chromium, derleme ve çıktı kontrolleri GitHub Actions’da geçti. Gerçek staging ve ekip pilotu ayrı tutulur.
- Bildirim bağlantıları artık ayrıntı ekranını açar: görev bildirimleri ve hatırlatma `/panel/islerim/<görev>/`, "Beklediğiniz iş tamamlandı" bekleyen görevi, toplantı bildirimleri `/panel/takvim/<toplantı>/`. Eski liste bağlantılı satırlar çalışmaya devam eder; Bugün'deki "değişti" işareti önce bağlantıya, yoksa metne bakar. `notifications` ve `pending_work` pgTAP testleri GitHub Actions’ın yerel Supabase ortamında geçti.
- Mobilde Tab ile ulaşılan denetim sabit alt menünün altında kalmaz (`scroll-padding-bottom`). 375 px klavye ile içeriğe ve alt menüden İşlerim ekranına geçiş Chromium’da doğrulandı.

## Sonraki geçiş
- [ ] Plan 04: gerçek ihtiyaca göre parça **ya da** sponsor (ikisini birden varsayma). Plan 05: önce pit/vardiya/akü ve hazır scouting aracı. P2 talep doğrulanana kadar bekler.
- [ ] Arayüz temizliği (Unslope): yoğunluğu azalt, 375 px/44 px, klavye odağı, bekleme/boş/hata durumları, Türkçe ürün dili, lacivert/altın/gümüş. İşin sonunda, Plan 03 sonrasında yapılır; güvenilirlik ve gizliliğin önüne geçmez.
