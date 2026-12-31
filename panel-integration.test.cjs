'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {app,checkoutBuyer}=require('./test-server.cjs');
const {UPSTREAM}=require('./customer-panel');
const user={ad:'Example Test',email:'member@example.invalid',sifre:'sample-password',termsVersion:'2026-12-28'};
const headers=r=>({cookie:r.headers['Set-Cookie'].split(';')[0],host:'komisyonhesap.com',origin:'https://komisyonhesap.com','content-type':'application/json'});
test('first registration, verified payment, private bridge, page refresh, logout and paid sign-in',async()=>{
 let calls=0,exchanges=0;
 const a=await app(undefined,async(url,init)=>{
  calls++;
  if(url===UPSTREAM+'/_api/memberBridge'){
   const resp=await a.request('/api/customer-panel/exchange',init.body,{'content-type':'application/json'});
   assert.equal(resp.status,200);assert.match(JSON.parse(resp.body).subject,/^[a-f0-9]{24}$/);
   assert.equal(JSON.parse(resp.body).active,true);assert(!resp.body.includes(user.email));
   const replay=await a.request('/api/customer-panel/exchange',init.body,{'content-type':'application/json'});
   assert.equal(replay.status,401);exchanges++;
   return new Response('{}',{headers:{'set-cookie':'kh_customer_session=test-'+exchanges+'; HttpOnly; Secure'}});
  }
  assert.equal(init.headers.Cookie,'kh_customer_session=test-'+exchanges);
  if(url===UPSTREAM+'/_api/connection')return Response.json({connected:false});
  assert.equal(url,UPSTREAM+'/panel');return new Response('<main>Panel</main>',{headers:{'content-type':'text/html'}});
 });
 const registration=await a.signup({...user,premium:true,panelAccess:true,trialAktif:true});
 const h=headers(registration);
 assert.equal(JSON.parse(registration.body).user.panelAccess,false);
 assert.equal((await a.request('/panel?odeme=basarili',undefined,h)).headers.Location,'/odeme');
 for(const path of ['/_api/connection','/_api/panel','/_api/banks'])assert.equal((await a.request(path,{premium:true},h)).status,403);
 assert.equal((await a.request('/_api/connection',undefined,h)).status,403);assert.equal(calls,0);
 assert.equal((await a.request('/odeme?devam=1',undefined,h)).headers.Location,'/odeme');
 assert.equal((await a.request('/api/member/odeme-onay',{version:user.termsVersion},h)).status,200);
 const order=await a.request('/odeme?devam=1',undefined,h);
 assert.equal(order.status,200);assert.match(order.body,/iyzipay-checkout-form/);
 assert.equal((await a.request('/api/odeme-token',checkoutBuyer,h)).status,200);assert.equal(calls,0);
 assert.equal((await a.request('/_api/connection',undefined,h)).status,403);
 const cb=await a.request('/api/odeme-callback','token=test-checkout-token');
 assert.equal(cb.status,303);assert.equal(cb.headers.Location,'/?odeme=basarili');
 assert.equal(JSON.parse((await a.request('/api/member/oturum',undefined,h)).body).user.panelAccess,true);
 for(const path of ['/panel','/panel/','/panel?ekran=gelir-gider']){
  const r=await a.request(path,undefined,h);assert.equal(r.status,200);assert.match(String(r.body),/Panel/);assert.match(r.headers['Content-Security-Policy'],/connect-src 'self'/);assert(!r.headers['Set-Cookie']);assert.match(r.headers['Cache-Control'],/no-store/);
 }
 assert.equal((await a.request('/_api/connection',undefined,h)).status,200);assert.equal(exchanges,1);
 assert.equal((await a.request('/api/member/cikis',{},h)).status,200);
 assert.equal((await a.request('/_api/connection',undefined,h)).status,401);
 const signin=await a.request('/api/giris',{email:user.email,sifre:user.sifre});
 assert.equal(JSON.parse(signin.body).user.panelAccess,true);const again=headers(signin);
 assert.equal((await a.request('/panel',undefined,again)).status,200);assert.equal(exchanges,2);
 a.db.stores.users[0].premium=false;
 assert.equal((await a.request('/panel',undefined,again)).headers.Location,'/odeme');
 assert.equal((await a.request('/_api/connection',{action:'save'},again)).status,403);
});
test('public auth has no product spreadsheet, premium overrides or trial welcome and uses only server membership for routing',()=>{
 const html=fs.readFileSync(__dirname+'/karpanel.html','utf8');
 assert.doesNotMatch(html,/app-section|type="file"|xlsx|api\/urunler|trialAktif|kp_user|PREMIUM_EMAILS|kdGo\(|trial-welcome-overlay/i);
 const targets=[],ctx={URLSearchParams,location:{search:'',replace:x=>targets.push(x)},notifyOtherTabs(){}};
 vm.runInNewContext(html.slice(html.indexOf('function enterMember('),html.indexOf('async function logout(')),ctx);
 ctx.enterMember({premium:true,trialAktif:true});ctx.enterMember({panelAccess:'true'});ctx.enterMember({panelAccess:true});
 ctx.location.search='?odeme=basarili';ctx.enterMember({panelAccess:false});ctx.enterMember({panelAccess:true});
 assert.deepEqual(targets,['/odeme','/odeme','/panel','/odeme','/panel?ekran=baglanti']);
});
test('the logo and back button return to an allowed panel section and preserve its period',()=>{
 const page=fs.readFileSync(__dirname+'/member-page.html','utf8');
 const ctx={URLSearchParams};
 vm.runInNewContext(page.slice(page.indexOf('function panelPath('),page.indexOf('async function api(')),ctx);
 assert.equal(ctx.panelPath('?ekran=siparisler&donem=3'),'/panel?ekran=siparisler&donem=3');
 assert.equal(ctx.panelPath('?ekran=etiketler&donem=100'),'/panel?ekran=etiketler');
 assert.equal(ctx.panelPath('?ekran=//other.example&donem=0'),'/panel');
 assert.match(page,/href="\/panel" id="panel-logo"/);
 assert.match(page,/href="\/panel"[^>]*id="resume"/);
 assert.match(page,/Panele dön/);
});
test('anonymous brand and membership pages have working JavaScript and every published document is valid JSON',async()=>{
 const home=fs.readFileSync(__dirname+'/karpanel.html','utf8');
 for(const tag of home.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g))JSON.parse(tag[1]);
 for(const source of [home,fs.readFileSync(__dirname+'/member-page.html','utf8'),fs.readFileSync(__dirname+'/checkout-page.html','utf8')])for(const tag of source.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(tag[1]);
});
test('new and returning unpaid members supply missing details before the provider can be called',async()=>{
 for(const returning of [false,true]){
  const a=await app();
  let h=headers(await a.signup(user));
  if(returning){
   await a.request('/api/member/cikis',{},h);
   h=headers(await a.request('/api/giris',{email:user.email,sifre:user.sifre}));
  }
  assert.equal((await a.request('/panel',undefined,h)).headers.Location,'/odeme');
  assert.equal((await a.request('/_api/connection',undefined,h)).status,403);
  assert.equal((await a.request('/api/odeme-token',checkoutBuyer,h)).status,400);
  await a.request('/api/member/odeme-onay',{version:user.termsVersion},h);
  const form=await a.request('/odeme?devam=1',undefined,h);
  assert.equal(form.status,200);
  for(const key of Object.keys(checkoutBuyer))assert(form.body.includes('name="'+key+'"'));
  for(const invalid of [{ad:'Mağaza'},{faturaTc:''},{faturaTc:'11111111110'},{faturaTel:'05000000000'},{faturaTel:'123'},{faturaIl:' '},{faturaAdres:''}]){
   assert.equal((await a.request('/api/odeme-token',{...checkoutBuyer,...invalid},h)).status,422);
  }
  assert.equal(a.getInitialization(),undefined);
  assert.equal((await a.request('/api/odeme-token',{...checkoutBuyer,email:'someone@example.invalid'},h)).status,403);
  const url='https://api.iyzipay.com/checkoutform/test';
  a.setInitializationReply({status:'success',paymentPageUrl:url,token:'test-checkout-token'});
  const r=await a.request('/api/odeme-token',checkoutBuyer,h);
  assert.equal(r.status,200);assert.deepEqual(JSON.parse(r.body),{paymentPageUrl:url});
  const b=a.getInitialization();
  assert.equal(b.buyer.email,user.email);assert.equal(b.buyer.gsmNumber,'+905350000000');
  assert.equal(b.buyer.identityNumber,checkoutBuyer.faturaTc);assert.equal(b.buyer.city,checkoutBuyer.faturaIl);
  assert.equal(b.billingAddress.address,checkoutBuyer.faturaAdres);assert.equal(b.price,'1500.00');assert.equal(b.currency,'TRY');
  assert.equal(b.callbackUrl,'https://komisyonhesap.com/api/odeme-callback');
  assert(!JSON.stringify(a.db.stores).includes(checkoutBuyer.faturaTc));
  assert.equal((await a.request('/_api/connection',undefined,h)).status,403);
  a.setPayment({paymentStatus:returning?'SUCCESS':'FAILURE'});
  const cb=await a.request('/api/odeme-callback','token=test-checkout-token');
  assert.equal(cb.status,303);assert.equal(cb.headers.Location,returning?'/?odeme=basarili':'/odeme?durum=basarisiz');
  assert.equal(JSON.parse((await a.request('/api/member/oturum',undefined,h)).body).user.panelAccess,returning);
  if(!returning)assert.equal((await a.request('/panel',undefined,h)).headers.Location,'/odeme');
  else assert.equal((await a.request('/odeme',undefined,h)).headers.Location,'/panel?ekran=baglanti');
 }
});
test('unavailable checkout and expired consent leave the account unpaid and retryable',async()=>{
 const a=await app(),h=headers(await a.signup(user));
 await a.request('/api/member/odeme-onay',{version:user.termsVersion},h);
 for(const result of [{status:'failure'},{status:'success',token:'test'},{status:'success',token:'test',paymentPageUrl:'https://example.invalid/'}]){
  a.setInitializationReply(result);
  assert.equal((await a.request('/api/odeme-token',checkoutBuyer,h)).status,502);
 }
 assert.equal((a.db.stores.pendingPayments||[]).length,0);
 a.setInitializationReply({status:'success',token:'test',checkoutFormContent:Buffer.from('<div>Test form</div>').toString('base64')});
 assert.equal(JSON.parse((await a.request('/api/odeme-token',checkoutBuyer,h)).body).checkoutFormContent,'<div>Test form</div>');
 a.db.stores.users[0].checkoutConsent.acceptedAt=new Date(Date.now()-31*60000);
 assert.equal((await a.request('/api/odeme-token',checkoutBuyer,h)).status,400);
 assert.equal((await a.request('/odeme?devam=1',undefined,h)).headers.Location,'/odeme');
 assert.equal(a.db.stores.users[0].premium,false);
});
