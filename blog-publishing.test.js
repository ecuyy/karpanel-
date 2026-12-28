const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadPublishedPosts } = require('./blog-publishing');
const sample = { slug: 'ornek-yazi', baslik: 'Örnek', ozet: 'Özet', icerik: '## Başlık\n\nİçerik', yayinda: true, tarih: '2026-10-20T07:00:00Z' };
function load(input, reserved = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blog-test-'));
  try {
    const file = path.join(dir, 'posts.json');
    fs.writeFileSync(file, JSON.stringify(input));
    return loadPublishedPosts(file, reserved, new Date('2026-10-20T08:00:00Z'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
test('published content loads with dates and excludes arbitrary database fields', () => {
  const [post] = load([{ ...sample, _id: 'injected', unknown: true }]);
  assert.equal(post.baslik, 'Örnek');
  assert.ok(post.tarih instanceof Date);
  assert.equal(post.guncelleme.toISOString(), sample.tarih.replace('Z', '.000Z'));
  assert.equal(post._id, undefined);
});
test('drafts and future posts cannot become public fallback content', () => {
  assert.deepEqual(load([{ ...sample, yayinda: false }]), []);
  assert.deepEqual(load([{ ...sample, tarih: '2027-01-01T00:00:00Z' }]), []);
});
test('conflicts with existing editorial slugs and duplicate entries reject the batch', () => {
  assert.throws(() => load([sample], [sample.slug]));
  assert.throws(() => load([sample, sample]));
});
test('malformed publication records are rejected', () => {
  for (const input of [{}, [null], [{ ...sample, tarih: 'bad' }], [{ ...sample, yayinda: 'true' }], [{ ...sample, icerik: '' }], [{ ...sample, slug: '../admin' }], [{ ...sample, faq: [null] }]]) {
    assert.throws(() => load(input));
  }
});
test('repository content validates', () => {
  assert.doesNotThrow(() => loadPublishedPosts(path.join(__dirname, 'blog-posts.json')));
});

test('public guides retire trial and upload offers without editing the article or calculator links', () => {
  const { publicPost } = require('./blog-publishing');
  const old = { ...sample, icerik: '## Ürünlerinizi 3 gün ücretsiz karşılaştırın\n\n[Ücretsiz hesaplama](/trendyol-komisyon-hesaplama) ile kontrol edin. [Üç gün ücretsiz deneyin](/?trial=1). Excel yükleyerek toplu analiz edin. Kredi kartı gerekmez ve otomatik ödeme yoktur. Komisyonu satış kaydından kontrol edin.' };
  const post = publicPost(Object.freeze(old));
  assert.match(post.icerik,/Ücretsiz hesaplama/);
  assert.match(post.icerik,/Komisyonu satış kaydından kontrol edin/);
  assert.match(post.icerik,/Premium hesabınızdan/);
  assert.doesNotMatch(post.icerik,/trial=1|ücretsiz dene|Excel yükle|kredi kartı|3 gün/i);
  assert.match(old.icerik,/trial=1/);
  const original = { ...sample, icerik: 'Excel dosyanızı bilgisayarınıza indirin. Kampanyada 3 gün ücretsiz kargo sunabilirsiniz.' };
  assert.deepEqual(publicPost(original),original);
});
test('published guides, registration and public calculators no longer offer the old trial', async () => {
  const { publicPost } = require('./blog-publishing');
  for (const entry of require('./blog-posts.json')) {
    const { icerik } = publicPost(entry);
    assert.doesNotMatch(icerik, /3 gün(?:lük)? ücretsiz|ücretsiz dene|[?&]trial=1|deneme için kredi kartı|Excel.{0,16}yükle/i,entry.slug);
  }
  const api = await require('./test-server.cjs').app();
  for (const url of ['/','/blog','/trendyol-maliyet-hesaplama','/trendyol-komisyon-hesaplama','/blog/trendyol-kupon-maliyeti-hesaplama']) {
    const r=await api.request(url);
    assert.equal(r.status,200,url);
    assert(!/deneme sonrası|3 gün(?:lük)? ücretsiz|href="\/?\?trial=1/i.test(r.body),url);
  }
});
