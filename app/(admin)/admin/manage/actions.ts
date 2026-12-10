'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient, pinPepper } from '@/lib/supabase/admin';
import { isPin, normalisePhone } from '@/lib/auth-core';
import { upsertSalesmanLogin } from '@/lib/salesman-login';
import { isUpiId } from '@/lib/upi';
import { KINDS, isKind, type Kind } from './kinds';
import { ADMIN_MESSAGES, rpcCode } from '@/lib/rpc-errors';
import type { ShopPaymentRow } from '@/lib/types';

export type SaveResult = { error?: string };

const text = z.string().trim();
const optText = text.transform((v) => v || null);
const money = z.string().trim().regex(/^\d*$/, 'Use whole rupees, digits only.').transform((v) => (v ? Number(v) : 0));
const optPhone = text.transform((v, ctx) => {
  if (!v) return null;
  const p = normalisePhone(v);
  if (!p) { ctx.addIssue({ code: 'custom', message: 'Phone must have 10 digits.' }); return z.NEVER; }
  return p;
});

// Server-side validation of every master. The first field must not be empty.
const SCHEMAS = {
  drivers: z.object({ name: text.min(1, 'Name is required.'), phone: optPhone }),
  trucks: z.object({ number: text.min(1, 'Vehicle number is required.').transform((v) => v.toUpperCase()) }),
  routes: z.object({ name: text.min(1, 'Route name is required.') }),
  shops: z.object({
    name: text.min(1, 'Shop name is required.'),
    area: text.min(1, 'Area is required.'),
    route_id: z.uuid('Choose a route.'),
    owner: optText, phone: optPhone, landmark: optText,
    balance: money,
  }),
  items: z.object({
    name_en: text.min(1, 'English name is required.'),
    name_ta: text,
    price: text.min(1, 'Price is required.').pipe(money),
    sort_order: money,
  }),
  reasons: z.object({
    name_en: text.min(1, 'English name is required.'),
    name_ta: text,
    sort_order: money,
  }),
  salesmen: z.object({
    name: text.min(1, 'Name is required.'),
    phone: text.transform((v, ctx) => {
      const p = normalisePhone(v);
      if (!p) { ctx.addIssue({ code: 'custom', message: 'Salesman phone must be 10 digits (used to log in).' }); return z.NEVER; }
      return p;
    }),
    pin: text,
  }),
} satisfies Record<Kind, z.ZodType>;

const done = () => revalidatePath('/admin', 'layout');

function friendly(message: string | undefined): string {
  if (message?.includes('trucks_number_uniq')) return 'This vehicle number already exists.';
  if (message?.includes('routes_name_uniq')) return 'A route with this name already exists.';
  if (message?.includes('expense_reasons_name_uniq')) return 'This expense reason already exists.';
  if (message?.includes('salesmen_phone_key')) return 'Another salesman has this phone.';
  return 'Could not save. Please try again.';
}

/** Add (id = null) or edit one master row. */
export async function saveMaster(kind: string, id: string | null, values: Record<string, string>, shopIds: string[] = []): Promise<SaveResult> {
  const me = await requireAdmin();
  if (!isKind(kind)) return { error: 'Unknown list.' };
  if (id !== null && !z.uuid().safeParse(id).success) return { error: 'Unknown row.' };

  const parsed = SCHEMAS[kind].safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the fields.' };
  const data = parsed.data;

  if (kind === 'salesmen') return saveSalesman(id, data as z.infer<typeof SCHEMAS.salesmen>);

  const supabase = await createClient();

  if (kind === 'routes') {
    // Name + which shops are on it, in one step (RPC).
    const ids = z.array(z.uuid()).safeParse(shopIds);
    if (!ids.success) return { error: 'Please pick shops again.' };
    const { error } = await supabase.rpc('save_route', { p_route_id: id, p_name: (data as { name: string }).name, p_shop_ids: ids.data });
    if (error) return { error: friendly(error.message) };
    done();
    return {};
  }

  const table = KINDS[kind].table;
  let row: Record<string, unknown> = data;
  if (kind === 'shops') {
    row = { ...row, is_new: false }; // admin saved it → reviewed (prototype: "Saving marks it as checked")
    if (id) {
      // A shop's credit balance changes money owed: keep a record when the admin edits it by hand.
      const { data: old } = await supabase.from('shops').select('balance').eq('id', id).maybeSingle();
      const { balance } = data as z.infer<typeof SCHEMAS.shops>;
      if (old && old.balance !== balance) {
        await supabase.from('audit_log').insert({
          user_id: me.userId, action: 'edit_shop_balance', entity: 'shop', entity_id: id,
          before: { balance: old.balance }, after: { balance },
        });
      }
    }
  }

  const { error } = id
    ? await supabase.from(table).update(row).eq('id', id)
    : await supabase.from(table).insert(row);
  if (error) return { error: friendly(error.message) };
  done();
  return {};
}

/**
 * Salesmen need the secret key: the login (Auth user) changes with the phone and PIN.
 * The PIN is never stored. Password = HMAC(PIN_PEPPER, phone:pin), so a new phone needs a PIN too.
 */
async function saveSalesman(id: string | null, data: { name: string; phone: string; pin: string }): Promise<SaveResult> {
  const admin = createAdminClient();
  if (data.pin && !isPin(data.pin)) return { error: 'PIN must be 4 digits.' };

  if (!id) {
    if (!data.pin) return { error: 'Set a 4-digit PIN for the new salesman.' };
    const { data: created, error } = await admin
      .from('salesmen').insert({ name: data.name, phone: data.phone }).select('id, phone, user_id').single();
    if (error) return { error: friendly(error.message) };
    try {
      await upsertSalesmanLogin(admin, pinPepper(), created, data.pin);
    } catch {
      await admin.from('salesmen').update({ active: false }).eq('id', created.id); // never delete; switch off instead
      return { error: 'Salesman saved but the login could not be created. Edit them and set the PIN again.' };
    }
    done();
    return {};
  }

  const { data: old, error: readError } = await admin.from('salesmen').select('id, phone, user_id').eq('id', id).maybeSingle();
  if (readError || !old) return { error: 'Salesman not found.' };
  const phoneChanged = old.phone !== data.phone;
  if ((phoneChanged || !old.user_id) && !data.pin) {
    return { error: 'The login changes with the phone. Please also set a new 4-digit PIN.' };
  }

  const { error } = await admin.from('salesmen').update({ name: data.name, phone: data.phone }).eq('id', id);
  if (error) return { error: friendly(error.message) };
  if (data.pin) {
    try {
      await upsertSalesmanLogin(admin, pinPepper(), { ...old, phone: data.phone }, data.pin);
    } catch {
      if (phoneChanged) await admin.from('salesmen').update({ phone: old.phone }).eq('id', id); // keep phone and login in step
      return { error: 'Could not update the login. Please try again.' };
    }
  }
  done();
  return {};
}

/** Active / Inactive switch. Master data is never deleted. */
export async function setActive(kind: string, id: string, active: boolean): Promise<SaveResult> {
  await requireAdmin();
  if (!isKind(kind) || !z.uuid().safeParse(id).success || typeof active !== 'boolean') return { error: 'Unknown row.' };
  const supabase = await createClient();
  const { error } = await supabase.from(KINDS[kind].table).update({ active }).eq('id', id);
  if (error) return { error: 'Could not change. Please try again.' };
  done();
  return {};
}


/* ---------------- Shop payments (money paid outside a trip entry) ---------------- */

/** Last 10 payments of a shop, newest first. */
export async function listShopPayments(shopId: string): Promise<{ rows?: ShopPaymentRow[]; error?: string }> {
  await requireAdmin();
  if (!z.uuid().safeParse(shopId).success) return { error: 'Unknown shop.' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('shop_payments')
    .select('id, shop_id, paid_on, mode, amount, note, prev_balance, new_balance')
    .eq('shop_id', shopId).order('created_at', { ascending: false }).limit(10);
  if (error) return { error: 'Could not load payments.' };
  return { rows: data as ShopPaymentRow[] };
}

const ShopPayment = z.object({
  shopId: z.uuid(),
  mode: z.enum(['CASH', 'GPAY']),
  amount: z.number().int().min(1, 'Enter the amount paid.'),
  note: z.string().trim().max(200),
});

/**
 * Record a payment on a shop, e.g. GPay that came after the trip was closed.
 * The database function lowers the balance in the same step (no overpaying) and
 * writes the audit log. Returns the new balance so the open form can show it.
 */
export async function recordShopPayment(input: z.input<typeof ShopPayment>): Promise<{ error?: string; newBalance?: number }> {
  await requireAdmin();
  const parsed = ShopPayment.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the form.' };
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc('record_shop_payment', {
    p_shop_id: d.shopId, p_mode: d.mode, p_amount: d.amount, p_note: d.note || null,
  });
  if (error) {
    const code = rpcCode(error);
    return { error: code === 'OVERPAID' ? 'Payment is more than the shop’s balance.' : ADMIN_MESSAGES[code] ?? ADMIN_MESSAGES.GENERIC! };
  }
  const { data } = await supabase.from('shops').select('balance').eq('id', d.shopId).maybeSingle();
  done();
  return { newBalance: data?.balance };
}


/* ---------------- UPI for the GPay QR (one settings row) ---------------- */

const Upi = z.object({
  upi_id: text.refine((v) => !v || isUpiId(v), 'Enter the full UPI ID, e.g. 9445529655@okaxis. A phone number alone is not a UPI ID.')
    .transform((v) => v || null),   // empty = no QR
  upi_name: text.max(50, 'Name: at most 50 letters.'),
});

/** Where shops pay by UPI. The database writes the audit log (trigger on app_settings). */
export async function saveUpi(values: { upi_id: string; upi_name: string }): Promise<SaveResult> {
  await requireAdmin();
  const parsed = Upi.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the fields.' };
  const supabase = await createClient();
  const { error } = await supabase.from('app_settings').update(parsed.data).eq('id', true);
  if (error) return { error: 'Could not save. Please try again.' };
  done();
  return {};
}
