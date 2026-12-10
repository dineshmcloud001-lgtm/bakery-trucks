// UPI payment QR for the salesman's GPay box: the shop scans it with any UPI app
// (GPay, PhonePe, Paytm…) and the amount is already filled in.

/** Where shops pay. Kept in the database (app_settings); admin sets it in Manage → UPI for QR. */
export interface Upi { id: string; name: string }

// A UPI ID (VPA) is "<handle>@<bank>", e.g. 9445529655@ybl. A bare phone number is not one.
// Same rule as the check on app_settings.upi_id.
const UPI_ID = /^[a-zA-Z0-9._-]{2,}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;

export const isUpiId = (s: string) => s.length <= 100 && UPI_ID.test(s);

/** The app_settings row as the QR needs it, or null when no UPI ID is set (then no QR is shown). */
export function upiFromRow(row: { upi_id: string | null; upi_name: string } | null | undefined): Upi | null {
  const id = row?.upi_id?.trim() ?? '';
  if (!isUpiId(id)) return null;
  return { id, name: row?.upi_name.trim() || id };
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
