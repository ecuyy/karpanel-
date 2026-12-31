'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {Readable}=require('node:stream');
const {memory}=require('./test-server.cjs');
const {createNative}=require('./native/router');
const {sameOrigin}=require('./customer-panel');
require('./native/trendyol.test.cjs');
require('./native/reconcile.test.cjs');

function fixture(){
 const db=memory(),jobs=[],history=[];
 const alice={_id:'1'.repeat(24),premium:true,uyelikBitis:'2099-01-01'};
 const bob={...alice,_id:'2'.repeat(24)};
 db.stores.users=[alice,bob];
 const client={
  validate:async ({sellerId})=>history.push('validate:'+sellerId),
  async collect({sellerId,secret},{progress}){
   await progress('Siparişler ve iadeler');
   history.push('orders:'+sellerId);
   assert.equal(secret,'private-value');
   return {packages:[{oid:sellerId+'-01',pid:'234',date:'2026-12-29T01:49',status:'Picking',
    lines:[{sku:'sku',name:'Ürün',s:42672,gross:42672,vat:20,q:1,active:true}]}],
    entries:[],products:[{sku:'sku',name:'Ürün'}],invoices:[],failed:[]};
  }
 };
 const router=createNative({master:randomBytes(32).toString('hex'),getDb:()=>db,client,queue:f=>jobs.push(f),enabled:true,
  protection:{async consume(req){return req.headers['x-kh-confirm']==='valid';},async audit(){}},
  members:{member:async req=>req.user,viewId:()=>'a'.repeat(32),allow:()=>true},sameOrigin,
  bodyBytes:async req=>Buffer.from(req.body)});
 async function request(path,body,user=alice,extra={}){
  const req=Readable.from([]);req.user=user;req.method=body?'POST':'GET';req.body=JSON.stringify(body);
  req.headers={origin:'https://komisyonhesap.com','content-type':'application/json','x-kh-view':'a'.repeat(32),'x-kh-confirm':'valid',...extra};
  const res={writeHead(status,headers){this.status=status;this.headers=headers;},end(bytes){const raw=bytes?.toString();this.data=raw&&this.headers['Content-Type']?.includes('json')?JSON.parse(raw):raw;}};
  assert.equal(await router(req,res,path.startsWith('/')?path:'/api/satici/'+path),true);
  return res;
 }
 const creds={action:'save',sellerId:'45',key:'sample-value',secret:'private-value'};
 const save=async(user=alice,sellerId='45')=>{assert.equal((await request('connection',{...creds,sellerId},user)).status,200);};
 return {request,save,creds,db,history,jobs,client,alice,bob};
}
test('no read, date change or page reload starts a job, even after an error',async()=>{
 const {request,save,db,jobs,client,history}=fixture();
 assert.equal((await request('panel')).data.connected,false);
 await save();
 assert.equal(jobs.length,1);
 assert.equal((await request('status')).data.status,'running');
 await request('sync',{});assert.equal(jobs.length,1);
 await jobs.shift()();
 const before=JSON.stringify(db.stores.khSellerLinks);
 assert(!before.includes('private-value')&&!before.includes('sample-value'));
 for(let i=0;i<4;i++){
  const report=(await request('panel')).data;
  assert.equal(report.orders.length,1);assert.equal(report.orders[0].sale,42672);assert.equal(report.orders[0].profit,null);
  assert(!JSON.stringify(report).includes('sealed'));
 }
 assert.deepEqual(history,['validate:45','orders:45']);
 await save();assert.equal(jobs.length,0);
 assert.equal((await request('sync',{})).status,200);
 assert.equal(jobs.length,1);
 client.collect=async()=>{throw Error('private-value');};
 await jobs.shift()();
 const held=(await request('panel')).data;
 assert.equal(held.status,'error');assert.equal(held.orders[0].sale,42672);assert(!held.error.includes('private-value'));assert.equal(jobs.length,0);
});
test('each paid member has a separate connection, package and price at the same barcode',async()=>{
 const {request,save,bob,jobs}=fixture();
 await save();await jobs.shift()();
 assert.equal((await request('panel',undefined,bob)).data.orders.length,0);
 await save(bob,'46');await jobs.shift()();
 assert.equal((await request('cost',{sku:'sku',unit:19000,since:'2026-12-29',vat:20})).status,200);
 const a=(await request('panel')).data,b=(await request('panel',undefined,bob)).data;
 assert.equal(a.orders[0].cost,19000);assert.equal(b.orders[0].cost,null);
 assert.equal(b.orders[0].oid,'46-01');assert.equal(a.orders[0].oid,'45-01');
 assert.equal((await request('sync',{sellerId:'46'})).status,400);
});
test('membership, session, origin, and single-use connection check gate the native path',async()=>{
 const {request,creds,history}=fixture();
 assert.equal((await request('/satici-paneli',undefined,null)).headers.Location,'/?panel=api');
 assert.equal((await request('panel',undefined,{premium:false})).status,403);
 assert.equal((await request('panel',undefined,undefined,{'x-kh-view':'old'})).status,409);
 assert.equal((await request('connection',creds,undefined,{origin:'https://invalid.test'})).status,403);
 assert.equal((await request('connection',creds,undefined,{'x-kh-confirm':''})).status,403);
 assert.equal((await request('connection',{...creds,sellerId:'wrong'})).status,400);
 const page=await request('/satici-paneli');
 assert.equal(page.status,200);assert.match(page.data,/data-view="a{32}"/);
 assert(!page.data.includes('floot.app'));
 assert.deepEqual(history,[]);
});
test('cancelled connections, revoked memberships and simultaneous updates cannot publish stale results',async()=>{
 const {request,save,jobs,alice,history}=fixture();
 await save();await request('connection',{action:'disconnect'});await jobs.shift()();
 assert.equal((await request('panel')).data.connected,false);
 await save();alice.premium=false;await jobs.shift()();
 assert.deepEqual(history,['validate:45','validate:45']);
 alice.premium=true;
 await Promise.all([request('sync',{}),request('sync',{})]);assert.equal(jobs.length,1);
 await jobs.shift()();assert.equal((await request('panel')).data.status,'ready');
});
test('budget guard stops imports before contacting the API',async()=>{
 const {request,db,creds,history}=fixture();
 db.stores.khSellerUsage=[{_id:new Date().toISOString().slice(0,7),bytes:512*1024*1024}];
 assert.equal((await request('connection',creds)).status,429);assert.deepEqual(history,[]);
});
test('new paid members use the full private customer panel; existing native connections keep their dashboard',async t=>{
 const prior=process.env.KH_SELLER_DATA_KEY,first=process.env.KH_SELLER_PANEL_FROM;
 process.env.KH_SELLER_DATA_KEY=randomBytes(32).toString('hex');
 process.env.KH_SELLER_PANEL_FROM='2026-12-29T09:51:00Z';
 t.after(()=>{
  if(prior===undefined)delete process.env.KH_SELLER_DATA_KEY;else process.env.KH_SELLER_DATA_KEY=prior;
  if(first===undefined)delete process.env.KH_SELLER_PANEL_FROM;else process.env.KH_SELLER_PANEL_FROM=first;
 });
 const {app,checkoutBuyer}=require('./test-server.cjs');
 const {UPSTREAM}=require('./customer-panel');
 let bridgeCalls=0,panelCalls=0;
 const a=await app(undefined,async(url,init)=>{
  if(url===UPSTREAM+'/_api/memberBridge'){
   const exchange=await a.request('/api/customer-panel/exchange',init.body,{'content-type':'application/json'});
   assert.equal(exchange.status,200);
   assert.equal(JSON.parse(exchange.body).active,true);
   assert(!exchange.body.includes('seller@test.invalid'));
   bridgeCalls++;
   return new Response('{}',{headers:{'set-cookie':'kh_customer_session=test-native-compat; HttpOnly; Secure'}});
  }
  assert.equal(init.headers.Cookie,'kh_customer_session=test-native-compat');
  assert.equal(url,UPSTREAM+'/panel');
  panelCalls++;
  return new Response('<main>Full private customer panel</main>',{headers:{'content-type':'text/html'}});
 });
 const registration=await a.signup({ad:'Seller Testing',email:'seller@test.invalid',sifre:'sample-password',termsVersion:'2026-12-28'});
 const h={cookie:registration.headers['Set-Cookie'].split(';')[0],origin:'https://komisyonhesap.com',host:'komisyonhesap.com','content-type':'application/json'};
 assert.equal((await a.request('/satici-paneli',undefined,h)).headers.Location,'/odeme');
 assert.equal((await a.request('/panel?ekran=baglanti',undefined,h)).headers.Location,'/odeme');
 assert.equal((await a.request('/api/satici/panel',undefined,h)).status,403);
 assert.equal(bridgeCalls,0);
 const member=a.db.stores.users[0];
 await a.request('/api/member/odeme-onay',{version:'2026-12-28'},h);
 await a.request('/api/odeme-token',checkoutBuyer,h);
 const callback=await a.request('/api/odeme-callback','token=test-checkout-token');
 assert.equal(callback.status,303);assert.equal(callback.headers.Location,'/?odeme=basarili');
 assert.equal(JSON.parse((await a.request('/api/member/oturum',undefined,h)).body).user.panelAccess,true);
 for(const path of ['/panel','/panel?ekran=baglanti']){
  const panel=await a.request(path,undefined,h);
  assert.equal(panel.status,200);assert.match(panel.body,/Full private customer panel/);
  assert.match(panel.headers['Content-Security-Policy'],/connect-src 'self'/);
  assert.match(panel.headers['Cache-Control'],/no-store/);
 }
 assert.equal(bridgeCalls,1);assert.equal(panelCalls,2);
 // Existing native data stays on its own panel. No credentials are copied or
 // bridge calls made when the legacy connection already exists.
 const native=await a.request('/satici-paneli',undefined,h);
 assert.equal(native.status,200);
 const view=String(native.body).match(/data-view="([a-f0-9]{32})"/)[1];
 const headers={...h,'x-kh-view':view};
 const initial=await a.request('/api/satici/panel',undefined,headers);
 assert.equal(JSON.parse(initial.body).connected,false);
 assert.equal(JSON.parse(initial.body).available,true);
 assert.equal((await a.request('/api/satici/sync',{},headers)).status,409);
 assert.equal((await a.request('/native-panel.css',undefined,h)).status,200);
 assert.equal((await a.request('/native-panel.js',undefined,h)).status,200);
 member.kayitTarihi=new Date(0);
 await a.db.collection('khSellerLinks').insertOne({_id:String(member._id)});
 assert.equal((await a.request('/panel',undefined,h)).headers.Location,'/satici-paneli');
 assert.equal((await a.request('/panel?ekran=baglanti',undefined,h)).headers.Location,'/satici-paneli#baglanti');
 assert.equal(bridgeCalls,1);assert.equal(panelCalls,2);
});
