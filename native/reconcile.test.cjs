'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { reconcile } = require('./reconcile');

const day = '2026-12-29';
const line = { sku:'A', name:'Solar', q:1, s:42672, gross:42672, vat:20, active:true };
const pkg = { oid:'101', pid:'71', date:day+'T01:49', status:'Delivered', lines:[line] };
const sale = { source:'settle', oid:'101', pid:'71', sku:'A', ref:'S1', kind:'Satış',
  fee:5441, commissionVatAmount:907, net:42672, billed:true, day };
const svc = { source:'service', kind:'Platform Hizmet Bedeli', oid:'101', ref:'H1', net:-599, vatAmount:100 };
const stop = { source:'stoppage', kind:'E-ticaret Stopajı', oid:'101', ref:'T1', net:-356 };
const shipment = { oid:'101', parcel:'90071992547409999', amount:9834, kind:'Gönderi Kargo Bedeli', vatAmount:1639 };
const doc = { ref:'F1', total:9834, items:[shipment] };
const prices = [{ sku:'A', since:'2026-12-01', unit:19000, vat:20 }];
const snapshot = { packages:[pkg], entries:[sale,svc,stop], invoices:[doc] };
const view = (patch={}, costs=prices) => reconcile({...snapshot,...patch},costs)[0];

test('today’s Picking order is listed once before finance, with no assumed amounts',()=>{
  const x=view({packages:[{...pkg,status:'Picking'}],entries:[],invoices:[]});
  assert.deepEqual([x.active,x.date,x.delivered,x.sale,x.gross,x.freightState],[true,day+'T01:49',false,42672,42672,'waiting']);
  assert.deepEqual([x.fee,x.cargo,x.service,x.stop,x.payout,x.vat,x.profit,x.afterTax],Array(8).fill(null));
});
test('all verified, including exact expense VAT and separately recorded withholding',()=>{
  const x=view();
  assert.deepEqual([x.cargo,x.payout,x.preVat,x.vat,x.profit,x.afterTax],[9834,26798,7798,1299,6499,6143]);
  assert.deepEqual(x.missing,[]);
  assert.deepEqual(x.invoiceRefs,['F1']);
  assert.equal(x.lines[0].cost,19000);
  assert.equal(x.lines[0].pid,'71');
  assert.equal(x.financeMatched,true);
});
test('no expense VAT assumption, no implicit zero stopaj or allocation of bulk charges',()=>{
  const order=view({entries:[sale,{...svc,vatAmount:undefined},{...stop,oid:null}]});
  assert.deepEqual([order.payout,order.vat,order.profit,order.stop,order.afterTax],[26798,null,null,null,null]);
  assert.ok(order.missing.includes('Gider KDV’si'));
  const bulk=view({entries:[sale,{...svc,oid:null,sku:'A'},{...stop,oid:null}]});
  assert.deepEqual([bulk.cargo,bulk.service,bulk.stop,bulk.payout,bulk.profit],[9834,null,null,null,null]);
  assert.equal(view({entries:[sale,{...svc,oid:null,pid:'71'}]}).service,599);
  const n=view({entries:[sale,svc]});
  assert.deepEqual([n.profit,n.afterTax],[6499,null]);
});
test('a pending commission invoice, wrong SKU, wrong amount or duplicated movement holds profit',()=>{
  const unbilled=view({entries:[{...sale,billed:false},svc,stop]});
  assert.equal(unbilled.fee,5441);
  assert.equal(unbilled.payout,null);
  for (const entries of [[{...sale,sku:'B'},svc],[{...sale,net:42500},svc],[sale,sale,svc],[sale,svc,{...sale,ref:'S2',kind:'Ek kesinti'}]]) {
    const x=view({entries});
    assert.ok(x.issues.length);
    assert.equal(x.profit,null);
  }
});
test('invoice totals, duplicate parcels, conflicting linked headers and incomplete shipment coverage are checked',()=>{
  for (const invoices of [[{...doc,total:9000}],[doc,{...doc,ref:'F2'}],[doc,doc]]) {
    const x=view({invoices});
    assert.deepEqual([x.freightState,x.cargo,x.profit],['conflict',null,null]);
  }
  for (const kind of ['Kargo Faturası','Kargo Fatura']) {
    const x=view({entries:[sale,svc,{source:'deductions',kind,net:-9000,ref:'F1'}]});
    assert.equal(x.freightState,'conflict');
  }
  const packages=[pkg,{...pkg,pid:'72'}];
  const entries=[sale,{...sale,pid:'72',ref:'S2'},{...svc,pid:'71'}];
  const partial=view({packages,entries});
  assert.deepEqual([partial.sale,partial.cargo,partial.service,partial.payout],[85344,null,null,null]);
  const invoices=[{...doc,total:19668,items:[shipment,{...shipment,parcel:'other'}]}];
  const complete=view({packages,invoices,entries:[...entries,{...svc,pid:'72',ref:'H2'}]});
  assert.deepEqual([complete.cargo,complete.service,complete.fee,complete.profit],[19668,1198,10882,12998]);
});
test('cancellation and returns never become ordinary sales; return freight is separate',()=>{
  const gone=view({packages:[{...pkg,status:'Cancelled'}],entries:[],invoices:[]});
  assert.deepEqual([gone.active,gone.cancelled,gone.sale,gone.profit],[false,true,null,null]);
  const returned=view({entries:[sale,{...sale,ref:'S2',kind:'İade'}],invoices:[
    {...doc,total:11034,items:[shipment,{...shipment,kind:'İade Kargo Bedeli',parcel:'return',amount:1200}]}]});
  assert.deepEqual([returned.returned,returned.active,returned.returnCargo,returned.cargo,returned.profit],[true,false,1200,9834,null]);
});
test('quantity, discounts and dated purchase costs are applied once, no future prices',()=>{
  const packages=[{...pkg,lines:[{...line,q:2,s:84344,gross:85344}]}];
  const entries=[sale,{...sale,ref:'S2'},{...sale,ref:'D',kind:'İndirim',net:-1000,fee:128,commissionVatAmount:21},svc];
  const x=view({packages,entries},[...prices,{...prices[0],unit:31000,since:'2026-12-30'}]);
  assert.deepEqual([x.gross,x.sale,x.fee,x.cost,x.payout],[85344,84344,10754,38000,63157]);
  assert.equal(view({packages,entries},[{...prices[0],since:'2026-12-30'}]).cost,null);
  assert.equal(view({packages,entries:entries.slice(1)}).fee,null);
  assert.equal(view({failed:['Kargo']}).profit,null);
});
