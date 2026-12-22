# Yönetici girişinde iki adımlı doğrulama (TOTP)

Onay: takım kaptanı, 23 Aralık 2026.

## Amaç

Bir yöneticinin şifresini ele geçiren kişi üye verisine ya da üye yönetimine ulaşamasın. `admin` yetkisi olmayan üyelerin girişi değişmez.

## Davranış

- Şifreden sonra: cihaz kayıtlı değilse QR + kod ekranı, kayıtlıysa yalnız 6 haneli kod ekranı açılır.
- API (`requireMember`), yönetici olan üyeden `aal2` oturum ister; yoksa 403 `mfa_required`.
- Veritabanı aynı kuralı RLS'te uygular; Supabase'e doğrudan bağlanmak kuralı atlatmaz.
- Kurtarma kodu yoktur. Telefon kaybında kayıt Supabase'den silinir (`docs/panel/isletim.md`).

## Yaklaşımlar

1. **Kısıt `app.is_active_member()` içinde (seçildi).** Üye verisi veren her RLS kuralı ve fonksiyon bundan geçiyor; yeni tablolar da kendiliğinden kapsanır. Yönetici ikinci adımdan önce kendi satırını da okuyamaz; panel durumu `public.mfa_required()` ile ayırt eder.
2. **Her tabloya `as restrictive` kural.** Supabase belgesinin örneği. Yeni tabloda unutulabilir, security definer fonksiyonları kapsamaz.
3. **Yalnız `has_grant('admin')` kısıtı.** Yönetici diğer yetkileriyle (medya, yayın) şifreyle okumaya devam ederdi.

## Supabase davranışı (kaynak kod ve belgeden doğrulandı)

- Kayıtlı cihaz varken `aal1` oturum yeni cihaz ekleyemez, şifre ya da e-posta değiştiremez, cihazı silemez (`insufficient_aal`).
- İlk cihaz `aal1` ile eklenir. Bu yüzden kurulum yapılana kadar şifreyi bilen kişi kendi cihazını ekleyebilir; yeni yönetici kurulumu hemen yapar.
- İlk doğrulama diğer `aal1` oturumlarını kapatır. TOTP barındırılan projelerde varsayılan olarak açıktır.

## Yayın sırası

1. `20270113000100_admin_mfa_status.sql` (yalnız sorgu; kimseyi kısıtlamaz)
2. Kodun canlıya çıkması
3. Yöneticinin 2FA kurması ve girebildiğini doğrulaması
4. `20270113000200_admin_mfa_enforce.sql` (veritabanı kısıtı)

Kapsam dışı: diğer yetkilere zorunlu 2FA, kurtarma kodları, SMS, panelden cihaz yönetimi.
