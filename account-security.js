'use strict';
const crypto=require('node:crypto');
const {checkPassword,paidPanelAccess}=require('./member-security');
const token=()=>crypto.randomBytes(32).toString('hex');
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const {device}=require('./security-device');
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length<=1024&&crypto.timingSafeEqual(Buffer.from(hash(a),'hex'),Buffer.from(hash(b),'hex'));
function base32(bytes){
 const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
 let result='',acc=0,bits=0;
 for(const x of bytes){
  acc=(acc<<8)|x;bits+=8;
  while(bits>=5){bits-=5;result+=chars[(acc>>>bits)&31];}
 }
 return bits?result+chars[(acc<<(5-bits))&31]:result;
}
// RFC 4226 / 6238, 30 s step, compatible with standard authenticator apps.
function otp(secret,step,digits=6){
 const n=Buffer.alloc(8);n.writeBigUInt64BE(BigInt(step));
 const digest=crypto.createHmac('sha1',secret).update(n).digest();
 const off=digest[digest.length-1]&15;
 return String((digest.readUInt32BE(off)&0x7fffffff)%10**digits).padStart(digits,'0');
}
const stepNow=()=>Math.floor(Date.now()/30000);
function checkStep(key,value){
 if(typeof value!=='string'||!/^\d{6}$/.test(value))return -1;
 const current=stepNow();
 for(const step of [current,current-1,current+1])if(same(otp(key,step),value))return step;
 return -1;
}
const principal=user=>'member/'+String(user._id);
const authError='Doğrulama kodu geçersiz veya kullanılmış. Yeni kodu ya da bir kurtarma kodunu deneyin.';
const labels={
 login:'Başarılı giriş',join:'Üyelik oluşturuldu',logout:'Çıkış yapıldı',denied:'Hatalı giriş denemesi',reject:'Doğrulama başarısız',
 save:'Mağaza bağlantısı kaydedildi',disconnect:'Mağaza bağlantısı kaldırıldı',factorOn:'İki aşamalı doğrulama açıldı',
 factorOff:'İki aşamalı doğrulama kapatıldı',reset:'Şifre yenilendi',revoke:'Diğer oturumlar kapatıldı',all:'Tüm oturumlar kapatıldı',
 recovery:'Kurtarma kodu kullanıldı',newDevice:'Farklı bir tarayıcı veya cihazdan giriş',blocked:'Mağaza değişikliği engellendi'
};
function createAccountSecurity({getDb,master,adminPassword,adminSessionId,members,adminValid,origin,reply,getBody,expireAdmin,invalidate}){
 const ready=/^[0-9a-f]{64}$/i.test(master||'');
 const collection=name=>getDb().collection(name);
 function factorKey(){
  if(!ready)throw Error('unavailable');
  return Buffer.from(master,'hex');
 }
 function protect(owner,secret){
  const key=factorKey(),iv=crypto.randomBytes(12);
  try{
   const cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
   cipher.setAAD(Buffer.from('kh:totp:1/'+owner));
   const data=Buffer.concat([cipher.update(secret),cipher.final()]);
   return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64');
  }finally{key.fill(0)}
 }
 function recover(owner,box){
  const bytes=Buffer.from(box,'base64'),key=factorKey();
  try{
   if(bytes.length!==48)throw Error('invalid');
   const d=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
   d.setAAD(Buffer.from('kh:totp:1/'+owner));d.setAuthTag(bytes.subarray(12,28));
   return Buffer.concat([d.update(bytes.subarray(28)),d.final()]);
  }finally{key.fill(0)}
 }
 async function indexes(){
  for(const name of ['securityPending','securityEvents','securityConfirmations','securityLimits']){
   await collection(name).createIndex({expiresAt:1},{expireAfterSeconds:0});
  }
  await collection('securityEvents').createIndex({owner:1,createdAt:-1});
 }
 async function limited(scope,id,limit,seconds=600){
  const now=Date.now(),duration=seconds*1000;
  const _id=hash(scope+'/'+id+'/'+Math.floor(now/duration));
  const row=await collection('securityLimits').findOneAndUpdate({_id},{$inc:{count:1},$setOnInsert:{expiresAt:new Date(now+2*duration)}},{upsert:true,returnDocument:'after',includeResultMetadata:false});
  return !row||row.count>limit;
 }
 async function audit(owner,kind,req){
  try{
   const events=collection('securityEvents'),label=device(req);
   if(kind==='login'){
    const known=await events.findOne({owner,device:label,$or:[{kind:'join'},{kind:'login'},{kind:'newDevice'}]});
    if(!known&&await events.findOne({owner,$or:[{kind:'login'},{kind:'join'},{kind:'newDevice'}]}))kind='newDevice';
   }
   await events.insertOne({owner,kind,device:label,createdAt:new Date(),expiresAt:new Date(Date.now()+30*86400000)});
  }catch{console.error('Güvenlik olayı yazılamadı');}
 }
 async function notice(user){
  const event=await collection('securityEvents').findOne({owner:principal(user),createdAt:{$gt:new Date(Date.now()-86400000)},$or:['denied','reject','newDevice','blocked','recovery'].map(kind=>({kind}))},{sort:{createdAt:-1}});
  return event?{id:hash(String(event._id)).slice(0,16),kind:event.kind,message:labels[event.kind]}:null;
 }
 async function verify(owner,input,req){
  const factors=collection('securityFactors'),f=await factors.findOne({_id:owner});
  if(!f)return true;
  if(typeof input!=='string'||input.length>40)return false;
  const code=input.replace(/[\s-]/g,'').toUpperCase();
  if(/^[0-9A-F]{20}$/.test(code)){
   const digest=hash(owner+'/'+code);
   if(!f.backups.some(x=>same(x,digest)))return false;
   const hit=await factors.findOneAndUpdate({_id:owner,stamp:f.stamp},{$set:{backups:f.backups.filter(x=>x!==digest),stamp:token()}});
   if(hit)await audit(owner,'recovery',req);
   return !!hit;
  }
  const key=recover(owner,f.box);
  let step;try{step=checkStep(key,code);}finally{key.fill(0)}
  if(step<0||step<=f.lastStep)return false;
  return !!await factors.findOneAndUpdate({_id:owner,lastStep:f.lastStep,stamp:f.stamp},{$set:{lastStep:step,stamp:token()}});
 }
 async function loginFactor(owner,req,res,code){
  try{
   if(await verify(owner,code,req))return true;
   if(code)await audit(owner,'reject',req);
   reply(res,401,{mfaRequired:true,error:code?authError:'Doğrulama uygulamanızdaki kodu girin.'});
  }catch{reply(res,503,{error:'Doğrulama hizmetine erişilemiyor.'});}
  return false;
 }
 async function consume(req,member,action){
  const grant=req.headers['x-kh-confirm'];
  if(!['disconnect','save'].includes(action)||typeof grant!=='string'||!/^[0-9a-f]{64}$/.test(grant))return false;
  return !!await collection('securityConfirmations').findOneAndDelete({_id:hash(grant),owner:principal(member),action,view:members.viewId(req),expiresAt:{$gt:new Date()}});
 }
 async function handle(req,res,admin){
  const respond=(status,data)=>reply(res,status,data);
  try{
   if(!getDb())throw Error();
   if(!['GET','POST'].includes(req.method))return respond(405,{error:'Geçersiz işlem.'});
   if(req.method==='POST'&&(!origin(req)||req.headers['content-type']?.split(';')[0]!=='application/json'))return respond(403,{error:'İstek doğrulanamadı.'});
   const user=admin?null:await members.member(req);
   if(admin?!await adminValid(req):!user)return respond(401,{error:'Oturum gerekli.'});
   const view=admin?hash('admin-view/'+adminSessionId(req)):members.viewId(req);
   const owner=admin?'admin':principal(user);
   const store=collection(admin?'adminSessions':'memberSessions');
   const session=admin?adminSessionId(req):members.sessionId(req);
   const filter=admin?{keyVersion:hash(adminPassword)}:{email:user.email};
   const factors=collection('securityFactors'),pending=collection('securityPending');
   const factor=await factors.findOne({_id:owner});
   if(req.method==='GET'){
    const sessions=await store.find({...filter,expiresAt:{$gt:new Date()}}).sort({createdAt:-1}).limit(50).toArray();
    const events=await collection('securityEvents').find({owner,expiresAt:{$gt:new Date()}}).sort({createdAt:-1}).limit(15).toArray();
    return respond(200,{view,enabled:!!factor,ready,remaining:factor?.backups.length||0,
     sessions:sessions.map(s=>({current:String(s._id)===session,device:s.device||'Tarayıcı',createdAt:s.createdAt||null})),
     events:events.map(e=>({title:labels[e.kind]||'Hesap hareketi',createdAt:e.createdAt,device:e.device,alert:['denied','reject','newDevice','blocked','recovery'].includes(e.kind)}))});
   }
   if(req.headers['x-kh-view']!==view)return respond(409,{error:'Oturum değişti. Sayfayı yenileyin.'});
   if(!members.allow(req,'confirm/'+owner,12)||await limited('verify',owner,10))return respond(429,{error:'Çok fazla deneme. Biraz sonra tekrar deneyin.'});
   const body=await getBody(req),act=body.action;
   if(!['start','enable','disable','others','all','save','disconnect'].includes(act))return respond(400,{error:'Geçersiz işlem.'});
   if(['save','disconnect'].includes(act)&&(admin||!paidPanelAccess(user)))return respond(403,{error:'Aktif üyelik gerekli.'});
   if(act==='enable'){
    const record=await pending.findOne({owner,view,expiresAt:{$gt:new Date()}});
    if(!ready||factor||!record)return respond(409,{error:'Kurulumu yeniden başlatın.'});
    const key=recover(owner,record.box);
    let step;try{step=checkStep(key,body.code);}finally{key.fill(0)}
    if(step<0){await audit(owner,'reject',req);return respond(400,{error:'Kodu ve telefonunuzun saatini kontrol edin.'});}
    if(!await pending.findOneAndDelete({_id:record._id,owner,view,box:record.box}))return respond(409,{error:'Kurulum yenilendi.'});
    const codes=Array.from({length:8},()=>crypto.randomBytes(10).toString('hex').toUpperCase());
    await factors.insertOne({_id:owner,box:record.box,stamp:token(),lastStep:step,backups:codes.map(x=>hash(owner+'/'+x)),since:new Date()});
    await store.deleteMany({...filter,_id:{$ne:session}});
    await collection('securityConfirmations').deleteMany({owner});
    await audit(owner,'factorOn',req);
    return respond(200,{ok:true,codes:codes.map(x=>x.match(/.{5}/g).join('-'))});
   }
   if(!(admin?same(body.password,adminPassword):await checkPassword(getDb(),user,body.password))){
    await audit(owner,'reject',req);return respond(403,{error:'Hesap şifrenizi kontrol edin.'});
   }
   if(act==='start'){
    if(!ready||factor)return respond(409,{error:'Kurulum kullanılamıyor.'});
    const key=crypto.randomBytes(20);
    try{
     const box=protect(owner,key);
     await pending.updateOne({_id:owner},{$set:{owner,view,box,expiresAt:new Date(Date.now()+600000)}},{upsert:true});
     return respond(200,{ok:true,setup:base32(key)});
    }finally{key.fill(0)}
   }
   if(!await verify(owner,body.code,req)){
    if(body.code)await audit(owner,'reject',req);
    return respond(403,{mfaRequired:true,error:body.code?authError:'Doğrulama kodunuzu girin.'});
   }
   if(act==='save'||act==='disconnect'){
    const ticket=token();
    await collection('securityConfirmations').insertOne({_id:hash(ticket),owner,view,action:act,expiresAt:new Date(Date.now()+90000)});
    return respond(200,{ok:true,ticket});
   }
   if(act==='disable'){
    if(!factor)return respond(409,{error:'İki aşamalı doğrulama zaten kapalı.'});
    await factors.deleteOne({_id:owner,box:factor.box});
    await pending.deleteOne({_id:owner});
   }
   await store.deleteMany(act==='all'?filter:{...filter,_id:{$ne:session}});
   await collection('securityConfirmations').deleteMany({owner});
   await audit(owner,act==='all'?'all':act==='disable'?'factorOff':'revoke',req);
   if(act==='all'){
    if(admin)expireAdmin(res);else{invalidate(req);await members.logout(req,res);}
   }
   return respond(200,{ok:true});
  }catch{respond(503,{error:'İşlem tamamlanamadı. Lütfen tekrar deneyin.'});}
 }
 return {handle,loginFactor,consume,indexes,audit,limited,notice};
}
module.exports={createAccountSecurity,device,otp,base32,principal,same};
