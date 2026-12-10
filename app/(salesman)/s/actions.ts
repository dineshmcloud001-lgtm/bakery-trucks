'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { checkedRead, requireSalesman } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { rpcCode } from '@/lib/rpc-errors';
import { todayIST } from '@/lib/dates';
import { myTripFilter } from '@/lib/trip-data';
import { en, type TKey } from '@/lib/i18n/en';

/** Errors come back as message keys; the screen shows them in the salesman's language. */
export type SResult = { error?: TKey; id?: string; difference?: number };

function errorKey(e: { message?: string }): TKey {
  const key = `err_${rpcCode(e)}`;
  return key in en ? (key as TKey) : 'err_GENERIC';
}

const done = () => revalidatePath('/s', 'layout');

/**
 * Today's trip id comes from the session (RLS), never from the browser.
 * Read alongside the login check (checkedRead); the RPC write still waits for both.
 */
async function myTripId(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data } = await supabase.from('trips').select('id').or(myTripFilter(todayIST())).maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

const Lines = z.array(z.object({
  productId: z.uuid(),
  give: z.number().int().min(0),
  back: z.number().int().min(0),
})).max(200);

// Paid at the shop: cash and GPay can both be used (owner decision, 9 Dec).
const Entry = z.object({
  cash: z.number().int().min(0),
  gpay: z.number().int().min(0),
  // 12-digit UPI transaction ID, needed when gpay > 0 (owner decision, 10 Dec). The database checks it.
  gpayTxn: z.string().max(40).default(''),
  lines: Lines,
});

const toRpcLines = (lines: z.infer<typeof Lines>) =>
  lines.filter((l) => l.give > 0 || l.back > 0).map((l) => ({ product_id: l.productId, give: l.give, back: l.back }));

/**
 * Save a shop. The database function checks the trip, stock on the truck, the
 * no-overpaying rule, and writes the entry + items + shop balance in one transaction.
 */
export async function saveDelivery(shopId: string, input: z.input<typeof Entry>): Promise<SResult> {
  const parsed = Entry.safeParse(input);
  if (!parsed.success || !z.uuid().safeParse(shopId).success) return { error: 'err_GENERIC' };
  const supabase = await createClient();
  const [, tripId] = await checkedRead(requireSalesman, () => myTripId(supabase));
  if (!tripId) return { error: 'noTrip' };
  const { data, error } = await supabase.rpc('save_delivery', {
    p_trip_id: tripId, p_shop_id: shopId, p_cash: parsed.data.cash,
    p_gpay: parsed.data.gpay, p_lines: toRpcLines(parsed.data.lines), p_gpay_txn: parsed.data.gpayTxn || null,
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
    p_delivery_id: deliveryId, p_cash: parsed.data.cash,
    p_gpay: parsed.data.gpay, p_lines: toRpcLines(parsed.data.lines), p_gpay_txn: parsed.data.gpayTxn || null,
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
  const parsed = NewShop.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return { error: field === 'name' ? 'needName' : field === 'area' ? 'needArea' : 'err_GENERIC' };
  }
  const d = parsed.data;
  const supabase = await createClient();
  const [, tripId] = await checkedRead(requireSalesman, () => myTripId(supabase));
  if (!tripId) return { error: 'noTrip' };
  const { data, error } = await supabase.rpc('add_shop', {
    p_trip_id: tripId, p_name: d.name, p_area: d.area,
    p_owner: d.owner || null, p_phone: d.phone || null, p_landmark: d.landmark || null, p_balance: d.balance,
  });
  if (error) return { error: errorKey(error) };
  done();
  return { id: data as string };
}

const Settlement = z.object({
  // Count of notes per value; the database multiplies and adds (calc.countedCash).
  denominations: z.partialRecord(z.enum(['500', '200', '100', '50', '20', '10']), z.number().int().min(0).max(100_000)),
  coins: z.number().int().min(0).max(10_000_000),
  // Each expense: amount, a reason from admin's list, an optional short note.
  expenses: z.array(z.object({
    amount: z.number().int().min(1).max(10_000_000),
    reasonId: z.uuid(),
    note: z.string().trim().max(100),
  })).max(50),
});

/**
 * End of day, step 4 "Send to admin". The database recomputes expected cash,
 * counted cash and the difference, and moves the trip ON_ROUTE → SENT.
 * After this the salesman can't change anything.
 */
export async function sendSettlement(input: z.input<typeof Settlement>): Promise<SResult> {
  const parsed = Settlement.safeParse(input);
  if (!parsed.success) {
    const tagMissing = parsed.error.issues.some((i) => i.path.includes('reasonId'));
    return { error: tagMissing ? 'err_NEED_EXPENSE_TAG' : 'err_GENERIC' };
  }
  const supabase = await createClient();
  const [, tripId] = await checkedRead(requireSalesman, () => myTripId(supabase));
  if (!tripId) return { error: 'noTrip' };
  const { data, error } = await supabase.rpc('send_settlement', {
    p_trip_id: tripId,
    p_denominations: parsed.data.denominations,
    p_coins: parsed.data.coins,
    p_expenses: parsed.data.expenses.map((e) => ({ amount: e.amount, reason_id: e.reasonId, note: e.note || null })),
  });
  if (error) return { error: errorKey(error) };
  done();
  revalidatePath('/admin', 'layout');
  return { difference: data as number };
}
