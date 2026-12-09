import Link from 'next/link';
import { Suspense } from 'react';
import { dict, fill, type Dict, type Lang } from '@/lib/i18n';
import { balanceText, inr, paidText } from '@/lib/format';
import { niceDate, todayIST } from '@/lib/dates';
import type { TripView } from '@/lib/trip-view';
import { loadSalesmanDay } from './data';
import { Flash, SHeader } from './SHeader';
import { AutoRefresh } from './AutoRefresh';

export const metadata = { title: 'Bakery Truck' };

const FLASH = { saved: 'saved', undone: 'undone' } as const;

export default function SalesmanHome({ searchParams }: PageProps<'/s'>) {
  return (
    <Suspense fallback={<div className="S"><div className="loading">…</div></div>}>
      <Home searchParams={searchParams} />
    </Suspense>
  );
}

async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const day = await loadSalesmanDay();
  const t = dict(day.lang);
  const m = (await searchParams).m;
  const flash = typeof m === 'string' && Object.hasOwn(FLASH, m) ? t[FLASH[m as keyof typeof FLASH]] : null;

  if (!day.trip) return <NoTrip lang={day.lang} t={t} />;
  const v = day.view;
  if (v.status !== 'ON_ROUTE') return <SentScreen lang={day.lang} t={t} v={v} truck={day.truckNumber} />;

  const payWords = { cash: t.cashMode, gpay: t.gpay, later: t.lateGpay };
  return (
    <div className="S">
      <SHeader lang={day.lang} title={`🚚 ${day.truckNumber}`} sub={t.trip} />
      <div className="sb">
        {/* Not sent before midnight: the trip stays until it is sent (owner rule, 9 Dec). */}
        {v.date !== todayIST() && <div className="nvbox"><b>📅 {fill(t.oldTrip, { date: niceDate(v.date) })}</b></div>}
        <div className="info">
          <span>{t.salesman}</span><b>{v.salesmanName}</b>
          <span>{t.driver}</span><b>{v.driverName}</b>
          <span>{t.route}</span><b>{v.routeName}</b>
          <span>{t.date}</span><b>{niceDate(v.date)}</b>
        </div>
        <div className="sst">
          <div><small>{t.sales}</small><b>{inr(v.sales)}</b></div>
          <div><small>{t.cash}</small><b>{inr(v.cash)}</b></div>
          <div><small>{t.gpay}</small><b>{inr(v.gpay)}</b></div>
          <div><small>{t.shopsDone}</small><b>{v.progress.done} / {v.progress.total}</b></div>
        </div>
        <Link className="wide-btn" href="/s/stock">📦 {t.stock}</Link>

        {/* SPEC-v2 §5: no "next shop" highlight; pending shops, then + Add, then done shops */}
        <h3>{t.toVisit}</h3>
        {v.notVisited.length ? v.notVisited.map((x) => (
          <Link key={x.id} className="shop" href={`/s/shop/${x.id}`}>
            <span>
              <b>🏪 {x.name}{x.is_new && <span className="tag">{t.newTag}</span>}</b>
              <small>{x.area}{x.balance ? <> · <span className={x.balance > 0 ? 'due' : undefined}>{balanceText(x.balance, t.bal, t.owedToShop)}</span></> : null}</small>
            </span>
            <span className="go" aria-hidden="true">→</span>
          </Link>
        )) : <div className="alldone">{t.allDone}</div>}
        <div style={{ textAlign: 'right' }}>
          <Link className="addsm" href="/s/add-shop">🏪 + {t.addNew}</Link>
        </div>

        {v.visited.length > 0 && <>
          <h3>{t.doneShops}</h3>
          {[...v.visited].reverse().map((d) => (
            <div key={d.deliveryId} className="shop done">
              <span className="ck" aria-hidden="true">✔</span>
              <span>
                <b>{d.shopName}</b>
                <small>{inr(d.bill)} · {paidText(d, payWords)} · {balanceText(d.newBalance, t.bal, t.owedToShop)}</small>
              </span>
              <Link className="eb" href={`/s/shop/${d.shopId}`} aria-label={`${t.edit} ${d.shopName}`}>✎ {t.edit}</Link>
            </div>
          ))}
        </>}
      </div>
      <div className="sbar"><Link className="big" href="/s/end-of-day">🌙 {t.endDay}</Link></div>
      {flash && <Flash text={flash} />}
    </div>
  );
}

function NoTrip({ lang, t }: { lang: Lang; t: Dict }) {
  return (
    <div className="S">
      <SHeader lang={lang} title={`🍞 ${t.app}`} />
      <div className="sb"><div className="fin"><div className="ic">🚚</div><h2>{t.noTrip}</h2></div></div>
      <AutoRefresh />
    </div>
  );
}

/** After "Send to admin": waiting for the admin, then closed. */
function SentScreen({ lang, t, v, truck }: { lang: Lang; t: Dict; v: TripView; truck: string }) {
  const closed = v.status === 'SETTLED';
  return (
    <div className="S">
      <SHeader lang={lang} title={`🚚 ${truck}`} sub={niceDate(v.date)} />
      <div className="sb">
        <div className="fin">
          <div className="ic">✅</div>
          <h2>{t.sent}</h2>
          <p>{t.sentSub}</p>
          <p className={closed ? '' : 'note'}><b>{closed ? `🔒 ${t.closed}` : `⏳ ${t.waiting}`}</b></p>
        </div>
        {v.settlement && (
          <div className="sum">
            <div><span>{t.counted}</span><b>{inr(v.settlement.counted)}</b></div>
            <div><span>{t.expenses}</span><b>{inr(v.settlement.expensesTotal)}</b></div>
            <div><span>{t.sales}</span><b>{inr(v.sales)}</b></div>
          </div>
        )}
      </div>
      {!closed && <AutoRefresh />}
    </div>
  );
}
