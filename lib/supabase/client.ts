'use client';
import { createBrowserClient } from '@supabase/ssr';
import { supabaseUrl, supabasePublishableKey } from '../env';

/** Browser client (publishable key; RLS applies). Used for Realtime on the admin dashboard. */
export function createClient() {
  return createBrowserClient(supabaseUrl(), supabasePublishableKey());
}
