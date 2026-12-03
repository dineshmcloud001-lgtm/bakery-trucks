'use client';
import dynamic from 'next/dynamic';
import type { EndOfDayProps } from './EndOfDay';

// Client-only: the wizard restores the half-done count from the phone (localStorage).
const EndOfDay = dynamic(() => import('./EndOfDay'), {
  ssr: false,
  loading: () => <div className="S"><div className="loading">…</div></div>,
});

export function EndOfDayLoader(props: EndOfDayProps) {
  return <EndOfDay {...props} />;
}
