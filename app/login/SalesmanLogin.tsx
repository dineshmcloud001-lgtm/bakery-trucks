'use client';
import Link from 'next/link';
import { startTransition, useActionState, useState } from 'react';
import { dict, type Lang } from '@/lib/i18n';
import { salesmanLogin, setLang } from './actions';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✔'] as const;

/** Phone + 4-digit PIN on a big keypad. Signs in as soon as the 4th digit is pressed. */
export function SalesmanLogin({ lang }: { lang: Lang }) {
  const t = dict(lang);
  const [state, login, pending] = useActionState(salesmanLogin, null);
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');

  function submit(p: string) {
    const form = new FormData();
    form.set('phone', phone);
    form.set('pin', p);
    setPin(''); // the dots clear; an error shows below if it was wrong
    startTransition(() => login(form));
  }

  function press(k: (typeof KEYS)[number]) {
    if (pending) return;
    if (k === '⌫') setPin((p) => p.slice(0, -1));
    else if (k === '✔') submit(pin);
    else if (pin.length < 4) {
      const next = pin + k;
      setPin(next);
      if (next.length === 4) submit(next);
    }
  }

  return (
    <div className="S login">
      <div className="shd">
        <b>🍞 {t.app}<small>{t.signIn}</small></b>
        <button
          type="button"
          className="ib"
          aria-label="Language / மொழி"
          onClick={() => startTransition(() => setLang(lang === 'ta' ? 'en' : 'ta'))}
        >
          {lang === 'ta' ? 'EN' : 'த'}
        </button>
      </div>
      <div className="sb">
        <h3><label htmlFor="lphone">📱 {t.yourPhone}</label></h3>
        <input
          id="lphone"
          className="bigin"
          type="tel"
          inputMode="numeric"
          autoComplete="tel"
          maxLength={17}
          placeholder="98402 22001"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <h3>🔒 {t.enterPin}</h3>
        <div className="pin" aria-label={`PIN: ${pin.length} / 4`}>
          {[0, 1, 2, 3].map((i) => <i key={i}>{pending ? '…' : pin[i] ? '●' : ''}</i>)}
        </div>
        {state?.error && <p className="err" role="alert">{t[state.error]}</p>}
        <div className="kp">
          {KEYS.map((k) => (
            <button
              key={k}
              type="button"
              className={k === '✔' ? 'go' : undefined}
              disabled={pending}
              aria-label={k === '⌫' ? 'Delete' : k === '✔' ? t.signIn : k}
              onClick={() => press(k)}
            >
              {k}
            </button>
          ))}
        </div>
        <p style={{ textAlign: 'center', marginTop: 28, fontSize: 15 }}>
          <Link href="/login/admin" style={{ color: 'var(--mut)' }}>{t.adminLogin}</Link>
        </p>
      </div>
    </div>
  );
}
