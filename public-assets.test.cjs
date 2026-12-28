const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const zlib = require('node:zlib');
const { createPublicAssets } = require('./public-assets');
const serve = createPublicAssets(__dirname);
function request(pathname, headers = {}, method = 'GET') {
  const res = { writeHead(status, fields) { this.status = status; this.headers = fields; }, end(body) { this.body = body || Buffer.alloc(0); } };
  res.handled = serve({ method, headers, url: pathname }, res, pathname.split('?')[0]);
  return res;
}
const original = fs.readFileSync(__dirname + '/karpanel.html', 'utf8');
const home = request('/');
const html = home.body.toString();
test('styles, executable scripts and images preserve their exact content', () => {
  const css = original.match(/<style>([\s\S]*?)<\/style>/)[1];
  const cssURL=html.match(/id="kh-full-styles"[^>]+href="([^"]+)"/)[1];
  assert.equal(request(cssURL).body.toString(),css);
  const critical=html.match(/<style data-kh-critical>([\s\S]*?)<\/style>/)[1];
  assert(critical.length<=css.length);assert(!critical.includes("#app-section"));
  const scripts = [...original.matchAll(/<script>([\s\S]*?)<\/script>/g)].filter(m => m.index > original.indexOf('<body')).map(m => m[1]);
  const urls = [...html.matchAll(/<script defer src="([^\"]+)"><\/script>/g)].map(m => m[1]).filter(url => url.startsWith('/assets/'));
  assert.equal(urls.length, scripts.length);
  urls.forEach((url, i) => { const js = request(url).body.toString(); assert.equal(js, scripts[i]); new vm.Script(js); });
  const images = [...original.matchAll(/data:image\/(png|jpeg|webp|svg\+xml);base64,([A-Za-z0-9+/=]+)/g)];
  const markupWithoutPreload=html.replace(/<link[^>]+rel="preload"[^>]*>/g,'');
  const assetImages = [...markupWithoutPreload.matchAll(/\/assets\/kh-[a-f0-9]+\.(?:png|jpg|svg|webp)/g)].map(m => m[0]);
  assert.equal(images.length, assetImages.length);
  images.forEach((image, i) => assert.deepEqual(request(assetImages[i]).body, Buffer.from(image[2], 'base64')));
  assert(home.body.length < Buffer.byteLength(original) * 0.65);
  assert(request('/', { 'accept-encoding': 'br' }).body.length < 65536);
});
test('compressed representations roundtrip, respect q=0, and support conditional GET/HEAD', () => {
  for (const [encoding, decode] of [['br', zlib.brotliDecompressSync], ['gzip', zlib.gunzipSync]]) {
    const response = request('/', { 'accept-encoding': encoding });
    assert.equal(response.headers['Content-Encoding'], encoding);
    assert.deepEqual(decode(response.body), home.body);
    assert.equal(response.headers.Vary, 'Accept-Encoding');
    assert.equal(response.headers['Content-Length'], response.body.length);
  }
  assert.equal(request('/', { 'accept-encoding': 'br;q=0,gzip;q=0' }).headers['Content-Encoding'], undefined);
  assert.equal(request('/', { 'accept-encoding': 'br;q=0.5,gzip;q=1' }).headers['Content-Encoding'], 'gzip');
  assert.equal(request('/', { 'if-none-match': '"other", ' + home.headers.ETag }).status, 304);
  assert.equal(request('/', {}, 'HEAD').body.length, 0);
  const url = html.match(/<script defer src="(\/assets\/[^\"]+)"/)[1];
  assert.match(request(url).headers['Cache-Control'], /max-age=31536000, immutable/);
});
test('private routes, APIs, unknown assets and writes never enter the public cache', () => {
  for (const pathname of ['/admin', '/api/giris', '/api/admin/users', '/assets/../server.js', '/assets/missing.js']) assert.equal(request(pathname).handled, false);
  assert.equal(request('/', {}, 'POST').handled, false);
  for (const slug of ['trendyol-komisyon-hesaplama', 'trendyol-maliyet-hesaplama', 'trendyol-net-kar-hesaplama', 'trendyol-stopaj-hesaplama', 'trendyolda-zarar-eden-urun-nasil-bulunur']) {
    assert.deepEqual(request('/' + slug).body, fs.readFileSync(__dirname + '/' + slug + '.html'));
    const alias = request('/' + slug + '/');
    assert.equal(alias.status, 301);
    assert.equal(alias.headers.Location, '/' + slug);
  }
});
test('canonical redirects retain trial and example parameters for GET and HEAD', () => {
  const homeAlias = request('/index.html?trial=1&from=advantage_example');
  assert.equal(homeAlias.status, 301);
  assert.equal(homeAlias.headers.Location, '/?trial=1&from=advantage_example');
  const exampleAlias = request('/trendyol-komisyon-hesaplama/?ornek=1000', {}, 'HEAD');
  assert.equal(exampleAlias.status, 301);
  assert.equal(exampleAlias.headers.Location, '/trendyol-komisyon-hesaplama?ornek=1000');
  assert.equal(exampleAlias.body.length, 0);
  assert.equal(request('/index.html', {}, 'POST').handled, false);
});
test('the public page has no embedded panel or browser-controlled membership state', () => {
  assert.match(html, /id="kh-full-styles"[^>]+media="print"[^>]+onload="this.media='all'"/);
  assert.match(html, /<noscript><link rel="stylesheet" href="\/assets\//);
  assert.match(home.headers.Link, /as=image; fetchpriority=high/);
  assert.doesNotMatch(home.headers.Link, /as=script/);
  assert.doesNotMatch(html, /rel="preload" as="script"/);
  assert.equal(request('/', {}, 'HEAD').headers.Link, home.headers.Link);
  const scriptURL = html.match(/<script defer src="(\/assets\/[^\"]+)"/)[1];
  assert.equal(request(scriptURL).headers.Link, undefined);
  assert.doesNotMatch(html,/kp_user|app-section|id="trial-welcome-overlay"/);
});
test('previously cached pages can still load the old stylesheet and logo after deployment', () => {
  for (const pathname of ['/assets/kh-34814eb935daf02eba7f.css', '/assets/kh-2f53188b97306773f485.png']) {
    const r=request(pathname);assert.equal(r.status,200);assert(r.body.length>0);
    assert.match(r.headers['Cache-Control'], /immutable/);
  }
});
test('font loading uses compact variable faces with Turkish coverage and never preloads the provider CSS', () => {
  const href=html.match(/<link rel="stylesheet" href="(https:\/\/fonts.googleapis.com\/[^\"]+)"/)[1];
  const font=new URL(href);
  assert.deepEqual(font.searchParams.getAll('family'),['Inter:wght@400..900','Plus Jakarta Sans:wght@500..800','Manrope:wght@400..800']);
  assert.equal(font.searchParams.get('display'),'optional');
  for(const char of 'ÇçĞğİıÖöŞşÜü₺')assert(font.searchParams.get('text').includes(char));
  assert.doesNotMatch(html,/<link rel="preload" as="style" href="https:\/\/fonts.googleapis.com/);
  assert.match(html,/media="print" fetchpriority="low"/);
});
console.log(JSON.stringify({ htmlBefore: Buffer.byteLength(original), htmlAfter: home.body.length, brotliHTML: request('/', { 'accept-encoding': 'br' }).body.length }));

test('security page is public, local and contains no tracking or input forms',()=>{
 const r=request('/guvenlik');
 assert.equal(r.status,200);
 assert.match(String(r.body),/Güvenlik ve veri koruma/);
 assert.doesNotMatch(String(r.body),/<(?:input|form|script|iframe)\b/i);
 assert.match(html,/href="\/guvenlik"/);
});
