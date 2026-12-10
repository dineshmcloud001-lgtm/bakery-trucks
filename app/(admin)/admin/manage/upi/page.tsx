import Link from 'next/link';
import { Suspense } from 'react';
import { checkedRead, requireAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { BackArrow } from '@/components/ui/Icons';
import { UpiSettings } from './UpiSettings';

export const metadata = { title: 'UPI for QR · Bakery Trucks' };

export default function UpiPage() {
  return (
    <main className="adm">
      <div className="ah">
        <Link className="btn ghost bkb" href="/admin/manage"><BackArrow />Back</Link>
        <h2>📱 UPI for QR</h2>
      </div>
      <Suspense fallback={<div className="loading">Loading…</div>}>
        <UpiLoader />
      </Suspense>
    </main>
  );
}

async function UpiLoader() {
  const supabase = await createClient();
  const [, { data }] = await checkedRead(requireAdmin, async () =>
    supabase.from('app_settings').select('upi_id, upi_name').maybeSingle());
  return <UpiSettings upiId={data?.upi_id ?? ''} upiName={data?.upi_name ?? ''} />;
}
