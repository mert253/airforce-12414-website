# Panel güvenliği: canlıya geçiş kontrolü

Bu kontrol listesi Hacı dalını inceler; canlı ortamın doğrulandığı anlamına gelmez. Ayrı bir
önizleme yayınlama zorunluluğu yok. Canlıya geçiş kararı verildiğinde aşağıdaki koşullar ölçülür.

## Kodda korunan sınırlar

- Üye yönetimi ve şifre belirleme yöneticiye, yayımlama yayın sorumlusuna açıktır.
  Sunucu gelen oturumu Supabase ile doğrular, etkin üyeliği ve yetkiyi veritabanından okur.
  Son yönetici yanlışlıkla kaldırılamaz.
- Yöneticiler şifreden sonra doğrulama uygulamasının kodunu girer; kurulum, telefon kaybı ve
  yayın sırası [işletim belgesindedir](isletim.md).
- Oturumu olmayan ziyaretçinin (`anon`) üyelik tablolarında okuma izni yoktur; yalnız
  yayımlanmış haber paketini okuyabilir.
- Canlı site, panel ve API yanıtları HSTS gönderir. `main` dalına yalnız PR ile ve `unit`, `db`,
  `e2e` testleri geçince birleştirilir.
- Görev, toplantı, yoklama, özel medya ve bildirim erişiminde veritabanı izinleri geçerlidir;
  gizli bir menü tek başına koruma sayılmaz. Bildirim yalnız alıcısına görünür.
- Haftalık notların iç alanları etkin takım üyelerinin ortak çalışma alanıdır, yalnız alt ekibe
  özel bir kasa değildir. Haber taslağına liderin belirlediği dış metin alınır; taslağın
  oluşturulması onu yayımlamaz. Bu notlara parola, özel bağlantı anahtarı veya gereksiz
  kişisel veri yazılmaz.
- Tarayıcıda yalnız Supabase'in yayımlanabilir anahtarı bulunur. Sunucu anahtarı ve yayın
  tetikleyicisi yalnız sunucu ayarlarına girilir. Özel API yanıtları önbelleğe alınmamalıdır.
- Panel API'si küçük JSON komutları alır. İstek boyutu bayt olarak sınırlandırılır. Görev ve kaynak ekranlarının
  dış bağlantıları HTTPS olmalı ve adres içinde kullanıcı adı veya parola taşımamalıdır.

## Yayın onayı öncesi görevler

- [ ] Üretim Supabase ayarlarını proje panosundan doğrula: kendi kendine kayıt ve anonim giriş
  kapalı, izinli yönlendirmeler tam adresle sınırlı, geçici yönetici şifresi kaldırıldı.
  Yönetici ve yayıncılar için benzersiz şifre ve zorunlu ikinci faktör planının çalıştığını doğrula.
- [ ] Giriş denemesi sınırı ve günlükleri kontrol et; eski oturumların parola değişiminden sonra
  geçerliliğini test hesabıyla doğrula ve hesap ele geçirilirse üyeliği kapatma adımını kaydet.
- [ ] Seçilen barındırmada [panel ve API kurallarını](barindirma.md) doğrula: panelin kendi CSP
  güvenlik kuralı, HTTPS, derin bağlantılar, `no-store`, `noindex` ve önizleme çerçevesi.
- [ ] Test hesaplarıyla giriş, normal üye, yönetici, yazar ve yayıncı rollerini doğrula.
  Gerçek üye, taslak veya özel medya kullanma; yetkin olmayan hesaba veri görünürse yayına geçme.
- [ ] Üretim anahtarlarının yalnız sunucuda olduğunu ve şifreli yedeğin geri dönebildiğini doğrula.
  Supabase/GitHub/barındırma yönetim hesaplarında da iki adımlı doğrulamayı aç.

Kaynak: [Supabase üretim güvenliği kontrol listesi](https://supabase.com/docs/guides/security/production-checklist).
