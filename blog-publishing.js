const fs = require('node:fs');

// Repository write access is the publication authority. No public write endpoint.
function loadPublishedPosts(filename, reservedSlugs = [], now = new Date()) {
  const input = JSON.parse(fs.readFileSync(filename, 'utf8'));
  if (!Array.isArray(input)) throw new Error('Blog içerikleri dizi olmalı');
  const seen = new Set(reservedSlugs);
  const posts = input.map(post => {
    if (!post || typeof post !== 'object' || Array.isArray(post)) throw new Error('Geçersiz blog kaydı');
    if (typeof post.slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post.slug) || post.slug.length > 120 || seen.has(post.slug)) throw new Error('Geçersiz veya tekrarlanan blog slug');
    seen.add(post.slug);
    for (const field of ['baslik', 'ozet', 'icerik']) {
      if (typeof post[field] !== 'string' || !post[field].trim()) throw new Error('Eksik blog alanı: ' + field);
    }
    if (typeof post.yayinda !== 'boolean') throw new Error('yayinda boolean olmalı');
    const tarih = new Date(post.tarih);
    const guncelleme = new Date(post.guncelleme || post.tarih);
    if (typeof post.tarih !== 'string' || !Number.isFinite(+tarih) || !Number.isFinite(+guncelleme) || guncelleme < tarih) throw new Error('Geçersiz blog tarihi');
    const faq = post.faq || [];
    if (!Array.isArray(faq) || faq.some(item => !item || typeof item.soru !== 'string' || typeof item.cevap !== 'string')) throw new Error('Geçersiz FAQ');
    return { slug: post.slug, baslik: post.baslik.trim(), ozet: post.ozet.trim(), icerik: post.icerik.trim(), kapak: '', yayinda: post.yayinda, tarih, guncelleme, faq };
  });
  return posts.filter(post => post.yayinda && post.tarih <= now);
}

// Keep editorial records and Excel tutorials intact. Update obsolete product
// instructions only when rendering the public copy (including older DB posts).
const offer = 'Ürün ve siparişlerinizi otomatik almak için [Premium hesabınızdan](/?kayit=1&from=blog_guide) Trendyol mağazanızı bağlayın.';
const summary = 'Trendyol mağazanızı Premium hesabınıza bağlayıp alış maliyetlerinizi girerek ürün bazında kâr ve zararı karşılaştırın.';
const expired = /(?:3|üç) gün(?:lük)? ücretsiz(?! kargo)|ücretsiz dene(?:me|yin)|[?&]trial=1|deneme sonrası|deneme için kredi kartı|kredi kartı gerekmez.{0,24}otomatik ödeme/i;
const upload = /Excel.{0,22}yükle|Excel ile toplu (?:ürün )?analiz|Komisyon\s?Hesap.{0,18}yükle|Excel olarak yükle/i;
function publicGuide(text) {
  let introduced = false;
  return String(text || '').split('\n').map(line => {
    if (!expired.test(line) && !upload.test(line) && !/\/#demo/.test(line)) return line;
    const heading = line.match(/^(#{1,3}) /);
    if (heading) return (heading[1] === '#' ? '##' : heading[1]) + ' Ürünlerinizi Trendyol üzerinden karşılaştırın';
    const prefix = line.match(/^[-*] /)?.[0] || '';
    const parts = line.slice(prefix.length).split(/(?<=[.!?])\s+/);
    const updated = parts.map(part => {
      if (!expired.test(part) && !upload.test(part) && !/\/#demo|kredi kartı gere|otomatik ödeme/i.test(part)) {
        return part.replace(/^Yükleme sonrasında/, 'Bağlantı sonrasında');
      }
      const single = part.includes('/trendyol-komisyon-hesaplama') ? 'Tek ürünü [ücretsiz hesaplayabilirsiniz](/trendyol-komisyon-hesaplama). ' : '';
      if (introduced) return single.trim();
      introduced = true;
      return single + offer;
    }).filter(Boolean).join(' ');
    return updated ? prefix + updated : '';
  }).join('\n');
}

function publicPost(post) {
  const copy = { ...post };
  if (expired.test(copy.baslik) || upload.test(copy.baslik)) copy.baslik = 'Trendyol ürünlerinde kâr ve zarar nasıl hesaplanır?';
  if (expired.test(copy.ozet) || upload.test(copy.ozet)) copy.ozet = summary;
  if (Array.isArray(copy.faq)) copy.faq = copy.faq.map(item =>
    expired.test(item.cevap) || upload.test(item.cevap) ? { ...item, cevap: summary } : item);
  if (copy.icerik) {
    let text = String(copy.icerik);
    if (/^(trendyol-kar-hesaplama-artik-cok-kolay-excel-|trendyolda-gercek-krinizi-biliyor-musunuz-komisyonhesap-)/.test(post.slug)) {
      text = text.replace(/Trendyol ürün listenizi Excel olarak indir(in|mek)/gi, (_,end) =>
        end === 'in' ? 'Premium hesabınıza giriş yapın' : 'Premium hesabınıza giriş yapmak')
        .replace(/Excel dosyanızı (?:sisteme |KomisyonHesap.a )?yükle(yin|mek)/gi, (_,end) =>
          end === 'yin' ? 'Trendyol mağazanızı API üzerinden bağlayın' : 'Trendyol mağazanızı API üzerinden bağlamak')
        .replace(/Yüklediğiniz ürün listeleri/g, 'Mağazanızdan alınan ürün bilgileri')
        .replace(/^# /gm, '## ').replace(/^---\s*$/gm, '').replace(/\*\*/g, '');
    }
    copy.icerik = publicGuide(text);
  }
  return copy;
}

module.exports = { loadPublishedPosts, publicGuide, publicPost };
