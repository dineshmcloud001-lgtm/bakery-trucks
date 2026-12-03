'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from './supabase/client';

/**
 * Admin dashboard live updates (SPEC-v2 §0): Supabase Realtime on trips + deliveries.
 * Any change re-reads the page's server data (router.refresh), so all numbers still
 * come from the same server code. A slow poll is the safety net if Realtime drops.
 * Returns true while the Realtime channel is connected (green "Live" pill).
 */
export function useLiveRefresh(tables: readonly string[] = ['trips', 'deliveries']) {
  const router = useRouter();
  const [live, setLive] = useState(false);
  const key = tables.join(',');

  useEffect(() => {
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 300); // several changes in one save → one refresh
    };
    const channel = supabase.channel('admin-dashboard');
    for (const table of key.split(',')) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh);
    }
    channel.subscribe((status) => setLive(status === 'SUBSCRIBED'));

    const poll = setInterval(() => { if (document.visibilityState === 'visible') router.refresh(); }, 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisible);
      supabase.removeChannel(channel);
    };
  }, [router, key]);

  return live;
}
