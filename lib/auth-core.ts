/**
 * Salesman login rules (SPEC-v2 0.3). Pure functions: used by the login Server
 * Action, the admin Manage actions and scripts/seed-users.ts, and unit-tested.
 */
import { createHmac } from 'node:crypto';

/** Match on the last 10 digits, so spaces, dashes and +91 are ignored. null if fewer than 10 digits. */
export function normalisePhone(input: string): string | null {
  const digits = input.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : null;
}

export const isPin = (pin: string) => /^\d{4}$/.test(pin);

/** Hidden Supabase Auth login email for a salesman. Nothing is ever sent to it. */
export const SALESMAN_EMAIL_DOMAIN = 'salesman.invalid';
export const salesmanEmail = (phone: string) => `${phone}@${SALESMAN_EMAIL_DOMAIN}`;
export const isSalesmanEmail = (email: string | null | undefined) =>
  !!email && email.endsWith(`@${SALESMAN_EMAIL_DOMAIN}`);

/**
 * Supabase passwords need at least 6 characters, so the 4-digit PIN can't be the
 * password itself. Password = HMAC_SHA256(PIN_PEPPER, phone + ":" + pin), hex.
 * Computed only on the server: the pepper never reaches the browser.
 */
export function pinPassword(pepper: string, phone: string, pin: string): string {
  return createHmac('sha256', pepper).update(`${phone}:${pin}`).digest('hex');
}

/* ---------- lockout: 5 wrong PINs → that phone is blocked for 15 minutes ---------- */

export const LOCK_AFTER_FAILS = 5;
export const LOCK_MINUTES = 15;

export interface AttemptRow { fail_count: number; locked_until: string | null }

export const isLocked = (row: AttemptRow | null, now: Date) =>
  !!row?.locked_until && new Date(row.locked_until) > now;

/** The attempts row after one more wrong PIN. The 5th wrong PIN locks the phone and starts counting again. */
export function afterWrongPin(row: AttemptRow | null, now: Date): AttemptRow {
  const fails = (row?.fail_count ?? 0) + 1;
  if (fails >= LOCK_AFTER_FAILS) {
    return { fail_count: 0, locked_until: new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString() };
  }
  return { fail_count: fails, locked_until: null };
}

/**
 * Did Supabase say "wrong email/password" (400 invalid_credentials)? Only that counts
 * toward the lockout. A network failure or Supabase being down is not the salesman's
 * fault: show "try again" instead of "wrong PIN", and don't count it.
 */
export const isWrongLogin = (e: { status?: number; code?: string }) =>
  e.code === 'invalid_credentials' || e.status === 400;
