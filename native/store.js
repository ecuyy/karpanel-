'use strict';
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const {promisify} = require('node:util');
const gzip=promisify(zlib.gzip), gunzip=promisify(zlib.gunzip);
const {paidPanelAccess}=require('../member-security');
const {reconcile}=require('./reconcile');
const vendor=require('./trendyol');
const MiB=1024*1024;
const ttl=3*60000;
const messages={
 TY_AUTH:'Trendyol erişimi reddetti. API bilgilerini ve yetkileri kontrol et.',
 TY_RATE:'Trendyol istek sınırına ulaşıldı. Daha sonra Güncelle ile tekrar dene.',
 TY_SELLER:'Satıcı bilgisi uyuşmadı. Kayıtlar değiştirilmedi.',
 TY_INCOMPLETE:'Tüm sayfalar doğrulanamadı. Son kayıtlar korundu.',
 TY_CURRENCY:'Desteklenmeyen para birimi nedeniyle kayıtlar korunuyor.',
 TY_FORMAT:'Trendyol verileri doğrulanamadı. Son kayıtlar korundu.',
 TY_AMOUNT:'Tutar doğrulanamadı. Son kayıtlar korundu.',
 TY_UNAVAILABLE:'Trendyol geçici olarak yanıt vermedi. Güncelle ile tekrar dene.',
 CAP:'Aktarım sınırına ulaşıldı. Kayıtlar korundu. Ek kapasite satın alınmadı.',
 EXPIRED:'Üyelik veya bağlantı değişti. Aktarım durduruldu.'
};
function fail(code){throw Object.assign(new Error(code),{code});}
function publicError(err){return Object.hasOwn(messages,err?.code)?messages[err.code]:'İşlem tamamlanamadı. Kayıtlar korundu.';}
function encrypt(master,owner,sellerId,value){
 const iv=crypto.randomBytes(12);
 const cipher=crypto.createCipheriv('aes-256-gcm',Buffer.from(master,'hex'),iv);
 cipher.setAAD(Buffer.from(JSON.stringify(['kh-store-v1',owner,sellerId])));
 const data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
 return {iv:iv.toString('base64'),body:data.toString('base64'),tag:cipher.getAuthTag().toString('base64')};
}
function decrypt(master,owner,sellerId,sealed){
 const cipher=crypto.createDecipheriv('aes-256-gcm',Buffer.from(master,'hex'),Buffer.from(sealed.iv,'base64'));
 cipher.setAAD(Buffer.from(JSON.stringify(['kh-store-v1',owner,sellerId])));
 cipher.setAuthTag(Buffer.from(sealed.tag,'base64'));
 return JSON.parse(Buffer.concat([cipher.update(Buffer.from(sealed.body,'base64')),cipher.final()]).toString('utf8'));
}
function expenses(entries){
 const list=[],seen=new Set();
 for(const e of entries){
  let kind;
  if(e.freightCredit)kind='Kargo itiraz iadeleri';
  else if(e.source==='stoppage')kind='Stopaj';
  else if(e.source==='service')kind='Hizmet bedeli';
  else if(e.source==='deductions'){
   const k=e.kind.toLocaleLowerCase('tr-TR').trim();
   if(/^(kargo fatura(sı)?|komisyon faturası|platform hizmet bedeli)$/.test(k))continue;
   kind=/kargo.*(itiraz|iade)/.test(k)&&e.net>0?'Kargo itiraz iadeleri':k.includes('reklam')?'Reklam':k.includes('ceza')?'Ceza':'Diğer giderler';
  }
  const key=JSON.stringify([kind,e.ref,e.kind]);
  if(kind&&e.net&&!seen.has(key)){seen.add(key);list.push({day:e.day,kind,amount:kind==='Kargo itiraz iadeleri'?e.net:-e.net});}
 }
 return list;
}
// Only this module's outgoing payloads and request allowances are counted here.
// This is not a billing meter for the whole Render workspace or its other services.
async function reserve(db,bytes,now=Date.now()){
 const month=new Date(now).toISOString().slice(0,7);
 const row=await db.collection('khSellerUsage').findOneAndUpdate({_id:month},
  {$inc:{bytes}}, {upsert:true,returnDocument:'after',includeResultMetadata:false});
 if(!Number.isSafeInteger(row?.bytes)||row.bytes>512*MiB)fail('CAP');
}
function state(link){
 if(!link)return {connected:false,sellerId:null,status:'idle',stage:'',error:null,updated:null};
 const stalled=link.status==='running'&&link.heartbeat<new Date(Date.now()-ttl);
 return {connected:true,sellerId:link.sellerId,status:stalled?'error':link.status,stage:stalled?'Aktarım durdu':link.stage,
  error:stalled?'Aktarım yarıda kaldı. Güncelle ile tekrar dene.':link.error,updated:link.updated??null};
}
function createStore({getDb,master,client=vendor,queue=fn=>setImmediate(fn)}){
 const available=/^[0-9a-f]{64}$/i.test(master||'');
 const links=()=>getDb().collection('khSellerLinks');
 const costs=()=>getDb().collection('khSellerCosts');
 let indexed;
 async function indexCosts(){
  const db=getDb();if(indexed===db)return;
  await costs().createIndex({owner:1,sellerId:1,sku:1,since:-1});
  indexed=db;
 }
 const pending=[];
 let workers=0;
 function drain(){
  if(workers>=2||!pending.length)return;
  workers++;
  const next=pending.shift();
  queue(async()=>{try{await next();}finally{workers--;drain();}});
 }
 function start(member,link){
  const owner=String(member._id),sellerId=link.sellerId;
  const where={_id:owner,revision:link.revision,job:link.job,status:'running'};
  pending.push(async()=>{
   try{
    let last=0,lastStage='';
    const progress=async stage=>{
     if(Date.now()-last<8000&&stage===lastStage&&stage!=='Kayıtlar doğrulanıyor')return;
     const active=await getDb().collection('users').findOne({_id:member._id},{projection:{premium:1,odemeTarihi:1,uyelikBitis:1}});
     if(!paidPanelAccess(active))fail('EXPIRED');
     const r=await links().updateOne(where,{$set:{stage,heartbeat:new Date()}});
     if(!r.matchedCount)fail('EXPIRED');
     last=Date.now();lastStage=stage;
    };
    await progress('Mağaza kontrol ediliyor');
    const auth=decrypt(master,owner,sellerId,link.sealed);
    const snapshot=await client.collect({sellerId,...auth},{progress});
    await progress('Kayıtlar doğrulanıyor');
    const json=JSON.stringify(snapshot);
    if(Buffer.byteLength(json)>24*MiB)fail('CAP');
    const packed=(await gzip(json)).toString('base64');
    if(packed.length>4*MiB)fail('CAP');
    await reserve(getDb(),packed.length+4096);
    // One atomic swap. A replaced key, disconnect or interrupted import cannot overwrite a newer snapshot.
    await links().updateOne(where,{$set:{packed,status:snapshot.failed?.length?'partial':'ready',stage:'Aktarım tamamlandı',
     error:null,updated:new Date().toISOString(),heartbeat:new Date()}});
   }catch(e){
    await links().updateOne(where,{$set:{status:'error',stage:'Aktarım durdu',error:publicError(e)}}).catch(()=>{});
   }
  });
  drain();
 }
 function assertCapacity(){if(pending.length>=4)fail('CAP');}
 function running(){return {job:crypto.randomUUID(),status:'running',heartbeat:new Date(),stage:'Aktarım hazırlanıyor',error:null};}
 async function connect(member,{sellerId,key,secret}){
  if(!available)fail('TY_UNAVAILABLE');
  const owner=String(member._id);
  const old=await links().findOne({_id:owner},{projection:{revision:1,sellerId:1,status:1,heartbeat:1,stage:1,updated:1}});
  if(old&&old.sellerId!==sellerId)return {conflict:'Diğer mağazayı bağlamadan önce mevcut bağlantıyı kaldır.'};
  if(state(old).status==='running')return {conflict:'Aktarım tamamlanana kadar bekle.'};
  if(!old)assertCapacity();
  await reserve(getDb(),old?16384:MiB);
  await client.validate({sellerId,key,secret});
  const active=await getDb().collection('users').findOne({_id:member._id},{projection:{premium:1,odemeTarihi:1,uyelikBitis:1}});
  if(!paidPanelAccess(active))fail('EXPIRED');
  const row={sellerId,revision:crypto.randomUUID(),sealed:encrypt(master,owner,sellerId,{key,secret})};
  if(old){
   const changed=await links().updateOne({_id:owner,revision:old.revision,status:old.status},{$set:{
    ...row,status:old.updated?'ready':'idle',stage:'Bağlantı kaydedildi',error:null}});
   if(!changed.matchedCount)return {conflict:'Bağlantı değişti. Ekranı yenile.'};
  }else{
   Object.assign(row,running());
   try{await links().insertOne({_id:owner,...row});}
   catch(e){if(e.code===11000)return {conflict:'Mağaza zaten bağlı.'};throw e;}
   start(member,row);
  }
  return {ok:true};
 }
 async function sync(member){
  const owner=String(member._id);
  if(!available)fail('TY_UNAVAILABLE');
  const old=await links().findOne({_id:owner},{projection:{packed:0}});
  if(!old)return {conflict:'Önce mağazanı bağla.'};
  if(state(old).status==='running')return {ok:true};
  assertCapacity();
  const job=running();
  const found=await links().findOneAndUpdate({_id:owner,revision:old.revision,job:old.job,status:old.status,heartbeat:old.heartbeat},{$set:job},
    {returnDocument:'after',includeResultMetadata:false,projection:{packed:0}});
  if(!found)return {conflict:'Aktarım durumu değişti. Ekranı yenile.'};
  try{await reserve(getDb(),MiB);}
  catch(e){await links().updateOne({_id:owner,job:job.job},{$set:{status:'error',stage:'Aktarım durdu',error:publicError(e)}});throw e;}
  start(member,found);return {ok:true};
 }
 async function read(owner,brief){
  const link=await links().findOne({_id:owner},{projection:brief?{sealed:0,packed:0}:{sealed:0}});
  const result={...state(link),available};
  if(brief)return result;
  const snapshot=link?.packed?JSON.parse((await gunzip(Buffer.from(link.packed,'base64'),{maxOutputLength:24*MiB})).toString('utf8')):
   {packages:[],products:[],entries:[],invoices:[],failed:[]};
  if(link)await indexCosts();
  const saved=link?(await costs().find({owner,sellerId:link.sellerId}).toArray()).map(({sku,unit,since,vat})=>({sku,unit,since,vat})):[];
  const orders=reconcile(snapshot,saved).sort((a,b)=>b.date.localeCompare(a.date));
  return {...result,orders,costs:saved,products:snapshot.products,failed:snapshot.failed,periodExpenses:expenses(snapshot.entries)};
 }
 async function cost(owner,{sku,unit,since,vat}){
  const link=await links().findOne({_id:owner});
  if(!link?.packed)return {conflict:'Ürün aktarımı bekleniyor.'};
  const snap=JSON.parse((await gunzip(Buffer.from(link.packed,'base64'),{maxOutputLength:24*MiB})).toString('utf8'));
  if(!snap.products.some(x=>x.sku===sku)&&!snap.packages.some(p=>p.lines.some(l=>l.sku===sku)))return {conflict:'Barkod bu mağazada bulunamadı.'};
  const sellerId=link.sellerId;
  await indexCosts();
  const _id=crypto.createHash('sha256').update(JSON.stringify([owner,sellerId,sku,since])).digest('hex');
  await costs().updateOne({_id},{$set:{owner,sellerId,sku,unit,since,vat}},{upsert:true});
  return {ok:true};
 }
 async function disconnect(owner){
  await links().deleteOne({_id:owner});
  return {ok:true};
 }
 return {read,connect,sync,cost,disconnect,available};
}
module.exports={createStore,publicError,reserve};
