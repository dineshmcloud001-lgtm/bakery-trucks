-- =====================================================================
-- Bakery trucks · Late GPay + shop payments (9 Dec)
--
-- 1. "GPay received later" on a shop entry. The salesman records ₹0 ("will pay by
--    GPay later") and the bill goes on credit. When the GPay arrives before the trip
--    is closed, admin adds it to that entry (edit_payment). A shop can pay cash to the
--    salesman AND GPay later, so this is a second amount next to the entry's
--    one mode + amount.
--      newBalance = prevBalance + bill − received − lateGpay
--      trip GPay  = Σ received (GPAY) + Σ lateGpay
--    Cash and expected cash are NOT affected: GPay never reaches the salesman's bag.
--
-- 2. Shop payments: money a shop pays outside a trip entry, e.g. GPay after the
--    trip is closed. Kept as a history (record_shop_payment); the shop balance goes
--    down in the same transaction.
--
-- Both are admin only and audit-logged. No overpaying (same rule as a shop entry).
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Late GPay on a shop entry
-- ---------------------------------------------------------------------
alter table public.deliveries
  add column late_gpay integer not null default 0 check (late_gpay >= 0);

alter table public.deliveries drop constraint deliveries_check;
alter table public.deliveries
  add constraint deliveries_balance_check
  check (new_balance = prev_balance + net_bill - amount_received - late_gpay);


-- edit_delivery (salesman on their trip; admin until the trip is closed)
-- Same as before, but keeps the entry's late GPay (only admin changes it, via edit_payment).
create or replace function public.edit_delivery(
  p_delivery_id uuid,
  p_mode        public.payment_mode,
  p_received    integer,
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

  if p_mode is null then raise exception 'BAD_MODE'; end if;
  if p_received is null or p_received < 0 then raise exception 'BAD_AMOUNT'; end if;
  v_before := private.delivery_json(d.id);

  -- Shop balance without this entry ("current − this entry's change", so it stays
  -- right even if the balance was changed since).
  select s.balance - (d.net_bill - d.amount_received - d.late_gpay) into v_prev
  from public.shops s where s.id = d.shop_id for update;

  -- Stock check ignores this entry's old items (they go back on the truck first).
  v_lines := private.check_lines(t.id, d.id, p_lines);
  v_bill  := private.lines_bill(v_lines);
  -- No overpaying: received + late GPay ≤ total due.
  if p_received + d.late_gpay > greatest(v_prev + v_bill, 0) then raise exception 'OVERPAID'; end if;

  delete from public.delivery_items where delivery_id = d.id;
  perform private.insert_items(d.id, v_lines);

  update public.deliveries
     set payment_mode    = p_mode,
         amount_received = p_received,
         net_bill        = v_bill,
         prev_balance    = v_prev,
         new_balance     = v_prev + v_bill - p_received - d.late_gpay,
         updated_at      = now()
   where id = d.id;                      -- delivered_at unchanged → same place in the list
  update public.shops set balance = v_prev + v_bill - p_received - d.late_gpay where id = d.shop_id;

  if t.status = 'SENT' then perform private.refresh_settlement(t.id); end if;
  perform private.audit('edit_delivery', 'delivery', d.id, v_before, private.delivery_json(d.id));
end $$;


-- cancel_delivery: blocked when the entry has a late GPay. That money really arrived;
-- cancelling would silently put it back on the shop's balance. Admin removes it first.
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
     set balance = balance - (d.net_bill - d.amount_received)
   where id = d.shop_id;

  delete from public.deliveries where id = d.id;   -- items go with it (on delete cascade)

  if t.status = 'SENT' then perform private.refresh_settlement(t.id); end if;
  perform private.audit('cancel_delivery', 'delivery', d.id, v_before, null);
end $$;


-- edit_payment (admin, until the trip is closed): payment only. Items and bill stay
-- as the salesman entered them. p_late_gpay = GPay that arrived after the visit.
create function public.edit_payment(
  p_delivery_id uuid,
  p_mode        public.payment_mode,
  p_received    integer,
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

  if p_mode is null then raise exception 'BAD_MODE'; end if;
  if p_received is null or p_received < 0 or p_late_gpay is null or p_late_gpay < 0 then
    raise exception 'BAD_AMOUNT';
  end if;
  v_before := private.delivery_json(d.id);

  -- Shop balance without this entry's payments.
  select s.balance - (d.net_bill - d.amount_received - d.late_gpay) into v_prev
  from public.shops s where s.id = d.shop_id for update;

  -- No overpaying: received + late GPay ≤ old balance + bill.
  if p_received + p_late_gpay > greatest(v_prev + d.net_bill, 0) then raise exception 'OVERPAID'; end if;

  update public.deliveries
     set payment_mode    = p_mode,
         amount_received = p_received,
         late_gpay       = p_late_gpay,
         prev_balance    = v_prev,
         new_balance     = v_prev + d.net_bill - p_received - p_late_gpay,
         updated_at      = now()
   where id = d.id;
  update public.shops set balance = v_prev + d.net_bill - p_received - p_late_gpay where id = d.shop_id;

  -- A cash change moves expected cash; late GPay never does.
  if t.status = 'SENT' then perform private.refresh_settlement(t.id); end if;
  perform private.audit('edit_payment', 'delivery', d.id, v_before, private.delivery_json(d.id));
end $$;


-- ---------------------------------------------------------------------
-- 2. Shop payments (outside a trip entry)
-- ---------------------------------------------------------------------
create table public.shop_payments (
  id            uuid primary key default gen_random_uuid(),
  shop_id       uuid not null references public.shops (id),
  paid_on       date not null default private.today_ist(),   -- India date, never server UTC
  mode          public.payment_mode not null,
  amount        integer not null check (amount > 0),
  note          text,
  prev_balance  integer not null,
  new_balance   integer not null,
  created_by    uuid references auth.users (id),
  created_at    timestamptz not null default now(),
  check (new_balance = prev_balance - amount)
);
create index shop_payments_shop_idx on public.shop_payments (shop_id, paid_on desc);

-- Admin reads; writes only through record_shop_payment. Salesmen: nothing.
alter table public.shop_payments enable row level security;
revoke all on public.shop_payments from anon, authenticated;
grant select on public.shop_payments to authenticated;
create policy admin_all on public.shop_payments for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));


-- record_shop_payment (admin): the shop pays some of its balance. Returns the payment id.
create function public.record_shop_payment(
  p_shop_id uuid,
  p_mode    public.payment_mode,
  p_amount  integer,
  p_note    text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_shop public.shops;
  v_id   uuid;
begin
  if not private.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  if p_mode is null then raise exception 'BAD_MODE'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'BAD_AMOUNT'; end if;

  -- Lock the shop so a salesman's entry at the same moment can't race the balance.
  select * into v_shop from public.shops where id = p_shop_id for update;
  if not found then raise exception 'SHOP_NOT_FOUND'; end if;
  -- No overpaying: at most what the shop owes now.
  if p_amount > greatest(v_shop.balance, 0) then raise exception 'OVERPAID'; end if;

  insert into public.shop_payments (shop_id, mode, amount, note, prev_balance, new_balance, created_by)
  values (p_shop_id, p_mode, p_amount, nullif(btrim(p_note), ''), v_shop.balance, v_shop.balance - p_amount, auth.uid())
  returning id into v_id;

  update public.shops set balance = v_shop.balance - p_amount where id = p_shop_id;

  perform private.audit('shop_payment', 'shop', p_shop_id,
                        jsonb_build_object('balance', v_shop.balance),
                        jsonb_build_object('balance', v_shop.balance - p_amount, 'payment_id', v_id,
                                           'mode', p_mode, 'amount', p_amount));
  return v_id;
end $$;


revoke all on function
  public.edit_payment(uuid, public.payment_mode, integer, integer),
  public.record_shop_payment(uuid, public.payment_mode, integer, text)
from public, anon;
grant execute on function
  public.edit_payment(uuid, public.payment_mode, integer, integer),
  public.record_shop_payment(uuid, public.payment_mode, integer, text)
to authenticated;
