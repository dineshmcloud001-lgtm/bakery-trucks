import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { checkedRead, requireAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { niceDate, todayIST } from '@/lib/dates';
import { balanceText, fmtPhone, inr } from '@/lib/format';
import type { DriverRow, ExpenseReasonRow, ProductRow, RouteRow, SalesmanRow, ShopRow, TruckRow } from '@/lib/types';
import { BackArrow } from '@/components/ui/Icons';
import { KINDS, isKind, type Kind, type ManageRow } from '../kinds';
import { ManageList } from './ManageList';
import { TA } from '@/lib/i18n/admin-ta';

const STATUS_WORD = { ON_ROUTE: 'On Road', SENT: 'Back', SETTLED: 'Closed' } as const;

export default function ManageKindPage({ params }: PageProps<'/admin/manage/[kind]'>) {
  return (
    <main className="adm">
      <Suspense fallback={<div className="loading">Loading…</div>}>
        <KindList params={params} />
      </Suspense>
    </main>
  );
}

async function KindList({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (!isKind(kind)) notFound();
  const K = KINDS[kind];
  const [, { rows, routes, shops }] = await checkedRead(requireAdmin, () => loadRows(kind));
  return (
    <>
      <div className="ah">
        <Link className="btn ghost bkb" href="/admin/manage"><BackArrow />Back</Link>
        <h2>{K.icon} {K.title}</h2>
      </div>
      <ManageList kind={kind} rows={rows} routes={routes} shops={shops} />
    </>
  );
}

const s = (v: string | number | null | undefined) => (v === null || v === undefined ? '' : String(v));

/** Reads one master list and shapes it for the list + edit sheet. */
async function loadRows(kind: Kind): Promise<{
  rows: ManageRow[];
  routes: { id: string; name: string; active: boolean }[];
  shops: { id: string; name: string; area: string; route_id: string | null; active: boolean }[];
}> {
  const supabase = await createClient();
  const none = { routes: [], shops: [] };

  switch (kind) {
    case 'drivers': {
      const { data } = await supabase.from('drivers').select('id, name, phone, active').order('name');
      return { ...none, rows: ((data ?? []) as DriverRow[]).map((d) => ({
        id: d.id, active: d.active, main: d.name, sub: fmtPhone(d.phone), values: { name: d.name, phone: fmtPhone(d.phone) },
      })) };
    }
    case 'salesmen': {
      const { data } = await supabase.from('salesmen').select('id, name, phone, user_id, active').order('name');
      return { ...none, rows: ((data ?? []) as SalesmanRow[]).map((x) => ({
        id: x.id, active: x.active, main: x.name,
        sub: `${fmtPhone(x.phone)} · ${x.user_id ? 'PIN ••••' : 'no PIN yet'}`,
        values: { name: x.name, phone: fmtPhone(x.phone), pin: '' }, // the PIN is never stored or shown
      })) };
    }
    case 'trucks': {
      const [{ data }, { data: trips }] = await Promise.all([
        supabase.from('trucks').select('id, number, active').order('number'),
        // Today's trips, plus earlier trips not closed yet (they stay until admin closes them).
        supabase.from('trips').select('truck_id, status, trip_date').or(`trip_date.eq.${todayIST()},status.neq.SETTLED`),
      ]);
      const today = todayIST();
      const tripOf = (truckId: string) => {
        const mine = (trips ?? []).filter((x) => x.truck_id === truckId);
        return mine.find((x) => x.trip_date === today) ?? mine[0];
      };
      return { ...none, rows: ((data ?? []) as TruckRow[]).map((t) => {
        const tr = tripOf(t.id);
        const st = tr ? STATUS_WORD[tr.status as keyof typeof STATUS_WORD] : 'No trip';
        const sub = tr && tr.trip_date !== today ? `Not closed: ${st} (${niceDate(tr.trip_date)})` : `Today: ${st}`;
        return { id: t.id, active: t.active, main: t.number, sub, values: { number: t.number } };
      }) };
    }
    case 'routes': {
      const [{ data }, { data: shops }] = await Promise.all([
        supabase.from('routes').select('id, name, active').order('name'),
        supabase.from('shops').select('id, name, area, route_id, active').order('name'),
      ]);
      const allShops = (shops ?? []) as ShopRow[];
      return {
        routes: [],
        shops: allShops,
        rows: ((data ?? []) as RouteRow[]).map((r) => {
          const on = allShops.filter((x) => x.route_id === r.id);
          const active = on.filter((x) => x.active);
          return {
            id: r.id, active: r.active, main: r.name,
            sub: `${active.length} ${TA.shops}: ${active.map((x) => x.name).join(', ')}`,
            values: { name: r.name }, shopIds: on.map((x) => x.id),
          };
        }),
      };
    }
    case 'shops': {
      const [{ data }, { data: routes }] = await Promise.all([
        supabase.from('shops').select('id, name, area, route_id, owner, phone, landmark, balance, is_new, active')
          .order('is_new', { ascending: false }).order('name'),
        supabase.from('routes').select('id, name, active').order('name'),
      ]);
      const allRoutes = (routes ?? []) as RouteRow[];
      const routeName = new Map(allRoutes.map((r) => [r.id, r.name]));
      return {
        shops: [],
        routes: allRoutes,
        rows: ((data ?? []) as ShopRow[]).map((x) => ({
          id: x.id, active: x.active, main: x.name, isNew: x.is_new,
          sub: `${x.area} · ${(x.route_id && routeName.get(x.route_id)) || 'No route'} · ${balanceText(x.balance, TA.bal, TA.owedToShop)}`,
          values: {
            name: x.name, area: x.area, route_id: s(x.route_id), owner: s(x.owner), phone: fmtPhone(x.phone),
            landmark: s(x.landmark), balance: s(x.balance),
          },
        })),
      };
    }
    case 'items': {
      const { data } = await supabase.from('products').select('id, name_en, name_ta, price, sort_order, active').order('sort_order').order('name_en');
      return { ...none, rows: ((data ?? []) as ProductRow[]).map((p) => ({
        id: p.id, active: p.active, main: p.name_en, sub: `${p.name_ta} · ${inr(p.price)}`,
        values: { name_en: p.name_en, name_ta: p.name_ta, price: s(p.price), sort_order: s(p.sort_order) },
      })) };
    }
    case 'reasons': {
      const { data } = await supabase.from('expense_reasons').select('id, name_en, name_ta, sort_order, active').order('sort_order').order('name_en');
      return { ...none, rows: ((data ?? []) as ExpenseReasonRow[]).map((r) => ({
        id: r.id, active: r.active, main: r.name_en, sub: r.name_ta || '—',
        values: { name_en: r.name_en, name_ta: r.name_ta, sort_order: s(r.sort_order) },
      })) };
    }
  }
}
