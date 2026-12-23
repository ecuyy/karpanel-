# KomisyonHesap API ve ön muhasebe test sürümü · 23 Aralık 2026

Bu geliştirme `feat/trendyol-api-preview-20261223` dalındadır. Başlangıç commit'i `e16172400a182466252b28785a3bed1f17cddb9c`.

## İncelenen mevcut altyapı

- Doğrulanan depo: `ecuyy/karpanel-`. Bağlı GitHub hesabı depo yöneticisi ve yazma yetkisine sahip.
- Üretim servisi: Render `karpanel-`, `srv-d8jvl7og4nts73cqvq0g`; Oregon, Node, `node server.js`, `main` dalına commit geldiğinde otomatik dağıtım.
- İnceleme anında canlı deploy: `dep-dcln4se7bikc73b83th0`, kaynak `e16172400a182466252b28785a3bed1f17cddb9c`.
- Node HTTP sunucusu, MongoDB (`karpanel` veritabanı), mevcut üyelik/oturum modülü, iyzico ödeme entegrasyonu. Ön yüz büyük bir HTML dosyası; kâr hesaplamanın çoğu Excel/tarayıcı üzerinden.
- Mevcut sunucu başlangıçta üyelik parola geçişi ve blog hazırlama işlemleri yapıyor. Bu nedenle test sürümü üretim sunucusunu başlatmaz veya içe aktarmaz.

## Ayrım

- Üretim `server.js`, HTML, blog ve ödeme dosyaları değiştirilmedi.
- Yeni dosyalar `api-preview/` altında. Kök `.gitignore` yalnızca yerel bağımlılık ve gizli ortam dosyalarının commit edilmesini engeller.
- Statik önizleme sadece sentetik veri taşır, gerçek API bilgisi kabul etmez, e-posta/ödeme/üretim veritabanına bağlanmaz.
- Yerel test sunucusu: `node api-preview/server.cjs` (varsayılan demo, port 3100).
- Statik dağıtım: yayın dizini `api-preview/public`; build: `node --check api-preview/public/app.js`.
- Render'da ikinci Free web servisi açılmadı. Aynı çalışma alanındaki Free servisler aylık çalışma saati kotasını paylaşır; statik test ekranı bu çalışma saati kotasını tüketmez.
- Bu dal üretime birleştirilmemeli. Önizleme için ayrı statik servis kullanılır.

## Bu aşamada çalışanlar

- Mobil uyumlu genel bakış, tarih filtreleri, siparişler, eksik kayıtların açılır ayrıntıları, ürün alış maliyetleri ve bağlantı ekranı.
- Maliyet geçmişi: barkod + geçerlilik tarihi. Sonraki fiyat önceki satışlara kendiliğinden uygulanmaz. Aynı geçerlilik tarihindeki düzeltme bilinçli olarak o kaydı günceller.
- Tutarlar kuruş olarak hesaplanır. Türkiye gün sınırı `Europe/Istanbul`.
- Ana rakam sadece alış, komisyon, kargo ve hizmet kaydı eşleşen teslim edilmiş siparişlerden oluşur. Eksik tutarlar sıfır sayılmaz; hiç eşleşme yoksa sonuç sıfır yerine boş gösterilir.
- İptal/tedarik edilemeyen siparişler satış ve kalan tutar toplamından dışlanır. İadeler ayrı mutabakat bekler.
- Sunucu: sadece sabit Trendyol HTTPS GET adresleri, Order v2, sayfalama ve veri tamlığı kontrolü, sınırlı tekrar denemesi, yanıt boyut/süre sınırı.
- İlk aktarım son 14 günlük **paket değişikliklerini** tarar; rapor satış tarihini kullanır. Türkiye/TRY desteklenir; ihracat ve diğer para birimleri bu ilk sürümde kapsam dışıdır.
- Finans ve kargo verisi eksiksiz alındıktan sonra tek snapshot kaydedilir. Yarım aktarım başarılı sayılmaz. Sipariş kaynaklı sınırlı ürün listesi vardır; bütün aktif ürün kataloğu henüz eklenmedi.
- Sadece basit satışların sıkı eşleştirmesi tamamlandı. İndirim, düzeltme, bölünmüş paket, iade, faturasız komisyon, hizmet bedelinin siparişe bağlanamaması ve belirsiz tutarlar bekler.
- Adres, alıcı adı, telefon, e-posta, kimlik bilgileri API yanıtından saklama modeline taşınmaz.

## Finansal sonuç tanımı

### Ön muhasebe · v0.2

“Yakında” alanı çalışan bir ön muhasebe bölümüne dönüştürüldü. Banka/kasa hesapları, kredi kartları, gelir-gider, transfer/kart borcu ödemesi, cari borç/alacak, tahsilat/ödeme ve gelecek ödeme planları eklendi. Genel bakışta gelir-gider özeti bulunur.

- Bütün başlangıç bakiyeleri ve hareketler örnektir. Demo kayıtları yalnızca açık sekmede tutulur ve yenilenince sıfırlanır; gerçek banka veya müşteri verisi aktarılmadı.
- Banka/kasa bakiyesi hareketlerden türetilir. Kredi kartı harcaması borcu artırır ve limiti azaltır; bankadan karta ödeme borcu azaltır. Transferler gelir/gider sayılmaz.
- Cari borç/alacak kaydı, kayıtlı gider/gelir toplamına girer. Sonraki tahsilat veya ödeme, banka ve cari bakiyeyi birlikte günceller; geliri/gideri tekrar oluşturmaz. Açılış bakiyeleri dönemin geliri/gideri değildir.
- Bu ön muhasebe raporu manuel kayıtları kapsar; Trendyol ürün sonucu ile otomatik birleştirilmez. Gerçek banka transferi yapmaz. KDV veya vergi mutabakatı değildir.
- Tarih filtresi gelir-gider ve hareket listesini sınırlar. Hesap/cari bakiyeler bitiş tarihine kadar kümülatiftir; önceki dönem bakiyeleri kaybolmaz.
- Plan tarihi gelmesi bakiye değiştirmez. Kullanıcının “ödendi/tahsil edildi olarak kaydet” onayıyla gerçekleşme gününde bir hareket oluşur. Mevcut cari borç ödemesi için ayrı cari ödeme akışı kullanılır.
- Kayıtlar geri alınabilir biçimde iptal edilir; hareket ve işlem izi korunur. Bağlı ödeme nedeniyle negatif cari bakiye oluşacaksa iptal reddedilir.
- İşlem kimlikleri tekrarlanan isteği çoğaltmaz. Bağlantılı test sunucusunda `previewBooks` koleksiyonu, oturumdan gelen işletme kimliği ile ayrılır. Revizyon kontrolü eşzamanlı kayıpları önler.
- Sunucuya `GET/POST /api/accounting` eklendi. Kimlik doğrulama, CSRF ve kesin Origin kontrolü uygulanır. Ön muhasebe için Trendyol API bağlantısı zorunlu değildir; ayrı test veritabanı ve test oturumu yine gereklidir.
- Kayıtlı gelir-gider farkı, yalnız bu defterdeki brüt tutarlardır. Stok değerlemesi, amortisman, KDV mutabakatı ve vergileri içeren resmî net kâr değildir.

Uygulama değişiklikleri: [CHANGELOG.md](CHANGELOG.md).

### Trendyol ürün sonucu

Bu sürümde gösterilen:

`KDV dâhil satış − KDV dâhil tarihsel alış maliyeti − eşleşen komisyon − eşleşen gönderi kargosu − eşleşen hizmet bedeli`

Bu bir ürün katkı sonucudur; tam işletme net kârı değildir. Alış KDV oranı saklanır ancak KDV hariç faaliyet kârı, indirilecek/hesaplanan KDV mutabakatı, reklam ve genel giderlerin Trendyol sonucuna birleştirilmesi, stopaj/nakit ayrımı, yıllık vergiler ve resmî muhasebe bu aşamada hesaplanmaz. Bu tanım ekranda da belirtilir. Gerçek hesapların finans örnekleriyle mutabakatı ve mali müşavir kontrolü tamamlanmadan sonuç 'kesin net kâr' olarak sunulmamalı.

## Gerçek bağlantı için ayrı ortam (henüz yapılandırılmadı)

Gerçek bağlantı kodu var; dışarıdaki statik önizlemede çalışmaz. Ayrı bir sunucu ve ayrı, sadece test veritabanına yetkili MongoDB hesabı gerekir. Üretim bağlantı dizesi veya üretim kullanıcıları kopyalanmaz.

Gerekli değişkenler (değerleri kod deposuna yazmayın):

| Değişken | Amaç |
| --- | --- |
| `KH_PREVIEW_MODE=connected` | Açıkça bağlantılı test modu |
| `KH_PREVIEW_LIVE_ENABLED=true` | Gerçek Trendyol okuma izni |
| `KH_PREVIEW_MONGO_URI` | TLS kullanan, veritabanı adı URI içinde bulunan ayrı bağlantı |
| `KH_PREVIEW_DB_NAME` | `kh_api_test_` öneki ile ayrı veritabanı adı |
| `KH_PREVIEW_CREDENTIAL_KEY` | 32 rastgele baytın standart Base64 karşılığı; yalnızca sunucu gizli ortamında |
| `KH_PREVIEW_TEST_EMAIL` | Ayrı test hesabı e-postası |
| `KH_PREVIEW_TEST_PASSWORD_HASH` | Mevcut `member-security.hashPassword` ile hazırlanmış ayrı test parolası özeti |
| `KH_PREVIEW_ORIGIN` | Yeni test sunucusunun kesin HTTPS adresi |

Sunucu canlı `MONGO_URI`, `ADMIN_SIFRE`, iyzico veya Resend ortam değişkenleri görürse başlamaz. MongoDB bağlantı rolü yalnızca test DB'sinde `readWrite` olmalı; `admin`, `root`, başka DB rolleri veya doğrulanamayan rol durumunda başlangıç reddedilir. Test hesabı yalnızca bu DB'de oluşturulur. Parola mevcut güvenilir scrypt modülüyle doğrulanır. Mevcut üretim üyelik/oturum/paywall sistemi henüz bağlanmadı.

Trendyol anahtarları standart Node `crypto` AES-256-GCM ile şifrelenir; işletme ve satıcı kimliği kayıt bağlamına bağlanır, sunucu anahtarı veritabanından ayrı tutulur. Anahtarlar ön yüze veya hata yanıtlarına geri verilmez. Üretim öncesinde yönetilen anahtar kasası, anahtar yenileme ve kurtarma süreci tamamlanmalı.

Her veri okuma/yazma oturumdan türetilen işletme ve satıcı kapsamını kullanır. İstemciden gelen tenant/email alanları yetki kaynağı değildir. Oturum çerezleri HttpOnly/Secure/SameSite=Strict; yazmalar kesin Origin + CSRF ile korunur. Giriş ve güncelleme sınırları, işlemler arası kilit, önbellek engeli ve CSP vardır. Bu ilk sunucu tek instance içindir; çok instance için kalıcı oturumlar, dağıtık kilit ve ortak istek limiti gerekir.

## Testler

`node --test *.test.cjs *.test.js api-preview/test/*.test.cjs`

API ilk doğrulaması: mevcut testlerle toplam 98 kontrol, tamamı geçti; 22 yeni kontrol. Ön muhasebe için 22 ek kontrol yazıldı. Kapsam: tarihsel maliyet/adet, Türkiye gün sınırı, zarar, iptal/iade, eksik tutar, mükerrer kayıt, tenant ayrımı, kimlik doğrulama/CSRF/Origin, sırların yanıta çıkmaması, şifreli kayıt işlevi, yalnız GET, API hata maskeleme, eksik sayfalama; banka/cari eşzamanlı güncelleme, kart limiti/borç, transferlerin dışlanması, tahsilatın ikinci kez gelir sayılmaması, iptal/geri alma, planın onaysız işlenmemesi, revizyon kontrolü ve tekrar istekleri.

## Devam sırası

1. Ayrı MongoDB ve yetkili test hesabı; ayrı sunucu gizli değişkenleri.
2. Test hesabından kullanıcının güvenli forma girdiği API ile sadece okuma bağlantısı; küçük gerçek veri setinde mutabakat.
3. İade/indirim/bölünmüş paket eşleştirmesi; hizmet faturası detayları; tam ürün kataloğu.
4. KDV hariç sonuç, stopaj/nakit ve genel giderlerin ayrı hesaplanması; muhasebe doğrulaması.
5. Kalıcı görev kuyruğu, otomatik güncelleme, izleme, yedekleme; bağımsız güvenlik değerlendirmesi.
6. Mevcut üyelik/abonelik ile geçiş planı ve kullanıcı verisi taşınması. Üretim yayını ayrı karardır.

## İncelenen resmî kaynaklar

- https://developers.trendyol.com/docs/2-authorization
- https://developers.trendyol.com/v2.0/docs/get-order-packages-getshipmentpackages
- https://developers.trendyol.com/docs/sipari%C5%9F-paketlerini-%C3%A7ekme-servisindeki-i%CC%87ndirim-g%C3%B6sterimleri
- https://developers.trendyol.com/docs/cari-hesap-ekstresi-entegrasyonu
- https://developers.trendyol.com/docs/kargo-faturas%C4%B1-detaylar%C4%B1
- https://render.com/docs/free.md
- https://render.com/docs/deploys.md
- https://render.com/docs/health-checks.md
