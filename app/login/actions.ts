'use server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient, pinPepper } from '@/lib/supabase/admin';
import { afterWrongPin, isLocked, isPin, isWrongLogin, normalisePhone, pinPassword, salesmanEmail } from '@/lib/auth-core';
import { LANG_COOKIE, parseLang, type TKey } from '@/lib/i18n';
import { todayIST } from '@/lib/dates';
import { myTripFilter } from '@/lib/trip-data';

export type SalesmanLoginState = { error: TKey } | null;

/**
 * Salesman login: phone + 4-digit PIN (SPEC-v2 0.3).
 * Wrong phone and wrong PIN give the same message, so it doesn't reveal which
 * phones are registered. 5 wrong PINs block that phone for 15 minutes.
 */
export async function salesmanLogin(_prev: SalesmanLoginState, form: FormData): Promise<SalesmanLoginState> {
  const phone = normalisePhone(String(form.get('phone') ?? ''));
  const pin = String(form.get('pin') ?? '');
  if (!phone) return { error: 'needPhone' };
  if (!isPin(pin)) return { error: 'wrongPin' };

  const admin = createAdminClient(); // login_attempts is secret-key only
  const now = new Date();
  const { data: attempt } = await admin
    .from('login_attempts')
    .select('fail_count, locked_until')
    .eq('phone', phone)
    .maybeSingle();
  if (isLocked(attempt, now)) return { error: 'locked' };

  const supabase = await createClient();
  const { data: auth, error } = await supabase.auth.signInWithPassword({
    email: salesmanEmail(phone),
    password: pinPassword(pinPepper(), phone, pin),
  });
  if (error) {
    // Supabase unreachable / down: not a wrong PIN, so don't count it toward the lockout.
    if (!isWrongLogin(error)) {
      console.error('salesman login failed:', error.status, error.code ?? error.name);
      return { error: 'err_GENERIC' };
    }
    const next = afterWrongPin(attempt, now);
    await admin.from('login_attempts').upsert({ phone, ...next, updated_at: now.toISOString() });
    return { error: next.locked_until ? 'locked' : 'wrongPin' };
  }
  if (attempt) await admin.from('login_attempts').delete().eq('phone', phone);

  // RLS shows a salesman their own row only while active, and only their own trip
  // (today's, or an earlier one not closed yet).
  // The filters say the same thing explicitly, so a wider policy can't break login.
  const [{ data: me }, { data: trip }] = await Promise.all([
    supabase.from('salesmen').select('id').eq('user_id', auth.user.id).maybeSingle(),
    supabase.from('trips').select('id').or(myTripFilter(todayIST())).maybeSingle(),
  ]);
  if (!me || !trip) {
    await supabase.auth.signOut();
    return { error: me ? 'noTrip' : 'wrongPin' }; // switched-off salesman: same message as a wrong PIN
  }
  redirect('/s');
}

export type AdminLoginState = { error: string } | null;

/** Admin login: normal Supabase email + password. */
export async function adminLogin(_prev: AdminLoginState, form: FormData): Promise<AdminLoginState> {
  const email = String(form.get('email') ?? '').trim();
  const password = String(form.get('password') ?? '');
  if (!email || !password) return { error: 'Enter your email and password.' };

  const supabase = await createClient();
  const { data: auth, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (isWrongLogin(error)) return { error: 'Email or password is wrong.' };
    console.error('admin login failed:', error.status, error.code ?? error.name);
    return { error: 'Could not reach the server. Please try again.' };
  }

  // Filter by id: an admin can read every profile (RLS admin_all), so without it
  // this returns all rows and maybeSingle() fails as soon as salesmen exist.
  const { data: profile, error: profileError } = await supabase
    .from('profiles').select('role').eq('id', auth.user.id).maybeSingle();
  if (profileError) console.error('admin login: reading profile failed:', profileError.code, profileError.message);
  if (profile?.role !== 'ADMIN') {
    await supabase.auth.signOut();
    return { error: 'This login is not an admin.' };
  }
  redirect('/admin');
}

export async function logout(to: '/login' | '/login/admin' = '/login') {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect(to);
}

/** Salesman language toggle (login screen only). Tamil is the default. */
export async function setLang(lang: string) {
  (await cookies()).set(LANG_COOKIE, parseLang(lang), {
    path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', httpOnly: true,
  });
}
