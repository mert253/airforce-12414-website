# Barındırma gereksinimleri

Barındırma henüz kesin değil (Revizyon R8). Seçilen barındırmanın kuralları (Vercel `vercel.json`, Cloudflare `_headers`/`_redirects` ya da başka biri) aşağıdaki davranışları sağlamalıdır. Görev 11 bu listeyi kesin kurallara ve testlere dönüştürür.

## Derleme

- Üretim derlemesi `RELEASE_REQUIRED=1` ile çalışır ve `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` değişkenlerini alır. Komut: `npm run build`. Bu değişkenler olmadan ya da yayın paketi okunamazsa derleme durur; site eski hâliyle kalır.
- Derleme tetikleme adresi (`DEPLOY_HOOK_URL`) `POST` ile yeni bir derleme başlatır.

## Yayın dosyası

- `/release.json` **`Cache-Control: no-store`** ile sunulur. Panel bu dosyadaki `releaseId` değerine bakarak yayının canlıya çıkıp çıkmadığını anlar; önbelleklenirse yayın "bekliyor" görünür.

## Panel ve API

- `/panel/*` derin bağlantıları (dosya uzantısı olmayan adresler) `/panel/index.html` dosyasına düşer; panel uygulaması açılır.
- `/api/panel/*` istekleri sona eğik çizgi eklenerek ya da kaldırılarak yönlendirilmez; doğrudan sunucu koduna (`server/router.js`) gider.
- Panel sayfalarının kendi CSP'si vardır: `connect-src` ve `img-src` Supabase proje kökenlerini (önizleme ve üretim) içerir. Herkese açık sitenin CSP'si değişmez.
- `/panel/preview.html` panel tarafından çerçeve içinde açılabilir: `frame-ancestors 'self'` ve `X-Frame-Options: SAMEORIGIN`. Herkese açık site `DENY` olarak kalır.
- Panel ve API yanıtları `X-Robots-Tag: noindex` ve `Cache-Control: no-store` taşır.
- Bütün yanıtlar `Strict-Transport-Security: max-age=31536000` taşır. Statik sayfalar için `public/_headers`, panel ve API için iki Pages fonksiyonu ekler (Cloudflare `_headers` kurallarını fonksiyon yanıtlarına uygulamaz). `includeSubDomains` ve `preload` eklenmez: alt alan adları denetlenmedi.
