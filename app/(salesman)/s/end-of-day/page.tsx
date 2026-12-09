import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { createClient } from '@/lib/supabase/server';
import type { ExpenseReasonRow } from '@/lib/types';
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
  // Expense reasons: admin's list, active ones in order. Tamil name when the app is in Tamil.
  const supabase = await createClient();
  const { data: reasons } = await supabase.from('expense_reasons')
    .select('id, name_en, name_ta, sort_order, active').eq('active', true).order('sort_order').order('name_en');
  return (
    <EndOfDayLoader
      lang={day.lang}
      tripId={v.id}
      truckNumber={day.truckNumber}
      stock={<StockTable lang={day.lang} items={v.items} />}
      nums={{ opening: v.openingCash, cashIn: v.cash, expected: v.expected, gpay: v.gpay, credit: v.creditAdded }}
      notVisited={v.notVisited.map((s) => ({ id: s.id, name: s.name, area: s.area }))}
      reasons={((reasons ?? []) as ExpenseReasonRow[]).map((r) => ({
        id: r.id, en: r.name_en, name: (day.lang === 'ta' && r.name_ta) || r.name_en,
      }))}
    />
  );
}
