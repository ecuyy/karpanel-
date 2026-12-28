'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {memory,app}=require('./test-server.cjs');
const {createAccessGuard}=require('./access-guard');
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
