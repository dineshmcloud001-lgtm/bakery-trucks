import Link from 'next/link';
import { Suspense } from 'react';
import { checkedRead, requireAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { BackArrow } from '@/components/ui/Icons';
import { KINDS, KIND_KEYS } from './kinds';

export const metadata = { title: 'Manage · Bakery Trucks' };

export default function ManagePage() {
  return (
    <main className="adm">
      <div className="ah">
        <Link className="btn ghost bkb" href="/admin"><BackArrow />Back</Link>
        <h2>Manage</h2>
      </div>
      <Suspense fallback={<Tiles counts={null} />}>
        <ManageTiles />
      </Suspense>
    </main>
  );
}

async function ManageTiles() {
  const supabase = await createClient();
  const [, [counts, upi]] = await checkedRead(requireAdmin, () => Promise.all([
    Promise.all(KIND_KEYS.map(async (k) => {
      const { count } = await supabase.from(KINDS[k].table).select('id', { count: 'exact', head: true }).eq('active', true);
      return count ?? 0;
    })),
    supabase.from('app_settings').select('upi_id').maybeSingle().then(({ data }) => (data?.upi_id as string | null) ?? null),
  ]));
  return <Tiles counts={counts} upi={upi} />;
}

function Tiles({ counts, upi }: { counts: number[] | null; upi?: string | null }) {
  return (
    <div className="tiles">
      {KIND_KEYS.map((k, i) => (
        <Link key={k} className="tile" href={`/admin/manage/${k}`}>
          <span className="ic">{KINDS[k].icon}</span>
          <b>{KINDS[k].title}</b>
          <small>{counts ? `${counts[i]} active` : '…'}</small>
        </Link>
      ))}
      {/* Where shops pay when the salesman shows the GPay QR. */}
      <Link className="tile" href="/admin/manage/upi">
        <span className="ic">📱</span>
        <b>UPI for QR</b>
        <small>{counts ? upi ?? 'Not set – no QR' : '…'}</small>
      </Link>
    </div>
  );
}
