import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { loadSalesmanDay } from '../data';
import { StockTable } from '../StockTable';
import { EndOfDayLoader } from './EndOfDayLoader';

export const metadata = { title: 'End of day' };

export default function EndOfDayPage() {
  return (
    <Suspense fallback={<div className="S"><div className="loading">…</div></div>}>
      <EndOfDay />
    </Suspense>
  );
}

async function EndOfDay() {
  const day = await loadSalesmanDay();
  // Already sent (or no trip): home shows the "Sent" screen.
  if (!day.trip || day.view.status !== 'ON_ROUTE') redirect('/s');
  const v = day.view;
  return (
    <EndOfDayLoader
      lang={day.lang}
      tripId={v.id}
      truckNumber={day.truckNumber}
      stock={<StockTable lang={day.lang} items={v.items} />}
      nums={{ opening: v.openingCash, cashIn: v.cash, expected: v.expected, gpay: v.gpay, credit: v.creditAdded }}
      notVisited={v.notVisited.map((s) => ({ id: s.id, name: s.name, area: s.area }))}
    />
  );
}
