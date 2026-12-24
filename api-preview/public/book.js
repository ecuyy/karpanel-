(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./model'));
  else root.KHBook = factory(root.KHProfit);
})(typeof globalThis === 'object' ? globalThis : this, function (money) {
  'use strict';
  class BookError extends Error { constructor(message) { super(message); this.code = 'BOOK_RULE'; } }
  const empty = () => ({ accounts: [], parties: [], entries: [], plans: [], applied: [], audit: [] });
  const types = ['income', 'expense', 'transfer', 'receivable', 'payable', 'collection', 'payment'];
  const signed = value => Number.isSafeInteger(value) && Math.abs(value) <= 100000000000;
  function check(value, message) { if (!value) throw new BookError(message); }
  function text(value, max, label, optional = false) {
    if (optional && (value == null || value === '')) return '';
    check(typeof value === 'string' && value.trim().length > 0 && value.length <= max && !/[\x00-\x1f]/.test(value), label + ' geçersiz.');
    return value.trim();
  }
  const id = value => text(value, 100, 'Kayıt kimliği');
  const positive = value => { check(money.amount(value) && value > 0, 'Tutar sıfırdan büyük ve kuruş cinsinden olmalı.'); return value; };
  const date = value => { check(money.validDate(value), 'Geçerli bir tarih seçin.'); return value; };
  function normalize(input) {
    check(input && typeof input === 'object' && !Array.isArray(input), 'Geçerli bir işlem gerekli.');
    const requestId = text(input.requestId, 80, 'İşlem kimliği');
    check(/^[A-Za-z0-9_-]{8,80}$/.test(requestId), 'İşlem kimliği geçersiz.');
    const base = { requestId, kind: input.kind };
    if (input.kind === 'account') {
      check(['bank', 'cash', 'card'].includes(input.accountKind), 'Hesap türünü seçin.');
      check(signed(input.openingCents), 'Açılış bakiyesi geçersiz.');
      const c = { ...base, accountKind: input.accountKind, name: text(input.name, 80, 'Hesap adı'), openingCents: input.openingCents, openedOn: date(input.openedOn), iban: text(input.iban, 34, 'IBAN', true).replace(/\s/g, ''), note: text(input.note, 300, 'Not', true) };
      check(!c.iban || /^[A-Z]{2}[0-9A-Z]{13,32}$/.test(c.iban), 'IBAN biçimini kontrol edin.');
      if (c.accountKind === 'card') {
        c.creditLimit = positive(input.creditLimit);
        c.cutoffDay = input.cutoffDay; c.dueDay = input.dueDay;
        check(Number.isInteger(c.cutoffDay) && c.cutoffDay >= 1 && c.cutoffDay <= 31 && Number.isInteger(c.dueDay) && c.dueDay >= 1 && c.dueDay <= 31, 'Kartın kesim ve son ödeme gününü seçin.');
        check(c.openingCents <= 0 && -c.openingCents <= c.creditLimit, 'Kart borcu negatif bakiye ile gösterilir ve limiti aşamaz.');
      }
      return c;
    }
    if (input.kind === 'party') {
      check(['supplier', 'customer', 'both'].includes(input.partyKind), 'Cari türünü seçin.');
      check(money.amount(input.openingReceivable) && money.amount(input.openingPayable), 'Cari açılış tutarlarını kontrol edin.');
      return { ...base, name: text(input.name, 100, 'Cari adı'), partyKind: input.partyKind, openedOn: date(input.openedOn), openingReceivable: input.openingReceivable, openingPayable: input.openingPayable, note: text(input.note, 300, 'Not', true) };
    }
    if (input.kind === 'entry') {
      check(types.includes(input.type), 'İşlem türünü seçin.');
      const c = { ...base, type: input.type, amountCents: positive(input.amountCents), date: date(input.date), category: text(input.category, 60, 'Kategori'), note: text(input.note, 300, 'Açıklama', true) };
      if (['income', 'expense', 'collection', 'payment'].includes(c.type)) c.accountId = id(input.accountId);
      if (c.type === 'transfer') { c.accountId = id(input.accountId); c.targetAccountId = id(input.targetAccountId); }
      if (['receivable', 'payable', 'collection', 'payment'].includes(c.type)) c.partyId = id(input.partyId);
      return c;
    }
    if (['void', 'restore'].includes(input.kind)) return { ...base, entryId: id(input.entryId) };
    if (input.kind === 'plan') {
      check(['income', 'expense'].includes(input.type), 'Plan türünü seçin.');
      return { ...base, type: input.type, accountId: id(input.accountId), amountCents: positive(input.amountCents), dueDate: date(input.dueDate), note: text(input.note, 300, 'Açıklama') };
    }
    if (['post-plan', 'void-plan'].includes(input.kind)) return { ...base, planId: id(input.planId) };
    throw new BookError('İşlem türü desteklenmiyor.');
  }
  function balances(state, asOf = '9999-12-31') {
    const accounts = new Map(state.accounts.filter(a => a.openedOn <= asOf).map(a => [a.id, a.openingCents]));
    const parties = new Map(state.parties.filter(p => p.openedOn <= asOf).map(p => [p.id, { receivable: p.openingReceivable, payable: p.openingPayable }]));
    const list = state.entries.map((e, index) => ({ ...e, index })).filter(e => !e.voided && e.date <= asOf).sort((a, b) => a.date.localeCompare(b.date) || a.index - b.index);
    for (const e of list) {
      if (['income', 'collection'].includes(e.type)) accounts.set(e.accountId, accounts.get(e.accountId) + e.amountCents);
      if (['expense', 'payment', 'transfer'].includes(e.type)) accounts.set(e.accountId, accounts.get(e.accountId) - e.amountCents);
      if (e.type === 'transfer') accounts.set(e.targetAccountId, accounts.get(e.targetAccountId) + e.amountCents);
      if (e.partyId) {
        const p = parties.get(e.partyId);
        check(p, 'Cari açılışından önce işlem yapılamaz.');
        if (e.type === 'receivable') p.receivable += e.amountCents;
        if (e.type === 'payable') p.payable += e.amountCents;
        if (e.type === 'collection') p.receivable -= e.amountCents;
        if (e.type === 'payment') p.payable -= e.amountCents;
        check(p.receivable >= 0 && p.payable >= 0, 'Tahsilat veya ödeme cari bakiyeyi aşıyor. Önce bağlı ödemeyi iptal edin.');
        check(signed(p.receivable) && signed(p.payable), 'Cari tutarı sınırı aşıldı.');
      }
      for (const a of state.accounts) {
        const value = accounts.get(a.id);
        if (value == null) continue;
        check(signed(value), 'Hesap tutarı sınırı aşıldı.');
        if (a.accountKind === 'card') check(value <= 0 && value >= -a.creditLimit, 'Kredi kartı işlemi borcu veya kullanılabilir limiti aşıyor.');
      }
    }
    return { accounts, parties };
  }
  function validateEntry(state, c) {
    const account = state.accounts.find(a => a.id === c.accountId);
    if (c.accountId) {
      check(account, 'Hesap bu işletmede bulunamadı.');
      check(c.date >= account.openedOn, 'Hesabın açılışından önce işlem yapılamaz.');
      if (['income', 'collection', 'transfer'].includes(c.type)) check(account.accountKind !== 'card', 'Kredi kartından bu işlem yapılamaz. Kart ödemesi için bankadan karta transfer seçin.');
    }
    if (c.type === 'transfer') {
      const target = state.accounts.find(a => a.id === c.targetAccountId);
      check(target && target.id !== c.accountId, 'Farklı bir hedef hesap seçin.');
      check(c.date >= target.openedOn, 'Hedef hesabın açılışından önce işlem yapılamaz.');
    }
    if (c.partyId) { const party = state.parties.find(p => p.id === c.partyId); check(party, 'Cari bu işletmede bulunamadı.'); check(c.date >= party.openedOn, 'Cari açılışından önce işlem yapılamaz.'); }
  }
  function apply(state, input, now = new Date().toISOString()) {
    const c = normalize(input), fingerprint = JSON.stringify(c), previous = state.applied.find(x => x.id === c.requestId);
    if (previous) { check(previous.fingerprint === fingerprint, 'Aynı işlem kimliği farklı içerikle kullanılamaz.'); return state; }
    check(state.applied.length < 5000, 'Test ortamında 5.000 işlem sınırına ulaşıldı.');
    const next = JSON.parse(JSON.stringify(state));
    let entityId = c.requestId;
    if (c.kind === 'account') { check(next.accounts.length < 50, 'En fazla 50 hesap eklenebilir.'); entityId = 'a_' + c.requestId; next.accounts.push({ ...c, id: entityId, currency: 'TRY', createdAt: now }); }
    if (c.kind === 'party') { check(next.parties.length < 500, 'En fazla 500 cari eklenebilir.'); entityId = 'p_' + c.requestId; next.parties.push({ ...c, id: entityId, createdAt: now }); }
    if (c.kind === 'entry') { validateEntry(next, c); entityId = 'e_' + c.requestId; next.entries.push({ ...c, id: entityId, voided: false, createdAt: now }); }
    if (['void', 'restore'].includes(c.kind)) {
      const e = next.entries.find(e => e.id === c.entryId); check(e, 'İşlem bu işletmede bulunamadı.');
      check(e.voided !== (c.kind === 'void'), 'Kayıt zaten bu durumda.');
      e.voided = c.kind === 'void'; e.changedAt = now; entityId = e.id;
    }
    if (c.kind === 'plan') {
      validateEntry(next, { type: c.type, accountId: c.accountId, date: c.dueDate });
      entityId = 'plan_' + c.requestId; next.plans.push({ ...c, id: entityId, entryId: null, voided: false, createdAt: now });
    }
    if (['post-plan', 'void-plan'].includes(c.kind)) {
      const plan = next.plans.find(p => p.id === c.planId); check(plan && !plan.voided && !plan.entryId, 'Plan zaten işlenmiş veya iptal edilmiş.');
      entityId = plan.id;
      if (c.kind === 'void-plan') plan.voided = true;
      else {
        const entry = { kind: 'entry', type: plan.type, amountCents: plan.amountCents, accountId: plan.accountId, date: money.day(now), category: 'Planlı ' + (plan.type === 'income' ? 'gelir' : 'gider'), note: plan.note };
        validateEntry(next, entry); plan.entryId = 'e_' + c.requestId;
        next.entries.push({ ...entry, id: plan.entryId, planId: plan.id, voided: false, createdAt: now });
      }
    }
    balances(next);
    next.applied.push({ id: c.requestId, fingerprint }); next.audit.push({ requestId: c.requestId, action: c.kind, entityId, at: now });
    return next;
  }
  function report(state, filter = {}) {
    const asOf = filter.to || '9999-12-31', b = balances(state, asOf);
    const selected = state.entries.filter(e => !e.voided && (!filter.from || e.date >= filter.from) && e.date <= asOf);
    const total = types => selected.filter(e => types.includes(e.type)).reduce((n, e) => n + e.amountCents, 0);
    const accounts = state.accounts.map(a => { const balance = b.accounts.get(a.id) ?? 0; return { ...a, balance, debt: a.accountKind === 'card' ? -balance : 0, available: a.accountKind === 'card' ? a.creditLimit + balance : null }; });
    const parties = state.parties.map(p => ({ ...p, ...(b.parties.get(p.id) || { receivable: 0, payable: 0 }) }));
    return { income: total(['income', 'receivable']), expense: total(['expense', 'payable']), recordedDifference: total(['income', 'receivable']) - total(['expense', 'payable']),
      accounts, parties, liquid: accounts.filter(a => a.accountKind !== 'card').reduce((n, a) => n + a.balance, 0), cardDebt: accounts.filter(a => a.accountKind === 'card').reduce((n, a) => n + a.debt, 0),
      receivable: parties.reduce((n, p) => n + p.receivable, 0), payable: parties.reduce((n, p) => n + p.payable, 0),
      entries: state.entries.filter(e => (!filter.from || e.date >= filter.from) && e.date <= asOf).slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
      plans: state.plans.filter(p => !p.voided).map(p => ({ ...p, status: p.entryId ? state.entries.find(e => e.id === p.entryId)?.voided ? 'reversed' : 'posted' : 'planned' })).sort((a, b) => a.dueDate.localeCompare(b.dueDate)) };
  }
  function demo(now = Date.now()) {
    const on = n => money.day(now + n * 86400000), openedOn = on(-30); let state = empty();
    const run = c => { state = apply(state, c, new Date(now).toISOString()); };
    const list = [['enpara_s', 'Enpara Şirketim', 1200000], ['garanti_', 'Garanti', 350000], ['enpara__', 'Enpara', 150000], ['deniz___', 'DenizBank', 0], ['isbank__', 'İş Bankası', 50000], ['cash____', 'Nakit kasa', 75000]];
    for (const [requestId, name, openingCents] of list) run({ requestId, kind: 'account', accountKind: requestId === 'cash____' ? 'cash' : 'bank', name, openingCents, openedOn });
    run({ requestId: 'card____', kind: 'account', accountKind: 'card', name: 'Örnek şirket kartı', openingCents: -1000000, creditLimit: 3000000, cutoffDay: 20, dueDay: 30, openedOn });
    run({ requestId: 'supplier', kind: 'party', partyKind: 'supplier', name: 'Örnek Tedarikçi', openedOn, openingReceivable: 0, openingPayable: 800000 });
    run({ requestId: 'customer', kind: 'party', partyKind: 'customer', name: 'Örnek Kurumsal Müşteri', openedOn, openingReceivable: 250000, openingPayable: 0 });
    run({ requestId: 'income01', kind: 'entry', type: 'income', accountId: 'a_enpara_s', amountCents: 185000, date: on(-1), category: 'Satış geliri', note: 'Örnek satış tahsilatı' });
    run({ requestId: 'expense1', kind: 'entry', type: 'expense', accountId: 'a_enpara_s', amountCents: 89000, date: on(-1), category: 'İletişim', note: 'Örnek internet gideri' });
    run({ requestId: 'expense2', kind: 'entry', type: 'expense', accountId: 'a_card____', amountCents: 42000, date: on(0), category: 'Ambalaj', note: 'Örnek kart harcaması' });
    run({ requestId: 'payment1', kind: 'entry', type: 'payment', accountId: 'a_enpara_s', partyId: 'p_supplier', amountCents: 200000, date: on(0), category: 'Cari ödeme', note: 'Örnek tedarikçi ödemesi' });
    run({ requestId: 'collect1', kind: 'entry', type: 'collection', accountId: 'a_garanti_', partyId: 'p_customer', amountCents: 100000, date: on(0), category: 'Cari tahsilat', note: 'Örnek müşteri tahsilatı' });
    run({ requestId: 'plan0001', kind: 'plan', type: 'expense', accountId: 'a_enpara_s', amountCents: 150000, dueDate: on(3), note: 'Örnek depo kira ödemesi' });
    return state;
  }
  return { BookError, empty, normalize, apply, balances, report, demo };
});
