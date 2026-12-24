# Test sürümü değişiklik kaydı

## 23 Aralık 2026 · Europe/Istanbul · Ön muhasebe v0.2

| Alan | Önce | Yapılan işlem ve sonuç |
| --- | --- | --- |
| Menü | “Ön muhasebe — Yakında”, kullanılamıyor | Özet, gelir/gider, banka/kasa, cari ve gelecek ödemeler açıldı. |
| Genel bakış | Yalnız Trendyol örnek sipariş sonucu | Tarih filtreli manuel gelir-gider özeti eklendi; Trendyol sonucundan ayrı tutuldu. |
| Banka/kasa | Yok | Hesap ekleme, açılış bakiyesi ve hareketlerden hesaplanan bakiye eklendi. |
| Kredi kartları | Yok | Limit, borç, kullanılabilir limit, kesim/ödeme günü ve bankadan karta ödeme kaydı eklendi. |
| Cari hesap | Yok | Borç/alacak, tahsilat ve ödeme; banka ve cari bakiye birlikte güncelleniyor. |
| Gelecek ödemeler | Yok | Onaylanana kadar bakiye değiştirmeyen planlar eklendi. |
| Denetim izi | Yok | İptal/geri alma, işlem kimliğiyle tekrar önleme, kayıt işlem izi eklendi. |
| Sunucu saklama | Ürün maliyeti ve API snapshot kapsamı | Oturuma bağlı, revizyon kontrollü ön muhasebe koleksiyonu ve uç noktaları eklendi. |

Değiştirilen uygulama: [KomisyonHesap ayrı test sürümü](https://komisyonhesap-api-test.onrender.com/).

Kod inceleme kaydı: [taslak PR #14](https://github.com/ecuyy/karpanel-/pull/14).

Sınırlar: tutarlar örnektir; gerçek muhasebe kayıtlarına veya banka hesaplarına işlem yapılmadı. Demo değişiklikleri sayfa yenilenince sıfırlanır. Kalıcı test sunucusu ayrı veritabanı yapılandırılana kadar devreye alınmaz. Kayıtlı gelir-gider farkı resmî net kâr veya vergi hesabı değildir.
