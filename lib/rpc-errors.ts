/**
 * The SQL RPC functions raise short codes (e.g. NOT_ENOUGH_STOCK). This turns a
 * Supabase error into one of those codes so the UI can show a friendly message.
 */
export const RPC_CODES = [
  'NOT_ALLOWED', 'TRIP_NOT_FOUND', 'TRIP_LOCKED', 'TRIP_NOT_SENT', 'BAD_INPUT', 'BAD_MODE', 'BAD_AMOUNT',
  'NEGATIVE_QTY', 'NEED_ITEM', 'NOT_ENOUGH_STOCK', 'LOAD_BELOW_GIVEN', 'HAS_LATE_GPAY', 'ITEM_NOT_FOUND', 'ITEM_INACTIVE', 'OVERPAID',
  'SHOP_NOT_FOUND', 'SHOP_NOT_ON_ROUTE', 'SHOP_ALREADY_DONE', 'ENTRY_NOT_FOUND',
  'TRUCK_INACTIVE', 'ROUTE_INACTIVE', 'DRIVER_INACTIVE', 'SALESMAN_INACTIVE',
  'TRUCK_HAS_TRIP', 'ROUTE_HAS_TRIP', 'SALESMAN_HAS_TRIP', 'DRIVER_HAS_TRIP', 'TRUCK_TRIP_OPEN', 'SALESMAN_TRIP_OPEN',
  'NEED_TXN', 'BAD_TXN', 'TXN_USED',
  'BAD_DENOMINATIONS', 'NEED_EXPENSE_TAG', 'NEED_SHOP_NAME', 'NEED_AREA', 'NEED_NAME', 'ROUTE_NOT_FOUND',
] as const;
export type RpcCode = (typeof RPC_CODES)[number];

// The unique constraints back up the RPC checks if two admins save at the same moment.
const CONSTRAINTS: Record<string, RpcCode> = {
  trips_truck_id_trip_date_key: 'TRUCK_HAS_TRIP',
  trips_route_id_trip_date_key: 'ROUTE_HAS_TRIP',
  trips_salesman_id_trip_date_key: 'SALESMAN_HAS_TRIP',
  trips_driver_id_trip_date_key: 'DRIVER_HAS_TRIP',
  deliveries_trip_id_shop_id_key: 'SHOP_ALREADY_DONE',
  deliveries_gpay_txn_uniq: 'TXN_USED',
};

export function rpcCode(error: { message?: string } | null | undefined): RpcCode | 'GENERIC' {
  const msg = error?.message ?? '';
  for (const [name, code] of Object.entries(CONSTRAINTS)) if (msg.includes(name)) return code;
  return (RPC_CODES as readonly string[]).includes(msg) ? (msg as RpcCode) : 'GENERIC';
}

/** Admin screens are in English. */
export const ADMIN_MESSAGES: Partial<Record<RpcCode | 'GENERIC', string>> = {
  NOT_ALLOWED: 'You are not allowed to do this.',
  TRIP_LOCKED: 'This trip is closed and locked.',
  TRIP_NOT_SENT: 'The salesman has not sent the day yet.',
  NEED_ITEM: 'Enter at least one item.',
  ITEM_INACTIVE: 'One of the items is switched off. Refresh and try again.',
  TRUCK_INACTIVE: 'This truck is switched off.',
  ROUTE_INACTIVE: 'Choose a route.',
  DRIVER_INACTIVE: 'Choose a driver.',
  SALESMAN_INACTIVE: 'Choose a salesman.',
  TRUCK_HAS_TRIP: 'This truck already has a trip today.',
  ROUTE_HAS_TRIP: 'Another truck is already on this route today.',
  SALESMAN_HAS_TRIP: 'This salesman already has a trip today.',
  DRIVER_HAS_TRIP: 'This driver already has a trip today.',
  TRUCK_TRIP_OPEN: 'This truck’s last trip is not closed yet. Close it first.',
  SALESMAN_TRIP_OPEN: 'This salesman’s last trip is not closed yet. Close it first.',
  BAD_AMOUNT: 'Amounts can’t be negative.',
  NOT_ENOUGH_STOCK: 'Not enough stock on the truck.',
  LOAD_BELOW_GIVEN: 'Can’t load less than already given at shops. Fix the shop entry first.',
  OVERPAID: 'Money received is more than the total due.',
  HAS_LATE_GPAY: 'This shop entry has a GPay-later amount. Remove it first.',
  NEED_TXN: 'Enter the UPI transaction ID for the GPay.',
  BAD_TXN: 'UPI transaction ID must be 12 digits.',
  TXN_USED: 'This UPI transaction ID was already entered for another shop.',
  NEED_NAME: 'Name is required.',
  GENERIC: 'Something went wrong. Please try again.',
};
