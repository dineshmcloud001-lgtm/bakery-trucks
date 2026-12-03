// The 6 master lists in Manage (SPEC-v2 §1). Shared by the pages and the edit sheet.

export const KIND_KEYS = ['drivers', 'salesmen', 'trucks', 'routes', 'shops', 'items'] as const;
export type Kind = (typeof KIND_KEYS)[number];
export const isKind = (k: string): k is Kind => (KIND_KEYS as readonly string[]).includes(k);

export type FieldType = 'text' | 'num' | 'pin' | 'phone' | 'route';
export interface Field { key: string; label: string; required?: boolean; type?: FieldType; hint?: string }

export const KINDS: Record<Kind, { title: string; icon: string; one: string; table: string; fields: Field[] }> = {
  drivers: {
    title: 'Drivers', icon: '👤', one: 'Driver', table: 'drivers',
    fields: [{ key: 'name', label: 'Name', required: true }, { key: 'phone', label: 'Phone', type: 'phone' }],
  },
  salesmen: {
    title: 'Salesmen', icon: '🧑‍💼', one: 'Salesman', table: 'salesmen',
    fields: [
      { key: 'name', label: 'Name', required: true },
      { key: 'phone', label: 'Phone (login)', required: true, type: 'phone' },
      { key: 'pin', label: '4-digit PIN', type: 'pin' },
    ],
  },
  trucks: {
    title: 'Trucks', icon: '🚚', one: 'Truck', table: 'trucks',
    fields: [{ key: 'number', label: 'Vehicle number', required: true }],
  },
  routes: {
    title: 'Routes', icon: '🗺️', one: 'Route', table: 'routes',
    fields: [{ key: 'name', label: 'Route name', required: true }],
  },
  shops: {
    title: 'Shops', icon: '🏪', one: 'Shop', table: 'shops',
    fields: [
      { key: 'name', label: 'Shop name', required: true },
      { key: 'area', label: 'Area', required: true },
      { key: 'route_id', label: 'Route', required: true, type: 'route' },
      { key: 'owner', label: 'Owner name' },
      { key: 'phone', label: 'Phone', type: 'phone' },
      { key: 'landmark', label: 'Landmark / address' },
      { key: 'balance', label: 'Credit balance ₹', type: 'num' },
    ],
  },
  items: {
    title: 'Items', icon: '🍞', one: 'Item', table: 'products',
    fields: [
      { key: 'name_en', label: 'English name', required: true },
      { key: 'name_ta', label: 'Tamil name' },
      { key: 'price', label: 'Price ₹', required: true, type: 'num' },
      { key: 'sort_order', label: 'Sort order', type: 'num' },
    ],
  },
};

/** One row as the list and edit sheet need it. */
export interface ManageRow {
  id: string;
  active: boolean;
  main: string;
  sub: string;
  isNew?: boolean;
  values: Record<string, string>;
  shopIds?: string[]; // routes: shops on this route
}
