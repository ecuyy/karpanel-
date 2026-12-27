'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const math = require('../public/model');
const fixture = require('../public/demo');
const { normalize, client, credentials } = require('../trendyol.cjs');
const { createVault } = require('../vault.cjs');
const { settings, validateCost, scopedStore } = require('../store.cjs');
const { createApp } = require('../server.cjs');
const { hashPassword } = require('../../member-security');
const key = crypto.randomBytes(32).toString('base64');
const connection = { sellerId: '123456', apiKey: 'fixture-key', apiSecret: 'fixture-secret' };
function memory() {
  const records = new Map();
  const matches = (r, q) => Object.entries(q).every(([k, v]) => r[k] === v);
  return { records, collection(name) {
    if (!records.has(name)) records.set(name, []);
    const rows = records.get(name);
    return {
      async findOne(q) { return structuredClone(rows.find(r => matches(r, q)) || null); },
      async updateOne(q, u, opt) { let row = rows.find(r => matches(r, q)); if (!row && opt?.upsert) { row = { _id: crypto.randomUUID(), ...q, ...u.$setOnInsert }; rows.push(row); } if (row) Object.assign(row, structuredClone(u.$set || {})); },
      async deleteOne(q) { const i = rows.findIndex(r => matches(r, q)); if (i !== -1) rows.splice(i, 1); },
      find(q) { let fields; return { project(p) { fields = p; return this; }, async toArray() { return rows.filter(r => matches(r, q)).map(r => fields ? Object.fromEntries(Object.entries(r).filter(([k]) => fields[k] === 1)) : structuredClone(r)); } }; }
    };
  } };
}
function raw() {
  const order = { shipmentPackageId: 77, orderNumber: '1001', orderDate: Date.parse('2026-12-22T22:00:00Z'), lastModifiedDate: Date.parse('2026-12-23T09:00:00Z'), status: 'Delivered', currencyCode: 'TRY', orderCountryCode: 'TR', lines: [{ barcode: 'B1', productName: 'Türkçe ürün', quantity: 1, lineGrossAmount: 120, lineSellerDiscount: 0, lineTyDiscount: 0, vatRate: 20, orderLineItemStatusName: 'Delivered', discountDetails: [{ lineItemPrice: 120, lineItemTyDiscount: 0 }] }] };
  const sale = { id: 'S1', orderNumber: '1001', shipmentPackageId: 77, barcode: 'B1', transactionType: 'Satış', credit: 120, debt: 0, commissionAmount: 24, commissionInvoiceSerialNumber: 'K1' };
  const service = { id: 'H1', orderNumber: '1001', shipmentPackageId: 77, debt: 10, credit: 0 };
  const invoice = { ref: 'F1', total: 2000, items: [{ orderNumber: '1001', parcel: 'G1', kind: 'Gönderi Kargo Bedeli', amount: 2000 }] };
  return { order, sale, service, invoice };
}
test('matched totals exclude pending and cancelled; losses remain visible', () => {
  const d = fixture(), r = math.report(d.orders, d.costs);
  assert.equal(r.matchedCount, 4); assert.equal(r.pendingCount, 3); assert.equal(r.excludedCount, 1); assert.equal(r.grossContribution, 29484);
  assert.ok(r.rows.some(o => o.grossContribution < 0));
});
test('missing fee never becomes zero or confirmed profit', () => {
  const d = fixture(), o = d.orders[0]; delete o.finance.serviceGross;
  assert.equal(math.evaluate(o, d.costs).grossContribution, null);
  o.finance.serviceGross = 0;
  assert.equal(math.evaluate(o, d.costs).state, 'matched');
});
test('historical unit costs respect sale date and quantity', () => {
  const d = fixture(); d.costs.push({ ...d.costs[0], unitGross: 1, validFrom: '2099-01-01' });
  assert.equal(math.evaluate(d.orders[0], d.costs).costGross, 39000);
  assert.equal(math.evaluate(d.orders[7], d.costs).costGross, 37000);
});
test('Turkey date boundary and inclusive filters are correct', () => {
  assert.equal(math.day('2026-12-22T22:00:00Z'), '2026-12-23');
  const d = fixture(); d.orders[0].orderDate = '2026-12-22T22:00:00Z';
  assert.ok(math.report(d.orders, d.costs, { from: '2026-12-23', to: '2026-12-23' }).rows.some(o => o.packageId === 'PK-1001'));
});
test('invalid dates, null and nonnumeric prices are rejected', () => {
  for (const value of [null, '', '12', NaN, Infinity, -1]) assert.throws(() => math.cents(value));
  assert.equal(math.validDate('2026-02-30'), false);
  assert.throws(() => validateCost({ barcode: 'B', unitGross: 5, vatRate: 20, validFrom: '2026-02-30' }));
});
test('duplicate package records cannot double count revenue', () => {
  const d = fixture(); assert.throws(() => math.report([d.orders[0], d.orders[0]], d.costs), /Mükerrer/);
});
test('normalization retains only required data and matches exact financial records', () => {
  const r = raw(); r.order.customerEmail = 'private@example.test'; r.order.shipmentAddress = { fullName: 'Private Buyer' };
  const snapshot = normalize([r.order], [r.sale], [r.service], [r.invoice]);
  assert.equal(snapshot.orders[0].finance.reconciled, true);
  const out = JSON.stringify(snapshot); assert.ok(!out.includes('private@example')); assert.ok(!out.includes('Private Buyer'));
  assert.equal(math.evaluate(snapshot.orders[0], [{ barcode: 'B1', validFrom: '2026-01-01', unitGross: 4000 }]).grossContribution, 2600);
});
test('deduplication is based on package ID and finance transaction ID', () => {
  const r = raw(); const snapshot = normalize([r.order, r.order], [r.sale, r.sale], [r.service, r.service], [r.invoice]);
  assert.equal(snapshot.orders.length, 1); assert.equal(snapshot.orders[0].finance.commissionGross, 2400);
});
test('split packages, returns and financial corrections stay pending', () => {
  for (const scenario of ['split', 'return', 'discount']) {
    const r = raw(), orders = [r.order], sales = [r.sale];
    if (scenario === 'split') orders.push({ ...r.order, shipmentPackageId: 78 });
    else sales.push({ ...r.sale, id: 'S2', transactionType: scenario === 'return' ? 'İade' : 'İndirim' });
    assert.equal(normalize(orders, sales, [r.service], [r.invoice]).orders[0].finance.reconciled, false);
  }
});
test('unbilled commission and cargo total mismatch cannot confirm a result', () => {
  const r = raw(); r.invoice.total = 1999;
  assert.equal(normalize([r.order], [r.sale], [r.service], [r.invoice]).orders[0].finance.reconciled, false);
  r.invoice.total = 2000; r.sale.commissionInvoiceSerialNumber = null;
  assert.equal(normalize([r.order], [r.sale], [r.service], [r.invoice]).orders[0].finance.reconciled, false);
});
test('per-unit discounts do not subtract Trendyol-funded discounts twice', () => {
  const r = raw(), l = r.order.lines[0]; l.quantity = 2; l.discountDetails = [{ lineItemPrice: 70, lineItemTyDiscount: 10 }, { lineItemPrice: 65, lineItemTyDiscount: 15 }];
  assert.equal(normalize([r.order], [], [], []).orders[0].lines[0].salesGross, 16000);
  delete l.discountDetails; l.lineSellerDiscount = 10;
  assert.equal(normalize([r.order], [], [], []).orders[0].lines[0].salesGross, null);
});
test('unsupported currency and export orders are not mixed with Turkey', () => {
  const r = raw(); assert.equal(normalize([{ ...r.order, currencyCode: 'USD' }, { ...r.order, micro: true }], [], [], []).orders.length, 0);
});
test('credential vault round-trips using tenant and seller context', () => {
  const vault = createVault(key), scope = { tenantId: 'A', sellerId: '123' }, record = vault.seal({ apiSecret: 'fixture-only-secret' }, scope);
  assert.ok(!JSON.stringify(record).includes('fixture-only-secret'));
  assert.deepEqual(vault.open(record, scope), { apiSecret: 'fixture-only-secret' });
  assert.throws(() => vault.open(record, { tenantId: 'B', sellerId: '123' }));
});
test('tenant-scoped storage separates identical barcodes and seller IDs', async () => {
  const db = memory(), store = scopedStore(db, createVault(key));
  const a = { tenantId: 'A', sellerId: '123456' }, b = { tenantId: 'B', sellerId: '123456' };
  await store.saveCost(a, { barcode: 'X', unitGross: 500, vatRate: 20, validFrom: '2026-01-01' });
  await store.saveCost(b, { barcode: 'X', unitGross: 900, vatRate: 20, validFrom: '2026-01-01' });
  assert.equal((await store.costs(a))[0].unitGross, 500); assert.equal((await store.costs(b))[0].unitGross, 900);
  assert.deepEqual(await store.costs({ tenantId: 'C', sellerId: '123456' }), []);
  await assert.rejects(store.costs({ sellerId: '123456' }));
});
test('production variables and production database names fail closed', () => {
  assert.throws(() => settings({ MONGO_URI: 'production' }));
  assert.throws(() => settings({ KH_PREVIEW_MODE: 'connected', KH_PREVIEW_DB_NAME: 'karpanel' }));
  assert.deepEqual(settings({}), { mode: 'demo' });
});
test('invalid credentials and seller path injection are rejected', () => {
  assert.throws(() => credentials({ ...connection, sellerId: '../123' }));
  assert.throws(() => credentials({ ...connection, apiKey: 'key\r\nheader' }));
});
test('verification reads one fixed HTTPS GET, without scanning all orders', async () => {
  const calls = [], c = client(connection, { fetch: async (url, options) => { calls.push({ url, options }); return Response.json({ content: [], totalPages: 5000 }); } });
  assert.equal(await c.verify(), true); assert.equal(calls.length, 1);
  assert.equal(calls[0].url.origin, 'https://apigw.trendyol.com'); assert.equal(calls[0].options.method, 'GET'); assert.equal(calls[0].options.redirect, 'error');
});
test('Trendyol error payloads are never relayed to the browser', async () => {
  const c = client(connection, { fetch: async () => new Response('fixture-secret private payload', { status: 401 }) });
  await assert.rejects(c.verify(), e => !e.message.includes('fixture-secret') && e.code === 'TY_401');
});
test('pagination exceeding the supported window aborts before saving', async () => {
  const c = client(connection, { fetch: async () => Response.json({ content: [], totalPages: 101 }) });
  await assert.rejects(c.snapshot(Date.now() - 86400000, Date.now()), e => e.code === 'INCOMPLETE');
});
async function running(t, options) {
  const app = await createApp(options), server = http.createServer(app.handle);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await app.close(); });
  const root = 'http://127.0.0.1:' + server.address().port;
  return { root, get: (url, opt) => fetch(root + url, opt) };
}
test('demo refuses real credentials and sends no external request', async t => {
  const app = await running(t, { config: { mode: 'demo' }, origin: 'https://preview.test' });
  const response = await app.get('/api/connection', { method: 'POST', body: JSON.stringify(connection) });
  assert.equal(response.status, 403); assert.equal((await response.json()).code, 'DEMO_ONLY');
  const home = await app.get('/'); assert.equal(home.status, 200); assert.match(home.headers.get('x-robots-tag'), /noindex/); assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal((await app.get('/server.cjs')).status, 404);
});
test('connected endpoints enforce session, origin and CSRF and preserve tenant ownership', async t => {
  const db = memory(), passwordHash = await hashPassword('fixture-test-password');
  db.records.set('users', [{ _id: 'A', email: 'a@example.test', passwordHash }, { _id: 'B', email: 'b@example.test', passwordHash }]);
  const store = scopedStore(db, createVault(key));
  for (const tenantId of ['A', 'B']) { await store.saveConnection(tenantId, connection); await store.saveSnapshot({ tenantId, sellerId: connection.sellerId }, { orders: [], products: [{ barcode: 'X', name: 'test' }], lastSync: null }); }
  const app = await running(t, { config: { mode: 'connected' }, backend: { db, store }, origin: 'https://preview.test' });
  let response = await app.get('/api/meta'), cookie = response.headers.get('set-cookie').split(';')[0], meta = await response.json();
  const call = (url, body, overrides = {}) => app.get(url, { method: 'POST', headers: { cookie, origin: 'https://preview.test', 'content-type': 'application/json', 'x-csrf-token': meta.csrf, ...overrides }, body: JSON.stringify(body) });
  assert.equal((await app.get('/api/dashboard')).status, 401);
  assert.equal((await call('/api/login', {}, { origin: 'https://other.test' })).status, 403);
  assert.equal((await call('/api/login', {}, { 'x-csrf-token': 'wrong' })).status, 403);
  response = await call('/api/login', { email: 'a@example.test', password: 'fixture-test-password' });
  assert.equal(response.status, 200); cookie = response.headers.get('set-cookie').split(';')[0]; meta = await response.json();
  const cost = { barcode: 'X', unitGross: 550, vatRate: 20, validFrom: '2026-01-01', tenantId: 'B' };
  assert.equal((await call('/api/costs', cost)).status, 200);
  assert.equal((await store.costs({ tenantId: 'A', sellerId: connection.sellerId }))[0].unitGross, 550);
  assert.deepEqual(await store.costs({ tenantId: 'B', sellerId: connection.sellerId }), []);
  const dashboard = await app.get('/api/dashboard?tenantId=B', { headers: { cookie } }), text = await dashboard.text();
  assert.ok(!text.includes('fixture-secret')); assert.ok(!text.includes('tenantId')); assert.ok(!text.includes('secret'));
  assert.equal((await call('/api/costs', { ...cost, barcode: 'foreign-product' })).status, 404);
});
test('original production entrypoint and payment settings are not imported by preview', () => {
  const source = fs.readFileSync(path.join(__dirname, '../server.cjs'), 'utf8');
  assert.ok(!source.includes("require('../server")); assert.ok(!source.includes('IYZICO')); assert.ok(!source.includes('RESEND'));
  const appSource = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  assert.ok(!appSource.includes('localStorage')); assert.ok(!appSource.includes('innerHTML'));
});
