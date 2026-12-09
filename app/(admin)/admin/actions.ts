'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { ADMIN_MESSAGES, rpcCode } from '@/lib/rpc-errors';

export type ActionResult = { error?: string };

const errorText = (e: { message?: string }) => ADMIN_MESSAGES[rpcCode(e)] ?? ADMIN_MESSAGES.GENERIC!;

const CreateTrip = z.object({
  truckId: z.uuid(),
  routeId: z.uuid({ message: 'Choose a route.' }),
  driverId: z.uuid({ message: 'Choose a driver.' }),
  salesmanId: z.uuid({ message: 'Choose a salesman.' }),
  openingCash: z.number().int().min(0, 'Opening cash can’t be negative.'),
  items: z.array(z.object({ productId: z.uuid(), qty: z.number().int().min(0) })),
});

/**
 * Create Trip: truck → route → driver → salesman → opening cash → items.
 * The database function sets today's India date, copies today's prices onto the
 * load (price snapshot) and enforces one trip per truck / route / driver / salesman per day.
 */
export async function createTrip(input: z.input<typeof CreateTrip>): Promise<ActionResult> {
  await requireAdmin();
  const parsed = CreateTrip.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the form.' };
  const d = parsed.data;
  if (!d.items.some((i) => i.qty > 0)) return { error: 'Enter at least one item.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('create_trip', {
    p_truck_id: d.truckId,
    p_route_id: d.routeId,
    p_driver_id: d.driverId,
    p_salesman_id: d.salesmanId,
    p_opening_cash: d.openingCash,
    p_items: d.items.filter((i) => i.qty > 0).map((i) => ({ product_id: i.productId, qty: i.qty })),
  });
  if (error) return { error: errorText(error) };
  revalidatePath('/admin', 'layout');
  return {};
}

const EditTripLoad = z.object({
  tripId: z.uuid(),
  openingCash: z.number().int().min(0, 'Opening cash can’t be negative.'),
  items: z.array(z.object({ productId: z.uuid(), qty: z.number().int().min(0) })),
});

/**
 * Edit load / opening cash: fixes a typing mistake in Create Trip after the truck left
 * (not a top-up; the total per item is replaced). Allowed until the trip is closed.
 * The database function checks loaded ≥ already given, keeps the trip price of items
 * already loaded, recomputes expected cash when SENT, and writes the audit log.
 */
export async function editTripLoad(input: z.input<typeof EditTripLoad>): Promise<ActionResult> {
  await requireAdmin();
  const parsed = EditTripLoad.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the form.' };
  const d = parsed.data;
  if (!d.items.some((i) => i.qty > 0)) return { error: 'Enter at least one item.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('edit_trip_load', {
    p_trip_id: d.tripId,
    p_opening_cash: d.openingCash,
    // Items left out (or qty 0) are removed from the load.
    p_items: d.items.filter((i) => i.qty > 0).map((i) => ({ product_id: i.productId, qty: i.qty })),
  });
  if (error) return { error: errorText(error) };
  revalidatePath('/admin', 'layout');
  return {};
}

const EditPayment = z.object({
  deliveryId: z.uuid(),
  cash: z.number().int().min(0, 'Amounts can’t be negative.'),
  gpay: z.number().int().min(0, 'Amounts can’t be negative.'),
  lateGpay: z.number().int().min(0, 'Amounts can’t be negative.'),
});

/**
 * Admin edits a shop entry's payment only (items and bill stay as the salesman entered them),
 * until the trip is closed: cash and GPay paid at the shop, and lateGpay = GPay the shop sent
 * after the visit. GPay lowers the shop balance and counts in the day's GPay; only cash
 * changes expected cash.
 */
export async function editPayment(input: z.input<typeof EditPayment>): Promise<ActionResult> {
  await requireAdmin();
  const parsed = EditPayment.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the form.' };
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc('edit_payment', {
    p_delivery_id: d.deliveryId, p_cash: d.cash, p_gpay: d.gpay, p_late_gpay: d.lateGpay,
  });
  if (error) return { error: errorText(error) };
  revalidatePath('/admin', 'layout');
  return {};
}

/** "Cash received – close trip": SENT → SETTLED. Locked for everyone after this. */
export async function closeTrip(tripId: string): Promise<ActionResult> {
  await requireAdmin();
  if (!z.uuid().safeParse(tripId).success) return { error: 'Unknown trip.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('close_trip', { p_trip_id: tripId });
  if (error) return { error: errorText(error) };
  revalidatePath('/admin', 'layout');
  return {};
}
