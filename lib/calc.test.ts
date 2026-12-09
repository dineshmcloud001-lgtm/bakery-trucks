import { describe, expect, it } from 'vitest';
import {
  buildDelivery, canMoveTo, cashCollected, cashDifference, cashResult, countedCash, creditAdded,
  expectedCash, expiredBackQty, expiredValue, formatINR, gpayCollected, leftOnTruck, maxReceivable, newShopBalance, shopBill,
  type Delivery, type Trip,
} from './calc';

const trip = (deliveries: Delivery[] = []): Trip => ({
  openingCash: 500, status: 'ON_ROUTE',
  load: [{ itemId: 'bread', qty: 40, priceSnapshot: 33 }, { itemId: 'bun', qty: 30, priceSnapshot: 24 }],
  deliveries,
});

describe('shop bill and balance', () => {
  it('bill = Σ (give − back) × price', () => {
    expect(shopBill([{ itemId: 'bread', give: 8, back: 1, priceSnapshot: 33 }, { itemId: 'bun', give: 6, back: 0, priceSnapshot: 24 }])).toBe(7 * 33 + 6 * 24);
  });
  it('bill can be negative when returns exceed supply', () => {
    expect(shopBill([{ itemId: 'bread', give: 0, back: 3, priceSnapshot: 33 }])).toBe(-99);
  });
  it('expired value = Σ back × price; bill + expired = value given', () => {
    const lines = [{ itemId: 'bread', give: 8, back: 1, priceSnapshot: 33 }, { itemId: 'bun', give: 0, back: 2, priceSnapshot: 24 }];
    expect(expiredValue(lines)).toBe(33 + 2 * 24);
    expect(shopBill(lines) + expiredValue(lines)).toBe(8 * 33);
  });
  it('unpaid amount adds to balance; overpayment clears old dues', () => {
    expect(newShopBalance(0, 375, 300)).toBe(75);
    expect(newShopBalance(450, 200, 650)).toBe(0);
    expect(newShopBalance(100, -99, 0)).toBe(1);
    expect(newShopBalance(220, 350, 100 + 300)).toBe(170); // 100 cash now + 300 GPay later
  });
});

describe('live truck stock', () => {
  const t = trip();
  const d1 = buildDelivery(t, { shopId: 's1', prevBalance: 0, cash: 231, gpay: 0,
    lines: [{ itemId: 'bread', give: 8, back: 1, priceSnapshot: 33 }] });
  t.deliveries.push(d1);
  it('left = loaded − given; expired back is not re-added', () => {
    expect(leftOnTruck(t, 'bread')).toBe(32);
    expect(expiredBackQty(t, 'bread')).toBe(1);
  });
  it('cannot give more than is on the truck', () => {
    expect(() => buildDelivery(t, { shopId: 's2', prevBalance: 0, cash: 0, gpay: 0,
      lines: [{ itemId: 'bread', give: 33, back: 0, priceSnapshot: 33 }] })).toThrow(/Not enough stock/);
  });
  it('requires at least one item', () => {
    expect(() => buildDelivery(t, { shopId: 's2', prevBalance: 0, cash: 0, gpay: 0, lines: [] })).toThrow(/at least one item/);
  });
  it('allows taking back an expired item that is not loaded today, but not giving it', () => {
    const d = buildDelivery(t, { shopId: 's3', prevBalance: 100, cash: 0, gpay: 0,
      lines: [{ itemId: 'cone', give: 0, back: 2, priceSnapshot: 40 }] });
    expect(d.bill).toBe(-80);
    expect(d.newBalance).toBe(20);
    expect(() => buildDelivery(t, { shopId: 's3', prevBalance: 0, cash: 0, gpay: 0,
      lines: [{ itemId: 'cone', give: 1, back: 0, priceSnapshot: 40 }] })).toThrow(/Not enough stock/);
  });
  it('does not allow overpaying (received ≤ old balance + bill, never below 0)', () => {
    const line = [{ itemId: 'bun', give: 1, back: 0, priceSnapshot: 24 }];
    expect(maxReceivable(450, 24)).toBe(474);
    expect(maxReceivable(10, -99)).toBe(0);
    expect(buildDelivery(t, { shopId: 's4', prevBalance: 450, cash: 0, gpay: 474, lines: line }).newBalance).toBe(0);
    expect(() => buildDelivery(t, { shopId: 's4', prevBalance: 450, cash: 0, gpay: 475, lines: line })).toThrow(/more than the total due/);
    expect(() => buildDelivery(t, { shopId: 's5', prevBalance: 0, cash: 1, gpay: 0,
      lines: [{ itemId: 'bun', give: 0, back: 1, priceSnapshot: 24 }] })).toThrow(/more than the total due/);
  });
  it('rejects deliveries on a locked trip', () => {
    expect(() => buildDelivery({ ...t, status: 'SENT' }, { shopId: 's2', prevBalance: 0, cash: 0, gpay: 0,
      lines: [{ itemId: 'bun', give: 1, back: 0, priceSnapshot: 24 }] })).toThrow(/locked/);
  });
});

describe('end of day cash', () => {
  const t = trip();
  t.deliveries.push(buildDelivery(t, { shopId: 'a', prevBalance: 0, cash: 300, gpay: 0, lines: [{ itemId: 'bread', give: 10, back: 0, priceSnapshot: 33 }] }));
  t.deliveries.push(buildDelivery(t, { shopId: 'b', prevBalance: 0, cash: 0, gpay: 240, lines: [{ itemId: 'bun', give: 10, back: 0, priceSnapshot: 24 }] }));

  it('splits cash and GPay, tracks credit', () => {
    expect(cashCollected(t)).toBe(300);
    expect(gpayCollected(t)).toBe(240);
    expect(creditAdded(t)).toBe(30);
  });
  it('expected cash includes opening cash', () => expect(expectedCash(t)).toBe(800));
  it('a shop can pay part cash and part GPay at the shop', () => {
    const tt = trip();
    const d = buildDelivery(tt, { shopId: 'c', prevBalance: 100, cash: 200, gpay: 150, lines: [{ itemId: 'bread', give: 10, back: 0, priceSnapshot: 33 }] });
    expect(d.newBalance).toBe(100 + 330 - 350);
    tt.deliveries.push(d);
    expect([cashCollected(tt), gpayCollected(tt), creditAdded(tt)]).toEqual([200, 150, -20]);
    expect(() => buildDelivery(tt, { shopId: 'e', prevBalance: 0, cash: 200, gpay: 131, lines: [{ itemId: 'bread', give: 10, back: 0, priceSnapshot: 33 }] }))
      .toThrow(/more than the total due/);
  });
  it('GPay later counts as GPay and lowers credit, never touches cash', () => {
    const late = { ...t, deliveries: t.deliveries.map((d) => (d.shopId === 'a' ? { ...d, lateGpay: 30 } : d)) };
    expect(gpayCollected(late)).toBe(270);
    expect(creditAdded(late)).toBe(0);
    expect(cashCollected(late)).toBe(300);
    expect(expectedCash(late)).toBe(800);
  });
  it('counts denominations + coins', () => expect(countedCash({ 500: 1, 200: 1, 50: 1 }, 15)).toBe(765));
  it('tally / short / excess', () => {
    expect(cashResult(cashDifference(700, 100, 800))).toEqual({ kind: 'TALLY' });
    expect(cashResult(cashDifference(650, 100, 800))).toEqual({ kind: 'SHORT', amount: 50 });
    expect(cashResult(cashDifference(720, 100, 800))).toEqual({ kind: 'EXCESS', amount: 20 });
  });
});

describe('status and formatting', () => {
  it('only moves forward one step', () => {
    expect(canMoveTo('ON_ROUTE', 'SENT')).toBe(true);
    expect(canMoveTo('SENT', 'SETTLED')).toBe(true);
    expect(canMoveTo('ON_ROUTE', 'SETTLED')).toBe(false);
    expect(canMoveTo('SETTLED', 'ON_ROUTE')).toBe(false);
  });
  it('uses Indian digit grouping', () => {
    expect(formatINR(123456)).toBe('₹1,23,456');
    expect(formatINR(-50)).toBe('−₹50');
  });
});
