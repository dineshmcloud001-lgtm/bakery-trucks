import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { loadSalesmanDay } from '../data';
import { AddShopForm } from './AddShopForm';

export const metadata = { title: 'New shop' };

export default function AddShopPage() {
  return (
    <Suspense fallback={<div className="S"><div className="loading">…</div></div>}>
      <AddShop />
    </Suspense>
  );
}

async function AddShop() {
  const day = await loadSalesmanDay();
  if (!day.trip || day.view.status !== 'ON_ROUTE') redirect('/s');
  return <AddShopForm lang={day.lang} routeName={day.view.routeName} />;
}
