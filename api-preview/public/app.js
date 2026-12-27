'use strict';
const $ = id => document.getElementById(id);
const math = window.KHProfit;
const money = n => n == null ? '—' : new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format(n / 100);
const dateText = value => new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'short' }).format(new Date(value));
let data = window.KHDemo(), meta = { mode: 'demo' }, activeTab = 'overview';
const books = window.KHAccounting.create({ el: $, node, money, api, message, mode: () => meta.mode, changed: () => render() });
let messageTimer;
function node(tag, text, cls) { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; }
function message(text, error = false) { clearTimeout(messageTimer); $('message').textContent = text; $('message').className = 'message' + (error ? ' error' : ''); $('message').hidden = false; messageTimer = setTimeout(() => { $('message').hidden = true; }, 12000); }
async function api(route, input) {
  const res = await fetch(route, { method: input === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', headers: input === undefined ? {} : { 'Content-Type': 'application/json', 'X-CSRF-Token': meta.csrf }, body: input === undefined ? undefined : JSON.stringify(input) });
  const value = await res.json();
  if (!res.ok) throw Error(value.error || 'İşlem tamamlanamadı.');
  return value;
}
function period(name) {
  const today = math.day(Date.now()), now = new Date(today + 'T12:00:00+03:00');
  let from = today, to = today;
  if (name === 'yesterday') from = to = math.day(now.getTime() - 86400000);
  if (name === 'week') from = math.day(now.getTime() - 6 * 86400000);
  if (name === 'month') from = today.slice(0, 8) + '01';
  $('from').value = from; $('to').value = to;
  document.querySelectorAll('[data-period]').forEach(b => b.classList.toggle('selected', b.dataset.period === name));
  render();
}
function tab(name) {
  activeTab = name;
  document.querySelectorAll('.tab-panel').forEach(n => { n.hidden = n.id !== name; });
  document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.tab === name));
  const titles = { overview: ['Mağaza özeti', 'Satış, maliyet ve kesintilerini aynı ekranda takip et.', 'Genel bakış'], orders: ['Siparişler', 'Tamamlanan hesapları ve eşleşme bekleyenleri incele.', 'Siparişler'], products: ['Alış fiyatları', 'Ürün maliyetini bir kez gir; satışlarda otomatik kullanılsın.', 'Alış fiyatları'], connection: ['Trendyol bağlantısı', 'Mağazanı bağla, verilerini güvenli test ortamında incele.', 'Bağlantı'], accounting: ['Ön muhasebe', 'Gelir, gider, banka ve cari hesaplarını birlikte takip et.', 'Ön muhasebe'] };
  $('page-title').textContent = titles[name][0]; $('page-subtitle').textContent = titles[name][1]; $('crumb').textContent = titles[name][2];
  $('filters').hidden = !['overview', 'orders', 'accounting'].includes(name);
}
function table(headers) {
  const el = node('table'), head = node('thead'), row = node('tr'), body = node('tbody');
  for (const title of headers) row.append(node('th', title));
  head.append(row); el.append(head, body); return { el, body };
}
function orders(target, rows) {
  target.replaceChildren();
  if (!rows.length) { target.append(node('div', 'Seçilen tarihte sipariş bulunmuyor.', 'empty')); return; }
  const t = table(['SİPARİŞ / ÜRÜN', 'TARİH', 'SATIŞ', 'ALIŞ MALİYETİ', 'KALAN', 'HESAP DURUMU']);
  for (const o of rows) {
    const tr = node('tr'), title = node('td'), total = node('td', money(o.salesGross), 'number'), cost = node('td', money(o.costGross), 'number');
    title.append(node('span', o.orderNumber, 'order-id'), node('span', o.lines.map(l => l.name + (l.quantity > 1 ? ' × ' + l.quantity : '')).join(', '), 'cell-sub'));
    const result = node('td', money(o.grossContribution), 'number ' + (o.grossContribution == null ? 'waiting' : o.grossContribution >= 0 ? 'good' : 'bad'));
    const status = node('td'); status.append(node('span', { matched: 'Eşleşti', pending: 'Bekliyor', excluded: 'İptal' }[o.state], 'status ' + o.state));
    if (o.state === 'pending') status.title = o.missing.join(' · ');
    tr.append(title, node('td', dateText(o.orderDate)), total, cost, result, status); t.body.append(tr);
  }
  target.append(t.el);
}
function chart(rows) {
  const days = new Map();
  for (const o of rows) if (o.state === 'matched') { const d = math.day(o.orderDate); days.set(d, (days.get(d) || 0) + o.grossContribution); }
  const labels = [...days.keys()].sort();
  const box = $('chart'); box.replaceChildren();
  if (!labels.length) { box.append(node('div', 'Bu tarih aralığında henüz hesaplanan sipariş yok.', 'empty')); return; }
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 560 185'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Satış tarihine göre eşleşen siparişlerin KDV dâhil sonucu');
  const add = (tag, attrs, text) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); if (text) n.textContent = text; svg.append(n); return n; };
  const max = Math.max(...days.values(), 100), min = Math.min(...days.values(), 0), range = max - min, y = n => 145 - (n - min) / range * 117;
  for (let i = 0; i < 4; i++) { const value = min + range * i / 3; add('line', { x1: 45, y1: y(value), x2: 550, y2: y(value), class: 'grid-line' }); add('text', { x: 36, y: y(value) + 3, 'text-anchor': 'end' }, (value / 100).toLocaleString('tr-TR', { maximumFractionDigits: 0 })); }
  add('line', { x1: 45, y1: y(0), x2: 550, y2: y(0), class: 'zero-line' });
  const slot = 495 / labels.length, width = Math.min(45, slot * .4);
  labels.forEach((d, i) => { const value = days.get(d), x = 52 + slot * i + slot / 2 - width / 2, top = Math.min(y(value), y(0)), height = Math.max(2, Math.abs(y(value) - y(0))); const bar = add('rect', { x, y: top, width, height, rx: 4, class: value >= 0 ? 'bar-positive' : 'bar-negative' }); const title = document.createElementNS(ns, 'title'); title.textContent = d + ': ' + money(value); bar.append(title); add('text', { x: x + width / 2, y: Math.max(15, top - 8), 'text-anchor': 'middle', class: 'bar-label' }, money(value)); add('text', { x: x + width / 2, y: 169, 'text-anchor': 'middle' }, dateText(d + 'T12:00:00+03:00')); });
  box.append(svg);
}
function productTable() {
  const target = $('product-table'); target.replaceChildren();
  $('product-count').textContent = data.products.length + ' ürün';
  if (!data.products.length) { target.append(node('div', 'Siparişleri güncelledikten sonra ürünler burada görünür.', 'empty')); return; }
  const t = table(['ÜRÜN', 'BARKOD', 'GÜNCEL ALIŞ (KDV DÂHİL)', 'ALIŞ KDV', 'GEÇERLİLİK', '']);
  for (const product of data.products) {
    const c = math.costFor(data.costs, product.barcode, math.day(Date.now()));
    const tr = node('tr'), edit = node('button', c ? 'Düzenle' : 'Alış fiyatı gir', 'edit-cost'); edit.type = 'button'; edit.addEventListener('click', () => editCost(product));
    const action = node('td'); action.append(edit);
    tr.append(node('td', product.name, 'order-id'), node('td', product.barcode), node('td', c ? money(c.unitGross) : 'Eksik', c ? 'number' : 'waiting'), node('td', c ? '%' + c.vatRate : '—'), node('td', c ? c.validFrom : '—'), action); t.body.append(tr);
  }
  target.append(t.el);
}
function editCost(product) {
  const c = math.costFor(data.costs, product.barcode, math.day(Date.now()));
  $('cost-name').textContent = product.name; $('cost-barcode').value = product.barcode;
  $('cost-price').value = c ? (c.unitGross / 100).toFixed(2) : '';
  $('cost-vat').value = c ? c.vatRate : product.vatRate ?? 20;
  $('cost-date').value = math.day(Date.now());
  const history = data.costs.filter(c => c.barcode === product.barcode).sort((a, b) => b.validFrom.localeCompare(a.validFrom));
  $('cost-history').replaceChildren();
  if (history.length) { $('cost-history').append(node('strong', 'Kayıtlı maliyet geçmişi')); for (const h of history) $('cost-history').append(node('div', h.validFrom + ' itibarıyla ' + money(h.unitGross) + ' · KDV %' + h.vatRate)); }
  $('cost-dialog').showModal();
}
function render() {
  const from = $('from').value, to = $('to').value;
  if (!math.validDate(from) || !math.validDate(to) || from > to) return message('Geçerli bir başlangıç ve bitiş tarihi seç.', true);
  const r = math.report(data.orders, data.costs, { from, to });
  const rows = [...r.rows].sort((a, b) => b.orderDate.localeCompare(a.orderDate));
  $('sales-total').textContent = money(r.salesGross); $('profit-total').textContent = money(r.grossContribution); $('profit-total').classList.toggle('bad', r.grossContribution < 0);
  $('profit-scope').textContent = r.matchedCount ? r.matchedCount + ' eşleşen sipariş · genel giderler hariç' : 'Kayıtlar eşleşince gösterilir';
  $('matched-count').textContent = r.matchedCount; $('pending-count').textContent = r.pendingCount; $('nav-orders').textContent = data.orders.length;
  const percentage = r.matchedCount + r.pendingCount ? Math.round(100 * r.matchedCount / (r.matchedCount + r.pendingCount)) : 0;
  $('coverage-percent').textContent = '%' + percentage; $('coverage-meter').value = percentage;
  $('check-matched').textContent = r.matchedCount; $('check-pending').textContent = r.pendingCount; $('check-excluded').textContent = r.excludedCount;
  $('pending-summary').textContent = r.pendingCount + ' sipariş';
  $('pending-detail').replaceChildren();
  for (const order of rows.filter(o => o.state === 'pending')) { const n = node('div', null, 'pending-row'); n.append(node('strong', order.orderNumber), node('span', order.missing.join(' · '))); $('pending-detail').append(n); }
  orders($('recent-orders'), rows.slice(0, 5)); orders($('all-orders'), rows); chart(rows); productTable();
  books.render({ from, to });
  $('sync-stamp').textContent = data.lastSync ? (meta.mode === 'demo' ? 'Örnek hesap: ' : 'Son aktarım: ') + new Date(data.lastSync).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : meta.mode === 'demo' ? 'Örnek veri seti' : 'Henüz aktarım yok';
  if (meta.mode === 'connected') {
    $('shop-name').textContent = data.sellerId ? 'Mağaza ' + data.sellerId : 'Mağaza bağlanmadı'; $('shop-sub').textContent = 'Ayrı test hesabı · TRY';
    $('connection-badge').textContent = data.sellerId ? 'Bağlandı' : 'Bağlanmadı'; $('disconnect').hidden = !data.sellerId;
  }
}
document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => tab(b.dataset.tab)));
document.querySelectorAll('[data-period]').forEach(b => b.addEventListener('click', () => period(b.dataset.period)));
$('apply-filter').addEventListener('click', () => { document.querySelectorAll('[data-period]').forEach(b => b.classList.remove('selected')); render(); });
$('close-cost').addEventListener('click', () => $('cost-dialog').close());
$('cost-form').addEventListener('submit', async e => {
  e.preventDefault(); const button = e.submitter; button.disabled = true;
  try {
    const price = $('cost-price').value;
    if (!price || !Number.isFinite(Number(price))) throw Error('Geçerli bir fiyat gir.');
    const cost = { barcode: $('cost-barcode').value, unitGross: math.cents(Number(price)), vatRate: Number($('cost-vat').value), validFrom: $('cost-date').value };
    if (!math.validDate(cost.validFrom)) throw Error('Geçerli bir tarih gir.');
    if (meta.mode === 'connected') { await api('/api/costs', cost); data = await api('/api/dashboard'); }
    else { const index = data.costs.findIndex(c => c.barcode === cost.barcode && c.validFrom === cost.validFrom); if (index === -1) data.costs.push(cost); else data.costs[index] = cost; }
    $('cost-dialog').close(); render(); message(meta.mode === 'demo' ? 'Örnek alış fiyatı güncellendi. Hesaplar seçtiğin tarihten itibaren yenilendi.' : 'Alış fiyatı kaydedildi.');
  } catch (err) { message(err.message, true); } finally { button.disabled = false; }
});
$('refresh').addEventListener('click', async () => {
  $('refresh').disabled = true;
  try { if (meta.mode === 'connected') { await api('/api/sync', {}); data = await api('/api/dashboard'); } else { data.lastSync = new Date().toISOString(); } render(); message(meta.mode === 'demo' ? 'Örnek kayıtlar yeniden hesaplandı. Gerçek Trendyol bağlantısı yapılmadı.' : 'Siparişler ve finans kayıtları güncellendi.'); }
  catch (err) { message(err.message, true); } finally { $('refresh').disabled = false; }
});
$('connection-form').addEventListener('submit', async e => {
  e.preventDefault(); $('connect').disabled = true;
  try { await api('/api/connection', { sellerId: $('seller-id').value.trim(), apiKey: $('api-key').value.trim(), apiSecret: $('api-secret').value.trim() }); data = await api('/api/dashboard'); render(); message('Bağlantı doğrulandı. Güncelle düğmesiyle siparişleri alabilirsin.'); }
  catch (err) { message(err.message, true); } finally { $('api-key').value = ''; $('api-secret').value = ''; $('connect').disabled = meta.mode !== 'connected'; }
});
$('disconnect').addEventListener('click', async () => {
  $('disconnect').disabled = true;
  try { await api('/api/disconnect', {}); data = await api('/api/dashboard'); render(); message('Bağlantı kaldırıldı. Sonraki aktarım için yeniden bağlan.'); }
  catch (err) { message(err.message, true); } finally { $('disconnect').disabled = false; }
});
$('login-dialog').addEventListener('cancel', e => e.preventDefault());
$('login-form').addEventListener('submit', async e => {
  e.preventDefault(); e.submitter.disabled = true;
  try { const result = await api('/api/login', { email: $('login-email').value, password: $('login-password').value }); meta.csrf = result.csrf; data = await api('/api/dashboard'); await books.load(); $('login-dialog').close(); render(); }
  catch (err) { $('login-error').textContent = err.message; } finally { $('login-password').value = ''; e.submitter.disabled = false; }
});
async function init() {
  period('week');
  try {
    const response = await fetch('/api/meta', { credentials: 'same-origin', cache: 'no-store' });
    if (response.status === 404) return; // Static, synthetic-data preview. No secrets can be submitted.
    if (!response.ok) throw Error('Test sunucusu yüklenemedi.');
    meta = await response.json();
    if (!['demo', 'connected'].includes(meta.mode)) throw Error('Test modu doğrulanamadı.');
    if (meta.mode === 'connected') {
      data = { mode: 'connected', products: [], costs: [], orders: [], lastSync: null };
      books.clear();
      $('notice').replaceChildren(node('p', 'Ayrı test ortamı · Türkiye / TL · İlk sürüm son 14 günü kapsar. Gerçek kayıtlar yalnızca test hesabında işlenir.'));
      $('connection-help').textContent = 'Bilgiler bağlantı doğrulandıktan sonra şifreli kaydedilir. Kaydedilmiş API anahtarları bu ekranda yeniden gösterilmez.';
      for (const id of ['seller-id', 'api-key', 'api-secret', 'connect']) $(id).disabled = false;
      render();
      if (!meta.authenticated) $('login-dialog').showModal(); else { data = await api('/api/dashboard'); await books.load(); render(); }
    }
  } catch (err) { $('refresh').disabled = true; message(err.message, true); }
}
init();
