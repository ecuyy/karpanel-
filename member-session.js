/* Shared by the landing page, member settings, checkout and the private dashboard. */
(function(){
  'use strict';
  const tag=document.currentScript;
  const area=tag?.dataset.private;
  const expected=tag?.dataset.view || '';
  const request=window.fetch.bind(window);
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
  async function check(){
    if(leaving||signingOut||document.hidden)return;
    if(checking){needsCheck=true;return}
    checking=true;
    const ticket=++seq;
    try{
      const r=await request('/api/member/durum',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(9000)});
      if(!r.ok)throw Error();
      const state=await r.json();
      if(ticket!==seq||leaving||signingOut)return;
      if(!area){notify('kh-status',state);return}
      if(state.active!==true){leave('/');return}
      if(state.view!==expected){leave('/panel');return}
      if(area==='panel'&&!state.panelAccess){leave('/odeme');return}
      if((area==='billing'||area==='checkout')&&state.panelAccess&&location.pathname==='/odeme'){leave('/panel');return}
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
        headers,body:'{}',signal:AbortSignal.timeout(12000)});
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
      const r=await request(input,{...init,headers});
      if(r.headers.get('X-KH-Session')==='changed')leave('/');
      else if(r.status===401&&u.pathname==='/api/member/oturum')leave('/');
      else if((r.status===401||r.status===403)&&u.pathname.startsWith('/_api/'))void check();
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
