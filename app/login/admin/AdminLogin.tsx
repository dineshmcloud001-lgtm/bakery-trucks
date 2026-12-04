'use client';
import Link from 'next/link';
import { useActionState } from 'react';
import { adminLogin } from '../actions';

export function AdminLogin() {
  const [state, action, pending] = useActionState(adminLogin, null);
  return (
    <main className="adm login" style={{ maxWidth: 420 }}>
      <div className="ah"><h2>🍞 Bakery Trucks</h2><div className="dt">Admin sign in</div></div>
      <form action={action} className="lcard">
        <div className="fld">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="username" className="t" required />
        </div>
        <div className="fld">
          <label htmlFor="password">Password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" className="t" required />
        </div>
        {state?.error && <p className="err" role="alert">{state.error}</p>}
        <button className="btn" style={{ width: '100%' }} disabled={pending}>
          {pending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <p style={{ textAlign: 'center', marginTop: 24 }}>
        <Link href="/login" style={{ color: 'var(--mut)' }}>Salesman login (phone + PIN)</Link>
      </p>
    </main>
  );
}
