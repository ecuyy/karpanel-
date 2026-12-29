'use strict';
const {createHash,randomBytes,randomInt}=require('node:crypto');
const digest=s=>createHash('sha256').update(s).digest('hex');
const ttl=10*60*1000;
async function sendCode(email,code,key,request){
 if(!key)throw Error('mail unavailable');
 const response=await request('https://api.resend.com/emails',{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
  headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
  body:JSON.stringify({from:'KomisyonHesap <info@komisyonhesap.com>',to:[email],
   subject:'KomisyonHesap e-posta doğrulaması',
   text:'KomisyonHesap doğrulama kodun '+code+'. Kod 10 dakika geçerlidir. Kodu kimseyle paylaşma. İşlemi sen başlatmadıysan bu e-postayı yok say.'})
 });
 if(!response.ok||!(await response.json()).id)throw Error('mail unavailable');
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
  await table.updateOne({_id:owner},{$set:{stamp,proof,tries:0,sentAt:new Date(),expiresAt:new Date(Date.now()+ttl)}},{upsert:true});
  try{await deliver(email,code)}
  catch{
   await table.deleteOne({_id:owner,stamp});
   return {status:503,error:'Kod gönderilemedi. Adresini kontrol edip bir dakika sonra tekrar dene.'};
  }
  return {status:202,verifyEmail:true,challenge};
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
