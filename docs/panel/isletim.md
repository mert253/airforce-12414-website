# Takım paneli — işletim

## Yayın masası

- `/panel/yayin/` yalnız yayın sorumlusuna açıktır: `İnceleme bekliyor` (incelemedeki sürümler), `Eksik kontroller` (TR yayında ama EN yok; kapak fotoğrafı dış yayına onaylı değil; kapak alternatif metni eksik) ve `Son yayınlar` (son 10 istek). Bekleyen istek varken ekran 10 saniyede bir yenilenir.
- Haber editöründe her dilin `Yayın` kartı vardır. `Yayımla` ve `Yayından kaldır` bir onay penceresiyle sorulur; pencere açılınca bir istek anahtarı üretilir, pencerede tekrar basmak aynı isteği verir (çift dokunuş tek istek açar). `Tekrar dene` yeni bir anahtarla yeni istek açar.
- İstek gönderilince panel `publish-status`'ü 10 saniyede bir sorar; `Yayında` ya da `Yayınlanamadı` gelince durur. Sayfa kapanıp açılırsa son istek `publish_requests`'ten okunur ve sorgu kaldığı yerden sürer.
- Sürüm geçmişi her sürümün numarasını, durumunu, onaylayanı ve tarihini, ayrıca `audit_log`'daki yayın ve kaldırma isteklerini gösterir. Yayın sorumlusu `audit_log`'da yalnız `target_type = 'article'` satırlarını okur (göç `20261208000300_audit_publisher.sql`).

## Yayın kuyruğu

- Aynı anda tek yayın paketi derlenir. Yayıncının her `Yayımla`/`Yayından kaldır` isteği kuyruğa girer; bir paket derlenirken gelen istekler bir sonraki pakete kalır.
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
- Kuyruk ilerlemesi (Revizyon R13): sekme kapanırsa paket `building` kalır ve site etkilenmez. Panel yeniden açılıp `Yayın masası` ya da bir haber açılınca kuyruk kaldığı yerden sürer. Yayın sorumlusu yayımladıktan sonra `Yayında` görünene kadar sekmeyi açık tutar.

## Yedek

Supabase ücretsiz (Free) planda yedek almaz; yedek bu betikle alınır. Sahibi: mentor (anahtar) + kaptan (çalıştırma).

- **Sıklık:** her hafta bir kez (pazar akşamı). Yarışma haftasında (ör. Ankara Regional, 21 Mart 2027) her gün. Büyük bir toplu değişiklikten (üye devri, çok sayıda haber) önce ayrıca bir kez.
- **Gerekenler (yöneticinin makinesi):** Node 24 ve `npm ci`; `supabase db dump` için çalışan Docker (CLI `pg_dump`'ı bir kapsayıcıda çalıştırır); `tar` (Windows 10+, macOS, Linux'ta hazır); `age` (`winget install FiloSottile.age`, `brew install age` ya da `apt install age`).
- **Değişkenler** (`.env.local` ya da yalnız o oturumda; asla commit edilmez): `SUPABASE_DB_URL` (Project Settings → Database → Connection string, şifresiyle; gizli), `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (gizli), `BACKUP_AGE_RECIPIENT` (mentorun `age1...` açık anahtarı).
- **Çalıştırma:** `npm run backup`. Betik şemayı (`public`, `app`), tüm veriyi ve hesapları (`auth` şeması: `auth.users`, `auth.identities`) döker, `media-private` kovasındaki her dosyayı indirir, hepsini tek `tar` dosyasında toplar ve `age` ile mentorun anahtarına şifreler: `.backup/af12414-<YYYY-MM-DD>.tar.age`. Şifresiz ara klasör her durumda silinir. Değişken ya da araç eksikse betik Türkçe bir iletiyle durur (çıkış kodu 1) ve gizli değer yazdırmaz.
- **Saklama:** `.tar.age` dosyası okulun onayladığı Google Drive klasörüne yüklenir (`.backup/` git'e girmez). Son 8 haftalık yedek ve her yarışmanın son günlük yedeği tutulur; eskiler silinir. Şifresiz döküm hiçbir yere yüklenmez.
- **Anahtar:** yedek (`auth.sql`) üyelerin parola özetlerini içerir; özel `age` anahtarı veritabanının kendisi kadar gizlidir. Özel anahtar yalnız mentordadır; ikinci bir kopyası okulda kilitli bir yerde (kâğıt ya da şifreli USB) durur. Anahtar kaybolursa eski yedekler açılamaz: yeni anahtar üretilir, `BACKUP_AGE_RECIPIENT` güncellenir ve hemen yeni bir yedek alınır.
- Ücretsiz planda proje bir hafta kullanılmazsa duraklar; yedekten önce Supabase panelinden uyandırılır. Pro'ya geçiş Mart 2027'den önce yeniden değerlendirilir; geçilse de bu betik ayda en az bir kez çalışmayı sürdürür (Supabase yedeği aynı projenin içindedir, Drive'daki kopya ondan bağımsızdır).

## Aylık geri yükleme provası

Ayda bir, yedek **ayrı bir deneme projesine** (staging ya da üretim değil: boş bir ücretsiz proje ya da yerel `supabase start`) geri yüklenir. Amaç yedeğin açıldığını ve izinlerin geri geldiğini görmektir.

Geri yükleme sırası değişmez: şema (göçler) → hesaplar (`auth.sql`) → veri (`data.sql`) → depolama dosyaları (`media-private/`).

1. Mentor dosyayı çözer: `age -d -i <özel-anahtar> -o yedek.tar.gz af12414-<tarih>.tar.age`, sonra `tar -xzf yedek.tar.gz`.
2. Deneme projesine göçler uygulanır: `supabase link --project-ref <deneme>` ve `supabase db push` (yerelde `supabase start` göçleri zaten uygular). Göçler şemayı, RLS kurallarını ve kovaları kurar; `data/schema.sql` yalnız göçlerle karşılaştırmak içindir.
3. Hesaplar yüklenir: `psql "<deneme projesinin bağlantı adresi>" -f data/auth.sql` (`auth.users`, `auth.identities` ve diğer `auth` verisi). `members` satırları bu hesaplara bağlıdır; bu adım `data.sql`'den önce gelir.
4. Veri yüklenir: `psql "<deneme projesinin bağlantı adresi>" -f data/data.sql`.
5. Depolama dosyaları yüklenir ve bir haber ile bir özel dosya denetlenir: geri yüklenen haber `articles`/`article_versions` tablolarında görünür. `data/media-private/` altından bir dosya aynı yolla deneme projesinin `media-private` kovasına (secret key ile, Storage panelinden) yüklenir; `data/manifest.json` tüm dosyaların listesidir.
6. İzinler denetlenir: deneme projesinde yetkisiz bir test üyesi (seed'deki `uye@example.test` gibi uydurma bir hesap) giriş yapınca haberleri ve özel dosyayı görmez; yazar yetkili bir test hesabı geri yüklenen haberi görür; oturumsuz istemci `articles`, `members`, `media_assets` tablolarında satır görmez; özel dosyanın imzasız adresi 400/403/404 döner.
7. Deneme projesi ve çözülmüş dosyalar silinir; sonuç aşağıdaki "Prova kayıtları" tablosuna yazılır.

## Acil kaldırma

Bir haber hemen kalkmalı ve panel çalışmıyorsa (önce panelde `Yayından kaldır` denenir):

- **Barındırmada önceki dağıtım:** barındırmanın panelinde haberden önceki son iyi dağıtım yeniden canlıya alınır (Vercel'de "Promote" / "Instant Rollback", Cloudflare Pages'te "Rollback"). En hızlı yoldur ama veritabanı haberin yayında olmasını istemeye devam eder; bir sonraki derleme haberi geri getirir. Bu yüzden ardından SQL adımı da yapılır.
- **SQL ile geri çekme:** Supabase panelinde SQL Editor'de (yönetici hesabıyla) İngilizce ve Türkçe sürüm için birer `withdraw` isteği açılır ve paket başlatılır:

  ```sql
  insert into public.publish_requests (idempotency_key, kind, article_id, lang)
  values (gen_random_uuid(), 'withdraw', '<haber-id>', 'en'),
         (gen_random_uuid(), 'withdraw', '<haber-id>', 'tr');
  select id, status from public.start_next_release();
  ```

  `start_next_release` boş dönerse zaten bir paket derleniyordur; istekler o paket bitince sıradaki pakete girer. Sonra derleme tetikleme adresi elle çağrılır: `curl -X POST "$DEPLOY_HOOK_URL"` (adres barındırmanın ortam değişkenlerindedir; sohbete, belgeye ya da komut geçmişine açık yazılmaz). Derleme `building` paketini okur ve haber siteden kalkar. Panel yeniden açılınca paket doğrulanır ve `Yayında` olur. Bu yol aylık provada deneme projesinde bir kez denenir.
- Haber adresi 404 döndükten sonra gerekirse Google Search Console'dan önbellek kaldırma isteği açılır.

## Başarısız yayın

- Panel iletileri ve sitenin davranışı yukarıdaki "Yayın kuyruğu" bölümündedir: `Derleme başlatılamadı.`, `Derleme 15 dakikada canlıya çıkmadı.`, `Canlı sayfada beklenen sürüm görünmedi: <yol>`.
- Yayın sorumlusu iletiyi okur ve bir kez `Tekrar dene`'ye basar. İkinci kez başarısız olursa durur ve teknik sorumluya haber verir; arka arkaya denemek kuyruğu uzatır.
- Teknik sorumlu barındırmanın derleme günlüğünü (build log) açar. Sık nedenler: `fetch-release` yayın paketini okuyamadı (Supabase duraklamış ya da değişken eksik; üretim derlemesi `RELEASE_REQUIRED=1` ile bilerek durur ve site eski hâliyle kalır), kapak dosyası indirilemedi, derleme tetikleme adresi geçersiz. Başarısız doğrulamadan sonra panel son canlı paketi yeniden derletir (geri alma derlemesi); o da başlatılamadıysa sunucu günlüğünde görünür ve derleme adresi elle tetiklenir.
- Neden düzeltilince yayın sorumlusu `Tekrar dene` ile yeni bir istek açar. Onaylı sürüm onaylı kalır; yeniden onay gerekmez.

## Hesap devri

- **İki yönetici kuralı:** her zaman en az iki etkin `admin` olur (mentor + kaptan). Veritabanı son yöneticinin yetkisinin alınmasını ya da kapatılmasını `last_admin` hatasıyla reddeder; önce yeni yönetici eklenir, sonra eskisi çıkarılır.
- **Mezuniyet / ayrılış:** sezon sonunda (ve biri ayrılınca) yönetici `Üyeler` ekranında kişinin yetkilerini (yayın sorumlusu, medya, yazar) yerine gelen kişiye verir, sonra ayrılan üyeyi kapatır. Kapatılan üye giriş yapsa da veri göremez; yazdığı haberler ve onayları kayıtta kalır.
- **Üye ekleme:** davet bağlantısı yoktur. Yönetici `Üyeler` ekranında `Üye ekle` formuna e-posta, ad, ilk şifre, alt ekip ve yetkileri yazar; hesap hemen açılır, şifreyi üyeye kendisi iletir.
- **Şifre unutma / değiştirme:** e-posta gönderimi yoktur. Yönetici üyenin satırında `Şifre belirle` ile yeni şifreyi yazar (kendi şifresini de böyle değiştirir).
- Supabase ve barındırma hesaplarının sahibi okul hesabıdır; ikisinde de iki yönetici bulunur. Mentor değişirse yedek anahtarı da devredilir (yeni anahtar + yeni yedek, bkz. "Yedek").

## Yönetici girişi: iki adımlı doğrulama

- `admin` yetkisi olan herkes şifreden sonra telefonundaki doğrulama uygulamasının 6 haneli kodunu girer. Diğer üyeler yalnız şifreyle girer. Kural hem API'de hem veritabanındadır.
- **Yeni yönetici:** yetki verilince kişi hemen giriş yapıp QR kodunu okutur. Kurulum yapılana kadar şifreyi bilen biri kendi telefonunu ekleyebilir.
- **Telefon kaybı ya da değişimi:** kurtarma kodu yoktur; panelden sıfırlanamaz. Supabase hesabının sahibi, isteğin gerçekten o kişiden geldiğini yüz yüze ya da telefonla doğrular, sonra Supabase → SQL Editor'de (doğru projede) adresi değiştirip şunu çalıştırır:

  ```sql
  with u as (select id from auth.users where email = 'yonetici@ornek.tr'),
       f as (delete from auth.mfa_factors where user_id in (select id from u) returning id),
       s as (delete from auth.sessions where user_id in (select id from u) returning id)
  select (select count(*) from u) as hesap, (select count(*) from f) as silinen_cihaz,
         (select count(*) from s) as kapanan_oturum;
  ```

  `hesap` 1 olmalıdır; 0 ise adres yanlıştır. Kişi hemen şifresiyle girip yeni telefonunu kurar. Telefon çalındıysa ya da şifreden şüphe varsa önce şifre değiştirilir. Açık bir sekme en çok bir saat daha veri okuyabilir (erişim anahtarının ömrü).
- **Yayın sırası (bir kez):** `20270113000100_admin_mfa_status` → panel kodu → bütün yöneticiler 2FA kurar ve girebildiğini söyler → `20270113000200_admin_mfa_enforce`. Son göç önce uygulanırsa yöneticiler panelin dışında kalır.
- Acil geri alma: `20270113000200` göçündeki işlev, `and not app.mfa_required()` satırı olmadan yeniden oluşturulur.

## Sezon devri

Sezon değişince eski sezonun üyeleri panele giremez. Veritabanı, yeni sezonda etkin bir yönetici kalmıyorsa değişikliği `last_admin` hatasıyla reddeder. Bu yüzden sezon ve en az bir yönetici aynı işlemde taşınır (Supabase SQL Editor, önce staging):

```sql
begin;
update public.settings set value = '2028' where key = 'current_season';
update public.members set season = 2028 where email = '<yönetici e-postası>';
commit;
```

Devam eden diğer üyelerin e-postaları da aynı `update` satırına eklenir (`where email in (...)`). Unutulan bir üyeyi yönetici `Üyeler` ekranında **Kapat**, ardından **Aç** ile yeni sezona alır.

## Gizli değerlerin yenilenmesi

Bir gizli değer sızarsa (commit'e, ekran görüntüsüne, sohbete girerse) beklemeden yenilenir:

- **`SUPABASE_SECRET_KEY`:** Supabase → Project Settings → API Keys'te yeni bir secret key oluşturulur; barındırmanın ortam değişkenlerinde (yalnız sunucu) ve yedeği alanın `.env.local` dosyasında güncellenir, yeniden dağıtılır; sonra eski anahtar silinir.
- **`DEPLOY_HOOK_URL`:** barındırmada eski derleme tetikleme adresi silinir, aynı dal için yenisi oluşturulur ve ortam değişkenine (yalnız sunucu) yazılır, yeniden dağıtılır.
- **`SUPABASE_DB_URL`:** Supabase → Project Settings → Database'den veritabanı şifresi sıfırlanır; yeni bağlantı adresi yalnız yedeği alanın makinesine yazılır.
- **`age` özel anahtarı:** yeni anahtar çifti üretilir (`age-keygen`), `BACKUP_AGE_RECIPIENT` güncellenir ve yeni bir yedek alınır; eski anahtarla şifrelenmiş yedekler Drive'dan silinir.
- Publishable key ve `SUPABASE_URL` gizli değildir. Sızan değer git geçmişine girdiyse yenilemek yeterlidir: eski değer artık geçersizdir.

## Barındırma kesinleşince

Barındırma seçilince (Revizyon R8) sırayla yapılır; sonuçlar "Prova kayıtları"na yazılır.

- [ ] Görev 11: [barindirma.md](barindirma.md)'deki davranışlar seçilen barındırmanın kurallarıyla yazılır ve test edilir: `/api/panel/*` yönlendirilmez; `/panel/*` derin bağlantısı paneli açar; panelin kendi CSP'si (Supabase kökenleri) ve `preview.html` için `frame-ancestors 'self'`; panel ve API `noindex` + `no-store`; `/release.json` `no-store`.
- [ ] Ortam değişkenleri barındırmaya girilir (README → Ortam değişkenleri); üretim derlemesi `RELEASE_REQUIRED=1` ile çalışır; `main` için derleme tetikleme adresi oluşturulur.
- [ ] `npm run check:deploy -- <adres>` önizleme ve üretim adreslerinde geçer.
- [ ] **Staging provası** (gözlemci süreyi ve takılan adımları not eder; yazılımı geliştirmeyen bir öğrenci akışı telefondan tamamlar):
  - [ ] Üye girişi: yönetici üyeyi ilk şifresiyle ekler, şifresini değiştirir, üye iki alt ekibe eklenir, sonra kapatılır; veri yalnız etkin üyelikte açılır.
  - [ ] Haber yaşam döngüsü: ilk kez kullanan editör hazır metin ve görselle TR taslağı 5 dakika içinde hazırlar; onaydan sonra çıkan adres doğru sürümü gösterir.
  - [ ] Hata ve kurtarma: derleme tetikleme adresi geçici olarak bozulur, `Yayınlanamadı` görünür ve eski haber canlı kalır; adres düzeltilir, `Tekrar dene` çalışır; yedekten bir dosya geri yüklenir.
  - [ ] Regresyon: `npm test`, `npm run build`, `npm run check:build`, `npm run check:deploy -- <adres>`.
- [ ] **Üretimde ilk gerçek yayın:** içerik sorumlusu gerçek bir haberi (onaylı görselle) telefondan yayımlar ve `Yayında · Haberi aç` ile canlı sayfayı açar. Bir deneme haberi yayımlanır ve geri çekilir.
- [ ] İlk üretim yedeği alınır ve aylık geri yükleme provası bir kez yapılır.

## Prova kayıtları

| Tarih | Senaryo | Süre | Takılan adım | Sonuç |
| --- | --- | --- | --- | --- |
| 3 Aralık 2026 | Plan 02 Görev 8: `e2e/daily-work.spec.js` (375×812 Chromium, yalnız yapay veri) | — | — | [GitHub testi geçti](https://github.com/mert253/airforce-12414-website/actions/runs/47004169707). Gerçek pilot yerine geçmez. |
| — | Plan 02 Görev 8, adım 3: gerçek pilot (4 alt ekip temsilcisi, içerik sorumlusu, mentor; ölçüt 5/6 kişi 30 sn içinde) | — | — | **Yapılmadı.** Süreler, takılan adımlar ve tekrar test tarihi pilottan sonra yazılır. |
