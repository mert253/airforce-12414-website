# Panel — ertelenen işler (Plan 01 sonrası)

Plan 01 gözden geçirmelerinde bulunup bilinçli olarak ertelenen küçük işler. Hiçbiri güvenlik açığı değil; çoğu dayanıklılık ve kullanım kolaylığı.

## Barındırma kesinleşince (zorunlu)

- Görev 11: panel ve API için barındırma kuralları (`docs/panel/barindirma.md`). Bu yapılmadan production `main` dalına bağlanmamalı: altbilgideki "Üye girişi" panele götürür, ama mevcut CSP panelin Supabase'e bağlanmasını ve önizleme çerçevesini engeller.
- Görev 12 Adım 4–5: staging provası ve ilk gerçek yayın (`docs/panel/isletim.md` "Barındırma kesinleşince").
- Barındırılan Supabase'te sistem fonksiyonlarının sahibi olan rolün izin listesinde (`postgres` / `supabase_admin`) olduğunu doğrula.
- `fetch-release` yalnız `apikey` başlığı gönderiyor; barındırılan projenin anahtarıyla bir kez dene.
- Altbilgi `content-visibility` yer tutucu yüksekliklerini (`styles.css`) yeniden ölç; Lighthouse ölçümüyle birlikte.

## Güvenlik ve veri

- Fotoğraf onayı geri alındığında yeniden derleme tetiklenmiyor; fotoğraf bir sonraki yayına kadar canlıda kalır. Yayın masasına uyarı ya da otomatik derleme ekle.
- Yazar, yayındaki haberin kategorisini incelemesiz değiştirebiliyor.
- Üye eklemede şifre, `accept_invitation` kaydı yazmadan önce değişiyor; kayıt başarısız olursa iç davet iptal edilir ama Auth hesabı kalır (aynı adresle yeniden eklemek onu kullanır).
- Üye listesi yönetici denetiminden sonra servis anahtarıyla okunuyor; RLS ikinci katman olarak eklenebilir.
- `update_member` değişmeyen alanlar için de denetim kaydı yazıyor.
- Son yönetici koruması sezon değişimini (`members.season`, `current_season`) kapsamıyor — sezon devri işinde ele alınmalı.
- Yedek: `SUPABASE_DB_URL` komut satırı argümanı olarak geçiyor (yönetici makinesinde süreç listesinde görünür).

## Yayın akışı

- Temizlik ile yeni paket arasında dar bir yarış penceresi var; bir pakette yalnız ilk sorun kaydediliyor.
- `/en/journal/` hiç İngilizce haber yokken de dizinlenebilir ve menüde görünür.
- Yerel geliştirmede kapak indirme hatasında `public/assets/news/` yarım kalabilir.

## Arayüz

- Editör: kaydedilmemiş değişiklik için `beforeunload` uyarısı; paragraf anahtarları sıra numarasına bağlı; önizleme her çizimde yeniden gönderiliyor; görsel seçicide küçük resim yok; liste sorgularında sayfalama ve hata yakalama yok.
- Medya: canlı kullanım uyarısı kaydettikten sonra kayboluyor; salt okunur onay alanında gerekçe yazmıyor.
- Üyeler: Kaydet/Vazgeç sonrası odak kayboluyor; alt ekipler yüklenemezse hata gösterilmiyor; boş giriş alanında bağlantı hatası metni çıkıyor; giriş sonrası derin bağlantı korunmuyor.
- Yayın masası: her turda 200 isteğe kadar okuyor; "Eksik kontroller" taslakları da listeliyor; yayından sonra odak `body`'ye düşüyor.

## Supabase önerileri (1 Aralık 2026, staging)

- Performans: 17 RLS kuralı `auth.uid()` çağrısını her satır için yeniden değerlendiriyor (`members`, `subteam_members`, `member_grants`, `articles`, `article_versions`, `media_assets`, `meeting_rsvps`, `meeting_attendance`, `announcement_acks`, `resources`); `(select auth.uid())` biçimine çevrilmeli. Veri küçük olduğu için şimdilik acil değil.
- Performans: 21 yabancı anahtarın dizini yok (çoğu `created_by`/`member_id`/`*_by` sütunları; `publish_requests` dört tane). Listeler büyüdükçe sık sorgulananlara dizin eklenmeli.
- Performans: `audit_log` için iki ayrı izin veren SELECT kuralı var (`audit_log_select`, `audit_log_select_article`); tek kurala birleştirilebilir.
- Kullanılmayan dizin uyarıları yeni tablolarda veri olmadığından çıkıyor; pilottan sonra yeniden bakılmalı.
- Güvenlik: `get_build_release()` anon tarafından, `member_directory()` giriş yapmış kullanıcı tarafından çağrılabilen security definer; ikisi de bilerek açık, gözden geçirildi. 23 Aralık 2026'da canlıda yeniden bakıldı: `create_article_from_notes()`, `merge_tasks()` ve `remind_task()` uyarıları da aynı türden; üçü de yetkiyi kendi içinde denetliyor. Sızdırılmış şifre koruması (HaveIBeenPwned) kapalı. Bu koruma Pro plan ister.
