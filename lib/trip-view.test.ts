import { describe, expect, it } from 'vitest';
import { buildTripView, type ShopLite } from './trip-view';
import type { DeliveryRow, ProductRow, TripRow } from './types';

const products: ProductRow[] = [
  { id: 'bread', name_en: 'Bread', name_ta: 'பிரட்', price: 35, sort_order: 1, active: true },
  { id: 'bun', name_en: 'Plate Bun', name_ta: 'தட்டு பன்', price: 24, sort_order: 2, active: true },
  { id: 'cone', name_en: 'Cone', name_ta: 'கோன்', price: 45, sort_order: 10, active: true },
];
const shop = (id: string, route: string | null, extra: Partial<ShopLite> = {}): ShopLite =>
  ({ id, name: id.toUpperCase(), area: 'x', phone: null, balance: 0, route_id: route, active: true, is_new: false, ...extra });
const trip: TripRow = {
  id: 't1', trip_date: '2026-12-03', truck_id: 'k', route_id: 'r1', driver_id: 'd', salesman_id: 's',
  opening_cash: 500, status: 'ON_ROUTE', created_at: '', sent_at: null, settled_at: null,
};
const delivery = (id: string, shopId: string, at: string, items: [string, number, number, number][], mode: 'CASH' | 'GPAY', received: number): DeliveryRow => {
  const bill = items.reduce((s, [, g, b, p]) => s + (g - b) * p, 0);
  return {
    id, trip_id: 't1', shop_id: shopId, delivered_at: at, cash_received: mode === 'CASH' ? received : 0, gpay_received: mode === 'GPAY' ? received : 0, late_gpay: 0,
    net_bill: bill, prev_balance: 0, new_balance: bill - received,
    delivery_items: items.map(([product_id, given_qty, return_qty, price_snapshot]) => ({ delivery_id: id, product_id, given_qty, return_qty, price_snapshot })),
  };
};

describe('buildTripView', () => {
  const v = buildTripView({
    trip,
    load: [{ trip_id: 't1', product_id: 'bread', taken_qty: 40, price_snapshot: 33 }, { trip_id: 't1', product_id: 'bun', taken_qty: 30, price_snapshot: 24 }],
    deliveries: [
      delivery('d2', 'b', '2026-12-03T05:00:00Z', [['bun', 10, 0, 24]], 'GPAY', 240),
      delivery('d1', 'a', '2026-12-03T04:00:00Z', [['bread', 8, 1, 33], ['cone', 0, 1, 40]], 'CASH', 191),
    ],
    settlement: null,
    shops: [shop('a', 'r1'), shop('b', 'r9'), shop('c', 'r1'), shop('d', 'r1', { active: false }), shop('e', 'r1', { balance: 300 })],
    products, routeName: 'Ashok Nagar', driverName: 'Ravi', salesmanName: 'Karthik',
  });

  it('money uses snapshot prices and lib/calc rules', () => {
    expect(v.sales).toBe(7 * 33 - 40 + 240);
    expect(v.cash).toBe(191);
    expect(v.gpay).toBe(240);
    expect(v.expected).toBe(500 + 191);
    expect(v.loadValue).toBe(40 * 33 + 30 * 24);
  });
  it('items include expired returns of items not loaded, in sort order', () => {
    expect(v.items.map((i) => [i.id, i.loaded, i.given, i.back, i.left])).toEqual([
      ['bread', 40, 8, 1, 32], ['bun', 30, 10, 0, 20], ['cone', 0, 0, 1, 0],
    ]);
    expect(v.items[2].price).toBe(40); // price on the entry, not today's 45
  });
  it('visited in time order; not visited = active route shops without an entry', () => {
    expect(v.visited.map((x) => x.shopId)).toEqual(['a', 'b']);
    expect(v.notVisited.map((x) => x.id)).toEqual(['c', 'e']);
    // route shops a, c, e + visited b (moved off the route) = 4; done 2
    expect(v.progress).toEqual({ done: 2, total: 4 });
  });
});
