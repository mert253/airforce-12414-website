# Panel pilotu öncesi 12–15 dakikalık staging provası

Kaynaklar: [kalan-isler.md](kalan-isler.md), [uygulama-oncelikleri.md](uygulama-oncelikleri.md), [isletim.md](isletim.md) "Prova kayıtları". Çakışmada yeni kural geçerli: **davet bağlantısı yok**; yönetici üyeyi ilk şifresiyle ekler.

## Durum: üç ayrı şey

- **Otomatik test:** [51. GitHub turunda](https://github.com/mert253/airforce-12414-website/actions/runs/47004169707) 24 Chromium testi ve veritabanı kontrolleri geçti. Yerelde 402 test geçti. Bunlar ekip pilotunun yerine geçmez.
- **Staging:** bu dalın önizlemesi ve gerçek staging provası henüz doğrulanmadı.
- **Gerçek ekip pilotu:** yapılmadı.

## Ön koşullar (biri eksikse başlamayın)

- [ ] Staging önizlemesi doğrulandı ve uygun staging yetkileri verildi.
- [ ] Yalnız uydurma test hesabı/verisi; ilk şifreyi yönetici belirler. İlk şifre yalnız staging’deki üye formuna girilir; rapora veya sohbete yazılmaz.
- [ ] Gerçek bildirim gönderilmez (panel içi bildirim dışında dış kanal yok). Yayın ve birleştirme yapılmaz.
- [ ] Gözlemci, kronometre ve test kayıtları hazır: farklı alt ekiplerde iki üye, atanmış bir görev, bir toplantı, kritik duyuru ve örnek kaynak. Gerçek kayıtları değiştirmeyin.

## Akış

Telefon (375 px) ve masaüstünde sırayla; bir kişi telefondan, biri masaüstünden.

**A. Sıradan üye (2 hesap, farklı alt ekip) — ~7 dk**
1. **Giriş yap**; alt menüde **Bugün · İşlerim · Takvim · Diğer** görünür.
2. **Bugün:** bugünkü iş, toplantı, duyuru; satırdan ayrıntıya geçilir.
3. **İşlerim**: önceden atanmış görevi bul ve ayrıntısını aç. Yetkili rol yeni görevi B adımında açar.
4. **Takvim**: toplantıyı aç ve **Katılacağım** yanıtını seç. Yenileyince yanıt aynı kalmalı.
5. **Diğer → Duyurular:** kritik duyuruda **Okudum**. **Kaynaklar:** filtre uygula, **Filtreyi temizle**.
6. Gelen kutusu bildirimi ilgili görev/toplantı ekranını açar.
7. Yetkisiz menü görünmez (Üyeler, Yayın masası, Bekleyen işler yok).

**B. Yetkili roller — ~5 dk**
- Admin: **Diğer → Üyeler → Üye ekle** (uydurma üye), **Şifre belirle**.
- Proje yönetimi: **İşlerim → Görev ekle** ile bir test bağımlılığı kur; **Bekleyen işler** ekranında gör. **Cuma kapanışı** ve **Duyuru ekle** ekranlarını aç; duyurunun hedefi ve süresi belirgin mi?
- Lider: kendi ekibine özel duyuruyu aç. Başlamış örnek toplantıya **Katılımı kaydet** ile yoklama gir.
- Yazar/yayın sorumlusu: **Haberler → Yeni haber**, taslak ve önizleme; **Yayımlama işlemi yapılmaz**.

**C. Kapanış — ~1 dk:** **Çıkış yap**; kayıtları tamamla.

## Neyi kaydedin

Tarih, cihaz/tarayıcı, rol, adım, süre, takılma yeri, ekran metni (şifresiz, görüntüde kişisel veri yok), "kendi başına bitirdi mi". Sonuç [isletim.md](isletim.md) "Prova kayıtları" tablosuna yazılır.

## Acil engelleyici ↔ kozmetik

- **Engelleyici (dur):** giriş yapılamıyor; yetkisiz kişi başkasının/özel veriyi görüyor; veri kaybı ya da yanlış ekibe gidiyor; görev/toplantı/katılım kaydedilmiyor; bildirim yanlış ekranı açıyor; telefonda ana akış tamamlanamıyor.
- **Kozmetik (not al, sonra):** akışı engellemeyen hizalama, metin tonu veya boşluklar. Klavyeyle ilerlenemiyorsa bu bir engeldir. Bunlar [kalan-isler.md](kalan-isler.md) "Ertelenen küçük işler"e eklenir.

## Go / no-go

- **Go:** tüm engelleyici adımlar iki cihazda ve her rolde geçti; açık engelleyici yok; bir sonraki gerçek ekip pilotuna (dört alt ekip temsilcisi) geçilebilir.
- **No-go:** herhangi bir engelleyici açık, ön koşul eksik ya da süre belirgin aşıldı.

## Sonraki adımlar

1. Engelleyicileri düzeltin, ilgili adımları yeniden deneyin.
2. Kozmetik notları sıraya koyun.
3. Gerçek pilot için dört alt ekip temsilcisi, içerik sorumlusu ve mentor katılır. En az 5/6 kişi atanmış görevini 30 saniyede yardımsız bulmalı; yatay taşma olmamalı. Ekip, bir toplantıyı ve ekipler arası bir görevi panelde tamamlamalı. Barındırma ve yayın kararı ayrıdır.
