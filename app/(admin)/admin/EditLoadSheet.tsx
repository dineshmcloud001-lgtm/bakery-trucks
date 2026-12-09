'use client';
import { useState, useTransition } from 'react';
import { inr, toInt } from '@/lib/format';
import { niceDate } from '@/lib/dates';
import type { TripView } from '@/lib/trip-view';
import { Sheet } from '@/components/ui/Sheet';
import { Stepper } from '@/components/ui/Stepper';
import { BackArrow } from '@/components/ui/Icons';
import { editTripLoad } from './actions';
import { TA } from '@/lib/i18n/admin-ta';
import type { TripOptions } from './CreateTripSheet';

/**
 * Edit load / opening cash (admin, until the trip is closed).
 * Fixes a typing mistake made in Create Trip: admin sets the correct TOTAL per item.
 * An item can't go below what the salesman already gave at shops.
 */
export function EditLoadSheet({ number, trip, items, onClose, onSaved }: {
  number: string; trip: TripView; items: TripOptions['items']; onClose: () => void; onSaved: () => void;
}) {
  const loadedNow = trip.items.filter((it) => it.loaded > 0);
  // Rows: every active item, plus any item on this load that has since been switched off.
  const rows = [
    ...items.map((it) => {
      const cur = trip.items.find((x) => x.id === it.id);
      // Already loaded → keeps the trip price; a new item gets today's price.
      return { id: it.id, nameEn: it.name_en, nameTa: it.name_ta, price: cur && cur.loaded > 0 ? cur.price : it.price, given: cur?.given ?? 0 };
    }),
    ...loadedNow.filter((x) => !items.some((it) => it.id === x.id))
      .map((x) => ({ id: x.id, nameEn: x.nameEn, nameTa: x.nameTa, price: x.price, given: x.given })),
  ];

  const [opening, setOpening] = useState(String(trip.openingCash));
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(loadedNow.map((it) => [it.id, it.loaded])));
  const [err, setErr] = useState('');
  const [pending, startTransition] = useTransition();

  const loadValue = rows.reduce((s, r) => s + (qty[r.id] ?? 0) * r.price, 0);

  function save() {
    if (!Object.values(qty).some((q) => q > 0)) { setErr('Enter at least one item.'); return; }
    startTransition(async () => {
      const res = await editTripLoad({
        tripId: trip.id, openingCash: toInt(opening),
        items: Object.entries(qty).map(([productId, q]) => ({ productId, qty: q })),
      });
      if (res.error) setErr(res.error);
      else onSaved();
    });
  }

  return (
    <Sheet
      title={`Edit load – ${number}`}
      sub={<>{niceDate(trip.date)} · {trip.routeName} · {trip.salesmanName}</>}
      onClose={onClose}
      footer={<>
        <div className="lv">{TA.loadValue} <b>{inr(loadValue)}</b></div>
        {err && <span className="err" role="alert">{err}</span>}
        <button className="btn ghost bkb" onClick={onClose}><BackArrow />Back</button>
        <button className="btn" onClick={save} disabled={pending}>{pending ? 'Saving…' : '✔ Save changes'}</button>
      </>}
    >
      <p className="rt">Fix a wrong number from Create Trip. Enter the correct total for each item.
        An item can’t go below what was already given at shops. Every change is kept in the audit log.</p>
      <div className="fld">
        <label htmlFor="f-open">{TA.openingForChange}</label>
        <input id="f-open" className="t" inputMode="numeric" value={opening}
          onChange={(e) => { setOpening(e.target.value.replace(/\D/g, '')); setErr(''); }} />
      </div>
      <h4>{TA.itemsToLoad}</h4>
      {rows.map((r) => (
        <div className="ir" key={r.id}>
          <div className="nm">
            <b>{r.nameEn}</b>
            <small>{r.nameTa} · {inr(r.price)}{r.given > 0 && <> · {TA.given} {r.given}</>}</small>
          </div>
          <Stepper label={r.nameEn} value={qty[r.id] ?? 0} min={r.given}
            onChange={(v) => { setQty((q) => ({ ...q, [r.id]: v })); setErr(''); }} />
        </div>
      ))}
    </Sheet>
  );
}
