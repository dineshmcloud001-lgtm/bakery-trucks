import type { SupabaseClient } from '@supabase/supabase-js';
import { pinPassword, salesmanEmail } from './auth-core';

/**
 * Create or update the hidden Supabase Auth login for a salesman (SPEC-v2 0.3):
 * email "<phone>@salesman.invalid", password = HMAC(PIN_PEPPER, phone:pin), no emails sent.
 * Also links salesmen.user_id and the profiles row.
 *
 * `admin` must be a secret-key client. No 'server-only' import here so that
 * scripts/seed-users.ts can use it too; never import this from browser code.
 */
export async function upsertSalesmanLogin(
  admin: SupabaseClient,
  pepper: string,
  salesman: { id: string; phone: string; user_id: string | null },
  pin: string,
): Promise<string> {
  const email = salesmanEmail(salesman.phone);
  const password = pinPassword(pepper, salesman.phone, pin);
  let userId = salesman.user_id;

  if (userId) {
    // Phone and PIN together make the password, so both are updated together.
    const { error } = await admin.auth.admin.updateUserById(userId, { email, password, email_confirm: true });
    if (error) throw error;
  } else {
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    const { error: linkError } = await admin.from('salesmen').update({ user_id: userId }).eq('id', salesman.id);
    if (linkError) throw linkError;
  }

  const { error: profileError } = await admin
    .from('profiles')
    .upsert({ id: userId, role: 'SALESMAN', salesman_id: salesman.id });
  if (profileError) throw profileError;
  return userId;
}
