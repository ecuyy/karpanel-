const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const serve=require('./public-assets').createPublicAssets(__dirname);
function get(path,headers={},method='GET'){
 const res={writeHead(status,values){this.status=status;this.headers=values},end(body){this.body=body||Buffer.alloc(0)}};
 assert(serve({url:path,headers,method},res,path));
 return res;
}
test('public home keeps first-visit registration accessible and the tour opens the existing signup flow',()=>{
 const home=get('/').body.toString();
 assert.match(home,/#auth-overlay\{z-index:100010\}/);
 assert(home.includes('#auth-overlay.open ~ :is(#kh-cookie-panel,#kh-cookie-reopen)'));
 assert.match(home,/E-postama kod gönder/);
 assert.match(home,/<button[^>]+id="tour-join"[^>]+openAuth\('kayit'\)/);
 assert.match(home,/<video [^>]*muted playsinline autoplay loop/);
 assert.doesNotMatch(home,/tour-switch|data-pause|<video[^>]*\scontrols\b/);
 assert.match(home,/kalan borç 12.000 TL/);
 assert.deepEqual([...home.matchAll(/<button [^>]*data-part="(\d)"[^>]*>([^<]+)<\/button>/g)].map(m=>m.slice(1)),[['0','Net kâr'],['1','Banka hesapları'],['2','Cari borç'],['3','Özet']]);
 assert.match(home,/Banka hesaplarımda gelir ve giderleri/);
 assert.doesNotMatch(home,/khm-dashcard|khm-hero-cols/);
});
for(const type of ['wide','tall'])test('local '+type+' product film and seeking',()=>{
 const url='/assets/kh-tour-4k-'+type+'.mp4', r=get(url);
 assert(get('/').body.toString().includes('data-'+type+'="'+url+'"'));
 const fallback=url.replace('4k-','v2-');
 assert(get('/').body.toString().includes('data-'+type+'-fallback="'+fallback+'"'));
 assert.equal(get(url.replace('4k-','v1-'),{},'HEAD').status,200);
 assert.equal(get(fallback,{},'HEAD').status,200);
 assert(get(fallback).body.length<1024*1024);
 assert.equal(r.headers['Content-Type'],'video/mp4');
 assert.equal(r.headers['Accept-Ranges'],'bytes');
 assert.equal(get(url,{},'HEAD').body.length,0);
 // Check the encoded track dimensions, not the CSS size of the video element.
 const tkhd=r.body.indexOf('tkhd');
 assert(tkhd>4);
 const end=tkhd-4+r.body.readUInt32BE(tkhd-4);
 const sizePixels=[r.body.readUInt32BE(end-8)/65536,r.body.readUInt32BE(end-4)/65536];
 assert.deepEqual(sizePixels,type==='wide'?[3840,2160]:[2160,3840]);
 assert(r.body.indexOf('moov')>0 && r.body.indexOf('moov')<r.body.indexOf('mdat'));
 assert.deepEqual(r.body,fs.readFileSync(__dirname+'/tour/'+type+'-4k.mp4'));
 const size=r.body.length;
 for(const [range,from,to] of [['bytes=0-1',0,1],['bytes=321-',321,size-1],['bytes=-24',size-24,size-1],['bytes=21-9999999',21,size-1]]){
  const seg=get(url,{range});
  assert.equal(seg.status,206);
  assert.equal(seg.headers['Content-Range'],'bytes '+from+'-'+to+'/'+size);
  assert.deepEqual(seg.body,r.body.subarray(from,to+1));
 }
 assert.equal(get(url,{range:'bytes=80-40'}).status,416);
 assert.equal(get(url,{range:'bytes='+size+'-'}).status,416);
 assert.equal(get(url,{'if-range':'"old"',range:'bytes=15-'}).status,200);
 assert.equal(get(url,{'if-none-match':r.headers.ETag}).status,304);
 const poster=url.replace('.mp4','.webp');
 assert(get('/').body.toString().includes(poster));
 assert.equal(get(poster).headers['Content-Type'],'image/webp');
 assert.deepEqual(get(poster).body,fs.readFileSync(__dirname+'/tour/'+type+'-4k.webp'));
});
