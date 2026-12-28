# KomisyonHesap müşteri API paneli

28 Aralık 2026. Ana site Node/Mongo üyelik ve ödeme altyapısını korur. Yeni panel `/panel` altında sabit Floot yayın sunucusuna iletilir; DNS veya ana alan adı taşınmaz. Mevcut Excel aracı ve kayıtlarına `/?legacy=1` ile dönülür. Kişisel Floot uygulaması değiştirilmez.

## Yayın koşulu

Floot projesi `69740116-30e7-48bc-a5a7-7e8603758a6c` önce yayınlanmalıdır. İlk yayın platformun kullanıcı formunu gerektirir. Gerçek yayın adresi `customer-panel.js` içindeki UPSTREAM ile aynı olmalıdır. Önizleme erişim tokenı üretim sunucusunda kullanılmaz.

## Oturum ve ayrım

Her özel istekte mevcut ana üyelik oturumu ve üyelik süresi Mongo’dan doğrulanır. Sunucunun ürettiği 60 saniyelik tek kullanımlık kodla panel oturumu açılır; kodun özeti Mongo’da tutulur ve atomik tüketilir. Panel, sabit HTTPS ana siteden üyelik öznesini doğrular. Yalnız özne ve görünen ad paylaşılır; ana üyelik/admin çerezi veya parola diğer sunucuya gönderilmez. Panel çerezi ana sunucunun belleğinde, ana oturum başına ayrı tutulur ve tarayıcıya verilmez. Ana oturum silindiğinde panel vekil erişimi de durur.

API izin listesi dev girişlerini, ikinci üyelik oluşturmayı ve köprüye doğrudan tarayıcı erişimini kapatır. Yazma isteklerinde Origin ve içerik türü doğrulanır; istek gövdeleri sınırlandırılır. Panel alanları herkese açık önbelleğe girmez. `KH_API_PANEL_ENABLED=false` yalnız API panelini kapatır; ana site ve eski araç korunur.

## Doğrulama

Floot: 32 yardımcı test dosyası, temiz tür denetimi, iki müşteride uç nokta ile katalog ve teklif ayrımı, JSON türleri ve şifreli kasa DB turu geçti. Sentetik giderleri tam eşleşen 1.000 TL satışta yalnız 500 TL KDV dahil alış maliyeti girilince 145,83 TL sonuç elde edildi; alış fiyatı yokken kâr null idi. Eski bağlantıya ait zararsız arka plan görevi dış API’ye çıkmadan tamamlandı. Tüm QA kayıtları ve QA seed ucu silindi. Mobil logo ve taşma kontrol edildi.

Ana site: `NODE_PATH=<kurulu bağımlılıklar> node --test *.test.cjs *.test.js` ile 82 kontrol geçti. Üyelik, ödeme, blog, Excel, statik önbellek ve yeni bağlantı ayrımı denetlendi.

Gerçek müşteri Trendyol anahtarları kullanılmadı. Gerçek mağaza verisiyle finans mutabakatı henüz yapılmadı. Eksik finans/kargo/hizmet kayıtları kâr olarak sıfır varsayılmaz. API’nin sağlamadığı belge ayrıntıları ayrıca giriş/döküm gerektirebilir. Banka ekranları kayıt defteridir; banka erişimi veya para transferi yapmaz.

## Geri dönüş

Yayın öncesi kaynak `1cb0c4c19a9b726c09836956e02ba27eba302075`, Render canlı deploy `dep-dcp0828m7kps73a1314g`. Eski sabit varlıklar uyumluluk listesinde kalır. Ana veritabanındaki mevcut müşteri ve ürün kayıtları değiştirilmez; yalnız yeni panelExchangeCodes koleksiyonu eklenir. Kod geri dönüşü yeni panelde saklanan finans verisini silmez. Floot geri dönüş kontrol noktası `1dba186e-ecae-40a9-b37b-7a2bbccbb519`.
