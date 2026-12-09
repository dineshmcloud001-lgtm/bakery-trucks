'use client';
import { useState, useTransition } from 'react';
import { inr, toInt } from '@/lib/format';
import { niceDate } from '@/lib/dates';
import { Sheet } from '@/components/ui/Sheet';
import { Stepper } from '@/components/ui/Stepper';
import { BackArrow } from '@/components/ui/Icons';
import { createTrip } from './actions';
import { TA } from '@/lib/i18n/admin-ta';
import type { TruckCardData } from './Dashboard';

type Opt = { id: string; name: string; busy: boolean; why?: string };
export interface TripOptions {
  routes: (Opt & { shops: number })[];
  drivers: Opt[];
  salesmen: Opt[];
  items: { id: string; name_en: string; name_ta: string; price: number }[];
}

/** Create Trip (SPEC-v2 §1): truck → route → driver → salesman → opening cash → items. */
export function CreateTripSheet({ truck, options, today, onClose, onSaved }: {
  truck: TruckCardData; options: TripOptions; today: string; onClose: () => void; onSaved: () => void;
}) {
  // Start from the truck's last trip, unless that person/route is already out today.
  const free = (list: Opt[], id: string | undefined) => (id && list.some((o) => o.id === id && !o.busy) ? id : '');
  const [routeId, setRouteId] = useState(free(options.routes, truck.last?.routeId));
  const [driverId, setDriverId] = useState(free(options.drivers, truck.last?.driverId));
  const [salesmanId, setSalesmanId] = useState(free(options.salesmen, truck.last?.salesmanId));
  const [opening, setOpening] = useState('500');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [err, setErr] = useState('');
  const [pending, startTransition] = useTransition();

  const loadValue = options.items.reduce((s, it) => s + (qty[it.id] ?? 0) * it.price, 0);

  function save() {
    const error = !routeId ? 'Choose a route.' : !driverId ? 'Choose a driver.' : !salesmanId ? 'Choose a salesman.'
      : !Object.values(qty).some((q) => q > 0) ? 'Enter at least one item.' : '';
    if (error) { setErr(error); return; }
    startTransition(async () => {
      const res = await createTrip({
        truckId: truck.truckId, routeId, driverId, salesmanId, openingCash: toInt(opening),
        items: Object.entries(qty).map(([productId, q]) => ({ productId, qty: q })),
      });
      if (res.error) setErr(res.error);
      else onSaved();
    });
  }

  const select = (label: string, id: string, value: string, set: (v: string) => void, list: Opt[], fmt: (o: Opt) => string) => (
    <div className="fld">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="t" value={value} onChange={(e) => { set(e.target.value); setErr(''); }}>
        <option value="">Choose…</option>
        {list.map((o) => <option key={o.id} value={o.id} disabled={o.busy}>{fmt(o)}{o.busy ? ` – ${o.why ?? 'already out today'}` : ''}</option>)}
      </select>
    </div>
  );

  return (
    <Sheet
      title={`Create Trip – ${truck.number}`}
      sub={niceDate(today)}
      onClose={onClose}
      footer={<>
        <div className="lv">{TA.loadValue} <b>{inr(loadValue)}</b></div>
        {err && <span className="err" role="alert">{err}</span>}
        <button className="btn ghost bkb" onClick={onClose}><BackArrow />Back</button>
        <button className="btn" onClick={save} disabled={pending}>{pending ? 'Saving…' : '✔ Save trip'}</button>
      </>}
    >
      <div className="g2">
        {select(`🗺️ ${TA.route}`, 'f-route', routeId, setRouteId, options.routes, (o) => `${o.name} (${(o as TripOptions['routes'][number]).shops} ${TA.shops})`)}
        {select(TA.driver, 'f-driver', driverId, setDriverId, options.drivers, (o) => o.name)}
        {select(TA.salesman, 'f-salesman', salesmanId, setSalesmanId, options.salesmen, (o) => o.name)}
        <div className="fld">
          <label htmlFor="f-open">{TA.openingForChange}</label>
          <input id="f-open" className="t" inputMode="numeric" value={opening} onChange={(e) => setOpening(e.target.value.replace(/\D/g, ''))} />
        </div>
      </div>
      <h4>{TA.itemsToLoad}</h4>
      {options.items.length === 0 && <div className="empty">No active items. Add items in ⚙️ Manage → Items.</div>}
      {options.items.map((it) => (
        <div className="ir" key={it.id}>
          <div className="nm"><b>{it.name_en}</b><small>{it.name_ta} · {inr(it.price)}</small></div>
          <Stepper label={it.name_en} value={qty[it.id] ?? 0} onChange={(v) => { setQty((q) => ({ ...q, [it.id]: v })); setErr(''); }} />
        </div>
      ))}
    </Sheet>
  );
}
