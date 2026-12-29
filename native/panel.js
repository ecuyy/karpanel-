(() => {
'use strict';
const $ = id => document.getElementById(id);
function node(tag,text,style) {
  const n=document.createElement(tag);
  if(text!=null)n.textContent=text;
  if(style)n.className=style;
  return n;
}
const paths={
  tiles:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  bag:'M4 7h16l1 14H3z M8 10V6a4 4 0 0 1 8 0v4',
  tag:'M3 3h9l10 10-9 9L3 12z M8 8h.1',
  link:'M14 6l2-2a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0M10 18l-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0M9 15l6-6',
  refresh:'M20 4v6h-6M4 20v-6h6M20 10a8 8 0 0 0-15-2M4 14a8 8 0 0 0 15 2',
  check:'M4 12l5 5L20 6',trend:'M2 18l7-7 4 4 9-10m-7 0h7v7'
};
function icon(name) {
  const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg'), p=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('class','icon');
  p.setAttribute('d',paths[name]);svg.append(p);return svg;
}
document.querySelectorAll('[data-icon]').forEach(n=>n.replaceWith(icon(n.dataset.icon)));
const money=new Intl.NumberFormat('tr-TR',{style:'currency',currency:'TRY'});
const tl=n=>Number.isSafeInteger(n)?money.format(n/100):'—';
const day=d=>String(d||'').slice(0,10);
const trDate=d=>day(d).split('-').reverse().join('.');
const when=d=>new Date(d).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',dateStyle:'short',timeStyle:'short'});
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Istanbul'});
const labels=['Bugün','Dün','Bu hafta','Bu ay','Geçen ay','Son 30 gün'];
const titles={ozet:'Genel bakış',siparisler:'Siparişler',maliyet:'Alış fiyatları',baglanti:'API bağlantısı'};
const states={Mixed:'Farklı paket durumları',Canceled:'İptal',UnSupplied:'Tedarik edilemedi',Created:'Yeni',Picking:'Hazırlanıyor',Preparing:'Hazırlanıyor',Invoiced:'Faturalandı',Shipped:'Yolda',Delivered:'Teslim edildi',AtCollectionPoint:'Teslimat noktasında',Cancelled:'İptal',Returned:'İade',UnDelivered:'Teslim edilemedi',ReadyToShip:'Kargoya hazır',Awaiting:'Bekliyor',UnPacked:'Paket bölündü',Partial:'Kısmi işlem'};
const freightStates={matched:'Kargo faturası eşleşti',waiting:'Kargo faturası bekleniyor',conflict:'Kargo kontrolü gerekiyor'};
let data,view,editing=false,period=5,start,end,orders=[],limit=30,timer,working=false,products=new Map();
function range(index) {
  const d=new Date(today()+'T12:00:00Z');
  if(index===1)d.setUTCDate(d.getUTCDate()-1);
  if(index===4)d.setUTCDate(0);
  const a=new Date(d);
  if(index===2)a.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
  if(index===3||index===4)a.setUTCDate(1);
  if(index===5)a.setUTCDate(d.getUTCDate()-29);
  return [day(a.toISOString()),day(d.toISOString())];
}
function inRange(d){return day(d)>=start&&day(d)<=end}
labels.forEach((label,i)=>{
  const button=node('button',label);
  button.addEventListener('click',()=>{period=i;render()});
  $('periods').append(button);
});
function sum(rows,key) {
  const valid=rows.filter(r=>Number.isSafeInteger(r[key]));
  return valid.length?valid.reduce((s,r)=>s+r[key],0):null;
}
function metric(parent,label,value,note,symbol='',style='') {
  const card=node('div',null,'metric '+style),heading=node('div',label);
  if(symbol)heading.prepend(icon(symbol));
  card.append(heading,node('strong',tl(value),value<0?'loss':''),node('small',note));parent.append(card);
}
function line(parent,label,value,style='') {
  const row=node('div',null,'row '+style);
  row.append(node('span',label),node('b',value));parent.append(row);
}
function table(parent,labels,rows) {
  parent.replaceChildren();
  if(!rows.length){parent.append(node('p','Bu seçimde kayıt yok.','muted'));return}
  const wrap=node('div',null,'table'), t=node('table');
  const header=t.createTHead().insertRow();
  for(const label of labels)header.append(node('th',label));
  const body=t.createTBody();
  for(const values of rows){
    const row=body.insertRow();
    for(const value of values)row.insertCell().textContent=value;
  }
  wrap.append(t);parent.append(wrap);
}
function overview(){
  const active=orders.filter(x=>x.active),done=active.filter(x=>x.delivered);
  const eligible=active.filter(x=>Number.isSafeInteger(x.profit));
  const total=eligible.length, count=active.length, pending=active.filter(x=>x.payout==null).length;
  const totals=$('totals');totals.replaceChildren();
  metric(totals,'Sipariş tutarı',sum(active,'sale'),count+' sipariş · '+pending+' finans bekliyor','bag');
  metric(totals,'Teslim edilen satış',sum(done,'sale'),done.length+' teslim · '+(count-done.length)+' bekliyor','check');
  const profit=sum(eligible,'profit');
  metric(totals,profit<0?'Net zarar':'Net kâr',profit,total+' / '+count+' hesaplandı · Stopaj öncesi','trend','result');
  const deductions=$('deductions');deductions.replaceChildren();
  for(const [key,label] of [['cost','Ürün alış maliyeti'],['fee','Komisyon'],['cargo','Gidiş kargosu'],['returnCargo','İade kargosu'],['service','Hizmet bedeli'],['stop','Stopaj'],['vat','KDV farkı'],['afterTax','Stopaj sonrası kalan']]){
    const group=key==='returnCargo'?orders:active;
    const n=group.filter(x=>Number.isSafeInteger(x[key])).length;
    metric(deductions,label,sum(group,key),n?n+' sipariş':'Kayıt yok');
  }
  const other=$('other');other.replaceChildren();
  const expenses=(data.periodExpenses||[]).filter(x=>inRange(x.day));
  const kinds=new Set(['Kargo itiraz iadeleri','Diğer giderler',...expenses.map(x=>x.kind)]);
  for(const kind of kinds){
    const rows=expenses.filter(x=>x.kind===kind);
    metric(other,kind,sum(rows,'amount'),rows.length+' hareket');
  }
  const checks=$('checks');checks.replaceChildren();
  line(checks,'Teslim edilen siparişler',String(done.length));
  line(checks,'Kargo faturası eşleşen',String(orders.filter(x=>x.freightState==='matched').length));
  line(checks,'Tutar veya eşleşme kontrolü gereken',String(orders.filter(x=>x.issues?.length||x.freightState==='conflict').length));
  line(checks,'Kâr hesabı bekleyen',String(count-total));
  checks.append(node('small','İptal ve iadeler satış toplamına dahil edilmez. Eksik tutarlar sıfır sayılmaz. Yalnızca hesaplanabilen siparişler kâr toplamına girer.'));
  const daily=new Map();
  for(const x of active){
    const d=day(x.date);if(!daily.has(d))daily.set(d,[]);
    daily.get(d).push(x);
  }
  table($('daily'),['Sipariş tarihi','Sipariş','Tutar','Teslim','Finans bekliyor','Net kâr'],Array.from(daily,([d,list])=>[trDate(d),list.length,tl(sum(list,'sale')),list.filter(x=>x.delivered).length,list.filter(x=>x.payout==null).length,tl(sum(list,'profit'))]));
}
function orderCard(o){
  const card=node('article',null,'box order');
  const head=node('div',null,'between');
  head.append(node('b','#'+o.oid),node('span',states[o.status]||o.status,o.delivered?'badge done':'badge'));
  card.append(head,node('small',trDate(o.date)+' · '+o.date.slice(11,16)));
  for(const x of o.lines){
    const row=node('div',null,'product'), product=products.get(x.sku),info=node('div');
    if(/^https:\/\/[a-z0-9.-]+\.(?:dsmcdn|trendyol)\.com\//i.test(product?.image||'')){
      const img=node('img');img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';
      img.addEventListener('error',()=>img.remove());img.src=product.image;row.append(img);
    }
    const name=node('b',x.name||product?.name||x.sku);name.title=name.textContent;
    info.append(name,node('small',x.sku+' · '+x.q+' adet'));
    if(x.cost==null&&x.sku){
      const button=node('button','Alış fiyatı gir','link');
      button.onclick=()=>{location.hash='maliyet';$('cost').elements.sku.value=x.sku;$('cost').elements.since.value=day(o.date);};
      info.append(button);
    }
    row.append(info);card.append(row);
  }
  line(card,'Satış tutarı',tl(o.sale),'strong');
  line(card,'Komisyon',tl(o.fee));
  line(card,'Kargo ücreti',tl(o.cargo));
  if(o.returnCargo!=null)line(card,'İade kargosu',tl(o.returnCargo));
  line(card,'Hizmet bedeli',tl(o.service));
  line(card,'Trendyol’un ödeyeceği tutar',tl(o.payout),'strong');
  line(card,'Ürün alış maliyeti',tl(o.cost));
  const result=node('div',null,'margin '+(o.profit==null?'pending':o.profit<0?'negative':''));
  line(result,'KDV dahil kalan',tl(o.preVat));
  line(result,o.vat<0?'İndirilecek KDV farkı':'Ödenecek KDV farkı',tl(o.vat<0?-o.vat:o.vat));
  line(result,o.profit<0?'KDV hariç zarar':'KDV hariç kâr',tl(o.profit),'strong');
  line(result,'Stopaj',tl(o.stop));
  if(o.afterTax!=null)line(result,'Stopaj sonrası kalan',tl(o.afterTax),'strong');
  if(o.profit==null)result.append(node('small',!o.active?'Satış toplamı dışında':!o.delivered?'Teslimat bekleniyor':o.issues?.length?'Eşleşme kontrolü gerekiyor':o.payout==null?'Finans bekliyor':'Eksik kayıt var'));
  card.append(result);
  const notes=node('details');notes.append(node('summary','Trendyol sipariş kayıtları'));
  if(o.invoiceRefs?.length)notes.append(node('p','Kargo faturaları · '+o.invoiceRefs.join(', ')));
  if(o.missing?.length)notes.append(node('p','Eksik kayıtlar · '+o.missing.join(', ')));
  if(o.issues?.length)notes.append(node('p',o.issues.join(' · '),'loss'));
  notes.append(node('p','Paket · '+[...new Set(o.lines.map(x=>x.pid).filter(Boolean))].join(', ')));
  card.append(node('small',freightStates[o.freightState]||'Kargo kaydı yok',o.freightState==='conflict'?'loss':''),notes);
  return card;
}
function showOrders(){
  const key=$('state').value,q=$('search').value.trim().toLocaleLowerCase('tr');
  const list=orders.filter(o=>{
    if(q&&![o.oid,...o.lines.flatMap(x=>[x.sku,x.name,x.pid])].join(' ').toLocaleLowerCase('tr').includes(q))return false;
    if(key==='active')return o.active;
    if(key==='void')return !o.active;
    if(key==='sent')return o.active&&['Shipped','AtCollectionPoint'].includes(o.status);
    if(key==='done')return o.active&&o.delivered;
    if(key==='open')return o.active&&o.payout==null;
    return key==='all'||o.freightState===key;
  });
  $('count').textContent=list.length?list.length+' sipariş':'Bu seçimde sipariş yok.';
  $('orders').replaceChildren(...list.slice(0,limit).map(orderCard));$('more').hidden=list.length<=limit;
}
$('more').onclick=()=>{limit+=30;showOrders()};
$('search').oninput=$('state').onchange=()=>{limit=30;showOrders()};
function render(){
  if(!data)return;
  const requested=location.hash.slice(1);
  if(requested!=='baglanti'&&view==='baglanti'&&data.connected){editing=false;$('connection').reset()}
  view=data.connected?(Object.hasOwn(titles,requested)?requested:'ozet'):'baglanti';
  $('title').textContent=titles[view];
  for(const id of Object.keys(titles))$(id).hidden=id!==view;
  for(const a of document.querySelectorAll('nav a')){
    if(a.hash==='#'+view)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  }
  $('shop').textContent='TRENDYOL'+(data.connected?'  /  '+data.sellerId:'');
  $('updated').textContent=data.connected&&data.updated?'Son aktarım · '+when(data.updated):'';
  $('sync').hidden=!data.connected||data.available===false;
  const rangeView=view==='ozet'||view==='siparisler';
  $('dates').hidden=!rangeView;
  if(rangeView){
    [start,end]=range(period);
    $('range').textContent=trDate(start)+(start===end?'':' – '+trDate(end));
    Array.from($('periods').children).forEach((n,i)=>n.setAttribute('aria-pressed',String(i===period)));
    orders=(data.orders||[]).filter(o=>inRange(o.date)).sort((a,b)=>b.date.localeCompare(a.date));
    if(view==='ozet')overview();else{limit=30;showOrders()}
  }
  if(view==='maliyet'){
    if(!$('cost').elements.since.value)$('cost').elements.since.value=today();
    $('items').replaceChildren(...Array.from(products.values(),p=>new Option(p.name,p.sku)));
    table($('history'),['Ürün','Barkod','Geçerli tarih','Birim maliyet','KDV'],(data.costs||[]).map(c=>[products.get(c.sku)?.name||'—',c.sku,trDate(c.since),tl(c.unit),c.vat==null?'—':'%'+c.vat]));
  }
  if(view==='baglanti'){
    $('connection').hidden=(data.connected&&!editing)||data.available===false;
    $('edit').hidden=!data.connected||data.available===false;
    $('edit').textContent=editing?'Vazgeç':'API bilgilerini değiştir';
    $('connect').textContent=data.connected?'Anahtarları kaydet':'Mağazayı bağla';
    $('connection').elements.sellerId.readOnly=!!data.connected;
    if(data.connected)$('connection').elements.sellerId.value=data.sellerId;
    $('disconnect').hidden=!data.connected;
    $('connectionTitle').textContent=data.connected?'Bağlı mağaza · '+data.sellerId:'Trendyol mağazanı bağla';
    $('connectionInfo').textContent=data.available===false?'Sunucuda güvenli API bağlantısı henüz yapılandırılmadı. Anahtarlarını burada paylaşma.':'İlk bağlantıda ürünler, siparişler ve finans kayıtları bir kez alınır. Sonraki aktarımları Güncelle düğmesiyle başlatabilirsin.';
  }
  disableActions();
}
window.addEventListener('hashchange',()=>{render();window.scrollTo(0,0)});
function disableActions(){
  const disabled=working||data?.status==='running';
  for(const b of document.querySelectorAll('#sync,form button,#disconnect,#edit'))b.disabled=disabled;
  $('sync').setAttribute('aria-busy',String(disabled));
}
function notice(message,warning=false){
  $('notice').hidden=!message;$('notice').textContent=message||'';
  $('notice').className=warning?'warning':'';
}
async function request(path,body){
  const r=await fetch('/api/satici/'+path,{cache:'no-store',credentials:'same-origin',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const out=await r.json().catch(()=>null);
  if(!r.ok||!out||out.ok===false)throw Error(out?.error||'İşlem tamamlanamadı. Bağlantını kontrol et.');
  return out;
}
function track(stage){
  notice(stage||'Trendyol kayıtları alınıyor…');
  clearTimeout(timer);timer=setTimeout(check,4500);
}
async function check(){
  try{
    const status=await request('status');
    if(status.status==='running'){track(status.stage);return}
    await read();
  }catch{
    notice('Aktarım durumu alınamadı. Kayıtları görmek için sayfayı yenileyebilirsin.',true);
    if(data)data.status='error';
    disableActions();
  }
}
async function read(success=''){
  clearTimeout(timer);
  data=await request('panel');
  products=new Map((data.products||[]).map(p=>[p.sku,p]));
  render();
  if(data.status==='running')track(data.stage);
  else if(data.error||data.failed?.length)notice([data.error,data.failed?.length?'Alınamayan kaynaklar · '+data.failed.join(', '):''].filter(Boolean).join(' '),true);
  else notice(success);
}
async function save(path,body,success,form){
  if(working||data?.status==='running')return;
  working=true;disableActions();notice('İşlem sürüyor…');
  try{
    await request(path,body);
    if(form)form.reset();
    if(path==='connection'){editing=false;$('connection').reset();history.replaceState(null,'',body.action==='save'?'#ozet':'#baglanti')}
    await read(success);
  }catch(e){notice(e.message||'İşlem tamamlanamadı.',true)}
  finally{working=false;disableActions()}
}
$('sync').onclick=()=>save('sync',{},'Güncelleme başlatıldı.');
$('edit').onclick=()=>{editing=!editing;$('connection').reset();render()};
$('connection').onsubmit=e=>{
  e.preventDefault();
  const f=e.currentTarget;
  const body=Object.fromEntries(new FormData(f));
  for(const k of ['key','secret','sellerId'])body[k]=body[k].trim();
  if(!body.key||!body.secret){notice('API alanlarını eksiksiz doldur.',true);return}
  f.elements.key.value='';f.elements.secret.value='';
  save('connection',{...body,action:'save'},'Mağaza bağlantısı kaydedildi.',f);
};
$('disconnect').onclick=()=>{
  if(confirm('Bağlantıyı kaldırdığında bu paneldeki API anahtarları ve son aktarım silinir. Alış fiyatları korunur. Devam edilsin mi?'))save('connection',{action:'disconnect'},'Bağlantı kaldırıldı.');
};
$('cost').onsubmit=e=>{
  e.preventDefault();
  const f=e.currentTarget;
  const {sku,unit,vat,since}=Object.fromEntries(new FormData(f));
  const raw=unit.trim().replace(',','.');
  const cents=Math.round(Number(raw)*100);
  if(!sku.trim()||!/^\d+(\.\d{1,2})?$/.test(raw)||!Number.isSafeInteger(cents)||cents<=0){notice('Barkodu ve KDV dahil fiyatı kontrol et.',true);return}
  save('cost',{sku:sku.trim(),unit:cents,vat:Number(vat),since},'Alış fiyatı kaydedildi.',f);
};
read().catch(e=>notice(e.message||'Mağaza açılamadı. Sayfayı yenile.',true));
})();
