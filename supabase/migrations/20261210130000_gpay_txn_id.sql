-- =====================================================================
-- Bakery trucks · UPI transaction ID for GPay at the shop (10 Dec)
--
-- Owner decisions:
--   • When GPay at the shop > 0, the salesman MUST enter the UPI transaction ID.
--   • It is the 12-digit UPI reference every UPI app shows (GPay "UPI transaction ID",
--     PhonePe "UTR", Paytm "UPI Ref No."); the same number is on the bank statement.
--   • One ID can be used only once, across all trips (stops an old payment screen
--     being shown again as today's payment).
-- GPay = 0 → no ID is kept. Entries saved before today have none (allowed).
-- Admin's payment correction (edit_payment) keeps the ID; GPay set to 0 removes it.
-- =====================================================================

alter table public.deliveries
  add column gpay_txn_id text check (gpay_txn_id ~ '^[0-9]{12}$'),
  add constraint deliveries_gpay_txn_needs_gpay check (gpay_txn_id is null or gpay_received > 0);
-- Backs up the TXN_USED check below if two shops are saved at the same moment.
create unique index deliveries_gpay_txn_uniq on public.deliveries (gpay_txn_id);


-- The ID to keep for this entry: null when GPay is 0; else checked (needed, 12 digits, not used before).
-- p_delivery_id: the entry being edited (its own old ID is not a duplicate), null for a new entry.
create function private.check_gpay_txn(p_gpay integer, p_txn text, p_delivery_id uuid) returns text
language plpgsql stable set search_path = ''
as $$
declare
  v_txn text := nullif(regexp_replace(coalesce(p_txn, ''), '\s', '', 'g'), '');   -- spaces typed from the screen
begin
  if p_gpay = 0 then return null; end if;
  if v_txn is null then raise exception 'NEED_TXN'; end if;
  if v_txn !~ '^[0-9]{12}$' then raise exception 'BAD_TXN'; end if;
  if exists (select 1 from public.deliveries
             where gpay_txn_id = v_txn and id is distinct from p_delivery_id) then
    raise exception 'TXN_USED';
  end if;
  return v_txn;
end $$;
revoke all on function private.check_gpay_txn(integer, text, uuid) from public;


-- New signatures: + p_gpay_txn (last, so the order of the others stays the same).
drop function public.save_delivery(uuid, uuid, integer, integer, jsonb);
drop function public.edit_delivery(uuid, integer, integer, jsonb);


-- =====================================================================
-- save_delivery  (salesman on their trip; admin until the trip is closed)
-- Writes the shop entry, its items and the shop's new balance together.
-- p_lines: [{"product_id": "…", "give": 8, "back": 1}, …]
-- p_gpay_txn: 12-digit UPI transaction ID, needed when p_gpay > 0.
-- =====================================================================
create function public.save_delivery(
  p_trip_id  uuid,
  p_shop_id  uuid,
  p_cash     integer,
  p_gpay     integer,
  p_lines    jsonb,
  p_gpay_txn text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  t       public.trips;
  v_shop  public.shops;
  v_lines jsonb;
  v_bill  integer;
  v_txn   text;
  v_id    uuid;
begin
  t := private.lock_trip(p_trip_id);
  if p_cash is null or p_cash < 0 or p_gpay is null or p_gpay < 0 then raise exception 'BAD_AMOUNT'; end if;

  select * into v_shop from public.shops where id = p_shop_id for update;
  if not found or not v_shop.active then raise exception 'SHOP_NOT_FOUND'; end if;
  if v_shop.route_id is distinct from t.route_id then raise exception 'SHOP_NOT_ON_ROUTE'; end if;
  if exists (select 1 from public.deliveries where trip_id = t.id and shop_id = p_shop_id) then
    raise exception 'SHOP_ALREADY_DONE';   -- use edit_delivery instead
  end if;

  v_lines := private.check_lines(t.id, null, p_lines);
  v_bill  := private.lines_bill(v_lines);

  -- No overpaying: cash + GPay ≤ total due (old balance + today's bill).
  if p_cash + p_gpay > greatest(v_shop.balance + v_bill, 0) then raise exception 'OVERPAID'; end if;
  v_txn := private.check_gpay_txn(p_gpay, p_gpay_txn, null);

  insert into public.deliveries
    (trip_id, shop_id, cash_received, gpay_received, gpay_txn_id, net_bill, prev_balance, new_balance, created_by)
  values
    (t.id, p_shop_id, p_cash, p_gpay, v_txn, v_bill, v_shop.balance, v_shop.balance + v_bill - p_cash - p_gpay, auth.uid())
  returning id into v_id;

  perform private.insert_items(v_id, v_lines);
  update public.shops set balance = v_shop.balance + v_bill - p_cash - p_gpay where id = p_shop_id;

  if t.status = 'SENT' then   -- only the admin gets here
    perform private.refresh_settlement(t.id);
    perform private.audit('save_delivery', 'delivery', v_id, null, private.delivery_json(v_id));
  end if;

  return v_id;
end $$;


-- =====================================================================
-- edit_delivery  (salesman on their trip; admin until the trip is closed)
-- Takes the old entry back out (shop balance and truck stock return), then saves the
-- new numbers into the same row. Keeps the entry's late GPay (only admin changes it).
-- =====================================================================
create function public.edit_delivery(
  p_delivery_id uuid,
  p_cash        integer,
  p_gpay        integer,
  p_lines       jsonb,
  p_gpay_txn    text default null
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t        public.trips;
  d        public.deliveries;
  v_prev   integer;
  v_lines  jsonb;
  v_bill   integer;
  v_txn    text;
  v_before jsonb;
begin
  select * into d from public.deliveries where id = p_delivery_id;
  if not found then raise exception 'ENTRY_NOT_FOUND'; end if;
  t := private.lock_trip(d.trip_id);
  -- Read again now the trip is locked (another change may have just finished).
  select * into d from public.deliveries where id = p_delivery_id;
  if not found then raise exception 'ENTRY_NOT_FOUND'; end if;

  if p_cash is null or p_cash < 0 or p_gpay is null or p_gpay < 0 then raise exception 'BAD_AMOUNT'; end if;
  v_before := private.delivery_json(d.id);

  -- Shop balance without this entry ("current − this entry's change", so it stays
  -- right even if the balance was changed since).
  select s.balance - (d.net_bill - d.cash_received - d.gpay_received - d.late_gpay) into v_prev
  from public.shops s where s.id = d.shop_id for update;

  -- Stock check ignores this entry's old items (they go back on the truck first).
  v_lines := private.check_lines(t.id, d.id, p_lines);
  v_bill  := private.lines_bill(v_lines);
  -- No overpaying: cash + GPay + late GPay ≤ total due.
  if p_cash + p_gpay + d.late_gpay > greatest(v_prev + v_bill, 0) then raise exception 'OVERPAID'; end if;
  v_txn := private.check_gpay_txn(p_gpay, p_gpay_txn, d.id);

  delete from public.delivery_items where delivery_id = d.id;
  perform private.insert_items(d.id, v_lines);

  update public.deliveries
     set cash_received = p_cash,
         gpay_received = p_gpay,
         gpay_txn_id   = v_txn,
         net_bill      = v_bill,
         prev_balance  = v_prev,
         new_balance   = v_prev + v_bill - p_cash - p_gpay - d.late_gpay,
         updated_at    = now()
   where id = d.id;                      -- delivered_at unchanged → same place in the list
  update public.shops set balance = v_prev + v_bill - p_cash - p_gpay - d.late_gpay where id = d.shop_id;

  if t.status = 'SENT' then perform private.refresh_settlement(t.id); end if;
  perform private.audit('edit_delivery', 'delivery', d.id, v_before, private.delivery_json(d.id));
end $$;


-- edit_payment (admin, until the trip is closed): payment only; items and bill stay.
-- Same as before, except: GPay at the shop set to 0 removes the transaction ID.
create or replace function public.edit_payment(
  p_delivery_id uuid,
  p_cash        integer,
  p_gpay        integer,
  p_late_gpay   integer
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t        public.trips;
  d        public.deliveries;
  v_prev   integer;
  v_before jsonb;
begin
  if not private.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  select * into d from public.deliveries where id = p_delivery_id;
  if not found then raise exception 'ENTRY_NOT_FOUND'; end if;
  t := private.lock_trip(d.trip_id);                       -- TRIP_LOCKED once SETTLED
  select * into d from public.deliveries where id = p_delivery_id;
  if not found then raise exception 'ENTRY_NOT_FOUND'; end if;

  if p_cash is null or p_cash < 0 or p_gpay is null or p_gpay < 0
     or p_late_gpay is null or p_late_gpay < 0 then
    raise exception 'BAD_AMOUNT';
  end if;
  v_before := private.delivery_json(d.id);

  -- Shop balance without this entry's payments.
  select s.balance - (d.net_bill - d.cash_received - d.gpay_received - d.late_gpay) into v_prev
  from public.shops s where s.id = d.shop_id for update;

  -- No overpaying: cash + GPay + late GPay ≤ old balance + bill.
  if p_cash + p_gpay + p_late_gpay > greatest(v_prev + d.net_bill, 0) then raise exception 'OVERPAID'; end if;

  update public.deliveries
     set cash_received = p_cash,
         gpay_received = p_gpay,
         gpay_txn_id   = case when p_gpay > 0 then d.gpay_txn_id end,
         late_gpay     = p_late_gpay,
         prev_balance  = v_prev,
         new_balance   = v_prev + d.net_bill - p_cash - p_gpay - p_late_gpay,
         updated_at    = now()
   where id = d.id;
  update public.shops set balance = v_prev + d.net_bill - p_cash - p_gpay - p_late_gpay where id = d.shop_id;

  -- A cash change moves expected cash; GPay never does.
  if t.status = 'SENT' then perform private.refresh_settlement(t.id); end if;
  perform private.audit('edit_payment', 'delivery', d.id, v_before, private.delivery_json(d.id));
end $$;


revoke all on function
  public.save_delivery(uuid, uuid, integer, integer, jsonb, text),
  public.edit_delivery(uuid, integer, integer, jsonb, text)
from public, anon;
grant execute on function
  public.save_delivery(uuid, uuid, integer, integer, jsonb, text),
  public.edit_delivery(uuid, integer, integer, jsonb, text)
to authenticated;
