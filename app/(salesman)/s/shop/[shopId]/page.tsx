import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { itemName, itemOther } from '@/lib/i18n';
import { createClient } from '@/lib/supabase/server';
import { upiFromRow } from '@/lib/upi';
import { loadSalesmanDay } from '../../data';
import { ShopFormLoader } from './ShopFormLoader';
import type { FormItem, ShopFormProps } from './ShopForm';

export const metadata = { title: 'Shop' };

export default function ShopPage({ params }: PageProps<'/s/shop/[shopId]'>) {
  return (
    <Suspense fallback={<div className="S"><div className="loading">…</div></div>}>
      <ShopEntry params={params} />
    </Suspense>
  );
}

async function ShopEntry({ params }: { params: Promise<{ shopId: string }> }) {
  const { shopId } = await params;
  const supabase = await createClient();
  const [day, { data: settings }] = await Promise.all([
    loadSalesmanDay(),
    // Where shops pay by UPI (admin sets it; RLS: every logged-in user may read it).
    supabase.from('app_settings').select('upi_id, upi_name').maybeSingle(),
  ]);
  if (!day.trip || day.view.status !== 'ON_ROUTE') redirect('/s');
  const shop = day.shops.find((s) => s.id === shopId);
  if (!shop) redirect('/s');

  const lang = day.lang;
  const existing = day.deliveries.find((d) => d.shop_id === shopId) ?? null;
  const own = new Map(existing?.delivery_items.map((i) => [i.product_id, i]) ?? []);
  const product = new Map(day.products.map((p) => [p.id, p]));
  const names = (id: string) => {
    const p = product.get(id);
    return p ? { name: itemName(lang, p), other: itemOther(lang, p) } : { name: '?', other: '' };
  };

  // Items on the truck. "Left" counts this shop's own give back in when editing,
  // because saving the edit replaces it (the database checks the same way).
  const items: FormItem[] = day.view.items
    .filter((it) => it.loaded > 0 || own.has(it.id))
    .map((it) => ({
      id: it.id, ...names(it.id),
      price: own.get(it.id)?.price_snapshot ?? it.price,
      loaded: it.loaded > 0,
      leftForThis: Math.max(0, it.left + (own.get(it.id)?.given_qty ?? 0)),
      give: own.get(it.id)?.given_qty ?? 0,
      back: own.get(it.id)?.return_qty ?? 0,
    }));

  // Expired take-back of an item not loaded today (owner rule 3 Dec): priced at today's item price.
  const extra: FormItem[] = day.products
    .filter((p) => p.active && !items.some((i) => i.id === p.id))
    .map((p) => ({ id: p.id, ...names(p.id), price: p.price, loaded: false, leftForThis: 0, give: 0, back: 0 }));

  // Old balance before this entry. Editing: take this entry's effect off the shop balance
  // (its bill, the money received and any GPay that came later; only admin sets that).
  const prevBalance = existing
    ? shop.balance - (existing.net_bill - existing.cash_received - existing.gpay_received - existing.late_gpay)
    : shop.balance;

  const props: ShopFormProps = {
    lang, tripId: day.trip.id,
    shop: { id: shop.id, name: shop.name, area: shop.area },
    deliveryId: existing?.id ?? null,
    prevBalance, items, extra,
    cash: existing ? existing.cash_received : null,
    gpay: existing ? existing.gpay_received : null,
    gpayTxn: existing?.gpay_txn_id ?? null,
    lateGpay: existing?.late_gpay ?? 0,
    upi: upiFromRow(settings),
  };
  return <ShopFormLoader {...props} />;
}
