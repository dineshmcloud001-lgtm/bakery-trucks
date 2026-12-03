'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireSalesman } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { rpcCode } from '@/lib/rpc-errors';
import { todayIST } from '@/lib/dates';
import { en, type TKey } from '@/lib/i18n/en';

/** Errors come back as message keys; the screen shows them in the salesman's language. */
export type SResult = { error?: TKey; id?: string; difference?: number };

function errorKey(e: { message?: string }): TKey {
  const key = `err_${rpcCode(e)}`;
  return key in en ? (key as TKey) : 'err_GENERIC';
}

const done = () => revalidatePath('/s', 'layout');

/** Today's trip id comes from the session (RLS), never from the browser. */
async function myTripId(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data } = await supabase.from('trips').select('id').eq('trip_date', todayIST()).maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

const Lines = z.array(z.object({
  productId: z.uuid(),
  give: z.number().int().min(0),
  back: z.number().int().min(0),
})).max(200);

const Entry = z.object({
  mode: z.enum(['CASH', 'GPAY']),
  received: z.number().int().min(0),
  lines: Lines,
});

const toRpcLines = (lines: z.infer<typeof Lines>) =>
  lines.filter((l) => l.give > 0 || l.back > 0).map((l) => ({ product_id: l.productId, give: l.give, back: l.back }));

/**
 * Save a shop. The database function checks the trip, stock on the truck, the
 * no-overpaying rule, and writes the entry + items + shop balance in one transaction.
 */
export async function saveDelivery(shopId: string, input: z.input<typeof Entry>): Promise<SResult> {
  await requireSalesman();
  const parsed = Entry.safeParse(input);
  if (!parsed.success || !z.uuid().safeParse(shopId).success) return { error: 'err_GENERIC' };
  const supabase = await createClient();
  const tripId = await myTripId(supabase);
  if (!tripId) return { error: 'noTrip' };
  const { data, error } = await supabase.rpc('save_delivery', {
    p_trip_id: tripId, p_shop_id: shopId, p_mode: parsed.data.mode,
    p_received: parsed.data.received, p_lines: toRpcLines(parsed.data.lines),
  });
  if (error) return { error: errorKey(error) };
  done();
  return { id: data as string };
}

/** ✎ Edit a done shop (same row, same place in the list). */
export async function editDelivery(deliveryId: string, input: z.input<typeof Entry>): Promise<SResult> {
  await requireSalesman();
  const parsed = Entry.safeParse(input);
  if (!parsed.success || !z.uuid().safeParse(deliveryId).success) return { error: 'err_GENERIC' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('edit_delivery', {
    p_delivery_id: deliveryId, p_mode: parsed.data.mode,
    p_received: parsed.data.received, p_lines: toRpcLines(parsed.data.lines),
  });
  if (error) return { error: errorKey(error) };
  done();
  return {};
}

/** "Cancel this shop entry": balance and stock go back; the shop is not visited again. */
export async function cancelDelivery(deliveryId: string): Promise<SResult> {
  await requireSalesman();
  if (!z.uuid().safeParse(deliveryId).success) return { error: 'err_GENERIC' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('cancel_delivery', { p_delivery_id: deliveryId });
  if (error) return { error: errorKey(error) };
  done();
  return {};
}

const NewShop = z.object({
  name: z.string().trim().min(1),
  area: z.string().trim().min(1),
  owner: z.string().trim().max(100),
  phone: z.string().trim().max(20),
  landmark: z.string().trim().max(200),
  balance: z.number().int().min(0),
});

/** + Add new shop: joins today's route, flagged New for the admin to check. */
export async function addShop(input: z.input<typeof NewShop>): Promise<SResult> {
  await requireSalesman();
  const parsed = NewShop.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return { error: field === 'name' ? 'needName' : field === 'area' ? 'needArea' : 'err_GENERIC' };
  }
  const d = parsed.data;
  const supabase = await createClient();
  const tripId = await myTripId(supabase);
  if (!tripId) return { error: 'noTrip' };
  const { data, error } = await supabase.rpc('add_shop', {
    p_trip_id: tripId, p_name: d.name, p_area: d.area,
    p_owner: d.owner || null, p_phone: d.phone || null, p_landmark: d.landmark || null, p_balance: d.balance,
  });
  if (error) return { error: errorKey(error) };
  done();
  return { id: data as string };
}
