(function (root) {
  'use strict';
  function fixture() {
    const today = new Date();
    const date = n => new Date(today.getTime() - n * 86400000).toISOString();
    const item = (barcode, name, salesGross, quantity = 1, status = 'Delivered') => ({ barcode, name, salesGross, quantity, status, vatRate: 20 });
    const charge = (commissionGross, shippingGross, serviceGross) => ({ reconciled: true, commissionGross, shippingGross, serviceGross, source: 'Örnek finans kaydı' });
    return {
      mode: 'demo', sellerId: 'ORNEK-MAGAZA', lastSync: null,
      products: [
        { barcode: 'DEMO-001', name: 'Şarjlı saç şekillendirici', vatRate: 20 },
        { barcode: 'DEMO-002', name: 'Dokunmatik masa lambası', vatRate: 20 },
        { barcode: 'DEMO-003', name: 'Seyahat takı kutusu', vatRate: 20 },
        { barcode: 'DEMO-004', name: 'Katlanabilir kamp feneri', vatRate: 20 }
      ],
      costs: [
        { barcode: 'DEMO-001', unitGross: 39000, vatRate: 20, validFrom: '2026-01-01' },
        { barcode: 'DEMO-002', unitGross: 18500, vatRate: 20, validFrom: '2026-01-01' },
        { barcode: 'DEMO-003', unitGross: 9500, vatRate: 20, validFrom: '2026-01-01' }
      ],
      orders: [
        { packageId: 'PK-1001', orderNumber: 'ORNEK-1001', orderDate: date(0), status: 'Delivered', lines: [item('DEMO-001', 'Şarjlı saç şekillendirici', 74990)], finance: charge(14998, 7500, 1319) },
        { packageId: 'PK-1002', orderNumber: 'ORNEK-1002', orderDate: date(1), status: 'Delivered', lines: [item('DEMO-002', 'Dokunmatik masa lambası', 39990)], finance: charge(7998, 7500, 1319) },
        { packageId: 'PK-1003', orderNumber: 'ORNEK-1003', orderDate: date(2), status: 'Delivered', lines: [item('DEMO-003', 'Seyahat takı kutusu', 15990)], finance: charge(3198, 7500, 1319) },
        { packageId: 'PK-1004', orderNumber: 'ORNEK-1004', orderDate: date(0), status: 'Shipped', lines: [item('DEMO-002', 'Dokunmatik masa lambası', 39990, 1, 'Shipped')], finance: { reconciled: false } },
        { packageId: 'PK-1005', orderNumber: 'ORNEK-1005', orderDate: date(1), status: 'Delivered', lines: [item('DEMO-004', 'Katlanabilir kamp feneri', 59990)], finance: charge(11998, 7500, 1319) },
        { packageId: 'PK-1006', orderNumber: 'ORNEK-1006', orderDate: date(0), status: 'Cancelled', lines: [item('DEMO-003', 'Seyahat takı kutusu', 15990, 1, 'Cancelled')], finance: {} },
        { packageId: 'PK-1007', orderNumber: 'ORNEK-1007', orderDate: date(2), status: 'Returned', lines: [item('DEMO-003', 'Seyahat takı kutusu', 15990, 1, 'Returned')], finance: { reconciled: false, reason: 'İade ve iade kargosu mutabakatı' } },
        { packageId: 'PK-1008', orderNumber: 'ORNEK-1008', orderDate: date(0), status: 'Delivered', lines: [item('DEMO-002', 'Dokunmatik masa lambası', 79980, 2)], finance: charge(15996, 7500, 1319) }
      ]
    };
  }
  if (typeof module === 'object' && module.exports) module.exports = fixture;
  else root.KHDemo = fixture;
})(typeof globalThis === 'object' ? globalThis : this);
