import { formatINR } from './calc';

export { formatINR as inr };

/**
 * A shop balance as [label, amount]. Negative = returns were worth more than the shop owed:
 * the bakery owes the shop, and it comes off the shop's next bill (no cash refund, SPEC-v2).
 * Shown as "Owed to shop ₹99" instead of a confusing "Balance −₹99" (owner decision, 4 Dec).
 */
export const balanceParts = (n: number, label: string, owedLabel: string): [string, string] =>
  n < 0 ? [owedLabel, formatINR(-n)] : [label, formatINR(n)];

export const balanceText = (n: number, label: string, owedLabel: string) => balanceParts(n, label, owedLabel).join(' ');

/**
 * How a shop paid, e.g. "Cash ₹300 + GPay ₹200 + GPay later ₹500".
 * Only the parts above 0; "₹0" when nothing was paid (all on credit).
 */
export function paidText(p: { cash: number; gpay: number; lateGpay?: number }, w: { cash: string; gpay: string; later: string }) {
  const parts = ([[w.cash, p.cash], [w.gpay, p.gpay], [w.later, p.lateGpay ?? 0]] as const)
    .filter(([, n]) => n > 0)
    .map(([label, n]) => `${label} ${formatINR(n)}`);
  return parts.length ? parts.join(' + ') : formatINR(0);
}

/** "9840222001" → "98402 22001" (how people read phone numbers here). Anything else unchanged. */
export const fmtPhone = (p: string | null | undefined) =>
  p && /^\d{10}$/.test(p) ? `${p.slice(0, 5)} ${p.slice(5)}` : (p ?? '');

/** Whole rupees / counts typed by a person: keep digits only. "" → 0. */
export const toInt = (v: string | number | null | undefined) => {
  const n = parseInt(String(v ?? '').replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) ? n : 0;
};
