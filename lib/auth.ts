import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { io } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from './supabase/server';
import { LANG_COOKIE, parseLang, type Lang } from './i18n';

/**
 * Data Access Layer: who is logged in. The proxy only does a quick redirect; every
 * page and Server Action calls requireAdmin() / requireSalesman() again, close to the data.
 */
export type Me =
  | { userId: string; role: 'ADMIN' }
  | { userId: string; role: 'SALESMAN'; salesmanId: string; name: string };

/** Verified JWT + profiles row. null = not logged in, no profile, or salesman switched off. Once per request. */
export const getMe = cache(async (): Promise<Me | null> => {
  // Who is logged in is per request: never part of a prerender. With Partial Prefetching,
  // cookies can resolve while prerendering, and getClaims() reads the clock (token expiry),
  // as do the trip-date reads after it (todayIST). io() stops the prerender here.
  // In Server Actions and real requests it resolves immediately.
  await io();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return null;

  // One round trip: the profile plus its salesman row (joined), not two queries in a row.
  const { data: profile } = await supabase
    .from('profiles')
    .select('role, salesmen(id, name, active)')
    .eq('id', userId)
    .maybeSingle();
  if (!profile) return null;
  if (profile.role === 'ADMIN') return { userId, role: 'ADMIN' };

  // RLS shows a salesman their own row only while they are active (otherwise the join is null).
  const salesman = profile.salesmen as unknown as { id: string; name: string; active: boolean } | null;
  if (!salesman?.active) return null;
  return { userId, role: 'SALESMAN', salesmanId: salesman.id, name: salesman.name };
});

/**
 * Runs the role check and a read at the same time: one round trip to the database
 * instead of two in a row. Only for READS: RLS already limits what the read can return,
 * and the check still decides. A failed check (redirect) wins over the read's result
 * or error. Never use this for writes; a write must wait for the check.
 */
export async function checkedRead<M, T>(check: () => Promise<M>, read: () => Promise<T>): Promise<[M, T]> {
  await io(); // reads below may use the clock (todayIST); keep them out of a prerender
  const data = read();
  data.catch(() => {}); // if the check redirects, don't also report the read's error
  const me = await check();
  return [me, await data];
}

export async function requireAdmin() {
  const me = await getMe();
  if (!me) redirect('/login/admin');
  if (me.role !== 'ADMIN') redirect('/s');
  return me;
}

export async function requireSalesman() {
  const me = await getMe();
  if (!me) redirect('/login');
  if (me.role !== 'SALESMAN') redirect('/admin');
  return me;
}

/** Salesman language (Tamil unless they switched on the login screen). */
export async function getLang(): Promise<Lang> {
  return parseLang((await cookies()).get(LANG_COOKIE)?.value);
}
