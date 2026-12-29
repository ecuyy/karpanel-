'use strict';

// All money is already in integer kuruş. No source may supply a guessed fallback.
const cents = Number.isSafeInteger;
const money = n => cents(n) && n >= 0;
const id = s => s == null ? '' : String(s).trim();
const key = (...v) => JSON.stringify(v);
const add = (map, k, v) => { if (!map.has(k)) map.set(k, []); map.get(k).push(v); };
const sum = (list, pick) => {
  let n = 0;
  for (const x of list) {
    const v = pick(x);
    if (!cents(v) || !cents(n += v)) return null;
  }
  return n;
};
const headerKind = kind => ['Kargo Fatura', 'Kargo Faturası'].includes(id(kind));
const forward = 'Gönderi Kargo Bedeli', reverse = 'İade Kargo Bedeli';
const sales = new Map([['Satış', 1], ['İndirim', -1], ['Kupon', -1], ['İndirim İptal', 1], ['Kupon İptal', 1]]);
const taxPart = (price, rate) => {
  if (!money(price) || !Number.isFinite(rate) || rate < 0 || rate > 100) return null;
  const r = Math.round(rate * 100);
  if (r / 100 !== rate || !cents(price * r)) return null;
  return Math.round(price * r / (10000 + r));
};
function indexFreight(invoices, entries) {
  const refs = new Set(), duplicates = new Set(), parcels = new Map(), headers = new Map();
  const invalid = new Set(), byOrder = new Map();
  for (const e of entries) if (e.source === 'deductions' && headerKind(e.kind)) {
    const ref = id(e.ref);
    if (!cents(e.net) || (headers.has(ref) && headers.get(ref) !== -e.net)) duplicates.add(ref);
    headers.set(ref, -e.net);
  }
  for (const doc of invoices) {
    const ref = id(doc.ref);
    if (!ref || refs.has(ref)) duplicates.add(ref);
    refs.add(ref);
    for (const line of doc.items || []) {
      const parcel = id(line.parcel);
      parcels.set(parcel, (parcels.get(parcel) || 0) + 1);
    }
  }
  for (const doc of invoices) {
    const ref = id(doc.ref), items = doc.items || [];
    const ok = !duplicates.has(ref) && money(doc.total) && items.length > 0 &&
      (!headers.has(ref) || headers.get(ref) === doc.total) &&
      items.every(a => id(a.oid) && id(a.parcel) && parcels.get(id(a.parcel)) === 1 &&
        [forward, reverse].includes(a.kind) && money(a.amount)) && sum(items, x => x.amount) === doc.total;
    for (const line of items) {
      const oid = id(line.oid);
      if (!ok) invalid.add(oid);
      else add(byOrder, oid, { ...line, ref });
    }
  }
  return { invalid, byOrder };
}

function costFor(line, day, prices) {
  const history = prices.get(id(line.sku)) || [];
  const match = history.find(row => row.since <= day);
  if (!match || !money(match.unit) || !money(match.unit * line.q) ||
      history.some(x => x.since === match.since && (x.unit !== match.unit || x.vat !== match.vat))) {
    return { cost: null, costVat: null };
  }
  const cost = match.unit * line.q;
  return { cost, costVat: cost === 0 ? 0 : taxPart(cost, match.vat) };
}

function verifiedSale(lines, movements, issues) {
  const rows = movements.filter(e => e.source === 'settle');
  if (!rows.length) return null;
  const fail = text => { issues.add(text); return null; };
  const groups = new Map(), keys = new Set();
  for (const line of lines) {
    const k = key(line.pid, line.sku);
    if (keys.has(k)) return fail('Paket ve barkod tekrarı');
    keys.add(k);
  }
  for (const row of rows) {
    if (!sales.has(row.kind)) return fail('İade veya farklı cari hareket');
    const k = key(id(row.pid), id(row.sku));
    if (!keys.has(k)) return fail('Paket veya barkod uyuşmuyor');
    if (!cents(row.net) || row.net * sales.get(row.kind) < 0) return fail('Cari tutar kontrolü');
    add(groups, k, row);
  }
  for (const line of lines) {
    const matches = groups.get(key(line.pid, line.sku)) || [];
    const sold = matches.filter(e => e.kind === 'Satış');
    if (sold.length !== line.q || sum(sold, e => e.net) !== line.gross ||
        sum(matches, e => e.net) !== line.s) return fail('Satış tutarı veya adet uyuşmuyor');
  }
  const fee = sum(rows, row => cents(row.fee) ? sales.get(row.kind) * Math.abs(row.fee) : null);
  if (fee !== null && fee < 0) return fail('Komisyon kontrolü');
  const vat = sum(rows, row => row.fee === 0 ? 0 : cents(row.commissionVatAmount) &&
    Math.abs(row.commissionVatAmount) <= Math.abs(row.fee) ? sales.get(row.kind) * Math.abs(row.commissionVatAmount) : null);
  return { fee, vat, billed: rows.every(x => x.billed === true) };
}

function directCharges(source, lines, rows, issues) {
  const charges = rows.filter(x => x.source === source);
  if (!charges.length) return null;
  const service = source === 'service';
  const fail = () => { issues.add(service ? 'Hizmet bedeli kontrolü' : 'Stopaj kontrolü'); return null; };
  const covered = new Map();
  for (const charge of charges) {
    const kind = id(charge.kind);
    if (service ? kind !== 'Platform Hizmet Bedeli' :
        !['E-ticaret Stopajı', 'E-ticaret Stopaj İptali'].includes(kind)) return fail();
    if (!cents(charge.net) || (kind === 'E-ticaret Stopaj İptali' ? charge.net < 0 : charge.net > 0)) return fail();
    const pid = id(charge.pid), sku = id(charge.sku);
    const matches = lines.filter(x => (!pid || x.pid === pid) && (!sku || x.sku === sku));
    if (!matches.length) return fail();
    const scope = key(pid, sku);
    for (const x of matches) {
      if (covered.has(x) && covered.get(x) !== scope) return fail();
      covered.set(x, scope);
    }
  }
  if (covered.size !== lines.length) return null;
  const amount = sum(charges, x => -x.net);
  if (!money(amount)) return fail();
  return { amount, vat: sum(charges, x => x.net === 0 ? 0 :
    money(x.vatAmount) && x.vatAmount <= -x.net ? x.vatAmount : null) };
}

// Call once per authenticated shop. A date, product or amount is never an order key.
function reconcile({ packages = [], entries = [], invoices = [], failed = [] }, costs = []) {
  const orders = new Map(), owners = new Map(), prices = new Map(), movements = new Map();
  const untrusted = new Set(), movementConflicts = new Set(), refs = new Map();
  const freight = indexFreight(invoices, entries);
  for (const row of costs) if (id(row.sku) && /^\d{4}-\d{2}-\d{2}$/.test(row.since)) add(prices, id(row.sku), row);
  for (const list of prices.values()) list.sort((a,b) => b.since.localeCompare(a.since));
  for (const p of packages) {
    const oid = id(p.oid), pid = id(p.pid);
    if (!oid) continue;
    if (!pid || owners.has(pid)) {
      untrusted.add(oid);
      if (owners.has(pid)) untrusted.add(owners.get(pid));
      if (owners.get(pid) === oid) continue;
    }
    owners.set(pid, oid);
    add(orders, oid, p);
  }
  for (const e of entries) {
    // Service invoices can also appear in the general deductions feed.
    if (e.source === 'deductions' && (headerKind(e.kind) || ['Komisyon Faturası', 'Platform Hizmet Bedeli'].includes(id(e.kind)))) continue;
    const pid = id(e.pid), owner = pid && owners.get(pid), oid = id(e.oid) || owner;
    if (!oid) continue;
    if (owner && owner !== oid) { movementConflicts.add(owner); movementConflicts.add(oid); continue; }
    const ref = key(e.source, id(e.ref), e.kind);
    if (!id(e.ref) || refs.has(ref)) {
      movementConflicts.add(oid);
      if (refs.has(ref)) movementConflicts.add(refs.get(ref));
      continue;
    }
    refs.set(ref, oid);
    add(movements, oid, e);
  }
  const results = [];
  for (const [oid, group] of orders) {
    const issues = new Set(), missing = [], rows = movements.get(oid) || [];
    const date = group[0].date, day = String(date).slice(0,10);
    const status = group.every(p => p.status === group[0].status) ? group[0].status : 'Mixed';
    if (untrusted.has(oid)) issues.add('Tekrarlanan veya çakışan kayıt');
    if (movementConflicts.has(oid)) issues.add('Çakışan finans kaydı');
    if (group.some(p => String(p.date).slice(0,10) !== day || !p.lines?.length) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(day)) issues.add('Sipariş tarihi veya paketi eksik');
    const lines = group.flatMap(p => (p.lines || []).map(line => ({
      ...line, sku: id(line.sku), pid: id(p.pid),
      active: line.active === true && !['Cancelled','Canceled','UnDelivered','Returned','UnSupplied'].includes(p.status),
      ...costFor(line, day, prices)
    })));
    const selected = lines.filter(x => x.active);
    const cancelled = group.every(p => ['Cancelled','Canceled','UnSupplied'].includes(p.status));
    const returned = group.some(p => ['Returned', 'UnDelivered'].includes(p.status)) || rows.some(e => e.kind === 'İade' && e.source === 'settle');
    const active = selected.length > 0 && !returned && !cancelled;
    const delivered = active && group.every(p => p.status === 'Delivered') && selected.length === lines.length &&
      selected.every(x => !x.status || x.status === 'Delivered');
    if (selected.length && selected.length !== lines.length) issues.add('Kısmi iptal veya iade');
    if (returned) issues.add('İade kontrolü');
    if (failed.length) issues.add('Aktarım eksik');
    if (rows.some(e => !['settle','service','stoppage'].includes(e.source))) issues.add('Ek kesinti kontrolü');
    const valid = selected.every(x => x.pid && x.sku && money(x.s) && money(x.gross) && x.s <= x.gross && money(x.q) && x.q > 0);
    if (!valid) issues.add('Ürün tutarı veya adet geçersiz');
    const usable = active && valid && !untrusted.has(oid);
    const sale = usable ? sum(selected, x => x.s) : null;
    const gross = usable ? sum(selected, x => x.gross) : null;
    const cost = usable ? sum(selected, x => x.cost) : null;
    const invoiceLines = freight.byOrder.get(oid) || [];
    const outgoing = invoiceLines.filter(x => x.kind === forward), back = invoiceLines.filter(x => x.kind === reverse);
    const expected = new Set((selected.length ? selected : lines).map(x => x.pid)).size;
    const conflict = freight.invalid.has(oid) || untrusted.has(oid) || outgoing.length > expected;
    if (conflict) issues.add('Kargo faturası kontrolü');
    // Parcel and shipment package identifiers belong to different namespaces.
    const freightState = conflict ? 'conflict' : outgoing.length && outgoing.length === expected ? 'matched' : 'waiting';
    const cargo = freightState === 'matched' ? sum(outgoing, x => x.amount) : null;
    const returnCargo = !conflict && back.length ? sum(back, x => x.amount) : null;
    if (back.length) issues.add('İade kargosu');
    const invoiceRefs = [...new Set(invoiceLines.map(x => x.ref))].sort();
    const checkable = usable && !movementConflicts.has(oid);
    const proof = checkable && delivered ? verifiedSale(selected, rows, issues) : null;
    const svc = checkable ? directCharges('service', selected, rows, issues) : null;
    const tax = checkable ? directCharges('stoppage', selected, rows, issues) : null;
    const service = svc?.amount ?? null, stop = tax?.amount ?? null, fee = proof?.fee ?? null;
    const commissionBilled = !!proof?.billed;
    const financeMatched = delivered && !issues.size && commissionBilled && [sale, fee, cargo, service].every(money);
    const payout = financeMatched ? sum([sale, -fee, -cargo, -service], x => x) : null;
    const preVat = payout !== null && cost !== null ? sum([payout, -cost], x => x) : null;
    const outputVat = sum(selected, x => taxPart(x.s, x.vat));
    const purchaseVat = sum(selected, x => x.costVat);
    const cargoVat = sum(outgoing, x => x.amount === 0 ? 0 : money(x.vatAmount) && x.vatAmount <= x.amount ? x.vatAmount : null);
    const expenseVat = sum([proof?.vat, svc?.vat, cargoVat], n => money(n) ? n : null);
    const vat = preVat !== null && [outputVat,purchaseVat,expenseVat].every(money)
      ? sum([outputVat, -purchaseVat, -expenseVat], x => x) : null;
    const profit = vat === null ? null : sum([preVat, -vat], x => x);
    const afterTax = profit === null || stop === null ? null : sum([profit, -stop], x => x);
    if (active) {
      if (!delivered) missing.push('Teslimat');
      if (fee === null) missing.push('Komisyon');
      else if (!commissionBilled) missing.push('Komisyon faturası');
      if (cargo === null) missing.push('Kargo faturası');
      if (service === null) missing.push('Hizmet bedeli');
      if (stop === null) missing.push('Stopaj');
      if (cost === null) missing.push('Alış maliyeti');
      if (outputVat === null) missing.push('Satış KDV’si');
      if (cost !== null && purchaseVat === null) missing.push('Alış KDV’si');
      if (fee !== null && service !== null && cargo !== null && expenseVat === null) missing.push('Gider KDV’si');
    }
    results.push({ oid, date, status, lines, sale, gross, fee, cargo, returnCargo, service, stop, payout,
      cost, preVat, vat, profit, afterTax, freightState, invoiceRefs, missing, issues: [...issues],
      delivered, active, returned, cancelled, commissionBilled, financeMatched });
  }
  return results.sort((a,b) => String(b.date).localeCompare(String(a.date)) || a.oid.localeCompare(b.oid));
}
module.exports = { reconcile };
