import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { supabaseUrl, requireEnv } from '../env';

/**
 * Supabase client with the SECRET key. It bypasses Row Level Security.
 * Server code only, and only for what the user's own session can't do:
 * creating salesman logins, resetting PINs, the PIN lockout table.
 * `server-only` makes the build fail if browser code ever imports this file.
 */
export function createAdminClient() {
  return createClient(supabaseUrl(), requireEnv('SUPABASE_SECRET_KEY', process.env.SUPABASE_SECRET_KEY), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const pinPepper = () => requireEnv('PIN_PEPPER', process.env.PIN_PEPPER);
