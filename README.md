# AIR FORCE #12414

İSTEK Ankara Okulları’nın FIRST Robotics Competition takımı AIR FORCE’un Türkçe ve İngilizce web sitesi.

- Ana adres: https://team12414.com (alan adı henüz bağlı değil; DNS kaydı yok)
- Site https://team12414.com adresinde yayınlanacak; şimdilik barındırma yalnız `bakim` dalındaki bakım sayfasını gösteriyor.

## Yerelde çalıştırma

Node.js 24 ile:

```sh
npm ci
npm run dev
```

`npm test` site testlerini çalıştırır. `npm run build` statik siteyi `dist/` klasörüne üretir.

Yayına aldıktan sonra (önizleme veya canlı adres) sunucu davranışını denetlemek için: `npm run check:deploy -- https://team12414.com`. Bilinmeyen `/en/` adreslerinin İngilizce 404 sayfasını 404 koduyla sunması, eğik çizgi yönlendirmesi, güvenlik başlıkları ve yazı tipi önbelleği kontrol edilir. Yerelde `vite preview` yalnızca ilk üç denetimi geçer; başlık denetimleri Vercel'e özgüdür.

Takım içeriği `site-config.js` üzerinden düzenlenir. [İçerik kılavuzu](ICERIK.md) ve [görsel kaynakları](ASSET-SOURCES.md) depoda yer alır.

## Panel

Takım paneli `/panel/` adresindedir; API'si `/api/panel/` altında çalışır. Tarayıcı kodu `panel/`, sunucu kodu `server/` klasöründedir. Sunucu kodu barındırmadan bağımsız yazılır.

### Ortamlar

| Ortam | Supabase | Barındırma | Kullanım |
| --- | --- | --- | --- |
| Yerel | `npx supabase start` (Docker) + `supabase/seed.sql` | `npm run dev` / `npm run preview` | Geliştirme, Playwright |
| CI | `supabase start` (GitHub Actions) | — | pgTAP, entegrasyon ve e2e testleri |
| Önizleme | `af12414-staging` | Barındırma kesinleşince | Editör ve üye provası, uydurma veri |
| Üretim | `af12414-prod` (Frankfurt, `eu-central-1`) | Barındırma kesinleşince; `main` + derleme tetikleme adresi | Gerçek kullanım |

### Ortam değişkenleri

Örnek dosya: [`.env.example`](.env.example). Yerelde `.env.local` doldurulur.

| Değişken | Nerede okunur | Gizli mi |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Panel tarayıcı paketi | Hayır |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Panel tarayıcı paketi | Hayır |
| `SUPABASE_URL` | Derleme ve API | Hayır |
| `SUPABASE_PUBLISHABLE_KEY` | Derleme ve API | Hayır |
| `SUPABASE_SECRET_KEY` | Yalnız API | **Evet** |
| `DEPLOY_HOOK_URL` | Yalnız API | **Evet** |
| `PUBLIC_SITE_URL` | API doğrulaması | Hayır |
| `RELEASE_REQUIRED` | Derleme (`scripts/fetch-release.mjs`); üretimde `1` | Hayır |
| `SUPABASE_DB_URL` | Yalnız yedek betiği (`npm run backup`), yönetici makinesi | **Evet** |
| `BACKUP_AGE_RECIPIENT` | Yalnız yedek betiği; mentorun `age` açık anahtarı | Hayır |

`SUPABASE_SECRET_KEY` ve `DEPLOY_HOOK_URL` asla commit edilmez, tarayıcıya gitmez. `PUBLIC_SITE_URL` yerelde `http://127.0.0.1:4173`, canlıda `https://team12414.com` olur. `RELEASE_REQUIRED=1` üretim derlemesinde verilir: yayın paketi okunamazsa derleme durur. Barındırmanın sağlaması gerekenler: [docs/panel/barindirma.md](docs/panel/barindirma.md).

`SUPABASE_DB_URL` ve `BACKUP_AGE_RECIPIENT` yalnız yedeği alan yöneticinin makinesinde durur; barındırmaya girmez. `npm run backup` ayrıca `SUPABASE_URL` ile `SUPABASE_SECRET_KEY` ister ve `.backup/af12414-<tarih>.tar.age` dosyasını yazar (`.backup/` git'e girmez). Yedek, geri yükleme, acil kaldırma ve hesap devri: [docs/panel/isletim.md](docs/panel/isletim.md).

### Kararlar

Sahibi: kaptan + mentor.

| Konu | Karar |
| --- | --- |
| Giriş | E-posta + şifre (en az 10 karakter). Giriş kodu ve e-posta gönderimi yok. |
| Supabase planı | Ücretsiz (Free) planla başlanır: staging ve prod iki ücretsiz proje. Bir hafta hiç kullanılmayan proje duraklar; site yayında kalır, panel ve yeni yayın durur, Supabase panelinden tek tıkla uyandırılır. Ücretsiz planda Supabase yedeği olmadığı için şifreli yedek betiği düzenli çalıştırılır. Pro'ya geçiş Mart 2027'de (Ankara Regional öncesi) ya da duraklama sorun olursa yeniden değerlendirilir; kod değişmez. |
| Yedek | Okulun onayladığı Google Drive klasörü; şifreli döküm (`age`), anahtar mentorda. |
| Fotoğraf dış yayın onayı | Medya sorumlusu, mentor veya kaptandan biri onaylar; onaylayan ve zaman kaydedilir. |
| Barındırma | Vercel şimdilik yalnız `bakim` dalındaki bakım sayfasını yayınlar. Canlı yayın işleri barındırma kesinleşince yapılır. |

### Yerel geliştirme

```sh
npm ci
npx supabase start                       # Docker gerekir
npx supabase status -o env               # çıkan değerleri .env.local dosyasına yazın
npm run dev
```

Veritabanı testleri: `npm run test:db` (CI de çalıştırır).

### Elle yapılacak kurulum

Bu adımlar hesap gerektirir; kaptan ve mentor elle yapar.

1. Supabase'de iki proje açın: `af12414-staging` ve `af12414-prod`. Bölge `eu-central-1`, sahibi okulun hesabı; iki yönetici ekleyin.
2. Her projede Auth ayarları: kayıt (sign-up) kapalı, e-posta sağlayıcısı açık, en düşük şifre uzunluğu 10. Site URL `https://team12414.com/panel/`; Redirect URLs listesine yerel geliştirme için `http://127.0.0.1:5173/panel/` ekleyin.
3. Her projenin URL'sini, publishable key'ini ve secret key'ini (Project Settings → API Keys) barındırmanın ortam değişkenlerine, yerelde ise `.env.local` dosyasına girin. Secret key yalnız sunucu tarafında kalır.
4. Barındırma kararlaştırılınca `main` dalı için `panel-publish` adlı bir derleme/yayın tetikleme adresi oluşturun ve `DEPLOY_HOOK_URL` değerine yazın (yalnız sunucu).
5. Staging'de doğrulayın: davet edilmemiş bir adresle giriş başarısız olur; davet edilen yönetici giriş yapabilir.
