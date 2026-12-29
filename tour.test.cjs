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
 const url='/assets/kh-tour-v2-'+type+'.mp4', r=get(url);
 assert(get('/').body.toString().includes('data-'+type+'="'+url+'"'));
 assert.equal(get(url.replace('v2-','v1-'),{},'HEAD').status,200);
 assert.equal(r.headers['Content-Type'],'video/mp4');
 assert.equal(r.headers['Accept-Ranges'],'bytes');
 assert.equal(get(url,{},'HEAD').body.length,0);
 assert(r.body.length<1024*1024);
 assert(r.body.indexOf('moov')>0 && r.body.indexOf('moov')<r.body.indexOf('mdat'));
 assert.deepEqual(r.body,fs.readFileSync(__dirname+'/tour/'+type+'-v2.mp4'));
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
 assert.equal(get(url.replace('v2-','v1-').replace('.mp4','.webp')).headers['Content-Type'],'image/webp');
});
