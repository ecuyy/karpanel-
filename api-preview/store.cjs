'use strict';
const { createVault } = require('./vault.cjs');
const { IntegrationError } = require('./trendyol.cjs');
const { amount, validDate } = require('./public/model');
function settings(env) {
  const mode = env.KH_PREVIEW_MODE || 'demo';
  if (!['demo', 'connected'].includes(mode)) throw Error('Geçersiz test modu');
  if (['MONGO_URI', 'ADMIN_SIFRE', 'IYZICO_API_KEY', 'IYZICO_SECRET', 'RESEND_API_KEY'].some(k => env[k])) throw Error('Test servisi canlı ortam değişkenlerini kullanamaz');
  if (mode === 'demo') return { mode };
  const name = env.KH_PREVIEW_DB_NAME;
  if (!/^kh_api_test_[a-z0-9_]{1,40}$/.test(name || '') || !env.KH_PREVIEW_MONGO_URI || env.KH_PREVIEW_LIVE_ENABLED !== 'true') throw Error('Ayrı test veritabanı ve açık API izni gerekli');
  const uri = new URL(env.KH_PREVIEW_MONGO_URI);
  if (!['mongodb:', 'mongodb+srv:'].includes(uri.protocol) || decodeURIComponent(uri.pathname.slice(1)) !== name || uri.searchParams.get('tls') === 'false' || uri.searchParams.has('tlsInsecure') || uri.searchParams.has('tlsAllowInvalidCertificates') || uri.searchParams.has('tlsAllowInvalidHostnames')) throw Error('Test veritabanı adresini ve TLS ayarını doğrulayın');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.KH_PREVIEW_TEST_EMAIL || '') || !/^scrypt\$16384\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(env.KH_PREVIEW_TEST_PASSWORD_HASH || '')) throw Error('Ayrı test hesabı gerekli');
  return { mode, name, uri: env.KH_PREVIEW_MONGO_URI, email: env.KH_PREVIEW_TEST_EMAIL.toLowerCase(), passwordHash: env.KH_PREVIEW_TEST_PASSWORD_HASH, vault: createVault(env.KH_PREVIEW_CREDENTIAL_KEY) };
}
function validateCost(input) {
  if (!input || typeof input.barcode !== 'string' || !/^[^\x00-\x1f]{1,128}$/.test(input.barcode) || !amount(input.unitGross) || ![0, 1, 10, 20].includes(input.vatRate) || !validDate(input.validFrom)) throw new IntegrationError('INVALID_COST', 'Alış fiyatı, KDV oranı ve geçerlilik tarihini kontrol edin.', 400);
  return { barcode: input.barcode, unitGross: input.unitGross, vatRate: input.vatRate, validFrom: input.validFrom };
}
function scopedStore(db, vault) {
  function tenant(value) {
    if (!value || typeof value.tenantId !== 'string' || !value.tenantId || !/^[1-9][0-9]{0,15}$/.test(value.sellerId || '')) throw Error('İşletme kapsamı eksik');
    return { tenantId: value.tenantId, sellerId: value.sellerId };
  }
  return {
    async connection(tenantId) { if (typeof tenantId !== 'string' || !tenantId) throw Error('Oturum gerekli'); return db.collection('tyConnections').findOne({ tenantId }); },
    async saveConnection(tenantId, credentials) {
      const scope = tenant({ tenantId, sellerId: credentials.sellerId });
      await db.collection('tyConnections').updateOne({ tenantId }, { $set: { ...scope, secret: vault.seal({ apiKey: credentials.apiKey, apiSecret: credentials.apiSecret }, scope), verifiedAt: new Date() } }, { upsert: true });
    },
    async disconnect(tenantId) { await db.collection('tyConnections').deleteOne({ tenantId }); },
    secret(record) { return { sellerId: record.sellerId, ...vault.open(record.secret, tenant(record)) }; },
    async snapshot(scope) { return db.collection('tySnapshots').findOne(tenant(scope)); },
    async saveSnapshot(scope, snapshot) {
      if (Buffer.byteLength(JSON.stringify(snapshot)) > 8 * 1024 * 1024 || snapshot.orders.length > 5000) throw new IntegrationError('TOO_LARGE', 'İlk test için tarih aralığını daraltın.');
      await db.collection('tySnapshots').updateOne(tenant(scope), { $set: { ...snapshot, ...tenant(scope) } }, { upsert: true });
    },
    async costs(scope) { return db.collection('tyCosts').find(tenant(scope)).project({ _id: 0, barcode: 1, unitGross: 1, vatRate: 1, validFrom: 1 }).toArray(); },
    async saveCost(scope, input) {
      const cost = validateCost(input);
      await db.collection('tyCosts').updateOne({ ...tenant(scope), barcode: cost.barcode, validFrom: cost.validFrom }, { $set: { ...cost, updatedAt: new Date() } }, { upsert: true });
    }
  };
}
async function connectStore(config) {
  const { MongoClient } = require('mongodb');
  const client = new MongoClient(config.uri, { tls: true, serverSelectionTimeoutMS: 10000, maxPoolSize: 5 });
  try {
    await client.connect();
    const db = client.db(config.name);
    const auth = await db.command({ connectionStatus: 1, showPrivileges: false });
    const roles = auth.authInfo?.authenticatedUserRoles;
    if (!Array.isArray(roles) || !roles.length || roles.some(r => r.db !== config.name || !['readWrite'].includes(r.role))) throw Error('Veritabanı kullanıcısı yalnızca test veritabanında readWrite yetkili olmalı');
    for (const [collection, fields] of [['tyConnections', { tenantId: 1 }], ['tySnapshots', { tenantId: 1, sellerId: 1 }], ['tyCosts', { tenantId: 1, sellerId: 1, barcode: 1, validFrom: 1 }]]) await db.collection(collection).createIndex(fields, { unique: true });
    await db.collection('users').updateOne({ email: config.email }, { $setOnInsert: { email: config.email, ad: 'KomisyonHesap test hesabı', passwordHash: config.passwordHash, createdAt: new Date() } }, { upsert: true });
    return { db, store: scopedStore(db, config.vault), close: () => client.close() };
  } catch (err) { await client.close(); throw err; }
}
module.exports = { settings, validateCost, scopedStore, connectStore };
