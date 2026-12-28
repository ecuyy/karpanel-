'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {memory,app}=require('./test-server.cjs');
const {createAccessGuard}=require('./access-guard');
const vm=require('node:vm');
function simulated(response){
 const db=memory(),res={headers:{},setHeader(k,v){this.headers[k]=v;},writeHead(k,v){this.status=k;Object.assign(this.headers,v)},end(body){this.body=body;}};
 const called=[];
 const req={method:'POST',headers:{host:'komisyonhesap.com','content-type':'application/json','user-agent':'unit'}};
 const guard=createAccessGuard({getDb:()=>db,siteKey:'public-unit',secret:'unit-test-value',origin:()=>true,read:async()=>({token:'test-token',ignored:'ignored'}),reply:(r,status,body)=>{r.status=status;r.body=body},members:{allow:()=>true},request:async(url,o)=>{called.push({url,body:JSON.parse(o.body)});return Response.json(response);}});
 return {guard,req,res,called,db};
}
test('bot verification can be off without blocking signup or disclosing an integration key',async()=>{
 const a=await app();
 const page=await a.request('/bot-kontrol?next=signup');
 assert.equal(page.headers.Location,'/?kayit=1');
 assert.equal((await a.request('/api/kayit',{ad:'Örnek',email:'signup@example.invalid',sifre:'test-only-777',termsVersion:'2026-12-28'})).status,200);
});
test('a successful Cloudflare check is scoped, expires and never sends login or store details',async()=>{
 const {guard,req,res,called,db}=simulated({success:true,action:'signup',hostname:'komisyonhesap.com'});
 assert(await guard.check(req,res,{pathname:'/api/kayit'}));assert.equal(res.status,428);
 const route={pathname:'/bot-kontrol',query:{next:'signup'}};
 await guard.check({...req,method:'GET'},res,route);
 assert.match(res.body,/cf-turnstile/);assert(!res.body.includes('unit-test-value'));assert(!res.body.includes('<input'));
 await guard.check(req,res,route);
 assert.equal(res.status,200);assert.equal(called.length,1);assert.deepEqual(Object.keys(called[0].body),['secret','response']);
 assert.match(res.headers['Set-Cookie'],/HttpOnly; Secure; SameSite=Strict/);
 req.headers.cookie=res.headers['Set-Cookie'].split(';')[0];
 assert.equal(await guard.check(req,res,{pathname:'/api/kayit'}),false);
 assert.equal(await guard.check(req,res,{pathname:'/api/admin/giris'}),true);
 db.stores.securityConfirmations[0].expiresAt=new Date(0);
 assert.equal(await guard.check(req,res,{pathname:'/api/giris'}),true);
});
test('invalid or mismatched verification does not create a cookie',async()=>{
 for(const data of [{success:false},{success:true,hostname:'example.invalid',action:'login'},{success:true,hostname:'komisyonhesap.com',action:'signup'}]){
  const {guard,req,res}=simulated(data);
  assert(await guard.check(req,res,{pathname:'/bot-kontrol',query:{next:'login'}}));
  assert.equal(res.status,403);assert(!res.headers['Set-Cookie']);
 }
});
// Run the served script against an isolated widget double. Run the actual server-side
// check for both requests, with a mock Siteverify response and an in-memory cookie jar.
async function mobile({width=306,action='login',cookies=true,verified=true,failNetwork=false}={}){
 const state=simulated({success:verified,action,hostname:'komisyonhesap.com'});
 const {guard,req,res}=state;
 const route={pathname:'/bot-kontrol',query:{next:action}};
 await guard.check({...req,method:'GET'},res,route);
 const html=res.body;
 const [,nonce,code]=html.match(/<script nonce="([^"]+)">([\s\S]+?)<\/script>/);
 assert.ok(res.headers['Content-Security-Policy'].includes("'nonce-"+nonce+"'"));
 assert.ok(!html.includes('unit-test-value'));assert.doesNotMatch(html,/__[A-Z_]+__/);
 const timers=new Map(),nav=[],requests=[];
 const nodes={check:{dataset:{}},status:{},advice:{hidden:true},'cf-turnstile':{clientWidth:width,dataset:{sitekey:'public-unit'}}};
 let n=0,settings,loader;
 const ctx={
  document:{currentScript:{nonce},getElementById:id=>nodes[id],createElement:()=>({}),head:{appendChild:el=>{loader=el}}},
  location:{replace:url=>nav.push(url)},addEventListener(){},AbortController,
  setTimeout(fn,delay){timers.set(++n,{fn,delay});return n},clearTimeout(id){timers.delete(id)},
  turnstile:{render(el,options){assert.equal(el,nodes['cf-turnstile']);settings=options}},
  async fetch(url,opts){
   requests.push(url);
   assert.equal(opts.credentials,'same-origin');
   if(failNetwork)throw Error('offline');
   const method=opts.method||'GET';
   if(method==='POST')assert.deepEqual(Object.keys(JSON.parse(opts.body)),['token']);
   const query=Object.fromEntries(new URL(url,'https://komisyonhesap.com').searchParams);
   await guard.check({...req,method},res,{...route,query});
   if(cookies&&method==='POST'&&res.headers['Set-Cookie'])req.headers.cookie=res.headers['Set-Cookie'].split(';')[0];
   return Response.json(res.body,{status:res.status});
  }
 };
 ctx.window=ctx;
 vm.runInNewContext(code,ctx);
 assert.equal(loader.nonce,nonce);
 assert.match(loader.src,/^https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js\?render=explicit&onload=khCheckReady$/);
 return {nodes,nav,loader,requests,ctx,timers,state,ready(){ctx.khCheckReady();return settings},
  tick(delay){const found=[...timers].find(([,v])=>v.delay===delay);assert.ok(found);timers.delete(found[0]);found[1].fn()},
  timeout(){this.tick(20000)}};
}
test('a slow mobile connection offers help and can still verify within the time limit',async()=>{
 const b=await mobile();
 const settings=b.ready();
 settings['error-callback']('200500');
 b.tick(9000);
 assert.equal(b.nodes.advice.hidden,false);assert.equal(b.nav.length,0);
 await settings.callback('test-token');
 assert.deepEqual(b.nav,['/?panel=api']);assert.equal(b.nodes.advice.hidden,true);
 assert.equal(b.timers.size,0);
});
test('narrow screens use compact verification and successful checks preserve the intended form',async()=>{
 for(const [width,action,target] of [[268,'login','/?panel=api'],[299,'signup','/?kayit=1'],[300,'login','/?panel=api'],[370,'admin','/admin']]){
  const b=await mobile({width,action});
  const settings=b.ready();
  assert.equal(settings.size,width<300?'compact':'flexible');assert.equal(settings.action,action);
  settings['before-interactive-callback']();assert.match(b.nodes.status.textContent,/kutucuğa/);
  settings['after-interactive-callback']();
  await Promise.all([settings.callback('test-token'),settings.callback('test-token')]);
  assert.deepEqual(b.nav,[target]);assert.equal(b.timers.size,0);
  assert.equal(b.state.called.length,1);
  assert.deepEqual(b.requests,['/bot-kontrol?next='+action,'/bot-kontrol?next='+action+'&confirm=1']);
 }
});
test('blocked script, missing frame, unsupported browser and expired checks show help without submitting',async()=>{
 for(const type of ['load-error','load-timeout','frame-timeout','unsupported-callback','error-callback','expired-callback','timeout-callback']){
  const b=await mobile();
  if(type==='load-error')b.loader.onerror();
  else if(type==='load-timeout')b.timeout();
  else{
   const settings=b.ready();
   if(type==='frame-timeout')b.timeout();else settings[type]();
   await settings.callback('late');
  }
  assert.equal(b.nodes.check.dataset.state,'error');assert.equal(b.nodes.advice.hidden,false);
  assert.ok(b.nodes.advice.textContent.length);assert.equal(b.requests.length,0);
  assert.deepEqual(b.nav,[]);assert.equal(b.timers.size,0);
 }
});
test('cookie denial, network failure and rejected verification cannot loop back into the form',async()=>{
 for(const options of [{cookies:false},{failNetwork:true},{verified:false}]){
  const b=await mobile(options);
  await b.ready().callback('test-token');
  assert.equal(b.nodes.check.dataset.state,'error');assert.equal(b.nodes.advice.hidden,false);
  assert.deepEqual(b.nav,[]);assert.equal(b.timers.size,0);
  if(options.cookies===false)assert.match(b.nodes.advice.textContent,/çerez/);
  else assert.equal(b.state.db.stores.securityConfirmations?.length||0,0);
 }
});
test('the confirmation endpoint reads only a scoped cookie and never grants access on its own',async()=>{
 const {guard,req,res,called}=simulated({success:true,action:'login',hostname:'komisyonhesap.com'});
 const check=async next=>{
  await guard.check({...req,method:'GET'},res,{pathname:'/bot-kontrol',query:{next,confirm:'1'}});
  return res.body;
 };
 assert.deepEqual(await check('login'),{confirmed:false});assert.equal(called.length,0);
 assert.equal(res.headers['Set-Cookie'],undefined);
 await guard.check(req,res,{pathname:'/bot-kontrol',query:{next:'login'}});
 req.headers.cookie=res.headers['Set-Cookie'].split(';')[0];
 assert.deepEqual(await check('login'),{confirmed:true});assert.deepEqual(await check('admin'),{confirmed:false});
});
test('the authenticated panel accepts only local scripts and authorized CSS bootstrap',async()=>{
 const a=await app(undefined,async target=>{
  if(target.endsWith('/memberBridge'))return new Response('{}',{headers:{'set-cookie':'kh_customer_session=test; Secure; HttpOnly'}});
  return new Response('<html><head><script>window.__FLOOT_CSS_ORDER__=["/_assets/example.css"];</script><script defer src="https://floot.com/t.js"></script></head><body></body></html>',{headers:{'Content-Type':'text/html'}});
 });
 const reg=await a.request('/api/kayit',{ad:'Kontrol',email:'browser@example.invalid',sifre:'test-only-777',termsVersion:'2026-12-28'});
 Object.assign(a.db.stores.users[0],{premium:true,uyelikBitis:new Date(Date.now()+86400000)});
 const r=await a.request('/panel',undefined,{cookie:reg.headers['Set-Cookie'].split(';')[0]});
 assert.equal(r.status,200);assert.match(r.body,/confirm-operation.js/);assert(!r.body.includes('floot.com/t.js'));
 assert.match(r.headers['Content-Security-Policy'],/script-src 'self' 'sha256-/);
 assert.doesNotMatch(r.headers['Content-Security-Policy'],/unsafe-inline/);
 assert.equal(r.headers['X-Frame-Options'],'DENY');
});
