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
import { TA } from '@/lib/i18n/admin-ta';

const STATUS_WORD = { ON_ROUTE: 'On Road', SENT: 'Back', SETTLED: 'Closed' } as const;

/** Per truck, today: items, money, cash result, visited / not visited. When SENT: close the trip. */
export function ReportSheet({ number, trip, today, onClose, onClosed, onEditLoad, onEditPayment }: {
  number: string; trip: TripView | null; today: string; onClose: () => void; onClosed: () => void;
  onEditLoad: () => void; onEditPayment: (deliveryId: string) => void;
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
  const sumVisited = (k: 'bill' | 'expired' | 'cash' | 'gpay' | 'lateGpay' | 'newBalance') => trip.visited.reduce((a, d) => a + d[k], 0);
  const canEdit = trip.status !== 'SETTLED';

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
      {/* Load and opening cash can be corrected until the trip is closed (edit_trip_load). */}
      <div className="hact">
        <h4>{TA.items}</h4>
        {canEdit && <button className="btn ghost sm" onClick={onEditLoad}>✎ Edit load / opening cash</button>}
      </div>
      <div className="scroll">
        <table>
          {/* Column names as on the paper load sheet */}
          <thead><tr><th>{TA.item}</th><th className="n">{TA.taken}</th><th className="n">{TA.given}</th><th className="n">{TA.back}</th><th className="n">{TA.left}</th></tr></thead>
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
              <td>{TA.total}</td><td className="n">{sumItems('loaded')}</td><td className="n">{sumItems('given')}</td>
              <td className="n">{sumItems('back')}</td><td className="n">{sumItems('left')}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <h4>{TA.money}</h4>
      <div className="kv">
        <span>{TA.loadValue}</span><b>{inr(trip.loadValue)}</b>
        <span>{TA.sales}</span><b>{inr(trip.sales)}</b>
        <span>{TA.opening}</span><b>{inr(trip.openingCash)}</b>
        <span>{TA.cashIn}</span><b>{inr(trip.cash)}</b>
        <span>{TA.gpayIn}</span><b>{inr(trip.gpay)}</b>
        <span>{TA.credit}</span><b>{inr(trip.creditAdded)}</b>
        <span>{TA.expected}</span><b>{inr(trip.expected)}</b>
        {st && <>
          <span>{TA.counted}</span><b>{inr(st.counted)}</b>
          <span>{TA.expenses}</span><b>{inr(st.expensesTotal)}</b>
        </>}
      </div>
      {result
        ? result.kind === 'TALLY' ? <div className="res ok">{TA.tally}</div>
          : result.kind === 'SHORT' ? <div className="res sh">{TA.short} {inr(result.amount)}</div>
          : <div className="res ex">{TA.extra} {inr(result.amount)}</div>
        : <p className="rt">Cash result shows after the salesman sends end of day.</p>}

      {/* The salesman's expense lines: reason (admin's list) · note · amount. */}
      {st && <>
        <h4>🧾 {TA.expenses} ({st.expenses.length})</h4>
        {st.expenses.length ? (
          <div className="scroll">
            <table>
              <thead><tr><th>{TA.reason}</th><th>{TA.note}</th><th className="n">₹</th></tr></thead>
              <tbody>
                {st.expenses.map((e, i) => (
                  <tr key={i}><td>{e.reasonTa || e.reasonEn}</td><td>{e.note ?? ''}</td><td className="n">{inr(e.amount)}</td></tr>
                ))}
              </tbody>
              <tfoot><tr><td>{TA.total}</td><td /><td className="n">{inr(st.expensesTotal)}</td></tr></tfoot>
            </table>
          </div>
        ) : <div className="empty">{TA.none}</div>}
      </>}

      <h4 className="h-v">✔ {TA.shopsDone} ({trip.visited.length})</h4>
      {trip.visited.length ? (
        <div className="scroll">
          <table>
            <thead><tr><th>{TA.shop}</th><th className="n">{TA.bill}</th><th className="n">{TA.cash}</th><th className="n">GPay</th><th className="n">{TA.bal}</th>{canEdit && <th />}</tr></thead>
            <tbody>
              {trip.visited.map((d) => (
                <tr key={d.deliveryId}>
                  <td>{d.shopName}</td>
                  {/* Expired taken back is shown under the bill, so a small or negative bill makes sense. */}
                  <td className="n">{inr(d.bill)}{d.expired > 0 && <small className="lg ex">{TA.back} <span>−{inr(d.expired)}</span></small>}</td>
                  <td className="n">{inr(d.cash)}</td>
                  <td className="n">{inr(d.gpay + d.lateGpay)}{d.gpayTxn && <small className="lg tx">UPI <span>{d.gpayTxn}</span></small>}{d.lateGpay > 0 && <small className="lg">{TA.gpayLater} <span>{inr(d.lateGpay)}</span></small>}</td>
                  <td className="n">{inr(d.newBalance)}</td>
                  {/* Payment can be corrected until the trip is closed (e.g. GPay that came later). */}
                  {canEdit && <td><button className="btn ghost sm" onClick={() => onEditPayment(d.deliveryId)} aria-label={`Edit payment ${d.shopName}`}>✎</button></td>}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>{TA.total}</td><td className="n">{inr(sumVisited('bill'))}{sumVisited('expired') > 0 && <small className="lg ex">{TA.back} <span>−{inr(sumVisited('expired'))}</span></small>}</td>
                <td className="n">{inr(sumVisited('cash'))}</td>
                <td className="n">{inr(sumVisited('gpay') + sumVisited('lateGpay'))}{sumVisited('lateGpay') > 0 && <small className="lg">{TA.gpayLater} <span>{inr(sumVisited('lateGpay'))}</span></small>}</td>
                <td className="n">{inr(sumVisited('newBalance'))}</td>{canEdit && <td />}
              </tr>
            </tfoot>
          </table>
        </div>
      ) : <div className="empty">No shops visited yet.</div>}

      <h4 className="h-nv">⏳ {TA.notVisited} ({trip.notVisited.length})</h4>
      <NotVisitedList trip={trip} />
      <p className="rt">Date picker, PDF export and week/month views come in Phase 2.</p>
    </Sheet>
  );
}
