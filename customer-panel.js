'use strict';
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { paidPanelAccess } = require('./member-security');

const UPSTREAM = 'https://komisyonhesap-api.floot.app';
const ISSUER = 'https://komisyonhesap.com';
const API = new Map([
  ['auth/session', ['GET']], ['connection', ['GET', 'POST']], ['import', ['GET']],
  ...['badgeWeeks', 'banks', 'directory', 'expenses', 'movements', 'panel', 'panimax', 'vatCancel'].map(p => [p, ['POST']]),
  ...['paymentPlan', 'reportImages', 'showcase'].map(p => [p, ['GET']])
]);
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
function sessionKey(req) {
  const name = '__Host-kh_member=';
  const value = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(name))?.slice(name.length);
  return value && /^[a-f0-9]{64}$/.test(value) ? digest(value) : null;
}
function sameOrigin(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const origin = req.headers.origin;
  return origin ? ['https://komisyonhesap.com', 'https://www.komisyonhesap.com'].includes(origin) : req.headers['sec-fetch-site'] === 'same-origin';
}
async function bodyBytes(req, limit = 1048576) {
  let size = 0; const chunks = [];
  for await (const chunk of req) {
    size += Buffer.byteLength(chunk);
    if (size > limit) throw Object.assign(Error('body_limit'), { status: 413 });
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
function createCustomerPanel({ getDb, members, protection, fetchImpl = globalThis.fetch, enabled = true }) {
  const sessions = new Map(), pending = new Map();
  // The panel cookie is server-side only. Discard it on logout even if the remote service is offline.
  async function endRemote(cookie) {
    if (!cookie) return;
    try {
      await fetchImpl(UPSTREAM+'/_api/auth/logout', {
        method:'POST', headers:{Cookie:cookie, Origin:ISSUER, 'Content-Type':'application/json','sec-fetch-site':'same-origin'},
        body:'{}',redirect:'error',signal:AbortSignal.timeout(4000)
      });
    } catch { /* Remote sessions have their own short expiry. */ }
  }
  function invalidate(req) {
    const key=sessionKey(req);
    if (!key) return;
    const cached=sessions.get(key);
    sessions.delete(key);
    pending.delete(key);
    if (cached) void endRemote(cached.cookie);
    const db=getDb();
    if (db) void db.collection('panelExchangeCodes').deleteMany({sessionKey:key}).catch(()=>{});
  }
  let indexedDb;
  const reply = (res, status, error) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
    res.end(JSON.stringify({ error }));
  };
  async function codes() {
    const db = getDb(); if (!db) throw Error('database_unavailable');
    if (indexedDb !== db) {
      await db.collection('panelExchangeCodes').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      indexedDb = db;
    }
    return db.collection('panelExchangeCodes');
  }
  async function bridge(member, key) {
    const cached = sessions.get(key);
    if (cached && cached.until > Date.now() && cached.subject === String(member._id)) return cached.cookie;
    if (pending.has(key)) return pending.get(key);
    const work = (async () => {
      const code = 'khp_' + crypto.randomBytes(32).toString('hex');
      await (await codes()).insertOne({ _id: digest(code), sessionKey:key, subject: String(member._id), email: member.email, expiresAt: new Date(Date.now() + 60000) });
      const response = await fetchImpl(UPSTREAM + '/_api/memberBridge', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Origin': ISSUER, 'sec-fetch-site': 'same-origin' },
        body: JSON.stringify({ code }), redirect: 'error', signal: AbortSignal.timeout(20000)
      });
      if (!response.ok) throw Error('bridge_failed');
      const cookie = response.headers.get('set-cookie')?.match(/kh_customer_session=[^;\s,]+/)?.[0];
      if (!cookie) throw Error('bridge_session_missing');
      if (pending.get(key)!==work) {
        void endRemote(cookie); throw Error('session_ended');
      }
      sessions.set(key, { cookie, until: Date.now() + 10 * 60000, subject: String(member._id) });
      if (sessions.size > 2000) sessions.delete(sessions.keys().next().value);
      return cookie;
    })();
    pending.set(key, work);
    try { return await work; } finally { pending.delete(key); }
  }
  async function exchange(req, res) {
    if (req.method !== 'POST') return reply(res, 405, 'Yöntem desteklenmiyor.');
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return reply(res, 415, 'Geçersiz istek.');
    if (!members.allow(req, 'customer-panel-exchange', 120)) return reply(res, 429, 'İstek sınırına ulaşıldı.');
    let data; try { data = JSON.parse((await bodyBytes(req, 4096)).toString('utf8')); } catch { return reply(res, 400, 'Geçersiz istek.'); }
    if (typeof data?.code !== 'string' || !/^khp_[a-f0-9]{64}$/.test(data.code)) return reply(res, 401, 'Geçersiz bağlantı.');
    const row = await (await codes()).findOneAndDelete({ _id: digest(data.code), expiresAt: { $gt: new Date() } });
    if (!row) return reply(res, 401, 'Bağlantının süresi doldu.');
    if (row.sessionKey && members.viewId) {
      const login = await getDb().collection('memberSessions').findOne({ _id: row.sessionKey, email: row.email, expiresAt: { $gt: new Date() } });
      if (!login) return reply(res,401,'Oturum sona erdi.');
    }
    const member = await getDb().collection('users').findOne({ email: row.email });
    if (!member || String(member._id) !== row.subject || !paidPanelAccess(member)) return reply(res, 403, 'Aktif ücretli üyelik gerekli.');
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' });
    res.end(JSON.stringify({ subject: row.subject, displayName: String(member.ad || 'KomisyonHesap üyesi').slice(0, 200), active: true }));
  }
  async function proxy(req, res, pathname) {
    const apiPath = pathname.startsWith('/_api/') ? pathname.slice(6) : null;
    const page = pathname === '/panel' || pathname === '/panel/';
    const asset = /^\/_assets\/[A-Za-z0-9_./-]+$/.test(pathname) || /^\/_cdn\/static\/[A-Za-z0-9_./-]+$/.test(pathname);
    if (!page && !asset && apiPath === null) return false;
    if (pathname.includes('..') || pathname.includes('\\') || (apiPath !== null && (!API.has(apiPath) || !API.get(apiPath).includes(req.method)))) {
      reply(res, 404, 'Sayfa bulunamadı.'); return true;
    }
    if ((page || asset) && !['GET', 'HEAD'].includes(req.method)) { reply(res, 405, 'Yöntem desteklenmiyor.'); return true; }
    if (!enabled) { reply(res, 503, 'Panel geçici olarak bakımda. Lütfen daha sonra tekrar deneyin.'); return true; }
    if (req.method === 'POST' && (!sameOrigin(req) || req.headers['content-type']?.split(';')[0] !== 'application/json')) {
      reply(res, 403, 'İstek kaynağı doğrulanamadı.'); return true;
    }
    let member, key, cookie;
    if (!asset) {
      member = await members.member(req); key = sessionKey(req);
      if (!member || !key) {
        if (page) { res.writeHead(303, { Location: '/?panel=api', 'Cache-Control': 'no-store' }); res.end(); }
        else reply(res, 401, 'KomisyonHesap hesabınıza giriş yapın.');
        return true;
      }
      if (!paidPanelAccess(member)) {
        if (page) { res.writeHead(303, { Location: '/odeme', 'Cache-Control': 'no-store' }); res.end(); }
        else reply(res, 403, 'Aktif ücretli üyelik gerekli.');
        return true;
      }
    }
    // New members start on the native panel. Existing accounts keep their previous
    // dashboard until they connect here. The explicit legacy link remains available.
    if (page && process.env.KH_SELLER_DATA_KEY && !new URL(req.url, ISSUER).searchParams.has('klasik')) {
      const first = Date.parse(process.env.KH_SELLER_PANEL_FROM || '');
      const created = new Date(member.kayitTarihi).getTime();
      const activeNative = created >= first || await getDb().collection('khSellerLinks').findOne(
        {_id:String(member._id)}, {projection:{_id:1}}
      );
      if (activeNative) {
        res.writeHead(303,{Location:'/satici-paneli','Cache-Control':'private, no-store'});
        res.end();return true;
      }
    }
    try {
      const changing=apiPath==='connection' && req.method==='POST';
      const body = req.method === 'POST' ? await bodyBytes(req, changing?8192:1048576) : undefined;
      let action;
      if(changing){
        try{action=JSON.parse(body.toString('utf8')).action;}catch{}
        if(!protection||!await protection.consume(req,member,action)){
          if(protection)await protection.audit('member/'+member._id,'blocked',req);
          reply(res,403,'Mağaza işlemini yeniden doğrulayın. Sayfayı yenileyerek tekrar deneyin.');return true;
        }
      }
      if (!asset) {
        cookie = await bridge(member, key);
        if (req.method === 'POST') {
          const active = await members.member(req);
          if (!active || String(active._id) !== String(member._id) || !paidPanelAccess(active)) {
            sessions.delete(key);
            reply(res, active ? 403 : 401, 'Üyelik doğrulanamadı.');
            return true;
          }
        }
      }
      const query = page || asset || apiPath==='connection' ? '' : (req.url || '').match(/\?[^#\r\n]*/)?.[0] || '';
      const headers = { Accept: req.headers.accept || '*/*' };
      if (cookie) headers.Cookie = cookie;
      if (req.method === 'POST') Object.assign(headers, { 'Content-Type': 'application/json', Origin: ISSUER, 'sec-fetch-site': 'same-origin' });
      const response = await fetchImpl(UPSTREAM + (pathname === '/panel/' ? '/panel' : pathname) + query, {
        method: req.method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(45000)
      });
      if(changing){
        body.fill(0);
        await protection.audit('member/'+member._id,response.ok?action:'blocked',req);
      }
      if (response.status === 401 && key) sessions.delete(key);
      if (key && response.ok) {
        const active = await members.member(req);
        if (!active || String(active._id)!==String(member._id) || !paidPanelAccess(active)) {
          await response.body?.cancel().catch(()=>{});
          sessions.delete(key);
          reply(res,active?403:401,'Oturum sona erdi.');return true;
        }
      }
      if (page && !response.ok) throw Error('panel_unavailable');
      const out = { 'Content-Type': response.headers.get('content-type') || 'application/octet-stream', 'Cache-Control': asset ? 'public, max-age=3600' : 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN' };
      // Restrict the credential form to first-party scripts and same-origin API calls.
      if (page) {
        out['X-Frame-Options']='DENY';
        out['Referrer-Policy']='no-referrer';
        out['Content-Security-Policy']="script-src 'self'; script-src-attr 'none'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; frame-src 'none'; worker-src 'self'; img-src 'self' data: blob: https://*.dsmcdn.com https://*.trendyol.com";
      }
      for (const h of ['content-disposition', 'etag']) if (response.headers.has(h)) out[h] = response.headers.get(h);
      if (response.status >= 300 && response.status < 400) {
        const target = new URL(response.headers.get('location') || '/', UPSTREAM);
        if (target.origin !== UPSTREAM) throw Error('unexpected_redirect');
        out.Location = target.pathname === '/' ? '/panel' + target.search : target.pathname + target.search;
      }
      if (page && req.method==='GET' && members.viewId && out['Content-Type'].includes('text/html')) {
        const tag = '<link rel="icon" type="image/svg+xml" sizes="any" href="/assets/panel-icon-v1.svg">'+
          '<script src="/confirm-operation.js"></script><script src="/member-session.js" data-private="panel" data-view="'+members.viewId(req)+'"></script>';
        const html=(await response.text()).replace(/<script\b[^>]*\bsrc=["']https:\/\/floot\.com\/t\.js["'][^>]*>\s*<\/script>/gi,'');
        // Allow precisely the generated stylesheet order, without enabling arbitrary inline script.
        const css=html.match(/<script>(window\.__FLOOT_CSS_ORDER__=\[[^\]]{0,8192}\];?)<\/script>/);
        if(css && /^window\.__FLOOT_CSS_ORDER__=\[\s*(?:"\/_assets\/[\w./-]+\.css"\s*,?\s*)*\];?$/.test(css[1])){
          const digest=crypto.createHash('sha256').update(css[1]).digest('base64');
          out['Content-Security-Policy']=out['Content-Security-Policy'].replace("script-src 'self'","script-src 'self' 'sha256-"+digest+"'");
        }
        delete out.etag;
        res.writeHead(response.status,out);
        res.end(html.replace(/<head\b[^>]*>/i, head=>head+tag));return true;
      }
      res.writeHead(response.status, out);
      if (req.method === 'HEAD' || !response.body || [204, 304].includes(response.status)) res.end();
      else if (typeof res.on === 'function') { Readable.fromWeb(response.body).on('error', () => res.destroy()).pipe(res); }
      else res.end(Buffer.from(await response.arrayBuffer()));
      return true;
    } catch (error) {
      if (page) {
        res.writeHead(503, { 'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'private, no-store', 'X-Robots-Tag':'noindex', 'Retry-After':'10' });
        res.end('<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>KomisyonHesap</title><main style="margin:12vh auto;max-width:480px;font:16px/1.6 system-ui;padding:24px"><h1>Panel şu anda açılamadı</h1><p>Üyeliğiniz doğrulandı. Biraz sonra yeniden deneyin.</p><a href="/panel">Tekrar dene</a> · <a href="/uyelik">Hesabım ve destek</a></main></html>');
        return true;
      }
      reply(res, error.status === 413 ? 413 : 503, error.status === 413 ? 'İstek çok büyük.' : 'API paneline ulaşılamadı. Lütfen tekrar deneyin.');
      return true;
    }
  }
  // Native seller routes use the existing paid session and never create a bridge session.
  const native = require('./native/router').createNative({
    getDb, members, protection, enabled, sameOrigin, bodyBytes, master: process.env.KH_SELLER_DATA_KEY
  });
  async function customerPanel(req, res, pathname) {
    try {
      if (await native(req,res,pathname)) return true;
      if (pathname === '/api/customer-panel/exchange') { await exchange(req, res); return true; }
      return await proxy(req, res, pathname);
    } catch {
      reply(res, 503, 'Üyelik doğrulanamadı. Lütfen tekrar deneyin.');
      return true;
    }
  }
  customerPanel.invalidate=invalidate;
  return customerPanel;
}
module.exports = { createCustomerPanel, UPSTREAM, sessionKey, sameOrigin };
