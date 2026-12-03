import { describe, expect, it } from 'vitest';
import { afterWrongPin, isLocked, isWrongLogin, isPin, isSalesmanEmail, normalisePhone, pinPassword, salesmanEmail } from './auth-core';

describe('salesman phone + PIN', () => {
  it('keeps the last 10 digits, ignoring spaces and +91', () => {
    expect(normalisePhone('98402 22001')).toBe('9840222001');
    expect(normalisePhone('+91 98402-22001')).toBe('9840222001');
    expect(normalisePhone('098402 22001')).toBe('9840222001');
    expect(normalisePhone('98402 2200')).toBeNull();
  });
  it('PIN is exactly 4 digits', () => {
    expect(isPin('1111')).toBe(true);
    expect(isPin('111')).toBe(false);
    expect(isPin('11a1')).toBe(false);
  });
  it('hidden login email', () => {
    expect(salesmanEmail('9840222001')).toBe('9840222001@salesman.invalid');
    expect(isSalesmanEmail('9840222001@salesman.invalid')).toBe(true);
    expect(isSalesmanEmail('owner@example.com')).toBe(false);
  });
  it('password is a 64-char HMAC that depends on pepper, phone and PIN', () => {
    const p = pinPassword('pepper', '9840222001', '1111');
    expect(p).toMatch(/^[0-9a-f]{64}$/);
    expect(pinPassword('pepper', '9840222001', '1111')).toBe(p);
    expect(pinPassword('pepper', '9840222001', '1112')).not.toBe(p);
    expect(pinPassword('other', '9840222001', '1111')).not.toBe(p);
  });
});

describe('PIN lockout', () => {
  const now = new Date('2026-12-03T10:00:00Z');
  it('locks for 15 minutes on the 5th wrong PIN', () => {
    let row = null as ReturnType<typeof afterWrongPin> | null;
    for (let i = 0; i < 4; i++) row = afterWrongPin(row, now);
    expect(row).toEqual({ fail_count: 4, locked_until: null });
    expect(isLocked(row, now)).toBe(false);
    row = afterWrongPin(row, now);
    expect(row.locked_until).toBe('2026-12-03T10:15:00.000Z');
    expect(isLocked(row, new Date('2026-12-03T10:14:59Z'))).toBe(true);
    expect(isLocked(row, new Date('2026-12-03T10:15:01Z'))).toBe(false);
  });
});

describe('wrong PIN vs. no connection', () => {
  it('counts only real wrong logins', () => {
    expect(isWrongLogin({ status: 400, code: 'invalid_credentials' })).toBe(true);
    expect(isWrongLogin({ status: 0 })).toBe(false);   // fetch failed (no network / bad URL)
    expect(isWrongLogin({ status: 500 })).toBe(false);
    expect(isWrongLogin({ status: 429, code: 'over_request_rate_limit' })).toBe(false);
  });
});
