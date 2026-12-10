import { describe, expect, it } from 'vitest';
import { isUpiId, upiFromRow, upiPayLink } from './upi';

const upi = { id: '9445529655@ybl', name: 'Sri Bakery' };

describe('upiPayLink', () => {
  it('builds the UPI link with the amount in rupees and the shop name as note', () => {
    expect(upiPayLink(upi, 1250, 'Murugan Stores')).toBe(
      'upi://pay?pa=9445529655@ybl&pn=Sri%20Bakery&am=1250.00&cu=INR&tn=Murugan%20Stores',
    );
  });
  it('encodes Tamil and special characters in the note', () => {
    expect(upiPayLink(upi, 5, 'கடை & Co')).toContain('&tn=%E0%AE%95%E0%AE%9F%E0%AF%88%20%26%20Co');
  });
  it('leaves the note out when empty', () => {
    expect(upiPayLink(upi, 5, '  ')).toBe('upi://pay?pa=9445529655@ybl&pn=Sri%20Bakery&am=5.00&cu=INR');
  });
  it('refuses zero, negative or part-rupee amounts', () => {
    expect(() => upiPayLink(upi, 0, 'x')).toThrow();
    expect(() => upiPayLink(upi, -5, 'x')).toThrow();
    expect(() => upiPayLink(upi, 1.5, 'x')).toThrow();
  });
});

describe('UPI settings', () => {
  it('accepts a real UPI ID, not a bare phone number', () => {
    expect(isUpiId('9445529655@okaxis')).toBe(true);
    expect(isUpiId('9445529655')).toBe(false);
    expect(isUpiId('a b@ybl')).toBe(false);
  });
  it('reads the app_settings row, and is off when no UPI ID is set', () => {
    expect(upiFromRow({ upi_id: ' 9445529655@ybl ', upi_name: 'Sri Bakery' })).toEqual(upi);
    expect(upiFromRow({ upi_id: '9445529655@ybl', upi_name: ' ' })).toEqual({ id: '9445529655@ybl', name: '9445529655@ybl' });
    expect(upiFromRow({ upi_id: null, upi_name: 'Sri Bakery' })).toBeNull();
    expect(upiFromRow(null)).toBeNull();
  });
});
