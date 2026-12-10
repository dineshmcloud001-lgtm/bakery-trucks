import { describe, expect, it } from 'vitest';
import { isUpiId, upiFromEnv, upiPayLink } from './upi';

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
  it('reads UPI_ID / UPI_NAME, and is off when UPI_ID is missing or wrong', () => {
    expect(upiFromEnv({ UPI_ID: ' 9445529655@ybl ', UPI_NAME: 'Sri Bakery' })).toEqual(upi);
    expect(upiFromEnv({ UPI_ID: '9445529655@ybl' })).toEqual({ id: '9445529655@ybl', name: '9445529655@ybl' });
    expect(upiFromEnv({})).toBeNull();
    expect(upiFromEnv({ UPI_ID: '9445529655' })).toBeNull();
  });
});
