'use strict';
// Server-side read-only Trendyol adapter. Keep no buyer addresses, names or contact data.
const DAY = 86400000;
const ACTIVE = new Set(['Created','Picking','Invoiced','Shipped','Delivered','AtCollectionPoint','Preparing','ReadyToShip','Awaiting']);
const TYPES = [
  'Sale','Return','Discount','DiscountCancel','Coupon','CouponCancel','ProvisionPositive',
  'ProvisionNegative','ManualRefund','ManualRefundCancel','TyDiscount','TyDiscountCancel',
  'TyCoupon','TyCouponCancel','SellerRevenuePositive','SellerRevenueNegative','CommissionPositive',
  'CommissionNegative','SellerRevenuePositiveCancel','SellerRevenueNegativeCancel',
  'CommissionPositiveCancel','CommissionNegativeCancel','DeliveryFee','DeliveryFeeCancel','PayByLink'
].join(',');
function fail(code) { throw Object.assign(new Error(code), {code}); }
function ensure(ok, code = 'TY_FORMAT') { if (!ok) fail(code); }
function text(v, max = 160) {
  ensure((typeof v === 'string' || Number.isSafeInteger(v)) && String(v).trim() && String(v).length <= max);
  return String(v).trim();
}
function optional(v) { return v == null || v === '' ? null : text(v); }
function dateStamp(stamp) {
  ensure(Number.isSafeInteger(stamp) && stamp > 0 && stamp < 8640000000000000);
  return new Date(stamp).toISOString();
}
// Monetary conversion uses decimal digits; avoid floating-point truncation at half kuruş.
function cents(v, q = 1, subtract = 0) {
  const decimal = n => {
    ensure(typeof n === 'number' || typeof n === 'string');
    const m = /^(-?)(\d{1,14})(?:\.(\d{1,12}))?$/.exec(String(n));
    ensure(m, 'TY_AMOUNT');
    return BigInt(m[1] + m[2] + (m[3] || '').padEnd(12, '0'));
  };
  const raw = (decimal(v) - decimal(subtract)) * BigInt(q);
  const rounded = Number((raw < 0n ? raw - 5000000000n : raw + 5000000000n) / 10000000000n);
  ensure(Number.isSafeInteger(rounded), 'TY_AMOUNT');
  return rounded;
}
function parseBody(body) {
  // Numbers such as the parcel ID may not fit in a JS number.
  try {
    return JSON.parse(body.replace(/("(?:id|sellerId|supplierId|merchantId|orderNumber|barcode|shipmentPackageId|parcelUniqueId)"\s*:\s*)(\d{16,})(?=\s*[,}])/g,'$1"$2"'));
  } catch { fail('TY_FORMAT'); }
}
function owner(row, seller) {
  if (row.sellerId != null) ensure(String(row.sellerId) === seller, 'TY_SELLER');
}
function cleanPackage(pkg, seller) {
  owner(pkg,seller);
  ensure(pkg.currencyCode === 'TRY', 'TY_CURRENCY');
  ensure(Array.isArray(pkg.lines) && pkg.lines.length);
  const status = text(pkg.status);
  const lines = pkg.lines.map(l => {
    owner(l,seller);
    if (l.merchantId != null) ensure(String(l.merchantId) === seller, 'TY_SELLER');
    // Package supplierId may differ from line sellerId on v2.
    if (l.sellerId == null && l.merchantId == null) ensure(String(pkg.sellerId ?? pkg.supplierId) === seller,'TY_SELLER');
    ensure(l.currencyCode == null || l.currencyCode === 'TRY','TY_CURRENCY');
    const sku = text(l.barcode,300), q = l.quantity;
    ensure(Number.isSafeInteger(q) && q > 0);
    ensure(l.lineSellerDiscount != null, 'TY_AMOUNT');
    const gross = cents(l.lineGrossAmount,q), s = cents(l.lineGrossAmount,q,l.lineSellerDiscount);
    ensure(s >= 0 && gross >= s, 'TY_AMOUNT');
    const vat = l.vatRate ?? l.vatBase ?? null;
    const lineStatus = text(l.orderLineItemStatusName || status);
    return {sku, name: String(l.productName || sku).slice(0,500), q, s, gross,
      vat: Number.isFinite(vat) && vat >= 0 && vat <= 100 ? vat : null,
      active: ACTIVE.has(status) && ACTIVE.has(lineStatus), status:lineStatus};
  });
  dateStamp(pkg.lastModifiedDate);
  // orderDate is already the local wall clock in Trendyol's GMT+3 millisecond field.
  return {pid:text(pkg.shipmentPackageId),oid:text(pkg.orderNumber), date:dateStamp(pkg.orderDate).slice(0,16),
    status,updated:pkg.lastModifiedDate,lines};
}
function cleanEntry(e,source,seller) {
  owner(e,seller);
  ensure(e.currency == null || ['TRY','TL'].includes(e.currency), 'TY_CURRENCY');
  ensure(e.credit != null || e.debt != null,'TY_AMOUNT');
  const out = {source,ref:text(e.id),kind:text(e.transactionType,300),oid:optional(e.orderNumber),
    pid:optional(e.shipmentPackageId),sku:optional(e.barcode),net:cents(e.credit ?? 0,1,e.debt ?? 0),
    fee:e.commissionAmount == null ? null : cents(e.commissionAmount),
    billed:!!e.commissionInvoiceSerialNumber,day:dateStamp(e.transactionDate + 3 * 3600000).slice(0,10)};
  // Keep the classification and discard the free text, which can include personal details.
  const label=(out.kind+' '+String(e.description||'')).toLocaleLowerCase('tr-TR');
  if(out.net>0&&label.includes('kargo')&&label.includes('itiraz'))out.freightCredit=true;
  if (e.commissionVatAmount != null) out.commissionVatAmount = cents(e.commissionVatAmount);
  if (e.vatAmount != null) out.vatAmount = cents(e.vatAmount);
  return out;
}
function cleanFreight(x,seller) {
  owner(x,seller);
  const item={oid:text(x.orderNumber),parcel:text(x.parcelUniqueId),kind:text(x.shipmentPackageType),amount:cents(x.amount)};
  if (x.vatAmount != null) item.vatAmount=cents(x.vatAmount);
  return item;
}
function productVariants(p,seller) {
  owner(p,seller);
  ensure(Array.isArray(p.variants));
  const raw = String(p.images?.[0]?.url || '');
  const url = raw.startsWith('/') ? 'https://cdn.dsmcdn.com' + raw : raw;
  const image = /^https:\/\/[a-z0-9.-]+\.(dsmcdn|trendyol)\.com\//i.test(url) && url.length <= 2500 ? url : '';
  return p.variants.map(v=>{
    owner(v,seller);
    const sku = text(v.barcode,300);
    return {sku,name:String(p.title || sku).slice(0,500),image,model:String(p.productMainId || '').slice(0,240)};
  });
}

function transport({sellerId,key,secret}, options) {
  const seller = String(sellerId);
  ensure(/^[1-9]\d{0,19}$/.test(seller) && [key,secret].every(v=>typeof v === 'string' && v.trim() && v.length <= 2048 && !/[\r\n]/.test(v)) && !key.includes(':'),'TY_AUTH');
  const {fetchImpl = fetch, pause = ms=>new Promise(resolve=>setTimeout(resolve,ms)),progress = async()=>{}} = options;
  const headers={'User-Agent':seller+' - KomisyonHesap',Authorization:'Basic '+Buffer.from(key+':'+secret).toString('base64'),Accept:'application/json'};
  const routes = {
    product:'/product/sellers/'+seller+'/products/approved',
    orders:'/order/sellers/'+seller+'/v2/orders',
    finance:'/finance/che/sellers/'+seller+'/'
  };
  let requests=0;
  async function request(path, query, label) {
    const url='https://apigw.trendyol.com/integration'+path+'?'+new URLSearchParams(query);
    for (let attempt=0;attempt<3;attempt++) {
      ensure(++requests<=200,'TY_INCOMPLETE');
      if (requests>1) await pause(250);
      await progress(label);
      let res,body;
      try {
        res=await fetchImpl(url,{method:'GET',headers,credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});
        if(res.ok)body=await res.text();
        else await res.body?.cancel().catch(()=>{});
      } catch {
        if (attempt===2) fail('TY_UNAVAILABLE');
        await pause(600 * 2 ** attempt);
        continue;
      }
      if (res.ok) {
        ensure(body.length<=12*1024*1024,'TY_INCOMPLETE');
        const d=parseBody(body);
        ensure(Array.isArray(d?.content) && Number.isSafeInteger(d.totalPages) && d.totalPages>=0);
        return d;
      }
      if ([401,403].includes(res.status)) fail('TY_AUTH');
      if (res.status!==429 && res.status!==408 && res.status<500) fail('TY_UNAVAILABLE');
      const delay=Number(res.headers?.get('retry-after') || 0)*1000;
      if (attempt===2 || delay>15000) fail(res.status===429?'TY_RATE':'TY_UNAVAILABLE');
      await pause(Math.max(Number.isFinite(delay)?delay:0,1000*2**attempt));
    }
    fail('TY_UNAVAILABLE');
  }
  async function pages(path,query,size,label,mapItem) {
    let expected,pages,next;
    const rows=[], tokens=new Set();
    for (let page=0;page<150;page++) {
      const cursor = path===routes.product && page*size>=10000;
      if (cursor) {
        ensure(typeof next==='string' && next && next.length<16000 && !tokens.has(next),'TY_INCOMPLETE');
        tokens.add(next);
      }
      const d=await request(path,{...query,size,...(cursor?{nextPageToken:next}:{page})},label);
      if (!page) {
        pages=d.totalPages;
        expected=d.totalElements ?? null;
        ensure(expected===null || (Number.isSafeInteger(expected)&&expected>=0));
        ensure(pages<=150 && (path!==routes.orders || pages*size<=10000),'TY_INCOMPLETE');
      }
      ensure((cursor || d.totalPages===pages && (d.page==null || Number(d.page)===page)) &&
        (d.totalElements==null || d.totalElements===expected) &&
        d.content.length<=size && (!d.content.length ? (page===0 && pages<=1) : pages>0),'TY_INCOMPLETE');
      for(const row of d.content)rows.push(mapItem(row));
      if(page+1>=pages) {
        ensure(expected==null || rows.length===expected,'TY_INCOMPLETE');
        return rows;
      }
      next=d.nextPageToken;
    }
    fail('TY_INCOMPLETE');
  }
  return {seller,request,pages,routes};
}

async function validate(creds,options={}) {
  const {seller,request,routes}=transport(creds,options);
  const d=await request(routes.product,{page:0,size:1},'Bağlantı doğrulanıyor');
  for (const row of d.content)owner(row,seller);
  return true;
}
function* windows(now,span) {
  // Fixed snapshot across all requests. Max 7 days for orders, 13 for finance.
  const first = now - 63*DAY + 1;
  for(let endDate=now;endDate>=first;endDate-=span*DAY) {
    yield {startDate:Math.max(first,endDate-span*DAY+1),endDate};
  }
}
function distinct(map,key,item) {
  if (map.has(key))ensure(JSON.stringify(map.get(key))===JSON.stringify(item),'TY_INCOMPLETE');
  else map.set(key,item);
}
async function collect(creds,options={}) {
  const {seller,routes,pages}=transport(creds,options);
  const now=options.now ?? Date.now();
  dateStamp(now);
  const packages=new Map(),entries=new Map(),products=new Map(),headers=new Map(),invoices=[];
  for (const window of windows(now,7)) {
    const rows=await pages(routes.orders,{...window,orderByField:'PackageLastModifiedDate',orderByDirection:'ASC'},
      100,'Siparişler ve iadeler',p=>cleanPackage(p,seller));
    const seen=new Set();
    for(const p of rows) {
      ensure(!seen.has(p.pid),'TY_INCOMPLETE');
      seen.add(p.pid);
      distinct(packages,p.pid,p);
    }
  }
  const catalog=await pages(routes.product,{},100,'Ürünler',p=>productVariants(p,seller));
  for (const group of catalog)for(const p of group)products.set(p.sku,p);
  const finance=[
    ['settle','settlements',{transactionTypes:TYPES},'Satış ve komisyonlar'],
    ['deductions','otherfinancials',{transactionType:'DeductionInvoices'},'Kesinti faturaları'],
    ['service','otherfinancials',{transactionType:'DeductionInvoices',transactionSubType:'PlatformServiceFee'},'Hizmet bedelleri'],
    ['stoppage','otherfinancials',{transactionType:'Stoppage'},'Stopaj'],
    ['corrections','otherfinancials',{transactionTypes:'ReturnInvoice,FinancialItem'},'Kargo itiraz iadeleri']
  ];
  for (const window of windows(now,13)) {
    for (const [source,endpoint,query,label] of finance) {
      const rows=await pages(routes.finance+endpoint,{...window,...query},500,label,e=>cleanEntry(e,source,seller));
      for (const entry of rows) {
        if(source==='corrections'&&!entry.freightCredit)continue;
        distinct(entries,JSON.stringify([source,entry.ref,entry.kind]),entry);
        if(source==='deductions' && ['Kargo Fatura','Kargo Faturası'].includes(entry.kind)) {
          ensure(/^[A-Za-z0-9_-]{1,128}$/.test(entry.ref));
          distinct(headers,entry.ref,-entry.net);
        }
      }
    }
  }
  for (const [ref,total] of headers) {
    const items=await pages(routes.finance+'cargo-invoice/'+ref+'/items',{},500,'Kargo faturaları',x=>cleanFreight(x,seller));
    // Zero details is a legitimate pending header, not a zero freight charge.
    invoices.push({ref,total,items});
  }
  return {packages:[...packages.values()],entries:[...entries.values()],invoices,products:[...products.values()],failed:[]};
}
module.exports={collect,validate};
