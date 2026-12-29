'use strict';
const {createHash,randomBytes,randomInt}=require('node:crypto');
const digest=s=>createHash('sha256').update(s).digest('hex');
const ttl=10*60*1000;
async function sendCode(email,code,key,request){
 if(!key){console.error('KH_OTP missing_key');throw Error('mail unavailable')}
 // A public subject reference is independent of the secret PIN and challenge.
 // It lets a customer find the right message after a resend.
 const letters='ABCDEFGHJKLMNPQRSTUVWXYZ';
 const reference='KH-'+Array.from({length:8},()=>letters[randomInt(letters.length)]).join('');
 const response=await request('https://api.resend.com/emails',{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
  headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
  body:JSON.stringify({from:'KomisyonHesap <info@komisyonhesap.com>',to:[email],
   subject:'KomisyonHesap doğrulama kodu · '+reference,
   text:'KomisyonHesap doğrulama kodun '+code+'.\n\nBu kod 10 dakika geçerli. Kodu kimseyle paylaşma.\nİşlemi sen başlatmadıysan bu e-postayı yok say.'})
 });
 let data;try{data=await response.json()}catch{data=null}
 if(!response.ok||!data?.id){
  // Do not forward or log provider messages, which may include a recipient address.
  const safe=['validation_error','restricted_api_key','invalid_api_key','missing_api_key','rate_limit_exceeded','daily_quota_exceeded','monthly_quota_exceeded','email_above_quota','invalid_from_address','invalid_to_address','application_error','internal_server_error'];
  console.error('KH_OTP provider',Number(response.status)||0,safe.includes(data?.name)?data.name:'unconfirmed');
  throw Error('mail unavailable');
 }
 if(process.env.RENDER_GIT_COMMIT)console.log('KH_OTP accepted',reference);
 return reference;
}
async function verify({db,limited,email,scope,body,deliver,finish}){
 const owner=digest(scope+'/'+email);
 const table=db.collection('emailChallenges');
 const invalid={status:422,error:'Kod geçersiz veya süresi doldu. Son gelen kodu kullan ya da yeni kod iste.'};
 if(!finish){
  const last=await table.findOne({_id:owner});
  if(last&&Date.now()-new Date(last.sentAt).getTime()<60000)return {status:429,error:'Yeni kod için bir dakika bekle.'};
  if(await limited('mail-minute',owner,1,60)||await limited('mail-hour',owner,5,3600)||await limited('mail-day','registration',80,86400))
   return {status:429,error:'Doğrulama gönderim sınırına ulaşıldı. Lütfen daha sonra tekrar dene.'};
  const challenge=randomBytes(24).toString('hex'),code=String(randomInt(100000,1000000));
  // The high-entropy part remains only with the submitting form. No password or plaintext code in the challenge.
  const stamp=digest(challenge),proof=digest(owner+'/'+challenge+'/'+code);
  const pending={stamp,proof,tries:0,sentAt:new Date(),expiresAt:new Date(Date.now()+ttl)};
  // Keep the current challenge intact if a resend is refused or interrupted.
  const active=last && last.expiresAt>new Date() && last.tries<5;
  if(!active)await table.updateOne({_id:owner},{$set:pending},{upsert:true});
  let reference;
  try{reference=await deliver(email,code)}
  catch(err){
   if(!active)await table.deleteOne({_id:owner,stamp});
   if(err?.message!=='mail unavailable')console.error('KH_OTP',err?.name==='TimeoutError'?'timeout':'send_failed');
   const error=active?'Yeni kod gönderilemedi. Süresi dolmadıysa önceki kodunu kullanabilirsin.':'Kod gönderilemedi. Adresini kontrol edip bir dakika sonra tekrar dene.';
   return {status:503,error};
  }
  if(active){
   const saved=await table.updateOne({_id:owner,stamp:last.stamp},{$set:pending});
   if(saved.matchedCount===0)return {status:409,error:'Doğrulama isteği değişti. Son açık sekmeyi kontrol et.'};
  }
  const reply={status:202,verifyEmail:true,challenge};
  if(typeof reference==='string'&&/^KH-[A-Z]{8}$/.test(reference))reply.reference=reference;
  return reply;
 }
 const {challenge,code}=body;
 if(typeof challenge!=='string'||!/^[a-f0-9]{48}$/.test(challenge)||typeof code!=='string'||!/^\d{6}$/.test(code))return invalid;
 const stamp=digest(challenge),q={_id:owner,stamp,expiresAt:{$gt:new Date()}};
 const row=await table.findOneAndUpdate({...q,tries:{$lt:5}},{$inc:{tries:1}},{returnDocument:'after',includeResultMetadata:false});
 if(!row)return invalid;
 const used=await table.findOneAndDelete({...q,proof:digest(owner+'/'+challenge+'/'+code)});
 return used?{verified:true}:invalid;
}
module.exports={sendCode,verify};
