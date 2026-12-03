'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Re-checks the server every minute (e.g. "waiting for admin" → "day closed", or a trip just created). */
export function AutoRefresh({ ms = 60_000 }: { ms?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === 'visible') router.refresh(); }, ms);
    return () => clearInterval(id);
  }, [router, ms]);
  return null;
}
