/* Shared by the landing page, member settings, checkout and the private dashboard. */
(function(){
  'use strict';
  const tag=document.currentScript;
  const area=tag?.dataset.private;
  const expected=tag?.dataset.view || '';
  const request=window.fetch.bind(window);
  // Older mobile browsers can cancel a request but lack AbortSignal.timeout().
  function deadline(ms){
    if(typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout==='function')return AbortSignal.timeout(ms);
    const controller=new AbortController();
    setTimeout(()=>controller.abort(),ms);
    return controller.signal;
  }
  let bus, leaving=false, signingOut=false, seq=0, checking=false, needsCheck=false;
  const notify=(name,value)=>window.dispatchEvent(new CustomEvent(name,{detail:value}));
  function clearOldIdentity(){
    for(const storage of ['sessionStorage','localStorage']){
      try{
        for(const k of ['kp_user','kp_users','kp_inapp','kp_lastview']) window[storage].removeItem(k);
      }catch{}
    }
  }
  clearOldIdentity();
  if(area){
    const style=document.createElement('style');
    style.textContent='html[data-kh-locked] body,html[data-kh-locked] body *{visibility:hidden!important;pointer-events:none!important}html[data-kh-locked]::before{content:attr(data-kh-locked);display:block;text-align:center;color:#354254;background:#f6f8fa;font:16px system-ui;position:fixed;inset:0;z-index:2147483647;padding-top:25vh}';
    document.head.appendChild(style);
  }
  function lock(message='Oturum kontrol ediliyor…'){
    if(!area)return;
    document.documentElement.setAttribute('data-kh-locked',message);
    if(document.body)document.body.inert=true;
  }
  function unlock(){
    if(leaving||signingOut)return;
    document.documentElement.removeAttribute('data-kh-locked');
    if(document.body)document.body.inert=false;
  }
  function scrub(){
    clearOldIdentity();
    notify('kh-reset');
    for(const el of document.querySelectorAll('#identity,#user-av,#user-name'))el.textContent='';
    for(const el of document.querySelectorAll(area?'input,textarea':'#auth-overlay input')){
      if(el.type==='checkbox'||el.type==='radio')el.checked=false;
      else if(!['button','submit','hidden'].includes(el.type))el.value='';
    }
  }
  function broadcast(name){
    try{localStorage.setItem(name,String(Date.now()))}catch{}
    try{bus?.postMessage(name)}catch{}
  }
  function leave(url){
    if(leaving)return;
    leaving=true;++seq;
    lock('Yönlendiriliyorsunuz…');scrub();
    location.replace(url);
  }
  function changed(name){
    if(leaving || !['kh-login','kh-exit'].includes(name))return;
    ++seq;scrub();
    if(name==='kh-exit'){leave('/');return}
    if(area){leave('/panel');return}
    void check();
  }
  try{
    bus=new BroadcastChannel('kh-member-events');
    bus.addEventListener('message',e=>changed(e.data));
  }catch{}
  window.addEventListener('storage',e=>changed(e.key));
  let dismissed;
  function securityNotice(alert){
    if(area!=='panel'&&area!=='billing')return;
    const old=document.getElementById?.('kh-security-alert');
    const device=alert?.kind==='newDevice';
    const security=device&&area==='billing'&&location.pathname==='/uyelik'&&document.getElementById('security-link');
    if(!alert||dismissed===alert.id||(device&&!security)){old?.remove();return}
    if(old?.dataset?.id===alert.id)return;
    old?.remove();
    const wrap=document.createElement('div'),a=document.createElement('a'),close=document.createElement('button');
    wrap.id='kh-security-alert';wrap.dataset.id=alert.id;wrap.setAttribute('role','status');
    if(security){
      wrap.style.cssText='margin:10px 18px 14px;padding:8px 10px 8px 14px;border-radius:10px;background:#fff6e6;color:#774308;font:500 13px/1.5 system-ui;display:flex;align-items:center;gap:8px;overflow-wrap:anywhere';
    }else wrap.style.cssText='position:fixed;bottom:16px;right:14px;max-width:min(390px,calc(100vw - 28px));padding:14px 16px;border-radius:14px;box-shadow:0 6px 28px #182e4133;background:#fff2de;color:#763e05;font:600 14px/1.5 system-ui;display:flex;align-items:center;gap:14px;box-sizing:border-box;z-index:99999';
    a.href='/hesap-guvenligi';a.textContent=alert.message+'. Güvenlik hareketlerini incele →';
    a.style.cssText='color:inherit;text-decoration:underline;text-underline-offset:3px';
    close.setAttribute('aria-label','Bildirimi kapat');close.type='button';close.textContent='×';
    close.style.cssText='font:22px system-ui;background:none;border:0;color:inherit;cursor:pointer;padding:6px';
    close.onclick=()=>{dismissed=alert.id;wrap.remove()};
    wrap.append(a,close);
    if(security){
      a.href=security.href;
      a.addEventListener('click',()=>{a.href=security.href});
      a.style.cssText+=';flex:1;min-width:0;text-decoration:none';
      const action=document.createElement('strong');
      action.style.cssText='display:block;text-decoration:underline;text-underline-offset:3px';
      action.textContent='Güvenlik hareketlerini incele →';
      a.textContent=alert.message+'. ';
      a.append(action);
      security.after(wrap);
    }else document.body.appendChild(wrap);
  }
  async function check(){
    if(leaving||signingOut||document.hidden)return;
    if(checking){needsCheck=true;return}
    checking=true;
    const ticket=++seq;
    try{
      const r=await request('/api/member/durum',{headers:expected?{'X-KH-View':expected}:{},cache:'no-store',credentials:'same-origin',signal:deadline(9000)});
      if(r.status===409&&r.headers.get('X-KH-Session')==='changed'){leave('/');return}
      if(!r.ok)throw Error();
      const state=await r.json();
      if(ticket!==seq||leaving||signingOut)return;
      if(!area){notify('kh-status',state);return}
      if(state.active!==true){leave('/');return}
      if(state.view!==expected){leave('/panel');return}
      if(area==='panel'&&!state.panelAccess){leave('/odeme');return}
      if((area==='billing'||area==='checkout')&&state.panelAccess&&location.pathname==='/odeme'){leave('/panel?ekran=baglanti');return}
      securityNotice(state.notice);
      if(!document.hidden)unlock();
    }catch{
      if(ticket!==seq||leaving||signingOut)return;
      if(!area)notify('kh-status',{active:false,unavailable:true});
      else if(document.documentElement.hasAttribute('data-kh-locked')){
        lock('Oturum kontrol edilemedi. Bağlantı sağlanınca yeniden denenecek.');
        setTimeout(check,5000);
      }
    }finally{
      checking=false;
      if(needsCheck){needsCheck=false;void check()}
    }
  }
  async function logout(){
    if(signingOut||leaving)return;
    signingOut=true;++seq;
    lock('Çıkış yapılıyor…');
    if(!area)notify('kh-reset');
    const headers={'Content-Type':'application/json'};
    if(expected)headers['X-KH-View']=expected;
    try{
      const r=await request('/api/member/cikis',{method:'POST',credentials:'same-origin',cache:'no-store',keepalive:true,
        headers,body:'{}',signal:deadline(12000)});
      if(r.status===409 && r.headers.get('X-KH-Session')==='changed'){leave('/');return}
      if(r.status!==401&&(!r.ok||(await r.json()).ok!==true))throw Error();
      broadcast('kh-exit');leave('/');
    }catch{
      signingOut=false;
      if(!leaving){
        window.alert('Çıkış doğrulanamadı. İnternet bağlantınızı kontrol edip tekrar çıkış yapın.');
        if(area)unlock();
        void check();
      }
    }
  }
  // A suspended tab must never send the previous account's edits into a new account.
  if(area&&expected){
    window.fetch=async(input,init)=>{
      const u=new URL(input instanceof Request ? input.url : String(input),location.href);
      if(u.origin!==location.origin||!/^\/(?:_api|api)\//.test(u.pathname))return request(input,init);
      if(leaving||signingOut)throw new DOMException('Oturum kapandı','AbortError');
      const headers=new Headers(init?.headers??(input instanceof Request?input.headers:undefined));
      headers.set('X-KH-View',expected);
      if(area==='panel'&&(u.pathname==='/_api/connection'||u.pathname==='/api/satici/connection')&&init?.method?.toUpperCase()==='POST'){
        const action=JSON.parse(init.body).action;
        const ticket=await window.khConfirmOperation?.(action);
        if(!ticket||leaving||signingOut)return Response.json({error:'İşlem iptal edildi. Bağlantı değişmedi.'},{status:403});
        headers.set('X-KH-Confirm',ticket);
      }
      const r=await request(input,{...init,headers});
      if(r.headers.get('X-KH-Session')==='changed')leave('/');
      else if(r.status===401&&u.pathname==='/api/member/oturum')leave('/');
      else if((r.status===401||r.status===403)&&(u.pathname.startsWith('/_api/')||u.pathname.startsWith('/api/satici/')))void check();
      if(leaving||signingOut)throw new DOMException('Oturum kapandı','AbortError');
      return r;
    };
  }
  window.KHMember=Object.freeze({logout,check,broadcast,leave});
  window.addEventListener('pagehide',()=>{++seq;lock();scrub()});
  window.addEventListener('pageshow',e=>{
    if(e.persisted){
      if(area){lock();location.reload();return}
      leaving=false;signingOut=false;scrub();void check();
    }
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){++seq;lock();return}
    void check();
  });
  window.addEventListener('focus',check);
  window.addEventListener('online',check);
  if(area){
    window.addEventListener('DOMContentLoaded',check,{once:true});
    setInterval(check,45000);
  }
})();
