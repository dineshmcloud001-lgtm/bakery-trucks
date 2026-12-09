// The 7 master lists in Manage (SPEC-v2 §1; expense reasons added 9 Dec). Shared by the pages and the edit sheet.
// Business field labels in Tamil, technical ones (PIN, names per language, sort order) in English.
import { TA } from '@/lib/i18n/admin-ta';

export const KIND_KEYS = ['drivers', 'salesmen', 'trucks', 'routes', 'shops', 'items', 'reasons'] as const;
export type Kind = (typeof KIND_KEYS)[number];
export const isKind = (k: string): k is Kind => (KIND_KEYS as readonly string[]).includes(k);

export type FieldType = 'text' | 'num' | 'pin' | 'phone' | 'route';
export interface Field { key: string; label: string; required?: boolean; type?: FieldType; hint?: string }

export const KINDS: Record<Kind, { title: string; icon: string; one: string; table: string; fields: Field[] }> = {
  drivers: {
    title: 'Drivers', icon: '👤', one: 'Driver', table: 'drivers',
    fields: [{ key: 'name', label: TA.name, required: true }, { key: 'phone', label: TA.phone, type: 'phone' }],
  },
  salesmen: {
    title: 'Salesmen', icon: '🧑‍💼', one: 'Salesman', table: 'salesmen',
    fields: [
      { key: 'name', label: TA.name, required: true },
      { key: 'phone', label: `${TA.phone} (login)`, required: true, type: 'phone' },
      { key: 'pin', label: '4-digit PIN', type: 'pin' },
    ],
  },
  trucks: {
    title: 'Trucks', icon: '🚚', one: 'Truck', table: 'trucks',
    fields: [{ key: 'number', label: TA.vehicleNo, required: true }],
  },
  routes: {
    title: 'Routes', icon: '🗺️', one: 'Route', table: 'routes',
    fields: [{ key: 'name', label: TA.routeName, required: true }],
  },
  shops: {
    title: 'Shops', icon: '🏪', one: 'Shop', table: 'shops',
    fields: [
      { key: 'name', label: TA.shopName, required: true },
      { key: 'area', label: TA.area, required: true },
      { key: 'route_id', label: TA.route, required: true, type: 'route' },
      { key: 'owner', label: TA.owner },
      { key: 'phone', label: TA.phone, type: 'phone' },
      { key: 'landmark', label: TA.landmark },
      { key: 'balance', label: TA.balanceRs, type: 'num' },
    ],
  },
  items: {
    title: 'Items', icon: '🍞', one: 'Item', table: 'products',
    fields: [
      { key: 'name_en', label: 'English name', required: true },
      { key: 'name_ta', label: 'Tamil name' },
      { key: 'price', label: TA.priceRs, required: true, type: 'num' },
      { key: 'sort_order', label: 'Sort order', type: 'num' },
    ],
  },
  // Reasons the salesman picks for an expense at End of day (Diesel, Food, Toll, …).
  reasons: {
    title: 'Expense reasons', icon: '🧾', one: 'Expense reason', table: 'expense_reasons',
    fields: [
      { key: 'name_en', label: 'English name', required: true },
      { key: 'name_ta', label: 'Tamil name' },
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
