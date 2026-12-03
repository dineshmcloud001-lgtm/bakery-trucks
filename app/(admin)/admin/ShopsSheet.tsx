'use client';
import { inr, fmtPhone } from '@/lib/format';
import { timeIST } from '@/lib/dates';
import type { TripView } from '@/lib/trip-view';
import { Sheet } from '@/components/ui/Sheet';
import { BackArrow } from '@/components/ui/Icons';

/** Not visited first (name, area, phone, old balance), then visited (SPEC-v2 §5b). */
export function NotVisitedList({ trip }: { trip: TripView }) {
  if (!trip.notVisited.length) return <div className="res ok">✔ All shops on the route visited</div>;
  return (
    <div className="nvl">
      {trip.notVisited.map((x) => (
        <div className="nvr" key={x.id}>
          <span>🏪 <b>{x.name}</b><small>{x.area}{x.phone ? ` · ${fmtPhone(x.phone)}` : ''}</small></span>
          <b className={x.balance ? 'due' : ''}>{x.balance ? `Bal. ${inr(x.balance)}` : ''}</b>
        </div>
      ))}
    </div>
  );
}

export function ShopsSheet({ number, trip, onClose }: { number: string; trip: TripView; onClose: () => void }) {
  return (
    <Sheet
      title={`Shops – ${number}`}
      sub={`${trip.routeName} · ${trip.visited.length} visited · ${trip.notVisited.length} not visited`}
      onClose={onClose}
      footer={<button className="btn ghost bkb" onClick={onClose}><BackArrow />Back</button>}
    >
      <h4 className="h-nv">⏳ Not visited ({trip.notVisited.length})</h4>
      <NotVisitedList trip={trip} />
      <h4 className="h-v">✔ Visited ({trip.visited.length})</h4>
      {trip.visited.length ? (
        <div className="nvl">
          {trip.visited.map((d) => (
            <div className="nvr vis" key={d.deliveryId}>
              <span>✔ <b>{d.shopName}</b>
                <small>{timeIST(d.time)} · {d.mode === 'GPAY' ? 'GPay' : 'Cash'} {inr(d.received)} · Bal. {inr(d.newBalance)}</small>
              </span>
              <b>{inr(d.bill)}</b>
            </div>
          ))}
        </div>
      ) : <div className="empty">No shops visited yet.</div>}
    </Sheet>
  );
}
