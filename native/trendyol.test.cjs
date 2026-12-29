'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {collect,validate}=require('./trendyol');

const creds={sellerId:'1234',key:'demo',secret:'sample'};
const now=Date.parse('2026-12-29T09:32:00Z');
const emptyPause=async()=>{};
const pack={supplierId:5,shipmentPackageId:72,orderNumber:'42',status:'Picking',
  orderDate:Date.parse('2026-12-29T01:49:00Z'),lastModifiedDate:now,currencyCode:'TRY',
  customerEmail:'not-for-storage@example.invalid',shipmentAddress:{fullName:'not-for-storage'},
  lines:[{productName:'Test ürün',barcode:'001',sellerId:1234,quantity:1,vatRate:20,lineGrossAmount:426.72,lineSellerDiscount:0}]};
const page=(content=[],other={})=>new Response(JSON.stringify({page:0,content,totalPages:content.length?1:0,totalElements:content.length,...other}));
function fixture(overrides={}) {
  const requests=[],stages=[];
  const entry={sellerId:1234,transactionDate:now,orderNumber:'42',shipmentPackageId:72,barcode:'001',id:'s',
    transactionType:'Satış',commissionAmount:54.4068,commissionInvoiceSerialNumber:'doc',credit:426.72,debt:0};
  const opts={now,pause:emptyPause,progress:async label=>stages.push(label),fetchImpl:async(url,options)=>{
    const {pathname:path,searchParams:q}=new URL(url);
    requests.push({path,q,url,options});
    if(path.endsWith('/products/approved'))return page([{productMainId:'m',title:'Ürün',images:[{url:'/img.jpg'}],variants:[{barcode:'001'}]}]);
    if(path.includes('/cargo-invoice/')) {
      if(path.includes('/c2/')) return page();
      return new Response('{"content":[{"shipmentPackageType":"Gönderi Kargo Bedeli","orderNumber":"42","parcelUniqueId":9923456789012345678,"amount":98.34},{"shipmentPackageType":"İade Kargo Bedeli","orderNumber":"42","parcelUniqueId":9923456789012345679,"amount":20}],"totalPages":1,"totalElements":2}');
    }
    if(+q.get('endDate')!==now)return page();
    if(path.endsWith('/v2/orders'))return overrides.orders?overrides.orders(q):page([pack]);
    if(path.endsWith('/settlements'))return overrides.settle?overrides.settle(q):page([entry]);
    if(q.get('transactionTypes')==='ReturnInvoice,FinancialItem')return page([
      {id:'i1',transactionDate:now,transactionType:'İade Faturası',description:'Kargo itiraz iadesi not-for-storage',credit:20},
      {id:'i2',transactionDate:now,transactionType:'İade Faturası',description:'Başka iade',credit:40}
    ]);
    if(q.get('transactionType')==='Stoppage')return page([{id:'t',transactionDate:now,transactionType:'E-ticaret Stopajı',debt:2.675}]);
    if(q.get('transactionSubType'))return page([{id:'p',transactionDate:now,transactionType:'Platform Hizmet Bedeli',debt:5.99}]);
    return page([{id:'c1',transactionDate:now,transactionType:'Kargo Fatura',debt:118.34},
      {id:'c2',transactionDate:now,transactionType:'Kargo Faturası',debt:71.19}]);
  }};
  return {opts,requests,stages};
}
test('single snapshot keeps order wall time, integer money, only seller data and exact parcel IDs',async()=>{
  const {opts,requests,stages}=fixture();
  const result=await collect(creds,opts);
  assert.deepEqual(result.entries.filter(x=>x.freightCredit).map(x=>x.net),[2000]);
  assert.equal(result.packages.length,1);
  assert.equal(result.packages[0].date,'2026-12-29T01:49');
  assert.equal(result.packages[0].lines[0].s,42672);
  assert.equal(result.packages[0].lines[0].active,true);
  assert.equal(result.entries.find(x=>x.source==='settle').fee,5441);
  assert.equal(result.entries.find(x=>x.source==='service').oid,null);
  assert.equal(result.entries.find(x=>x.source==='stoppage').net,-268);
  assert.deepEqual(result.invoices.map(x=>x.total),[11834,7119]);
  assert.deepEqual(result.invoices[0].items.map(x=>x.parcel),['9923456789012345678','9923456789012345679']);
  assert.equal(result.invoices[1].items.length,0);
  assert.equal(result.products[0].image,'https://cdn.dsmcdn.com/img.jpg');
  assert.equal(result.products[0].sku,'001');
  assert.ok(!JSON.stringify(result).includes('not-for-storage'));
  assert.equal(requests.length,stages.length);
  for(const {url,path,q,options} of requests){
    assert.equal(options.method,'GET');
    assert.equal(options.redirect,'error');
    assert.equal(options.headers.Authorization,'Basic '+Buffer.from('demo:sample').toString('base64'));
    assert.equal(options.headers['User-Agent'],'1234 - KomisyonHesap');
    assert.equal(new URL(url).origin,'https://apigw.trendyol.com');
    assert.match(path,/\/sellers\/1234\//);
    if(path.includes('/finance/'))assert.equal(q.get('size'),'500');
  }
  for (const [suffix,length,span] of [['/v2/orders',9,7],['/settlements',5,13]]) {
    const seq=requests.filter(x=>x.path.endsWith(suffix)).map(x=>x.q);
    assert.equal(seq.length,length);
    let edge=now;
    for (const q of seq) {
      assert.equal(+q.get('endDate'),edge);
      const start=+q.get('startDate');
      assert.ok(edge-start+1<=span*86400000);
      edge=start-1;
    }
    assert.equal(edge,now-63*86400000);
  }
});
test('multiple pages and quantity discounts are extended exactly once',async()=>{
  const {opts}=fixture({orders:q=>{
    const n=+q.get('page'),row={...pack,shipmentPackageId:72+n,lines:[{...pack.lines[0],quantity:2,lineGrossAmount:101.99,lineSellerDiscount:1.50}]};
    return page([row],{page:n,totalPages:2,totalElements:2});
  }});
  const {packages}=await collect(creds,opts);
  assert.equal(packages.length,2);
  assert.equal(packages[1].lines[0].gross,20398);
  assert.equal(packages[1].lines[0].s,20098);
});
test('wrong seller, missing page, duplicate package and bad price fail closed',async()=>{
  for(const [overrides,code] of [
    [{orders:()=>page([{...pack,lines:[{...pack.lines[0],sellerId:888}]}])},'TY_SELLER'],
    [{orders:()=>page([pack,pack])},'TY_INCOMPLETE'],
    [{settle:()=>page([],{totalElements:1})},'TY_INCOMPLETE'],
    [{settle:()=>page([{sellerId:2}])},'TY_SELLER'],
    [{orders:()=>page([{...pack,lines:[{...pack.lines[0],lineSellerDiscount:null}]}])},'TY_AMOUNT']
  ]) await assert.rejects(collect(creds,fixture(overrides).opts),{code});
});
test('retry count is finite; never retry bad credentials or forward vendor errors',async()=>{
  for(const [status,expected,code] of [[403,1,'TY_AUTH'],[401,1,'TY_AUTH'],[429,3,'TY_RATE'],[503,3,'TY_UNAVAILABLE']]){
    let n=0;
    const opts={pause:emptyPause,fetchImpl:async()=>{n++;return new Response('private',{status})}};
    await assert.rejects(validate(creds,opts),{code,message:code});
    assert.equal(n,expected);
  }
  let n=0;
  assert.equal(await validate(creds,{pause:emptyPause,fetchImpl:async()=>++n===1?new Response('',{status:503}):page()}),true);
  assert.equal(n,2);
  await assert.rejects(validate({...creds,sellerId:'../'},fixture().opts),{code:'TY_AUTH'});
});
