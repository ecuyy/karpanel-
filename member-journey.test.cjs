'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {app,checkoutBuyer}=require('./test-server.cjs');
const customer={ad:'Müşteri Deneme',email:'seller@example.invalid',sifre:'only-for-tests',termsVersion:'2026-12-28'};
const session=r=>({cookie:r.headers['Set-Cookie'].split(';')[0],origin:'https://komisyonhesap.com',host:'komisyonhesap.com'});
const acceptance={version:customer.termsVersion};
async function begin(a){
 const r=await a.request('/api/kayit',customer);
 assert.equal(r.status,202);assert(!r.headers['Set-Cookie']);assert.equal(a.db.stores.users.length,0);
 const {challenge}=JSON.parse(r.body);
 const {code}=a.mailbox.at(-1);assert.match(code,/^\d{6}$/);assert.match(challenge,/^[0-9a-f]{48}$/);
 assert(!('code' in JSON.parse(r.body)));assert(!('code' in a.db.stores.emailChallenges[0]));
 assert(!JSON.stringify(a.db.stores).includes(customer.sifre));
 return {challenge,code};
}
test('registration waits for email, uses the latest single-use code, then routes to payment',async()=>{
 const a=await app(),otp=await begin(a);
 assert.equal((await a.request('/api/kayit',customer)).status,429);
 assert.equal((await a.request('/api/kayit/dogrula',{...customer,...otp,code:'000000'})).status,422);
 const r=await a.request('/api/kayit/dogrula',{...customer,...otp});assert.equal(r.status,200);
 assert.equal(JSON.parse(r.body).user.emailVerified,true);assert.equal(a.db.stores.emailChallenges.length,0);
 assert.equal((await a.request('/panel',undefined,session(r))).headers.Location,'/odeme');
 assert.equal(a.db.stores.users.length,1);
});
test('missing, expired and exhausted codes cannot activate membership',async()=>{
 for(const mode of ['missing','expired','exhausted']){
  const a=await app(),otp=await begin(a);
  if(mode==='missing')delete otp.code;
  if(mode==='expired')a.db.stores.emailChallenges[0].expiresAt=new Date(0);
  if(mode==='exhausted')for(let i=0;i<5;i++)await a.request('/api/kayit/dogrula',{...customer,...otp,code:'000000'});
  assert.equal((await a.request('/api/kayit/dogrula',{...customer,...otp})).status,422);
  assert.equal(a.db.stores.users.length,0);
 }
});
test('email provider errors leave no pending account or session',async()=>{
 const a=await app();a.setMailDown(true);
 const r=await a.request('/api/kayit',customer);
 assert.equal(r.status,503);assert.equal(a.db.stores.emailChallenges.length,0);
 assert(!r.headers['Set-Cookie']);assert.equal(a.db.stores.users.length,0);
});
test('an existing unpaid member verifies once, accepts terms and sees the checkout',async()=>{
 const a=await app(),h=session(await a.signup(customer));delete a.db.stores.users[0].emailVerifiedAt;
 assert.equal((await a.request('/api/member/odeme-onay',acceptance,h)).status,403);
 assert.equal((await a.request('/odeme?devam=1',undefined,h)).headers.Location,'/odeme');
 assert.equal((await a.request('/api/odeme-token',checkoutBuyer,h)).status,403);
 const codePrompt=await a.request('/api/member/eposta',{},h);assert.equal(codePrompt.status,202);
 const done=await a.request('/api/member/eposta',{finish:true,challenge:JSON.parse(codePrompt.body).challenge,code:a.mailbox.at(-1).code},h);
 assert.equal(done.status,200);assert.equal(JSON.parse(done.body).verified,true);
 assert.equal((await a.request('/api/member/odeme-onay',acceptance,h)).status,200);
 assert.equal((await a.request('/api/odeme-token',checkoutBuyer,h)).status,200);
});
test('corporate invoice uses company title while payment uses the individual buyer, no checkout identity stored',async()=>{
 const a=await app(),h=session(await a.signup(customer));
 await a.request('/api/member/odeme-onay',acceptance,h);
 const company={...checkoutBuyer,invoiceType:'company',companyName:'Örnek Şirket',companyTax:'0123456789',taxOffice:'Örnek'};
 assert.equal((await a.request('/api/odeme-token',{...company,companyTax:''},h)).status,422);
 assert.equal((await a.request('/api/odeme-token',company,h)).status,200);
 assert.equal(a.getInitialization().billingAddress.contactName,company.companyName);
 assert.equal(a.getInitialization().buyer.identityNumber,checkoutBuyer.faturaTc);
 assert.equal(a.db.stores.users[0].fatura.vkn,company.companyTax);
 assert(!JSON.stringify(a.db.stores).includes(checkoutBuyer.faturaTc));
});
test('mobile and desktop requests support both modern and fallback timeout APIs',async()=>{
 const snippets={checkout:fs.readFileSync(__dirname+'/checkout-page.html','utf8').split('<script>')[1].split('</script>')[0],security:fs.readFileSync(__dirname+'/security-center.js','utf8')};
 for(const name of ['checkout','security'])for(const flag of [true,false]){
  const calls=[],nodes={},route=[];
  function element(){return {textContent:'',value:'',disabled:false,append(){},replaceChildren(){},querySelectorAll:()=>[],toggleAttribute(){},addEventListener(ev,fn){this[ev]=fn},elements:{invoiceType:{value:'personal'},namedItem:()=>({})}}}
  const id=k=>nodes[k]??=element();
  const ctx={setTimeout:(fn,ms)=>setTimeout(fn,ms).unref(),AbortSignal:flag?AbortSignal:{},AbortController,URLSearchParams,FormData:class{*[Symbol.iterator](){}},document:{getElementById:id,documentElement:{dataset:{area:'member',view:'v'}},createElement:element},location:{search:'',assign:s=>route.push(s)},window:{addEventListener(){}},fetch:async u=>{calls.push(u);return {ok:true,status:200,json:async()=>({user:{panelAccess:false},paymentPageUrl:'/simulated-checkout',ready:true,enabled:false,sessions:[],events:[],view:'v'})}}};
  vm.runInNewContext(snippets[name],ctx);await new Promise(setImmediate);
  if(name==='checkout')await id('buyer').submit({preventDefault(){}});
  assert.equal(calls.filter(t=>name==='checkout'?t.endsWith('/odeme-token'):t.endsWith('/guvenlik')).length,1);
  assert.equal(id(name==='checkout'?'problem':'notice').textContent,'');
  assert(route.length===1||id('grid').hidden===false);
 }
});
test('demo links open individual items and edits, returns and reset stay inside the browser',async()=>{
 const a=await app(),out=await a.request('/demo?urun=2');assert.equal(out.status,200);
 const home=fs.readFileSync(__dirname+'/karpanel.html','utf8');
 for(let i=1;i<=4;i++)assert(home.includes('href="/demo?urun='+i+'"'));
 const contents=String(out.body);assert.match(contents,/<script nonce=/);assert(!/fetch\(|localStorage|sessionStorage/.test(contents));
 const nodes={};function element(){return {setAttribute(){},removeAttribute(){},focus(){},scrollIntoView(){}}}
 const id=k=>nodes[k]??=element();
 const ctx={window:{matchMedia:()=>({matches:true})},location:{search:'?urun=2'},URLSearchParams,document:{querySelector:()=>id('nav'),querySelectorAll:()=>[],getElementById:id}};
 vm.runInNewContext(contents.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1],ctx);
 assert.match(id('name').textContent,/Metal/);assert.match(id('breakdown').innerHTML,/48,53/);
 const total=id('total').textContent;id('cost').value='820,00';id('cost').oninput();
 assert.match(id('breakdown').innerHTML,/Net zarar/);assert.notEqual(id('total').textContent,total);
 for(const view of ['orders','returns'])id('nav').onclick({target:{closest:()=>({dataset:{view}})}});
 assert.match(id('breakdown').innerHTML,/İade etkisi/);
 id('reset').onclick();assert.equal(id('total').textContent,total);
});

test('registration form opens code step, completes once, then redirects an unpaid account',async()=>{
 const a=await app(),home=fs.readFileSync(__dirname+'/karpanel.html','utf8');
 const code=home.slice(home.indexOf('let kayitIslemSuruyor=false;'),home.indexOf('const POLICY_CONTENT'));
 const nodes={},id=k=>nodes[k]??={classList:{add(){},remove(){}},setAttribute(){},querySelector:()=>id('action'),focus(){},value:''};
 id('kayit-email').value=customer.email;id('kayit-sifre').value=customer.sifre;id('kayit-ad').value=customer.ad;id('kayit-kosul').checked=true;
 id('action').innerHTML='Doğrulama kodu al';
 let signed=0,account,error,headers;
 const ctx={document:{getElementById:id},PROXY:'',showAuthError:e=>error=e,trackTrialStep(){},trackSignup(){signed++},enterMember:user=>account=user,
  fetch:async(url,options)=>{
   const r=await a.request(url,JSON.parse(options.body));
   if(r.headers['Set-Cookie'])headers=session(r);
   return {status:r.status,ok:r.status<300,json:async()=>JSON.parse(r.body)};
  }};
 vm.createContext(ctx);vm.runInContext(code,ctx);
 await ctx.kayitOl();assert.equal(id('signup-check').hidden,false);
 const ref=a.mailbox[0].subject.match(/KH-[A-Z]{8}$/)?.[0];
 assert(ref&&id('mail-search').textContent===ref);
 assert(!id('mail-prompt').textContent.includes('kod gönderdik'));
 assert.equal(signed,0);assert(!headers);
 await ctx.kayitOl(true);assert.match(error,/dakika/);
 id('signup-pin').value=a.mailbox[0].code;await ctx.kayitOl();
 assert.equal(signed,1);assert.equal(account.panelAccess,false);assert.equal(account.emailVerified,true);
 assert.equal((await a.request('/panel',undefined,headers)).headers.Location,'/odeme');
});
test('payment confirmation screen keeps a valid code usable after premature resend',async()=>{
 const page=fs.readFileSync(__dirname+'/member-page.html','utf8');
 const code=page.slice(page.indexOf("let proof=''"),page.indexOf("function trackCheckout()"));
 const a=await app(),h=session(await a.signup(customer));delete a.db.stores.users[0].emailVerifiedAt;
 const nodes={},id=k=>nodes[k]??={querySelector:()=>id('out'),setAttribute(){},removeAttribute(){},scrollIntoView(){},focus(){}};
 const ctx={$:id,form:(name,fn)=>ctx.submit=fn,cleared:false,api:async(path,body)=>{
   const res=await a.request(path,body,h),data=JSON.parse(res.body);if(res.status>=400)throw Error(data.error);return data}};
 vm.runInNewContext(code,ctx);
 await ctx.submit({});const first=a.mailbox.at(-1).code;await id('resend-confirm').onclick();
 assert.match(id('out').textContent,/dakika/);assert.equal(id('confirm-label').hidden,false);
 await ctx.submit({code:first});assert.equal(id('mail-confirm').hidden,true);assert.equal(id('checkout').hidden,false);
 assert.equal((await a.request('/api/member/odeme-onay',acceptance,h)).status,200);
});

test('verification mail is scoped to the recipient and requires provider acknowledgement',async()=>{
 const {sendCode}=require('./verify-email');
 const address='buyer@example.invalid',code='092165';
 let calls=0,subject;
 const ref=await sendCode(address,code,'fixture',async (url,init)=>{
  calls++;
  assert.equal(url,'https://api.resend.com/emails');
  assert.equal(init.method,'POST');
  assert.equal(init.redirect,'error');
  assert.equal(init.headers.Authorization,'Bearer fixture');
  const payload=JSON.parse(init.body);
  assert.deepEqual(payload.to,[address]);
  assert.equal(payload.from,'KomisyonHesap <info@komisyonhesap.com>');
  assert(payload.text.includes(code));assert(!payload.subject.includes(code));
  subject=payload.subject;
  return {ok:true,json:async()=>({id:'simulated'})};
 });
 assert.match(ref,/^KH-[A-Z]{8}$/);
 assert(subject.endsWith(ref));assert(!subject.includes(address));
 assert.equal(calls,1);
 for(const reply of [{ok:false},{ok:true,json:async()=>({})}]){
   await assert.rejects(sendCode(address,code,'fixture',async()=>reply),/mail unavailable/);
 }
 await assert.rejects(sendCode(address,code,'',async()=>{throw Error('should not request')}),/mail unavailable/);
});

test('a refused resend leaves the same verification available without resetting its attempt count',async()=>{
 const {verify}=require('./verify-email');
 const {memory}=require('./test-server.cjs');
 const db=memory();let code;
 const opts={db,email:customer.email,scope:'signup',limited:async()=>false,deliver:async(_,pin)=>{code=pin}};
 const start=await verify(opts);
 const old=db.stores.emailChallenges[0];
 old.sentAt=new Date(Date.now()-61000);old.tries=2;
 const failed=await verify({...opts,deliver:async()=>{throw Error('mail unavailable')}});
 assert.equal(failed.status,503);assert.equal(db.stores.emailChallenges[0].tries,2);
 assert.equal((await verify({...opts,finish:true,body:{challenge:start.challenge,code}})).verified,true);
});
test('a confirmed resend replaces the old challenge and only the new one completes',async()=>{
 const {verify}=require('./verify-email');
 const db=require('./test-server.cjs').memory();let code;
 const opts={db,email:customer.email,scope:'signup',limited:async()=>false,deliver:async(_,pin)=>{code=pin}};
 const old=await verify(opts),previous=code;
 db.stores.emailChallenges[0].sentAt=new Date(Date.now()-61000);
 const updated=await verify(opts);
 assert.equal(updated.status,202);assert.notEqual(updated.challenge,old.challenge);
 assert.equal((await verify({...opts,finish:true,body:{challenge:old.challenge,code:previous}})).status,422);
 assert.equal((await verify({...opts,finish:true,body:{challenge:updated.challenge,code}})).verified,true);
});
