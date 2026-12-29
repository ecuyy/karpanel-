'use strict';
const fs=require('node:fs');
const path=require('node:path');
const zlib=require('node:zlib');
const {promisify}=require('node:util');
const gzip=promisify(zlib.gzip);
const {paidPanelAccess}=require('../member-security');
const {createStore,publicError,reserve}=require('./store');
const privateHeaders={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
const types={'/native-panel.css':['panel.css','text/css'],'/native-panel.js':['panel.js','application/javascript']};
const prefix='/api/satici/';
const operations=new Map([['panel','GET'],['status','GET'],['connection','POST'],['sync','POST'],['cost','POST']]);
const send=async(req,res,code,data,mime='application/json',extra={},db=null)=>{
 let bytes=Buffer.from(typeof data==='string'?data:JSON.stringify(data));
 const headers={...privateHeaders,'Content-Type':mime+'; charset=utf-8','Vary':'Accept-Encoding',...extra};
 if(bytes.length>1000&&/\bgzip\b/.test(req.headers['accept-encoding']||'')){
  bytes=await gzip(bytes);headers['Content-Encoding']='gzip';
 }
 if(db)await reserve(db,bytes.length+1024);
 res.writeHead(code,headers);res.end(req.method==='HEAD'?undefined:bytes);
 return true;
};
function validPrice(x){
 return typeof x.sku==='string'&&x.sku.length>0&&x.sku===x.sku.trim()&&x.sku.length<=200&&
 Number.isSafeInteger(x.unit)&&x.unit>0&&x.unit<=2e9&&Number.isFinite(x.vat)&&x.vat>=0&&x.vat<=100&&
 typeof x.since==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x.since)&&Number.isFinite(Date.parse(x.since))&&new Date(x.since).toISOString().startsWith(x.since);
}
function validCredentials(x){
 return typeof x.sellerId==='string'&&/^[1-9]\d{0,19}$/.test(x.sellerId)&&
 [x.key,x.secret].every(s=>typeof s==='string'&&s.length>=1&&s.length<=2048&&/^[!-~]+$/.test(s))&&!x.key.includes(':');
}
function createNative(options){
 const {getDb,members,protection,enabled,sameOrigin,bodyBytes}=options;
 const store=createStore(options);
 return async(req,res,pathname)=>{
  const page=pathname==='/satici-paneli'||pathname==='/satici-paneli/';
  const asset=Object.hasOwn(types,pathname);
  if(!asset&&!page&&!pathname.startsWith(prefix))return false;
  const reply=(code,error)=>send(req,res,code,{error});
  const redirect=Location=>{res.writeHead(303,{...privateHeaders,Location});res.end();return true;};
  try{
   const op=pathname.slice(prefix.length);
   if(asset||page){
    if(!['GET','HEAD'].includes(req.method))return await reply(405,'Geçersiz işlem.');
   }else if(!operations.has(op)||req.method!==operations.get(op))return await reply(404,'İşlem bulunamadı.');
   if(!enabled||!getDb())return await reply(503,'Mağaza paneli hazırlanıyor. Biraz sonra tekrar dene.');
   if(req.method==='POST'&&(!sameOrigin(req)||req.headers['content-type']?.split(';')[0]!=='application/json'))return await reply(403,'İstek kaynağı doğrulanamadı.');
   const member=await members.member(req),view=members.viewId(req);
   if(!member||!view)return page?redirect('/?panel=api'):await reply(401,'Önce giriş yap.');
   if(!paidPanelAccess(member))return page?redirect('/odeme'):await reply(403,'Aktif ücretli üyelik gerekli.');
   if(!/^[a-f0-9]{32}$/.test(view))return await reply(403,'Oturum doğrulanamadı.');
   if(asset){
    const [file,mime]=types[pathname];
    return await send(req,res,200,fs.readFileSync(path.join(__dirname,file),'utf8'),mime,{'Cache-Control':'private, max-age=300'},getDb());
   }
   if(page){
    const html=fs.readFileSync(path.join(__dirname,'panel.html'),'utf8').replace('__VIEW__',view);
    const csp="default-src 'none'; script-src 'self'; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; img-src 'self' data: https://*.dsmcdn.com https://*.trendyol.com";
    return await send(req,res,200,html,'text/html',{'Content-Security-Policy':csp},getDb());
   }
   if(req.headers['x-kh-view']!==view)return await reply(409,'Oturum değişti. Sayfayı yeniden aç.');
   const owner=String(member._id);
   if(!/^[0-9a-f]{24}$/.test(owner))return await reply(403,'Hesap doğrulanamadı.');
   if(!members.allow(req,'seller/'+op+'/'+owner,op==='status'?220:op==='panel'?90:op==='cost'?180:12))return await reply(429,'Çok fazla istek. Biraz sonra tekrar dene.');
   if(req.method==='GET'){
    const result=await store.read(owner,op==='status');
    const latest=await members.member(req);
    if(!latest||String(latest._id)!==owner||!paidPanelAccess(latest))return await reply(403,'Üyelik doğrulanamadı.');
    return await send(req,res,200,result,'application/json',{},getDb());
   }
   let input,buf;
   try{buf=await bodyBytes(req,8192);input=JSON.parse(buf.toString('utf8'));}
   catch{return await reply(400,'Alanları kontrol et.');}
   finally{buf?.fill(0);}
   if(!input||typeof input!=='object'||Array.isArray(input))return await reply(400,'İşlem geçersiz.');
   const latest=await members.member(req);
   if(!latest||String(latest._id)!==owner||!paidPanelAccess(latest))return await reply(403,'Üyelik doğrulanamadı.');
   let result;
   if(op==='connection'){
    const action=input.action;
    if(!['save','disconnect'].includes(action)||action==='save'&&!validCredentials(input))return await reply(400,'Satıcı numarasını ve API alanlarını kontrol et.');
    if(!protection||!await protection.consume(req,member,action))return await reply(403,'Bağlantı işlemini doğrula.');
    result=action==='save'?await store.connect(member,input):await store.disconnect(owner);
    if(result.ok)await protection.audit('member/'+owner,action,req).catch(()=>{});
   }else if(op==='sync'){
    if(Object.keys(input).length)return await reply(400,'Güncelleme yalnızca bağlı mağaza için yapılabilir.');
    result=await store.sync(member);
   }else{
    if(!validPrice(input))return await reply(400,'Barkodu, tutarı, KDV oranını ve tarihi kontrol et.');
    result=await store.cost(owner,input);
   }
   if(result.conflict)return await reply(409,result.conflict);
   return await send(req,res,200,{ok:true});
  }catch(e){
   return await reply(e.code==='CAP'||e.code==='TY_RATE'?429:e.code==='TY_AUTH'?422:503,publicError(e));
  }
 };
}
module.exports={createNative};
