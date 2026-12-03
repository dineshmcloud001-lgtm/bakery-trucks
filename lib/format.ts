export { formatINR as inr } from './calc';

/** "9840222001" → "98402 22001" (how people read phone numbers here). Anything else unchanged. */
export const fmtPhone = (p: string | null | undefined) =>
  p && /^\d{10}$/.test(p) ? `${p.slice(0, 5)} ${p.slice(5)}` : (p ?? '');

/** Whole rupees / counts typed by a person: keep digits only. "" → 0. */
export const toInt = (v: string | number | null | undefined) => {
  const n = parseInt(String(v ?? '').replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) ? n : 0;
};
