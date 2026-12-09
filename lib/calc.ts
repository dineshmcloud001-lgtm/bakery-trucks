/**
 * Bakery truck distribution — core business rules.
 * Pure functions only (no DB, no UI) so they can run on the server, in the
 * salesman PWA, and in unit tests. All money is whole rupees (integers).
 */

export type PaymentMode = 'CASH' | 'GPAY';
export type TripStatus = 'ON_ROUTE' | 'SENT' | 'SETTLED';

export const DENOMINATIONS = [500, 200, 100, 50, 20, 10] as const;

export interface LoadLine { itemId: string; qty: number; priceSnapshot: number }
export interface DeliveryLine { itemId: string; give: number; back: number; priceSnapshot: number }
export interface Delivery {
  shopId: string;
  /** Paid at the shop. A shop can pay part cash and part GPay (owner decision, 9 Dec). */
  cash: number;
  gpay: number;
  /** GPay the shop sent after the visit; only admin adds it, until the trip is closed. */
  lateGpay?: number;
  bill: number;
  prevBalance: number;
  newBalance: number;
  lines: DeliveryLine[];
}
export interface Trip { openingCash: number; status: TripStatus; load: LoadLine[]; deliveries: Delivery[] }
/** One expense line. The reasons are a list kept by admin (Manage → Expense reasons). */
export interface Expense { amount: number }
export type Denominations = Partial<Record<(typeof DENOMINATIONS)[number], number>>;

const sum = <T>(a: readonly T[], f: (x: T) => number) => a.reduce((s, x) => s + f(x), 0);

/* ---------------- per shop ---------------- */

/** bill = Σ (give − takeBack) × priceSnapshot. Negative when expired returns exceed today's supply. */
export const shopBill = (lines: DeliveryLine[]) => sum(lines, l => (l.give - l.back) * l.priceSnapshot);

/** Value of the expired items taken back = Σ takeBack × priceSnapshot. bill = given value − this. */
export const expiredValue = (lines: DeliveryLine[]) => sum(lines, l => l.back * l.priceSnapshot);

/**
 * Unpaid amount stays on the shop's running balance; paying more clears old dues.
 * newBalance = prevBalance + bill − paid, where paid = cash + GPay at the shop (+ GPay that came later).
 */
export const newShopBalance = (prevBalance: number, bill: number, paid: number) =>
  prevBalance + bill - paid;

/** Everything a shop paid against one entry: cash + GPay at the shop + GPay that came later. */
export const paidTotal = (d: Pick<Delivery, 'cash' | 'gpay' | 'lateGpay'>) => d.cash + d.gpay + (d.lateGpay ?? 0);

/**
 * Most money a shop can pay at this visit = old balance + today's bill (owner decision, 3 Dec):
 * overpaying is not allowed. If returns make the total due 0 or less, nothing can be received.
 */
export const maxReceivable = (prevBalance: number, bill: number) => Math.max(prevBalance + bill, 0);

/* ---------------- truck stock (live) ---------------- */

export const loadedQty = (trip: Trip, itemId: string) =>
  trip.load.find(l => l.itemId === itemId)?.qty ?? 0;

export const givenQty = (trip: Trip, itemId: string) =>
  sum(trip.deliveries, d => sum(d.lines.filter(l => l.itemId === itemId), l => l.give));

/** Expired items taken back are waste returned to the warehouse — never added back to sellable stock. */
export const expiredBackQty = (trip: Trip, itemId: string) =>
  sum(trip.deliveries, d => sum(d.lines.filter(l => l.itemId === itemId), l => l.back));

/** Live stock left on truck = loaded − Σ given. */
export const leftOnTruck = (trip: Trip, itemId: string) => loadedQty(trip, itemId) - givenQty(trip, itemId);

/** Validates a delivery against live stock. Returns the itemIds that would go below zero. */
export function overGivenItems(trip: Trip, lines: DeliveryLine[]): string[] {
  return lines.filter(l => l.give > leftOnTruck(trip, l.itemId)).map(l => l.itemId);
}

/* ---------------- per trip ---------------- */

export const loadValue = (trip: Trip) => sum(trip.load, l => l.qty * l.priceSnapshot);
export const tripSales = (trip: Trip) => sum(trip.deliveries, d => d.bill);
/** Cash in the salesman's bag from shops. GPay (at the shop or later) never counts here. */
export const cashCollected = (trip: Trip) => sum(trip.deliveries, d => d.cash);
/** GPay at the shop + GPay that came later. */
export const gpayCollected = (trip: Trip) => sum(trip.deliveries, d => d.gpay + (d.lateGpay ?? 0));
/** Net change in shop balances from this trip (positive = more credit given). */
export const creditAdded = (trip: Trip) => sum(trip.deliveries, d => d.bill - paidTotal(d));

/** Cash the salesman should have = opening cash (for change) + cash collected. */
export const expectedCash = (trip: Trip) => trip.openingCash + cashCollected(trip);

export const countedCash = (denoms: Denominations, coins: number) =>
  sum(DENOMINATIONS, v => v * (denoms[v] ?? 0)) + coins;

export const totalExpenses = (expenses: Expense[]) => sum(expenses, e => e.amount);

/** difference = counted + expenses − expected */
export const cashDifference = (counted: number, expenses: number, expected: number) =>
  counted + expenses - expected;

export type CashResult = { kind: 'TALLY' } | { kind: 'SHORT'; amount: number } | { kind: 'EXCESS'; amount: number };
export function cashResult(difference: number): CashResult {
  if (difference === 0) return { kind: 'TALLY' };
  return difference < 0 ? { kind: 'SHORT', amount: -difference } : { kind: 'EXCESS', amount: difference };
}

/* ---------------- building a delivery ---------------- */

export function buildDelivery(
  trip: Trip,
  input: { shopId: string; prevBalance: number; cash: number; gpay: number; lines: DeliveryLine[] },
): Delivery {
  if (trip.status !== 'ON_ROUTE') throw new Error('Trip is locked');
  const lines = input.lines.filter(l => l.give > 0 || l.back > 0);
  if (!lines.length) throw new Error('Please enter at least one item');
  if (lines.some(l => l.give < 0 || l.back < 0) || input.cash < 0 || input.gpay < 0) throw new Error('Quantities and money cannot be negative');
  // An item not loaded today has 0 left, so it can only be taken back (expired), never given.
  const over = overGivenItems(trip, lines);
  if (over.length) throw new Error(`Not enough stock on truck: ${over.join(', ')}`);
  const bill = shopBill(lines);
  const paid = input.cash + input.gpay;
  if (paid > maxReceivable(input.prevBalance, bill)) throw new Error('Money received is more than the total due');
  return { shopId: input.shopId, cash: input.cash, gpay: input.gpay, bill,
    prevBalance: input.prevBalance, newBalance: newShopBalance(input.prevBalance, bill, paid), lines };
}

/* ---------------- trip status ---------------- */

const NEXT: Record<TripStatus, TripStatus | null> = { ON_ROUTE: 'SENT', SENT: 'SETTLED', SETTLED: null };
export function canMoveTo(from: TripStatus, to: TripStatus) { return NEXT[from] === to; }

/* ---------------- formatting ---------------- */

/** ₹1,23,456 — Indian digit grouping. */
export const formatINR = (n: number) =>
  (n < 0 ? '−' : '') + '₹' + Math.abs(Math.round(n)).toLocaleString('en-IN');
