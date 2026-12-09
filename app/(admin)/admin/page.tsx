import { Suspense } from 'react';
import { checkedRead, requireAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { todayIST } from '@/lib/dates';
import { loadTripData, must, TRIP_COLS } from '@/lib/trip-data';
import type { TripRow } from '@/lib/types';
import { Dashboard, type DashboardProps } from './Dashboard';

export const metadata = { title: "Today's Trucks · Bakery Trucks" };

export default function AdminHome() {
  return (
    <main className="adm">
      <Suspense fallback={<div className="loading">Loading today’s trucks…</div>}>
        <DashboardLoader />
      </Suspense>
    </main>
  );
}

async function DashboardLoader() {
  const [, props] = await checkedRead(requireAdmin, loadDashboard);
  return <Dashboard {...props} />;
}

/**
 * Today's trucks and trips, plus what Create Trip needs.
 * A trip not closed on its day stays on its truck's card until admin closes it
 * (owner rule, 9 Dec: close the last trip before a new one).
 */
async function loadDashboard(): Promise<DashboardProps> {
  const supabase = await createClient();
  const today = todayIST(); // India date, never the server's UTC date

  const [trucks, trips, recent, routes, routeShops, drivers, salesmen, products] = await Promise.all([
    supabase.from('trucks').select('id, number').eq('active', true).order('number'),
    supabase.from('trips').select(TRIP_COLS).or(`trip_date.eq.${today},status.neq.SETTLED`),
    supabase.from('trips').select('truck_id, route_id, driver_id, salesman_id').order('trip_date', { ascending: false }).limit(100),
    supabase.from('routes').select('id, name').eq('active', true).order('name'),
    supabase.from('shops').select('route_id').eq('active', true).not('route_id', 'is', null),
    supabase.from('drivers').select('id, name').eq('active', true).order('name'),
    supabase.from('salesmen').select('id, name').eq('active', true).order('name'),
    supabase.from('products').select('id, name_en, name_ta, price').eq('active', true).order('sort_order').order('name_en'),
  ]);
  const tripRows = must(trips, 'trips') as TripRow[];
  const todayTrips = tripRows.filter((t) => t.trip_date === today);
  const openOld = tripRows.filter((t) => t.trip_date !== today && t.status !== 'SETTLED');
  const { views } = await loadTripData(supabase, tripRows);

  // Create Trip opens with the truck's last route / driver / salesman.
  const last = new Map<string, { routeId: string; driverId: string; salesmanId: string }>();
  for (const t of must(recent, 'recent trips')) {
    if (!last.has(t.truck_id)) last.set(t.truck_id, { routeId: t.route_id, driverId: t.driver_id, salesmanId: t.salesman_id });
  }
  const shopsPerRoute = new Map<string, number>();
  for (const s of must(routeShops, 'shops')) shopsPerRoute.set(s.route_id, (shopsPerRoute.get(s.route_id) ?? 0) + 1);

  return {
    today,
    cards: must(trucks, 'trucks').map((tk) => {
      // Today's trip, otherwise an earlier trip that is still open.
      const trip = todayTrips.find((t) => t.truck_id === tk.id) ?? openOld.find((t) => t.truck_id === tk.id);
      return { truckId: tk.id, number: tk.number, trip: trip ? views.get(trip.id)! : null, last: last.get(tk.id) ?? null };
    }),
    options: {
      // Already on a trip today → shown but can't be picked (one trip per route / driver / salesman per day).
      routes: must(routes, 'routes').map((r) => ({ ...r, shops: shopsPerRoute.get(r.id) ?? 0, busy: todayTrips.some((t) => t.route_id === r.id) })),
      drivers: must(drivers, 'drivers').map((d) => ({ ...d, busy: todayTrips.some((t) => t.driver_id === d.id) })),
      // A salesman whose earlier trip is still open can't start a new one (create_trip checks this too).
      salesmen: must(salesmen, 'salesmen').map((s) => {
        const open = openOld.some((t) => t.salesman_id === s.id);
        return { ...s, busy: open || todayTrips.some((t) => t.salesman_id === s.id), why: open ? 'last trip not closed' : undefined };
      }),
      items: must(products, 'items'),
    },
  };
}
