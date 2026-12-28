'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {app}=require('./test-server.cjs');
const {publicMember}=require('./member-security');
const until=new Date(Date.now()+3600000);
test('summary has real expiry dates and never grants access from trial or browser data',()=>{
 const legacy=new Date(Date.now()-3600000);
 assert.equal(+publicMember({premium:true,odemeTarihi:legacy}).uyelikBitis,+legacy+365*86400000);
 assert.equal(publicMember({premium:true,uyelikBitis:until}).panelAccess,true);
 for(const record of [{premium:true},{premium:true,uyelikBitis:new Date(0)},{premium:false,trialAktif:true,uyelikBitis:until}])assert.equal(publicMember(record).panelAccess,false);
});
test('anonymous requests return to sign-in and member pages never expose the previous product editor',async()=>{
 const api=await app();
 for(const path of ['/uyelik','/odeme','/panel','/panel/','/odeme?devam=1']){
   const response=await api.request(path);
   assert.equal(response.status,303);assert.equal(response.headers.Location,'/?panel=api');
 }
 const signup=await api.request('/api/kayit',{email:'member@example.invalid',sifre:'password-44',ad:'Test',termsVersion:'2026-12-28'});
 const headers={cookie:signup.headers['Set-Cookie'].split(';')[0]};
 for(const path of ['/uyelik','/odeme']){
  const response=await api.request(path,undefined,headers);
  assert.equal(response.status,200);assert.match(response.headers['Cache-Control'],/no-store/);
  assert.match(response.body,/id="checkout"/);assert.doesNotMatch(response.body,/type="file"|xlsx|api\/urunler|API Secret|API Key|trialAktif/);
 }
});
test('active premium accounts see account settings, cannot start a second checkout and expired ones return to payment',async()=>{
 const api=await app(),registration=await api.request('/api/kayit',{email:'premium@example.invalid',sifre:'password-44',ad:'Test',termsVersion:'2026-12-28'});
 const headers={cookie:registration.headers['Set-Cookie'].split(';')[0]};
 const user=api.db.stores.users[0];Object.assign(user,{premium:true,uyelikBitis:until});
 const summary=await api.request('/uyelik',undefined,headers);assert.equal(summary.status,200);assert.match(summary.body,/id="resume"/);
 for(const path of ['/odeme','/odeme?devam=1'])assert.equal((await api.request(path,undefined,headers)).headers.Location,'/panel');
 assert.equal((await api.request('/api/odeme-token',{},headers)).status,409);
 user.uyelikBitis=new Date(0);
 assert.equal((await api.request('/panel',undefined,headers)).headers.Location,'/odeme');
 assert.equal((await api.request('/_api/connection',undefined,headers)).status,403);
});
