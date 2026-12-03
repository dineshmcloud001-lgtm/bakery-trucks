'use client';
import Link from 'next/link';
import { startTransition, useEffect, useState } from 'react';
import { dict, type Lang } from '@/lib/i18n';
import { BackArrow, PowerIcon } from '@/components/ui/Icons';
import { Confirm } from '@/components/ui/Sheet';
import { logout } from '@/app/login/actions';

/**
 * Salesman top bar (SPEC-v2 §5): truck number (or screen title), ← Back on inner
 * screens, Logout at top right. No Help or language button here.
 */
export function SHeader({ lang, title, sub, back, onBack }: {
  lang: Lang; title: string; sub?: string; back?: string; onBack?: () => void;
}) {
  const t = dict(lang);
  const [ask, setAsk] = useState(false);
  return (
    <div className="shd">
      {back && (
        <Link className="bk" href={back} onClick={onBack} aria-label={t.back}><BackArrow size={22} />{t.back}</Link>
      )}
      <b>{title}{sub && <small>{sub}</small>}</b>
      <button className="lo" onClick={() => setAsk(true)} aria-label={t.logout}><PowerIcon />{t.logout}</button>
      {ask && (
        <Confirm text={t.logoutQ} yes={t.yesLogout} no={t.no}
          onYes={() => startTransition(() => logout('/login'))} onNo={() => setAsk(false)} />
      )}
    </div>
  );
}

/** One-time message after coming back to home ("Saved ✔"). Fades out by itself. */
export function Flash({ text }: { text: string }) {
  useEffect(() => {
    // Drop ?m=… so a page reload doesn't show the message again.
    const url = new URL(window.location.href);
    url.searchParams.delete('m');
    window.history.replaceState(window.history.state, '', url);
  }, []);
  return <div className="toast flash" role="status">{text}</div>;
}
