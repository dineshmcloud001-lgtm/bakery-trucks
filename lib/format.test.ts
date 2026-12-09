import { describe, expect, it } from 'vitest';
import { balanceParts, balanceText, paidText } from './format';

describe('shop balance display', () => {
  it('shows a normal balance with its label', () => {
    expect(balanceParts(500, 'Balance', 'Owed to shop')).toEqual(['Balance', '₹500']);
    expect(balanceParts(0, 'Balance', 'Owed to shop')).toEqual(['Balance', '₹0']);
  });
  it('shows a negative balance as money owed to the shop, without a minus sign', () => {
    expect(balanceParts(-99, 'Balance', 'Owed to shop')).toEqual(['Owed to shop', '₹99']);
    expect(balanceText(-1250, 'பாக்கி', 'கடைக்கு தர வேண்டியது')).toBe('கடைக்கு தர வேண்டியது ₹1,250');
  });
});

describe('paidText', () => {
  const w = { cash: 'Cash', gpay: 'GPay', later: 'GPay later' };
  it('lists only the parts paid', () => {
    expect(paidText({ cash: 300, gpay: 200, lateGpay: 500 }, w)).toBe('Cash ₹300 + GPay ₹200 + GPay later ₹500');
    expect(paidText({ cash: 0, gpay: 240 }, w)).toBe('GPay ₹240');
    expect(paidText({ cash: 0, gpay: 0, lateGpay: 0 }, w)).toBe('₹0');
  });
});
