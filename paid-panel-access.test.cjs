const {test}=require('node:test');
const assert=require('node:assert/strict');
const {paidPanelAccess,publicMember}=require('./member-security');
const now=Date.parse('2026-12-28T12:00:00Z');
test('signup and active free trials never grant panel access',()=>{
  const trial={premium:false,kayitTarihi:new Date(),trialBaslangic:new Date()};
  assert.equal(publicMember(trial).trialAktif,undefined);
  assert.equal(publicMember(trial).panelAccess,false);
  assert.equal(paidPanelAccess(trial,now),false);
  assert.equal(paidPanelAccess({premium:'true',uyelikBitis:'2030-01-01'},now),false);
});
test('active paid membership, expiry, revocation and legacy annual dates are server checked',()=>{
  assert.equal(paidPanelAccess({premium:true,uyelikBitis:'2027-01-01'},now),true);
  for(const user of [{premium:true,uyelikBitis:'2026-12-28T12:00:00Z'},{premium:true,uyelikBitis:'invalid'},{premium:false,uyelikBitis:'2030-01-01'},{premium:true}])assert.equal(paidPanelAccess(user,now),false);
  assert.equal(paidPanelAccess({premium:true,odemeTarihi:'2026-12-01'},now),true);
  assert.equal(paidPanelAccess({premium:true,odemeTarihi:'2025-01-01'},now),false);
  assert.equal(paidPanelAccess({premium:true,odemeTarihi:'2027-01-01'},now),false);
});
