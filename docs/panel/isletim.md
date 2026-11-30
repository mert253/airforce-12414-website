# Takım paneli — işletim

## Yayın kuyruğu

- Aynı anda tek yayın paketi derlenir. Yayıncının her `Yayımla`/`Geri çek` isteği kuyruğa girer; bir paket derlenirken gelen istekler bir sonraki pakete kalır.
- Arka planda çalışan bir iş yoktur. Kuyruk yalnız panelin `/api/panel/publish` ve `/api/panel/publish-status` çağrılarıyla ilerler. Panel sekmesi kapanırsa paket bir sonraki panel sorgusuna kadar `building` durumunda kalır; canlı site bundan etkilenmez.
- Bir paket derleme adresine (`DEPLOY_HOOK_URL`, gövdesiz `POST`) gönderilir. Canlı site `release.json` ve haber sayfalarındaki `af-content-version` işaretiyle doğrulanır; doğrulama en sık 10 saniyede bir yapılır.
- Sonuçlar:
  - `Derleme başlatılamadı.` — derleme adresi yanıt vermedi ya da hata döndü (adres eksikse de bu görünür).
  - `Derleme 15 dakikada canlıya çıkmadı.` — derleme tetiklendi ama site 15 dakikada yeni paketi göstermedi.
  - `Canlı sayfada beklenen sürüm görünmedi: <yol>` — site yeni paketi gösteriyor ama o sayfa beklenen sürümü göstermiyor (ya da geri çekilen sayfa hâlâ açılıyor).
- Başarısız bir pakette veritabanındaki yayın durumu (`desired_live`) hemen son canlı pakete geri döner. Onaylı sürüm onaylı kalır, `Tekrar dene` yeni bir istek açar.
- Sitenin kendisi hata türüne göre davranır:
  - `Derleme başlatılamadı.` — derleme hiç başlamadı; site zaten son canlı paketi gösteriyor.
  - `Canlı sayfada beklenen sürüm görünmedi` ya da beklenmeyen paket — site o anda başarısız paketi gösteriyor olabilir. Panel derleme adresine bir kez daha `POST` atar; yeni derleme geri alınmış (son canlı) paketi yayımlar ve site birkaç dakika içinde son iyi hâline döner.
  - `Derleme 15 dakikada canlıya çıkmadı.` — geç kalan derleme sonradan yayına çıkabilir; aynı geri alma derlemesi tetiklenir ve onu geçersiz kılar.
  - Geri alma derlemesi başlatılamazsa yalnız sunucu günlüğüne yazılır (adres yazılmaz), istek durumları değişmez. Bu durumda site, derleme adresi elle tetiklenene ya da sonraki yayına kadar başarısız paketi gösterebilir.
  - Kuyrukta bekleyen istek varsa geri alma derlemesinin hemen ardından sıradaki paket derlenir; arka arkaya iki derleme isteği sorun değildir, son derleme her zaman güncel paketi okur.
