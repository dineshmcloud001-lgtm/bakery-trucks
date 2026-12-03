import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { dict } from '@/lib/i18n';
import { loadSalesmanDay } from '../data';
import { SHeader } from '../SHeader';
import { StockTable } from '../StockTable';

export const metadata = { title: 'Truck stock' };

export default function StockPage() {
  return (
    <Suspense fallback={<div className="S"><div className="loading">…</div></div>}>
      <Stock />
    </Suspense>
  );
}

async function Stock() {
  const day = await loadSalesmanDay();
  if (!day.trip) redirect('/s');
  const t = dict(day.lang);
  return (
    <div className="S">
      <SHeader lang={day.lang} title={`📦 ${t.stock}`} sub={day.truckNumber} back="/s" />
      <div className="sb"><StockTable lang={day.lang} items={day.view.items} /></div>
    </div>
  );
}
