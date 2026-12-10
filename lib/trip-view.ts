/**
 * Turns database rows for one trip into the numbers the screens show
 * (truck card, report, salesman home, stock table, end of day).
 * All arithmetic goes through lib/calc.ts. Pure: no DB, safe on server and client.
 */
import * as calc from './calc';
import type { DeliveryRow, ProductRow, SettlementRow, TripLoadRow, TripRow } from './types';

export interface ShopLite {
  id: string; name: string; area: string; phone: string | null; balance: number;
  route_id: string | null; active: boolean; is_new: boolean;
}

export interface ItemLine {
  id: string; nameEn: string; nameTa: string; price: number;
  loaded: number; given: number; back: number; left: number;
}

export interface VisitedShop {
  deliveryId: string; shopId: string; shopName: string; area: string; time: string;
  cash: number; gpay: number; lateGpay: number; bill: number; prevBalance: number; newBalance: number;
  gpayTxn: string | null;         // 12-digit UPI transaction ID of the GPay at the shop
  expired: number;               // value of expired items taken back (bill = given − this)
}

export interface TripView {
  id: string; status: calc.TripStatus; date: string; routeId: string;
  routeName: string; driverName: string; salesmanName: string; openingCash: number;
  loadValue: number; sales: number; cash: number; gpay: number; creditAdded: number; expected: number;
  items: ItemLine[];
  visited: VisitedShop[];        // in the order they were done
  notVisited: ShopLite[];        // active shops on the route with no entry on this trip
  progress: { done: number; total: number };
  settlement: null | {
    counted: number; expected: number; expensesTotal: number; difference: number;
    expenses: { amount: number; note: string | null; reasonEn: string; reasonTa: string }[];
  };
}

/** DB rows → the shape lib/calc.ts works with. */
export function toCalcTrip(trip: Pick<TripRow, 'opening_cash' | 'status'>, load: TripLoadRow[], deliveries: DeliveryRow[]): calc.Trip {
  return {
    openingCash: trip.opening_cash,
    status: trip.status,
    load: load.map((l) => ({ itemId: l.product_id, qty: l.taken_qty, priceSnapshot: l.price_snapshot })),
    deliveries: deliveries.map((d) => ({
      shopId: d.shop_id, cash: d.cash_received, gpay: d.gpay_received, lateGpay: d.late_gpay ?? 0, bill: d.net_bill,
      prevBalance: d.prev_balance, newBalance: d.new_balance,
      lines: d.delivery_items.map((i) => ({ itemId: i.product_id, give: i.given_qty, back: i.return_qty, priceSnapshot: i.price_snapshot })),
    })),
  };
}

export function buildTripView(input: {
  trip: TripRow; load: TripLoadRow[]; deliveries: DeliveryRow[]; settlement: SettlementRow | null;
  shops: ShopLite[]; products: ProductRow[];
  routeName: string; driverName: string; salesmanName: string;
}): TripView {
  const { trip, load, deliveries, settlement, shops, products } = input;
  const t = toCalcTrip(trip, load, deliveries);
  const product = new Map(products.map((p) => [p.id, p]));
  const shop = new Map(shops.map((s) => [s.id, s]));

  // Items: everything loaded, plus expired returns of items that were not loaded today.
  const itemIds = new Set<string>(load.map((l) => l.product_id));
  for (const d of deliveries) for (const i of d.delivery_items) itemIds.add(i.product_id);
  const priceOf = (id: string) =>
    load.find((l) => l.product_id === id)?.price_snapshot
    ?? deliveries.flatMap((d) => d.delivery_items).find((i) => i.product_id === id)?.price_snapshot
    ?? product.get(id)?.price ?? 0;
  const items: ItemLine[] = [...itemIds]
    .map((id) => ({
      id,
      nameEn: product.get(id)?.name_en ?? '?',
      nameTa: product.get(id)?.name_ta ?? '',
      price: priceOf(id),
      loaded: calc.loadedQty(t, id),
      given: calc.givenQty(t, id),
      back: calc.expiredBackQty(t, id),
      left: calc.leftOnTruck(t, id),
    }))
    .sort((a, b) => (product.get(a.id)?.sort_order ?? 0) - (product.get(b.id)?.sort_order ?? 0) || a.nameEn.localeCompare(b.nameEn));

  const visited: VisitedShop[] = [...deliveries]
    .sort((a, b) => a.delivered_at.localeCompare(b.delivered_at))
    .map((d) => ({
      deliveryId: d.id, shopId: d.shop_id, shopName: shop.get(d.shop_id)?.name ?? '?', area: shop.get(d.shop_id)?.area ?? '',
      time: d.delivered_at, cash: d.cash_received, gpay: d.gpay_received, lateGpay: d.late_gpay ?? 0, bill: d.net_bill,
      gpayTxn: d.gpay_txn_id ?? null,
      prevBalance: d.prev_balance, newBalance: d.new_balance,
      expired: calc.expiredValue(d.delivery_items.map((i) => ({ itemId: i.product_id, give: i.given_qty, back: i.return_qty, priceSnapshot: i.price_snapshot }))),
    }));

  // Not visited = active shops on the trip's route with no delivery on this trip (SPEC-v2 §5b).
  const done = new Set(deliveries.map((d) => d.shop_id));
  const routeShops = shops.filter((s) => s.active && s.route_id === trip.route_id);
  const notVisited = routeShops.filter((s) => !done.has(s.id)).sort((a, b) => a.name.localeCompare(b.name));
  // "X of Y": route shops plus any visited shop that is no longer on the route.
  const total = new Set([...routeShops.map((s) => s.id), ...done]).size;

  return {
    id: trip.id, status: trip.status, date: trip.trip_date, routeId: trip.route_id,
    routeName: input.routeName, driverName: input.driverName, salesmanName: input.salesmanName,
    openingCash: trip.opening_cash,
    loadValue: calc.loadValue(t),
    sales: calc.tripSales(t),
    cash: calc.cashCollected(t),
    gpay: calc.gpayCollected(t),
    creditAdded: calc.creditAdded(t),
    expected: calc.expectedCash(t),
    items, visited, notVisited,
    progress: { done: done.size, total },
    settlement: settlement && {
      counted: settlement.counted_cash, expected: settlement.expected_cash,
      expensesTotal: settlement.expenses_total, difference: settlement.difference,
      expenses: settlement.settlement_expenses.map((e) => ({
        amount: e.amount, note: e.note,
        reasonEn: e.expense_reasons?.name_en ?? '', reasonTa: e.expense_reasons?.name_ta ?? '',
      })),
    },
  };
}
