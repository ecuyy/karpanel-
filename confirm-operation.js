/* This prompt only sends the account password and optional code to KomisyonHesap. */
(()=>{
 'use strict';
 let busy=false;
 window.khConfirmOperation=async function(action){
  if(busy||!['save','disconnect'].includes(action))return null;
  busy=true;
  const modal=document.createElement('dialog');
  modal.setAttribute('aria-labelledby','kh-confirm-title');
  modal.style.cssText='color:#142b44;background:white;border:0;border-radius:20px;padding:0;width:min(416px,92vw);max-height:94dvh;box-shadow:0 14px 60px #0f26443b';
  modal.innerHTML='<style>dialog#kh-confirm::backdrop{background:#0d213477;backdrop-filter:blur(3px)}#kh-confirm form{font:14px/1.5 system-ui,sans-serif;padding:24px;display:grid;gap:14px}#kh-confirm h2{font:700 21px/1.3 system-ui;margin:0}#kh-confirm p{margin:0;color:#546679}#kh-confirm label{font-weight:600}#kh-confirm input{box-sizing:border-box;width:100%;font:16px system-ui;color:#132740;border:1px solid #cbd5e1;background:#f8fafc;padding:12px;border-radius:9px;margin-top:6px}#kh-confirm output{color:#972d2d}#kh-confirm output:empty{display:none}#kh-confirm footer{display:flex;gap:8px}#kh-confirm button{flex:1;cursor:pointer;font:600 14px system-ui;padding:12px;border-radius:10px;border:0;background:#edf2f6;color:#264158}#kh-confirm button[type=submit]{background:#06695d;color:white}#kh-confirm button:disabled{opacity:.6}</style>'+
    '<form method="dialog"><h2 id="kh-confirm-title"></h2><p>İşleme devam etmek için KomisyonHesap şifreni gir. Trendyol mağaza şifreni kullanma.</p>'+
    '<label>KomisyonHesap şifren<input autocomplete="current-password" name="password" type="password" required maxlength="1024" autofocus></label>'+
    '<label hidden>Doğrulama veya kurtarma kodu<input name="code" autocomplete="one-time-code" maxlength="32"></label>'+
    '<output role="alert"></output><footer><button type="button">Vazgeç</button><button type="submit">Doğrula</button></footer></form>';
  modal.id='kh-confirm';
  const form=modal.querySelector('form'),password=form.elements.password,code=form.elements.code,submit=form.querySelector('[type=submit]'),out=form.querySelector('output');
  modal.querySelector('h2').textContent=action==='save'?'Mağaza bağlantısını doğrula':'Bağlantıyı kaldır';
  document.body.appendChild(modal);
  let cancel;
  try{
   return await new Promise(resolve=>{
    const controller=new AbortController();
    const finish=ticket=>{controller.abort();form.reset();if(modal.open)modal.close();resolve(ticket)};
    cancel=()=>finish(null);
    window.addEventListener('kh-reset',cancel,{once:true});
    modal.addEventListener('cancel',cancel,{once:true});
    modal.querySelector('[type=button]').onclick=cancel;
    form.onsubmit=async e=>{
     e.preventDefault();if(submit.disabled)return;
     submit.disabled=true;out.textContent='';
     try{
      const r=await fetch('/api/member/guvenlik',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,password:password.value,code:code.value}),signal:controller.signal});
      const d=await r.json();
      if(r.ok&&d.ticket){finish(d.ticket);return}
      if(d.mfaRequired){code.parentElement.hidden=false;code.required=true;code.value='';code.focus()}
      else{password.value='';password.focus()}
      out.textContent=d.error||'Tekrar deneyin.';
     }catch{if(!controller.signal.aborted)out.textContent='Bağlantıyı kontrol et ve tekrar dene.'}
     finally{submit.disabled=false}
    };
    modal.showModal();
   });
  }finally{if(cancel)window.removeEventListener('kh-reset',cancel);form.reset();modal.remove();busy=false}
 };
})();
