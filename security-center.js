(()=>{
 'use strict';
 function requestDeadline(ms){
  if(typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout==='function')return AbortSignal.timeout(ms);
  if(typeof AbortController==='undefined')return undefined;
  const controller=new AbortController();
  setTimeout(()=>controller.abort(),ms);
  return controller.signal;
 }
 const $=id=>document.getElementById(id);
 const root=document.documentElement.dataset,admin=root.area==='admin',url=admin?'/api/admin/guvenlik':'/api/member/guvenlik';
 const modal=$('confirm'),form=$('action'),q=new URLSearchParams(location.search);
 let current,action='',leaving=false,serial=0;
 if(admin){$('brand').href='/admin';$('back').textContent='← Yönetim'}
 else{
  const params=new URLSearchParams();
  if(/^[a-z-]{1,22}$/.test(q.get('ekran')||''))params.set('ekran',q.get('ekran'));
  if(/^[0-4]$/.test(q.get('donem')||''))params.set('donem',q.get('donem'));
  $('back').href='/uyelik'+(params.size?'?'+params:'');
  $('back').textContent='← Hesabım';
 }
 function clear(){
  ++serial;form.reset();$('setup').textContent='';$('error').textContent='';
  $('submit').disabled=false;
 }
 function scrub(){
  leaving=true;clear();if(modal.open)modal.close();current=undefined;
  $('grid').hidden=true;$('events').replaceChildren();$('devices').replaceChildren();$('notice').hidden=true;
 }
 window.addEventListener('kh-reset',scrub);
 window.addEventListener('pagehide',scrub);
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
 const message=(text,alert=false)=>{
  $('notice').hidden=!text;$('notice').textContent=text;$('notice').toggleAttribute('data-alert',alert);
 };
 function line(parent,title,description,at,warn){
  const row=document.createElement('li'),label=document.createElement('div'),heading=document.createElement('b');
  heading.textContent=title;label.append(heading);row.append(label);
  if(description){const d=document.createElement('small');d.textContent=description;label.append(d)}
  if(at){
   const tm=document.createElement('time');
   tm.textContent=new Date(at).toLocaleString('tr-TR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Istanbul'});
   row.append(tm);
  }
  row.toggleAttribute('data-warning',!!warn);$(parent).append(row);
 }
 async function get(body){
  const r=await fetch(url,{method:body?'POST':'GET',cache:'no-store',headers:{'X-KH-View':root.view,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:requestDeadline(14000)});
  if(r.status===401||r.status===409&&r.headers.get('X-KH-Session')==='changed'){
   scrub();location.replace(admin?'/admin':'/?panel=api');throw Error('Oturum sona erdi.');
  }
  const data=await r.json();
  if(!r.ok)throw Error(data.error||'İşlem tamamlanamadı.');
  return data;
 }
 async function render(note=''){
  try{
   const d=await get();if(leaving)return;
   if(d.view!==root.view){location.reload();return}
   current=d;
   $('status').textContent=d.enabled?'Açık':'Kapalı';$('status').toggleAttribute('data-on',d.enabled);
   $('hint').textContent=d.enabled?'Girişlerde doğrulama uygulamanla ürettiğin kod istenir. Kalan kurtarma kodu sayısı '+d.remaining+'.':d.ready?'Hesabını şifrene ek olarak telefonunda üretilen tek kullanımlık bir kodla koru.':'Doğrulama hizmeti şu anda kullanılamıyor.';
   $('toggle').textContent=d.enabled?'Doğrulamayı kapat':'Doğrulamayı aç';
   $('toggle').disabled=!d.ready;$('devices').replaceChildren();$('events').replaceChildren();
   for(const s of d.sessions)line('devices',s.device,s.current?'Bu oturum':'Diğer oturum',s.createdAt);
   for(const s of d.events)line('events',s.title,s.device,s.createdAt,s.alert);
   if(!d.events.length)line('events','Henüz kayıt yok');
   $('others').disabled=d.sessions.length<=1;
   const alert=d.events.find(x=>x.alert&&Date.now()-Date.parse(x.createdAt)<86400000);
   if(note)message(note);
   else if(alert)message(alert.title+'. Bu işlemi tanımıyorsan tüm oturumlardan çık ve şifreni değiştir.',true);
   else message('');
   $('grid').hidden=false;
  }catch(e){if(!leaving)message('Güvenlik bilgileri alınamadı. Lütfen sayfayı yenile.',true)}
 }
 const steps={
  start:['İki aşamalı doğrulamayı aç','Kuruluma başlamak için hesabının şifresini gir.'],
  enable:['Uygulamayı bağla','Telefonunda Google Authenticator veya uyumlu bir uygulama aç. Kurulum anahtarı gir seçeneğiyle KomisyonHesap adı altında aşağıdaki anahtarı ekle. Zamana dayalı kodu seç ve çıkan altı haneyi gir. Anahtarı kimseyle paylaşma.'],
  backup:['Kurtarma kodlarını sakla','Her kod bir kez kullanılabilir. Bu kodları şimdi şifre yöneticine kaydet. Bu ekranı kapattığında kodları tekrar göremezsin. Diğer oturumlar kapatıldı.'],
  disable:['Doğrulamayı kapat','Hesabın yalnızca şifrenle korunacak. Mevcut kurtarma kodların iptal edilecek.'],
  others:['Diğer oturumları kapat','Sadece bu tarayıcıdaki oturum açık kalacak.'],
  all:['Tüm oturumlardan çık','Bu cihaz dahil bütün oturumların kapatılacak.']
 };
 function show(step,secret=''){
  clear();action=step;
  $('title').textContent=steps[step][0];$('text').textContent=steps[step][1];
  $('setup').textContent=secret;$('setup').hidden=!secret;
  const pw=!['backup','enable'].includes(step),code=step==='enable'||(current.enabled&&pw);
  $('pwd').hidden=!pw;$('password').required=pw;$('password').disabled=!pw;
  $('otp').hidden=!code;$('code').required=code;$('code').disabled=!code;
  $('otp').firstChild.textContent=step==='enable'?'Uygulamadaki 6 haneli kod':'Doğrulama veya kurtarma kodu';
  $('submit').textContent=step==='backup'?'Kodları kaydettim':step==='start'?'Devam et':'Onayla';
  $('cancel').hidden=step==='backup';
  if(!modal.open)modal.showModal();
  (pw?$('password'):code?$('code'):$('submit')).focus();
 }
 form.onsubmit=async e=>{
  e.preventDefault();if(leaving||$('submit').disabled)return;
  if(action==='backup'){modal.close();clear();return}
  const own=serial;
  $('submit').disabled=true;$('error').textContent='';
  try{
   const data=await get({action,password:$('password').value,code:$('code').value});
   if(own!==serial||leaving)return;
   if(action==='start'){show('enable',data.setup);return}
   if(action==='enable'){show('backup',data.codes.join('\n'));await render('İki aşamalı doğrulama açık.');return}
   if(action==='all'){
    scrub();if(!admin)window.KHMember.broadcast('kh-exit');location.replace(admin?'/admin':'/');return;
   }
   modal.close();clear();await render(action==='disable'?'İki aşamalı doğrulama kapatıldı.':'Diğer oturumlar kapatıldı.');
  }catch(e){if(own===serial&&!leaving){$('error').textContent=e.message||'Tekrar dene.';$('code').value=''}}
  finally{if(own===serial)$('submit').disabled=false}
 };
 $('cancel').onclick=()=>{if(!$('submit').disabled){modal.close();clear()}};
 modal.oncancel=e=>{if(action==='backup'||$('submit').disabled)e.preventDefault();else clear()};
 $('toggle').onclick=()=>show(current.enabled?'disable':'start');
 $('others').onclick=()=>show('others');$('all').onclick=()=>show('all');
 $('exit').onclick=async()=>{
  if(!admin){await window.KHMember.logout();return}
  try{
   const res=await fetch('/api/admin/cikis',{method:'POST',credentials:'same-origin'});
   if(!res.ok)throw Error();scrub();location.replace('/admin');
  }catch{message('Çıkış doğrulanamadı. Tekrar deneyin.',true)}
 };
 void render();
})();
