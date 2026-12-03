import Link from 'next/link';

// proxy.ts sends "/" to the right place (login, /admin or /s). This only shows if it didn't run.
export default function Home() {
  return (
    <main className="loading">
      <Link className="btn" href="/login">Sign in</Link>
    </main>
  );
}
