'use client';
import { inr, fmtPhone, balanceText } from '@/lib/format';
import { timeIST } from '@/lib/dates';
import type { TripView } from '@/lib/trip-view';
import { Sheet } from '@/components/ui/Sheet';
import { BackArrow } from '@/components/ui/Icons';
import { TA, modeWord } from '@/lib/i18n/admin-ta';

/** Not visited first (name, area, phone, old balance), then visited (SPEC-v2 §5b). */
export function NotVisitedList({ trip }: { trip: TripView }) {
  if (!trip.notVisited.length) return <div className="res ok">{TA.allVisited}</div>;
  return (
    <div className="nvl">
      {trip.notVisited.map((x) => (
        <div className="nvr" key={x.id}>
          <span>🏪 <b>{x.name}</b><small>{x.area}{x.phone ? ` · ${fmtPhone(x.phone)}` : ''}</small></span>
          <b className={x.balance > 0 ? 'due' : ''}>{x.balance ? balanceText(x.balance, TA.bal, TA.owedToShop) : ''}</b>
        </div>
      ))}
    </div>
  );
}

export function ShopsSheet({ number, trip, onClose }: { number: string; trip: TripView; onClose: () => void }) {
  return (
    <Sheet
      title={`Shops – ${number}`}
      sub={`${trip.routeName} · ${TA.shopsDone} ${trip.visited.length} · ${TA.notVisited} ${trip.notVisited.length}`}
      onClose={onClose}
      footer={<button className="btn ghost bkb" onClick={onClose}><BackArrow />Back</button>}
    >
      <h4 className="h-nv">⏳ {TA.notVisited} ({trip.notVisited.length})</h4>
      <NotVisitedList trip={trip} />
      <h4 className="h-v">✔ {TA.shopsDone} ({trip.visited.length})</h4>
      {trip.visited.length ? (
        <div className="nvl">
          {trip.visited.map((d) => (
            <div className="nvr vis" key={d.deliveryId}>
              <span>✔ <b>{d.shopName}</b>
                <small>{timeIST(d.time)} · {modeWord(d.mode)} {inr(d.received)}{d.lateGpay > 0 ? ` + GPay ${inr(d.lateGpay)}` : ''} · {balanceText(d.newBalance, TA.bal, TA.owedToShop)}</small>
              </span>
              <b>{inr(d.bill)}</b>
            </div>
          ))}
        </div>
      ) : <div className="empty">No shops visited yet.</div>}
    </Sheet>
  );
}
