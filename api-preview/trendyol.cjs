'use strict';
const { cents } = require('./public/model');
class IntegrationError extends Error {
  constructor(code, message, status = 502) { super(message); this.code = code; this.status = status; }
}
function credentials(input) {
  if (!input || typeof input.sellerId !== 'string' || !/^[1-9][0-9]{0,15}$/.test(input.sellerId) || ![input.apiKey, input.apiSecret].every(x => typeof x === 'string' && /^[\x21-\x7E]{8,512}$/.test(x) && !x.includes(':'))) {
    throw new IntegrationError('INVALID_CREDENTIALS', 'Satıcı numarası ve API bilgilerini kontrol edin.', 400);
  }
  return { sellerId: input.sellerId, apiKey: input.apiKey, apiSecret: input.apiSecret };
}
function client(input, options = {}) {
  const c = credentials(input), request = options.fetch || fetch;
  const root = options.stage === true ? 'https://stageapigw.trendyol.com' : 'https://apigw.trendyol.com';
  const auth = 'Basic ' + Buffer.from(c.apiKey + ':' + c.apiSecret).toString('base64');
  const orderPath = '/integration/order/sellers/' + c.sellerId + '/v2/orders';
  const financePath = '/integration/finance/che/sellers/' + c.sellerId + '/';
  const deadline = Date.now() + 120000;
  async function get(path, params) {
    const url = new URL(path, root);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    for (let attempt = 0; attempt < 3; attempt++) {
      if (Date.now() > deadline) throw new IntegrationError('TIME_BUDGET', 'Aktarım süresi doldu. Tarih aralığını daraltın.');
      let res;
      try { res = await request(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(12000), headers: { Authorization: auth, 'User-Agent': c.sellerId + ' - KomisyonHesap' } }); }
      catch { throw new IntegrationError('NETWORK', 'Trendyol bağlantısı tamamlanamadı. Yeniden deneyin.'); }
      if ([429, 502, 503, 504].includes(res.status) && attempt < 2) {
        await res.body?.cancel();
        const delay = Math.min(2000, Math.max(250, Number(res.headers.get('retry-after') || 1) * 1000));
        await new Promise(resolve => setTimeout(resolve, delay)); continue;
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw new IntegrationError('TY_' + res.status, [401, 403].includes(res.status) ? 'Trendyol API bilgileri veya erişim yetkisi doğrulanamadı.' : res.status === 429 ? 'Trendyol istek sınırına ulaşıldı. Daha sonra deneyin.' : 'Trendyol verileri alınamadı.', [401, 403].includes(res.status) ? 422 : 502);
      }
      try {
        let text = '', bytes = 0;
        const decoder = new TextDecoder();
        for await (const part of res.body) { bytes += part.length; if (bytes > 12 * 1024 * 1024) throw Error('size'); text += decoder.decode(part, { stream: true }); }
        text += decoder.decode();
        return JSON.parse(text);
      } catch { throw new IntegrationError('INVALID_RESPONSE', 'Trendyol yanıtı doğrulanamadı.'); }
    }
  }
  async function pages(path, params, size = 500, maximum = 100) {
    const all = [];
    for (let page = 0; page < maximum; page++) {
      const data = await get(path, { ...params, page, size });
      if (!Array.isArray(data.content) || !Number.isInteger(data.totalPages) || data.totalPages < 0 || data.totalPages > maximum || data.content.length > size || (!data.content.length && page + 1 < data.totalPages)) throw new IntegrationError('INCOMPLETE', 'Veri aralığı eksiksiz alınamadı. Tarih aralığını daraltın.');
      all.push(...data.content);
      if (page + 1 >= data.totalPages) return all;
    }
    throw new IntegrationError('INCOMPLETE', 'Tüm sayfalar alınamadı.');
  }
  return {
    async verify() {
      const data = await get(orderPath, { startDate: Date.now() - 86400000, endDate: Date.now(), page: 0, size: 1 });
      if (!Array.isArray(data.content) || !Number.isInteger(data.totalPages)) throw new IntegrationError('INVALID_RESPONSE', 'Trendyol yanıtı doğrulanamadı.');
      return true;
    },
    async snapshot(start, end) {
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || end - start > 14 * 86400000) throw new IntegrationError('INVALID_PERIOD', 'İlk sürüm en fazla 14 günlük veri alır.', 400);
      const packages = [], settlements = [], services = [], deductions = [];
      for (let cursor = start; cursor <= end; cursor += 7 * 86400000) {
        const period = { startDate: cursor, endDate: Math.min(end, cursor + 7 * 86400000 - 1) };
        packages.push(...await pages(orderPath, { ...period, orderByField: 'PackageLastModifiedDate', orderByDirection: 'ASC' }, 100));
        settlements.push(...await pages(financePath + 'settlements', { ...period, transactionTypes: 'Sale,Return,Discount,DiscountCancel,Coupon,CouponCancel,TyDiscount,TyDiscountCancel,TyCoupon,TyCouponCancel,ManualRefund,ManualRefundCancel,SellerRevenuePositive,SellerRevenueNegative,SellerRevenuePositiveCancel,SellerRevenueNegativeCancel,CommissionPositive,CommissionNegative,CommissionPositiveCancel,CommissionNegativeCancel,DeliveryFee,DeliveryFeeCancel' }));
        services.push(...await pages(financePath + 'otherfinancials', { ...period, transactionType: 'DeductionInvoices', transactionSubType: 'PlatformServiceFee' }));
        deductions.push(...await pages(financePath + 'otherfinancials', { ...period, transactionType: 'DeductionInvoices' }));
      }
      const invoices = [];
      const cargo = new Map(deductions.filter(d => /^Kargo Fatura/.test(d.transactionType || '')).map(d => [String(d.id), d]));
      if (cargo.size > 30) throw new IntegrationError('INCOMPLETE', 'Çok sayıda kargo faturası var. Aralığı daraltın.');
      for (const [ref, header] of cargo) {
        if (!/^[A-Za-z0-9-]{1,100}$/.test(ref)) throw new IntegrationError('INVALID_RESPONSE', 'Fatura kimliği geçersiz.');
        const items = await pages(financePath + 'cargo-invoice/' + encodeURIComponent(ref) + '/items', {});
        invoices.push({ ref, total: cents(header.debt) - cents(header.credit ?? 0), items: items.map(i => ({ orderNumber: String(i.orderNumber || ''), parcel: String(i.parcelUniqueId || ''), kind: i.shipmentPackageType, amount: cents(i.amount) })) });
      }
      return normalize(packages, settlements, services, invoices, { start, end });
    }
  };
}
function normalize(packages, settlements, services, invoices, range) {
  const byPackage = new Map();
  for (const p of packages) {
    if (p.currencyCode !== 'TRY' || (p.orderCountryCode && p.orderCountryCode !== 'TR') || p.micro || p.is4P) continue;
    if (!p.shipmentPackageId || !p.orderNumber || !Number.isSafeInteger(p.orderDate) || !Number.isSafeInteger(p.lastModifiedDate) || !Array.isArray(p.lines)) throw new IntegrationError('INVALID_RESPONSE', 'Sipariş alanları eksik.');
    const old = byPackage.get(String(p.shipmentPackageId));
    if (old && old.lastModifiedDate > p.lastModifiedDate) continue;
    byPackage.set(String(p.shipmentPackageId), p);
  }
  const orders = [...byPackage.values()].map(p => ({ packageId: String(p.shipmentPackageId), orderNumber: String(p.orderNumber), orderDate: new Date(p.orderDate).toISOString(), modifiedAt: p.lastModifiedDate, status: p.status || p.shipmentPackageStatus,
    lines: p.lines.map(l => {
      if (typeof l.barcode !== 'string' || !l.barcode || !Number.isSafeInteger(l.quantity) || l.quantity < 1 || l.quantity > 10000) throw new IntegrationError('INVALID_RESPONSE', 'Ürün alanları eksik.');
      // Prefer per-unit details; documentation has differing aggregate discount examples.
      let salesGross;
      if (Array.isArray(l.discountDetails) && l.discountDetails.length === l.quantity) salesGross = l.discountDetails.reduce((sum, i) => sum + cents(i.lineItemPrice) + cents(i.lineItemTyDiscount), 0);
      else if (l.lineSellerDiscount === 0 && l.lineTyDiscount === 0) salesGross = cents(l.lineGrossAmount) * l.quantity;
      else salesGross = null;
      return { barcode: l.barcode.slice(0, 128), name: String(l.productName || l.barcode).slice(0, 250), quantity: l.quantity, salesGross, vatRate: Number.isFinite(l.vatRate) ? l.vatRate : null, status: l.orderLineItemStatusName || p.status };
    }), finance: { reconciled: false, reason: 'Finans eşleşmesi bekleniyor' } }));
  const entries = new Map();
  for (const e of settlements) {
    if (e.id == null || !e.transactionType) throw new IntegrationError('INVALID_RESPONSE', 'Finans kimliği eksik.');
    const id = String(e.id) + ':' + e.transactionType, previous = entries.get(id);
    const fields = ['orderNumber', 'shipmentPackageId', 'barcode', 'credit', 'debt', 'commissionAmount', 'commissionInvoiceSerialNumber'];
    if (previous && fields.some(k => previous[k] !== e[k])) throw new IntegrationError('INCONSISTENT', 'Aktarım sırasında finans kaydı değişti. Tekrar güncelleyin.');
    entries.set(id, e);
  }
  const serviceRows = new Map(services.map(s => [String(s.id), s]));
  for (const order of orders) {
    const sameOrder = orders.filter(o => o.orderNumber === order.orderNumber);
    const saleRows = [...entries.values()].filter(e => String(e.orderNumber) === order.orderNumber);
    const matched = saleRows.filter(e => String(e.shipmentPackageId) === order.packageId);
    const complex = saleRows.some(e => !['Satış', 'Sale'].includes(e.transactionType));
    const sourceTotal = order.lines.reduce((n, l) => n + (l.salesGross ?? 0), 0);
    const exact = order.lines.every(l => l.salesGross !== null && matched.filter(e => e.barcode === l.barcode).length === l.quantity) && new Set(order.lines.map(l => l.barcode)).size === order.lines.length;
    const credited = matched.reduce((n, e) => n + cents(e.credit) - cents(e.debt), 0);
    const charges = [...serviceRows.values()].filter(s => String(s.orderNumber) === order.orderNumber && String(s.shipmentPackageId) === order.packageId);
    const cargoItems = invoices.filter(i => i.items.length && i.items.every(x => ['Gönderi Kargo Bedeli', 'İade Kargo Bedeli'].includes(x.kind)) && i.items.reduce((n, x) => n + x.amount, 0) === i.total).flatMap(i => i.items).filter(i => i.orderNumber === order.orderNumber);
    const shipments = cargoItems.filter(i => i.kind === 'Gönderi Kargo Bedeli');
    const freightIds = shipments.map(i => i.parcel);
    const freightUnique = freightIds.every(Boolean) && new Set(freightIds).size === freightIds.length;
    if (sameOrder.length === 1 && !complex && exact && matched.length === order.lines.reduce((n, l) => n + l.quantity, 0) && Math.abs(credited - sourceTotal) <= 1 && shipments.length > 0 && freightUnique && !cargoItems.some(i => i.kind === 'İade Kargo Bedeli') && charges.length && matched.every(e => e.commissionAmount != null && e.commissionInvoiceSerialNumber)) {
      order.finance = { reconciled: true, commissionGross: cents(matched.reduce((n, e) => n + e.commissionAmount, 0)), shippingGross: shipments.reduce((n, i) => n + i.amount, 0), serviceGross: charges.reduce((n, e) => n + cents(e.debt) - cents(e.credit ?? 0), 0), source: 'Eşleşen finans kayıtları', references: [...matched.map(e => String(e.id)), ...charges.map(e => String(e.id))] };
    } else order.finance.reason = sameOrder.length > 1 ? 'Bölünmüş paket mutabakatı' : complex ? 'İndirim, iade veya düzeltme mutabakatı' : 'Komisyon, kargo veya siparişe bağlı hizmet kaydı eksik';
  }
  return { orders, products: [...new Map(orders.flatMap(o => o.lines).map(l => [l.barcode, { barcode: l.barcode, name: l.name, vatRate: l.vatRate }])).values()], lastSync: new Date().toISOString(), range, coverage: 'TRY / Türkiye / son 14 gün; siparişlerden bulunan ürünler' };
}
module.exports = { client, credentials, normalize, IntegrationError };
