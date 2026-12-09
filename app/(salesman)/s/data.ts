import 'server-only';
import { cache } from 'react';
import { checkedRead, getLang, requireSalesman } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { todayIST } from '@/lib/dates';
import { loadTripData, must, myTripFilter, TRIP_COLS } from '@/lib/trip-data';
import type { TripRow } from '@/lib/types';

/**
 * The logged-in salesman's day: their trip and everything on it. That is today's trip (India date),
 * or an earlier trip not closed yet, which stays until it is sent and closed.
 * RLS already limits a salesman to their own trip for today; this is read once per request.
 */
export const loadSalesmanDay = cache(async () => {
  const supabase = await createClient();
  // Today's trip is read while the login is checked (one round trip, not two).
  const [me, trip] = await checkedRead(requireSalesman, async () => must(
    await supabase.from('trips').select(TRIP_COLS).or(myTripFilter(todayIST())).maybeSingle(),
    'trip',
  ) as TripRow | null);
  const lang = await getLang();
  if (!trip) return { me, lang, trip: null } as const;

  const [{ data: truck }, data] = await Promise.all([
    supabase.from('trucks').select('number').eq('id', trip.truck_id).maybeSingle(),
    loadTripData(supabase, [trip]),
  ]);
  return {
    me, lang, trip,
    truckNumber: (truck?.number as string | undefined) ?? '',
    view: data.views.get(trip.id)!,
    deliveries: data.deliveriesByTrip.get(trip.id)!,
    products: data.products,
    shops: data.shops,
  } as const;
});
