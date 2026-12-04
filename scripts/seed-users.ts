/**
 * Creates the login users that supabase/seed.sql can't (their passwords need PIN_PEPPER):
 *   • the admin (SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD)
 *   • the 6 salesmen from seed.sql, dev PINs 1111 … 6666 (local testing only:
 *     set each salesman's real PIN in Manage before going live)
 * Run after `npm run db:reset`:   npm run seed:users      (reads .env.local)
 * Safe to run again: existing logins are updated, not duplicated.
 */
import { createClient } from '@supabase/supabase-js';
import { upsertSalesmanLogin } from '../lib/salesman-login';

const SAMPLE_PINS: Record<string, string> = {
  '6382894087': '1111', // Sivakumar
  '9940763338': '2222', // Raja
  '9486125687': '3333', // Murugan
  '6383143624': '4444', // Karthikeyan
  '9865828733': '5555', // Ravi
  '9944609236': '6666', // Vijay
};

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name} in .env.local (see .env.example)`);
  return v;
}

async function main() {
  const admin = createClient(env('NEXT_PUBLIC_SUPABASE_URL'), env('SUPABASE_SECRET_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const pepper = env('PIN_PEPPER');

  // --- admin ---
  const email = env('SEED_ADMIN_EMAIL');
  const password = env('SEED_ADMIN_PASSWORD');
  let adminId: string | undefined;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.data.user) {
    adminId = created.data.user.id;
  } else {
    // Already there: find it and reset the password.
    const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
    if (error) throw error;
    adminId = data.users.find((u) => u.email === email)?.id;
    if (!adminId) throw created.error ?? new Error('Could not create admin user');
    const upd = await admin.auth.admin.updateUserById(adminId, { password });
    if (upd.error) throw upd.error;
  }
  const prof = await admin.from('profiles').upsert({ id: adminId, role: 'ADMIN', salesman_id: null });
  if (prof.error) throw prof.error;
  console.log(`admin     ${email}`);

  // --- salesmen ---
  const { data: salesmen, error } = await admin.from('salesmen').select('id, name, phone, user_id');
  if (error) throw error;
  let done = 0;
  for (const s of salesmen) {
    const pin = SAMPLE_PINS[s.phone];
    if (!pin) continue;
    await upsertSalesmanLogin(admin, pepper, s, pin);
    console.log(`salesman  ${s.name.padEnd(11)} phone ${s.phone}  PIN ${pin}`);
    done++;
  }
  if (!done) {
    console.warn(
      'No seeded salesmen found. Load supabase/seed.sql first (SQL Editor, or `npx supabase db push --include-seed`), then run this again.',
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
