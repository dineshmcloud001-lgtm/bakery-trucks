// Row shapes as read from Supabase (snake_case, as in supabase/migrations).
// Money is always whole rupees.
import type { PaymentMode, TripStatus } from './calc';

export interface ProductRow { id: string; name_en: string; name_ta: string; price: number; sort_order: number; active: boolean }
/** Expense reasons: a master list kept by admin in Manage (Diesel, Food, Toll, …). */
export interface ExpenseReasonRow { id: string; name_en: string; name_ta: string; sort_order: number; active: boolean }
export interface TruckRow { id: string; number: string; active: boolean }
export interface DriverRow { id: string; name: string; phone: string | null; active: boolean }
export interface SalesmanRow { id: string; name: string; phone: string; user_id: string | null; active: boolean }
export interface RouteRow { id: string; name: string; active: boolean }
export interface ShopRow {
  id: string; name: string; area: string; route_id: string | null; owner: string | null; phone: string | null;
  landmark: string | null; balance: number; is_new: boolean; active: boolean;
}
export interface TripRow {
  id: string; trip_date: string; truck_id: string; route_id: string; driver_id: string; salesman_id: string;
  opening_cash: number; status: TripStatus; created_at: string; sent_at: string | null; settled_at: string | null;
}
export interface TripLoadRow { trip_id: string; product_id: string; taken_qty: number; price_snapshot: number }
export interface DeliveryItemRow { delivery_id: string; product_id: string; given_qty: number; return_qty: number; price_snapshot: number }
export interface DeliveryRow {
  id: string; trip_id: string; shop_id: string; delivered_at: string;
  cash_received: number; gpay_received: number; gpay_txn_id?: string | null; late_gpay: number; net_bill: number; prev_balance: number; new_balance: number;
  delivery_items: DeliveryItemRow[];
}
/** A payment a shop made outside a trip entry (e.g. GPay after the trip was closed). */
export interface ShopPaymentRow {
  id: string; shop_id: string; paid_on: string; mode: PaymentMode; amount: number; note: string | null;
  prev_balance: number; new_balance: number;
}
export interface SettlementRow {
  id: string; trip_id: string; denominations: Record<string, number>; coins: number; counted_cash: number;
  expected_cash: number; expenses_total: number; difference: number; submitted_at: string;
  settlement_expenses: { amount: number; note: string | null; expense_reasons: { name_en: string; name_ta: string } | null }[];
}
