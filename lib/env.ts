// Public settings (safe in the browser). Written as literal process.env.NEXT_PUBLIC_…
// reads so Next.js can inline them into client bundles.

// Example values from .env.example / the Supabase docs. Running with one of these
// doesn't fail fast by itself: every request just waits for a host that doesn't exist.
const PLACEHOLDER = /YOUR[-_]PROJECT|your[-_]project|_xxx$|^change-me/;

function need(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Missing environment variable ${name} (see .env.example)`);
  if (PLACEHOLDER.test(value)) {
    throw new Error(`Environment variable ${name} still has the example value. Put the real one in .env.local and restart.`);
  }
  return value;
}

export const supabaseUrl = () => need('NEXT_PUBLIC_SUPABASE_URL', process.env.NEXT_PUBLIC_SUPABASE_URL);

export const supabasePublishableKey = () =>
  need('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

export { need as requireEnv };
