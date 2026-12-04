'use client';
import { useState, useTransition } from 'react';
import { cashResult } from '@/lib/calc';
import { inr } from '@/lib/format';
import { niceDate } from '@/lib/dates';
import type { TripView } from '@/lib/trip-view';
import { Sheet } from '@/components/ui/Sheet';
import { BackArrow } from '@/components/ui/Icons';
import { closeTrip } from './actions';
import { NotVisitedList } from './ShopsSheet';

const STATUS_WORD = { ON_ROUTE: 'On Road', SENT: 'Back', SETTLED: 'Closed' } as const;
const TAG_WORD: Record<string, string> = { DIESEL: 'Diesel', FOOD: 'Food', TOLL: 'Toll', OTHER: 'Other' };

/** Per truck, today: items, money, cash result, visited / not visited. When SENT: close the trip. */
export function ReportSheet({ number, trip, today, onClose, onClosed }: {
  number: string; trip: TripView | null; today: string; onClose: () => void; onClosed: () => void;
}) {
  const [err, setErr] = useState('');
  const [pending, startTransition] = useTransition();
  const back = <button className="btn ghost bkb" onClick={onClose}><BackArrow />Back</button>;

  if (!trip) {
    return (
      <Sheet title={`Report – ${number}`} sub={niceDate(today)} onClose={onClose} footer={back}>
        <div className="empty">No trip for this truck today.</div>
      </Sheet>
    );
  }

  // Column totals for the two tables (grand total row).
  const sumItems = (k: 'loaded' | 'given' | 'back' | 'left') => trip.items.reduce((a, i) => a + i[k], 0);
  const sumVisited = (k: 'bill' | 'received' | 'newBalance') => trip.visited.reduce((a, d) => a + d[k], 0);

  const st = trip.settlement;
  const result = st && cashResult(st.difference);
  const close = () => startTransition(async () => {
    const res = await closeTrip(trip.id);
    if (res.error) setErr(res.error);
    else onClosed();
  });

  return (
    <Sheet
      title={`Report – ${number}`}
      sub={<>{niceDate(trip.date)} · {trip.routeName} · {trip.driverName} · {trip.salesmanName} · <b>{STATUS_WORD[trip.status]}</b></>}
      onClose={onClose}
      footer={<>
        {err && <span className="err" role="alert">{err}</span>}
        {trip.status === 'SENT' && (
          <button className="btn ok" onClick={close} disabled={pending}>{pending ? 'Closing…' : '✔ Cash received – close trip'}</button>
        )}
        {back}
      </>}
    >
      <h4>Items</h4>
      <div className="scroll">
        <table>
          {/* Column names as on the paper load sheet */}
          <thead><tr><th>Item</th><th className="n">எடுத்தது</th><th className="n">சேல்ஸ்</th><th className="n">ரிட்டன்</th><th className="n">மீதி</th></tr></thead>
          <tbody>
            {trip.items.map((it) => (
              <tr key={it.id}>
                <td>{it.nameEn}</td><td className="n">{it.loaded}</td><td className="n">{it.given}</td>
                <td className="n">{it.back}</td><td className="n"><b>{it.left}</b></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Total</td><td className="n">{sumItems('loaded')}</td><td className="n">{sumItems('given')}</td>
              <td className="n">{sumItems('back')}</td><td className="n">{sumItems('left')}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <h4>Money</h4>
      <div className="kv">
        <span>Load value</span><b>{inr(trip.loadValue)}</b>
        <span>Sales (net bills)</span><b>{inr(trip.sales)}</b>
        <span>Opening cash</span><b>{inr(trip.openingCash)}</b>
        <span>Cash collected</span><b>{inr(trip.cash)}</b>
        <span>GPay collected</span><b>{inr(trip.gpay)}</b>
        <span>Credit added to shops</span><b>{inr(trip.creditAdded)}</b>
        <span>Expected cash</span><b>{inr(trip.expected)}</b>
        {st && <>
          <span>Counted cash</span><b>{inr(st.counted)}</b>
          <span>Expenses ({st.expenses.map((e) => `${TAG_WORD[e.tag] ?? e.tag} ${inr(e.amount)}`).join(', ') || 'none'})</span><b>{inr(st.expensesTotal)}</b>
        </>}
      </div>
      {result
        ? result.kind === 'TALLY' ? <div className="res ok">✔ Cash tallies</div>
          : result.kind === 'SHORT' ? <div className="res sh">Shortage {inr(result.amount)}</div>
          : <div className="res ex">Excess {inr(result.amount)}</div>
        : <p className="rt">Cash result shows after the salesman sends end of day.</p>}

      <h4 className="h-v">✔ Visited ({trip.visited.length})</h4>
      {trip.visited.length ? (
        <div className="scroll">
          <table>
            <thead><tr><th>Shop</th><th className="n">Bill</th><th className="n">Paid</th><th>Mode</th><th className="n">Bal.</th></tr></thead>
            <tbody>
              {trip.visited.map((d) => (
                <tr key={d.deliveryId}>
                  <td>{d.shopName}</td><td className="n">{inr(d.bill)}</td><td className="n">{inr(d.received)}</td>
                  <td>{d.mode === 'GPAY' ? 'GPay' : 'Cash'}</td><td className="n">{inr(d.newBalance)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td><td className="n">{inr(sumVisited('bill'))}</td><td className="n">{inr(sumVisited('received'))}</td>
                <td /><td className="n">{inr(sumVisited('newBalance'))}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      ) : <div className="empty">No shops visited yet.</div>}

      <h4 className="h-nv">⏳ Not visited ({trip.notVisited.length})</h4>
      <NotVisitedList trip={trip} />
      <p className="rt">Date picker, PDF export and week/month views come in Phase 2.</p>
    </Sheet>
  );
}
