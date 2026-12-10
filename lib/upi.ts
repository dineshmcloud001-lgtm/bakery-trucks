// UPI payment QR for the salesman's GPay box: the shop scans it with any UPI app
// (GPay, PhonePe, Paytm…) and the amount is already filled in.

/** Where shops pay. Set on the server: UPI_ID (e.g. 9xxxxxxxxx@okaxis) and UPI_NAME. */
export interface Upi { id: string; name: string }

// A UPI ID (VPA) is "<handle>@<bank>", e.g. 9445529655@ybl. A bare phone number is not one.
const UPI_ID = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;

export const isUpiId = (s: string) => UPI_ID.test(s);

/** The UPI settings from the server environment, or null when not set (then no QR is shown). */
export function upiFromEnv(env: Record<string, string | undefined> = process.env): Upi | null {
  const id = env.UPI_ID?.trim() ?? '';
  if (!isUpiId(id)) return null;
  return { id, name: env.UPI_NAME?.trim() || id };
}

/**
 * The standard UPI deep link (NPCI "upi://pay") that the QR holds.
 * pa = payee UPI ID, pn = payee name, am = amount in rupees, cu = INR, tn = note (the shop name,
 * so the owner can tell payments apart in the bank app). Money is whole rupees (app rule).
 */
export function upiPayLink(upi: Upi, amount: number, note: string): string {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error('UPI amount must be a whole rupee amount above 0');
  // encodeURIComponent, not URLSearchParams: some UPI apps show "+" literally instead of a space.
  const enc = encodeURIComponent;
  const tn = note.trim().slice(0, 50);
  return `upi://pay?pa=${upi.id}&pn=${enc(upi.name)}&am=${amount}.00&cu=INR` + (tn ? `&tn=${enc(tn)}` : '');
}
