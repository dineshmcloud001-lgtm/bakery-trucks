'use client';
import Link from 'next/link';
import { startTransition, useState } from 'react';
import { inr } from '@/lib/format';
import { niceDate } from '@/lib/dates';
import type { TripView } from '@/lib/trip-view';
import { useLiveRefresh } from '@/lib/use-live-refresh';
import { useToast } from '@/components/ui/Toast';
import { TA } from '@/lib/i18n/admin-ta';
import { logout } from '@/app/login/actions';
import { CreateTripSheet, type TripOptions } from './CreateTripSheet';
import { ReportSheet } from './ReportSheet';
import { EditLoadSheet } from './EditLoadSheet';
import { PaymentSheet } from './PaymentSheet';
import { ShopsSheet } from './ShopsSheet';

export interface TruckCardData {
  truckId: string;
  number: string;
  trip: TripView | null;
  last: { routeId: string; driverId: string; salesmanId: string } | null;
}
export interface DashboardProps { today: string; cards: TruckCardData[]; options: TripOptions }

// SPEC-v2 §3: status badge and card buttons
const STATUS = {
  NONE: { label: 'No trip', cls: 'b-NONE' },
  ON_ROUTE: { label: 'On Road', cls: 'b-ON_ROUTE' },
  SENT: { label: 'Back', cls: 'b-SENT' },
  SETTLED: { label: 'Closed', cls: 'b-SETTLED' },
} as const;

type Open = { kind: 'trip' | 'report' | 'shops' | 'load' | 'payment'; truckId: string; deliveryId?: string } | null;

export function Dashboard({ today, cards, options }: DashboardProps) {
  const live = useLiveRefresh();
  const [open, setOpen] = useState<Open>(null);
  const [toast, showToast] = useToast();
  const card = open && cards.find((c) => c.truckId === open.truckId);

  return (
    <>
      <div className="ah dash">
        <div className="dt">
          <span className={`live${live ? '' : ' off'}`}><i />{live ? 'Live' : 'Connecting…'}</span> {niceDate(today)}
        </div>
        <div className="hb">
          <Link className="btn ghost" href="/admin/manage">⚙️ Manage</Link>
          <button className="btn ghost" onClick={() => startTransition(() => logout('/login/admin'))}>🚪 Logout</button>
        </div>
      </div>

      {cards.length === 0 && <div className="empty">No active trucks. Add trucks in ⚙️ Manage → Trucks.</div>}
      <div className="grid">
        {cards.map((c, i) => <TruckCard key={c.truckId} c={c} today={today} color={i % 5} onOpen={(kind) => setOpen({ kind, truckId: c.truckId })} />)}
      </div>

      {open?.kind === 'trip' && card && (
        <CreateTripSheet truck={card} options={options} today={today}
          onClose={() => setOpen(null)} onSaved={() => { setOpen(null); showToast('Trip saved. Truck is on the road.'); }} />
      )}
      {open?.kind === 'report' && card && (
        <ReportSheet number={card.number} trip={card.trip} today={today}
          onClose={() => setOpen(null)} onClosed={() => { setOpen(null); showToast('Trip closed and locked.'); }}
          onEditLoad={() => setOpen({ kind: 'load', truckId: card.truckId })}
          onEditPayment={(deliveryId) => setOpen({ kind: 'payment', truckId: card.truckId, deliveryId })} />
      )}
      {open?.kind === 'payment' && card?.trip && (() => {
        const entry = card.trip.visited.find((d) => d.deliveryId === open.deliveryId);
        return entry && (
          <PaymentSheet number={card.number} entry={entry}
            onClose={() => setOpen({ kind: 'report', truckId: card.truckId })}
            onSaved={() => { setOpen({ kind: 'report', truckId: card.truckId }); showToast('Payment updated.'); }} />
        );
      })()}
      {open?.kind === 'load' && card?.trip && (
        <EditLoadSheet number={card.number} trip={card.trip} items={options.items}
          onClose={() => setOpen({ kind: 'report', truckId: card.truckId })}
          onSaved={() => { setOpen({ kind: 'report', truckId: card.truckId }); showToast('Load updated.'); }} />
      )}
      {open?.kind === 'shops' && card?.trip && <ShopsSheet number={card.number} trip={card.trip} onClose={() => setOpen(null)} />}
      {toast}
    </>
  );
}

function TruckCard({ c, today, color, onOpen }: {
  c: TruckCardData; today: string; color: number; onOpen: (k: 'trip' | 'report' | 'shops') => void;
}) {
  const tr = c.trip;
  const st = STATUS[tr ? tr.status : 'NONE'];
  const { done, total } = tr?.progress ?? { done: 0, total: 0 };
  const notVisited = total - done;

  return (
    <article className="tc" style={{ background: `var(--c${color})` }}>
      <div className="th">
        <h3>🚚 {c.number}</h3>
        <span className={`bdg ${st.cls}`}><i />{st.label}</span>
      </div>
      <div className="who">{tr ? `${tr.driverName} · ${tr.salesmanName}` : ' '}</div>
      {tr && <div className="rtb"><span>🗺️ {TA.route}</span><b>{tr.routeName}</b></div>}

      {!tr ? (
        <div className="empty">No trip created for today.<br />Tap <b>Create Trip</b>.</div>
      ) : (
        <>
          <div className="stats">
            <div><small>{TA.sales}</small><b>{inr(tr.sales)}</b></div>
            <div><small>{TA.cashIn}</small><b>{inr(tr.cash)}</b></div>
          </div>
          <button className="pbtn" onClick={() => onOpen('shops')} aria-label="See visited and not visited shops">
            <div className="prow"><span>{TA.shopsDone}</span><b>{done} / {total} ›</b></div>
            <div className="bar"><i style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} /></div>
            {notVisited
              ? <small className="nv">{TA.notVisited}: {notVisited} · tap to see</small>
              : <small className="nv ok">{TA.allVisited} · tap to see</small>}
          </button>
          {/* An earlier trip still open: it must be closed before this truck gets a new trip. */}
          {tr.date !== today && (
            <div className="note old">📅 Trip of {niceDate(tr.date)} is not closed. Close it before a new trip.
              {tr.status === 'ON_ROUTE' && <> Salesman must send End of day.</>}</div>
          )}
          {tr.status === 'SENT' && <div className="note">Salesman sent the day. Check the cash, then close the trip.</div>}
        </>
      )}

      <div className="acts">
        {!tr && <>
          <button className="btn" onClick={() => onOpen('trip')}>➕ Create Trip</button>
          <button className="btn" onClick={() => onOpen('report')}>📊 Reports</button>
        </>}
        {tr?.status === 'ON_ROUTE' && <>
          <div className="onr">🚚 Truck on road</div>
          <button className="btn" onClick={() => onOpen('report')}>📊 Reports</button>
        </>}
        {tr?.status === 'SENT' && <button className="btn ok full" onClick={() => onOpen('report')}>✔ Close trip</button>}
        {tr?.status === 'SETTLED' && <button className="btn full" onClick={() => onOpen('report')}>📊 Reports</button>}
      </div>
    </article>
  );
}
