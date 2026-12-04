import { describe, expect, it } from 'vitest';
import { balanceParts, balanceText } from './format';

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
