const http = require('http');
const https = require('https');
const url = require('url');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { hashPassword, checkPassword, migrateLegacyPasswords, publicMember, paidPanelAccess, createMemberSecurity } = require('./member-security');
const legal = require('./legal-content');
const servePublicAssets = require('./public-assets').createPublicAssets(__dirname);
const { MongoClient } = require('mongodb');
const Iyzipay = require('iyzipay');

const PORT = process.env.PORT || 3001;
const REQUIRED_ENV = ['MONGO_URI','ADMIN_SIFRE','IYZICO_API_KEY','IYZICO_SECRET'];
const missingEnv = REQUIRED_ENV.filter(k => !process.env[k]);
if (missingEnv.length) {
  throw new Error('Eksik zorunlu ortam değişkenleri: ' + missingEnv.join(', '));
}
const MONGO_URI = process.env.MONGO_URI;
const ADMIN_SIFRE = process.env.ADMIN_SIFRE;
const RESEND_API_KEY = process.env.RESEND_API_KEY || '';

// Editoryal yazılar ilk kez yayına alındığında veritabanına eklenir.
// $setOnInsert kullanıldığı için admin panelinden yapılan sonraki düzenlemeler korunur.
const EDITORIAL_POSTS = [
  {
    slug: 'trendyol-komisyon-oranlari-2026',
    baslik: 'Trendyol Komisyon Oranları 2026: Güncel Oranı Bulma ve Net Kâr Hesaplama',
    ozet: 'Trendyol komisyon oranları 2026’da kategori, ürün ve satıcı koşullarına göre değişebilir. Güncel oranı bulup gerçek net kârı hesaplama rehberi.',
    kapak: '',
    yayinda: true,
    tarih: new Date('2026-10-08T12:00:00Z'),
    guncelleme: new Date('2026-10-08T12:00:00Z'),
    faq: [
      { soru: 'Trendyol komisyon oranları 2026 yılında ne kadar?', cevap: 'Tek bir sabit oran yoktur. Oran; ürün grubu, alt kategori, marka, satıcı seviyesi, özel satıcı grubu ve dönemsel kampanyalara göre değişebilir. Kesin oran ilgili ürün için Trendyol Satıcı Paneli üzerinden kontrol edilmelidir.' },
      { soru: 'Trendyol komisyon oranı nereden öğrenilir?', cevap: 'İlgili ürünün güncel oranı Trendyol Satıcı Paneli içindeki ürün ve komisyon tarifesi alanlarından kontrol edilmelidir. İnternetteki listeler değişiklikleri gecikmeli yansıtabilir.' },
      { soru: 'Trendyol komisyonu nasıl hesaplanır?', cevap: 'Temel hesap satış fiyatı ile komisyon oranının çarpılmasıdır. Gerçek net kâr için ürün maliyeti, kargo, hizmet bedeli, stopaj, KDV etkisi, reklam ve iade maliyetleri de hesaba katılmalıdır.' },
      { soru: 'Komisyon oranı KDV dahil mi?', cevap: 'Bazı tarife listelerinde oran KDV dahil gösterilir. Hesaplamadan önce Satıcı Paneli veya komisyon faturasında oranın sunuluş biçimi kontrol edilmeli ve aynı vergi etkisi iki kez eklenmemelidir.' }
    ],
    icerik: [
      'Trendyol komisyon oranları 2026 yılında bütün ürünler için geçerli tek bir yüzde değildir. Oran; ürün grubu, alt kategori, marka, satıcı seviyesi, özel satıcı grubu ve dönemsel kampanyalara göre değişebilir. Bu nedenle en doğru rakam, ilgili ürün için Trendyol Satıcı Paneli’nde görünen güncel orandır.',
      'Bu rehber 8 Ekim 2026 tarihinde güncellenmiştir. Aşağıdaki oranlar piyasadaki güncel 2026 tarife listelerinden seçilmiş örneklerdir. Satış fiyatı belirlemeden veya kampanyaya katılmadan önce kendi panelinizdeki oranı mutlaka doğrulayın.',
      '## Trendyol komisyon oranları 2026 yılında ne kadar?',
      '2026 listelerinde komisyon oranları ürün grubuna göre geniş bir aralıkta değişmektedir. Özellikle aynı ana kategorinin altındaki iki ürün grubunda bile farklı oran görülebilir. Satıcı seviyesi, marka anlaşması veya özel satıcı programı da genel kategori oranından farklı bir tarife oluşturabilir.',
      'Güncel listelerde görülen bazı ürün grubu örnekleri şöyledir:',
      '- Akıllı cep telefonu: %7,00\n- Dizüstü bilgisayar ve oyuncu dizüstü bilgisayarı: %7,50\n- Televizyon: %8,00\n- Klima ve kombi: %11,00\n- Epilatör, saç düzleştirici, saç maşası ve tartı: %17,50\n- Avize, abajur, aplik, lambader, masa ve gece lambası: %21,36\n- Tablet kılıfı, tablet standı ve tablet kalemi: %22,00\n- Batarya, ekran, kamera, telefon kasası ve tuş takımı: %27,00',
      'Bu örnekler genel fikir vermek içindir. Trendyol tarifeleri dönemsel olarak değişebildiği için ürününüzün kesin oranını yalnızca bu listeye bakarak fiyatlandırmayın. Trendyol’un resmi eğitim içeriği için [Fiyat ve Komisyon Hesaplama Kuralları](https://akademi.trendyol.com/TrainingContent?TrainingId=24768) sayfasını ve kendi Satıcı Panelinizi birlikte kontrol edin.',
      '## Güncel Trendyol komisyon oranı nereden bulunur?',
      'Önce Satıcı Panelinizde ilgili ürünü veya barkodu açın. Ürün komisyon tarifesi, anlaşma bilgileri ya da fiyat ve komisyon alanında gösterilen güncel oranı kontrol edin. Aynı kategoride satış yapan başka bir mağazanın oranını kendi ürününüze uygulamayın; marka ve satıcı koşulları farklı olabilir.',
      'Kontrol sırasında şu dört bilgiyi birlikte not edin:',
      '- Ürünün ana kategorisi ve alt kategorisi\n- Ürün veya marka için tanımlı özel oran\n- Satıcı seviyesine bağlı indirimli oran olup olmadığı\n- Kampanya süresince farklı bir oran uygulanıp uygulanmadığı',
      'Panelde gördüğünüz oran ile komisyon faturanızdaki kesintiyi belirli aralıklarla karşılaştırın. Böylece kategori değişikliği, kampanya katılımı veya tarife güncellemesi nedeniyle oluşabilecek farkları erkenden yakalayabilirsiniz.',
      '## Trendyol komisyonu nasıl hesaplanır?',
      'Temel formül oldukça basittir: Komisyon tutarı = satış fiyatı × komisyon oranı.',
      'Örneğin ürünün satış fiyatı 600 TL ve panelde görünen KDV dahil komisyon oranı %21,36 ise komisyon tutarı 600 × 0,2136 = 128,16 TL olur. Panelinizdeki oran KDV hariç gösteriliyorsa komisyon KDV’si ayrıca değerlendirilir. Aynı vergi etkisini iki kez eklememek için oranın KDV dahil olup olmadığını kontrol edin.',
      'Sadece komisyonu düşmek gerçek kazancı göstermez. Hızlı kontrol için [ücretsiz Trendyol komisyon hesaplama aracına](/trendyol-komisyon-hesaplama) satış fiyatınızı ve panelinizdeki güncel oranı girebilirsiniz.',
      '## Gerçek net kâr hesabına hangi giderler eklenmeli?',
      'Trendyol’da ürün kârlılığı hesaplanırken aşağıdaki kalemler aynı tabloda görülmelidir:',
      '- KDV dahil ürün alış veya üretim maliyeti\n- Trendyol komisyonu ve ilgili KDV etkisi\n- Kargo veya desi maliyeti\n- Sipariş başına hizmet bedeli\n- Elektronik ticaret kapsamındaki stopaj\n- Kampanya indiriminin satıcıya düşen kısmı\n- Ürün bazlı reklam harcaması\n- Paketleme gideri ve ortalama iade maliyeti',
      'Örneğin 600 TL satış fiyatı, 128,16 TL komisyon, 250 TL ürün maliyeti, 70 TL kargo, 10 TL hizmet bedeli ve 5 TL stopaj bulunan bir siparişte; reklam, iade ve diğer vergi etkilerinden önce 136,84 TL kalır. Bu kalan tutarı doğrudan net kâr kabul etmek yerine KDV, reklam, iade ve işletme giderleriyle birlikte değerlendirmek gerekir.',
      'Başabaş satış fiyatını veya hedef kâra ulaşmak için gerekli etiketi bulmak istiyorsanız [Trendyol maliyet hesaplama aracını](/trendyol-maliyet-hesaplama) kullanabilirsiniz. Komisyon, kargo ve diğer kesintiler sonrası sonucu görmek için [Trendyol net kâr hesaplama sayfası](/trendyol-net-kar-hesaplama) daha doğru bir kontrol noktasıdır.',
      '## Sabit komisyon listeleri neden tek başına yeterli değildir?',
      'Arama sonuçlarında gördüğünüz komisyon listesi yayınlandığı gün doğru olsa bile daha sonra değişebilir. Alt kategori güncellemesi, marka bazlı anlaşma, satıcı seviyesi, özel girişimci programı veya kampanya koşulu ürününüz için farklı bir oran oluşturabilir.',
      'Bu nedenle sağlıklı yöntem üç aşamalıdır:',
      '- Güncel oranı Satıcı Panelinden alın\n- Oranı ürünün bütün maliyetleriyle birlikte hesaplayın\n- Hesaplanan kesintiyi gerçekleşen komisyon faturasıyla karşılaştırın',
      'KomisyonHesap, oranı sizin yerinize tahmin etmek yerine panelinizde gördüğünüz gerçek oranla hesap yapmanızı sağlar. Böylece eski bir liste nedeniyle fiyatı düşük belirleme veya kârlı sandığınız üründe zarar etme riski azalır.',
      '## Kampanyaya girmeden önce yapılacak hızlı kontrol',
      'Kampanya indirimi uygulanmış yeni satış fiyatını hesaplamaya yazın. Ardından güncel komisyon oranını, ürün maliyetini, kargo ve hizmet bedelini ekleyin. Sonuçta kalan net kâr hedefinizin altındaysa indirimi azaltın, kampanyaya katılmayın veya ürünün satış fiyatını yeniden planlayın.',
      'Çok sayıda ürününüz varsa ürünleri tek tek hesaplamak yerine Premium üyelikle Trendyol mağazanızı KomisyonHesap’a bağlayabilirsiniz. Böylece komisyon ve maliyet bilgilerini ürün bazında değerlendirip zarar eden ürünleri toplu olarak ayırabilirsiniz.',
      '## Sıkça sorulan sorular',
      '### Trendyol komisyon oranları bütün satıcılarda aynı mı?',
      'Hayır. Genel kategori tarifesinin yanında satıcı seviyesi, marka, özel satıcı grubu ve kampanya koşulları farklı oran oluşturabilir.',
      '### Trendyol komisyon oranları ne zaman değişir?',
      'Tarifeler dönemsel olarak güncellenebilir. Kampanyalar veya kategori düzenlemeleri de ürünün uygulanan oranını değiştirebilir. Bu nedenle önemli fiyat değişikliklerinden önce oranı yeniden kontrol edin.',
      '### Komisyon oranı KDV dahil mi?',
      'Bazı tarife listelerinde oran KDV dahil gösterilir. Panel veya komisyon faturasında kullanılan sunumu esas alın; KDV dahil bir oranı kullanıyorsanız aynı komisyon KDV’sini ikinci kez eklemeyin.',
      '### Zarar eden Trendyol ürünü nasıl bulunur?',
      'Satış fiyatından komisyon, ürün maliyeti, kargo, hizmet bedeli, stopaj, reklam ve iade payı düşülmelidir. Toplu kontrol için [Trendyol’da zarar eden ürünleri bulma rehberini](/trendyolda-zarar-eden-urun-nasil-bulunur) inceleyebilirsiniz.',
      'Sonuç olarak 2026 Trendyol komisyon oranlarını tek bir sabit tablo gibi değerlendirmeyin. Doğru oranı panelden alın, bütün giderlerle birlikte hesaplayın ve gerçekleşen faturayla düzenli olarak karşılaştırın.'
    ].join('\n\n')
  },
  {
    slug: 'trendyol-hakedis-hesaplama-2026',
    baslik: 'Trendyol Hakediş Hesaplama 2026: Satıcı Kesintileri ve Net Kâr Farkı',
    ozet: 'Trendyol hakediş hesaplama 2026 rehberi: Komisyon, kargo, hizmet bedeli, stopaj ve iadelerden sonra kalan tutarı ve gerçek net kârı bulun.',
    kapak: '',
    yayinda: true,
    tarih: new Date('2026-10-08T16:00:00Z'),
    guncelleme: new Date('2026-10-08T16:00:00Z'),
    faq: [
      { soru: 'Trendyol hakediş nasıl hesaplanır?', cevap: 'Brüt satış tutarından komisyon, kargo, platform hizmet bedeli, stopaj, iade düzeltmeleri ve diğer finansal kesintiler düşülür. Kesin hesap için Satıcı Panelindeki gerçekleşen finans hareketleri kullanılmalıdır.' },
      { soru: 'Trendyol hakediş ile net kâr aynı şey mi?', cevap: 'Hayır. Hakediş, pazaryeri kesintilerinden sonra satıcıya ödenecek tutardır. Net kârı bulmak için hakedişten ürün maliyeti, reklam, paketleme, personel, muhasebe ve diğer işletme giderleri de düşülmelidir.' },
      { soru: 'Trendyol ödemesi ne zaman yatar?', cevap: 'Ödeme tarihi; ürün veya kategori vadesine, teslim ve iade durumuna, hakediş dönemine ve satıcı koşullarına göre değişebilir. Kesin ödeme tarihi Satıcı Panelindeki ödeme ve finans ekranından kontrol edilmelidir.' },
      { soru: 'Trendyol platform hizmet bedeli hakedişten düşülür mü?', cevap: 'Uygulanan platform hizmet bedeli, Trendyol finans kayıtlarında ayrı bir kesinti faturası olarak görülebilir. Güncel tutar ve vergi bilgisi paneldeki ilgili kayıt ve faturadan alınmalıdır.' }
    ],
    icerik: [
      'Trendyol hakediş hesaplama, satış tutarından pazaryerinin finansal kesintilerini düşerek satıcıya ödenecek tutarı bulma işlemidir. Ancak hakediş ile net kâr aynı şey değildir. Hakediş hesabında komisyon, kargo, platform hizmet bedeli, stopaj ve iadeler görülür; gerçek net kâr için ürün maliyeti, reklam, paketleme ve diğer işletme giderleri de ayrıca düşülmelidir.',
      'Bu rehber 8 Ekim 2026 tarihinde güncellenmiştir. Trendyol’un resmî finans dokümanları esas alınmış, değişebilen tarife ve ödeme koşulları için Satıcı Panelindeki güncel kayıtların kontrol edilmesi önerilmiştir.',
      '## Trendyol hakediş nedir?',
      'Hakediş, vadesi gelen satış ve düzeltme kayıtlarından hesaplanarak satıcıya yapılacak ödemeyi ifade eder. Trendyol’un resmî Cari Hesap Ekstresi dokümanında “PaymentOrder”, vadesi gelen işlemlerden hesaplanan hakediş ödemesi olarak tanımlanır. Aynı finans akışında kesinti faturaları, iadeler, stopaj ve düzeltme kayıtları da ayrı işlem türleriyle izlenebilir.',
      'Bu nedenle sipariş ekranındaki satış toplamı ile bankaya yatan tutarın aynı olması beklenmez. Aradaki farkı anlamak için satışları, vadeyi ve bütün finans hareketlerini aynı dönemde karşılaştırmak gerekir.',
      '## Trendyol hakediş nasıl hesaplanır?',
      'Pratik formül şöyledir: Hakediş = brüt satış tutarı − komisyon ve ilgili vergi etkisi − kargo − platform hizmet bedeli − e-ticaret stopajı − iade ve iptal düzeltmeleri − diğer kesintiler.',
      'Hesapta tahmini oranlar yerine mümkün olduğunca gerçekleşen finans kayıtlarını kullanın. Komisyon oranı ürün kategorisine göre, kargo tutarı paket ve gönderim koşuluna göre, hizmet bedeli ile diğer kalemler ise güncel satıcı koşullarına göre değişebilir.',
      'Resmî [Cari Hesap Ekstresi Entegrasyonu](https://developers.trendyol.com/docs/cari-hesap-ekstresi-entegrasyonu) dokümanı; PaymentOrder, DeductionInvoices, ReturnInvoice, FinancialItem ve Stoppage gibi finansal işlem türlerini ayrı ayrı açıklar. Entegrasyon kullanmayan satıcılar aynı mantıkla Satıcı Panelindeki ödeme, fatura ve finans hareketlerini karşılaştırabilir.',
      '## Hakedişten düşülebilen başlıca Trendyol kesintileri',
      'Bir hakediş döneminde şu kalemlerin tamamı veya bir bölümü görülebilir:',
      '- Ürün kategorisine uygulanan komisyon ve komisyonun vergi etkisi\n- Siparişe veya pakete yansıtılan kargo faturası\n- Platform hizmet bedeli ve ilgili fatura\n- E-ticaret stopajı ve varsa stopaj iptali\n- İade veya iptal nedeniyle oluşan düzeltmeler\n- Kampanya, kupon ya da indirim paylaşımının satıcıya ait kısmı\n- Erken ödeme, virman ve diğer finansal düzeltmeler',
      'Her kalemi kendi adıyla kaydetmek önemlidir. Örneğin platform hizmet bedelini komisyon oranının içine gömmek, daha sonra komisyon faturası ile finans ekstresini karşılaştırmayı zorlaştırır.',
      '## Platform hizmet bedeli nerede görülür?',
      'Trendyol Akademi’de platform hizmet bedelinin ne olduğu ve satıcılara nasıl uygulandığı için ayrı bir eğitim bulunur. Ayrıca Trendyol’un Mart 2026 tarihli finans servisi güncellemesinde bu kayıtların “PlatformServiceFee” alt türüyle filtrelenebildiği belirtilmiştir.',
      'Güncel tutarı internet üzerindeki eski bir rakamdan almak yerine Satıcı Panelindeki kesinti faturası ve ilgili dönemin finans hareketinden alın. Resmî açıklama için [Platform Hizmet Bedeli eğitimini](https://akademi.trendyol.com/TrainingContent?TrainingId=16077) inceleyebilirsiniz.',
      '## 1.000 TL satış için örnek hakediş hesabı',
      'Aşağıdaki rakamlar yalnızca hesap yöntemini göstermek için hazırlanmış örnektir; güncel Trendyol tarifesi değildir:',
      '- Brüt satış: 1.000 TL\n- Komisyon ve ilgili vergi etkisi: 180 TL\n- Kargo kesintisi: 80 TL\n- Platform hizmet bedeli: 13 TL\n- Stopaj: 10 TL\n- İade veya diğer dönem düzeltmesi: 20 TL',
      'Bu örnekte hakediş 1.000 − 180 − 80 − 13 − 10 − 20 = 697 TL olur. Fakat 697 TL net kâr değildir. Ürünün maliyeti 380 TL, siparişe düşen reklam gideri 60 TL ve paketleme gideri 12 TL ise bu üç kalem sonrasında 245 TL kalır. Vergi ve diğer işletme giderleri de işletmenizin gerçek durumuna göre ayrıca değerlendirilmelidir.',
      'Kendi rakamlarınızla hızlı kontrol yapmak için [ücretsiz Trendyol komisyon hesaplama aracını](/trendyol-komisyon-hesaplama) açın. Ürün maliyeti ve hedef kârı birlikte değerlendirmek için [Trendyol maliyet hesaplama aracını](/trendyol-maliyet-hesaplama) kullanın.',
      '## Hakediş ile net kâr arasındaki fark',
      'Hakediş, Trendyol’un finans akışındaki ödenecek tutarı gösterir. Net kâr ise işletmenin bu satıştan gerçekten kazandığı tutardır. Ürün alış veya üretim maliyeti çoğu zaman Trendyol finans ekranında yer almaz. Reklam, paketleme, personel, depo, muhasebe, yazılım ve ortalama iade zararı da hakediş dışında kalan giderler olabilir.',
      'Bu ayrımı yapmazsanız bankaya yatan tutarı kâr zannedebilirsiniz. Sağlıklı takipte üç ayrı rakam tutulur: brüt satış, Trendyol hakedişi ve bütün işletme giderlerinden sonraki net sonuç.',
      '## Trendyol ödemesi neden beklediğinizden farklı yatar?',
      'En sık fark oluşturan nedenler; satışların farklı vadelerde olması, iade veya iptal kaydının başka döneme yansıması, kargo ve hizmet faturalarının ayrı tarihte oluşması, stopaj kaydı ve önceki dönem düzeltmeleridir. Sipariş tarihi ile ödeme tarihini aynı kabul etmek de dönem farkına yol açar.',
      'Ödeme tutarı beklediğinizden farklıysa şu sırayla ilerleyin:',
      '- İlgili PaymentOrder veya ödeme kaydındaki dönemi belirleyin\n- O döneme bağlı satış ve iade hareketlerini listeleyin\n- Komisyon, kargo ve hizmet faturalarını ayrı ayrı eşleştirin\n- Stoppage kayıtlarından stopaj ve iptal hareketlerini kontrol edin\n- Eşleşmeyen FinancialItem veya diğer düzeltmeleri inceleyin',
      'Kargo faturası detayına ulaşmak için Trendyol’un resmî [Kargo Faturası Detayları](https://developers.trendyol.com/docs/kargo-faturas%C4%B1-detaylar%C4%B1) açıklamasından da yararlanabilirsiniz.',
      '## Hakediş mutabakatı için aylık kontrol listesi',
      'Her ödeme döneminde panelden brüt satış, iade, komisyon, kargo, hizmet bedeli, stopaj ve diğer düzeltmeleri dışa aktarın. Bankaya yatan tutarı PaymentOrder toplamıyla karşılaştırın. Ardından ürün maliyeti, reklam ve operasyon giderlerini ekleyerek gerçek net kârı hesaplayın.',
      'Çok sayıda ürününüz varsa Premium üyelikle Trendyol mağazanızı bağlayabilir, ürün bazında komisyon ve maliyetleri toplu inceleyebilirsiniz. Zarar edenleri ayırmak için [Trendyol’da zarar eden ürünleri bulma rehberini](/trendyolda-zarar-eden-urun-nasil-bulunur), bütün giderlerden sonraki sonucu anlamak için [Trendyol net kâr hesaplama sayfasını](/trendyol-net-kar-hesaplama) kullanın.',
      '## Sıkça sorulan sorular',
      '### Trendyol hakediş nasıl hesaplanır?',
      'Satış tutarından komisyon, kargo, hizmet bedeli, stopaj, iade ve diğer kesintiler düşülür. Kesin sonuç için tahmini rakamlar değil, Satıcı Panelindeki gerçekleşen finans hareketleri kullanılmalıdır.',
      '### Trendyol hakediş ile net kâr aynı mı?',
      'Hayır. Net kâr için hakedişten ürün maliyeti, reklam, paketleme ve diğer işletme giderleri de düşülmelidir.',
      '### Trendyol ödemesi ne zaman yatar?',
      'Vade; kategoriye, teslim ve iade durumuna, ödeme dönemine ve satıcı koşullarına göre değişebilir. Kesin tarihi paneldeki ödeme kaydından kontrol edin.',
      '### Platform hizmet bedeli komisyondan ayrı mı?',
      'Finans kayıtlarında platform hizmet bedeli ayrı bir kesinti faturası türü olarak izlenebilir. Bu nedenle komisyona ekleyip tek kalem yapmak yerine ayrı kaydetmek mutabakatı kolaylaştırır.',
      'Sonuç olarak Trendyol hakedişini net kâr olarak değerlendirmeyin. Önce paneldeki gerçekleşen satış ve kesintileri eşleştirin, ardından ürün ve işletme giderlerini ekleyerek ürünün gerçekten ne kazandırdığını hesaplayın.'
    ].join('\n\n')
  }
];

// Kısa süre yayında kalan çakışan editoryal URL'leri eski, kapsamlı yazıya yönlendir.
const RETIRED_EDITORIAL_POSTS = [
  {slug:'trendyol-komisyon-hesaplama-gercek-krinizi-dakikalar-icinde-ogrenin',redirect:'/trendyol-komisyon-hesaplama'},
  {slug:'trendyol-komisyon-hesaplama-gercek-krinizi-ogrenmenin-en-kolay-yolu',redirect:'/trendyol-komisyon-hesaplama'},
  {
    slug: 'trendyol-kargo-ucreti-2026',
    redirect: '/blog/trendyol-kargo-ucreti-2026-desi-hesaplama-ve-kargo-maliyeti-nasil-hesaplanir'
  }
];

// GitHub üzerinden yayın: yalnız doğrulanmış, yayındaki içerikleri mevcut akışa ekle.
// Hatalı dosya ana uygulamayı durdurmaz; mevcut yazılar çalışmaya devam eder.
try {
  const { loadPublishedPosts } = require('./blog-publishing');
  EDITORIAL_POSTS.push(...loadPublishedPosts(
    path.join(__dirname, 'blog-posts.json'),
    [...EDITORIAL_POSTS, ...RETIRED_EDITORIAL_POSTS].map(post => post.slug)
  ));
} catch (err) {
  console.error('Blog dosyası yüklenemedi:', err.message);
}

async function seedEditorialPosts() {
  if (!db) return;
  await Promise.all([
    ...EDITORIAL_POSTS.map(post => db.collection('blog').updateOne(
      { slug: post.slug },
      { $setOnInsert: post },
      { upsert: true }
    )),
    ...RETIRED_EDITORIAL_POSTS.map(post => db.collection('blog').updateOne(
      { slug: post.slug },
      { $set: { yayinda: false, guncelleme: new Date() } }
    ))
  ]);
}

function editorialListItems() {
  return EDITORIAL_POSTS.map(({ icerik, faq, ...post }) => ({ ...post }));
}

function mergeEditorialList(yazilar) {
  const birlesik = new Map(editorialListItems().map(post => [post.slug, post]));
  (yazilar || []).forEach(post => birlesik.set(post.slug, post));
  return Array.from(birlesik.values()).filter(post=>post.yayinda&&!post.deleted&&!RETIRED_EDITORIAL_POSTS.some(retired=>retired.slug===post.slug)).sort((a, b) => new Date(b.tarih) - new Date(a.tarih));
}

// iyzico yapılandırması (resmi npm paketi)
const iyzipay = new Iyzipay({
  apiKey: process.env.IYZICO_API_KEY,
  secretKey: process.env.IYZICO_SECRET,
  uri: 'https://api.iyzipay.com'
});



let db;
let passwordMigrationComplete = false;
const members = createMemberSecurity(() => db);
const {createAccountSecurity,principal,device,same}=require('./account-security');
const protection=createAccountSecurity({
  getDb:()=>db,master:process.env.KH_MEMBER_MFA_KEY,adminPassword:ADMIN_SIFRE,adminSessionId,members,
  adminValid:adminOturumGecerli,origin:adminOriginGecerli,reply:jsonResponse,getBody,
  expireAdmin:res=>res.setHeader('Set-Cookie',adminSessionCookie('',0)),invalidate:req=>customerPanel.invalidate(req)
});
const accessGuard=require('./access-guard').createAccessGuard({getDb:()=>db,reply:jsonResponse,read:getBody,origin:adminOriginGecerli,members,siteKey:process.env.KH_TURNSTILE_SITE_KEY,secret:process.env.KH_TURNSTILE_SECRET,request:fetch});
const customerPanel = require('./customer-panel').createCustomerPanel({
  getDb: () => db, members, protection, fetchImpl: fetch, enabled: process.env.KH_API_PANEL_ENABLED !== 'false'
});
const membershipPage = fs.readFileSync(path.join(__dirname, 'member-page.html'), 'utf8');
const mailbox=require('./verify-email');
async function verifyInbox(email,scope,body,finish,res){
 try{
  const result=await mailbox.verify({db,limited:protection.limited,email,scope,body,finish,
   deliver:(address,code)=>mailbox.sendCode(address,code,RESEND_API_KEY,fetch)});
  if(result.verified)return true;
  const {status,...reply}=result;
  jsonResponse(res,status,reply);
 }catch{jsonResponse(res,503,{error:'Doğrulama hizmetine ulaşılamadı. Lütfen tekrar dene.'})}
 return false;
}
const checkoutPage = fs.readFileSync(path.join(__dirname, 'checkout-page.html'), 'utf8');

// MongoDB bağlantısı. SEO sayfaları ilk deploy isteğinde boş dönmesin diye
// bağlantı sözünü saklıyor ve yalnızca veri gereken public rotalarda kısa süre bekliyoruz.
const dbReady = MongoClient.connect(MONGO_URI).then(async client => {
  db = client.db('karpanel');
  console.log('✅ MongoDB bağlandı!');
  await db.collection('memberSessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await protection.indexes();
  await db.collection('emailChallenges').createIndex({expiresAt:1},{expireAfterSeconds:0});
  const migrated = await migrateLegacyPasswords(db);
  passwordMigrationComplete = true;
  console.log('Üye parola geçişi tamamlandı:', migrated);
  try {
    await seedEditorialPosts();
    console.log('✅ Editoryal blog yazıları hazır!');
  } catch (err) {
    console.error('⚠️ Blog yazısı hazırlama hatası:', err.message);
  }
  return db;
}).catch(err => {
  console.error('❌ MongoDB bağlantı hatası:', err.message);
  return null;
});

async function waitForDb(timeoutMs = 5000) {
  if (db) return db;
  await Promise.race([
    dbReady,
    new Promise(resolve => setTimeout(resolve, timeoutMs))
  ]);
  return db;
}

function corsHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Strict-Transport-Security','max-age=86400');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), usb=()');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, DELETE');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function getBody(req) {
  if (req.khBody) return req.khBody;
  req.khBody = new Promise(resolve => {
    let body = '', tooLarge = false;
    const cap=req.url.startsWith('/bot-kontrol')?4096:/^\/api\/(?:giris|kayit|sifre-|admin\/(?:giris|guvenlik)|member\/guvenlik|odeme-token)/.test(req.url)?16384:10*1024*1024;
    req.on('data', chunk => { if (body.length + chunk.length > cap) tooLarge = true; else if (!tooLarge) body += chunk; });
    req.on('end', () => {
      try { const parsed = JSON.parse(body); resolve(!tooLarge && parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}); }
      catch { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
  return req.khBody;
}
function jsonResponse(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}
function validEmail(email) { return typeof email === 'string' && email.length < 255 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email); }
function validPassword(value) { return typeof value === 'string' && value.length >= 8 && value.length <= 1024; }
async function findMember(email) {
  if (!validEmail(email)) return null;
  return await db.collection('users').findOne({ email: email.trim() }) || db.collection('users').findOne({ email: email.trim().toLowerCase() });
}

// ══════════ BLOG YARDIMCILARI ══════════
const { publicPost } = require('./blog-publishing');
function blogEsc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function blogInlineRender(s){
  const metin = String(s == null ? '' : s);
  const linkRe = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g;
  let sonuc = '', son = 0, eslesme;
  while ((eslesme = linkRe.exec(metin))) {
    sonuc += blogEsc(metin.slice(son, eslesme.index));
    const href = eslesme[2];
    const disLink = /^https?:\/\//i.test(href);
    sonuc += '<a href="' + blogEsc(href) + '"' + (disLink ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' + blogEsc(eslesme[1]) + '</a>';
    son = eslesme.index + eslesme[0].length;
  }
  return sonuc + blogEsc(metin.slice(son));
}

function slugify(s){
  const tr={'ı':'i','İ':'i','ş':'s','Ş':'s','ğ':'g','Ğ':'g','ü':'u','Ü':'u','ö':'o','Ö':'o','ç':'c','Ç':'c'};
  return String(s||'').replace(/[ışğüöçİŞĞÜÖÇ]/g,c=>tr[c]||c).toLowerCase()
    .replace(/[^a-z0-9\s-]/g,'').trim().replace(/\s+/g,'-').replace(/-+/g,'-').slice(0,80) || ('yazi-'+Date.now());
}

// Düz metni güvenli HTML'e çevir: ## başlık, boş satır = paragraf, - liste
function blogIcerikRender(text){
  const bloklar = String(text||'').replace(/\r/g,'').split(/\n\n+/);
  return bloklar.map(b=>{
    b=b.trim(); if(!b) return '';
    if(b.startsWith('### ')) return '<h3>'+blogInlineRender(b.slice(4))+'</h3>';
    if(b.startsWith('## ')) return '<h2>'+blogInlineRender(b.slice(3))+'</h2>';
    const satirlar=b.split('\n');
    if(satirlar.every(l=>/^[-*]\s+/.test(l.trim())))
      return '<ul>'+satirlar.map(l=>'<li>'+blogInlineRender(l.trim().replace(/^[-*]\s+/,''))+'</li>').join('')+'</ul>';
    return '<p>'+blogInlineRender(b).replace(/\n/g,'<br>')+'</p>';
  }).join('\n');
}

function blogTarihTR(d){ try{ return new Date(d).toLocaleDateString('tr-TR',{day:'numeric',month:'long',year:'numeric'}); }catch(e){ return ''; } }

function blogDuzMetin(s){
  return String(s || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#*_>`~\[\]()!-]/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function blogSeoBaslik(baslik){
  const marka = ' | KomisyonHesap';
  const temiz = blogDuzMetin(baslik) || 'Trendyol Satıcı Rehberi';
  const sinir = 60 - marka.length;
  return (temiz.length > sinir ? temiz.slice(0, sinir - 1).trimEnd() + '…' : temiz) + marka;
}

function blogSeoAciklama(yazi){
  const standart = 'Trendyol satıcıları için komisyon, KDV, stopaj ve net kâr hesaplama rehberi.';
  let metin = blogDuzMetin(yazi.ozet || yazi.icerik || yazi.baslik);
  if (metin.length < 80) metin = (metin + ' ' + standart).trim();
  return metin.length > 155 ? metin.slice(0, 152).trimEnd() + '…' : metin;
}

function guvenliJsonLd(veri){
  return JSON.stringify(veri).replace(/</g, '\\u003c');
}

const ADVANTAGE_SLUG = 'trendyol-avantajli-etiket-kr-hesabi-2026-rehberi';
const ADVANTAGE_URL = '/blog/' + ADVANTAGE_SLUG;
const ADVANTAGE_TITLE = 'Trendyol Avantajlı Ürün Etiketi: 3 Teklifte Kâr Hesabı';
const ADVANTAGE_DESCRIPTION = 'Avantajlı, Çok Avantajlı ve Süper Avantajlı tekliflerde fiyat ve komisyon değişince ne kadar kazanırsınız? Üye olmadan üç örnek teklifi karşılaştırın.';
const ADVANTAGE_REVIEWED = '2026-11-09';

function advantageExample() {
  // Illustrative outputs checked against the existing panel calculation.
  // These are not Trendyol rates or actual seller results.
  const offers = [
    ['Avantajlı', '669,00', '15', '76,47', '3,53'],
    ['Çok Avantajlı', '629,00', '12', '64,20', '15,80'],
    ['Süper Avantajlı', '589,00', '10', '45,02', '34,98']
  ];
  return `<section class="adv-example" id="teklif-karsilastirma" aria-labelledby="adv-example-title">
    <p class="adv-kicker">Örnek ürün · Üyelik gerekmez</p>
    <h2 id="adv-example-title">Aynı ürün, üç etiket teklifi</h2>
    <p>Örnek ürünün alış fiyatı <strong>375 TL</strong>, kargosu <strong>82 TL</strong>. Etiketsiz satışta <strong>699 TL</strong> fiyat ve <strong>%18</strong> komisyonla hesaplanan kâr <strong>80,00 TL</strong>.</p>
    <ul class="adv-grid">${offers.map(([name, price, rate, profit, loss]) => `<li>
      <h3>${name}</h3>
      <dl><div><dt>Satış fiyatı</dt><dd>${price} TL</dd></div><div><dt>Komisyon</dt><dd>%${rate}</dd></div><div class="adv-profit"><dt>Ürün başına kâr</dt><dd>${profit} TL</dd></div></dl>
      <p>Etiketsiz satışa göre ${loss} TL daha az.</p>
    </li>`).join('')}</ul>
    <p>Bu örnekte komisyon düştüğü hâlde fiyat indirimi daha ağır basıyor. Süper Avantajlı seçenekte aynı toplam ürün kârına ulaşmak için yaklaşık <strong>%78 daha fazla adet</strong> satmanız gerekir.</p>
    <details><summary>Örneğin hesaplama varsayımları</summary><p>Tutarlar örnektir, güncel Trendyol tarifesi değildir. Hesapta %20 KDV varsayımı, 13,19 TL örnek hizmet bedeli ve %1 stopaj kesintisi kullanılmıştır. Reklam, iade ve paketleme giderleri örneğe dahil değildir. Kendi fiyat ve komisyonunuzu Satıcı Paneli’nden kontrol edin. Etiketin çalışma biçimi hakkında <a href="https://www.rekabet.gov.tr/Karar?kararId=9fe77862-b880-499e-9c37-a2969d6d0b98">Rekabet Kurumu kararının 227. paragrafına</a> bakabilirsiniz.</p></details>
    <a class="adv-trial" href="/?kayit=1&amp;from=advantage_example" onclick="if(typeof gtag==='function')gtag('event','advantage_trial_click')">Premium hesap oluştur →</a>
  </section>
  <style>
  .adv-example{margin:24px 0 32px;padding:clamp(14px,4vw,25px);border:1px solid #e7d9cb;border-radius:16px;background:#fff;scroll-margin-top:95px}
  .adv-example>p{margin:9px 0;color:#56483c}.adv-example .adv-kicker{font-size:.8rem;font-weight:750;color:#82410e}
  .adv-example h2{font-size:clamp(1.3rem,4.2vw,1.65rem);line-height:1.2}.adv-grid{list-style:none;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:17px 0;padding:0}
  .adv-grid li{background:#fbf7f1;border:1px solid #eee1d3;border-radius:11px;padding:13px;min-width:0}.adv-grid h3{font-size:.94rem}.adv-grid dl{margin-top:8px}
  .adv-grid dl div{display:flex;justify-content:space-between;flex-wrap:wrap;gap:3px 7px}.adv-grid dt,.adv-grid li p{font-size:.79rem;color:#615246}.adv-grid dd{font-size:.83rem;font-weight:700;white-space:nowrap}
  .adv-grid .adv-profit{border-top:1px solid #e6dacf;margin-top:7px;padding-top:8px;align-items:baseline}.adv-grid .adv-profit dd{font-size:1.13rem;color:#12613e}.adv-grid li p{margin-top:6px}
  .adv-example details{margin:12px 0;font-size:.87rem}.adv-example summary{cursor:pointer;font-weight:700}.adv-example details p{margin:7px 0}
  .adv-trial{display:inline-flex;align-items:center;min-height:44px;background:#9b4107;color:#fff;padding:8px 14px;border-radius:8px;font-weight:750}
  @media(max-width:660px){.adv-grid{grid-template-columns:minmax(0,1fr)}}
  </style>`;
}

const BLOG_HEAD = (title, desc, canonical, extra='', ogType='article') => `<!DOCTYPE html><html lang="tr"><head>
<script src="/privacy.js"></script>
<script defer src="/seller-sharing.js"></script>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${blogEsc(title)}</title>
<meta name="description" content="${blogEsc(desc)}">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
<link rel="canonical" href="${blogEsc(canonical)}">
<link rel="alternate" hreflang="tr" href="${blogEsc(canonical)}"><link rel="alternate" hreflang="x-default" href="${blogEsc(canonical)}">
<link rel="icon" href="/logo.png">
<meta property="og:type" content="${blogEsc(ogType)}"><meta property="og:site_name" content="KomisyonHesap"><meta property="og:locale" content="tr_TR">
<meta property="og:title" content="${blogEsc(title)}"><meta property="og:description" content="${blogEsc(desc)}"><meta property="og:url" content="${blogEsc(canonical)}">
<meta property="og:image" content="https://komisyonhesap.com/og-image.png"><meta property="og:image:alt" content="KomisyonHesap - Trendyol satıcı araçları">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${blogEsc(title)}"><meta name="twitter:description" content="${blogEsc(desc)}"><meta name="twitter:image" content="https://komisyonhesap.com/og-image.png">
${canonical.endsWith(ADVANTAGE_URL) ? '' : `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">`}
${extra}
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Inter',system-ui,sans-serif;color:#2A211A;background:#FBF7F1;-webkit-font-smoothing:antialiased;line-height:1.65}
a{color:#E0640C;text-decoration:none}a:hover{text-decoration:underline}
.bnav{position:sticky;top:0;z-index:10;background:rgba(251,247,241,.9);backdrop-filter:blur(10px);border-bottom:1px solid rgba(0,0,0,.07)}
.bnav-in{max-width:900px;margin:0 auto;padding:16px 24px;display:flex;align-items:center;justify-content:space-between}
.blogo{display:flex;align-items:center;gap:9px;font-family:'Plus Jakarta Sans',sans-serif;font-weight:800;font-size:18px;color:#2A211A}
.blogo .i{width:32px;height:32px;border-radius:9px;background:linear-gradient(135deg,#FF9A42,#E0640C);display:flex;align-items:center;justify-content:center;color:#fff;font-size:16px}
.blogo em{color:#E0640C;font-style:normal}
.bnav-cta{padding:9px 18px;border-radius:10px;background:linear-gradient(180deg,#FF9A42,#F27A1A);color:#fff!important;font-weight:700;font-size:14px;text-decoration:none!important}
.bwrap{max-width:820px;margin:0 auto;padding:48px 24px 80px}
.bfoot{border-top:1px solid rgba(0,0,0,.07);text-align:center;padding:28px;color:#8A7B6B;font-size:13px}
.bfoot a{color:#8A7B6B}
</style></head><body>
<nav class="bnav"><div class="bnav-in">
<a class="blogo" href="/"><span class="i">k</span>komisyon<em>hesap</em></a>
<a class="bnav-cta" href="/trendyol-komisyon-hesaplama">Ücretsiz Hesapla →</a>
</div></nav>`;

const BLOG_FOOT = `<footer class="bfoot">© ${new Date().getFullYear()} komisyonhesap · <a href="/">Ana Sayfa</a> · <a href="/trendyol-komisyon-hesaplama">Trendyol Komisyon Hesaplama</a> · <a href="/trendyol-maliyet-hesaplama">Trendyol Maliyet Hesaplama</a> · <a href="/blog">Blog</a> · <a href="https://www.instagram.com/komisyonhesap/" target="_blank" rel="noopener">Instagram</a></footer></body></html>`;



const ADMIN_SESSION_COOKIE='__Host-kh_admin';
const ADMIN_SESSION_MS=12*60*60*1000;
const adminSessionKeyVersion=crypto.createHash('sha256').update(ADMIN_SIFRE).digest('hex');
function adminSessionId(req){
  const cookie=(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(ADMIN_SESSION_COOKIE+'='));
  const token=cookie?cookie.slice(ADMIN_SESSION_COOKIE.length+1):'';
  return /^[a-f0-9]{64}$/.test(token)?crypto.createHash('sha256').update(token).digest('hex'):null;
}
function adminSessionCookie(token,maxAge){return ADMIN_SESSION_COOKIE+'='+token+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+maxAge;}
async function adminOturumGecerli(req){
  const id=adminSessionId(req);if(!id||!db)return false;
  try{return !!(await db.collection('adminSessions').findOne({_id:id,keyVersion:adminSessionKeyVersion,expiresAt:{$gt:new Date()}}));}
  catch(e){console.error('Admin oturum doğrulama hatası');return false;}
}
function adminOriginGecerli(req){
  if(req.headers['sec-fetch-site']==='cross-site')return false;
  if(!req.headers.origin)return true;
  try{return new URL(req.headers.origin).host===req.headers.host;}catch(e){return false;}
}

const server = http.createServer(async (req, res) => {
  corsHeaders(res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204); res.end(); return;
  }

  const parsed = url.parse(req.url, true);
  if (parsed.pathname === '/panel' || parsed.pathname === '/panel/' || parsed.pathname.startsWith('/_api/') || parsed.pathname === '/api/customer-panel/exchange') {
    if (!db && !await waitForDb()) { jsonResponse(res, 503, {error: 'Üyelik hizmeti hazırlanıyor. Lütfen tekrar deneyin.'}); return; }
  }
  try{
    if(await accessGuard.check(req,res,parsed))return;
    if(accessGuard.enabled&&['/admin','/admin/login','/panel-giris'].includes(parsed.pathname)&&!await adminOturumGecerli(req)&&!await accessGuard.valid(req,'admin')){
      res.writeHead(303,{Location:'/bot-kontrol?next=admin','Cache-Control':'no-store'});res.end();return;
    }
  }catch{jsonResponse(res,503,{error:'Güvenlik kontrolü tamamlanamadı.'});return;}
  // Reject writes issued from a tab belonging to a different signed-in session.
  const view = req.headers['x-kh-view'];
  if (view && parsed.pathname!=='/api/admin/guvenlik' && (parsed.pathname.startsWith('/_api/') || parsed.pathname.startsWith('/api/')) && view !== members.viewId(req)) {
    res.setHeader('X-KH-Session','changed');
    jsonResponse(res,409,{error:'Oturum değişti. Sayfayı yeniden açın.'});return;
  }
  const securityPage=parsed.pathname==='/hesap-guvenligi'||parsed.pathname==='/admin/guvenlik';
  if(securityPage||['/api/member/guvenlik','/api/admin/guvenlik'].includes(parsed.pathname)){
    const admin=parsed.pathname.includes('/admin/');
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('X-Robots-Tag','noindex,nofollow,noarchive');
    if(!db&&!await waitForDb()){jsonResponse(res,503,{error:'İşlem şu anda kullanılamıyor.'});return;}
    if(!securityPage){await protection.handle(req,res,admin);return;}
    if(!['GET','HEAD'].includes(req.method)){jsonResponse(res,405,{error:'Geçersiz işlem.'});return;}
    const valid=admin?await adminOturumGecerli(req):await members.member(req);
    if(!valid){res.writeHead(303,{Location:admin?'/admin':'/?panel=api'});res.end();return;}
    const view=admin?crypto.createHash('sha256').update('admin-view/'+adminSessionId(req)).digest('hex'):members.viewId(req);
    const page=fs.readFileSync(path.join(__dirname,'security-center.html'),'utf8')
      .replace('__GUARD__',admin?'':'<script src="/member-session.js" data-private="security" data-view="'+view+'"></script>')
      .replace('__VIEW__',view).replace('__AREA__',admin?'admin':'member').replace('__BACK__',admin?'/admin':'/uyelik');
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
    res.end(req.method==='HEAD'?undefined:page);return;
  }
  if (await customerPanel(req, res, parsed.pathname)) return;
  if (parsed.pathname.startsWith('/api/urunler/')) {
    jsonResponse(res, 410, { error: 'Dosyadan ürün aktarımı kaldırıldı. Mağazanızı panelden bağlayın.' }); return;
  }
  if(parsed.pathname==='/demo'&&(req.method==='GET'||req.method==='HEAD')){
    const demo=fs.readFileSync(path.join(__dirname,'demo.html'),'utf8');
    const nonce=crypto.randomBytes(18).toString('base64');
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
      'Content-Security-Policy':"default-src 'none'; img-src 'self'; script-src 'nonce-"+nonce+"'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      'X-Robots-Tag':'noindex, follow','Referrer-Policy':'no-referrer'});
    res.end(req.method==='HEAD'?undefined:demo.replace('<script>','<script nonce="'+nonce+'">'));return;
  }
  const privatePaths = ['/uyelik', '/admin', '/api/', '/health', '/odeme', '/panel-giris', '/sifre-sifirla'];
  if (privatePaths.some(p => parsed.pathname === p || parsed.pathname.startsWith(p))) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  }

  if ((parsed.pathname === '/member-session.js' || parsed.pathname === '/security-center.js' || parsed.pathname === '/confirm-operation.js' || parsed.pathname === '/privacy.js' || parsed.pathname === '/seller-sharing.js' || parsed.pathname === '/legal-content.js') && (req.method === 'GET' || req.method === 'HEAD')) {
    const body = parsed.pathname === '/legal-content.js' ? 'window.KH_POLICY_CONTENT=' + JSON.stringify(legal.policies) + ';' : fs.readFileSync(path.join(__dirname, parsed.pathname.slice(1)));
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : body); return;
  }
  if (parsed.pathname === '/downloads/trendyol-kar-hesaplama-ornek.xlsx' && (req.method === 'GET' || req.method === 'HEAD')) {
    const body = fs.readFileSync(path.join(__dirname, 'downloads/trendyol-kar-hesaplama-ornek.xlsx'));
    res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="trendyol-kar-hesaplama-ornek.xlsx"', 'Content-Length': body.length, 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, follow' });
    res.end(req.method === 'HEAD' ? undefined : body); return;
  }
  if (parsed.pathname.startsWith('/yasal/') && (req.method === 'GET' || req.method === 'HEAD')) {
    const body = legal.page(parsed.pathname.slice('/yasal/'.length));
    res.writeHead(body ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex, follow' });
    res.end(req.method === 'HEAD' ? undefined : body || 'Sayfa bulunamadı'); return;
  }
  if(parsed.pathname.startsWith('/api/admin/')||parsed.pathname==='/admin'||parsed.pathname==='/admin/login'||parsed.pathname==='/panel-giris'){
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('Content-Security-Policy',"object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  }
  if (parsed.pathname === '/api/member/cikis') {
    if (req.method !== 'POST') { jsonResponse(res,405,{error:'Geçersiz işlem.'});return; }
    if (!adminOriginGecerli(req)) { jsonResponse(res,403,{error:'İstek kaynağı doğrulanamadı.'});return; }
    try {
      if (!db && !await waitForDb()) throw Error('database_unavailable');
      const exiting=await members.member(req).catch(()=>null);
      await members.logout(req,res);
      if(exiting)await protection.audit(principal(exiting),'logout',req);
      customerPanel.invalidate(req);
      jsonResponse(res,200,{ok:true});
    } catch { jsonResponse(res,503,{error:'Çıkış tamamlanamadı. Tekrar deneyin.'}); }
    return;
  }
  if (parsed.pathname === '/api/member/durum') {
    if (req.method!=='GET') {jsonResponse(res,405,{error:'Geçersiz işlem.'});return;}
    try {
      if (!db && !await waitForDb()) throw Error('database_unavailable');
      const user=await members.member(req);
      if(!user&&accessGuard.enabled&&!await accessGuard.valid(req,'member')){
        jsonResponse(res,200,{active:false,checkRequired:true});return;
      }
      const notice=user&&view?await protection.notice(user).catch(()=>null):null;
      jsonResponse(res,200,user?{...(notice?{notice}:{}),active:true,panelAccess:paidPanelAccess(user),view:members.viewId(req),expiresAt:req.memberExpiresAt}:{active:false});
    } catch {jsonResponse(res,503,{error:'Oturum kontrol edilemedi.'});}
    return;
  }
  const memberPaths = ['/api/member/eposta', '/api/fatura/kaydet', '/api/odeme-token', '/api/sifre-degistir', '/uyelik', '/api/member/oturum', '/api/member/satin-alma-olcumu', '/api/member/veri-talebi', '/api/member/odeme-onay', '/odeme'];
  if (memberPaths.includes(parsed.pathname)) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.method !== 'HEAD' && !adminOriginGecerli(req)) { jsonResponse(res, 403, { error: 'İstek kaynağı doğrulanamadı' }); return; }
    if (!db && !await waitForDb()) { jsonResponse(res,503,{error:'Hizmet hazırlanıyor.'});return; }
    req.member = await members.member(req);
    if (!req.member) {
      if (['/uyelik','/odeme'].includes(parsed.pathname)) { res.writeHead(303, { Location: '/?panel=api' }); res.end(); }
      else jsonResponse(res, 401, { error: 'Güvenli oturum için yeniden giriş yapın' });
      return;
    }
    const suppliedEmail = parsed.query.email;
    if (suppliedEmail !== undefined && suppliedEmail !== req.member.email) { jsonResponse(res, 403, { error: 'Bu hesaba erişim yetkiniz yok' }); return; }
    parsed.query.email = req.member.email;
    if (parsed.pathname === '/uyelik' || parsed.pathname === '/odeme') {
      if (!['GET','HEAD'].includes(req.method)) { jsonResponse(res,405,{error:'Geçersiz işlem.'}); return; }
      if (parsed.pathname === '/odeme' && paidPanelAccess(req.member)) {
        res.writeHead(303,{Location:'/panel'});res.end();return;
      }
      if (parsed.pathname === '/uyelik' || parsed.query.devam !== '1') {
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-Frame-Options':'DENY'});
        res.end(req.method==='HEAD'?undefined:membershipPage.replace('__MEMBER_VIEW__',members.viewId(req)));return;
      }
    }
    if (parsed.pathname === '/odeme' || parsed.pathname === '/api/odeme-token') {
      if(!req.member.emailVerifiedAt&&!paidPanelAccess(req.member)){
        if(parsed.pathname==='/odeme'){res.writeHead(303,{Location:'/odeme'});res.end()}
        else jsonResponse(res,403,{verifyEmail:true,error:'Ödemeden önce e-posta adresini doğrula.'});
        return;
      }
      if (paidPanelAccess(req.member)) {jsonResponse(res,409,{error:'Üyeliğiniz zaten aktif.'});return;}
      const c = req.member.checkoutConsent;
      if (!c || c.version !== legal.VERSION || !(new Date(c.acceptedAt).getTime() >= Date.now() - 30 * 60000 && new Date(c.acceptedAt).getTime() <= Date.now())) {
        if (parsed.pathname === '/odeme') { res.writeHead(302, { Location: '/odeme' }); res.end(); }
        else jsonResponse(res, 400, { error: 'Ödeme öncesi güncel belgeleri inceleyip kabul edin' });
        return;
      }
    }

    if (req.method === 'POST') {
      const body = await getBody(req);
      if (body.email !== undefined && body.email !== req.member.email) { jsonResponse(res, 403, { error: 'Bu hesaba erişim yetkiniz yok' }); return; }
      body.email = req.member.email;
    }
  }
  if (parsed.pathname === '/api/member/oturum' && req.method === 'GET') { jsonResponse(res, 200, { user: publicMember(req.member) }); return; }
  if (parsed.pathname === '/api/member/satin-alma-olcumu' && req.method === 'GET') {
    // Only the provider-verified, account-owned receipt can produce a purchase event.
    const receipt = req.member.iyzicoPaymentId && await db.collection('paymentReceipts').findOne({ _id: req.member.iyzicoPaymentId, email: req.member.email });
    const total = Number(receipt && receipt.total), paidTotal = Number(receipt && receipt.paidTotal);
    const age = Date.now() - new Date(receipt && receipt.paidAt).getTime();
    if (!receipt || receipt.currency !== 'TRY' || !Number.isFinite(total) || total <= 0 || !Number.isFinite(paidTotal) || paidTotal < total || !Number.isFinite(age) || age < 0 || age > 48 * 3600000) {
      jsonResponse(res, 200, { purchase: null }); return;
    }
    // Annual software subscription: advertised gross price includes 20% VAT.
    const value = Math.round(total / 1.2 * 100) / 100;
    const transactionId = 'kh_' + crypto.createHash('sha256').update('KomisyonHesap analytics receipt:' + String(receipt._id)).digest('hex').slice(0, 32);
    jsonResponse(res, 200, { purchase: { transactionId, currency: 'TRY', value, tax: Math.round((total - value) * 100) / 100, total } }); return;
  }
  if(parsed.pathname==='/api/member/eposta'&&req.method==='POST'){
    if(req.member.emailVerifiedAt){jsonResponse(res,200,{verified:true});return}
    if(!members.allow(req,'verify-member',15)){jsonResponse(res,429,{error:'Bir süre sonra tekrar dene.'});return}
    const body=await getBody(req);
    if(!await verifyInbox(req.member.email,'checkout/'+String(req.member._id),body,body.finish===true,res))return;
    await db.collection('users').updateOne({_id:req.member._id,email:req.member.email},{$set:{emailVerifiedAt:new Date()}});
    jsonResponse(res,200,{verified:true});return;
  }
  if (parsed.pathname === '/api/member/odeme-onay' && req.method === 'POST') {
    if(!req.member.emailVerifiedAt){jsonResponse(res,403,{verifyEmail:true,error:'Önce e-posta adresini doğrula.'});return}
    const body = await getBody(req);
    if (body.version !== legal.VERSION) { jsonResponse(res, 400, { error: 'Güncel belgeleri inceleyip kabul edin' }); return; }
    const consent = { version: legal.VERSION, acceptedAt: new Date(), product: 'KomisyonHesap Premium 365 gün', total: 1500, currency: 'TRY' };
    await db.collection('users').updateOne({ _id: req.member._id }, { $set: { checkoutConsent: consent } });
    await db.collection('legalAcceptances').insertOne({ email: req.member.email, ...consent, documents: { onbilgi: legal.policies.onbilgi, mesafeli: legal.policies.mesafeli, teslimat: legal.policies.teslimat } });
    jsonResponse(res, 200, { ok: true }); return;
  }
  if (parsed.pathname === '/api/member/veri-talebi' && req.method === 'POST') {
    const body = await getBody(req);
    if (!['silme', 'erisim', 'duzeltme'].includes(body.tip)) { jsonResponse(res, 400, { error: 'Geçerli bir talep türü seçin' }); return; }
    const ticket = crypto.randomBytes(12).toString('hex');
    await db.collection('privacyRequests').insertOne({ ticket, email: req.member.email, tip: body.tip, aciklama: String(body.aciklama || '').slice(0, 3000), status: 'bekliyor', createdAt: new Date() });
    jsonResponse(res, 200, { ok: true, ticket }); return;
  }
  if (['/api/kayit', '/api/kayit/dogrula', '/api/giris', '/api/sifre-sifirla-mail', '/api/sifre-sifirla-token'].includes(parsed.pathname) && req.method === 'POST') {
    if (!adminOriginGecerli(req)) { jsonResponse(res, 403, { error: 'İstek kaynağı doğrulanamadı' }); return; }
    if (!members.allow(req, parsed.pathname, parsed.pathname.includes('sifirla-mail') ? 4 : 15)) { jsonResponse(res, 429, { error: 'Çok fazla deneme yapıldı. Bir süre sonra tekrar deneyin' }); return; }
  }

  if (parsed.pathname === '/guvenlik') {
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  }
  // Public-only immutable assets and precompressed pages; private routes stay untouched.
  if (servePublicAssets(req, res, parsed.pathname)) return;

  // Ana sayfa
  if (parsed.pathname === '/' || parsed.pathname === '/index.html') {
    const filePath = path.join(__dirname, 'karpanel.html');
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); res.end('karpanel.html bulunamadi'); return; }
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=60, stale-while-revalidate=300'
      });
      res.end(data);
    });
    return;
  }

  // SEO landing page: Trendyol komisyon hesaplama
  if (parsed.pathname === '/trendyol-komisyon-hesaplama' || parsed.pathname === '/trendyol-komisyon-hesaplama/') {
    const filePath = path.join(__dirname, 'trendyol-komisyon-hesaplama.html');
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); res.end('Sayfa bulunamadi'); return; }
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=300'
      });
      res.end(data);
    });
    return;
  }

  // SEO content cluster pages
  const seoPages = {
    '/trendyol-maliyet-hesaplama': 'trendyol-maliyet-hesaplama.html',
    '/trendyol-net-kar-hesaplama': 'trendyol-net-kar-hesaplama.html',
    '/trendyol-stopaj-hesaplama': 'trendyol-stopaj-hesaplama.html',
    '/trendyolda-zarar-eden-urun-nasil-bulunur': 'trendyolda-zarar-eden-urun-nasil-bulunur.html'
  };
  const seoPath = parsed.pathname.replace(/\/$/, '');
  if (seoPages[seoPath]) {
    const filePath = path.join(__dirname, seoPages[seoPath]);
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); res.end('Sayfa bulunamadi'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
      res.end(data);
    });
    return;
  }

  // robots.txt
  if (parsed.pathname === '/robots.txt') {
    fs.readFile(path.join(__dirname, 'robots.txt'), (err, data) => {
      if (err) { res.writeHead(500); res.end('robots.txt okunamadi'); return; }
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
      res.end(data);
    });
    return;
  }

  // Yapay zekâ sistemleri için site özeti
  if (parsed.pathname === '/llms.txt') {
    fs.readFile(path.join(__dirname, 'llms.txt'), (err, data) => {
      if (err) { res.writeHead(500); res.end('llms.txt okunamadi'); return; }
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
      res.end(data);
    });
    return;
  }

  // sitemap.xml
  if (parsed.pathname === '/sitemap.xml') {
    let yazilar = editorialListItems();
    try {
      await waitForDb();
      if (db) {
        const dbYazilari = await db.collection('blog').find({}).project({ slug: 1, guncelleme: 1, tarih: 1, yayinda: 1, deleted: 1 }).sort({ tarih: -1 }).toArray();
        yazilar = mergeEditorialList(dbYazilari);
      }
    } catch (e) {}
    const blogUrls = yazilar.map(y => `<url><loc>https://komisyonhesap.com/blog/${blogEsc(y.slug)}</loc><lastmod>${[new Date(y.guncelleme || y.tarih).toISOString().split('T')[0], y.slug === ADVANTAGE_SLUG ? ADVANTAGE_REVIEWED : ''].sort().pop()}</lastmod><changefreq>monthly</changefreq><priority>0.7</priority></url>`).join('');
    const sitemap = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://komisyonhesap.com/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url><url><loc>https://komisyonhesap.com/trendyol-komisyon-hesaplama</loc><changefreq>weekly</changefreq><priority>0.95</priority></url><url><loc>https://komisyonhesap.com/trendyol-maliyet-hesaplama</loc><changefreq>weekly</changefreq><priority>0.95</priority></url><url><loc>https://komisyonhesap.com/trendyol-net-kar-hesaplama</loc><changefreq>weekly</changefreq><priority>0.9</priority></url><url><loc>https://komisyonhesap.com/trendyol-stopaj-hesaplama</loc><changefreq>monthly</changefreq><priority>0.85</priority></url><url><loc>https://komisyonhesap.com/trendyolda-zarar-eden-urun-nasil-bulunur</loc><changefreq>monthly</changefreq><priority>0.85</priority></url><url><loc>https://komisyonhesap.com/blog</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>${blogUrls}</urlset>`;
    res.writeHead(200, { 'Content-Type': 'application/xml' });
    res.end(sitemap);
    return;
  }

  // Health check
  if (parsed.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', mongo: db ? 'connected' : 'disconnected', securityVersion: '2026-11-18', passwordMigrationComplete }));
    return;
  }

  // Logo
  if (parsed.pathname === '/logo.png' || parsed.pathname === '/og-image.png') {
    const imgBuffer = Buffer.from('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', 'base64');
    res.writeHead(200, {'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400'});
    res.end(imgBuffer);
    return;
  }
  // ── KULLANICI API ──

  if (['/api/kayit','/api/kayit/dogrula'].includes(parsed.pathname) && req.method === 'POST') {
    const body = await getBody(req);
    if (typeof body.ad !== 'string' || !body.ad.trim() || body.ad.length > 200 || !validEmail(body.email) || !validPassword(body.sifre)) { jsonResponse(res, 400, { error: 'Ad, geçerli e-posta ve en az 8 karakterli şifre gerekli' }); return; }
    if (!db) { jsonResponse(res, 503, { error: 'Hizmet hazırlanıyor. Lütfen tekrar deneyin' }); return; }
    if (await findMember(body.email)) { jsonResponse(res, 400, { error: 'Bu e-posta zaten kayıtlı' }); return; }
    if (body.termsVersion !== legal.VERSION) { jsonResponse(res, 400, { error: 'Kullanım koşullarını okuyup kabul edin' }); return; }
    const email=body.email.trim().toLowerCase();
    if(!await verifyInbox(email,'signup',body,parsed.pathname==='/api/kayit/dogrula',res))return;
    const user = { ad: body.ad.trim(), email, emailVerifiedAt:new Date(), passwordHash: await hashPassword(body.sifre), premium: false, kayitTarihi: new Date(), odemeTarihi: null, uyelikBitis: null, loginCount: 0, termsVersion: body.termsVersion, termsAcceptedAt: new Date(), privacyNoticeVersion: '2026-11-18' };
    const inserted = await db.collection('users').insertOne(user); user._id = inserted.insertedId;
    customerPanel.invalidate(req);
    await members.issue(req, res, user, false);
    await protection.audit(principal(user),"join",req);
    jsonResponse(res, 200, { ok: true, user: publicMember(user) }); return;
  }
  if (parsed.pathname === '/api/giris' && req.method === 'POST') {
    const body = await getBody(req);
    if (!db) { jsonResponse(res, 503, { error: 'Hizmet hazırlanıyor. Lütfen tekrar deneyin' }); return; }
    const user = await findMember(body.email);
    try{
      if(user && await protection.limited('login',principal(user),20)){jsonResponse(res,429,{error:'Çok fazla deneme. Lütfen daha sonra tekrar deneyin.'});return;}
      if (!(await checkPassword(db, user, body.sifre))) {
        if(user)await protection.audit(principal(user),'denied',req);
        jsonResponse(res,401,{error:'E-posta veya şifre hatalı'});return;
      }
      if(!await protection.loginFactor(principal(user),req,res,body.code))return;
    }catch{jsonResponse(res,503,{error:'Giriş doğrulanamadı.'});return;}
    await db.collection('users').updateOne({ _id: user._id }, { $inc: { loginCount: 1 } });
    customerPanel.invalidate(req);
    await members.issue(req, res, user, body.remember === true);
    await protection.audit(principal(user),'login',req);
    jsonResponse(res, 200, { ok: true, user: publicMember(user) }); return;
  }

  // Fatura bilgilerini kaydet
  if (parsed.pathname === '/api/fatura/kaydet' && req.method === 'POST') {
    const body = await getBody(req);
    const { email, fatura } = body;
    if (!db || !email) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Geçersiz istek' })); return; }
    if (!fatura || typeof fatura!=='object' || Array.isArray(fatura)) {jsonResponse(res,400,{error:'Geçersiz fatura.'});return;}
    const clean=Object.fromEntries(['ad','tc','vkn','vd','tel','il','ilce','adres','email'].filter(k=>typeof fatura[k]==='string').map(k=>[k, fatura[k].trim().slice(0,500)]));
    try { await db.collection('users').updateOne({ _id:req.member._id }, { $set: { fatura: clean } }); }
    catch { jsonResponse(res,503,{error:'Bilgiler kaydedilemedi.'});return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  // Ödeme yap
  // ── iyzico Checkout Form Token Al ──
  if (parsed.pathname === '/api/odeme-token' && req.method === 'POST') {
    const body = await getBody(req);
    const user = req.member;
    const email = user.email;
    const field = val => typeof val === 'string' ? val.trim().replace(/\s+/g,' ') : '';
    const ad = field(body.ad);
    const adParts = ad.split(' ');
    const lastName = adParts.pop();
    const firstName = adParts.join(' ');
    const identityNumber = field(body.faturaTc);
    const phone = field(body.faturaTel).replace(/[\s()-]/g,'').replace(/^(?:\+?90|0)/,'');
    const company=body.invoiceType==='company';
    const companyName=field(body.companyName),vkn=field(body.companyTax),vd=field(body.taxOffice);
    if(company&&(!companyName||companyName.length>180||!/^\d{10}$/.test(vkn)||!vd||vd.length>120)){
      jsonResponse(res,422,{error:'Fatura unvanı, 10 haneli vergi numarası ve vergi dairesini kontrol et.'});return;
    }
    const buyerCity = field(body.faturaIl);
    const buyerAddress = field(body.faturaAdres);
    if (!firstName || !lastName || ad.length > 100) {
      jsonResponse(res,422,{error:'Alıcının adını ve soyadını birlikte girin.'});return;
    }
    if (!/^[1-9]\d{10}$/.test(identityNumber) || identityNumber==='11111111110') {
      jsonResponse(res,422,{error:'11 haneli T.C. kimlik numaranızı kontrol edin.'});return;
    }
    if (!/^5\d{9}$/.test(phone) || phone==='5000000000') {
      jsonResponse(res,422,{error:'Cep telefonu numaranızı kontrol edin.'});return;
    }
    if (!buyerCity || buyerCity.length>90 || buyerAddress.length<5 || buyerAddress.length>500) {
      jsonResponse(res,422,{error:'İl ve açık adres bilgilerinizi kontrol edin.'});return;
    }
    const ip = field(req.headers['x-forwarded-for']).split(',')[0].trim() || req.socket.remoteAddress;
    if (!ip) {jsonResponse(res,503,{error:'Bağlantı doğrulanamadı. Lütfen tekrar deneyin.'});return;}
    const gsmNumber = '+90'+phone;
    const callbackUrl = 'https://komisyonhesap.com/api/odeme-callback';

    const request = {
      locale: 'tr',
      conversationId: 'kp_' + crypto.randomBytes(16).toString('hex'),
      price: '1500.00',
      paidPrice: '1500.00',
      currency: 'TRY',
      basketId: 'kp_basket_' + Date.now(),
      paymentGroup: 'PRODUCT',
      callbackUrl: callbackUrl,
      enabledInstallments: [1, 2, 3, 6, 9],
      buyer: {
        id: user._id ? user._id.toString() : email,
        name: firstName,
        surname: lastName,
        gsmNumber: gsmNumber,
        email: email,
        identityNumber: identityNumber,
        registrationAddress: buyerAddress,
        ip,
        city: buyerCity,
        country: 'Turkey'
      },
      billingAddress: {
        contactName: company?companyName:ad,
        city: buyerCity,
        country: 'Turkey',
        address: buyerAddress
      },
      basketItems: [
        {
          id: 'karpanel_premium',
          name: 'komisyonhesap Premium Yillik Uyelik',
          category1: 'Yazilim',
          itemType: 'VIRTUAL',
          price: '1500.00'
        }
      ]
    };

    iyzipay.checkoutFormInitialize.create(request, async function(err, result) {
      const fail = () => jsonResponse(res,502,{error:'iyzico ödeme ekranı hazırlanamadı. Bilgilerinizi kontrol edip tekrar deneyin.'});
      if (err || result?.status!=='success' || typeof result.token!=='string' || !result.token || result.token.length>1024) {
        console.error('iyzico ödeme formu hazırlanamadı');
        fail();return;
      }
      let page;
      if (result.paymentPageUrl) {
        try {
          const url = new URL(result.paymentPageUrl);
          if (url.protocol!=='https:' || url.username || url.password || !/(^|\.)(iyzipay|iyzico)\.com$/i.test(url.hostname)) throw Error();
          page = {paymentPageUrl:url.href};
        } catch {fail();return;}
      } else {
        let html = typeof result.checkoutFormContent==='string' ? result.checkoutFormContent.trim() : '';
        if (html && !html.startsWith('<')) html=Buffer.from(html,'base64').toString('utf8').trim();
        if (!html.startsWith('<')) {fail();return;}
        page = {checkoutFormContent:html};
      }
      try {
        if(company){
          const fatura={ad:companyName,vkn,vd,il:buyerCity,adres:buyerAddress,tel:phone,email:field(user.fatura?.email)||email};
          await db.collection('users').updateOne({_id:user._id},{$set:{fatura}});
        }
        await db.collection('pendingPayments').updateOne({ _id: crypto.createHash('sha256').update(result.token).digest('hex') }, { $setOnInsert: { email, conversationId: request.conversationId, basketId: request.basketId, total: 1500, currency: 'TRY', legalVersion: legal.VERSION, invoiceType:company?"company":"personal", createdAt: new Date(), processed: false } }, { upsert: true });
      } catch (e) { jsonResponse(res, 503, { error: 'Ödeme kaydı hazırlanamadı. Lütfen yeniden deneyin.' }); return; }
      console.log('iyzico ödeme formu durumu: success');
      jsonResponse(res,200,page);
    });
    return;
  }

  // ── iyzico Callback (ödeme sonucu) ──
  if (parsed.pathname === '/api/odeme-callback') {
    // The payment token, not a query-string email, identifies the buyer.

    // iyzico POST ile form-urlencoded token gönderir
    let rawBody = '';
    await new Promise(r => { req.on('data', c => rawBody += c); req.on('end', r); });
    const params = new URLSearchParams(rawBody);
    const token = params.get('token') || parsed.query.token || '';

    if (!token || token.length > 1024 || !db) {
      res.writeHead(400); res.end(JSON.stringify({ error: 'Token yok' })); return;
    }

    const pendingId = crypto.createHash('sha256').update(token).digest('hex');
    const pending = await db.collection('pendingPayments').findOne({ _id: pendingId });
    if (!pending) { jsonResponse(res, 400, { error: 'Doğrulanmış sipariş kaydı bulunamadı' }); return; }
    const email = pending.email;
    if (pending.processed) { res.writeHead(303, { Location: '/?odeme=basarili', 'Cache-Control': 'no-store' }); res.end(); return; }
    iyzipay.checkoutForm.retrieve({ locale: 'tr', conversationId: pending.conversationId, token }, async function(err, result) {
      if (err || !result) {
        console.error('iyzico sonucu alınamadı');
        const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><script>window.location.href='https://komisyonhesap.com?odeme=hata';<\/script></head><body></body></html>`;
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(html); return;
      }
      console.log('iyzico ödeme sonucu:', result?.paymentStatus);
      const basarili = result.status === 'success' && result.paymentStatus === 'SUCCESS' && Number(result.price) === pending.total && Number(result.paidPrice) >= pending.total && result.currency === pending.currency && result.basketId === pending.basketId && typeof result.paymentId === 'string' && result.paymentId.trim() !== '';
      if (basarili && email && db) {
        const now = new Date(), end = new Date(now.getTime()+365*86400000);
        await db.collection('paymentReceipts').updateOne({ _id: result.paymentId }, { $setOnInsert: { email, paidAt: now, expiresAt: end, total: pending.total, paidTotal: Number(result.paidPrice), currency: pending.currency, legalVersion: pending.legalVersion } }, { upsert: true });
        const receipt = await db.collection('paymentReceipts').findOne({ _id: result.paymentId });
        if (!receipt || receipt.email !== email) { jsonResponse(res, 400, { error: 'Ödeme sahipliği doğrulanamadı' }); return; }
        const odemeTarihi = receipt.paidAt;
        const uyelikBitis = receipt.expiresAt;
        const user = await db.collection('users').findOne({ email });
        await db.collection('users').updateOne(
          { email },
          { $set: { premium: true, odemeTarihi, uyelikBitis, iyzicoPaymentId: result.paymentId } }
        );

        // Premium teşekkür maili gönder
        await db.collection('pendingPayments').updateOne({ _id: pendingId }, { $set: { processed: true, processedAt: new Date(), paymentId: result.paymentId } });
        if (RESEND_API_KEY) {
          const ad = user ? user.ad : email;
          const bitisTarihi = uyelikBitis.toLocaleDateString('tr-TR');
          fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + RESEND_API_KEY },
            body: JSON.stringify({
              from: 'komisyonhesap <info@komisyonhesap.com>',
              to: [email],
              subject: '🎉 Premium üyeliğiniz aktif!',
              html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:0;background:#fff">
                <div style="background:linear-gradient(135deg,#1A1A2E,#16213E);padding:2.5rem 2rem;text-align:center;border-radius:16px 16px 0 0">
                  <div style="font-size:48px;margin-bottom:12px">🎉</div>
                  <div style="font-size:24px;font-weight:900;color:#fff;margin-bottom:6px">Artık Premium Üyesiniz!</div>
                  <div style="font-size:14px;color:rgba(255,255,255,.5)">komisyonhesap.com</div>
                </div>
                <div style="padding:2rem;border:1px solid #eee;border-top:none;border-radius:0 0 16px 16px">
                  <p style="font-size:15px;color:#374151;margin-bottom:1rem">Merhaba <strong>${blogEsc(ad)}</strong>,</p>
                  <p style="font-size:14px;color:#6B7280;line-height:1.7;margin-bottom:1.5rem">
                    Premium üyeliğiniz başarıyla aktive edildi. Artık Trendyol'daki tüm ürünlerinizin gerçek net karını görebilirsiniz.
                  </p>
                  <div style="background:#F8F9FA;border-radius:12px;padding:1.25rem;margin-bottom:1.5rem">
                    <div style="display:flex;justify-content:space-between;margin-bottom:8px">
                      <span style="font-size:13px;color:#6B7280">Üyelik Türü</span>
                      <span style="font-size:13px;font-weight:700;color:#111">Premium Yıllık</span>
                    </div>
                    <div style="display:flex;justify-content:space-between;margin-bottom:8px">
                      <span style="font-size:13px;color:#6B7280">Başlangıç</span>
                      <span style="font-size:13px;font-weight:700;color:#111">${odemeTarihi.toLocaleDateString('tr-TR')}</span>
                    </div>
                    <div style="display:flex;justify-content:space-between">
                      <span style="font-size:13px;color:#6B7280">Bitiş Tarihi</span>
                      <span style="font-size:13px;font-weight:700;color:#F27A1A">${bitisTarihi}</span>
                    </div>
                  </div>
                  <div style="margin-bottom:1.5rem">
                    <div style="font-size:13px;font-weight:700;color:#111;margin-bottom:10px">Neler yapabilirsiniz?</div>
                    <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><span style="color:#10B981;font-weight:700">✓</span><span style="font-size:13px;color:#6B7280">Trendyol mağazanı bağla, ürünlerin otomatik gelsin</span></div>
                    <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><span style="color:#10B981;font-weight:700">✓</span><span style="font-size:13px;color:#6B7280">Komisyon + KDV + Stopaj otomatik hesaplanır</span></div>
                    <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><span style="color:#10B981;font-weight:700">✓</span><span style="font-size:13px;color:#6B7280">Karlı ve zararlı ürünleri anında ayırt et</span></div>
                    <div style="display:flex;align-items:center;gap:8px"><span style="color:#10B981;font-weight:700">✓</span><span style="font-size:13px;color:#6B7280">Anlaşmalı kargo fiyatları dahil hesaplama</span></div>
                  </div>
                  <a href="https://komisyonhesap.com/panel" style="display:block;text-align:center;padding:14px;background:#F27A1A;color:#fff;border-radius:10px;text-decoration:none;font-size:15px;font-weight:800">Hemen Başla →</a>
                  <p style="font-size:12px;color:#9CA3AF;text-align:center;margin-top:1.5rem">Herhangi bir sorunuz için <a href="mailto:info@komisyonhesap.com" style="color:#F27A1A">info@komisyonhesap.com</a> adresine yazabilirsiniz.</p>
                </div>
              </div>`
            })
          }).catch(e => console.error('Premium mail hatası:', e.message));
        }

        const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><script>window.location.href='https://komisyonhesap.com?odeme=basarili';<\/script></head><body></body></html>`;
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(html);
      } else {
        const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><script>window.location.href='https://komisyonhesap.com?odeme=basarisiz';<\/script></head><body></body></html>`;
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(html);
      }
    });
    return;
  }

  // İletişim formu
  if (parsed.pathname === '/api/iletisim' && req.method === 'POST') {
    const body = await getBody(req);
    const { ad, email, msg } = body;
    if (!ad || !email || !msg) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Tüm alanlar gerekli' })); return;
    }
    try {
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + RESEND_API_KEY,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: 'komisyonhesap İletişim <info@komisyonhesap.com>',
          to: ['info@ecuyy.com'],
          reply_to: email,
          subject: 'Yeni İletişim Mesajı - ' + ad,
          html: '<h2>Yeni mesaj</h2><p><strong>Ad:</strong> ' + ad + '</p><p><strong>E-posta:</strong> ' + email + '</p><p><strong>Mesaj:</strong></p><p>' + msg.replace(/\n/g, '<br>') + '</p>'
        })
      });
      if (!resendRes.ok) throw new Error('Mail gönderilemedi');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    } catch(e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  // Şifre değiştir: aktif oturum ve mevcut parola birlikte doğrulanır.
  if (parsed.pathname === '/api/sifre-degistir' && req.method === 'POST') {
    const body = await getBody(req), user = req.member;
    if (!validPassword(body.yeniSifre)) { jsonResponse(res, 400, { error: 'Yeni şifre en az 8 karakter olmalı' }); return; }
    if(!members.allow(req,'password/'+principal(user),8)){jsonResponse(res,429,{error:'Çok fazla deneme. Daha sonra tekrar deneyin.'});return;}
    if (!(await checkPassword(db, user, body.eskiSifre))) { jsonResponse(res, 401, { error: 'Mevcut şifre hatalı' }); return; }
    if(!await protection.loginFactor(principal(user),req,res,body.code))return;
    await db.collection('users').updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(body.yeniSifre) }, $unset: { sifre: '' } });
    await members.revoke(user.email); customerPanel.invalidate(req); await members.issue(req, res, user, false);
    await protection.audit(principal(user),'reset',req);
    jsonResponse(res, 200, { ok: true }); return;
  }

  // ── Şifremi Unuttum — Mail Gönder ──
  if (parsed.pathname === '/api/sifre-sifirla-mail' && req.method === 'POST') {
    const body = await getBody(req);
    const { email } = body;
    if (!db) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB bağlantısı yok' })); return; }
    const user = await findMember(email);
    if (!user) { jsonResponse(res, 200, { ok: true }); return; }
    // Token üret, 1 saat geçerli
    const token = crypto.randomBytes(32).toString('hex');
    const tokenExpiry = new Date(Date.now() + 60 * 60 * 1000);
    await db.collection('users').updateOne({ email }, { $set: { resetTokenHash: crypto.createHash('sha256').update(token).digest('hex'), resetTokenExpiry: tokenExpiry }, $unset: { resetToken: '' } });

    const baseUrl = process.env.RENDER_EXTERNAL_URL || 'https://komisyonhesap.com';
    const resetLink = baseUrl + '/sifre-sifirla?token=' + token;

    if (RESEND_API_KEY) {
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + RESEND_API_KEY },
        body: JSON.stringify({
          from: 'komisyonhesap <info@komisyonhesap.com>',
          to: [email],
          subject: 'Şifre Sıfırlama Talebi',
          html: '<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px">'
            + '<h2 style="color:#F27A1A">Şifre Sıfırlama</h2>'
            + '<p>Merhaba <strong>' + blogEsc(user.ad || '') + '</strong>,</p>'
            + '<p>Şifrenizi sıfırlamak için aşağıdaki butona tıklayın. Bu link <strong>1 saat</strong> geçerlidir.</p>'
            + '<a href="' + resetLink + '" style="display:inline-block;padding:14px 28px;background:#F27A1A;color:#fff;border-radius:10px;text-decoration:none;font-weight:bold;margin:16px 0">Şifremi Sıfırla →</a>'
            + '<p style="color:#999;font-size:12px">Bu talebi siz yapmadıysanız bu e-postayı görmezden gelebilirsiniz.</p>'
            + '<hr><p style="color:#ccc;font-size:11px">komisyonhesap.com</p>'
            + '</div>'
        })
      }).catch(e => console.error('Reset mail hatası:', e.message));
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  // ── Şifre Sıfırlama Sayfası ──
  if (parsed.pathname === '/sifre-sifirla' && req.method === 'GET') {
    const token = parsed.query.token || '';
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) { res.writeHead(400); res.end('Geçersiz sıfırlama bağlantısı'); return; }
    const resetHtml = `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Şifre Sıfırla | komisyonhesap</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Inter',sans-serif;background:#F8F9FA;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:1rem}
.card{background:#fff;border-radius:20px;padding:2.5rem 2rem;width:100%;max-width:400px;box-shadow:0 8px 40px rgba(0,0,0,.1)}
.logo{text-align:center;font-size:22px;font-weight:900;margin-bottom:2rem}
.logo em{color:#F27A1A;font-style:normal}
h2{font-size:20px;font-weight:800;margin-bottom:6px;text-align:center}
p{font-size:13px;color:#6B7280;text-align:center;margin-bottom:1.5rem}
label{display:block;font-size:11px;font-weight:700;color:#6B7280;text-transform:uppercase;letter-spacing:.05em;margin-bottom:6px}
input{width:100%;padding:12px 14px;border:1.5px solid #E5E7EB;border-radius:10px;font-size:14px;font-family:inherit;outline:none;margin-bottom:12px;transition:.2s}
input:focus{border-color:#F27A1A}
button{width:100%;padding:14px;background:#F27A1A;color:#fff;border:none;border-radius:10px;font-size:15px;font-weight:800;cursor:pointer;font-family:inherit;margin-top:4px}
button:hover{background:#D96B10}
.msg{padding:12px;border-radius:10px;font-size:13px;text-align:center;margin-top:12px}
.msg.ok{background:#ECFDF5;color:#059669}
.msg.err{background:#FEF2F2;color:#DC2626}
.back{display:block;text-align:center;margin-top:16px;font-size:13px;color:#F27A1A;text-decoration:none}
</style>
</head>
<body>
<div class="card">
  <div class="logo">komisyon<em>hesap</em></div>
  <h2>Yeni Şifre Belirle</h2>
  <p>Şifrenizi sıfırlamak için yeni şifrenizi girin.</p>
  <label>Yeni Şifre</label>
  <input type="password" id="yeni" placeholder="En az 6 karakter">
  <label>Şifre Tekrar</label>
  <input type="password" id="tekrar" placeholder="Şifreyi tekrar girin">
  <button onclick="sifirla()">Şifremi Güncelle</button>
  <div id="msg"></div>
  <a href="https://komisyonhesap.com" class="back">← Ana sayfaya dön</a>
</div>
<scr` + 'ipt>' + `
async function sifirla(){
  const yeni=document.getElementById('yeni').value;
  const tekrar=document.getElementById('tekrar').value;
  const msg=document.getElementById('msg');
  if(!yeni||yeni.length<6){msg.className='msg err';msg.textContent='Şifre en az 6 karakter olmalı.';return;}
  if(yeni!==tekrar){msg.className='msg err';msg.textContent='Şifreler eşleşmiyor.';return;}
  msg.className='msg';msg.textContent='İşleniyor...';
  const r=await fetch('/api/sifre-sifirla-token',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({token:'${token}',yeniSifre:yeni})
  });
  const d=await r.json();
  if(d.ok){
    msg.className='msg ok';
    msg.textContent='Şifreniz güncellendi! Giriş yapabilirsiniz.';
    setTimeout(()=>window.location.href='https://komisyonhesap.com',2500);
  } else {
    msg.className='msg err';msg.textContent=d.error||'Hata oluştu.';
  }
}
` + '</scr' + `ipt>
</body>
</html>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(resetHtml);
    return;
  }

  // ── Token ile Şifre Güncelle ──
  if (parsed.pathname === '/api/sifre-sifirla-token' && req.method === 'POST') {
    const body = await getBody(req);
    const { token, yeniSifre } = body;
    if (!db || !token || !validPassword(yeniSifre)) {
      res.writeHead(400); res.end(JSON.stringify({ error: 'Geçersiz istek' })); return;
    }
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) { jsonResponse(res, 400, { error: 'Geçersiz bağlantı' }); return; }
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const user = await db.collection('users').findOne({ resetTokenHash: tokenHash, resetTokenExpiry: { $gt: new Date() } });
    if (!user) {
      res.writeHead(400); res.end(JSON.stringify({ error: 'Geçersiz veya süresi dolmuş link.' })); return;
    }
    if (new Date() > new Date(user.resetTokenExpiry)) {
      res.writeHead(400); res.end(JSON.stringify({ error: 'Sıfırlama linkinizin süresi dolmuş. Lütfen tekrar talep edin.' })); return;
    }
    const reset = await db.collection('users').findOneAndUpdate(
      { _id: user._id, resetTokenHash: tokenHash, resetTokenExpiry: { $gt: new Date() } },
      { $set: { passwordHash: await hashPassword(yeniSifre) }, $unset: { sifre: '', resetToken: '', resetTokenHash: '', resetTokenExpiry: '' } }
    );
    if (!reset) { jsonResponse(res, 400, { error: 'Bağlantı daha önce kullanılmış veya süresi dolmuş' }); return; }
    await members.revoke(user.email);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  // ── ADMİN API ──

  if(parsed.pathname.startsWith('/api/admin/')){
    res.setHeader('Cache-Control','no-store');
    if(req.method!=='GET'&&!adminOriginGecerli(req)){
      res.writeHead(403,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Geçersiz istek kaynağı'}));return;
    }
  }
  if(parsed.pathname==='/api/admin/oturum'&&req.method==='GET'){
    const ok=await adminOturumGecerli(req);
    res.writeHead(ok?200:401,{'Content-Type':'application/json'});res.end(JSON.stringify({ok}));return;
  }
  if(parsed.pathname==='/api/admin/cikis'&&req.method==='POST'){
    const id=adminSessionId(req);
    try{if(id&&db)await db.collection('adminSessions').deleteOne({_id:id});}
    catch(e){res.writeHead(503,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Çıkış yapılamadı; tekrar deneyin'}));return;}
    res.writeHead(200,{'Content-Type':'application/json','Set-Cookie':adminSessionCookie('',0)});res.end(JSON.stringify({ok:true}));return;
  }

  // Admin giriş
  if (parsed.pathname === '/api/admin/giris' && req.method === 'POST') {
    const body = await getBody(req);
    if(!members.allow(req,'administrator',8)){jsonResponse(res,429,{error:'Çok fazla giriş denemesi.'});return;}
    if (!same(body.sifre,ADMIN_SIFRE)) {
      if(db)await protection.audit('admin','denied',req);
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Hatalı admin şifresi' })); return;
    }
    await waitForDb();
    if(!db){res.writeHead(503,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Oturum şu anda açılamıyor'}));return;}
    try{
      if(!await protection.loginFactor('admin',req,res,body.code))return;
      const sessions=db.collection('adminSessions');
      await sessions.createIndex({expiresAt:1},{expireAfterSeconds:0});
      const token=crypto.randomBytes(32).toString('hex');
      const id=crypto.createHash('sha256').update(token).digest('hex');
      await sessions.insertOne({_id:id,keyVersion:adminSessionKeyVersion,createdAt:new Date(),device:device(req),expiresAt:new Date(Date.now()+ADMIN_SESSION_MS)});
      await protection.audit('admin','login',req);
      const onceki=adminSessionId(req);if(onceki)await sessions.deleteOne({_id:onceki});
      res.writeHead(200,{'Content-Type':'application/json','Set-Cookie':adminSessionCookie(token,ADMIN_SESSION_MS/1000)});
      res.end(JSON.stringify({ok:true}));
    }catch(e){console.error('Admin oturum oluşturma hatası');res.writeHead(503,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Oturum açılamadı; tekrar deneyin'}));}
    return;
  }

  if (parsed.pathname === '/admin/veri-talepleri' && req.method === 'GET') {
    if (!(await adminOturumGecerli(req))) { res.writeHead(302, { Location: '/admin' }); res.end(); return; }
    const requests = await db.collection('privacyRequests').find({}).sort({ createdAt: -1 }).limit(200).toArray();
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('<!doctype html><html lang="tr"><meta charset="utf-8"><title>Veri başvuruları</title><body style="font:16px/1.7 system-ui;max-width:1000px;margin:30px auto"><a href="/admin">Yönetim paneli</a><h1>Kişisel veri başvuruları</h1><p>Kimlik doğrulaması ve yasal saklama yükümlülükleri değerlendirilerek başvuruyu yanıtlayın. Kullanıcı silme işlemi bağlı ürünleri ve oturumları da kaldırır.</p>' + requests.map(r => '<article style="border:1px solid #ddd;padding:20px;margin:15px 0"><h2>' + blogEsc(r.tip) + '</h2><p>' + blogEsc(r.email) + ' · ' + blogEsc(r.ticket) + ' · ' + blogEsc(r.status) + '</p><p>' + blogEsc(r.aciklama) + '</p><time>' + blogEsc(new Date(r.createdAt).toISOString()) + '</time></article>').join('') + '</body></html>'); return;
  }
  // Admin - tüm kullanıcılar
  if (parsed.pathname === '/api/admin/users' && req.method === 'GET') {
    if (!(await adminOturumGecerli(req))) {
      res.writeHead(401); res.end(JSON.stringify({ error: 'Yetkisiz' })); return;
    }
    if (!db) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB yok' })); return; }
    const users = await db.collection('users').find({}, { projection: { sifre: 0, passwordHash: 0, resetToken: 0, resetTokenHash: 0, resetTokenExpiry: 0 } }).sort({ kayitTarihi: -1 }).toArray();
    const usersWithTrial = users.map(raw => {
      const { sifre, passwordHash, resetToken, resetTokenHash, resetTokenExpiry, ...u } = raw;
      return { ...u, premium: paidPanelAccess(raw), trialAktif: false, trialKalanGun: 0 };
    });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(usersWithTrial));
    return;
  }

  // Admin - premium ver/al
  if (parsed.pathname === '/api/admin/premium' && req.method === 'POST') {
    const body = await getBody(req);
    if (!(await adminOturumGecerli(req))) {
      res.writeHead(401); res.end(JSON.stringify({ error: 'Yetkisiz' })); return;
    }
    const { email, aktif, bitisTarihi } = body;
    if(typeof email!=='string'||typeof aktif!=='boolean'){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Geçersiz üyelik bilgisi'}));return;}
    const mevcut=await db.collection('users').findOne({email});
    if(!mevcut){res.writeHead(404,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Kullanıcı bulunamadı'}));return;}
    const uyelikBitis=aktif?(bitisTarihi?new Date(bitisTarihi):(()=>{const d=new Date();d.setFullYear(d.getFullYear()+1);return d;})()):null;
    if(aktif&&(Number.isNaN(uyelikBitis.getTime())||uyelikBitis<=new Date())){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Gelecekte geçerli bir bitiş tarihi seçin'}));return;}
    await db.collection('users').updateOne({ email }, { $set: { premium: aktif, odemeTarihi: aktif ? (mevcut.premium?mevcut.odemeTarihi||null:new Date()) : null, uyelikBitis } });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  // Admin - şifre sıfırla
  if (parsed.pathname === '/api/admin/sifre-sifirla' && req.method === 'POST') {
    const body = await getBody(req);
    if (!(await adminOturumGecerli(req))) {
      res.writeHead(401); res.end(JSON.stringify({ error: 'Yetkisiz' })); return;
    }
    const { email, yeniSifre } = body;
    if(typeof email!=='string'||!validPassword(yeniSifre)){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Şifre en az 6 karakter olmalı'}));return;}
    const mevcut=await db.collection('users').findOne({email});if(!mevcut){res.writeHead(404,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Kullanıcı bulunamadı'}));return;}
    await db.collection('users').updateOne({ email }, { $set: { passwordHash: await hashPassword(yeniSifre) }, $unset: { sifre: '' } });
    await members.revoke(email);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  // Admin - kullanıcı sil
  if (parsed.pathname === '/api/admin/sil' && req.method === 'POST') {
    const body = await getBody(req);
    if (!(await adminOturumGecerli(req))) {
      res.writeHead(401); res.end(JSON.stringify({ error: 'Yetkisiz' })); return;
    }
    if (!validEmail(body.email)) { jsonResponse(res, 400, { error: 'Geçersiz hesap' }); return; }
    const removedUser=await db.collection('users').findOne({email:body.email});
    if(removedUser){
      const owner=principal(removedUser);
      await db.collection('securityFactors').deleteOne({_id:owner});
      for(const name of ['securityPending','securityConfirmations','securityEvents'])await db.collection(name).deleteMany({owner});
    }
    await db.collection('urunler').deleteMany({ email: body.email });
    await members.revoke(body.email);
    await db.collection('users').deleteOne({ email: body.email });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  // ══════════ BLOG ══════════
  // Public: yayındaki yazıların listesi (ana site için JSON)
  if (parsed.pathname === '/api/blog' && req.method === 'GET') {
    await waitForDb();
    let yazilar = [];
    if (db) yazilar = await db.collection('blog').find({})
      .project({ icerik: 0, faq: 0 }).sort({ tarih: -1 }).toArray();
    yazilar = mergeEditorialList(yazilar).slice(0, 30).map(publicPost);
    res.writeHead(200, { 'Content-Type': 'application/json', 'X-Blog-Publishing': 'repository-v1' });
    res.end(JSON.stringify(yazilar));
    return;
  }

  // Public: blog liste sayfası (SEO)
  if (parsed.pathname === '/blog/' && (req.method === 'GET' || req.method === 'HEAD')) {
    res.writeHead(301, { Location: '/blog' });
    res.end();
    return;
  }

  if (parsed.pathname === '/blog' && (req.method === 'GET' || req.method === 'HEAD')) {
    let yazilar = [];
    await waitForDb();
    if (db) yazilar = await db.collection('blog').find({}).project({ icerik: 0 }).sort({ tarih: -1 }).toArray();
    yazilar = mergeEditorialList(yazilar).slice(0, 50).map(publicPost);
    const kartlar = yazilar.length ? yazilar.map(y => `
      <a href="/blog/${blogEsc(y.slug)}" style="display:block;background:#fff;border:1px solid rgba(0,0,0,.07);border-radius:16px;overflow:hidden;text-decoration:none;color:inherit;box-shadow:0 10px 30px -20px rgba(0,0,0,.3);transition:transform .18s">
        ${y.kapak ? `<img src="${blogEsc(y.kapak)}" alt="${blogEsc(y.baslik)}" style="width:100%;height:180px;object-fit:cover" loading="lazy">` : ''}
        <div style="padding:20px 22px">
          <div style="font-size:12px;color:#B08247;font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px">${blogTarihTR(y.tarih)}</div>
          <div style="font-family:'Plus Jakarta Sans',sans-serif;font-size:19px;font-weight:800;color:#2A211A;margin-bottom:8px;line-height:1.3">${blogEsc(y.baslik)}</div>
          <div style="font-size:14px;color:#6B5E50;line-height:1.6">${blogEsc(y.ozet || '')}</div>
          <div style="margin-top:14px;color:#E0640C;font-weight:700;font-size:14px">Devamını oku →</div>
        </div>
      </a>`).join('') : `<div style="color:#6B5E50;line-height:1.75;padding:28px 0">
        <h2 style="font-family:'Plus Jakarta Sans',sans-serif;font-size:24px;color:#2A211A;margin-bottom:14px">Trendyol satıcıları için kârlılık kaynakları</h2>
        <p style="margin-bottom:14px">Bu bölümde Trendyol komisyon oranları, KDV etkisi, yüzde 1 e-ticaret stopajı, kargo giderleri ve hizmet bedelleri gibi satış kârlılığını doğrudan etkileyen konuları ele alıyoruz. Amaç, yalnızca satış fiyatına bakmak yerine ürünün bütün maliyetlerini aynı tabloda değerlendirmenize yardımcı olmaktır.</p>
        <p style="margin-bottom:14px">Bir ürün yüksek ciro üretse bile komisyon, ürün alış maliyeti, kampanya indirimi, kargo ve vergi etkileri birlikte hesaplandığında zarar ettirebilir. Bu nedenle rehberlerimizde net kâr, kâr marjı, başabaş satış fiyatı ve kampanyaya katılmadan önce yapılması gereken kontrolleri pratik örneklerle açıklıyoruz.</p>
        <p>Yazılar geçici olarak yüklenemediğinde <a href="/trendyol-komisyon-hesaplama">ücretsiz Trendyol komisyon hesaplama aracını</a> kullanabilir veya kısa süre sonra bu sayfayı yenileyebilirsiniz.</p>
      </div>`;
    const listeCanonical = 'https://komisyonhesap.com/blog';
    const listeJsonLd = `<script type="application/ld+json">${guvenliJsonLd({
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: 'Trendyol Satıcı Rehberi',
      description: 'Trendyol satıcıları için komisyon, KDV, stopaj, kâr hesaplama ve e-ticaret rehberleri.',
      url: listeCanonical,
      inLanguage: 'tr-TR',
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: yazilar.map((y, i) => ({
          '@type': 'ListItem', position: i + 1,
          url: 'https://komisyonhesap.com/blog/' + encodeURIComponent(String(y.slug || '')),
          name: y.baslik
        }))
      }
    })}</script>`;
    const html = BLOG_HEAD('Trendyol Satıcı Rehberi | KomisyonHesap',
      'Trendyol satıcıları için komisyon, KDV, stopaj, kâr hesaplama ve e-ticaret rehberleri. Güncel oranlar ve pratik ipuçları.',
      listeCanonical, listeJsonLd, 'website')
      + `<div class="bwrap">
        <h1 style="font-family:'Plus Jakarta Sans',sans-serif;font-size:36px;font-weight:800;color:#2A211A;margin-bottom:10px">Trendyol Satıcı Rehberleri</h1>
        <p style="color:#6B5E50;font-size:16px;margin-bottom:36px">Trendyol satıcıları için komisyon, kâr ve e-ticaret rehberleri.</p>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:22px">${kartlar}</div>
        <section style="margin-top:48px;color:#6B5E50;font-size:15px;line-height:1.75" aria-labelledby="blog-rehber-baslik">
          <h2 id="blog-rehber-baslik" style="font-family:'Plus Jakarta Sans',sans-serif;font-size:25px;font-weight:800;color:#2A211A;margin-bottom:14px">Trendyol satışlarında gerçek kârı nasıl takip edebilirsiniz?</h2>
          <p style="margin-bottom:14px">Trendyol’da satış yaparken yalnızca satış fiyatı ile ürün alış maliyeti arasındaki farka bakmak gerçek kazancı göstermez. Kategoriye göre değişen komisyon oranı, komisyonun KDV’si, kargo gideri, hizmet bedeli, kampanya indirimi ve elektronik ticaret kapsamındaki yüzde 1 stopaj birlikte değerlendirilmelidir. Bu kalemlerden biri eksik bırakıldığında kârlı görünen bir ürün gerçekte zarar edebilir.</p>
          <p style="margin-bottom:14px">KomisyonHesap blogunda Trendyol komisyon hesaplama, net kâr analizi, kargo maliyeti, avantajlı etiket kampanyaları ve satıcı operasyonları hakkında güncel rehberler yayımlıyoruz. Her rehberde satıcının kendi panelindeki güncel oranları esas alması gerektiğini hatırlatıyor; sabit oran varsayımıyla yanıltıcı sonuç üretilmesini önlemeyi amaçlıyoruz.</p>
          <p>Tek ürün için hızlı sonuç almak isterseniz <a href="/trendyol-komisyon-hesaplama">ücretsiz hesaplama aracını</a> kullanabilirsiniz. Çok sayıda ürününüz varsa Premium üyelikle Trendyol mağazanızı bağlayarak satış fiyatı, komisyon, alış maliyeti ve kargo bilgilerini ürün bazında inceleyebilir; zarar eden ürünleri tek ekranda ayırabilirsiniz.</p>
        </section>
      </div>` + BLOG_FOOT;
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=600'
    });
    res.end(req.method === 'HEAD' ? undefined : html);
    return;
  }

  // Public: tekil blog yazısı sayfası (SEO)
  if (parsed.pathname.startsWith('/blog/') && (req.method === 'GET' || req.method === 'HEAD')) {
    const slug = decodeURIComponent(parsed.pathname.slice(6)).replace(/\/+$/, '');
    const retiredPost = RETIRED_EDITORIAL_POSTS.find(post => post.slug === slug);
    if (retiredPost) {
      res.writeHead(301, { Location: retiredPost.redirect, 'Cache-Control': 'public, max-age=86400' });
      res.end();
      return;
    }
    let y = null;
    await waitForDb();
    let dbKaydi=null;
    if (db) dbKaydi=await db.collection('blog').findOne({slug});
    if(dbKaydi)y=dbKaydi.yayinda&&!dbKaydi.deleted?dbKaydi:null;
    else y=EDITORIAL_POSTS.find(post=>post.slug===slug&&post.yayinda)||null;
    if (!y) {
      res.setHeader('X-Robots-Tag', 'noindex, follow');
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(req.method === 'HEAD' ? undefined : BLOG_HEAD('Yazı bulunamadı · komisyonhesap', 'Aradığınız yazı bulunamadı.', 'https://komisyonhesap.com/blog')
        + '<div class="bwrap" style="text-align:center"><h1 style="font-family:Plus Jakarta Sans,sans-serif">Yazı bulunamadı</h1><p style="margin-top:12px"><a href="/blog">← Tüm yazılar</a></p></div>' + BLOG_FOOT);
      return;
    }
    const isAdvantageGuide = slug === ADVANTAGE_SLUG;
    const guide = isAdvantageGuide ? String(y.icerik || '').replace(
      /komisyonhesap’ın ücretsiz demosunu kredi kartı girmeden deneyebilir, sistemin nasıl çalıştığını örnek ürünlerle görebilirsiniz\. Kendi Trendyol ürünlerinizi Excel ile yükleyip sınırsız analiz etmek için Premium üyeliğe geçebilirsiniz\.(?:\s+Hemen deneyin: https:\/\/komisyonhesap\.com\/?)?/,
      'Üç teklifin örnek hesabını bu sayfada inceleyebilir, kendi ürünlerinizi otomatik almak için [Premium hesabınızı](/?kayit=1&from=advantage_example) oluşturabilirsiniz.'
    ) : y.icerik;
    y = publicPost({ ...y, icerik: guide });
    const canonical = 'https://komisyonhesap.com/blog/' + encodeURIComponent(String(y.slug || ''));
    const seoBaslik = isAdvantageGuide ? ADVANTAGE_TITLE : blogSeoBaslik(y.baslik);
    const seoAciklama = isAdvantageGuide ? ADVANTAGE_DESCRIPTION : blogSeoAciklama(y);
    const blogJsonLd = `<script type="application/ld+json">${guvenliJsonLd({
      '@context': 'https://schema.org', '@type': 'BlogPosting', headline: isAdvantageGuide ? ADVANTAGE_TITLE : y.baslik,
      description: seoAciklama, image: y.kapak || undefined, datePublished: y.tarih,
      dateModified: isAdvantageGuide && new Date(y.guncelleme || y.tarih) < new Date(ADVANTAGE_REVIEWED) ? ADVANTAGE_REVIEWED : y.guncelleme || y.tarih, inLanguage: 'tr-TR',
      author: { '@type': 'Organization', name: 'KomisyonHesap', url: 'https://komisyonhesap.com/' },
      publisher: {
        '@type': 'Organization', name: 'KomisyonHesap', url: 'https://komisyonhesap.com/',
        logo: { '@type': 'ImageObject', url: 'https://komisyonhesap.com/logo.png' }
      },
      mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
      isPartOf: { '@type': 'Blog', '@id': 'https://komisyonhesap.com/blog' }
    })}</script>`;
    const faqJsonLd = Array.isArray(y.faq) && y.faq.length ? `<script type="application/ld+json">${guvenliJsonLd({
      '@context': 'https://schema.org', '@type': 'FAQPage',
      mainEntity: y.faq.map(item => ({
        '@type': 'Question', name: item.soru,
        acceptedAnswer: { '@type': 'Answer', text: item.cevap }
      }))
    })}</script>` : '';
    const jsonld = blogJsonLd + faqJsonLd;
    const sellerNextStep = {
      'trendyol-komisyon-oranlari-2026': ['Kendi oranınızla komisyonu hesaplayın', 'Satıcı Paneli’nde gördüğünüz oranı ve satış fiyatınızı girin. Kesintiyi görmek için üyelik gerekmez.', '/trendyol-komisyon-hesaplama?rehber=oran', 'Ürün komisyonunu hesapla'],
      '1111de-zarar-etme-kr-et-trendyol-avantajli-etiket-rehberi': ['Etiket teklifini kabul etmeden önce kârı karşılaştırın', 'Aynı ürünün üç etiket teklifinde kaç lira kazandırdığını görün.', ADVANTAGE_URL + '#teklif-karsilastirma', 'Üç teklifin örnek hesabını gör'],
      'trendyol-kupon-maliyeti-hesaplama': ['Kupondan sonra ürününüz ne kadar kazandırıyor?', 'Komisyona esas satış tutarını ve kendi maliyetlerinizi girip kârınızı kontrol edin.', '/trendyol-komisyon-hesaplama?rehber=kupon#net-kar-detay', 'Kupon sonrası kârı hesapla'],
      'trendyol-iade-kargo-ucreti-iade-maliyeti-hesaplama': ['Kargo maliyeti ürün kârını ne kadar düşürüyor?', 'Ürün başına kargo maliyetinizi girip kâra etkisini görün. İade oranına göre ayırdığınız payı, rehberdeki yöntemle ayrıca hesaplayın.', '/trendyol-komisyon-hesaplama?rehber=iade#net-kar-detay', 'Kargo dahil ürün kârını hesapla'],
      'trendyolda-1000-tl-satistan-ne-kadar-kalir-2026-net-kr-hesaplama-rehberi': ['1.000 TL satış senaryosunu deneyin', 'Komisyonu veya kargoyu değiştirerek kârın nasıl etkilendiğini görün.', '/trendyol-komisyon-hesaplama?ornek=1000', 'Hazır hesabı aç']
    }[slug];
    const sellerCard = Array.isArray(sellerNextStep) ? `<aside aria-label="Rehberi uygula" style="background:#fff7ed;border:1px solid #eadbc9;border-radius:12px;padding:16px;margin:0 0 24px"><strong>${sellerNextStep[0]}</strong><p style="margin:6px 0 8px">${sellerNextStep[1]}</p><a href="${sellerNextStep[2]}" onclick="if(typeof gtag==='function')gtag('event','guide_tool_click',{guide_path:location.pathname})" style="font-weight:700">${sellerNextStep[3]} →</a></aside>` : '';
    const html = BLOG_HEAD(seoBaslik, seoAciklama, canonical, jsonld)
      + `<article class="bwrap">
        <a href="/blog" style="font-size:14px;font-weight:600">← Tüm yazılar</a>
        <div style="font-size:13px;color:#B08247;font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin:22px 0 10px">${blogTarihTR(y.tarih)}</div>
        <h1 style="font-family:'Plus Jakarta Sans',sans-serif;font-size:clamp(28px,5vw,42px);font-weight:800;color:#221A12;line-height:1.2;margin-bottom:24px">${blogEsc(isAdvantageGuide ? ADVANTAGE_TITLE : y.baslik)}</h1>
        ${isAdvantageGuide ? '<p>Trendyol Avantajlı Ürün Etiketi, uygun fiyat aralığındaki ürünü alıcıya işaretler. Bir teklifin satış fiyatı ve komisyonu birlikte değiştiğinde, etiketi kabul etmeden önce ürün başına kalacak tutarı karşılaştırın.</p>' + advantageExample() : ''}
        ${isAdvantageGuide ? '<p style="margin:0 0 24px">Kampanyasız fiyatınızı da kontrol etmek için <a href="/trendyol-komisyon-hesaplama?rehber=avantaj">tek ürün komisyon ve kâr hesabını</a> açın.</p>' : ''}
        ${y.kapak ? `<img src="${blogEsc(y.kapak)}" alt="${blogEsc(y.baslik)}" style="width:100%;border-radius:16px;margin-bottom:28px">` : ''}
        ${sellerCard}
        <div class="bbody" style="font-size:17px;color:#3A2E24">${blogIcerikRender(y.icerik)}</div>
        <nav aria-label="İlgili hesaplama araçları" style="margin-top:28px;padding:20px;border:1px solid #E8E2DA;border-radius:12px;line-height:1.9">
          <strong>Bu rehberi kendi rakamlarınızla uygulayın</strong><br>
          <a href="/trendyol-komisyon-hesaplama">Trendyol komisyon ve net kâr hesaplama</a> ·
          <a href="/trendyol-maliyet-hesaplama">Başabaş satış fiyatını bulma</a> ·
          ${!isAdvantageGuide && /avantaj|kampanya|buybox|kupon/.test(slug) ? `<a href="${ADVANTAGE_URL}#teklif-karsilastirma">Avantajlı Etiket kâr karşılaştırması</a> ·` : ''}
          <a href="/trendyol-stopaj-hesaplama">Stopaj hesaplama</a> ·
          <a href="/trendyolda-zarar-eden-urun-nasil-bulunur">Zarar eden ürünleri bulma</a>
          <p style="margin-top:12px"><a data-kh-excel href="/downloads/trendyol-kar-hesaplama-ornek.xlsx" download>Ücretsiz tek ürün kâr hesaplama Excel örneğini indir</a>. Formülleri açık dosyada kendi satış ve maliyetlerinizi deneyin.</p>
          <div data-kh-sharing></div>
        </nav>
        <div style="margin-top:44px;padding:28px;background:linear-gradient(135deg,#FFF3E6,#FFE8D0);border-radius:18px;text-align:center">
          <div style="font-family:'Plus Jakarta Sans',sans-serif;font-size:22px;font-weight:800;color:#221A12;margin-bottom:8px">Önce tek ürünü ücretsiz hesapla, sonra mağazanı bağla</div>
          <div style="color:#6B5E50;margin-bottom:18px">Komisyon, KDV, %1 stopaj, kargo ve hizmet bedeli sonrası net kârını gör. Premium ile Trendyol ürünlerin otomatik gelir.</div>
          <a href="/?kayit=1&amp;from=blog_guide" style="display:inline-block;padding:13px 28px;border-radius:12px;background:linear-gradient(180deg,#FF9A42,#F27A1A);color:#fff!important;font-weight:800;text-decoration:none!important">Premium hesap oluştur →</a>
          <p style="font-size:13px;margin-top:12px;color:#6B5E50">Premium üyelik yıllık 1.500 TL (KDV dâhil) · Otomatik yenileme yok</p>
        </div>
      </article>
      <style>.bbody h2{font-family:'Plus Jakarta Sans',sans-serif;font-size:26px;font-weight:800;color:#221A12;margin:34px 0 14px}.bbody h3{font-family:'Plus Jakarta Sans',sans-serif;font-size:20px;font-weight:700;color:#221A12;margin:26px 0 10px}.bbody p{margin:0 0 18px}.bbody ul{margin:0 0 18px;padding-left:24px}.bbody li{margin-bottom:8px}</style>`
      + BLOG_FOOT;
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=600'
    });
    res.end(req.method === 'HEAD' ? undefined : html);
    return;
  }

  // Admin: tüm yazılar (taslak dahil)
  if (parsed.pathname === '/api/admin/blog' && req.method === 'GET') {
    if (!(await adminOturumGecerli(req))) { res.writeHead(401); res.end(JSON.stringify({ error: 'Yetkisiz' })); return; }
    if (!db) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify([])); return; }
    const yazilar = await db.collection('blog').find({deleted:{$ne:true}}).sort({ tarih: -1 }).toArray();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(yazilar));
    return;
  }

  // Admin: yazı ekle / güncelle
  if (parsed.pathname === '/api/admin/blog' && req.method === 'POST') {
    const body = await getBody(req);
    if (!(await adminOturumGecerli(req))) { res.writeHead(401); res.end(JSON.stringify({ error: 'Yetkisiz' })); return; }
    if (!db) { res.writeHead(500); res.end(JSON.stringify({ error: 'DB yok' })); return; }
    const baslik = (body.baslik || '').trim();
    if (!baslik || !(body.icerik || '').trim()) { res.writeHead(400); res.end(JSON.stringify({ error: 'Başlık ve içerik zorunlu' })); return; }
    if (body.id) {
      // güncelle
      const { ObjectId } = require('mongodb');
      if(typeof body.id!=='string'||!ObjectId.isValid(body.id)){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Geçersiz yazı kimliği'}));return;}
      const kayit=await db.collection('blog').findOne({_id:new ObjectId(body.id)});
      if(!kayit||kayit.deleted){res.writeHead(404,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Yazı bulunamadı'}));return;}
      await db.collection('blog').updateOne({ _id: new ObjectId(body.id) }, { $set: {
        baslik, ozet: body.ozet || '', icerik: body.icerik, kapak: body.kapak || '',
        yayinda: body.yayinda !== false, guncelleme: new Date()
      }});
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true })); return;
    }
    // yeni — benzersiz slug
    let slug = slugify(baslik), taban = slug, n = 2;
    while (await db.collection('blog').findOne({ slug })) { slug = taban + '-' + (n++); }
    await db.collection('blog').insertOne({
      slug, baslik, ozet: body.ozet || '', icerik: body.icerik, kapak: body.kapak || '',
      yayinda: body.yayinda !== false, tarih: new Date(), guncelleme: new Date()
    });
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, slug })); return;
  }

  // Admin: yazı sil
  if (parsed.pathname === '/api/admin/blog/sil' && req.method === 'POST') {
    const body = await getBody(req);
    if (!(await adminOturumGecerli(req))) { res.writeHead(401); res.end(JSON.stringify({ error: 'Yetkisiz' })); return; }
    const { ObjectId } = require('mongodb');
    if(typeof body.id!=='string'||!ObjectId.isValid(body.id)){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Geçersiz yazı kimliği'}));return;}
    // Tombstone keeps repository-seeded content from reappearing after removal.
    const kayit=await db.collection('blog').findOne({_id:new ObjectId(body.id)});
    if(!kayit||kayit.deleted){res.writeHead(404,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Yazı bulunamadı'}));return;}
    await db.collection('blog').updateOne({_id:new ObjectId(body.id)},{$set:{yayinda:false,deleted:true,guncelleme:new Date()}});
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true })); return;
  }

  // Only authenticated members with current checkout consent reach this step.
  if (parsed.pathname === '/odeme') {
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-Frame-Options':'DENY'});
    res.end(req.method==='HEAD' ? undefined : checkoutPage.replace('__MEMBER_VIEW__',members.viewId(req)));
    return;
  }

  if (parsed.pathname === '/admin' || parsed.pathname === '/admin/login' || parsed.pathname === '/panel-giris') {
    const adminHtml = `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<title>komisyonhesap Yönetim Paneli</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0;padding:0}
:root{--bg:#14100C;--sidebar:#1A140F;--card:#1E1712;--card2:#221A13;--border:rgba(255,255,255,.08);--or:#F27A1A;--or2:#FF9A42;--text:#F4EFE8;--muted:rgba(255,255,255,.5);--green:#34D399;--red:#FB6B66;--blue:#7FB0FF;--yellow:#F5B84A}
body{font-family:'Inter',system-ui,sans-serif;color:var(--text);min-height:100vh;display:flex;-webkit-font-smoothing:antialiased;background:radial-gradient(1000px 640px at 82% -6%,rgba(242,122,26,.14),transparent 58%),radial-gradient(760px 520px at 4% 104%,rgba(242,122,26,.07),transparent 60%),linear-gradient(165deg,#1B1510 0%,#14100C 55%,#0F0C09 100%);background-attachment:fixed}
h1,h2,.page-title,.stat-val,.login-logo span,.sidebar-logo span{font-family:'Plus Jakarta Sans','Inter',sans-serif}

/* LOGIN */
.login-wrap{display:flex;align-items:center;justify-content:center;min-height:100vh;width:100%;padding:24px}
.login-box{position:relative;background:linear-gradient(162deg,#221A13,#15110D);border:1px solid var(--border);border-radius:22px;padding:2.6rem 2.1rem 2.2rem;width:100%;max-width:380px;box-shadow:0 44px 96px -44px rgba(0,0,0,.9),0 0 0 1px rgba(242,122,26,.05) inset;overflow:hidden}
.login-box::before{content:"";position:absolute;inset:0;pointer-events:none;background-image:linear-gradient(rgba(255,255,255,.02) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.02) 1px,transparent 1px);background-size:30px 30px;mask-image:radial-gradient(400px 300px at 50% 0,#000,transparent 75%)}
.login-logo{position:relative;display:flex;align-items:center;gap:10px;justify-content:center;margin-bottom:.4rem}
.login-logo img{border-radius:12px}
.login-logo .icon{width:46px;height:46px;background:linear-gradient(135deg,#FF9A42,#E0640C);border-radius:13px;display:flex;align-items:center;justify-content:center;font-size:21px;box-shadow:0 12px 26px -10px rgba(242,122,26,.7)}
.login-logo span{font-size:22px;font-weight:800}
.login-logo em{color:var(--or2);font-style:normal}
.login-subtitle{position:relative;text-align:center;color:var(--muted);font-size:13px;margin:.9rem 0 1.6rem}
.field{position:relative;margin-bottom:13px}
.field label{display:block;font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:7px}
.field input{width:100%;padding:12px 15px;border:1.5px solid var(--border);border-radius:12px;font-size:14.5px;background:rgba(255,255,255,.04);color:var(--text);font-family:inherit;outline:none;transition:.18s}
.field input:hover{border-color:rgba(255,255,255,.2)}
.field input:focus{border-color:var(--or);background:rgba(255,255,255,.06);box-shadow:0 0 0 3.5px rgba(242,122,26,.14)}
.field input::placeholder{color:rgba(255,255,255,.3)}
.btn-login{position:relative;width:100%;padding:14px;border:none;border-radius:12px;font-size:15px;font-weight:800;cursor:pointer;font-family:inherit;background:linear-gradient(180deg,#FF9A42,#F27A1A);color:#fff;transition:transform .18s,box-shadow .18s;margin-top:8px;box-shadow:0 16px 34px -14px rgba(242,122,26,.6)}
.btn-login:hover{transform:translateY(-2px);box-shadow:0 22px 44px -16px rgba(242,122,26,.7)}
.err{position:relative;color:var(--red);font-size:13px;text-align:center;margin-top:11px;min-height:18px;font-weight:600}

/* LAYOUT */
.app{display:none;width:100%;min-height:100vh}
.sidebar{width:250px;min-height:100vh;background:linear-gradient(180deg,rgba(30,23,18,.9),rgba(20,16,12,.9));backdrop-filter:blur(8px);border-right:1px solid var(--border);display:flex;flex-direction:column;position:fixed;top:0;left:0;bottom:0;z-index:10}
.sidebar-logo{padding:1.6rem 1.35rem 1.3rem;border-bottom:1px solid var(--border)}
.sidebar-logo .logo-row{display:flex;align-items:center;gap:10px}
.sidebar-logo img{border-radius:10px}
.sidebar-logo .icon{width:38px;height:38px;background:linear-gradient(135deg,#FF9A42,#E0640C);border-radius:11px;display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0;box-shadow:0 10px 22px -10px rgba(242,122,26,.7)}
.sidebar-logo span{font-size:18px;font-weight:800}
.sidebar-logo em{color:var(--or2);font-style:normal}
.sidebar-logo .sub{font-size:11px;color:var(--muted);margin-top:2px}
.sidebar-nav{flex:1;padding:1.1rem .8rem;display:flex;flex-direction:column;gap:5px}
.nav-item{position:relative;display:flex;align-items:center;gap:11px;padding:11px 13px;border-radius:12px;cursor:pointer;font-size:14px;font-weight:600;color:var(--muted);transition:.16s;border:none;background:none;width:100%;text-align:left;font-family:inherit}
.nav-item:hover{background:rgba(255,255,255,.05);color:var(--text)}
.nav-item.active{background:rgba(242,122,26,.13);color:var(--or2)}
.nav-item.active::before{content:"";position:absolute;left:-8px;top:50%;transform:translateY(-50%);width:3px;height:20px;border-radius:3px;background:var(--or)}
.nav-item .icon{font-size:16px;width:20px;text-align:center}
.sidebar-footer{padding:1rem .8rem;border-top:1px solid var(--border)}
.btn-logout{display:flex;align-items:center;gap:8px;padding:11px 13px;border-radius:12px;cursor:pointer;font-size:13px;font-weight:700;color:var(--red);background:rgba(251,107,102,.08);border:1px solid rgba(251,107,102,.18);width:100%;font-family:inherit;transition:.16s}
.btn-logout:hover{background:rgba(251,107,102,.16)}

/* MAIN */
.main{margin-left:250px;padding:2.2rem 2.4rem;flex:1;min-height:100vh}
.page-header{margin-bottom:1.9rem}
.page-title{font-size:26px;font-weight:800;letter-spacing:-.5px}
.page-sub{color:var(--muted);font-size:14px;margin-top:5px}

/* STATS */
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:1rem;margin-bottom:1.9rem}
.stat{background:linear-gradient(162deg,var(--card2),var(--card));border:1px solid var(--border);border-radius:18px;padding:1.35rem 1.5rem;cursor:pointer;transition:.2s;position:relative;overflow:hidden;box-shadow:0 24px 52px -40px rgba(0,0,0,.9)}
.stat::before{content:'';position:absolute;top:0;left:0;right:0;height:3px;background:linear-gradient(90deg,var(--or),var(--or2));opacity:0;transition:.2s}
.stat:hover{border-color:rgba(242,122,26,.32);transform:translateY(-3px)}
.stat:hover::before{opacity:1}
.stat.active-filter{border-color:rgba(242,122,26,.45)}
.stat.active-filter::before{opacity:1}
.stat-icon{font-size:19px;width:42px;height:42px;display:flex;align-items:center;justify-content:center;background:rgba(242,122,26,.12);border:1px solid rgba(242,122,26,.22);border-radius:12px;margin-bottom:.85rem}
.stat-val{font-size:33px;font-weight:800;line-height:1;letter-spacing:-.5px}
.stat-label{font-size:12px;color:var(--muted);margin-top:7px;font-weight:600}

/* TOOLBAR */
.toolbar{display:flex;align-items:center;gap:1rem;margin-bottom:1.25rem}
.search-box{position:relative;flex:1}
.search-box input{width:100%;padding:11px 14px 11px 40px;border:1.5px solid var(--border);border-radius:12px;font-size:14px;background:var(--card);color:var(--text);font-family:inherit;outline:none;transition:.18s}
.search-box input:focus{border-color:var(--or);box-shadow:0 0 0 3.5px rgba(242,122,26,.12)}
.search-box input::placeholder{color:var(--muted)}
.search-icon{position:absolute;left:13px;top:50%;transform:translateY(-50%);color:var(--muted);font-size:15px}
.filter-btns{display:flex;gap:6px}
.fbtn{padding:9px 14px;border-radius:10px;border:1.5px solid var(--border);background:var(--card);color:var(--muted);font-size:13px;font-weight:600;cursor:pointer;font-family:inherit;transition:.18s}
.fbtn:hover,.fbtn.active{border-color:var(--or);color:var(--or2);background:rgba(242,122,26,.08)}
.btn-refresh{padding:10px 15px;border-radius:10px;border:1.5px solid var(--border);background:var(--card);color:var(--muted);font-size:13px;font-weight:600;cursor:pointer;font-family:inherit;transition:.18s}
.btn-refresh:hover{border-color:var(--or);color:var(--or2)}

/* TABLE */
.table-wrap{background:linear-gradient(180deg,var(--card2),var(--card));border:1px solid var(--border);border-radius:18px;overflow:hidden;box-shadow:0 30px 60px -44px rgba(0,0,0,.9)}
.table-info{padding:1rem 1.5rem;border-bottom:1px solid var(--border);font-size:13px;color:var(--muted);display:flex;align-items:center;justify-content:space-between}
.table-info strong{color:var(--text)}
table{width:100%;border-collapse:collapse}
th{padding:13px 16px;text-align:left;font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.1em;color:var(--muted);border-bottom:1px solid var(--border);white-space:nowrap}
td{padding:15px 16px;font-size:13px;border-bottom:1px solid rgba(255,255,255,.05);vertical-align:middle}
tr:last-child td{border-bottom:none}
tr:hover td{background:rgba(255,255,255,.035)}
.badge{display:inline-flex;align-items:center;gap:4px;padding:5px 11px;border-radius:20px;font-size:11px;font-weight:700}
.badge-green{background:rgba(52,211,153,.13);color:#3DDC97;border:1px solid rgba(52,211,153,.24)}
.badge-gray{background:rgba(255,255,255,.06);color:var(--muted);border:1px solid var(--border)}
.badge-red{background:rgba(251,107,102,.13);color:#FB8A85;border:1px solid rgba(251,107,102,.24)}
.badge-yellow{background:rgba(245,184,74,.14);color:#FBCB6A;border:1px solid rgba(245,184,74,.24)}
.actions{display:flex;gap:6px;flex-wrap:wrap}
.action-btn{padding:6px 12px;border-radius:9px;border:none;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;transition:.15s;white-space:nowrap}
.action-btn.green{background:rgba(52,211,153,.14);color:#3DDC97;border:1px solid rgba(52,211,153,.22)}
.action-btn.green:hover{background:rgba(52,211,153,.24)}
.action-btn.orange{background:rgba(245,184,74,.14);color:#FBCB6A;border:1px solid rgba(245,184,74,.22)}
.action-btn.orange:hover{background:rgba(245,184,74,.24)}
.action-btn.blue{background:rgba(127,176,255,.14);color:#A9C8FF;border:1px solid rgba(127,176,255,.22)}
.action-btn.blue:hover{background:rgba(127,176,255,.24)}
.action-btn.red{background:rgba(251,107,102,.12);color:#FB8A85;border:1px solid rgba(251,107,102,.22)}
.action-btn.red:hover{background:rgba(251,107,102,.22)}
.user-avatar{width:34px;height:34px;border-radius:11px;background:linear-gradient(135deg,#FF9A42,#E0640C);display:inline-flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;margin-right:10px;flex-shrink:0;color:#fff;box-shadow:0 8px 18px -10px rgba(242,122,26,.7)}
.user-cell{display:flex;align-items:center}
.empty{padding:3rem;text-align:center;color:var(--muted);font-size:14px}
.loading{padding:3rem;text-align:center;color:var(--muted);font-size:14px}

/* TOAST */
.toast-wrap{position:fixed;bottom:1.5rem;right:1.5rem;z-index:9999;display:flex;flex-direction:column;gap:8px}
.toast{padding:13px 19px;border-radius:12px;font-size:13px;font-weight:600;color:#fff;box-shadow:0 14px 32px -12px rgba(0,0,0,.6);animation:slideIn .25s ease;display:flex;align-items:center;gap:8px}
.toast.success{background:linear-gradient(135deg,#10B981,#059669)}
.toast.error{background:linear-gradient(135deg,#EF4444,#DC2626)}
.toast.info{background:linear-gradient(135deg,#F27A1A,#E0640C)}
@keyframes slideIn{from{transform:translateX(100%);opacity:0}to{transform:translateX(0);opacity:1}}

@media(max-width:820px){
  .sidebar{width:100%;height:auto;min-height:0;position:static;flex-direction:row;align-items:center;flex-wrap:wrap;border-right:none;border-bottom:1px solid var(--border)}
  .sidebar-logo{border-bottom:none;padding:1rem 1.2rem;flex:1}
  .sidebar-logo .sub{display:none}
  .sidebar-nav{flex-direction:row;flex:none;padding:.6rem}
  .nav-item.active::before{display:none}
  .sidebar-footer{border-top:none;padding:.6rem 1rem}
  .main{margin-left:0;padding:1.4rem}
  .stats{grid-template-columns:repeat(2,1fr)}
  .table-wrap{overflow-x:auto}
}

/* 2026 ADMIN UI REFRESH */
:root{--bg:#F4F6F9;--sidebar:#171A21;--card:#FFFFFF;--card2:#FFFFFF;--border:#E4E8EF;--or:#F27A1A;--or2:#E9680D;--text:#18202F;--muted:#687386;--green:#128A62;--red:#D34545;--blue:#3276D2;--yellow:#B86B08}
body{background:#F4F6F9;color:var(--text)}

/* Login */
.login-wrap{background:radial-gradient(circle at 12% 12%,rgba(242,122,26,.13),transparent 28%),radial-gradient(circle at 88% 88%,rgba(23,26,33,.08),transparent 32%),linear-gradient(145deg,#F9FAFB,#EDF1F6)}
.login-box{max-width:410px;padding:2.5rem 2.35rem 2.25rem;background:rgba(255,255,255,.96);border:1px solid rgba(255,255,255,.9);border-radius:26px;box-shadow:0 28px 70px -38px rgba(20,30,50,.4),0 2px 8px rgba(20,30,50,.05)}
.login-box::before{background:linear-gradient(90deg,var(--or),#FFAA63);height:5px;bottom:auto;mask-image:none}
.login-logo{height:auto;overflow:visible;justify-content:center;padding:2px 0 6px}
.admin-brand{display:block;width:100%;height:auto;flex:0 0 auto}
.login-logo .admin-brand{width:228px;max-width:100%}
.login-subtitle{color:var(--muted);font-size:14px;margin:1.2rem 0 1.65rem}
.field label{color:#586274;font-size:11px;letter-spacing:.08em}
.field input,#blog-icerik{background:#F8FAFC!important;color:var(--text)!important;border-color:#DCE1E9!important}
.field input:hover,#blog-icerik:hover{border-color:#C8CFDA!important}
.field input:focus,#blog-icerik:focus{background:#fff!important;border-color:var(--or)!important;box-shadow:0 0 0 4px rgba(242,122,26,.12)!important}
.field input::placeholder,#blog-icerik::placeholder{color:#A0A8B5}
.btn-login{background:linear-gradient(135deg,#F27A1A,#E9680D);box-shadow:0 14px 28px -15px rgba(242,122,26,.72)}
.btn-login:disabled{cursor:wait;opacity:.72;transform:none}

/* Navigation */
.sidebar{width:264px;background:linear-gradient(180deg,#1B1E27 0%,#12151B 100%);border-right:0;box-shadow:12px 0 34px -28px rgba(14,18,27,.8)}
.sidebar-logo{padding:1.7rem 1.45rem 1.35rem;border-bottom-color:rgba(255,255,255,.08)}
.sidebar-logo .logo-row{height:auto;overflow:visible;justify-content:center;padding:14px 12px;background:#fff;border:1px solid rgba(255,255,255,.8);border-radius:14px;box-shadow:0 6px 18px rgba(0,0,0,.12)}
.sidebar-logo .admin-brand{width:184px;max-width:100%}
.sidebar-logo .sub{color:rgba(255,255,255,.46)!important;letter-spacing:.08em;text-transform:uppercase}
.sidebar-nav{padding:1.2rem .9rem;gap:7px}
.nav-item{padding:12px 14px;color:rgba(255,255,255,.62);border:1px solid transparent}
.nav-item:hover{background:rgba(255,255,255,.065);color:#fff}
.nav-item.active{background:linear-gradient(135deg,rgba(242,122,26,.2),rgba(242,122,26,.1));border-color:rgba(242,122,26,.2);color:#FFAA63}
.nav-item.active::before{left:-9px;height:24px;width:4px}
.nav-item .icon{display:grid;place-items:center;width:25px;height:25px;border-radius:7px;background:rgba(255,255,255,.06);font-size:14px}
.nav-item.active .icon{background:rgba(242,122,26,.17)}
.sidebar-footer{padding:1rem .9rem 1.2rem;border-top-color:rgba(255,255,255,.08)}
.btn-logout{color:#FFAAA5;background:rgba(211,69,69,.1);border-color:rgba(255,130,124,.16)}

/* Content */
.main{margin-left:264px;padding:0 2.35rem 3rem;min-width:0}
.topbar{height:78px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--border);margin-bottom:2rem}
.topbar-kicker{display:block;color:var(--or);font-size:10px;font-weight:800;letter-spacing:.13em;margin-bottom:3px}
.topbar strong{font-family:'Plus Jakarta Sans','Inter',sans-serif;font-size:16px;color:var(--text)}
.system-pill{display:inline-flex;align-items:center;gap:8px;padding:8px 12px;border:1px solid #DCE9E3;border-radius:999px;background:#F2FBF7;color:#167755;font-size:12px;font-weight:700}
.system-pill i{width:8px;height:8px;border-radius:50%;background:#22A875;box-shadow:0 0 0 4px rgba(34,168,117,.12)}
.page-header{margin-bottom:1.5rem}
.page-title{font-size:28px;letter-spacing:-.65px;color:#151D2A}
.page-sub{color:var(--muted);font-size:13.5px;margin-top:6px}

/* Summary cards */
.stats{gap:14px;margin-bottom:1.5rem}
.stat{background:#fff;border:1px solid var(--border);border-radius:18px;padding:1.25rem 1.35rem;box-shadow:0 8px 25px -22px rgba(26,39,63,.4)}
.stat::before{height:4px;background:var(--accent,var(--or));opacity:1;transform:scaleX(0);transform-origin:left}
.stat:hover{border-color:#D3D9E3;transform:translateY(-2px);box-shadow:0 16px 30px -24px rgba(26,39,63,.48)}
.stat:hover::before,.stat.active-filter::before{transform:scaleX(1)}
.stat.active-filter{border-color:color-mix(in srgb,var(--accent,var(--or)) 45%,white);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent,var(--or)) 9%,transparent)}
.stat:nth-child(1){--accent:#64748B}.stat:nth-child(2){--accent:#8B5CF6}.stat:nth-child(3){--accent:#D98B0B}.stat:nth-child(4){--accent:#3B82F6}.stat:nth-child(5){--accent:#E05252}
.stat-icon{width:40px;height:40px;margin-bottom:.9rem;border:0;border-radius:11px;background:color-mix(in srgb,var(--accent,var(--or)) 10%,white);font-size:18px}
.stat-val{font-size:30px;color:#171F2D}
.stat-label{color:var(--muted);font-size:11.5px;text-transform:uppercase;letter-spacing:.04em}

/* Search and safety message */
.toolbar{gap:.75rem;margin-bottom:1rem;padding:10px;background:#fff;border:1px solid var(--border);border-radius:15px;box-shadow:0 8px 24px -23px rgba(26,39,63,.45)}
.search-box input{background:#F8FAFC;border-color:#E0E5EC;color:var(--text);padding:11px 14px 11px 42px}
.search-box input:focus{background:#fff}
.btn-refresh{background:#fff;color:#4D596B;border-color:#DDE2EA;padding:10px 16px}
.btn-refresh:hover{border-color:rgba(242,122,26,.5);color:var(--or2);background:#FFF8F2}
.security-note{display:flex;align-items:center;gap:11px;margin:0 0 1rem;padding:11px 14px;border:1px solid #DCE6F5;border-radius:13px;background:#F7FAFF;color:#526075}
.security-note .security-icon{display:grid;place-items:center;width:34px;height:34px;flex:0 0 34px;border-radius:10px;background:#EAF2FF;font-size:15px}
.security-note strong{display:block;color:#253147;font-size:12px;margin-bottom:2px}
.security-note span:last-child{font-size:11.5px;line-height:1.4}

/* Tables */
.table-wrap{background:#fff;border-color:var(--border);border-radius:18px;box-shadow:0 10px 28px -25px rgba(26,39,63,.5)}
.table-info{padding:1rem 1.25rem;background:#FBFCFD;color:var(--muted)}
th{padding:13px 15px;background:#F8FAFC;color:#778296;border-color:#E6EAF0;font-size:10px;letter-spacing:.09em}
td{padding:14px 15px;border-color:#EDF0F4;color:#303A4B}
tr:hover td{background:#FCF8F4}
.badge{padding:5px 10px;border-radius:999px}
.badge-green{background:#ECF9F4;color:#117A58;border-color:#D2F0E3}
.badge-gray{background:#F1F3F6;color:#687386;border-color:#E5E8ED}
.badge-red{background:#FFF0EF;color:#BE3E39;border-color:#FFD9D6}
.badge-yellow{background:#FFF7E8;color:#A46008;border-color:#F8E5B7}
.action-btn{padding:7px 10px;border-radius:8px}
.action-btn.green{background:#ECF9F4;color:#117A58;border-color:#D2F0E3}
.action-btn.orange{background:#FFF4E8;color:#B85A0A;border-color:#FADBC0}
.action-btn.blue{background:#EDF5FF;color:#2867B8;border-color:#D4E6FC}
.action-btn.red{background:#FFF0EF;color:#BE3E39;border-color:#FFD9D6}
.action-btn.green:hover{background:#DDF5EA}.action-btn.orange:hover{background:#FFE8D2}.action-btn.blue:hover{background:#DDECFD}.action-btn.red:hover{background:#FFE0DE}
.user-avatar{background:linear-gradient(135deg,#FF9945,#E9680D);border-radius:10px}
.user-cell span{color:#202938}
.loading,.empty{color:var(--muted)}

/* Blog and invoice modal */
#page-blog .table-wrap[style]{padding:1.4rem!important}
#page-blog [style*="color:#fff"],#blog-liste [style*="color:#fff"]{color:var(--text)!important}
#blog-liste>div{border-bottom-color:#EDF0F4!important}
#fatura-modal{background:rgba(16,22,32,.58)!important;backdrop-filter:blur(5px)}
#fatura-modal>div{background:#fff!important;border:1px solid var(--border)!important;box-shadow:0 30px 70px -30px rgba(14,22,36,.6)!important}
#fatura-modal [style*="background:rgba(255,255,255,.04)"]{background:#F7F9FC!important;border:1px solid #E9EDF2}
#fatura-modal [style*="color:#fff"]{color:var(--text)!important}
#fatura-modal button{background:#F3F5F8!important;border-color:#E0E5EC!important;color:#3A4557!important}

@media(max-width:1040px){
  .main{padding-left:1.5rem;padding-right:1.5rem}
  .stats{grid-template-columns:repeat(3,1fr)}
}
@media(max-width:820px){
  body{display:block}
  .app{display:none;flex-direction:column}
  .sidebar{width:100%;position:static;display:grid;grid-template-columns:1fr auto;box-shadow:none}
  .sidebar-logo{padding:1rem 1.1rem}.sidebar-logo .logo-row{height:auto;width:174px;max-width:100%;padding:10px 12px}.sidebar-logo .admin-brand{width:148px}
  .sidebar-nav{grid-column:1/-1;order:3;width:100%;display:grid;grid-template-columns:repeat(3,1fr);padding:.65rem .8rem .8rem;border-top:1px solid rgba(255,255,255,.07)}
  .nav-item{justify-content:center;padding:10px 8px}.nav-item.active::before{display:none}
  .sidebar-footer{grid-column:2;grid-row:1;padding:.8rem}
  .btn-logout{width:auto;font-size:0;padding:10px}.btn-logout::first-letter{font-size:15px}
  .main{margin-left:0;padding:0 1rem 2rem;width:100%}
  .topbar{height:66px;margin-bottom:1.4rem}
  .page-title{font-size:24px}.stats{grid-template-columns:repeat(2,1fr)}
  .toolbar{align-items:stretch}.btn-refresh{flex:0 0 auto}
  .table-wrap{overflow-x:auto}.table-wrap table{min-width:940px}
  #page-blog>div[style*="grid-template-columns"]{grid-template-columns:1fr!important}
}
@media(max-width:520px){
  .login-wrap{padding:16px}.login-box{padding:2.2rem 1.35rem 1.8rem;border-radius:22px}
  .topbar strong{font-size:14px}.system-pill{padding:7px 9px;font-size:11px}
  .stats{gap:10px}.stat{padding:1rem}.stat-val{font-size:26px}.stat-icon{width:36px;height:36px}
  .toolbar{flex-direction:column}.btn-refresh{width:100%}
  .security-note{align-items:flex-start}
  .nav-item{font-size:12px;gap:6px}.nav-item .icon{display:none}
  #fatura-modal>div{padding:1.25rem!important}#fatura-modal>div>div:nth-child(2){grid-template-columns:1fr!important}
}

/* Statistics dashboard */
#page-istatistikler{--analytics-orange:#F27A1A;--analytics-purple:#8360D6;--analytics-teal:#15947B}
.analytics-heading{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:24px}
.analytics-eyebrow{font-size:10px;font-weight:800;letter-spacing:.16em;color:var(--or2);margin-bottom:8px}
.analytics-update{font-size:11px;color:var(--muted);margin-top:8px}
.analytics-refresh{border:1px solid #DDE2EA;background:#fff;padding:11px 16px;border-radius:12px;font-family:inherit;font-size:12px;font-weight:600;color:var(--text);cursor:pointer;white-space:nowrap}
.analytics-refresh:hover{border-color:var(--or);background:#FFF8F2}.analytics-refresh:focus-visible{outline:3px solid #FFC890;outline-offset:3px}
.analytics-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-bottom:22px}
.analytics-kpi{position:relative;background:#fff;border:1px solid var(--border);border-radius:20px;padding:22px;overflow:hidden;box-shadow:0 9px 24px -22px #18202f66}
.analytics-kpi.featured{background:linear-gradient(130deg,#202938,#131A26);color:#fff;border-color:#202938}
.analytics-kpi.featured:after{content:'';position:absolute;width:140px;height:140px;border:24px solid #ffffff06;border-radius:50%;right:-60px;top:-55px;pointer-events:none}
.analytics-kpi-top{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;font-weight:600;color:var(--muted)}
.featured .analytics-kpi-top{color:#CBD3DF}.analytics-symbol{display:grid;place-items:center;width:32px;height:32px;border-radius:10px;background:#FFF1E4;color:#CA600D;font-size:15px}.featured .analytics-symbol{background:#ffffff13;color:#FFAF6D}
.analytics-value{font-family:'Plus Jakarta Sans','Inter',sans-serif;font-weight:800;font-size:32px;letter-spacing:-1px;margin:16px 0 8px;line-height:1.15;font-variant-numeric:tabular-nums}
.analytics-kpi-note{font-size:11px;color:var(--muted);line-height:1.5}.featured .analytics-kpi-note{color:#B6C1D0}
.analytics-grid{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:20px;margin-bottom:20px}
.analytics-panel{min-width:0;background:#fff;border:1px solid var(--border);border-radius:20px;padding:24px;box-shadow:0 9px 24px -22px #18202f44}
.analytics-panel-title{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px}.analytics-panel h2{font-size:15px;letter-spacing:-.2px;margin:0}.analytics-caption{font-size:12px;color:var(--muted);line-height:1.6;margin:0}.analytics-tag{font-size:10px;font-weight:700;padding:6px 9px;border-radius:8px;background:#F4F6F9;color:#687386;white-space:nowrap}
.analytics-bars{height:210px;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:16px;margin-top:22px}
.analytics-bar-column{display:flex;flex-direction:column;align-items:center;min-width:0}.analytics-bar-track{width:100%;flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;border-bottom:1px solid #E5EAF1;background:repeating-linear-gradient(to top,transparent 0,transparent 43px,#F2F4F8 44px,#F2F4F8 45px)}
.analytics-bar-value{font-size:12px;font-weight:700;color:#526075;margin-bottom:8px}.analytics-bar{width:68%;max-width:48px;background:linear-gradient(180deg,#FFC38C,#F27A1A);border-radius:8px 8px 0 0;min-height:0}.analytics-bar-column:last-child .analytics-bar{background:linear-gradient(180deg,#FC994C,#E9680D)}
.analytics-bar-label{font-size:11px;color:var(--muted);padding-top:12px;white-space:nowrap}.analytics-bar-column:last-child .analytics-bar-label{color:var(--or2);font-weight:700}
.analytics-empty{font-size:12px;color:var(--muted);padding-top:12px;min-height:28px}
.analytics-donut-wrap{display:flex;align-items:center;justify-content:center;margin:24px 0}.analytics-donut{width:160px;height:160px;border-radius:50%;display:grid;place-items:center;background:#EEF1F6}.analytics-donut-hole{width:126px;height:126px;border-radius:50%;background:#fff;display:flex;flex-direction:column;justify-content:center;align-items:center}.analytics-donut-hole strong{font-size:28px;letter-spacing:-1px}.analytics-donut-hole span{font-size:11px;color:var(--muted);margin-top:4px}
.analytics-legend{display:grid;gap:12px}.analytics-legend-row{display:flex;align-items:center;gap:9px;font-size:12px;color:#526075}.analytics-dot{height:8px;width:8px;border-radius:50%;flex:0 0 8px}.analytics-legend-row strong{margin-left:auto;color:var(--text);font-variant-numeric:tabular-nums}.analytics-legend-row small{width:36px;text-align:right;color:var(--muted)}
.analytics-insights{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}.analytics-insight{border:1px solid var(--border);border-radius:16px;padding:20px;background:#fff;display:flex;align-items:flex-start;gap:12px}.analytics-insight strong{font-size:23px;display:block;margin:0 0 5px;letter-spacing:-.5px}.analytics-insight p{font-size:12px;margin:0 0 5px;font-weight:600}.analytics-insight small{font-size:11px;color:var(--muted);line-height:1.5;display:block}.analytics-footnote{font-size:11px;color:var(--muted);line-height:1.7;margin-top:16px}
@media(max-width:1150px){.analytics-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.analytics-grid{grid-template-columns:minmax(0,1.2fr) minmax(0,1fr)}.analytics-insights{grid-template-columns:1fr}.analytics-insight{align-items:center}}
@media(max-width:650px){.analytics-heading{align-items:flex-start}.analytics-refresh{padding:10px;font-size:11px}.analytics-grid{grid-template-columns:1fr}.analytics-kpis{gap:10px}.analytics-kpi{padding:16px;border-radius:16px}.analytics-value{font-size:27px}.analytics-kpi-top{font-size:11px}.analytics-symbol{width:26px;height:26px}.analytics-panel{padding:20px}.analytics-bars{gap:9px;height:190px}.analytics-bar-label{font-size:10px}.analytics-heading .page-title{font-size:25px}}

.analytics-clickable{font-family:inherit;text-align:left;color:inherit;cursor:pointer;width:100%;transition:border-color .18s,box-shadow .18s,transform .18s}
.analytics-clickable:hover{border-color:#F6B17A;box-shadow:0 10px 26px -18px #F27A1A66;transform:translateY(-2px)}
.analytics-clickable:focus-visible{outline:3px solid #F7B279;outline-offset:3px}.analytics-kpi.analytics-clickable{display:block}.analytics-legend-row.analytics-clickable{padding:8px;border:1px solid transparent;border-radius:9px;background:transparent}.analytics-bar-column.analytics-clickable{border:0;padding:0;background:transparent;display:flex}.analytics-kpi.featured{color:#fff}
.analytics-detail{width:min(1000px,calc(100% - 32px));max-height:85vh;margin:auto;border:1px solid #E4E8EF;border-radius:22px;padding:0;color:var(--text);background:#fff;box-shadow:0 32px 100px #10182740}
.analytics-detail::backdrop{background:#121A2B88;backdrop-filter:blur(4px)}
.analytics-detail-header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:24px 24px 18px;border-bottom:1px solid var(--border)}
.analytics-detail-header h2{font-size:21px;margin:0 0 8px;letter-spacing:-.4px}.analytics-detail-header p{font-size:12px;color:var(--muted);line-height:1.6;margin:0}
.analytics-detail-close{border:1px solid var(--border);border-radius:10px;background:#F8FAFC;color:var(--text);width:36px;height:36px;font-size:20px;cursor:pointer;flex:0 0 36px}.analytics-detail-close:focus-visible{outline:3px solid #F7B279;outline-offset:2px}
.analytics-detail-summary{margin:18px 24px;padding:12px 16px;border-radius:12px;background:#FFF5EA;color:#A54D0B;font-size:13px;font-weight:600;line-height:1.6}
.analytics-detail-table{overflow:auto;padding:0 24px 24px}.analytics-detail table{width:100%;border-collapse:collapse}.analytics-detail th{white-space:nowrap}.analytics-detail td{font-size:12px;white-space:nowrap}.analytics-detail td:first-child{font-weight:600}.analytics-detail-empty{text-align:center!important;padding:28px!important;color:var(--muted)}
@media(max-width:650px){.analytics-detail-header{padding:20px 16px}.analytics-detail-summary{margin:16px}.analytics-detail-table{padding:0 16px 16px}}

/* Member workspace */
#page-kullanicilar .stats{grid-template-columns:repeat(5,minmax(0,1fr));gap:12px}
#page-kullanicilar button.stat{font-family:inherit;text-align:left;color:var(--text);cursor:pointer;min-width:0;padding:18px;position:relative}
#page-kullanicilar .stat-val{font-size:29px}#page-kullanicilar .stat-icon{width:34px;height:34px;font-size:15px;margin-bottom:14px}#page-kullanicilar .stat-label{font-size:10px;letter-spacing:.04em}
#page-kullanicilar .stat.active-filter{background:linear-gradient(140deg,#FFF8F1,#fff);border-color:#F4B17B;box-shadow:0 0 0 2px #F27A1A10}
#page-kullanicilar .stat.active-filter::after{content:'✓';position:absolute;right:14px;top:14px;background:#F27A1A;color:#fff;border-radius:50%;width:18px;height:18px;font-size:11px;display:grid;place-items:center}
#page-kullanicilar button:focus-visible,#user-manage input:focus-visible,#user-manage select:focus-visible{outline:3px solid #F6B680;outline-offset:3px}
#page-kullanicilar .toolbar{flex-wrap:wrap;padding:14px;gap:12px;border-radius:18px}#page-kullanicilar .search-box{flex:1;min-width:200px}
.users-sort{font-size:10px;font-weight:700;color:var(--muted);display:flex;align-items:center;gap:8px}.users-sort select{font-family:inherit;border:1px solid #DDE2EA;border-radius:10px;padding:10px;color:var(--text);background:#F8FAFC;font-size:12px;max-width:210px}
.users-clear{border:0;background:transparent;color:#8C500F;font-family:inherit;font-weight:600;font-size:12px;cursor:pointer;padding:10px}
.users-help{display:flex;gap:9px;align-items:flex-start;color:var(--muted);font-size:12px;line-height:1.6;margin:14px 3px 18px}.users-help>span:first-child{color:var(--or2)}
#page-kullanicilar .table-wrap{overflow:hidden}#page-kullanicilar .table-info{flex-wrap:wrap;gap:10px}.users-table-scroll{overflow:auto}#page-kullanicilar table{min-width:950px}#page-kullanicilar td{padding:17px 14px}#page-kullanicilar tbody tr:hover td{background:#FFF9F3}
.users-person{display:flex;gap:10px;align-items:center}.users-person strong{display:block;max-width:190px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:13px}.users-person small{font-size:10px;color:var(--muted);display:block;margin-top:5px}.users-person .user-avatar{width:36px;height:36px;background:#FFF0E2;color:#C66011;border:1px solid #F8DEC5;border-radius:12px;flex:0 0 36px}
.users-login-count{display:inline-flex;align-items:center;justify-content:center;min-width:32px;padding:6px 9px;background:#F2F5FA;border-radius:9px;font-weight:700;color:#526075;font-variant-numeric:tabular-nums}
.users-manage-btn{font-family:inherit;border:1px solid #F5C79F;background:#FFF4E8;color:#AE530B;border-radius:10px;padding:9px 14px;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap}.users-manage-btn:hover{background:#FFE5CC;border-color:#F27A1A}.users-fatura{font-size:11px;color:#128A62}.users-fatura.missing{color:var(--muted)}
.users-pagination{padding:14px 18px;display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid var(--border);font-size:12px;color:var(--muted)}.users-pagination>div{display:flex;gap:8px}.users-pagination button{font-family:inherit;border:1px solid #DDE2EA;background:#fff;border-radius:9px;padding:8px 12px;color:#526075;font-size:12px;cursor:pointer}.users-pagination button:disabled{opacity:.4;cursor:default}
.user-manage-dialog{max-width:740px}.user-manage-content{padding:22px 24px}.user-profile-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:22px}.user-profile-summary div{padding:12px;background:#F7F9FC;border-radius:12px}.user-profile-summary dt{font-size:10px;color:var(--muted);margin-bottom:7px}.user-profile-summary dd{font-size:13px;font-weight:700;margin:0;overflow-wrap:anywhere}
.user-manage-section{border:1px solid var(--border);border-radius:16px;padding:18px;margin-bottom:16px}.user-manage-section h3{font-size:14px;margin:0 0 6px}.user-manage-section p{font-size:12px;color:var(--muted);line-height:1.6;margin:0 0 14px}.user-manage-fields{display:flex;gap:10px;flex-wrap:wrap;align-items:end}.user-manage-fields label{flex:1;min-width:160px;font-size:11px;font-weight:600;color:#526075}.user-manage-fields input,.user-manage-fields select{display:block;width:100%;padding:11px;border:1px solid #DDE2EA;background:#F8FAFC;color:var(--text);border-radius:10px;font:inherit;margin-top:7px;min-height:42px}
.user-save{font-family:inherit;background:#F27A1A;border:1px solid #E9680D;color:#fff;padding:11px 16px;border-radius:10px;font-size:12px;font-weight:700;cursor:pointer;min-height:42px}.user-save:disabled{opacity:.5;cursor:wait}.user-secondary{font-family:inherit;background:#fff;border:1px solid #DDE2EA;color:#526075;padding:10px 14px;border-radius:10px;font-size:12px;font-weight:600;cursor:pointer}.user-danger{border-top:1px solid var(--border);padding-top:18px;display:flex;align-items:center;justify-content:space-between;gap:14px}.user-danger small{color:var(--muted);font-size:11px;line-height:1.6}.user-delete{font-family:inherit;white-space:nowrap;padding:10px 14px;border:1px solid #F3D0D0;background:#FFF6F6;color:#C14444;border-radius:10px;font-size:12px;font-weight:600;cursor:pointer}.user-manage-status{font-size:12px;min-height:20px;color:#128A62;margin:12px 0 0}
@media(max-width:1120px){#page-kullanicilar .stats{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:650px){#page-kullanicilar .stats{grid-template-columns:repeat(2,minmax(0,1fr))}#page-kullanicilar .stats .stat:first-child{grid-column:1/-1}#page-kullanicilar .toolbar{align-items:stretch}#page-kullanicilar .search-box{flex-basis:100%}.users-sort{flex:1}.users-sort select{width:100%}.users-pagination{flex-direction:column;align-items:flex-start}.user-manage-content{padding:18px 16px}.user-profile-summary{grid-template-columns:repeat(2,minmax(0,1fr))}.user-danger{align-items:flex-start}}

@media(max-width:650px){#page-kullanicilar .users-table-scroll table{min-width:0}#page-kullanicilar .users-table-scroll thead{display:none}#page-kullanicilar .users-table-scroll tbody,#page-kullanicilar .users-table-scroll tr{display:block}#page-kullanicilar .users-table-scroll tr{padding:12px 16px;border-bottom:1px solid var(--border)}#page-kullanicilar .users-table-scroll td{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:8px 0;border:0;overflow-wrap:anywhere;font-size:12px}#page-kullanicilar .users-table-scroll td::before{content:attr(data-label);font-size:10px;font-weight:600;color:var(--muted);white-space:nowrap}#page-kullanicilar .users-table-scroll td:first-child::before,#page-kullanicilar .users-table-scroll td:last-child::before{display:none}#page-kullanicilar .users-manage-btn{width:100%}.users-person strong{max-width:240px}}

.blog-overview{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin:0 0 22px}.blog-overview-card{font-family:inherit;text-align:left;border:1px solid var(--border);border-radius:18px;background:#fff;padding:18px 22px;color:var(--text);cursor:pointer;position:relative}.blog-overview-card span{font-size:12px;font-weight:600;color:var(--muted)}.blog-overview-card strong{display:block;font-size:29px;letter-spacing:-1px;margin:10px 0 5px}.blog-overview-card small{font-size:11px;color:var(--muted)}.blog-overview-card.selected{border-color:#F4B17B;background:linear-gradient(135deg,#FFF7EF,#fff)}.blog-overview-card.selected:after{content:'✓';position:absolute;right:18px;top:18px;color:var(--or2);font-weight:800}.blog-overview-card:hover{border-color:var(--or)}
.blog-workspace{display:grid;grid-template-columns:minmax(0,1.12fr) minmax(0,1fr);gap:22px;align-items:start}.blog-panel{background:#fff;border:1px solid var(--border);border-radius:20px;padding:22px;min-width:0;box-shadow:0 9px 24px -22px #18202f44}.blog-panel-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:22px}.blog-panel-heading h2{font-size:16px;margin:0 0 6px}.blog-panel-heading p{font-size:12px;color:var(--muted);margin:0;line-height:1.5}
#page-blog .field{margin-bottom:18px}#page-blog label{font-size:11px;font-weight:600;color:#526075;display:block;margin-bottom:8px}#page-blog input:not([type=checkbox]),#page-blog textarea{display:block;width:100%;padding:12px 14px;border:1px solid #DDE2EA;border-radius:11px;font-family:inherit;font-size:13px;color:var(--text);background:#F8FAFC;line-height:1.65}#page-blog textarea{resize:vertical}#page-blog input:focus,#page-blog textarea:focus{outline:0;border-color:var(--or);box-shadow:0 0 0 3px #F27A1A16}.blog-format-help,.blog-field-help,.blog-wordcount{font-size:10px;color:var(--muted);line-height:1.7}.blog-format-help{padding:9px 12px;background:#F4F6FA;border-radius:9px;margin-bottom:8px}.blog-wordcount{margin-top:7px;text-align:right}.blog-field-help{display:block;margin-top:5px}.blog-seo{padding:16px;border:1px dashed #D6DFEB;border-radius:14px;background:#FBFCFE;margin-bottom:18px;overflow-wrap:anywhere}.blog-seo-label{font-size:9px;font-weight:800;letter-spacing:.12em;color:#7F8C9F;margin-bottom:12px}.blog-seo-url{font-size:10px;color:#5B7063;margin-bottom:7px}.blog-seo-title{font-size:16px;color:#2956B1;font-weight:600;line-height:1.4}.blog-seo p{font-size:12px;line-height:1.6;color:#596478;margin:7px 0 10px}.blog-seo small{font-size:10px;color:#8690A1}
#page-blog .blog-publish-toggle{display:flex;align-items:center;gap:12px;padding:14px;border:1px solid #E5EAF1;border-radius:12px;margin-bottom:18px;cursor:pointer}.blog-publish-toggle input{width:18px;height:18px;accent-color:var(--or)}.blog-publish-toggle strong{display:block;font-size:12px}.blog-publish-toggle small{display:block;font-size:11px;color:var(--muted);margin-top:5px;font-weight:400}.blog-editor-actions{display:flex;gap:9px;flex-wrap:wrap;align-items:center}.blog-editor-feedback{font-size:12px;line-height:1.6;min-height:20px;color:var(--green);margin:12px 0 0}.blog-library-search{margin-bottom:12px}.blog-library-list{max-height:1000px;overflow-y:auto}.blog-entry{padding:20px 0;border-bottom:1px solid #EDF0F4}.blog-entry:first-child{padding-top:8px}.blog-entry:last-child{border-bottom:0}.blog-entry-heading{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}.blog-entry h3{font-size:14px;line-height:1.55;margin:0;color:#253147;overflow-wrap:anywhere}.blog-entry-excerpt{font-size:12px;color:var(--muted);line-height:1.7;margin:9px 0}.blog-entry-meta{font-size:10px;color:#8A94A4;margin:9px 0 13px;line-height:1.6;overflow-wrap:anywhere}.blog-entry-actions{display:flex;gap:7px;flex-wrap:wrap}.blog-entry-actions button,.blog-entry-actions a{font-family:inherit;font-size:11px;border-radius:8px;border:1px solid #DDE2EA;background:#fff;padding:7px 10px;text-decoration:none;color:#526075;font-weight:600;cursor:pointer}.blog-entry-actions .blog-edit{background:#FFF4E8;color:#AE530B;border-color:#F5D6B8}.blog-entry-actions .blog-delete{color:#C14444;border-color:#F1D6D6;background:#FFF9F9}#page-blog button:focus-visible,#blog-preview button:focus-visible{outline:3px solid #F6B680;outline-offset:3px}.blog-entry .badge{font-size:9px;white-space:nowrap;padding:4px 7px;margin-top:3px}
.blog-preview-content{padding:26px;color:#374151;font-size:15px;line-height:1.9}.blog-preview-content h1{font-size:28px;line-height:1.35;letter-spacing:-.5px;margin:0 0 16px;color:var(--text)}.blog-preview-description{color:var(--muted);padding-bottom:18px;margin-bottom:20px;border-bottom:1px solid var(--border)}.blog-preview-body h2{font-size:21px;margin:28px 0 12px;line-height:1.4}.blog-preview-body h3{font-size:17px;margin:22px 0 10px}.blog-preview-body p{margin:0 0 16px}.blog-preview-body ul{padding-left:22px;margin-bottom:18px}.blog-preview-body a{color:var(--or2)}
@media(max-width:1150px){.blog-workspace{grid-template-columns:1fr}.blog-library-list{max-height:750px}}@media(max-width:650px){.blog-panel{padding:18px 16px}.blog-overview{gap:9px}.blog-overview-card{padding:14px 12px;border-radius:14px}.blog-overview-card span{font-size:11px}.blog-overview-card strong{font-size:25px}.blog-overview-card small{font-size:9px}.blog-overview-card.selected:after{right:10px;top:10px;font-size:10px}.blog-preview-content{padding:20px 16px}}
</style>
</head>
<body>

<!-- LOGIN -->
<div class="login-wrap" id="login-section">
  <div class="login-box">
    <div class="login-logo" style="flex-direction:column;gap:8px">
      <svg class="admin-brand" viewBox="38 88 244 130" width="244" height="130" role="img" aria-label="komisyonhesap" xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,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Y1w72yQy43KbTe0lueQH5e8U2M/hhx9Ol1xyCeI4RpZluOqqq7D//vsLrTXWrFmDww47jK699tolNbKf+cxncMopp+TuUBRhdnYW+++/P910001IkgQqy6CJ8MQnPQkveP7z8fjHPx4LCwu44YYbcOWVV46xvyJoce655+J1r3udGA6HSJIE69atwzOe8Qy6/fbb0el0MBwOIYTAYYcdhr333htZluEHP/gBfvjDH0IKII6jfFNJASEjZFmG3XbbDS996UuxYsUK/O53v8NFF12ENWvWoJOMoseQuO6667DnnnsKIQR+8pOf0D777DMWbvvvvz+uuuoqIYTAlVdeSQceeCCSOIbSGp1OByeeeCIOOuigXNDcdReuvfZaXHjhhVi7di2e85zn4Dvf+Y5YtmwZbr75Ztp3333H1vTy5cvx85//HDvttJMou6ZSSjzwwAPYY4896P777x/jjz/60Y/w7Gc/Wzz00EPYb7/96He/+x06nc7YQ9htt91w4IEHYosttkC/38e11147Lm1MkgRaKRCAK6+8EgcccIAogic333wz7bXXXuNAT5ZlWL5sOY448gjsuuuuWFhYwFVXXYUf/ehHeZQvjpGmKV75yiNw4de/JpQQEH/+DQ0/+AJ00/tBGkDUg6Y+ZjfdGcnuByPZ8glQ6x9G9vNvo/vHXyGe6UHHCoNHU4h3XIzpPV4q9HAI6nQwe/b/o943Pwm59TSidIh+shx4xssQPf0liLubIH3g90h/cSm6f/ghZLeHaLCAh1UPy9/5LSS7HCAggNnz/46mv/XvkJstA+bnsLDNMxEdcCw6W+2EbDiPwe9/AvHzi9D5028wfPzO6P3NBcBWewqRDiCSLtJ7fkrpRw5CPLUM6TNeju4u+4A2Ww3KFOSDd6P/f19H73dXIOn1oBbmsb67Csv+5ceItthVQCsooTB/xtG07Cdfg16+AphLoecWkO3+bIg9D0OSrETWfwT4/fXALd9HLPuQSQ96to/h7i9E9+2XiEjkwReSGpEmQEYsxpmm7T65KWPGrJGqKclxUevMT9PPTNebvld3fXlMhdVy2GGHLXGBv//97xMRYd26ddh///1ztyhJKIpy1+qTn/zk2KUq3Kh/+Zd/IQDU7XYpiiISQtB73vMemp2d3SA364c//CHtuOOO42dKKWnbbbel++67b2xin3vuuePfF67mV77yFare6+Mf/zhJISiJJUVSUCQlAaDjjz+e5ufnl1x700030Y477khRJGmql7vEJ5544vie119/PQkhxu+57777jt3OD33owySEoN7IVTz11FOpjuLpxhtvpMMPP5x++ctfLoEGXvGKV4znBwB9+MMfXuIGF/P4hS98Yey6A6ADDzyQinV6xzvescEcv+9979vgPYkI3/zmN2mzzTYjADTVyZ/5zL32on6/P7bE3/nOd47XVkpJ22yzDf30pz/d4L3+7d/+jaSUS9biVzf+gogIw7tvpnXHr6LsLaD02C5lrwet/+hBNFxzF2VEuZtMhOHCLOY++yZSbwGlf7OcBm8ArT/jTaS0Qqo1Bnf8jNYdO0PZcT0anCBo3cmraOGW7xCNmrArIgyJkNIs5r59OvWPjYhO7FL/jaDZz7ycFGloGmL2Ey+n9K2C6KQu9f/mcdR/8PekSuMgIsz278fcue+n+evOp5QIc0qD9ABaDaGJMPuzC2lwzy9JF9AEEdLROLKsj7kzj6XsRFB6ygwtvAk0f8PZ4znr3/gNWnhjRPqkDqlje7T+KND8eR+iYTYLVb4Pacxe/Tl69IQZ0sdJGv51l/pvFDS4+n8oJYJOh9CkoAyywMf1LUNptmtsv6tzuavfMWJtTQZWJ9xMQpCDNZafVxyEAgMsDt0111xDg8EAB41wpjiOKUkSAkAf/OAHN8CTHnzwQaxevZqEEOPr3vOe91AxnjRNxxhf8cybbrqJVq1aNT5QAOijH/3oeCOddNJJJIQY/+6YY47JD9xwOL5fITReeNAL8vEnuQDfZZedqQhODEeuYSGIC8HaTXLMbvfddx8LkGuvvZaEEGNFsM8++1DxjI985CMkhKDp7hQJgI4++mgqNkaB3xXCrvijlBq/78UXX7xEyey22260sLCwgTIq8NNiLc466ywiItx777201VZbkZRy/Lv3vve9Y6y2mJcypnn55ZdTr9ulJIrHz73kkkuoGO/++++/ZI4///nPExFhYWFhfK/iHQ8++OAlAvwT//Fv+bW3/5LWHLspqTcKUm+UtP6ElTT/51+QIgIN5qHTDNlwAE0ag4d+RfNvfzzR8VOUvkXQ3D/vRsP5NVBEmL3oX2j4loj0KVO0/hjQ+ktPJ02ENM0wzBR0NoAezEMPc4G09mMvpuFbQHTSDPX/dmtaeOhO0qQx9x+HkjpJkD4pofmTVlF2z6/y+2hCmqVIFwbI1ADpSLBpnULrIbTOkJFGpob57zRBaTUWmrkgzudi+PAdNPv2zYhOTGj4FkFz//shykb5iuv+81XUfw2of+I0LbwaNHfm22lAhDQlqHQBaZohG8wjTXNhu/7yT9LCsSA6ZYqGJwia/9cX0jAbCWOlkGnlPOdcOVPOTDDJiqqA8xG0slrO5EN+yanlCymkriPYtFWPRFGE4XCIo48+mq644gp0u91xUOJd73oX/umf/kn0+31EUTRmSvnRj35E99577zgy/PSnPx2nnXaaqKamFDlmCwsLeNrTnibe+c53LinD+8Y3vjHG6v785z8vef+DDz54Sa5aOYXlJS95yfjnAPDc5x6AXq+HLMuQJAmiKEKBf+23337YZOUKDNNc4Nx3332YnZ2tnY/iOQCw11575YJO5e7i2WefjQMOOIA++clP0k9/+lMqcNACdyxc9sKdfuELXyh222238ZhuuukmXHPNNSSEQAEj3HLLLXT11VcjjmMMh0Nst912eMlLXiIA4Oqrr8b9998/hgN23313/OM//qMo3NciH7DIf+z3+zjooIPEsccei1RlSEYkF1//+tcBAI888ghuu+228dpusskmOOigg6C1Hs9ZHMfjA3PISw5ZMjd33nnnYiJ5FEEkIk843vVA9LZ+utDZEFmSQEiCjKKcd3L5zmJ+620x0AuIRARK1wGDWRIgyLuuh+wBWmeIVm6B7rMOQabWI9JziPUCNCnoiJBhPYTqQ+xxMIY6AkUC0bqHIO64FgICg1WroRcIChHidQ9j/rOvxeBHnybxx5soU49A9DqIZAcR+hDZIM/ZoRiECJHWiEYlfEJkoPUPY3jPz2nhd1dR/zc/oOy319LwDz+m9M6fQaMHSgXSlCDW35+nwszdD9xzK5KuQNzvY7jtzui84oMiUhpAH0ImiCINSroQgqDTFL0DjhODHfYFDQaIky70H28A3fcbIpmASENCo+mnWq3i21aB+4lNGf/clJc6NhduPSCnJM6WVJsneCp0ul2ccsop+PWvf40kScZM0W9729tw+umni+IAl8dy8803jzGiLMtw5JFHotvtjrGlMm5Q4FJEhFe96lX40Ic+hPXr14OIcMcdd+DPf/4zbb/99qIQjMVnq622GufilfPZhBDYdLPNR2m2+ZhWrFixgbIokqK73a5Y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U7TqscKwBTW5hlK1JUEdv58phuFirZcud9fm5rbVgo8bKSr/vUiV6Pf7Y6yunLScZRme/OQni29961tYvXo15hfmoZTC2rVrcdBBB+G73/0uFcmyl112mTjllFMQxzEG/cHYEoiERDTym9JhXq61xx574H//939x3HHHjXMMi08xlqLkrjymqntWjH9+Ph9XkUtomoP169eP77lu3bol9y0/s6gQ6fV6uPzyy8Vf//VfY2pqCvPz8xvcs8iLGwyH6PZ6+OQnP4ljjjlmLNTHrLlRhCxN8eQnPUkcccQRY+GulMLOO++MQ196qChbW8VeKpTTNttsK77//e+Lo446ClrrcfndeN8VOO4wLz3cd9998YMf/AAHH3zwmHexyPks5qF4VxtEU8xJMcezozmgbA5r59ZDrZ0DZhXUMA+ERaSXpHAABEkaWTqAXqdACykAWgxsSECoIXov/6AQb/oUFjZ9PGig0M2AJAbSREIlApAp0nSIOZlAPffVWPaOr6OzzR5Ck0ay16vEZv/0vxg8/YVYGGbQ60achtMRpmYiyBkJLTRobg4Loovo5X+P6UPfKTIFkFZInn+ySA89Df11a9BfO4dMSIhuguUSmEoA1QXmttoGdNTpyPQ01JpZDOYVVJY/R8sYGYaQKsPCHGH9vm9C9JKTMU8xFCl0eoCe7gCJQDQkZAt99BFDHfBmLP/Hr0Nuup3IU/LlOLcSG6FfcUjr1bqfxa6IrInK3panw2n9yDGRbVHi5z73uQByhuHBYIBVq1ZtcPiyLMNTn/pUceGFF9L73//+sXAcDAb42te+hv333x/dbhdTU1P4zGc+I4477jg655xz8OMf/xj33HMP+gt9JJ0Em6/aHE9+ypNx6KGH4rWvfa3o9XooH8zic8ABB0BKiV6vh8FgsEEaSPmddtxxRxx00EGYmZnB3Nwcdtttt9qFLQIwhx9+OO6//35opTA9M4NutyuKVJOXvexlKOphd99997Gw3XTTTfGpT31KnHzyyXTeeefhyiuvxJ133jlmju71eli9ejWe+9zn4g1veAOe9rSniXIu41i7lkIs22233WidIxAN8apXvQorV67EcDgcW7HVfNI0TbHFFlvg7LPPFieddBKdd955uP766/GnP/1pjNNusfnm2HPPPXHEEUfgsMMOE0VpXVkQd7tdHHHEEXjwwQehlMLjHve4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" width="320" height="320"/></svg>
    </div>
    <div class="login-subtitle">Yönetim paneline giriş yapın</div>
    <div class="field">
      <label>Admin Şifresi</label>
      <input type="password" id="admin-sifre" placeholder="••••••••" onkeydown="if(event.key==='Enter')adminGiris()">
    </div>
    <div class="field" id="admin-code-wrap" hidden><label for="admin-code">Doğrulama veya kurtarma kodu</label><input id="admin-code" type="text" maxlength="32" autocomplete="one-time-code" onkeydown="if(event.key==='Enter')adminGiris()"></div>
    <button class="btn-login" onclick="adminGiris()">Giriş Yap</button>
    <div class="err" id="admin-err"></div>
  </div>
</div>

<!-- APP -->
<div class="app" id="admin-panel">
  <!-- Sidebar -->
  <div class="sidebar">
    <div class="sidebar-logo">
      <div class="logo-row">
        <svg class="admin-brand" viewBox="38 88 244 130" width="244" height="130" role="img" aria-label="komisyonhesap" xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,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Y1w72yQy43KbTe0lueQH5e8U2M/hhx9Ol1xyCeI4RpZluOqqq7D//vsLrTXWrFmDww47jK699tolNbKf+cxncMopp+TuUBRhdnYW+++/P910001IkgQqy6CJ8MQnPQkveP7z8fjHPx4LCwu44YYbcOWVV46xvyJoce655+J1r3udGA6HSJIE69atwzOe8Qy6/fbb0el0MBwOIYTAYYcdhr333htZluEHP/gBfvjDH0IKII6jfFNJASEjZFmG3XbbDS996UuxYsUK/O53v8NFF12ENWvWoJOMoseQuO6667DnnnsKIQR+8pOf0D777DMWbvvvvz+uuuoqIYTAlVdeSQceeCCSOIbSGp1OByeeeCIOOuigXNDcdReuvfZaXHjhhVi7di2e85zn4Dvf+Y5YtmwZbr75Ztp3333H1vTy5cvx85//HDvttJMou6ZSSjzwwAPYY4896P777x/jjz/60Y/w7Gc/Wzz00EPYb7/96He/+x06nc7YQ9htt91w4IEHYosttkC/38e11147Lm1MkgRaKRCAK6+8EgcccIAogic333wz7bXXXuNAT5ZlWL5sOY448gjsuuuuWFhYwFVXXYUf/ehHeZQvjpGmKV75yiNw4de/JpQQEH/+DQ0/+AJ00/tBGkDUg6Y+ZjfdGcnuByPZ8glQ6x9G9vNvo/vHXyGe6UHHCoNHU4h3XIzpPV4q9HAI6nQwe/b/o943Pwm59TSidIh+shx4xssQPf0liLubIH3g90h/cSm6f/ghZLeHaLCAh1UPy9/5LSS7HCAggNnz/46mv/XvkJstA+bnsLDNMxEdcCw6W+2EbDiPwe9/AvHzi9D5028wfPzO6P3NBcBWewqRDiCSLtJ7fkrpRw5CPLUM6TNeju4u+4A2Ww3KFOSDd6P/f19H73dXIOn1oBbmsb67Csv+5ceItthVQCsooTB/xtG07Cdfg16+AphLoecWkO3+bIg9D0OSrETWfwT4/fXALd9HLPuQSQ96to/h7i9E9+2XiEjkwReSGpEmQEYsxpmm7T65KWPGrJGqKclxUevMT9PPTNebvld3fXlMhdVy2GGHLXGBv//97xMRYd26ddh///1ztyhJKIpy1+qTn/zk2KUq3Kh/+Zd/IQDU7XYpiiISQtB73vMemp2d3SA364c//CHtuOOO42dKKWnbbbel++67b2xin3vuuePfF67mV77yFare6+Mf/zhJISiJJUVSUCQlAaDjjz+e5ufnl1x700030Y477khRJGmql7vEJ5544vie119/PQkhxu+57777jt3OD33owySEoN7IVTz11FOpjuLpxhtvpMMPP5x++ctfLoEGXvGKV4znBwB9+MMfXuIGF/P4hS98Yey6A6ADDzyQinV6xzvescEcv+9979vgPYkI3/zmN2mzzTYjADTVyZ/5zL32on6/P7bE3/nOd47XVkpJ22yzDf30pz/d4L3+7d/+jaSUS9biVzf+gogIw7tvpnXHr6LsLaD02C5lrwet/+hBNFxzF2VEuZtMhOHCLOY++yZSbwGlf7OcBm8ArT/jTaS0Qqo1Bnf8jNYdO0PZcT0anCBo3cmraOGW7xCNmrArIgyJkNIs5r59OvWPjYhO7FL/jaDZz7ycFGloGmL2Ey+n9K2C6KQu9f/mcdR/8PekSuMgIsz278fcue+n+evOp5QIc0qD9ABaDaGJMPuzC2lwzy9JF9AEEdLROLKsj7kzj6XsRFB6ygwtvAk0f8PZ4znr3/gNWnhjRPqkDqlje7T+KND8eR+iYTYLVb4Pacxe/Tl69IQZ0sdJGv51l/pvFDS4+n8oJYJOh9CkoAyywMf1LUNptmtsv6tzuavfMWJtTQZWJ9xMQpCDNZafVxyEAgMsDt0111xDg8EAB41wpjiOKUkSAkAf/OAHN8CTHnzwQaxevZqEEOPr3vOe91AxnjRNxxhf8cybbrqJVq1aNT5QAOijH/3oeCOddNJJJIQY/+6YY47JD9xwOL5fITReeNAL8vEnuQDfZZedqQhODEeuYSGIC8HaTXLMbvfddx8LkGuvvZaEEGNFsM8++1DxjI985CMkhKDp7hQJgI4++mgqNkaB3xXCrvijlBq/78UXX7xEyey22260sLCwgTIq8NNiLc466ywiItx777201VZbkZRy/Lv3vve9Y6y2mJcypnn55ZdTr9ulJIrHz73kkkuoGO/++++/ZI4///nPExFhYWFhfK/iHQ8++OAlAvwT//Fv+bW3/5LWHLspqTcKUm+UtP6ElTT/51+QIgIN5qHTDNlwAE0ag4d+RfNvfzzR8VOUvkXQ3D/vRsP5NVBEmL3oX2j4loj0KVO0/hjQ+ktPJ02ENM0wzBR0NoAezEMPc4G09mMvpuFbQHTSDPX/dmtaeOhO0qQx9x+HkjpJkD4pofmTVlF2z6/y+2hCmqVIFwbI1ADpSLBpnULrIbTOkJFGpob57zRBaTUWmrkgzudi+PAdNPv2zYhOTGj4FkFz//shykb5iuv+81XUfw2of+I0LbwaNHfm22lAhDQlqHQBaZohG8wjTXNhu/7yT9LCsSA6ZYqGJwia/9cX0jAbCWOlkGnlPOdcOVPOTDDJiqqA8xG0slrO5EN+yanlCymkriPYtFWPRFGE4XCIo48+mq644gp0u91xUOJd73oX/umf/kn0+31EUTRmSvnRj35E99577zgy/PSnPx2nnXaaqKamFDlmCwsLeNrTnibe+c53LinD+8Y3vjHG6v785z8vef+DDz54Sa5aOYXlJS95yfjnAPDc5x6AXq+HLMuQJAmiKEKBf+23337YZOUKDNNc4Nx3332YnZ2tnY/iOQCw11575YJO5e7i2WefjQMOOIA++clP0k9/+lMqcNACdyxc9sKdfuELXyh222238ZhuuukmXHPNNSSEQAEj3HLLLXT11VcjjmMMh0Nst912eMlLXiIA4Oqrr8b9998/hgN23313/OM//qMo3NciH7DIf+z3+zjooIPEsccei1RlSEYkF1//+tcBAI888ghuu+228dpusskmOOigg6C1Hs9ZHMfjA3PISw5ZMjd33nnnYiJ5FEEkIk843vVA9LZ+utDZEFmSQEiCjKKcd3L5zmJ+620x0AuIRARK1wGDWRIgyLuuh+wBWmeIVm6B7rMOQabWI9JziPUCNCnoiJBhPYTqQ+xxMIY6AkUC0bqHIO64FgICg1WroRcIChHidQ9j/rOvxeBHnybxx5soU49A9DqIZAcR+hDZIM/ZoRiECJHWiEYlfEJkoPUPY3jPz2nhd1dR/zc/oOy319LwDz+m9M6fQaMHSgXSlCDW35+nwszdD9xzK5KuQNzvY7jtzui84oMiUhpAH0ImiCINSroQgqDTFL0DjhODHfYFDQaIky70H28A3fcbIpmASENCo+mnWq3i21aB+4lNGf/clJc6NhduPSCnJM6WVJsneCp0ul2ccsop+PWvf40kScZM0W9729tw+umni+IAl8dy8803jzGiLMtw5JFHotvtjrGlMm5Q4FJEhFe96lX40Ic+hPXr14OIcMcdd+DPf/4zbb/99qIQjMVnq622GufilfPZhBDYdLPNR2m2+ZhWrFixgbIokqK73a5Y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U7TqscKwBTW5hlK1JUEdv58phuFirZcud9fm5rbVgo8bKSr/vUiV6Pf7Y6yunLScZRme/OQni29961tYvXo15hfmoZTC2rVrcdBBB+G73/0uFcmyl112mTjllFMQxzEG/cHYEoiERDTym9JhXq61xx574H//939x3HHHjXMMi08xlqLkrjymqntWjH9+Ph9XkUtomoP169eP77lu3bol9y0/s6gQ6fV6uPzyy8Vf//VfY2pqCvPz8xvcs8iLGwyH6PZ6+OQnP4ljjjlmLNTHrLlRhCxN8eQnPUkcccQRY+GulMLOO++MQ196qChbW8VeKpTTNttsK77//e+Lo446ClrrcfndeN8VOO4wLz3cd9998YMf/AAHH3zwmHexyPks5qF4VxtEU8xJMcezozmgbA5r59ZDrZ0DZhXUMA+ERaSXpHAABEkaWTqAXqdACykAWgxsSECoIXov/6AQb/oUFjZ9PGig0M2AJAbSREIlApAp0nSIOZlAPffVWPaOr6OzzR5Ck0ay16vEZv/0vxg8/YVYGGbQ60achtMRpmYiyBkJLTRobg4Loovo5X+P6UPfKTIFkFZInn+ySA89Df11a9BfO4dMSIhuguUSmEoA1QXmttoGdNTpyPQ01JpZDOYVVJY/R8sYGYaQKsPCHGH9vm9C9JKTMU8xFCl0eoCe7gCJQDQkZAt99BFDHfBmLP/Hr0Nuup3IU/LlOLcSG6FfcUjr1bqfxa6IrInK3panw2n9yDGRbVHi5z73uQByhuHBYIBVq1ZtcPiyLMNTn/pUceGFF9L73//+sXAcDAb42te+hv333x/dbhdTU1P4zGc+I4477jg655xz8OMf/xj33HMP+gt9JJ0Em6/aHE9+ypNx6KGH4rWvfa3o9XooH8zic8ABB0BKiV6vh8FgsEEaSPmddtxxRxx00EGYmZnB3Nwcdtttt9qFLQIwhx9+OO6//35opTA9M4NutyuKVJOXvexlKOphd99997Gw3XTTTfGpT31KnHzyyXTeeefhyiuvxJ133jlmju71eli9ejWe+9zn4g1veAOe9rSniXIu41i7lkIs22233WidIxAN8apXvQorV67EcDgcW7HVfNI0TbHFFlvg7LPPFieddBKdd955uP766/GnP/1pjNNusfnm2HPPPXHEEUfgsMMOE0VpXVkQd7tdHHHEEXjwwQehlMLjHve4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" width="320" height="320"/></svg>
      </div>
      <div class="sub" style="margin-top:6px;color:rgba(255,255,255,.4);font-size:11px;font-weight:600">Yönetim Paneli</div>
    </div>
    <nav class="sidebar-nav">
      <button class="nav-item active" onclick="sayfaGoster('kullanicilar')">
        <span class="icon">👥</span> Kullanıcılar
      </button>
      <button class="nav-item" onclick="sayfaGoster('istatistikler')">
        <span class="icon">📊</span> İstatistikler
      </button>
      <button class="nav-item" onclick="sayfaGoster('blog')">
        <span class="icon">✍️</span> Blog
      </button>
    </nav>
    <div class="sidebar-footer">
      <a href="/admin/guvenlik" style="display:block;color:inherit;margin-bottom:12px">Güvenlik Merkezi</a><a href="/admin/veri-talepleri" style="color:inherit;margin-right:16px">Veri başvuruları</a><button class="btn-logout" onclick="adminCikis()">🚪 Çıkış Yap</button>
    </div>
  </div>

  <!-- Main -->
  <div class="main">
    <header class="topbar">
      <div>
        <span class="topbar-kicker">KOMİSYONHESAP</span>
        <strong>Yönetim Merkezi</strong>
      </div>
      <div class="system-pill"><i></i> Sistem aktif</div>
    </header>
    <!-- Kullanıcılar Sayfası -->
    <div id="page-kullanicilar">
      <div class="page-header">
        <div class="page-title">Kullanıcılar</div>
        <div class="page-sub">Üyeleri bulun, hesap detaylarını inceleyin ve üyeliklerini kolayca yönetin.</div>
      </div>
      <div class="stats">
        <button type="button" class="stat active-filter" onclick="filtrele('hepsi')" id="sf-hepsi" aria-pressed="true">
          <div class="stat-icon">👥</div>
          <div class="stat-val" id="stat-toplam">0</div>
          <div class="stat-label">Toplam Üye</div>
        </button>
        <button type="button" class="stat" onclick="filtrele('premium')" id="sf-premium" aria-pressed="false">
          <div class="stat-icon">💎</div>
          <div class="stat-val" id="stat-premium">0</div>
          <div class="stat-label">Premium</div>
        </button>
        <button type="button" class="stat" onclick="filtrele('deneme')" id="sf-deneme" aria-pressed="false">
          <div class="stat-icon">⏳</div>
          <div class="stat-val" id="stat-deneme">0</div>
          <div class="stat-label">Denemede</div>
        </button>
        <button type="button" class="stat" onclick="filtrele('ucretsiz')" id="sf-ucretsiz" aria-pressed="false">
          <div class="stat-icon">🆓</div>
          <div class="stat-val" id="stat-ucretsiz">0</div>
          <div class="stat-label">Ücretsiz</div>
        </button>
        <button type="button" class="stat" onclick="filtrele('bitiyor')" id="sf-bitiyor" aria-pressed="false">
          <div class="stat-icon">⚠️</div>
          <div class="stat-val" id="stat-bitis">0</div>
          <div class="stat-label">Yakında Bitiyor</div>
        </button>
      </div>
      <div class="toolbar">
        <div class="search-box">
          <span class="search-icon">🔍</span>
          <input type="text" id="search-input" aria-label="Kullanıcı ara" placeholder="Ad veya e-posta ile ara..." oninput="aramaYap()">
        </div>
        <label class="users-sort">Sıralama<select id="users-sort" onchange="kullaniciSayfa=1;renderTablo()"><option value="yeni">En yeni kayıt</option><option value="giris">En çok giriş</option><option value="bitis">En yakın üyelik bitişi</option><option value="ad">Ada göre A–Z</option></select></label>
        <button type="button" class="users-clear" onclick="kullaniciFiltreTemizle()">Filtreleri temizle</button>
        <button type="button" class="btn-refresh" onclick="yukleCullanicilari()" title="Yenile">🔄 Yenile</button>
      </div>
      <div class="users-help"><span>ⓘ</span><span>Kartlara tıklayarak üyeleri filtreleyin. Hesap işlemleri için kullanıcı satırındaki <strong>Yönet</strong> düğmesini kullanın.</span></div>
      <div class="table-wrap">
        <div class="table-info">
          <span>Gösterilen: <strong id="gosterilen-sayi">0</strong> kullanıcı</span>
          <span style="font-size:12px">Giriş sayısı güncellemeden sonraki başarılı girişleri gösterir.</span>
          <span id="aktif-filtre" style="color:var(--or);font-weight:600;font-size:12px"></span>
        </div>
        <div class="users-table-scroll"><table>
          <thead>
            <tr>
              <th>Kullanıcı</th>
              <th>E-posta</th>
              <th>Kayıt</th>
              <th>Giriş sayısı</th>
              <th>Durum</th>
              <th>Üyelik Bitiş</th>
              <th>Fatura</th>
              <th>İşlemler</th>
            </tr>
          </thead>
          <tbody id="users-tbody"><tr><td colspan="8" class="loading">⏳ Yükleniyor...</td></tr></tbody>
        </table></div>
        <div class="users-pagination"><span id="users-page-info" aria-live="polite"></span><div><button type="button" id="users-prev" onclick="kullaniciSayfaDegistir(-1)" aria-label="Önceki kullanıcı sayfası">← Önceki</button><button type="button" id="users-next" onclick="kullaniciSayfaDegistir(1)" aria-label="Sonraki kullanıcı sayfası">Sonraki →</button></div></div>
      </div>
    </div>

    <!-- İstatistikler Sayfası -->
    <div id="page-istatistikler" style="display:none">
      <div class="analytics-heading">
        <div><div class="analytics-eyebrow">GENEL BAKIŞ</div><div class="page-title">İstatistikler</div><div class="page-sub">Üyelik, büyüme ve kullanım bir arada. Detaylar için kartlara tıklayın.</div><div class="analytics-update" id="ist-guncelleme" aria-live="polite">Veriler yükleniyor...</div></div>
        <button class="analytics-refresh" onclick="yukleCullanicilari()" type="button">↻ Verileri yenile</button>
      </div>
      <div class="analytics-kpis">
        <button type="button" class="analytics-kpi featured analytics-clickable" data-stats-detail="gelir" aria-haspopup="dialog"><div class="analytics-kpi-top">Tahmini üyelik tutarı<span class="analytics-symbol" aria-hidden="true">₺</span></div><div class="analytics-value" id="ist-gelir">—</div><div class="analytics-kpi-note">Premium üye sayısı × ₺1.500</div></button>
        <button type="button" class="analytics-kpi analytics-clickable" data-stats-detail="hepsi" aria-haspopup="dialog"><div class="analytics-kpi-top">Toplam üye<span class="analytics-symbol" aria-hidden="true">♙</span></div><div class="analytics-value" id="ist-toplam">—</div><div class="analytics-kpi-note">Kayıtlı tüm hesaplar</div></button>
        <button type="button" class="analytics-kpi analytics-clickable" data-stats-detail="premium" aria-haspopup="dialog"><div class="analytics-kpi-top">Premium üye<span class="analytics-symbol" aria-hidden="true">◇</span></div><div class="analytics-value" id="ist-premium">—</div><div class="analytics-kpi-note">Güncel premium hesaplar</div></button>
        <button type="button" class="analytics-kpi analytics-clickable" data-stats-detail="oran" aria-haspopup="dialog"><div class="analytics-kpi-top">Premium oranı<span class="analytics-symbol" aria-hidden="true">↗</span></div><div class="analytics-value" id="ist-oran">—</div><div class="analytics-kpi-note">Toplam üyeler içindeki payı</div></button>
      </div>
      <div class="analytics-grid">
        <section class="analytics-panel" aria-labelledby="ist-buyume-baslik"><div class="analytics-panel-title"><h2 id="ist-buyume-baslik">Üye büyümesi</h2><span class="analytics-tag">SON 6 AY</span></div><p class="analytics-caption">Aylara göre yeni kayıt sayısı</p><div class="analytics-bars" id="ist-kayit-grafik" role="group" aria-label="Aylık yeni kayıtlar"></div><div class="analytics-empty" id="ist-kayit-notu"></div></section>
        <section class="analytics-panel" aria-labelledby="ist-dagilim-baslik"><div class="analytics-panel-title"><h2 id="ist-dagilim-baslik">Üyelik dağılımı</h2><span class="analytics-tag">GÜNCEL</span></div><p class="analytics-caption">Hesapların üyelik durumları</p><div class="analytics-donut-wrap"><div class="analytics-donut" id="ist-donut" role="img" aria-label="Üyelik dağılımı"><div class="analytics-donut-hole"><strong id="ist-dagilim-toplam">—</strong><span>toplam üye</span></div></div></div><div class="analytics-legend" id="ist-dagilim-liste"></div></section>
      </div>
      <div class="analytics-insights">
        <button type="button" class="analytics-insight analytics-clickable" data-stats-detail="giris" aria-haspopup="dialog"><span class="analytics-symbol" aria-hidden="true">↪</span><div><strong id="ist-giris">—</strong><p>Toplam başarılı giriş</p><small>Sayaç devreye alındıktan sonraki girişler.</small></div></button>
        <button type="button" class="analytics-insight analytics-clickable" data-stats-detail="buay" aria-haspopup="dialog"><span class="analytics-symbol" aria-hidden="true">＋</span><div><strong id="ist-bu-ay">—</strong><p>Bu ay yeni premium</p><small>Ödeme tarihi bu ay olan premium üyeler.</small></div></button>
        <button type="button" class="analytics-insight analytics-clickable" data-stats-detail="bitiyor" aria-haspopup="dialog"><span class="analytics-symbol" aria-hidden="true">◷</span><div><strong id="ist-bitiyor">—</strong><p>Yakında sona eriyor</p><small>Önümüzdeki bir ayda süresi dolacak premium üyeler.</small></div></button>
      </div>
      <p class="analytics-footnote">Tahmini üyelik tutarı tahsilat raporu değildir; iade, indirim veya manuel tanımlanan üyelikleri ayırmaz. Grafikler mevcut kayıtlı hesaplara dayanır.</p>
    </div>

    <!-- Blog Sayfası -->
    <div id="page-blog" style="display:none">
      <div class="analytics-heading"><div><div class="analytics-eyebrow">İÇERİK MERKEZİ</div><div class="page-title">Blog yönetimi</div><div class="page-sub">Trendyol satıcılarına ulaşan içerikleri hazırlayın ve yönetin.</div></div><button type="button" class="analytics-refresh" onclick="yukleBloglar()">↻ Yazıları yenile</button></div>
      <div class="blog-overview"><button type="button" class="blog-overview-card selected" id="blog-filter-hepsi" onclick="blogFiltrele('hepsi')" aria-pressed="true"><span>Tüm yazılar</span><strong id="blog-toplam">—</strong><small>İçerik arşiviniz</small></button><button type="button" class="blog-overview-card" id="blog-filter-yayinda" onclick="blogFiltrele('yayinda')" aria-pressed="false"><span>Yayında</span><strong id="blog-yayindaki">—</strong><small>Ziyaretçilere açık</small></button><button type="button" class="blog-overview-card" id="blog-filter-taslak" onclick="blogFiltrele('taslak')" aria-pressed="false"><span>Taslaklar</span><strong id="blog-taslak">—</strong><small>Yayınlanmayı bekleyen</small></button></div>
      <div class="blog-workspace">
        <section class="blog-panel" id="blog-editor" aria-labelledby="blog-form-baslik"><div class="blog-panel-heading"><div><h2 id="blog-form-baslik">Yeni yazı</h2><p>İçeriği hazırlayın, önizleyin ve yayınlayın.</p></div><button type="button" class="users-clear" onclick="blogTemizle()">＋ Yeni yazı</button></div>
          <form id="blog-editor-form"><input type="hidden" id="blog-id">
          <div class="field"><label for="blog-baslik">Yazı başlığı</label><input type="text" id="blog-baslik" required placeholder="Trendyol satıcısının sorusunu başlığa taşıyın"></div>
          <div class="field"><label for="blog-ozet">Kısa açıklama</label><textarea id="blog-ozet" rows="2" placeholder="Yazının ne kazandıracağını 1–2 cümlede anlatın."></textarea><small class="blog-field-help" id="blog-description-count">0 karakter</small></div>
          <div class="field"><label for="blog-kapak">Kapak görseli URL’si · isteğe bağlı</label><input type="url" id="blog-kapak" placeholder="https://..."></div>
          <div class="field"><label for="blog-icerik">Yazı içeriği</label><div class="blog-format-help">## Alt başlık &nbsp; · &nbsp; - Liste maddesi &nbsp; · &nbsp; Boş satır: yeni paragraf</div><textarea id="blog-icerik" rows="15" required placeholder="Okuyucunun sorunuyla başlayın, örnekle açıklayın, uygulanabilir adımlarla bitirin."></textarea><div class="blog-wordcount" id="blog-wordcount">0 kelime · 0 dk okuma</div></div>
          <div class="blog-seo"><div class="blog-seo-label">ARAMA SONUCU ÖNİZLEMESİ</div><div class="blog-seo-url" id="blog-seo-url">komisyonhesap.com/blog/...</div><div class="blog-seo-title" id="blog-seo-title">Yazınızın başlığı burada görünecek</div><p id="blog-seo-description">Kısa açıklamanızı ekleyin.</p><small>Önizleme fikir vermek içindir; Google başlığı ve açıklamayı değiştirebilir.</small></div>
          <label class="blog-publish-toggle"><input type="checkbox" id="blog-yayinda" checked><span><strong>Yayına açık</strong><small>Kapalıysa yazı taslak olarak kaydedilir.</small></span></label>
          <div class="blog-editor-actions"><button type="submit" class="user-save" id="blog-save">Yayınla</button><button type="button" class="user-secondary" onclick="blogOnizle()">Önizle</button><button type="button" class="users-clear" onclick="blogTemizle()">Formu temizle</button></div><p class="blog-editor-feedback" id="blog-feedback" role="status"></p></form>
        </section>
        <section class="blog-panel" aria-labelledby="blog-library-title"><div class="blog-panel-heading"><div><h2 id="blog-library-title">Yazı arşivi</h2><p><span id="blog-sayi">0</span> yazı gösteriliyor</p></div><span class="analytics-tag" id="blog-filter-label">TÜMÜ</span></div><div class="blog-library-search"><input type="search" id="blog-search" aria-label="Blog yazısı ara" placeholder="Başlık veya içerikte ara..." oninput="blogListeRender()"></div><div id="blog-liste" class="blog-library-list"><div class="loading">Yazılar yükleniyor...</div></div></section>
      </div>
    </div>
  </div>
</div>


<dialog class="analytics-detail" id="ist-detay-modal" aria-labelledby="ist-detay-baslik" aria-describedby="ist-detay-aciklama">
  <div class="analytics-detail-header"><div><h2 id="ist-detay-baslik">İstatistik detayı</h2><p id="ist-detay-aciklama"></p></div><button type="button" class="analytics-detail-close" aria-label="Detayı kapat" onclick="document.getElementById('ist-detay-modal').close()">×</button></div>
  <div class="analytics-detail-summary" id="ist-detay-ozet" aria-live="polite"></div>
  <div class="analytics-detail-table"><table><thead><tr><th>Kullanıcı</th><th>E-posta</th><th>Kayıt tarihi</th><th>Giriş sayısı</th><th>Üyelik</th><th>Üyelik bitiş</th></tr></thead><tbody id="ist-detay-satirlar"></tbody></table></div>
</dialog>

<dialog id="user-manage" class="analytics-detail user-manage-dialog" aria-labelledby="user-manage-name" aria-describedby="user-manage-email">
  <div class="analytics-detail-header"><div><div class="analytics-eyebrow">KULLANICI YÖNETİMİ</div><h2 id="user-manage-name"></h2><p id="user-manage-email"></p></div><button type="button" class="analytics-detail-close" aria-label="Kullanıcı yönetimini kapat" onclick="document.getElementById('user-manage').close()">×</button></div>
  <div class="user-manage-content">
    <dl class="user-profile-summary"><div><dt>Üyelik</dt><dd id="um-status"></dd></div><div><dt>Kayıt tarihi</dt><dd id="um-registration"></dd></div><div><dt>Başarılı giriş</dt><dd id="um-logins"></dd></div><div><dt>Üyelik bitişi</dt><dd id="um-expiry"></dd></div></dl>
    <form class="user-manage-section" id="um-membership-form"><h3>Üyelik düzenle</h3><p>Premium tanımlayın, mevcut üyeliğin bitişini değiştirin veya premium üyeliği kaldırın.</p><div class="user-manage-fields"><label>İşlem<select id="um-membership" onchange="uyelikTarihAlani()"><option value="koru">Mevcut bitiş tarihini koru</option><option value="30">Bugünden itibaren 30 gün premium</option><option value="90">Bugünden itibaren 90 gün premium</option><option value="365">Bugünden itibaren 365 gün premium</option><option value="tarih">Özel bitiş tarihi</option><option value="kaldir">Premium üyeliği kaldır</option></select></label><label id="um-date-label" hidden>Bitiş tarihi<input type="date" id="um-date"></label><button class="user-save" type="submit">Üyeliği kaydet</button></div></form>
    <form class="user-manage-section" id="um-password-form"><h3>Yeni şifre belirle</h3><p>Mevcut şifre görüntülenmez. Bu işlem kullanıcının giriş şifresini değiştirir.</p><div class="user-manage-fields"><label>Yeni şifre<input id="um-password" type="password" autocomplete="new-password" minlength="6" required placeholder="En az 6 karakter"></label><button type="submit" class="user-secondary">Şifreyi güncelle</button></div></form>
    <div class="user-manage-section"><h3>Fatura bilgileri</h3><p id="um-invoice-note"></p><button type="button" class="user-secondary" id="um-invoice">Fatura bilgilerini aç</button></div>
    <div class="user-danger"><small>Hesabı silmek kalıcıdır.<br>Silme işleminden önce ayrıca onay istenir.</small><button type="button" class="user-delete" id="um-delete">Kullanıcıyı sil</button></div>
    <p id="um-feedback" class="user-manage-status" role="status"></p>
  </div>
</dialog>
<dialog id="blog-preview" class="analytics-detail" aria-labelledby="blog-preview-label"><div class="analytics-detail-header"><div><h2 id="blog-preview-label">Yazı önizlemesi</h2><p>İçerik önizlemesidir; bu işlem yazıyı yayınlamaz.</p></div><button type="button" class="analytics-detail-close" aria-label="Önizlemeyi kapat" onclick="document.getElementById('blog-preview').close()">×</button></div><article class="blog-preview-content"><h1 id="blog-preview-title"></h1><p class="blog-preview-description" id="blog-preview-description"></p><div class="blog-preview-body" id="blog-preview-body"></div></article></dialog>
<!-- FATURA DETAY MODAL -->
<div id="fatura-modal" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:9999;align-items:center;justify-content:center;padding:1rem">
  <div style="background:linear-gradient(162deg,#221A13,#15110D);border:1px solid rgba(255,255,255,.08);border-radius:20px;padding:2rem;width:100%;max-width:480px;box-shadow:0 44px 96px -44px rgba(0,0,0,.9)">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:1.5rem">
      <div>
        <div style="font-size:16px;font-weight:800;color:#fff">📄 Fatura Bilgileri</div>
        <div style="font-size:12px;color:var(--muted);margin-top:3px" id="fm-kullanici"></div>
      </div>
      <button onclick="document.getElementById('fatura-modal').style.display='none'" style="width:32px;height:32px;border-radius:50%;background:rgba(255,255,255,.08);border:none;color:#fff;font-size:16px;cursor:pointer">✕</button>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
      <div style="background:rgba(255,255,255,.04);border-radius:10px;padding:12px">
        <div style="font-size:10px;color:var(--muted);font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">Ad Soyad</div>
        <div style="font-size:13px;font-weight:600;color:#fff" id="fm-ad">—</div>
      </div>
      <div style="background:rgba(255,255,255,.04);border-radius:10px;padding:12px">
        <div style="font-size:10px;color:var(--muted);font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">TC Kimlik No</div>
        <div style="font-size:13px;font-weight:600;color:#fff" id="fm-tc">—</div>
      </div>
      <div style="background:rgba(255,255,255,.04);border-radius:10px;padding:12px">
        <div style="font-size:10px;color:var(--muted);font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">Vergi Kimlik No</div>
        <div style="font-size:13px;font-weight:600;color:#fff" id="fm-vkn">—</div>
      </div>
      <div style="background:rgba(255,255,255,.04);border-radius:10px;padding:12px">
        <div style="font-size:10px;color:var(--muted);font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">Vergi Dairesi</div>
        <div style="font-size:13px;font-weight:600;color:#fff" id="fm-vd">—</div>
      </div>
      <div style="background:rgba(255,255,255,.04);border-radius:10px;padding:12px">
        <div style="font-size:10px;color:var(--muted);font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">Telefon</div>
        <div style="font-size:13px;font-weight:600;color:#fff" id="fm-tel">—</div>
      </div>
      <div style="background:rgba(255,255,255,.04);border-radius:10px;padding:12px">
        <div style="font-size:10px;color:var(--muted);font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">Fatura E-posta</div>
        <div style="font-size:13px;font-weight:600;color:#fff;word-break:break-all" id="fm-email">—</div>
      </div>
      <div style="background:rgba(255,255,255,.04);border-radius:10px;padding:12px">
        <div style="font-size:10px;color:var(--muted);font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">İl</div>
        <div style="font-size:13px;font-weight:600;color:#fff" id="fm-il">—</div>
      </div>
      <div style="background:rgba(255,255,255,.04);border-radius:10px;padding:12px">
        <div style="font-size:10px;color:var(--muted);font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">İlçe</div>
        <div style="font-size:13px;font-weight:600;color:#fff" id="fm-ilce">—</div>
      </div>
      <div style="grid-column:1/-1;background:rgba(255,255,255,.04);border-radius:10px;padding:12px">
        <div style="font-size:10px;color:var(--muted);font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">Açık Adres</div>
        <div style="font-size:13px;font-weight:600;color:#fff" id="fm-adres">—</div>
      </div>
    </div>
    <button onclick="document.getElementById('fatura-modal').style.display='none'" style="width:100%;margin-top:1.25rem;padding:12px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);border-radius:10px;color:#fff;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit">Kapat</button>
  </div>
</div>

<div class="toast-wrap" id="toast-wrap"></div>

<script>
let adminOturumSurumu=0;
let tumKullanicilar=[];
let aktifFiltre='hepsi';
let kullaniciSayfa=1;
let yonetilenEmail='';

function toast(msg,type='info'){
  const wrap=document.getElementById('toast-wrap');
  const t=document.createElement('div');
  t.className='toast '+type;
  t.textContent=msg;
  wrap.appendChild(t);
  setTimeout(()=>t.remove(),3000);
}

async function adminGiris(){
  adminOturumSurumu++;
  const sifre=document.getElementById('admin-sifre').value;
  const btn=document.querySelector('.btn-login');
  btn.disabled=true; btn.textContent='Giriş yapılıyor...';
  try{
    const r=await fetch('/api/admin/giris',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sifre,code:document.getElementById('admin-code').value})});
    const d=await r.json();
    document.getElementById('admin-code').value='';
    if(r.status===428){location.replace('/bot-kontrol?next=admin');return}
    if(d.mfaRequired){document.getElementById('admin-code-wrap').hidden=false;document.getElementById('admin-code').focus();}
    if(d.ok){
      document.getElementById('admin-code-wrap').hidden=true;
      document.getElementById('admin-sifre').value='';
      document.getElementById('login-section').style.display='none';
      document.getElementById('admin-panel').style.display='flex';
      yukleCullanicilari();
    } else {
      document.getElementById('admin-err').textContent=d.error||'Hatalı şifre';
    }
  } catch(e){ document.getElementById('admin-err').textContent='Bağlantı hatası'; }
  btn.disabled=false; btn.textContent='Giriş Yap';
}

function adminOturumuKapat(){
  document.getElementById('login-section').style.display='flex';
  document.getElementById('admin-panel').style.display='none';
  document.getElementById('admin-sifre').value='';
  document.getElementById('admin-err').textContent='';
  const detay=document.getElementById('ist-detay-modal');if(detay.open)detay.close();
  document.getElementById('fatura-modal').style.display='none';
  const yonetim=document.getElementById('user-manage');if(yonetim.open)yonetim.close();
  const blogOnizleme=document.getElementById('blog-preview');if(blogOnizleme.open)blogOnizleme.close();
  tumKullanicilar=[];
}
async function adminCikis(){
  adminOturumSurumu++;
  try{
    const r=await fetch('/api/admin/cikis',{method:'POST',credentials:'same-origin'});
    if(!r.ok)throw new Error('Çıkış yapılamadı');
    adminOturumuKapat();
    try{sessionStorage.removeItem('khAdminSayfa');}catch(e){}
  }catch(e){toast('Çıkış yapılamadı; tekrar deneyin','error');}
}
async function adminFetch(adres,ayarlar){
  const r=await fetch(adres,Object.assign({},ayarlar,{credentials:'same-origin'}));
  if(r.status===401){adminOturumSurumu++;adminOturumuKapat();document.getElementById('admin-err').textContent='Oturum süreniz doldu. Lütfen tekrar giriş yapın.';throw new Error('Oturum sona erdi');}
  return r;
}
async function adminOturumunuYukle(){
  const surum=adminOturumSurumu;
  try{
    const r=await fetch('/api/admin/oturum',{credentials:'same-origin',cache:'no-store'});
    if(surum!==adminOturumSurumu||!r.ok)return;
    const d=await r.json();if(surum!==adminOturumSurumu||!d.ok)return;
    document.getElementById('login-section').style.display='none';
    document.getElementById('admin-panel').style.display='flex';
    let sayfa='kullanicilar';try{sayfa=sessionStorage.getItem('khAdminSayfa')||sayfa;}catch(e){}
    sayfaGoster(['kullanicilar','istatistikler','blog'].includes(sayfa)?sayfa:'kullanicilar');
    await yukleCullanicilari();
  }catch(e){/* Bağlantı yoksa giriş ekranı açık kalır. */}
}

function sayfaGoster(sayfa){
  try{sessionStorage.setItem('khAdminSayfa',sayfa);}catch(e){}
  document.getElementById('page-kullanicilar').style.display=sayfa==='kullanicilar'?'block':'none';
  document.getElementById('page-istatistikler').style.display=sayfa==='istatistikler'?'block':'none';
  document.getElementById('page-blog').style.display=sayfa==='blog'?'block':'none';
  const sira={kullanicilar:0,istatistikler:1,blog:2};
  document.querySelectorAll('.nav-item').forEach((el,i)=>{ el.classList.toggle('active',i===sira[sayfa]); });
  if(sayfa==='blog') yukleBloglar();
}

async function yukleCullanicilari(){
  document.getElementById('users-tbody').innerHTML='<tr><td colspan="8" class="loading">⏳ Yükleniyor...</td></tr>';
  try{
    const r=await adminFetch('/api/admin/users');
    const liste=await r.json();if(!r.ok||!Array.isArray(liste))throw new Error('Kullanıcılar yüklenemedi');
    tumKullanicilar=liste;
    hesaplaIstatistikler();
    renderTablo();
  } catch(e){const tbody=document.getElementById('users-tbody');tbody.innerHTML='<tr><td colspan="8" class="empty">Kullanıcılar yüklenemedi. Yenile düğmesiyle tekrar deneyin.</td></tr>';toast('Kullanıcılar yüklenemedi','error');}
}

function hesaplaIstatistikler(){
  const bugun=new Date();
  const birAySonra=new Date(); birAySonra.setMonth(birAySonra.getMonth()+1);
  const buAyBaslangic=new Date(bugun.getFullYear(),bugun.getMonth(),1);
  let premium=0,ucretsiz=0,bitiyor=0,buAyPremium=0,deneme=0;
  tumKullanicilar.forEach(u=>{
    if(u.premium){ premium++;
      if(u.odemeTarihi&&new Date(u.odemeTarihi)>=buAyBaslangic&&new Date(u.odemeTarihi)<=bugun) buAyPremium++;
      if(u.uyelikBitis){const b=new Date(u.uyelikBitis);if(b<birAySonra&&b>bugun)bitiyor++;}
    } else if(u.trialAktif){ deneme++; }
    else { ucretsiz++; }
  });
  document.getElementById('stat-toplam').textContent=tumKullanicilar.length;
  document.getElementById('stat-premium').textContent=premium;
  document.getElementById('stat-deneme').textContent=deneme;
  document.getElementById('stat-ucretsiz').textContent=ucretsiz;
  document.getElementById('stat-bitis').textContent=bitiyor;
  document.getElementById('ist-gelir').textContent='₺'+(premium*1500).toLocaleString('tr-TR');
  document.getElementById('ist-bu-ay').textContent=buAyPremium;
  const oran=tumKullanicilar.length>0?Math.round(premium/tumKullanicilar.length*100):0;
  document.getElementById('ist-oran').textContent='%'+oran;
  const fmt=n=>n.toLocaleString('tr-TR');
  document.getElementById('ist-toplam').textContent=fmt(tumKullanicilar.length);
  document.getElementById('ist-premium').textContent=fmt(premium);
  document.getElementById('ist-bitiyor').textContent=fmt(bitiyor);
  const giris=tumKullanicilar.reduce((t,u)=>t+(Number.isSafeInteger(u.loginCount)&&u.loginCount>=0?u.loginCount:0),0);
  document.getElementById('ist-giris').textContent=fmt(giris);
  document.getElementById('ist-guncelleme').textContent='Son güncelleme: '+bugun.toLocaleString('tr-TR',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
  const aylar=Array.from({length:6},(_,i)=>{
    const baslangic=new Date(bugun.getFullYear(),bugun.getMonth()-5+i,1);
    const bitis=new Date(baslangic.getFullYear(),baslangic.getMonth()+1,1);
    const sayi=tumKullanicilar.filter(u=>{const d=new Date(u.kayitTarihi);return u.kayitTarihi&&d>=baslangic&&d<bitis&&d<=bugun;}).length;
    return {ay:baslangic.getFullYear()+'-'+baslangic.getMonth(),etiket:baslangic.toLocaleDateString('tr-TR',{month:'short'}),yil:baslangic.getFullYear(),sayi};
  });
  const enYuksek=Math.max(1,...aylar.map(a=>a.sayi));
  document.getElementById('ist-kayit-grafik').innerHTML=aylar.map(a=>'<button type="button" class="analytics-bar-column analytics-clickable" data-stats-detail="ay" data-stats-month="'+a.ay+'" aria-haspopup="dialog" aria-label="'+a.etiket+' '+a.yil+': '+a.sayi+' yeni kayıt"><div class="analytics-bar-track"><span class="analytics-bar-value">'+fmt(a.sayi)+'</span><div class="analytics-bar" style="height:'+(a.sayi/enYuksek*138)+'px" aria-hidden="true"></div></div><span class="analytics-bar-label">'+a.etiket+' '+String(a.yil).slice(-2)+'</span></button>').join('');
  const donemToplam=aylar.reduce((t,a)=>t+a.sayi,0);
  document.getElementById('ist-kayit-notu').textContent=donemToplam?'Bu dönemde toplam '+fmt(donemToplam)+' yeni kayıt.':'Son 6 ayda kayıt bulunmuyor.';
  const toplam=tumKullanicilar.length;
  const premiumYuzde=toplam?premium/toplam*100:0;
  const denemeYuzde=toplam?deneme/toplam*100:0;
  document.getElementById('ist-dagilim-toplam').textContent=fmt(toplam);
  const donut=document.getElementById('ist-donut');
  donut.style.background=toplam?'conic-gradient(#F27A1A 0% '+premiumYuzde+'%,#8360D6 '+premiumYuzde+'% '+(premiumYuzde+denemeYuzde)+'%,#CBD3DF '+(premiumYuzde+denemeYuzde)+'% 100%)':'#EEF1F6';
  donut.setAttribute('aria-label','Üyelik dağılımı: '+premium+' premium, '+deneme+' denemede, '+ucretsiz+' ücretsiz');
  document.getElementById('ist-dagilim-liste').innerHTML=[['Premium',premium,'#F27A1A'],['Denemede',deneme,'#8360D6'],['Ücretsiz',ucretsiz,'#CBD3DF']].map((a,i)=>'<button type="button" class="analytics-legend-row analytics-clickable" data-stats-detail="'+(['premium','deneme','ucretsiz'][i])+'" aria-haspopup="dialog"><span class="analytics-dot" style="background:'+a[2]+'" aria-hidden="true"></span><span>'+a[0]+'</span><strong>'+fmt(a[1])+'</strong><small>%'+(toplam?Math.round(a[1]/toplam*100):0)+'</small></button>').join('');

}


function istatistikDetayVerisi(tip,ay){
  const simdi=new Date();
  const ayBasi=new Date(simdi.getFullYear(),simdi.getMonth(),1);
  const gelecekAy=new Date(simdi);gelecekAy.setMonth(gelecekAy.getMonth()+1);
  const giris=u=>Number.isSafeInteger(u.loginCount)&&u.loginCount>=0?u.loginCount:0;
  const basliklar={gelir:'Tahmini üyelik tutarı',hepsi:'Tüm üyeler',premium:'Premium üyeler',oran:'Premium oranı',giris:'Başarılı girişler',buay:'Bu ay yeni premium',bitiyor:'Yakında sona eren üyelikler',deneme:'Denemedeki üyeler',ucretsiz:'Ücretsiz üyeler',ay:'Aylık yeni kayıtlar'};
  let baslik=basliklar[tip]||'Üyeler';
  let ayBaslangic,ayBitis;
  if(tip==='ay'){
    const parcalar=String(ay).split('-').map(Number);
    ayBaslangic=new Date(parcalar[0],parcalar[1],1);ayBitis=new Date(parcalar[0],parcalar[1]+1,1);
    baslik=ayBaslangic.toLocaleDateString('tr-TR',{month:'long',year:'numeric'})+' kayıtları';
  }
  const liste=tumKullanicilar.filter(u=>{
    if(['gelir','premium','oran'].includes(tip))return !!u.premium;
    if(tip==='deneme')return !u.premium&&!!u.trialAktif;
    if(tip==='ucretsiz')return !u.premium&&!u.trialAktif;
    if(tip==='giris')return giris(u)>0;
    if(tip==='buay')return u.premium&&u.odemeTarihi&&new Date(u.odemeTarihi)>=ayBasi&&new Date(u.odemeTarihi)<=simdi;
    if(tip==='bitiyor')return u.premium&&u.uyelikBitis&&new Date(u.uyelikBitis)>simdi&&new Date(u.uyelikBitis)<gelecekAy;
    if(tip==='ay')return u.kayitTarihi&&new Date(u.kayitTarihi)>=ayBaslangic&&new Date(u.kayitTarihi)<ayBitis&&new Date(u.kayitTarihi)<=simdi;
    return true;
  }).sort((a,b)=>tip==='giris'?giris(b)-giris(a):new Date(b.kayitTarihi||0)-new Date(a.kayitTarihi||0));
  let ozet=liste.length.toLocaleString('tr-TR')+' kullanıcı';
  let aciklama='Seçtiğiniz istatistiğe dahil olan kullanıcılar.';
  if(tip==='gelir'){ozet=liste.length+' premium üye × ₺1.500 = ₺'+(liste.length*1500).toLocaleString('tr-TR');aciklama='Tahmini tutardır; tahsilat, indirim veya iade raporu değildir. Manuel tanımlanan premium üyeler de dahildir.';}
  if(tip==='oran')ozet=liste.length+' / '+tumKullanicilar.length+' üye · %'+(tumKullanicilar.length?Math.round(liste.length/tumKullanicilar.length*100):0)+' premium';
  if(tip==='giris'){ozet=liste.reduce((t,u)=>t+giris(u),0).toLocaleString('tr-TR')+' başarılı giriş · '+liste.length+' kullanıcı';aciklama='Sayaç devreye alındıktan sonra en az bir kez giriş yapan hesaplar. En çok giriş yapan kullanıcı en üsttedir.';}
  if(tip==='buay')aciklama='Ödeme tarihi içinde bulunduğumuz ay olan mevcut premium üyeler.';
  if(tip==='bitiyor')aciklama='Önümüzdeki bir ayda üyelik süresi dolacak premium hesaplar.';
  return {baslik,aciklama,ozet,liste};
}

function istatistikDetayAc(tip,ay){
  const detay=istatistikDetayVerisi(tip,ay);
  document.getElementById('ist-detay-baslik').textContent=detay.baslik;
  document.getElementById('ist-detay-aciklama').textContent=detay.aciklama;
  document.getElementById('ist-detay-ozet').textContent=detay.ozet;
  const satirlar=document.getElementById('ist-detay-satirlar');satirlar.replaceChildren();
  const tarih=d=>d&&!Number.isNaN(new Date(d).getTime())?new Date(d).toLocaleDateString('tr-TR'):'—';
  detay.liste.forEach(u=>{
    const tr=document.createElement('tr');
    const degerler=[u.ad||'İsimsiz kullanıcı',u.email||'—',tarih(u.kayitTarihi),Number.isSafeInteger(u.loginCount)&&u.loginCount>=0?u.loginCount:0,u.premium?'Premium':u.trialAktif?'Denemede':'Ücretsiz',tarih(u.uyelikBitis)];
    degerler.forEach(deger=>{const td=document.createElement('td');td.textContent=deger;tr.appendChild(td);});satirlar.appendChild(tr);
  });
  if(!detay.liste.length){const tr=document.createElement('tr');const td=document.createElement('td');td.colSpan=6;td.className='analytics-detail-empty';td.textContent='Bu istatistiğe dahil kullanıcı bulunmuyor.';tr.appendChild(td);satirlar.appendChild(tr);}
  const modal=document.getElementById('ist-detay-modal');if(!modal.open)modal.showModal();
}

document.getElementById('page-istatistikler').addEventListener('click',e=>{
  const kart=e.target.closest('[data-stats-detail]');if(kart)istatistikDetayAc(kart.dataset.statsDetail,kart.dataset.statsMonth);
});
document.getElementById('ist-detay-modal').addEventListener('click',e=>{if(e.target===e.currentTarget){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.currentTarget.close();}});

function kullaniciTarih(d){return d&&!Number.isNaN(new Date(d).getTime())?new Date(d).toLocaleDateString('tr-TR'):'—';}
function kullaniciGiris(u){return Number.isSafeInteger(u.loginCount)&&u.loginCount>=0?u.loginCount:0;}
function kullaniciListesi(arama,filtre,siralama){
  const bugun=new Date(),birAySonra=new Date();birAySonra.setMonth(birAySonra.getMonth()+1);
  const q=String(arama||'').trim().toLocaleLowerCase('tr-TR');
  return tumKullanicilar.filter(u=>{
    if(q&&!String(u.ad||'').toLocaleLowerCase('tr-TR').includes(q)&&!String(u.email||'').toLocaleLowerCase('tr-TR').includes(q))return false;
    if(filtre==='premium')return !!u.premium;
    if(filtre==='deneme')return !u.premium&&!!u.trialAktif;
    if(filtre==='ucretsiz')return !u.premium&&!u.trialAktif;
    if(filtre==='bitiyor')return u.premium&&u.uyelikBitis&&new Date(u.uyelikBitis)>bugun&&new Date(u.uyelikBitis)<birAySonra;
    return true;
  }).sort((a,b)=>{
    if(siralama==='giris')return kullaniciGiris(b)-kullaniciGiris(a);
    if(siralama==='ad')return String(a.ad||'').localeCompare(String(b.ad||''),'tr');
    if(siralama==='bitis'){const tarih=u=>u.premium&&u.uyelikBitis&&!Number.isNaN(new Date(u.uyelikBitis).getTime())?new Date(u.uyelikBitis).getTime():Infinity;return tarih(a)-tarih(b);}
    return (new Date(b.kayitTarihi).getTime()||0)-(new Date(a.kayitTarihi).getTime()||0);
  });
}
function renderTablo(){
  const liste=kullaniciListesi(document.getElementById('search-input').value,aktifFiltre,document.getElementById('users-sort').value);
  const etiketler={hepsi:'Tüm üyeler',premium:'Premium',deneme:'Denemede',ucretsiz:'Ücretsiz',bitiyor:'Yakında bitiyor'};
  document.getElementById('gosterilen-sayi').textContent=liste.length;
  document.getElementById('aktif-filtre').textContent=etiketler[aktifFiltre]||'';
  const sayfaSayisi=Math.max(1,Math.ceil(liste.length/20));kullaniciSayfa=Math.max(1,Math.min(kullaniciSayfa,sayfaSayisi));
  const baslangic=(kullaniciSayfa-1)*20;
  document.getElementById('users-page-info').textContent=liste.length?(baslangic+1)+'–'+Math.min(baslangic+20,liste.length)+' / '+liste.length+' kullanıcı · Sayfa '+kullaniciSayfa+' / '+sayfaSayisi:'Eşleşen kullanıcı yok';
  document.getElementById('users-prev').disabled=kullaniciSayfa===1;document.getElementById('users-next').disabled=kullaniciSayfa===sayfaSayisi;
  const tbody=document.getElementById('users-tbody');tbody.replaceChildren();
  if(!liste.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=8;td.className='empty';td.textContent='Kullanıcı bulunamadı. Aramayı veya filtreyi değiştirebilirsiniz.';tr.appendChild(td);tbody.appendChild(tr);return;}
  liste.slice(baslangic,baslangic+20).forEach(u=>{
    const tr=document.createElement('tr');
    const cell=()=>{const td=document.createElement('td');td.setAttribute('data-label',['Kullanıcı','E-posta','Kayıt','Giriş sayısı','Durum','Üyelik bitiş','Fatura','İşlemler'][tr.children.length]);tr.appendChild(td);return td;};
    const person=document.createElement('div');person.className='users-person';
    const avatar=document.createElement('div');avatar.className='user-avatar';avatar.textContent=String(u.ad||'?').charAt(0).toLocaleUpperCase('tr-TR');
    const info=document.createElement('div'),name=document.createElement('strong'),hint=document.createElement('small');name.textContent=u.ad||'İsimsiz kullanıcı';hint.textContent='Hesap detayları ve üyelik';info.append(name,hint);person.append(avatar,info);cell().appendChild(person);
    cell().textContent=u.email||'—';cell().textContent=kullaniciTarih(u.kayitTarihi);
    const count=document.createElement('span');count.className='users-login-count';count.textContent=kullaniciGiris(u).toLocaleString('tr-TR');cell().appendChild(count);
    const durum=document.createElement('span');durum.className='badge '+(u.premium?'badge-green':u.trialAktif?'badge-yellow':'badge-gray');durum.textContent=u.premium?'Premium':u.trialAktif?'Deneme · '+(u.trialKalanGun||0)+' gün':'Ücretsiz';cell().appendChild(durum);
    cell().textContent=kullaniciTarih(u.uyelikBitis);
    const fatura=document.createElement('span');fatura.className='users-fatura'+(u.fatura?'':' missing');fatura.textContent=u.fatura?'Bilgi mevcut':'Bilgi yok';cell().appendChild(fatura);
    const btn=document.createElement('button');btn.type='button';btn.className='users-manage-btn';btn.textContent='Yönet →';btn.setAttribute('aria-label',(u.ad||u.email)+' kullanıcısını yönet');btn.setAttribute('aria-haspopup','dialog');btn.addEventListener('click',()=>kullaniciYonet(u.email));cell().appendChild(btn);tbody.appendChild(tr);
  });
}
function filtrele(tip){
  aktifFiltre=tip;kullaniciSayfa=1;
  const map={hepsi:'sf-hepsi',premium:'sf-premium',deneme:'sf-deneme',ucretsiz:'sf-ucretsiz',bitiyor:'sf-bitiyor'};
  Object.entries(map).forEach(([key,id])=>{const el=document.getElementById(id);el.classList.toggle('active-filter',key===tip);el.setAttribute('aria-pressed',String(key===tip));});
  renderTablo();
}
function aramaYap(){kullaniciSayfa=1;renderTablo();}
function kullaniciSayfaDegistir(adim){kullaniciSayfa+=adim;renderTablo();}
function kullaniciFiltreTemizle(){document.getElementById('search-input').value='';document.getElementById('users-sort').value='yeni';filtrele('hepsi');}
function uyelikTarihAlani(){document.getElementById('um-date-label').hidden=document.getElementById('um-membership').value!=='tarih';document.getElementById('um-date').required=!document.getElementById('um-date-label').hidden;}
function kullaniciYonet(email){
  const u=tumKullanicilar.find(x=>x.email===email);if(!u)return;
  yonetilenEmail=email;document.getElementById('user-manage-name').textContent=u.ad||'İsimsiz kullanıcı';document.getElementById('user-manage-email').textContent=email;
  document.getElementById('um-status').textContent=u.premium?'Premium':u.trialAktif?'Denemede':'Ücretsiz';
  document.getElementById('um-registration').textContent=kullaniciTarih(u.kayitTarihi);document.getElementById('um-logins').textContent=kullaniciGiris(u);document.getElementById('um-expiry').textContent=kullaniciTarih(u.uyelikBitis);
  document.getElementById('um-membership').value=u.premium?'koru':'365';document.getElementById('um-membership').querySelector('option[value="koru"]').disabled=!u.premium;
  document.getElementById('um-date').value=u.uyelikBitis&&!Number.isNaN(new Date(u.uyelikBitis).getTime())?new Date(u.uyelikBitis).toISOString().slice(0,10):'';uyelikTarihAlani();
  document.getElementById('um-password').value='';document.getElementById('um-feedback').textContent='';
  document.getElementById('um-invoice-note').textContent=u.fatura?'Bu hesabın fatura bilgileri mevcut.':'Bu kullanıcı henüz fatura bilgisi eklememiş.';document.getElementById('um-invoice').disabled=!u.fatura;
  const modal=document.getElementById('user-manage');if(!modal.open)modal.showModal();
}
async function kullaniciIslemKaydet(form,islem){
  const buttons=form.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);
  const feedback=document.getElementById('um-feedback');feedback.textContent='Kaydediliyor...';feedback.style.color='var(--muted)';
  try{await islem();feedback.textContent='Değişiklik kaydedildi.';feedback.style.color='var(--green)';await yukleCullanicilari();const u=tumKullanicilar.find(x=>x.email===yonetilenEmail);if(u){document.getElementById('um-status').textContent=u.premium?'Premium':u.trialAktif?'Denemede':'Ücretsiz';document.getElementById('um-expiry').textContent=kullaniciTarih(u.uyelikBitis);}}
  catch(e){feedback.textContent=e.message||'İşlem tamamlanamadı.';feedback.style.color='var(--red)';}
  finally{buttons.forEach(b=>b.disabled=false);}
}
document.getElementById('um-membership-form').addEventListener('submit',async e=>{
  e.preventDefault();const u=tumKullanicilar.find(x=>x.email===yonetilenEmail);if(!u)return;
  const secim=document.getElementById('um-membership').value;if(secim==='koru'){document.getElementById('um-feedback').textContent='Mevcut bitiş tarihi korunuyor; değişiklik yapılmadı.';return;}
  let bitis=null;const aktif=secim!=='kaldir';
  if(aktif){bitis=secim==='tarih'?new Date(document.getElementById('um-date').value+'T23:59:59+03:00'):new Date(Date.now()+Number(secim)*86400000);if(Number.isNaN(bitis.getTime())||bitis<=new Date()){document.getElementById('um-feedback').textContent='Gelecekte bir bitiş tarihi seçin.';return;}}
  if(!confirm(u.email+' için '+(aktif?'premium bitişi '+kullaniciTarih(bitis)+' olarak kaydedilsin mi?':'premium üyeliği kaldırılsın mı?')))return;
  const email=u.email;await kullaniciIslemKaydet(e.currentTarget,async()=>{const r=await adminFetch('/api/admin/premium',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,aktif,bitisTarihi:bitis?bitis.toISOString():null})});const d=await r.json();if(!r.ok||d.error)throw new Error(d.error||'Üyelik kaydedilemedi');});
});
document.getElementById('um-password-form').addEventListener('submit',async e=>{
  e.preventDefault();const email=yonetilenEmail,yeni=document.getElementById('um-password').value;if(yeni.length<6)return;
  if(!confirm(email+' kullanıcısının giriş şifresi değiştirilsin mi?'))return;
  await kullaniciIslemKaydet(e.currentTarget,async()=>{const r=await adminFetch('/api/admin/sifre-sifirla',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,yeniSifre:yeni})});const d=await r.json();if(!r.ok||d.error)throw new Error(d.error||'Şifre kaydedilemedi');document.getElementById('um-password').value='';});
});
document.getElementById('um-invoice').addEventListener('click',()=>{const email=yonetilenEmail;document.getElementById('user-manage').close();faturaGoster(email);});
document.getElementById('um-delete').addEventListener('click',()=>{const u=tumKullanicilar.find(x=>x.email===yonetilenEmail);if(u)kullaniciSil(u.email,u.ad||'Kullanıcı');});

function faturaGoster(email) {
  const u = tumKullanicilar.find(x => x.email === email);
  if (!u) return;
  const f = u.fatura;
  if (!f) {
    alert('Bu kullanıcı için fatura bilgisi bulunamadı.');
    return;
  }
  const modal = document.getElementById('fatura-modal');
  document.getElementById('fm-ad').textContent = f.ad || '—';
  document.getElementById('fm-tc').textContent = f.tc || '—';
  document.getElementById('fm-vkn').textContent = f.vkn || '—';
  document.getElementById('fm-vd').textContent = f.vd || '—';
  document.getElementById('fm-tel').textContent = f.tel || '—';
  document.getElementById('fm-email').textContent = f.email || '—';
  document.getElementById('fm-il').textContent = f.il || '—';
  document.getElementById('fm-ilce').textContent = f.ilce || '—';
  document.getElementById('fm-adres').textContent = f.adres || '—';
  document.getElementById('fm-kullanici').textContent = u.ad + ' (' + u.email + ')';
  modal.style.display = 'flex';
}

async function kullaniciSil(email,ad){
  if(!confirm(ad+' ('+email+') silinsin mi? Bu işlem geri alınamaz!')) return;
  try{const r=await adminFetch('/api/admin/sil',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email})});const d=await r.json();if(!r.ok||d.error)throw new Error(d.error||'Kullanıcı silinemedi');document.getElementById('user-manage').close();toast('Kullanıcı silindi','info');await yukleCullanicilari();}catch(e){toast(e.message||'Kullanıcı silinemedi','error');}
}

/* ─── BLOG ─── */
${blogEsc.toString()}
${blogInlineRender.toString()}
${blogIcerikRender.toString()}
${slugify.toString()}
${blogDuzMetin.toString()}
${blogSeoBaslik.toString()}
${blogSeoAciklama.toString()}
var blogState=[],blogAktifFiltre='hepsi',blogDegisti=false,blogKaydediliyor=false;
function blogListeSec(liste,filtre,arama){
  const q=String(arama||'').trim().toLocaleLowerCase('tr-TR');
  return liste.filter(y=>(filtre==='hepsi'||(filtre==='yayinda'?y.yayinda!==false:y.yayinda===false))&&(!q||[y.baslik,y.ozet,y.icerik].join(' ').toLocaleLowerCase('tr-TR').includes(q)));
}
function blogFiltrele(tip){
  blogAktifFiltre=tip;
  ['hepsi','yayinda','taslak'].forEach(t=>{const el=document.getElementById('blog-filter-'+t);el.classList.toggle('selected',t===tip);el.setAttribute('aria-pressed',String(t===tip));});blogListeRender();
}
async function yukleBloglar(){
  const box=document.getElementById('blog-liste');box.innerHTML='<div class="loading">Yazılar yükleniyor...</div>';
  try{const r=await adminFetch('/api/admin/blog');const d=await r.json();if(!r.ok||!Array.isArray(d))throw new Error('Yazılar yüklenemedi');blogState=d;blogListeRender();}
  catch(e){box.textContent='Yazılar yüklenemedi. Yenile düğmesiyle tekrar deneyin.';}
}
function blogListeRender(){
  document.getElementById('blog-toplam').textContent=blogState.length;
  document.getElementById('blog-yayindaki').textContent=blogState.filter(y=>y.yayinda!==false).length;
  document.getElementById('blog-taslak').textContent=blogState.filter(y=>y.yayinda===false).length;
  const liste=blogListeSec(blogState,blogAktifFiltre,document.getElementById('blog-search').value);
  document.getElementById('blog-sayi').textContent=liste.length;document.getElementById('blog-filter-label').textContent={hepsi:'TÜMÜ',yayinda:'YAYINDA',taslak:'TASLAK'}[blogAktifFiltre];
  const box=document.getElementById('blog-liste');box.replaceChildren();
  if(!liste.length){const empty=document.createElement('p');empty.className='empty';empty.textContent='Bu filtreyle eşleşen yazı bulunmuyor.';box.appendChild(empty);return;}
  liste.forEach(y=>{
    const card=document.createElement('article');card.className='blog-entry';const heading=document.createElement('div');heading.className='blog-entry-heading';const title=document.createElement('h3');title.textContent=y.baslik;const badge=document.createElement('span');badge.className='badge '+(y.yayinda!==false?'badge-green':'badge-gray');badge.textContent=y.yayinda!==false?'Yayında':'Taslak';heading.append(title,badge);
    const excerpt=document.createElement('p');excerpt.className='blog-entry-excerpt';excerpt.textContent=String(y.ozet||'Özet eklenmemiş.').slice(0,180);
    const meta=document.createElement('div');meta.className='blog-entry-meta';meta.textContent=kullaniciTarih(y.guncelleme||y.tarih)+' · /blog/'+(y.slug||'');
    const actions=document.createElement('div');actions.className='blog-entry-actions';
    const btn=(text,fn,cls)=>{const b=document.createElement('button');b.type='button';b.className=cls||'';b.textContent=text;b.addEventListener('click',fn);actions.appendChild(b);return b;};
    btn('Düzenle',()=>blogDuzenle(y._id),'blog-edit');btn('Önizle',()=>blogOnizle(y));
    if(y.yayinda!==false){const link=document.createElement('a');link.href='/blog/'+encodeURIComponent(y.slug);link.target='_blank';link.rel='noopener noreferrer';link.textContent='Sitede gör ↗';actions.appendChild(link);}
    btn(y.yayinda!==false?'Taslağa al':'Yayınla',()=>blogDurumDegistir(y._id));btn('Sil',()=>blogSil(y._id),'blog-delete');card.append(heading,excerpt,meta,actions);box.appendChild(card);
  });
}
function blogFormVerisi(){return {id:document.getElementById('blog-id').value||undefined,baslik:document.getElementById('blog-baslik').value.trim(),ozet:document.getElementById('blog-ozet').value.trim(),kapak:document.getElementById('blog-kapak').value.trim(),icerik:document.getElementById('blog-icerik').value.trim(),yayinda:document.getElementById('blog-yayinda').checked};}
function blogYaziBilgisi(){
  const p=blogFormVerisi(),kelime=p.icerik.trim()?p.icerik.trim().split(/\\s+/).length:0;
  document.getElementById('blog-wordcount').textContent=kelime+' kelime · '+(kelime?Math.max(1,Math.ceil(kelime/200)):0)+' dk okuma';
  document.getElementById('blog-description-count').textContent=p.ozet.length+' karakter';
  document.getElementById('blog-seo-title').textContent=p.baslik?blogSeoBaslik(p.baslik):'Yazınızın başlığı burada görünecek';
  document.getElementById('blog-seo-description').textContent=p.ozet||p.icerik?blogSeoAciklama(p):'Kısa açıklamanızı ekleyin.';
  const eski=blogState.find(y=>String(y._id)===p.id);document.getElementById('blog-seo-url').textContent='komisyonhesap.com/blog/'+(eski?eski.slug:p.baslik?slugify(p.baslik):'...');
  document.getElementById('blog-save').textContent=p.id?'Değişiklikleri kaydet':p.yayinda?'Yayınla':'Taslağı kaydet';
}
function blogOnizle(y){
  const p=y||blogFormVerisi();if(!p.baslik&&!p.icerik){document.getElementById('blog-feedback').textContent='Önizleme için başlık veya içerik ekleyin.';return;}
  document.getElementById('blog-preview-title').textContent=p.baslik||'Başlıksız yazı';document.getElementById('blog-preview-description').textContent=p.ozet||'';
  document.getElementById('blog-preview-body').innerHTML=blogIcerikRender(p.icerik||'');document.getElementById('blog-preview').showModal();
}
async function blogKaydet(){
  if(blogKaydediliyor)return;const payload=blogFormVerisi();if(!payload.baslik||!payload.icerik)return;
  blogKaydediliyor=true;const kontroller=Array.from(document.getElementById('blog-editor-form').elements);const oncekiDurum=kontroller.map(el=>el.disabled);kontroller.forEach(el=>el.disabled=true);const feedback=document.getElementById('blog-feedback');feedback.textContent='Kaydediliyor...';feedback.style.color='var(--muted)';
  try{const r=await adminFetch('/api/admin/blog',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const d=await r.json();if(!r.ok||d.error)throw new Error(d.error||'Yazı kaydedilemedi');blogDegisti=false;await yukleBloglar();const y=payload.id?blogState.find(y=>String(y._id)===payload.id):blogState.find(y=>y.slug===d.slug);if(y)blogFormDoldur(y);feedback.textContent=payload.yayinda?'Yazı kaydedildi ve yayında.':'Yazı taslak olarak kaydedildi.';feedback.style.color='var(--green)';}
  catch(e){feedback.textContent=e.message||'Kaydedilemedi. Formunuz korunuyor.';feedback.style.color='var(--red)';}
  finally{blogKaydediliyor=false;kontroller.forEach((el,i)=>el.disabled=oncekiDurum[i]);blogYaziBilgisi();}
}
function blogFormDoldur(y){
  document.getElementById('blog-id').value=y._id||'';['baslik','ozet','kapak','icerik'].forEach(k=>document.getElementById('blog-'+k).value=y[k]||'');document.getElementById('blog-yayinda').checked=y.yayinda!==false;document.getElementById('blog-form-baslik').textContent=y._id?'Yazıyı düzenle':'Yeni yazı';document.getElementById('blog-feedback').textContent='';blogDegisti=false;blogYaziBilgisi();
}
function blogDuzenle(id){if(blogKaydediliyor)return;if(blogDegisti&&!confirm('Kaydedilmemiş değişiklikler var. Diğer yazıyı açmak için vazgeçilsin mi?'))return;const y=blogState.find(y=>y._id===id);if(!y)return;blogFormDoldur(y);document.getElementById('blog-editor').scrollIntoView({behavior:'smooth',block:'start'});document.getElementById('blog-baslik').focus({preventScroll:true});}
function blogTemizle(){if(blogKaydediliyor)return;if(blogDegisti&&!confirm('Kaydedilmemiş değişiklikler silinsin mi?'))return;blogFormDoldur({yayinda:true});}
async function blogDurumDegistir(id){
  const y=blogState.find(y=>y._id===id);if(!y||blogKaydediliyor)return;
  if(String(document.getElementById('blog-id').value)===String(id)&&blogDegisti){toast('Önce formdaki değişiklikleri kaydedin.','error');return;}
  const yayinda=y.yayinda===false;if(!confirm('“'+y.baslik+'” '+(yayinda?'yayınlansın mı?':'taslağa alınsın mı?')))return;
  try{const r=await adminFetch('/api/admin/blog',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:y._id,baslik:y.baslik,ozet:y.ozet||'',icerik:y.icerik,kapak:y.kapak||'',yayinda})});const d=await r.json();if(!r.ok||d.error)throw new Error(d.error||'Durum değiştirilemedi');if(String(document.getElementById('blog-id').value)===String(id)){document.getElementById('blog-yayinda').checked=yayinda;blogYaziBilgisi();}await yukleBloglar();toast(yayinda?'Yazı yayınlandı':'Yazı taslağa alındı','success');}catch(e){toast(e.message||'Durum değiştirilemedi','error');}
}
async function blogSil(id){
  const y=blogState.find(y=>y._id===id);if(!y||blogKaydediliyor)return;if(!confirm('“'+y.baslik+'” silinsin mi?'))return;
  try{const r=await adminFetch('/api/admin/blog/sil',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})});const d=await r.json();if(!r.ok||d.error)throw new Error(d.error||'Yazı silinemedi');if(String(document.getElementById('blog-id').value)===String(id))blogFormDoldur({yayinda:true});await yukleBloglar();toast('Yazı kaldırıldı','success');}catch(e){toast(e.message||'Yazı silinemedi','error');}
}
document.getElementById('blog-editor-form').addEventListener('submit',e=>{e.preventDefault();blogKaydet();});
document.getElementById('blog-editor-form').addEventListener('input',()=>{blogDegisti=true;blogYaziBilgisi();});
window.addEventListener('beforeunload',e=>{if(blogDegisti){e.preventDefault();e.returnValue='';}});
blogYaziBilgisi();

adminOturumunuYukle();
</script>
</body>
</html>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(adminHtml);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Endpoint bulunamadi' }));
});

// Temporary, single-use transport check for the operator's test mailbox. No account or usable login is created.
async function confirmMailTransport(){
  if (!process.env.RENDER_GIT_COMMIT || Date.now()>Date.parse('2026-12-29T06:20:00Z')) return;
  const conn=await dbReady;
  if(!conn)return;
  const mark=await conn.collection('serviceChecks').updateOne(
    {_id:'mail-transport-291226-a'},{$setOnInsert:{checkedAt:new Date()}},{upsert:true});
  if(!mark.upsertedCount)return;
  const probe=async (url,init)=>{
    init.headers['Idempotency-Key']='mail-transport-291226-a';
    const r=await fetch(url,init);
    const data=await r.clone().json().catch(()=>({}));
    const msg=String(data.message||'');
    const kind=/domain.*(verifi|valid)|verified domain/i.test(msg)?'DOMAIN':
      /testing emails/i.test(msg)?'TESTING':/api key/i.test(msg)?'KEY':/quota|daily|monthly/i.test(msg)?'QUOTA':
      /suspend|restricted|block/i.test(msg)?'RESTRICTED':/limit/i.test(msg)?'LIMIT':r.ok?'ACCEPTED':'UNKNOWN';
    console.log('KH_TRANSPORT',r.status,kind,/^[a-z_]{3,42}$/.test(data.name)?data.name:'-');
    return r;
  };
  const outcome=await mailbox.verify({db:conn,limited:protection.limited,email:'info+khdeneme291226m7310@ecuyy.com',scope:'owner-mail-check',
    body:{},finish:false,deliver:(address,code)=>mailbox.sendCode(address,code,RESEND_API_KEY,probe)});
  console.log('KH_MAIL_PATH',outcome.status||0);
}
server.listen(PORT, () => { 
  confirmMailTransport().catch(()=>console.log('KH_MAIL_PATH NOT_COMPLETED'));
  console.log('');
  console.log('✅ komisyonhesap Sunucusu Başladı!');
  console.log('🌐 http://localhost:' + PORT);
  console.log('🛠️  Admin: http://localhost:' + PORT + '/admin');
  console.log('');

  // Render free tier uykuya geçmesin (her 14 dk ping)
  if (process.env.RENDER_EXTERNAL_URL) {
    setInterval(() => {
      https.get(process.env.RENDER_EXTERNAL_URL + '/health', (res) => {
        console.log('🔄 Self-ping OK:', res.statusCode);
      }).on('error', (e) => {
        console.log('⚠️ Self-ping hatası:', e.message);
      });
    }, 14 * 60 * 1000);
    console.log('🔄 Self-ping aktif (her 14 dk)');
  }
});

