(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KHProfit = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const MAX = 100000000000;
  function cents(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX / 100) throw Error('Geçersiz tutar');
    return Math.round((value + Number.EPSILON) * 100);
  }
  function amount(value) { return Number.isSafeInteger(value) && value >= 0 && value <= MAX; }
  function day(value) {
    const d = new Date(value);
    if (!Number.isFinite(d.getTime())) throw Error('Geçersiz tarih');
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  }
  function validDate(value) { return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value; }
  function costFor(costs, barcode, soldOn) {
    return costs.filter(c => c.barcode === barcode && c.validFrom <= soldOn).sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0] || null;
  }
  function evaluate(order, costs) {
    const excluded = ['Cancelled', 'UnSupplied'].includes(order.status);
    const missing = [];
    let costGross = 0, salesGross = 0;
    if (!order.lines.length) missing.push('Ürün satırları');
    for (const line of order.lines) {
      const cost = costFor(costs, line.barcode, day(order.orderDate));
      if (!cost || !amount(cost.unitGross)) missing.push('Alış fiyatı: ' + line.barcode);
      else costGross += cost.unitGross * line.quantity;
      if (!amount(line.salesGross) || !Number.isSafeInteger(line.quantity) || line.quantity < 1) missing.push('Satış tutarı');
      else salesGross += line.salesGross;
      if (line.status !== 'Delivered') missing.push('Ürün durumu: ' + line.status);
    }
    if (order.status !== 'Delivered') missing.push(order.status === 'Returned' ? 'İade mutabakatı' : 'Teslimat');
    const f = order.finance || {};
    if (f.reconciled !== true) missing.push(f.reason || 'Finans eşleşmesi');
    for (const [field, label] of [['commissionGross', 'Komisyon'], ['shippingGross', 'Kargo faturası'], ['serviceGross', 'Hizmet bedeli']]) {
      if (!amount(f[field])) missing.push(label);
    }
    if (![salesGross, costGross].every(amount)) missing.push('Tutar sınırı');
    const complete = !excluded && missing.length === 0;
    return { ...order, salesGross, costGross: missing.some(m => m.startsWith('Alış fiyatı')) ? null : costGross, excluded,
      state: excluded ? 'excluded' : complete ? 'matched' : 'pending', missing: [...new Set(missing)],
      grossContribution: complete ? salesGross - costGross - f.commissionGross - f.shippingGross - f.serviceGross : null };
  }
  function report(orders, costs, filter = {}) {
    const seen = new Set();
    const rows = orders.filter(o => {
      if (seen.has(o.packageId)) throw Error('Mükerrer paket');
      seen.add(o.packageId);
      const d = day(o.orderDate);
      return (!filter.from || d >= filter.from) && (!filter.to || d <= filter.to);
    }).map(o => evaluate(o, costs));
    const matched = rows.filter(o => o.state === 'matched');
    return { rows, matchedCount: matched.length, pendingCount: rows.filter(o => o.state === 'pending').length,
      excludedCount: rows.filter(o => o.state === 'excluded').length, salesGross: rows.filter(o => !o.excluded).reduce((n, o) => n + o.salesGross, 0),
      matchedSalesGross: matched.reduce((n, o) => n + o.salesGross, 0),
      grossContribution: matched.length ? matched.reduce((n, o) => n + o.grossContribution, 0) : null };
  }
  return { cents, amount, day, validDate, costFor, evaluate, report };
});
