'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), http = require('node:http');
const Book = require('../public/book'), { createBookStore } = require('../book-store.cjs'), { createApp } = require('../server.cjs');
const { hashPassword } = require('../../member-security');
const NOW = '2026-12-23T12:00:00.000Z';
const account = (requestId = 'account1', extras = {}) => ({ requestId, kind: 'account', accountKind: 'bank', name: 'Test banka', openingCents: 100000, openedOn: '2026-12-01', ...extras });
const entry = (requestId = 'entry001', extras = {}) => ({ requestId, kind: 'entry', type: 'expense', accountId: 'a_account1', amountCents: 10000, date: '2026-12-23', category: 'Test gider', ...extras });
const apply = (s, c) => Book.apply(s, c, NOW);
const base = () => apply(Book.empty(), account());
function party(s, extras = {}) { return apply(s, { requestId: 'party001', kind: 'party', partyKind: 'supplier', name: 'Test cari', openingReceivable: 50000, openingPayable: 80000, openedOn: '2026-12-01', ...extras }); }
function dbMemory() {
  const groups = new Map(), match = (r, q) => Object.entries(q).every(([k, v]) => r[k] === v), copy = v => v == null ? null : structuredClone(v);
  return { collection(name) {
    if (!groups.has(name)) groups.set(name, []); const rows = groups.get(name);
    return {
      async findOne(q) { return copy(rows.find(r => match(r, q))); },
      async insertOne(doc) { if (rows.some(r => r._id === doc._id)) { const e = Error('duplicate'); e.code = 11000; throw e; } rows.push(copy(doc)); return { insertedId: doc._id }; },
      async findOneAndUpdate(q, update) { const row = rows.find(r => match(r, q)); if (!row) return null; Object.assign(row, copy(update.$set)); return copy(row); }
    };
  } };
}
test('demo has only synthetic accounting records and internally consistent totals', () => {
  const s = Book.demo(Date.parse(NOW)), r = Book.report(s);
  assert.equal(s.accounts.length, 7); assert.equal(s.parties.length, 2);
  assert.equal(r.income, 185000); assert.equal(r.expense, 131000); assert.equal(r.liquid, 1821000); assert.equal(r.cardDebt, 1042000); assert.equal(r.payable, 600000); assert.equal(r.receivable, 150000);
});
test('income and expense change the chosen bank and report once', () => {
  let s = apply(base(), entry()); s = apply(s, entry('income01', { type: 'income', amountCents: 30000 }));
  const r = Book.report(s); assert.equal(r.accounts[0].balance, 120000); assert.equal(r.income, 30000); assert.equal(r.expense, 10000);
});
test('transfer preserves total liquid funds and is neither income nor expense', () => {
  let s = apply(base(), account('account2', { openingCents: 0 }));
  s = apply(s, entry('transfer', { type: 'transfer', targetAccountId: 'a_account2', amountCents: 25000 }));
  const r = Book.report(s); assert.equal(r.liquid, 100000); assert.equal(r.income, 0); assert.equal(r.expense, 0); assert.deepEqual(r.accounts.map(a => a.balance), [75000, 25000]);
});
test('card spending and repayment update debt and available limit without a second expense', () => {
  let s = apply(base(), account('credit01', { accountKind: 'card', openingCents: -10000, creditLimit: 100000, cutoffDay: 20, dueDay: 30 }));
  s = apply(s, entry('cardspnd', { accountId: 'a_credit01', amountCents: 20000 }));
  s = apply(s, entry('cardpaid', { type: 'transfer', accountId: 'a_account1', targetAccountId: 'a_credit01', amountCents: 15000 }));
  const r = Book.report(s), card = r.accounts.find(a => a.accountKind === 'card');
  assert.equal(card.debt, 15000); assert.equal(card.available, 85000); assert.equal(r.expense, 20000); assert.equal(r.liquid, 85000);
});
test('card cannot overspend its limit, receive income, or be overpaid', () => {
  const s = apply(base(), account('credit01', { accountKind: 'card', openingCents: -10000, creditLimit: 20000, cutoffDay: 20, dueDay: 30 }));
  assert.throws(() => apply(s, entry('overcard', { accountId: 'a_credit01', amountCents: 10001 })), Book.BookError);
  assert.throws(() => apply(s, entry('cardinco', { type: 'income', accountId: 'a_credit01' })), Book.BookError);
  assert.throws(() => apply(s, entry('overpaid', { type: 'transfer', targetAccountId: 'a_credit01', amountCents: 10001 })), Book.BookError);
});
test('supplier payment reduces bank and payable together without recording a second expense', () => {
  let s = party(base()); s = apply(s, entry('supplier', { type: 'payment', partyId: 'p_party001', amountCents: 30000 }));
  const r = Book.report(s); assert.equal(r.payable, 50000); assert.equal(r.liquid, 70000); assert.equal(r.expense, 0);
});
test('credit-card supplier payment reduces payable and increases card debt', () => {
  let s = party(apply(base(), account('credit01', { accountKind: 'card', openingCents: 0, creditLimit: 100000, cutoffDay: 20, dueDay: 30 })));
  s = apply(s, entry('supplier', { type: 'payment', accountId: 'a_credit01', partyId: 'p_party001', amountCents: 30000 }));
  assert.equal(Book.report(s).payable, 50000); assert.equal(Book.report(s).cardDebt, 30000);
});
test('receivable invoice is counted once when collected later', () => {
  let s = party(base(), { openingReceivable: 0 });
  s = apply(s, entry('invoice1', { type: 'receivable', partyId: 'p_party001', amountCents: 45000 }));
  s = apply(s, entry('collect1', { type: 'collection', partyId: 'p_party001', amountCents: 20000 }));
  const r = Book.report(s); assert.equal(r.income, 45000); assert.equal(r.receivable, 25000); assert.equal(r.liquid, 120000);
});
test('payable bill counts once and settlement is excluded from expense total', () => {
  let s = party(base(), { openingPayable: 0 });
  s = apply(s, entry('invoice1', { type: 'payable', partyId: 'p_party001', amountCents: 45000 }));
  s = apply(s, entry('settle01', { type: 'payment', partyId: 'p_party001', amountCents: 20000 }));
  const r = Book.report(s); assert.equal(r.expense, 45000); assert.equal(r.payable, 25000);
});
test('collection and supplier payment cannot exceed available party balances', () => {
  const s = party(base());
  assert.throws(() => apply(s, entry('overpay1', { type: 'payment', partyId: 'p_party001', amountCents: 80001 })), /bakiyeyi/);
  assert.throws(() => apply(s, entry('overcoll', { type: 'collection', partyId: 'p_party001', amountCents: 50001 })), /bakiyeyi/);
});
test('void is reversible and retains its audit history', () => {
  let s = apply(base(), entry()); s = apply(s, { requestId: 'void0001', kind: 'void', entryId: 'e_entry001' });
  assert.equal(Book.report(s).expense, 0); assert.equal(Book.report(s).liquid, 100000); assert.equal(s.entries.length, 1);
  s = apply(s, { requestId: 'restore1', kind: 'restore', entryId: 'e_entry001' });
  assert.equal(Book.report(s).expense, 10000); assert.equal(s.audit.length, 4);
});
test('voiding a settled bill cannot leave a negative payable balance', () => {
  let s = party(base(), { openingPayable: 0 });
  s = apply(s, entry('invoice1', { type: 'payable', partyId: 'p_party001', amountCents: 10000 }));
  s = apply(s, entry('settled1', { type: 'payment', partyId: 'p_party001', amountCents: 10000 }));
  assert.throws(() => apply(s, { requestId: 'voidbill', kind: 'void', entryId: 'e_invoice1' }), /bağlı ödemeyi/);
});
test('operation retry is idempotent; reused ID with changed content is refused', () => {
  const command = entry(), s = apply(base(), command); assert.equal(apply(s, command), s);
  assert.throws(() => apply(s, { ...command, amountCents: 20000 }), /farklı içerikle/);
});
test('date filter does not lose earlier opening and movement balances', () => {
  let s = apply(base(), entry('oldentry', { date: '2026-12-10', amountCents: 10000 }));
  s = apply(s, entry('newentry', { date: '2026-12-23', amountCents: 5000 }));
  const r = Book.report(s, { from: '2026-12-23', to: '2026-12-23' });
  assert.equal(r.expense, 5000); assert.equal(r.liquid, 85000); assert.equal(r.entries.length, 1);
  assert.equal(Book.report(s, { to: '2026-12-15' }).liquid, 90000);
});
test('planned date alone does not post a transaction or change a balance', () => {
  const s = apply(base(), { requestId: 'planned1', kind: 'plan', type: 'expense', accountId: 'a_account1', amountCents: 20000, dueDate: '2026-12-01', note: 'Test plan' });
  assert.equal(Book.report(s).liquid, 100000); assert.equal(Book.report(s).expense, 0); assert.equal(Book.report(s).plans[0].status, 'planned');
  const p = apply(s, { requestId: 'posted01', kind: 'post-plan', planId: 'plan_planned1' });
  assert.equal(Book.report(p).liquid, 80000); assert.equal(p.entries[0].date, '2026-12-23');
  assert.throws(() => apply(p, { requestId: 'posted02', kind: 'post-plan', planId: 'plan_planned1' }), /zaten işlenmiş/);
});
test('voiding a posted plan movement does not incorrectly show it as paid', () => {
  let s = apply(base(), { requestId: 'planned1', kind: 'plan', type: 'income', accountId: 'a_account1', amountCents: 20000, dueDate: '2026-12-23', note: 'Test plan' });
  s = apply(s, { requestId: 'posted01', kind: 'post-plan', planId: 'plan_planned1' });
  s = apply(s, { requestId: 'voidpost', kind: 'void', entryId: 'e_posted01' });
  assert.equal(Book.report(s).plans[0].status, 'reversed'); assert.equal(Book.report(s).liquid, 100000);
});
test('missing account, wrong party, same-account transfer and invalid dates are refused', () => {
  const s = base();
  for (const c of [entry('missing1', { accountId: 'foreign' }), entry('wrongpty', { type: 'payment', partyId: 'foreign' }), entry('selftran', { type: 'transfer', targetAccountId: 'a_account1' }), entry('bad_date', { date: '2026-02-30' }), entry('tooearly', { date: '2026-11-30' }), entry('fraction', { amountCents: 0.5 })]) assert.throws(() => apply(s, c), Book.BookError);
});
test('normalized commands discard client-supplied tenant and totals', () => {
  const c = Book.normalize({ ...entry(), tenantId: 'someone-else', balance: 90000000 });
  assert.equal(c.tenantId, undefined); assert.equal(c.balance, undefined);
});
test('persistent accounting is isolated by authenticated tenant', async () => {
  const store = createBookStore(dbMemory());
  await store.command('A', account(), NOW);
  assert.equal((await store.read('A')).state.accounts.length, 1); assert.equal((await store.read('B')).state.accounts.length, 0);
  await assert.rejects(store.read(''));
});
test('concurrent updates preserve both records through revision checks', async () => {
  const store = createBookStore(dbMemory()); await store.command('A', account(), NOW);
  await Promise.all([store.command('A', entry('parallel1'), NOW), store.command('A', entry('parallel2'), NOW)]);
  const out = await store.read('A'); assert.equal(out.revision, 3); assert.equal(out.state.entries.length, 2); assert.equal(Book.report(out.state).liquid, 80000);
});
test('persistent retries do not increment revision or duplicate transactions', async () => {
  const store = createBookStore(dbMemory()); await store.command('A', account(), NOW);
  const a = await store.command('A', entry(), NOW), b = await store.command('A', entry(), NOW);
  assert.equal(a.revision, b.revision); assert.equal(b.state.entries.length, 1);
});
test('HTTP accounting routes require a session and CSRF and ignore foreign tenant selectors', async t => {
  const db = dbMemory(), passwordHash = await hashPassword('fixture-password-for-book');
  await db.collection('users').insertOne({ _id: 'A', email: 'a@example.test', passwordHash });
  const app = await createApp({ config: { mode: 'connected' }, backend: { db, store: {} }, origin: 'https://preview.test' });
  const server = http.createServer(app.handle); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await app.close(); });
  const root = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await fetch(root + '/api/accounting')).status, 401);
  let res = await fetch(root + '/api/meta'), cookie = res.headers.get('set-cookie').split(';')[0], meta = await res.json();
  const call = (body, extra = {}) => fetch(root + '/api/accounting', { method: 'POST', headers: { cookie, origin: 'https://preview.test', 'content-type': 'application/json', 'x-csrf-token': meta.csrf, ...extra }, body: JSON.stringify(body) });
  assert.equal((await call(account(), { 'x-csrf-token': 'invalid' })).status, 403);
  res = await fetch(root + '/api/login', { method: 'POST', headers: { cookie, origin: 'https://preview.test', 'content-type': 'application/json', 'x-csrf-token': meta.csrf }, body: JSON.stringify({ email: 'a@example.test', password: 'fixture-password-for-book' }) });
  cookie = res.headers.get('set-cookie').split(';')[0]; meta = await res.json();
  assert.equal((await call({ ...account(), tenantId: 'B' })).status, 200);
  const store = createBookStore(db); assert.equal((await store.read('A')).state.accounts.length, 1); assert.equal((await store.read('B')).state.accounts.length, 0);
  res = await fetch(root + '/api/accounting?tenantId=B', { headers: { cookie } }); const data = await res.json();
  assert.equal(data.state.accounts.length, 1); assert.equal(data.tenantId, undefined);
  assert.equal((await call(entry('invalid1', { accountId: 'foreign' }))).status, 400);
});
