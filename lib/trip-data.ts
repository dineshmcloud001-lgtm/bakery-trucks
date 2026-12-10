import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DeliveryRow, ProductRow, SettlementRow, TripLoadRow, TripRow } from './types';
import { buildTripView, type ShopLite, type TripView } from './trip-view';

/**
 * PostgREST filter for "a salesman's trip": today's trip, or an earlier one not closed yet
 * (owner rule, 9 Dec: an open trip stays with the salesman until it is sent and closed).
 * RLS (private.my_trip_id) returns only the salesman's own one; this says the same explicitly.
 */
export const myTripFilter = (today: string) => `trip_date.eq.${today},status.neq.SETTLED`;

export const TRIP_COLS = 'id, trip_date, truck_id, route_id, driver_id, salesman_id, opening_cash, status, created_at, sent_at, settled_at';
export const SHOP_COLS = 'id, name, area, phone, balance, route_id, active, is_new';
const DELIVERY_COLS = 'id, trip_id, shop_id, delivered_at, cash_received, gpay_received, gpay_txn_id, late_gpay, net_bill, prev_balance, new_balance, '
  + 'delivery_items(delivery_id, product_id, given_qty, return_qty, price_snapshot)';
const SETTLEMENT_COLS = 'id, trip_id, denominations, coins, counted_cash, expected_cash, expenses_total, difference, submitted_at, '
  + 'settlement_expenses(amount, note, expense_reasons(name_en, name_ta))';

/** Supabase returns { data, error }; a failed read should show the error page, not wrong numbers. */
export function must<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`Could not read ${what}: ${res.error.message}`);
  return res.data as T;
}

const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))];

/**
 * Everything needed to show these trips, read with one query per table (not per trip).
 * Works for both roles: RLS limits a salesman to their own trip.
 */
export async function loadTripData(supabase: SupabaseClient, trips: TripRow[]) {
  const views = new Map<string, TripView>();
  const deliveriesByTrip = new Map<string, DeliveryRow[]>();
  if (!trips.length) return { views, deliveriesByTrip, products: [] as ProductRow[], shops: [] as ShopLite[] };

  const ids = trips.map((t) => t.id);
  const routeIds = uniq(trips.map((t) => t.route_id));
  const [load, deliveries, settlements, products, routes, drivers, salesmen, routeShops] = await Promise.all([
    supabase.from('trip_load').select('trip_id, product_id, taken_qty, price_snapshot').in('trip_id', ids),
    supabase.from('deliveries').select(DELIVERY_COLS).in('trip_id', ids).order('delivered_at'),
    supabase.from('settlements').select(SETTLEMENT_COLS).in('trip_id', ids),
    supabase.from('products').select('id, name_en, name_ta, price, sort_order, active').order('sort_order'),
    supabase.from('routes').select('id, name').in('id', routeIds),
    supabase.from('drivers').select('id, name').in('id', uniq(trips.map((t) => t.driver_id))),
    supabase.from('salesmen').select('id, name').in('id', uniq(trips.map((t) => t.salesman_id))),
    supabase.from('shops').select(SHOP_COLS).in('route_id', routeIds),
  ]);
  const loadRows = must(load, 'truck loads') as TripLoadRow[];
  const deliveryRows = must(deliveries, 'shop entries') as unknown as DeliveryRow[];
  const settlementRows = must(settlements, 'end of day') as unknown as SettlementRow[];
  const productRows = must(products, 'items') as ProductRow[];
  let shopRows = must(routeShops, 'shops') as ShopLite[];

  // Shops visited on a trip but since moved off its route still need their names.
  const missing = uniq(deliveryRows.map((d) => d.shop_id)).filter((id) => !shopRows.some((s) => s.id === id));
  if (missing.length) shopRows = shopRows.concat(must(await supabase.from('shops').select(SHOP_COLS).in('id', missing), 'shops') as ShopLite[]);

  const name = (rows: { id: string; name: string }[] | null) => new Map((rows ?? []).map((r) => [r.id, r.name]));
  const routeName = name(must(routes, 'routes'));
  const driverName = name(must(drivers, 'drivers'));
  const salesmanName = name(must(salesmen, 'salesmen'));

  for (const trip of trips) {
    const tripDeliveries = deliveryRows.filter((d) => d.trip_id === trip.id);
    deliveriesByTrip.set(trip.id, tripDeliveries);
    views.set(trip.id, buildTripView({
      trip,
      load: loadRows.filter((l) => l.trip_id === trip.id),
      deliveries: tripDeliveries,
      settlement: settlementRows.find((s) => s.trip_id === trip.id) ?? null,
      shops: shopRows,
      products: productRows,
      routeName: routeName.get(trip.route_id) ?? '?',
      driverName: driverName.get(trip.driver_id) ?? '?',
      salesmanName: salesmanName.get(trip.salesman_id) ?? '?',
    }));
  }
  return { views, deliveriesByTrip, products: productRows, shops: shopRows };
}
