'use client';
import { useEffect, type ReactNode } from 'react';

/** Admin bottom sheet (centred dialog on wide screens). Esc or tapping outside closes it. */
export function Sheet({ title, sub, onClose, children, footer }: {
  title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode; footer: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  return (
    <div className="ov" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dlg" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <div className="dh"><h3>{title}</h3>{sub && <small>{sub}</small>}</div>
        <div className="db">{children}</div>
        <div className="df">{footer}</div>
      </div>
    </div>
  );
}

/** Salesman confirm dialog: one plain question, two big buttons. `children` (optional) goes above the question. */
export function Confirm({ text, yes, no, ok, onYes, onNo, busy, children }: {
  text: ReactNode; yes: string; no: string; ok?: boolean; onYes: () => void; onNo: () => void; busy?: boolean;
  children?: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onNo(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onNo]);
  return (
    <div className="sov">
      <div className="sdlg" role="alertdialog" aria-modal="true">
        {children}
        <p>{text}</p>
        <div className="btns">
          <button className={`big${ok ? ' ok' : ''}`} onClick={onYes} disabled={busy} autoFocus>✔ {yes}</button>
          <button className="big ghost" onClick={onNo} disabled={busy}>✕ {no}</button>
        </div>
      </div>
    </div>
  );
}
