-- =====================================================================
-- Bakery trucks · Split payment at the shop (9 Dec)
--
-- Owner decision (replaces "Cash or GPay only, no split"): at a shop the salesman
-- enters BOTH amounts, 💵 cash and 📱 GPay. Admin can still add "GPay received later".
--   paid        = cash + gpay + lateGpay
--   newBalance  = prevBalance + bill − cash − gpay − lateGpay
--   no overpay  : cash + gpay + lateGpay ≤ max(prevBalance + bill, 0)
--   trip cash   = Σ cash          (→ expected cash)
--   trip GPay   = Σ gpay + Σ lateGpay
--
-- deliveries: amount_received → cash_received, new gpay_received, payment_mode dropped.
-- Old entries convert as they were: a GPAY entry's amount moves to gpay_received.
-- save_delivery / edit_delivery / edit_payment take (cash, gpay) instead of (mode, amount).
-- =====================================================================

alter table public.deliveries rename column amount_received to cash_received;
alter table public.deliveries rename constraint deliveries_amount_received_check to deliveries_cash_received_check;
alter table public.deliveries
  add column gpay_received integer not null default 0 check (gpay_received >= 0);

alter table public.deliveries drop constraint deliveries_balance_check;
update public.deliveries
   set gpay_received = cash_received, cash_received = 0
 where payment_mode = 'GPAY';
alter table public.deliveries drop column payment_mode;
-- newBalance = prevBalance + bill − cash − gpay − lateGpay   (lib/calc.ts newShopBalance)
alter table public.deliveries
  add constraint deliveries_balance_check
  check (new_balance = prev_balance + net_bill - cash_received - gpay_received - late_gpay);


-- cash = Σ cash received at shops   (lib/calc.ts cashCollected). GPay never reaches the bag.
create or replace function private.cash_collected(p_trip_id uuid) returns integer
language sql stable set search_path = ''
as $$
  select coalesce(sum(d.cash_received), 0)::int
  from public.deliveries d
  where d.trip_id = p_trip_id
$$;


-- Old signatures (mode + one amount) go away.
drop function public.save_delivery(uuid, uuid, public.payment_mode, integer, jsonb);
drop function public.edit_delivery(uuid, public.payment_mode, integer, jsonb);
drop function public.edit_payment(uuid, public.payment_mode, integer, integer);


-- =====================================================================
-- save_delivery  (salesman on their trip; admin until the trip is closed)
-- Writes the shop entry, its items and the shop's new balance together.
-- p_lines: [{"product_id": "…", "give": 8, "back": 1}, …]
-- =====================================================================
create function public.save_delivery(
  p_trip_id uuid,
  p_shop_id uuid,
  p_cash    integer,
  p_gpay    integer,
  p_lines   jsonb
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  t       public.trips;
  v_shop  public.shops;
  v_lines jsonb;
  v_bill  integer;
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

  insert into public.deliveries
    (trip_id, shop_id, cash_received, gpay_received, net_bill, prev_balance, new_balance, created_by)
  values
    (t.id, p_shop_id, p_cash, p_gpay, v_bill, v_shop.balance, v_shop.balance + v_bill - p_cash - p_gpay, auth.uid())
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
  p_lines       jsonb
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t        public.trips;
  d        public.deliveries;
  v_prev   integer;
  v_lines  jsonb;
  v_bill   integer;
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

  delete from public.delivery_items where delivery_id = d.id;
  perform private.insert_items(d.id, v_lines);

  update public.deliveries
     set cash_received = p_cash,
         gpay_received = p_gpay,
         net_bill      = v_bill,
         prev_balance  = v_prev,
         new_balance   = v_prev + v_bill - p_cash - p_gpay - d.late_gpay,
         updated_at    = now()
   where id = d.id;                      -- delivered_at unchanged → same place in the list
  update public.shops set balance = v_prev + v_bill - p_cash - p_gpay - d.late_gpay where id = d.shop_id;

  if t.status = 'SENT' then perform private.refresh_settlement(t.id); end if;
  perform private.audit('edit_delivery', 'delivery', d.id, v_before, private.delivery_json(d.id));
end $$;


-- cancel_delivery: blocked while the entry has a late GPay (that money really arrived).
create or replace function public.cancel_delivery(p_delivery_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t        public.trips;
  d        public.deliveries;
  v_before jsonb;
begin
  select * into d from public.deliveries where id = p_delivery_id;
  if not found then raise exception 'ENTRY_NOT_FOUND'; end if;
  t := private.lock_trip(d.trip_id);
  select * into d from public.deliveries where id = p_delivery_id;
  if not found then raise exception 'ENTRY_NOT_FOUND'; end if;
  if d.late_gpay > 0 then raise exception 'HAS_LATE_GPAY'; end if;

  v_before := private.delivery_json(d.id);

  -- Undo this entry's change to the shop balance.
  update public.shops
     set balance = balance - (d.net_bill - d.cash_received - d.gpay_received)
   where id = d.shop_id;

  delete from public.deliveries where id = d.id;   -- items go with it (on delete cascade)

  if t.status = 'SENT' then perform private.refresh_settlement(t.id); end if;
  perform private.audit('cancel_delivery', 'delivery', d.id, v_before, null);
end $$;


-- edit_payment (admin, until the trip is closed): payment only; items and bill stay.
-- p_cash / p_gpay = paid at the shop; p_late_gpay = GPay that arrived after the visit.
create function public.edit_payment(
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
  public.save_delivery(uuid, uuid, integer, integer, jsonb),
  public.edit_delivery(uuid, integer, integer, jsonb),
  public.edit_payment(uuid, integer, integer, integer)
from public, anon;
grant execute on function
  public.save_delivery(uuid, uuid, integer, integer, jsonb),
  public.edit_delivery(uuid, integer, integer, jsonb),
  public.edit_payment(uuid, integer, integer, integer)
to authenticated;
