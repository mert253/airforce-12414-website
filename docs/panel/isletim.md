# Takım paneli — işletim

## Yayın kuyruğu

- Aynı anda tek yayın paketi derlenir. Yayıncının her `Yayımla`/`Geri çek` isteği kuyruğa girer; bir paket derlenirken gelen istekler bir sonraki pakete kalır.
- Arka planda çalışan bir iş yoktur. Kuyruk yalnız panelin `/api/panel/publish` ve `/api/panel/publish-status` çağrılarıyla ilerler. Panel sekmesi kapanırsa paket bir sonraki panel sorgusuna kadar `building` durumunda kalır; canlı site bundan etkilenmez.
- Bir paket derleme adresine (`DEPLOY_HOOK_URL`, gövdesiz `POST`) gönderilir. Canlı site `release.json` ve haber sayfalarındaki `af-content-version` işaretiyle doğrulanır; doğrulama en sık 10 saniyede bir yapılır.
- Sonuçlar:
  - `Derleme başlatılamadı.` — derleme adresi yanıt vermedi ya da hata döndü (adres eksikse de bu görünür).
  - `Derleme 15 dakikada canlıya çıkmadı.` — derleme tetiklendi ama site 15 dakikada yeni paketi göstermedi.
  - `Canlı sayfada beklenen sürüm görünmedi: <yol>` — site yeni paketi gösteriyor ama o sayfa beklenen sürümü göstermiyor (ya da geri çekilen sayfa hâlâ açılıyor).
- Başarısız bir pakette yayın durumu son canlı pakete geri döner; site son iyi hâlinde kalır. Onaylı sürüm onaylı kalır, `Tekrar dene` yeni bir istek açar.
