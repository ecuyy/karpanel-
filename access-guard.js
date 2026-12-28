'use strict';
const crypto=require('node:crypto');
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const actions=new Map([['/api/giris','login'],['/api/admin/giris','admin'],['/api/kayit','signup'],['/api/sifre-sifirla-mail','login']]);
const targets={login:'/?panel=api',signup:'/?kayit=1',admin:'/admin'};
const home=next=>['signup','admin'].includes(next)?next:'login';

function createAccessGuard({getDb,reply,read,origin,members,siteKey,secret,request}){
 const enabled=!!(siteKey&&secret&&/^[a-zA-Z0-9_-]{3,160}$/.test(siteKey));
 const key='__Host-kh_check';
 const stamp=(token,req)=>hash('gate/'+token+'/'+String(req.headers['user-agent']||'').slice(0,400));
 async function valid(req,scope){
  if(!enabled)return true;
  const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(key+'='))?.slice(key.length+1);
  if(!token||!/^[0-9a-f]{64}$/.test(token))return false;
  return !!await getDb().collection('securityConfirmations').findOne({_id:stamp(token,req),purpose:scope,expiresAt:{$gt:new Date()}});
 }
 async function check(req,res,parsed){
  const path=parsed.pathname,challenge=path==='/bot-kontrol',action=actions.get(path);
  if(!challenge&&!(action&&req.method==='POST'))return false;
  if(!challenge){
   // Keep passwords off cross-site requests and cap request sizes before JSON parsing.
   if(!origin(req)){reply(res,403,{error:'İstek kaynağı doğrulanamadı.'});return true}
   if(Number(req.headers['content-length']||0)>16384){reply(res,413,{error:'İstek çok büyük.'});return true}
   if(!enabled)return false;
   if(!await valid(req,action==='admin'?'admin':'member')){
    reply(res,428,{challenge:'/bot-kontrol?next='+action,error:'Güvenlik kontrolü gerekli.'});return true;
   }
   return false;
  }
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Robots-Tag','noindex,nofollow');
  const next=home(parsed.query.next);
  if(!enabled){res.writeHead(303,{Location:targets[next]});res.end();return true}
  if(req.method==='GET'){
   const nonce=crypto.randomBytes(18).toString('base64');
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"' https://challenges.cloudflare.com; style-src 'unsafe-inline'; frame-src https://challenges.cloudflare.com; img-src 'self'; connect-src 'self' https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
   res.end('<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="/assets/panel-icon-v1.svg"><title>Güvenlik kontrolü | KomisyonHesap</title></head>'+
    '<body style="max-width:390px;margin:10vh auto;padding:18px;font:16px/1.5 system-ui;color:#132740;background:#f4f7fb"><img src="/assets/panel-icon-v1.svg" width="48" alt="KomisyonHesap"><h1 style="font-size:25px">Güvenlik kontrolü</h1><p>Bu adımda şifre veya API anahtarı girilmez.</p>'+
    '<div class="cf-turnstile" data-size="flexible" data-sitekey="'+siteKey+'" data-action="'+next+'" data-callback="done"></div><p id="status" role="alert"></p><a href="">Tekrar dene</a> · <a href="/">Ana sayfa</a>'+
    '<script nonce="'+nonce+'">async function done(token){try{const r=await fetch(location.pathname+location.search,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token})});if(!r.ok)throw Error();location.replace((await r.json()).next)}catch{document.getElementById("status").textContent="Kontrol tamamlanamadı. Tekrar deneyin."}}</script>'+
    '<script async defer src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script></body></html>');
   return true;
  }
  if(req.method!=='POST'||!origin(req)||req.headers['content-type']?.split(';')[0]!=='application/json'){reply(res,403,{error:'İstek geçersiz.'});return true}
  if(!members.allow(req,'human-check',12)){reply(res,429,{error:'Tekrar denemeden önce bekleyin.'});return true}
  const body=await read(req);
  if(typeof body.token!=='string'||!body.token||body.token.length>2048){reply(res,400,{error:'Doğrulama gerekli.'});return true}
  const r=await request('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret,response:body.token}),redirect:'error',signal:AbortSignal.timeout(8000)});
  const data=r.ok?await r.json():null;
  if(!data?.success||data.action!==next||!['komisyonhesap.com','www.komisyonhesap.com'].includes(data.hostname)||data.hostname!==req.headers.host){
   reply(res,403,{error:'Doğrulama tamamlanamadı.'});return true;
  }
  const value=crypto.randomBytes(32).toString('hex');
  await getDb().collection('securityConfirmations').insertOne({_id:stamp(value,req),purpose:next==='admin'?'admin':'member',expiresAt:new Date(Date.now()+180000)});
  res.setHeader('Set-Cookie',key+'='+value+'; Path=/; Max-Age=180; HttpOnly; Secure; SameSite=Strict');
  reply(res,200,{next:targets[next]});return true;
 }
 return {enabled,check,valid};
}
module.exports={createAccessGuard};
