const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const crypto = require('node:crypto');
const { createCustomerPanel, UPSTREAM, sessionKey } = require('./customer-panel');
function fixture() {
  const issued = new Map(), calls = [], members = new Map();
  const alice = { _id: '111111111111111111111111', email: 'a@example.invalid', ad: 'A', active: true, premium: true, uyelikBitis: '2030-01-01' };
  const bob = { _id: '222222222222222222222222', email: 'b@example.invalid', ad: 'B', active: true, premium: true, uyelikBitis: '2030-01-01' };
  members.set('a'.repeat(64), alice); members.set('b'.repeat(64), bob);
  const db = { collection(name) { return name === 'users' ? { async findOne(q) { return [alice, bob].find(x => x.email === q.email); } } : {
    async createIndex() {}, async insertOne(row) { issued.set(row._id, row); },
    async findOneAndDelete(q) { const row = issued.get(q._id); if (!row || row.expiresAt <= q.expiresAt.$gt) return null; issued.delete(q._id); return row; }
  }; } };
  const security = { allow() { return true; }, async member(req) { const token = req.headers.cookie?.split('=')[1]; return members.get(token); } };
  const handler = createCustomerPanel({ getDb: () => db, members: security, publicMember: m => ({ premium: m.active }), fetchImpl: async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/memberBridge')) {
      const code = JSON.parse(init.body).code, digest = crypto.createHash('sha256').update(code).digest('hex');
      assert(issued.has(digest)); assert(!issued.has(code));
      const member = issued.get(digest).subject;
      return new Response('{}', { headers: { 'Set-Cookie': 'kh_customer_session=upstream-' + member + '; HttpOnly; Secure; Path=/' } });
    }
    return new Response(JSON.stringify({ cookie: init.headers.Cookie }), { headers: { 'Content-Type': 'application/json', 'Set-Cookie': 'do-not-forward=secret', 'X-Unsafe': 'private' } });
  } });
  async function request(path, token, body, extra = {}) {
    const req = Readable.from(body === undefined ? [] : [typeof body === 'string' ? body : JSON.stringify(body)]);
    Object.assign(req, { url: path, method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...(token ? { cookie: '__Host-kh_member=' + token } : {}), ...extra } });
    const res = { headers: {}, writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers); }, end(body) { this.body = body; } };
    await handler(req, res, path.split('?')[0]); return res;
  }
  return { request, calls, issued, alice, bob, members };
}
test('unauthenticated requests never contact the panel; pages return to the existing sign-in', async () => {
  const f = fixture();
  assert.equal((await f.request('/panel')).status, 303);
  assert.equal((await f.request('/_api/connection')).status, 401);
  assert.equal(f.calls.length, 0);
});
test('expired membership and cross-origin writes cannot start an import', async () => {
  const f = fixture(); f.alice.premium = false;
  assert.equal((await f.request('/_api/connection', 'a'.repeat(64), {})).status, 403);
  f.alice.premium = true;
  assert.equal((await f.request('/_api/panel', 'a'.repeat(64), {}, { origin: 'https://evil.invalid' })).status, 403);
  assert.equal((await f.request('/_api/panel', 'a'.repeat(64), {}, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal(f.calls.length, 0);
});
test('member sessions stay separate and browser-supplied panel cookies and headers are discarded', async () => {
  const f = fixture();
  const a = await f.request('/_api/panel', 'a'.repeat(64), { sync: false }, { authorization: 'private-member-secret', 'x-customer-id': f.bob._id });
  const b = await f.request('/_api/panel', 'b'.repeat(64), { sync: false });
  assert.match(String(a.body), new RegExp(f.alice._id)); assert.match(String(b.body), new RegExp(f.bob._id));
  assert(!a.headers['Set-Cookie']);
  for (const call of f.calls) { assert(call.url.startsWith(UPSTREAM)); assert(!JSON.stringify(call.init).includes('private-member-secret')); assert(!JSON.stringify(call.init).includes('__Host-kh_member')); }
  f.members.delete('a'.repeat(64));
  assert.equal((await f.request('/_api/panel', 'a'.repeat(64), {})).status, 401);
});
test('the public proxy cannot reach test sign-in, password signup or the bridge endpoint', async () => {
  const f = fixture();
  for (const path of ['/_api/__dev/pipeline-qa', '/_api/auth/register_with_password', '/_api/memberBridge', '/_api/../connection']) assert.equal((await f.request(path, 'a'.repeat(64), {})).status, 404);
  assert.equal(f.calls.length, 0);
});
test('exchange codes are one use, expire and resolve membership again when exchanged', async () => {
  const f = fixture(); await f.request('/panel', 'a'.repeat(64));
  const code = JSON.parse(f.calls[0].init.body).code;
  const first = await f.request('/api/customer-panel/exchange', null, { code });
  assert.equal(first.status, 200); const claim = JSON.parse(first.body);
  assert.equal(claim.subject, f.alice._id); assert(!('email' in claim)); assert(!('passwordHash' in claim));
  assert.equal((await f.request('/api/customer-panel/exchange', null, { code })).status, 401);
  await f.request('/panel', 'b'.repeat(64));
  const second = JSON.parse(f.calls.find(x => x.url.endsWith('/memberBridge') && JSON.parse(x.init.body).code !== code).init.body).code;
  f.bob.premium = false;
  assert.equal((await f.request('/api/customer-panel/exchange', null, { code: second })).status, 403);
  f.members.set('c'.repeat(64), f.alice);
  await f.request('/panel', 'c'.repeat(64));
  const last = JSON.parse(f.calls.filter(x => x.url.endsWith('/memberBridge')).at(-1).init.body).code;
  f.issued.get(crypto.createHash('sha256').update(last).digest('hex')).expiresAt = new Date(0);
  assert.equal((await f.request('/api/customer-panel/exchange', null, { code: last })).status, 401);
  assert.equal(sessionKey({ headers: { cookie: '__Host-kh_member=bad' } }), null);
});
test('upstream errors are masked and never replace the existing home route', async () => {
  let called = false;
  const handler = createCustomerPanel({ getDb: () => null, members: {}, publicMember: () => ({}), fetchImpl: async () => { called = true; throw Error('private upstream'); } });
  assert.equal(await handler({ url: '/', method: 'GET', headers: {} }, {}, '/'), false); assert.equal(called, false);
  const broken = createCustomerPanel({ getDb: () => null, members: { async member() { throw Error('private mongo credential'); } }, publicMember: () => ({}) });
  const res = { writeHead(s) { this.status = s; }, end(b) { this.body = b; } };
  await broken({ url: '/panel', method: 'GET', headers: {} }, res, '/panel');
  assert.equal(res.status, 503); assert(!res.body.includes('private mongo credential'));
});
