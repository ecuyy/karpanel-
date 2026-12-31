'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {app,checkoutBuyer}=require('./test-server.cjs');

const cookieOf=r=>({cookie:r.headers['Set-Cookie'].split(';')[0],host:'komisyonhesap.com',origin:'https://komisyonhesap.com','content-type':'application/json'});
const member={ad:'Checkout Fixture',email:'checkout-owner@example.invalid',sifre:'fixture-only-password',termsVersion:'2026-12-28'};
const json=r=>JSON.parse(r.body);
const measurement='/api/member/satin-alma-olcumu';
async function openCheckout(){
 const a=await app();
 const h=cookieOf(await a.signup(member));
 assert.equal((await a.request('/api/member/odeme-onay',{version:member.termsVersion},h)).status,200);
 assert.equal((await a.request('/api/odeme-token',checkoutBuyer,h)).status,200);
 return {a,h};
}
async function assertUnpaid(a,h){
 const session=json(await a.request('/api/member/oturum',undefined,h));
 assert.equal(session.user.panelAccess,false);
 assert.equal((await a.request('/panel?ekran=baglanti',undefined,h)).headers.Location,'/odeme');
 assert.equal((await a.request('/_api/connection',undefined,h)).status,403);
 assert.equal(json(await a.request(measurement,undefined,h)).purchase,null);
 assert.equal((a.db.stores.paymentReceipts||[]).length,0);
}
const callback=a=>a.request('/api/odeme-callback','token=test-checkout-token');
const poll=(a,h)=>a.request('/api/member/odeme-durum',{},h);
const makeDue=a=>a.db.stores.pendingPayments[0].nextCheckAt=new Date(Date.now()-1000);

test('pending or absent fraud approval never grants access, and persists a review before a second checkout',async()=>{
 for(const fraudStatus of [0,'0',undefined,null]){
  const {a,h}=await openCheckout();
  a.setPayment({fraudStatus});
  const r=await callback(a);
  assert.equal(r.status,303);assert.equal(r.headers.Location,'/odeme?durum=inceleme');
  await assertUnpaid(a,h);
  assert.equal(json(await a.request('/api/member/oturum',undefined,h)).review,true);
  assert.equal((await a.request('/api/odeme-token',checkoutBuyer,h)).status,409);
  assert.equal((await a.request('/odeme?devam=1',undefined,h)).headers.Location,'/odeme?durum=inceleme');
 }
});

test('pending checkout rechecks the same provider payment, rejects mismatches, then grants exactly once after risk approval',async()=>{
 const {a,h}=await openCheckout();
 a.setPayment({fraudStatus:0});
 assert.equal((await callback(a)).headers.Location,'/odeme?durum=inceleme');
 await assertUnpaid(a,h);
 assert.equal(json(await poll(a,h)).status,'review');
 assert.equal(a.providerLookups.length,1);
 a.setPayment({fraudStatus:1,paymentId:'different-provider-payment'});
 makeDue(a);
 assert.equal(json(await poll(a,h)).status,'review');
 await assertUnpaid(a,h);
 const lookup=a.providerLookups.at(-1);
 assert.equal(lookup.type,'payment');assert.equal(lookup.paymentId,'p-1');
 assert.equal(lookup.conversationId,a.getInitialization().conversationId);
 a.setPayment({paymentId:'p-1',fraudStatus:1});
 makeDue(a);
 assert.equal(json(await poll(a,h)).status,'approved');
 const record=a.db.stores.paymentReceipts[0];
 assert.equal(record.memberId,String(a.db.stores.users[0]._id));
 assert.equal(record.email,member.email);assert.equal(record.fraudStatus,1);
 assert.equal(json(await a.request('/api/member/oturum',undefined,h)).user.panelAccess,true);
 assert.equal((await a.request('/odeme',undefined,h)).headers.Location,'/panel?ekran=baglanti');
 assert.equal((await callback(a)).headers.Location,'/?odeme=basarili');
 assert.equal(a.db.stores.paymentReceipts.length,1);
 assert.equal(a.db.stores.users[0].uyelikBitis,record.expiresAt);
 assert.match(json(await a.request(measurement,undefined,h)).purchase.transactionId,/^kh_[a-f0-9]{32}$/);
 assert.equal((await a.request('/api/odeme-token',checkoutBuyer,h)).status,409);
});

test('provider fraud rejection and explicit payment failure never give premium or conversion credit',async()=>{
 for(const result of [{fraudStatus:-1},{fraudStatus:'-1'},{paymentStatus:'FAILURE'}]){
  const {a,h}=await openCheckout();a.setPayment(result);
  const r=await callback(a);
  assert.equal(r.status,303);assert.equal(r.headers.Location,'/odeme?durum=basarisiz');
  await assertUnpaid(a,h);
  assert.equal((await callback(a)).headers.Location,'/odeme?durum=basarisiz');
  assert.equal(a.providerLookups.length,1);
 }
});

test('a mismatched basket, currency, amount, conversation or token cannot authorize a paid panel',async()=>{
 for(const result of [{basketId:'other-checkout'},{currency:'USD'},{price:'1499.00'},{paidPrice:'1.00'},{conversationId:'unrelated-attempt'},{token:'not-the-requested-token'}]){
  const {a,h}=await openCheckout();a.setPayment(result);
  const r=await callback(a);
  assert.equal(r.status,303);
  assert.notEqual(r.headers.Location,'/?odeme=basarili');
  await assertUnpaid(a,h);
 }
});
