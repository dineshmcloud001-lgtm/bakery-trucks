'use client';
import dynamic from 'next/dynamic';
import type { ShopFormProps } from './ShopForm';

// Client-only: the form reads its saved draft from the phone (localStorage) on first render.
const ShopForm = dynamic(() => import('./ShopForm'), {
  ssr: false,
  loading: () => <div className="S"><div className="loading">…</div></div>,
});

export function ShopFormLoader(props: ShopFormProps) {
  return <ShopForm {...props} />;
}
