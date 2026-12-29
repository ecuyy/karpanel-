'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const {app}=require('./test-server.cjs');
const src=fs.readFileSync(__dirname+'/member-session.js','utf8');
const user=(n=1)=>({email:'qa'+n+'@example.invalid',ad:'Test User '+n,sifre:'temporary-password-84',termsVersion:'2026-12-28'});
const site={origin:'https://komisyonhesap.com',host:'komisyonhesap.com','content-type':'application/json'};
const headers=r=>({...site,cookie:r.headers['Set-Cookie'].split(';')[0]});
const state=async(api,h)=>JSON.parse((await api.request('/api/member/durum',undefined,h)).body);
test('fresh guest, remember choice, expiry, repeat exit and signed-out return',async()=>{
 const api=await app();
 assert.deepEqual(await state(api,{}),{active:false});
 const signup=await api.signup(user());
 assert.doesNotMatch(signup.headers['Set-Cookie'],/Max-Age|Expires/);
 const h=headers(signup),s=await state(api,h);
 assert.equal(s.active,true);assert.equal(s.panelAccess,false);
 assert.match(s.view,/^[a-f0-9]{32}$/);assert(!JSON.stringify(s).includes('Test User'));
 assert.equal(s.email,undefined);assert.equal(s.fatura,undefined);
 assert.equal((await api.request('/api/member/cikis')).status,405);
 assert.equal((await api.request('/api/member/cikis',{}, {...h,origin:'https://other.invalid'})).status,403);
 assert.equal((await state(api,h)).view,s.view);
 const r=await api.request('/api/giris',{...user(),remember:true},h),last=headers(r);
 assert.match(r.headers['Set-Cookie'],/Max-Age=2592000/);
 assert.equal((await state(api,h)).active,false);
 assert.notEqual((await state(api,last)).view,s.view);
 api.db.stores.memberSessions[0].expiresAt=new Date(0);
 for(const h of [last,last,{}]){
  const exit=await api.request('/api/member/cikis',{},h);
  assert.equal(exit.status,200);assert.equal(JSON.parse(exit.body).ok,true);
  assert.match(exit.headers['Set-Cookie'],/^__Host-kh_member=;.*Max-Age=0; Expires=/);
  assert.equal((await state(api,h)).active,false);
 }
});
test('a previous tab cannot view, edit or log out a new account after switching customers',async()=>{
 const api=await app();
 const old=headers(await api.signup(user(1)));
 const oldView=(await state(api,old)).view;
 const next=headers(await api.signup(user(2),old));
 const stale={...next,'x-kh-view':oldView};
 for(const [url,data] of [['/api/member/oturum'],['/api/fatura/kaydet',{fatura:{ad:'Wrong'}}],['/_api/connection',{action:'save'}],['/api/member/cikis',{}],['/api/odeme-token',{}]]){
  const r=await api.request(url,data,stale);assert.equal(r.status,409);assert.equal(r.headers['X-KH-Session'],'changed');
 }
 assert.equal((await state(api,next)).active,true);assert.equal((await state(api,old)).active,false);
 assert(!api.db.stores.users[1].fatura?.ad);
 const ok={...next,'x-kh-view':(await state(api,next)).view};
 assert.equal((await api.request('/api/fatura/kaydet',{fatura:{ad:'Correct'}},ok)).status,200);
 assert.equal(api.db.stores.users[1].fatura.ad,'Correct');
});
test('session guard runs on all private pages, revokes the internal session and blocks late panel replies',async()=>{
 let finish,started,ends=0;const loading=new Promise(r=>started=r);
 const api=await app(undefined,async(url,init)=>{
  if(url.endsWith('/memberBridge'))return new Response('{}',{headers:{'Set-Cookie':'kh_customer_session=fake-upstream; HttpOnly; Secure'}});
  if(url.endsWith('/auth/logout')){ends++;assert.equal(init.headers.Cookie,'kh_customer_session=fake-upstream');return new Response('{}')}
  if(url.endsWith('/panel'))return new Response('<html><head></head><body>Panel</body></html>',{headers:{'content-type':'text/html'}});
  if(url.endsWith('/connection')){started();return new Promise(resolve=>finish=()=>resolve(Response.json({sellerId:'private-data'})))}
  throw Error('unexpected');
 });
 const h=headers(await api.signup(user()));
 const {view}=await state(api,h);
 const script=await api.request('/member-session.js');
 assert.equal(script.status,200);assert.match(script.headers['Content-Type'],/javascript/);new vm.Script(String(script.body));
 const icon=await api.request('/assets/panel-icon-v1.svg');
 assert.equal(icon.status,200);assert.equal(icon.headers['Content-Type'],'image/svg+xml');
 assert.match(String(icon.body),/<title>KomisyonHesap<\/title>/);
 assert.doesNotMatch(String(icon.body),/<script|<image|href=/);
 await api.request('/api/member/odeme-onay',{version:user().termsVersion},h);
 for(const path of ['/uyelik','/odeme','/odeme?devam=1','/panel','/panel?ekran=raporlar']){
  if(path.startsWith('/panel'))Object.assign(api.db.stores.users[0],{premium:true,uyelikBitis:new Date(Date.now()+86400000)});
  const r=await api.request(path,undefined,h);assert.equal(r.status,200);assert.match(r.headers['Cache-Control'],/no-store/);
  assert(String(r.body).includes('data-view="'+view+'"'));assert(String(r.body).includes('/member-session.js'));
  assert.match(String(r.body),/<link rel="icon"[^>]+href="\/assets\/panel-icon-v1.svg">/);
  assert(!String(r.body).includes(h.cookie));assert(!String(r.body).includes('fake-upstream'));
 }
 const slow=api.request('/_api/connection',undefined,h);await loading;
 await api.request('/api/member/cikis',{},h);finish();
 const result=await slow;assert.equal(result.status,401);assert.doesNotMatch(String(result.body),/private-data/);
 assert.equal(ends,1);assert.equal(api.db.stores.panelExchangeCodes.length,0);
 assert.equal((await api.request('/panel',undefined,h)).headers.Location,'/?panel=api');
});
function browser({area='billing',failing=false,blocked=false}={}){
 const listeners={},attributes=new Map(),events=[],broadcasts=[],requests=[],identity={textContent:'A'},input={type:'password',value:'demo'};
 const on=(name,fn)=>(listeners[name]??=[]).push(fn);
 const emit=(name,detail={})=>Promise.all((listeners[name]||[]).map(fn=>fn(detail)));
 const storage=new Map([['kp_user','old'],['kp_users','old'],['kp_inapp','old'],['khAdminSayfa','other']]);
 const ctx={document:{currentScript:{dataset:area?{private:area,view:'old'}:{}},hidden:false,head:{appendChild(){}},body:{inert:false},createElement:()=>({}),getElementById:()=>null,addEventListener:on,
   documentElement:{setAttribute:(k,v)=>attributes.set(k,v),hasAttribute:k=>attributes.has(k),removeAttribute:k=>attributes.delete(k)},
   querySelectorAll:q=>q.includes('#identity')?[identity]:[input]},
  Headers,Request,Response,URL,AbortSignal,DOMException,CustomEvent,location:{origin:site.origin,href:site.origin+'/uyelik',pathname:'/uyelik',replace:x=>events.push(x),reload:()=>events.push('reload')},
  setInterval(){},setTimeout(){},alert:()=>events.push('alert'),addEventListener:on,dispatchEvent:e=>emit(e.type,e),
  fetch:async(url,init)=>{requests.push([url,init]);if(failing&&url.endsWith('/cikis'))throw Error('offline');return Response.json(url.endsWith('/durum')?ctx.current:{ok:true})},
  current:{active:true,panelAccess:true,view:'old'},
  BroadcastChannel:class{addEventListener(_,fn){ctx.message=fn}postMessage(v){broadcasts.push(v)}},
  localStorage:{removeItem:k=>{if(blocked)throw Error();storage.delete(k)},setItem:(k,v)=>{if(blocked)throw Error();storage.set(k,v)}}
 };
 ctx.sessionStorage=ctx.localStorage;ctx.window=ctx;
 vm.runInNewContext(src,ctx);
 return {ctx,emit,identity,input,events,broadcasts,storage,attributes,requests}
}
test('mobile browsers without AbortSignal.timeout still read the guest state after verification',async()=>{
 const b=browser({area:''});
 b.ctx.AbortSignal={};b.ctx.AbortController=AbortController;
 b.ctx.current={active:false};
 let observed;
 b.ctx.addEventListener('kh-status',event=>{observed=event.detail});
 await b.ctx.KHMember.check();
 const status=b.requests.find(([url])=>url==='/api/member/durum');
 assert.ok(status);assert.equal(status[1].signal.aborted,false);
 assert.equal(observed?.active,false);assert.equal(observed?.unavailable,undefined);
});
test('logout clears obsolete local identity, billing fields and credentials and works without web storage',async()=>{
 for(const blocked of [true,false]){
  const b=browser({blocked});await Promise.all([b.ctx.KHMember.logout(),b.ctx.KHMember.logout()]);
  assert.equal(b.requests.length,1);assert.equal(b.requests[0][1].headers['X-KH-View'],'old');
  assert.equal(b.identity.textContent,'');assert.equal(b.input.value,'');assert.deepEqual(b.events,['/']);
  assert.deepEqual(b.broadcasts,['kh-exit']);assert(b.ctx.document.body.inert);
  if(!blocked)assert.deepEqual([...b.storage.keys()].sort(),['kh-exit','khAdminSayfa']);
 }
});
test('private pages are hidden on back/forward cache, rechecked on focus and cleared on events from other tabs',async()=>{
 const a=browser();await a.emit('pagehide');assert(a.ctx.document.body.inert);assert.equal(a.identity.textContent,'');
 await a.emit('pageshow',{persisted:true});assert.deepEqual(a.events,['reload']);
 for(const trigger of ['storage','broadcast','focus','switch']){
  const b=browser({area:'panel'});
  if(trigger==='storage')await b.emit('storage',{key:'kh-exit'});
  if(trigger==='broadcast')b.ctx.message({data:'kh-exit'});
  if(trigger==='focus'){b.ctx.current={active:false};await b.emit('focus')}
  if(trigger==='switch'){b.ctx.current.view='another';await b.emit('focus')}
  assert.equal(b.identity.textContent,'');assert(b.ctx.document.body.inert);
  assert.deepEqual(b.events,[trigger==='switch'?'/panel':'/']);
 }
});
test('network failure never reports a successful sign-out; a locked tab reopens only for the same valid session',async()=>{
 const b=browser({failing:true});await b.ctx.KHMember.logout();
 assert.deepEqual(b.events,['alert']);assert.equal(b.broadcasts.length,0);
 const c=browser();c.ctx.document.hidden=true;await c.emit('visibilitychange');assert(c.ctx.document.body.inert);
 c.ctx.document.hidden=false;await c.emit('visibilitychange');await new Promise(setImmediate);assert(!c.ctx.document.body.inert);
 const r=await c.ctx.fetch('/_api/panel',{method:'POST',headers:{'Content-Type':'application/json'}});
 assert.equal(r.status,200);assert.equal(c.requests.at(-1)[1].headers.get('X-KH-View'),'old');
 await c.ctx.fetch('https://thirdparty.invalid/example');assert.equal(c.requests.at(-1)[1],undefined);
});
test('restoring a public entry point reopens only the requested guest form once and never redirects a signed-in visitor',async()=>{
 const html=fs.readFileSync(__dirname+'/karpanel.html','utf8');
 const snippet=html.slice(html.indexOf('const publicActions='),html.indexOf("document.addEventListener('keydown',e=>{if(e.key==='Escape'){closePolicy()"));
 assert(!snippet.includes('</script>'));
 for(const [search,mode] of [['?panel=api','giris'],['?kayit=1','kayit'],['',null]]){
  const b=browser({area:''}),ctx=b.ctx,opened=[];
  ctx.document.getElementById=()=>({style:{}});
  ctx.document.querySelectorAll=()=>[];
  Object.assign(ctx,{currentUser:null,openAuth:m=>opened.push(m),closeAuth(){},showAuthError(){},URLSearchParams});
  Object.assign(ctx.location,{pathname:'/',search,hash:''});
  ctx.current={active:false};
  vm.runInContext(snippet,ctx);
  await ctx.KHMember.check();
  assert.deepEqual(opened,mode?[mode]:[]);
  await b.emit('pagehide');await b.emit('pageshow',{persisted:true});await new Promise(setImmediate);
  await ctx.KHMember.check();
  assert.deepEqual(opened,mode?[mode,mode]:[]);
  await b.emit('pagehide');ctx.current={active:true,panelAccess:true};
  await b.emit('pageshow',{persisted:true});await new Promise(setImmediate);
  assert.deepEqual(b.events,[]);assert.equal(opened.length,mode?2:0);
 }
});

test('new device alerts live under membership security only, other alerts stay visible',async()=>{
 for(const [area,path] of [['panel','/panel'],['billing','/odeme'],['billing','/uyelik']]){
  const {ctx}=browser({area});
  ctx.location.pathname=path;
  ctx.current.panelAccess=path!=='/odeme';
  let current=null;
  const security={href:'/hesap-guvenligi?ekran=siparisler',after:node=>{current=node;node.inline=true}};
  ctx.document.getElementById=id=>id==='security-link'?security:current;
  ctx.document.body.appendChild=node=>{current=node};
  ctx.document.createElement=()=>({dataset:{},style:{},setAttribute(){},addEventListener(){},append(...nodes){this.nodes=nodes},remove(){current=null}});
  ctx.current.notice={id:'d1',kind:'newDevice',message:'Cihaz bildirimi'};
  await ctx.KHMember.check();
  if(path==='/uyelik'){
   assert.equal(current.inline,true);
   assert.equal(current.nodes[0].href,security.href);
   assert.doesNotMatch(current.style.cssText,/position:fixed/);
   current.nodes[1].onclick();
   await ctx.KHMember.check();
  }
  assert.equal(current,null);
  ctx.current.notice={id:'e2',kind:'blocked',message:'İşlem engellendi'};
  await ctx.KHMember.check();
  assert.match(current.style.cssText,/position:fixed/);
  ctx.current.notice=null;
  await ctx.KHMember.check();
  assert.equal(current,null);
 }
});
