import { describe, expect, it } from 'vitest';
import { rpcCode } from './rpc-errors';

describe('rpcCode', () => {
  it('reads the code the SQL function raised', () => {
    expect(rpcCode({ message: 'NOT_ENOUGH_STOCK' })).toBe('NOT_ENOUGH_STOCK');
    expect(rpcCode({ message: 'OVERPAID' })).toBe('OVERPAID');
    expect(rpcCode({ message: 'LOAD_BELOW_GIVEN' })).toBe('LOAD_BELOW_GIVEN');
  });
  it('maps unique-constraint races to the same codes', () => {
    expect(rpcCode({ message: 'duplicate key value violates unique constraint "trips_route_id_trip_date_key"' })).toBe('ROUTE_HAS_TRIP');
  });
  it('anything else is generic', () => {
    expect(rpcCode({ message: 'fetch failed' })).toBe('GENERIC');
    expect(rpcCode(null)).toBe('GENERIC');
  });
});
