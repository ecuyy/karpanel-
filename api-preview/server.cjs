'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { settings, connectStore, validateCost } = require('./store.cjs');
const { client: trendyol, credentials, IntegrationError } = require('./trendyol.cjs');
const { verifyPassword } = require('../member-security');
const { report } = require('./public/model');
const Book = require('./public/book');
const { createBookStore } = require('./book-store.cjs');
const COOKIE = '__Host-kh_api_test';
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const equal = (a, b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
async function createApp(options = {}) {
  const config = options.config || settings(process.env);
  const backend = config.mode === 'connected' ? options.backend || await connectStore(config) : null;
  const books = backend ? createBookStore(backend.db) : null;
  const origin = new URL(options.origin || process.env.KH_PREVIEW_ORIGIN || process.env.RENDER_EXTERNAL_URL || 'http://localhost:3100').origin;
  if (config.mode === 'connected' && !origin.startsWith('https://') && !origin.startsWith('http://localhost:')) throw Error('Test bağlantısı HTTPS gerektirir');
  const sessions = new Map(), attempts = new Map(), locks = new Set(), lastSync = new Map();
  const clock = options.now || Date.now;
  const apiClient = options.apiClient || trendyol;
  function session(req, res) {
    const now = clock();
    for (const [k, s] of sessions) if (s.expires < now) sessions.delete(k);
    const token = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
    let s = token && /^[a-f0-9]{64}$/.test(token) && sessions.get(hash(token));
    if (!s) {
      if (sessions.size >= 1000) throw new IntegrationError('BUSY', 'Test ortamı yoğun. Daha sonra deneyin.', 503);
      const next = crypto.randomBytes(32).toString('hex');
      s = { csrf: crypto.randomBytes(24).toString('hex'), expires: now + 12 * 3600000, id: hash(next) };
      sessions.set(s.id, s);
      res.setHeader('Set-Cookie', COOKIE + '=' + next + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200');
    }
    return s;
  }
  async function body(req) {
    let bytes = 0;
    const parts = [];
    for await (const part of req) { bytes += part.length; if (bytes > 8192) throw new IntegrationError('BODY_SIZE', 'İstek çok büyük.', 413); parts.push(part); }
    try { const value = JSON.parse(Buffer.concat(parts).toString('utf8')); if (!value || Array.isArray(value) || typeof value !== 'object') throw Error(); return value; }
    catch { throw new IntegrationError('JSON', 'Geçerli JSON gerekli.', 400); }
  }
  async function lock(tenant, fn) {
    if (locks.has(tenant)) throw new IntegrationError('BUSY', 'Bu hesapta bir işlem sürüyor.', 409);
    locks.add(tenant);
    try { return await fn(); } finally { locks.delete(tenant); }
  }
  const files = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'application/javascript'], '/app.css': ['app.css', 'text/css'], '/model.js': ['model.js', 'application/javascript'], '/demo.js': ['demo.js', 'application/javascript'], '/book.js': ['book.js', 'application/javascript'], '/book.css': ['book.css', 'text/css'], '/book-ui.js': ['book-ui.js', 'application/javascript'], '/robots.txt': ['robots.txt', 'text/plain'] };
  async function handle(req, res) {
    const json = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(value)); };
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      const url = new URL(req.url, origin), route = url.pathname;
      if (route === '/health' && req.method === 'GET') return json(200, { ok: true, mode: config.mode });
      if (files[route] && ['GET', 'HEAD'].includes(req.method)) { const [file, mime] = files[route]; res.writeHead(200, { 'Content-Type': mime + '; charset=utf-8' }); return res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(path.join(__dirname, 'public', file))); }
      if (!route.startsWith('/api/')) return json(404, { error: 'Sayfa bulunamadı.' });
      const s = session(req, res);
      if (route === '/api/meta' && req.method === 'GET') return json(200, { mode: config.mode, csrf: s.csrf, authenticated: !!s.tenantId, email: s.email || null, connectedAvailable: !!backend });
      if (config.mode !== 'connected') throw new IntegrationError('DEMO_ONLY', 'Bu önizleme örnek verilerle çalışır. Gerçek API bilgileri kabul edilmez.', 403);
      if (req.method !== 'GET') {
        if (req.method !== 'POST') return json(405, { error: 'Yöntem desteklenmiyor.' });
        if (req.headers.origin !== origin || req.headers['sec-fetch-site'] === 'cross-site' || req.headers['content-type']?.split(';')[0] !== 'application/json' || !equal(req.headers['x-csrf-token'], s.csrf)) throw new IntegrationError('CSRF', 'İstek kaynağı doğrulanamadı.', 403);
      }
      if (route === '/api/login' && req.method === 'POST') {
        const ip = req.socket.remoteAddress || 'unknown', now = clock();
        for (const [key, value] of attempts) if (value.until < now) attempts.delete(key);
        const attempt = attempts.get(ip) || { count: 0, until: now + 10 * 60000 };
        attempt.count++; attempts.set(ip, attempt);
        if (attempt.count > 8 || attempts.size > 2000) throw new IntegrationError('RATE_LIMIT', 'Bir süre sonra tekrar deneyin.', 429);
        const input = await body(req);
        if (typeof input.email !== 'string' || typeof input.password !== 'string' || input.password.length > 1024) throw new IntegrationError('LOGIN', 'Giriş bilgileri doğrulanamadı.', 401);
        const user = await backend.db.collection('users').findOne({ email: input.email.toLowerCase() });
        if (!user || !await verifyPassword(input.password, user.passwordHash)) throw new IntegrationError('LOGIN', 'Giriş bilgileri doğrulanamadı.', 401);
        sessions.delete(s.id);
        const next = session({ headers: {} }, res);
        next.tenantId = String(user._id); next.email = user.email;
        return json(200, { ok: true, csrf: next.csrf });
      }
      if (!s.tenantId) throw new IntegrationError('LOGIN_REQUIRED', 'Test hesabınızla giriş yapın.', 401);
      const store = backend.store, tenantId = s.tenantId;
      if (route === '/api/accounting' && req.method === 'GET') return json(200, await books.read(tenantId));
      if (route === '/api/accounting' && req.method === 'POST') {
        const input = await body(req);
        return await lock(tenantId, async () => json(200, await books.command(tenantId, input, new Date(clock()).toISOString())));
      }
      if (route === '/api/logout' && req.method === 'POST') { sessions.delete(s.id); res.setHeader('Set-Cookie', COOKIE + '=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'); return json(200, { ok: true }); }
      if (route === '/api/connection' && req.method === 'POST') {
        const input = credentials(await body(req));
        return await lock(tenantId, async () => { await apiClient(input).verify(); await store.saveConnection(tenantId, input); return json(200, { connected: true, sellerId: input.sellerId }); });
      }
      if (route === '/api/disconnect' && req.method === 'POST') return await lock(tenantId, async () => { await store.disconnect(tenantId); return json(200, { ok: true }); });
      const connection = await store.connection(tenantId);
      if (!connection) {
        if (route === '/api/dashboard' && req.method === 'GET') return json(200, { mode: config.mode, sellerId: null, products: [], costs: [], orders: [], lastSync: null });
        throw new IntegrationError('NO_CONNECTION', 'Önce Trendyol bağlantısını kurun.', 409);
      }
      const scope = Object.freeze({ tenantId, sellerId: connection.sellerId });
      if (route === '/api/sync' && req.method === 'POST') return await lock(tenantId, async () => {
        if (clock() - (lastSync.get(tenantId) || 0) < 60000) throw new IntegrationError('RATE_LIMIT', 'Yeniden güncellemek için bir dakika bekleyin.', 429);
        lastSync.set(tenantId, clock());
        const end = clock(), start = end - 14 * 86400000;
        const snapshot = await apiClient(store.secret(connection)).snapshot(start, end);
        await store.saveSnapshot(scope, snapshot);
        return json(200, { ok: true, lastSync: snapshot.lastSync, orders: snapshot.orders.length });
      });
      if (route === '/api/costs' && req.method === 'POST') return await lock(tenantId, async () => {
        const input = validateCost(await body(req)), snapshot = await store.snapshot(scope);
        if (!snapshot?.products.some(p => p.barcode === input.barcode)) throw new IntegrationError('PRODUCT', 'Ürün bu mağazada bulunamadı.', 404);
        await store.saveCost(scope, input); return json(200, { ok: true });
      });
      if (route === '/api/dashboard' && req.method === 'GET') {
        const snapshot = await store.snapshot(scope), costs = await store.costs(scope);
        const data = snapshot || { products: [], orders: [], lastSync: null };
        // Expose only classified presentation fields; ciphertext and tenant IDs stay server-side.
        return json(200, { mode: config.mode, sellerId: connection.sellerId, products: data.products, orders: data.orders, costs, lastSync: data.lastSync, coverage: data.coverage, summary: report(data.orders, costs) });
      }
      return json(404, { error: 'İşlem bulunamadı.' });
    } catch (error) {
      const safe = error instanceof IntegrationError || error instanceof Book.BookError;
      return json(safe ? error.status || 400 : 500, { error: safe ? error.message : 'İşlem tamamlanamadı. Test yapılandırmasını kontrol edin.', code: safe ? error.code : 'INTERNAL' });
    }
  }
  return { handle, close: async () => { sessions.clear(); await backend?.close?.(); } };
}
if (require.main === module) createApp().then(app => {
  const server = http.createServer(app.handle);
  server.requestTimeout = 180000; server.headersTimeout = 15000;
  server.listen(Number(process.env.PORT || 3100), '0.0.0.0', () => console.log('KomisyonHesap ayrı test sunucusu hazır'));
  const stop = () => { server.close(async () => { await app.close(); process.exit(0); }); setTimeout(() => process.exit(1), 10000).unref(); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}).catch(() => { console.error('Test sunucusu açılamadı. Ayrı veritabanını, yetkiyi ve ortam ayarlarını doğrulayın.'); process.exit(1); });
module.exports = { createApp };
