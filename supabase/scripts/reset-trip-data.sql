-- =====================================================================
-- Bakery trucks · RESET ALL TRIP DATA  (run by hand, NOT a migration)
--
-- ⚠ Cannot be undone. Take a backup first (Supabase → Database → Backups).
--
-- Deletes : trips, truck loads, shop entries + items, settlements + expenses,
--           shop payments, audit log.
-- Resets  : every shop's balance (old credit) to ₹0.
-- Keeps   : shops, trucks, drivers, salesmen, routes, items, logins, profiles,
--           PIN lockout counters. (Master data is never deleted.)
--
-- How: Supabase → SQL Editor → paste this whole file → Run.
-- It runs as one transaction: if any line fails, nothing is changed.
-- The last result shows the row counts afterwards (all 0, shops_with_balance 0).
-- =====================================================================

begin;

-- Child rows first (same order as the foreign keys).
delete from public.settlement_expenses;
delete from public.settlements;
delete from public.delivery_items;
delete from public.deliveries;
delete from public.trip_load;
delete from public.trips;
delete from public.shop_payments;
delete from public.audit_log;

-- No trips left, so no credit came from them: every shop starts at ₹0.
update public.shops set balance = 0 where balance <> 0;

commit;

-- Check: everything below should be 0.
select
  (select count(*) from public.trips)               as trips,
  (select count(*) from public.trip_load)           as truck_loads,
  (select count(*) from public.deliveries)          as shop_entries,
  (select count(*) from public.delivery_items)      as shop_entry_items,
  (select count(*) from public.settlements)         as settlements,
  (select count(*) from public.settlement_expenses) as expenses,
  (select count(*) from public.shop_payments)       as shop_payments,
  (select count(*) from public.audit_log)           as audit_rows,
  (select count(*) from public.shops where balance <> 0) as shops_with_balance;
