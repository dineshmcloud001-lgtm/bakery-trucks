-- =====================================================================
-- Bakery trucks · 3/3 · RPC functions
--
-- The ONLY way trips, deliveries and settlements are written.
-- Each function:
--   • runs as one transaction (all or nothing),
--   • checks again who is calling (the proxy and Server Actions are not enough),
--   • recomputes every number from the database with the same rules as lib/calc.ts
--     (the client never sends prices, bills, balances or expected cash),
--   • raises a short error code (e.g. NOT_ENOUGH_STOCK) that the app maps to a
--     Tamil / English message in lib/i18n.
--
-- Public (callable from the app):
--   create_trip, save_delivery, edit_delivery, cancel_delivery,
--   send_settlement, close_trip, add_shop, save_route
-- =====================================================================


-- =====================================================================
-- Private helpers
-- =====================================================================

-- Lock the trip row and check the caller may change it.
-- Locking (FOR UPDATE) makes two saves on the same truck run one after the
-- other, so they can't both pass the stock check.
--   salesman → only their own trip, today, while ON_ROUTE
--   admin    → ON_ROUTE or SENT (changes after SENT are audit-logged)
--   SETTLED  → locked for everyone
create function private.lock_trip(p_trip_id uuid) returns public.trips
language plpgsql set search_path = ''
as $$
declare
  t public.trips;
begin
  select * into t from public.trips where id = p_trip_id for update;
  if not found then
    raise exception 'TRIP_NOT_FOUND';
  end if;

  if private.is_admin() then
    if t.status = 'SETTLED' then raise exception 'TRIP_LOCKED'; end if;
  elsif t.id = private.my_trip_id() then
    if t.status <> 'ON_ROUTE' then raise exception 'TRIP_LOCKED'; end if;
  else
    raise exception 'NOT_ALLOWED';
  end if;

  return t;
end $$;


-- Check a shop entry's item lines and attach the price snapshot.
-- Same rules as buildDelivery() in lib/calc.ts:
--   • lines with give = 0 and back = 0 are ignored; at least one must remain
--   • no negative numbers
--   • give ≤ left on truck, where left = loaded − Σ given
--     (expired items taken back are waste and never add stock back)
--   • price: loaded items use trip_load.price_snapshot.
--     An item NOT loaded today can only be taken back (expired), never given. Its price is
--     the one already on this entry when editing, otherwise the item's price today.
-- p_skip_delivery = the entry being edited, so its old items don't count as given.
-- Input : [{"product_id": "…", "give": 8, "back": 1}, …]
-- Output: [{"product_id": "…", "give": 8, "back": 1, "price": 33}, …]
create function private.check_lines(p_trip_id uuid, p_skip_delivery uuid, p_lines jsonb)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  l       record;
  v_price integer;
  v_left  integer;
  v_out   jsonb := '[]';
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'BAD_INPUT';
  end if;

  for l in
    select (x ->> 'product_id')::uuid       as product_id,
           coalesce((x ->> 'give')::int, 0) as give,
           coalesce((x ->> 'back')::int, 0) as back
    from jsonb_array_elements(p_lines) as x
  loop
    if l.give < 0 or l.back < 0 then
      raise exception 'NEGATIVE_QTY';
    end if;
    continue when l.give = 0 and l.back = 0;

    select tl.price_snapshot,
           tl.taken_qty - coalesce((
             select sum(di.given_qty)
             from public.delivery_items di
             join public.deliveries d on d.id = di.delivery_id
             where d.trip_id = p_trip_id
               and di.product_id = l.product_id
               and d.id is distinct from p_skip_delivery
           ), 0)
      into v_price, v_left
    from public.trip_load tl
    where tl.trip_id = p_trip_id and tl.product_id = l.product_id;

    if found then
      if l.give > v_left then
        raise exception 'NOT_ENOUGH_STOCK' using detail = l.product_id::text;
      end if;
    else
      -- Not on the truck today: left = 0, so nothing can be given; expired take-back is fine.
      if l.give > 0 then
        raise exception 'NOT_ENOUGH_STOCK' using detail = l.product_id::text;
      end if;
      select coalesce((select di.price_snapshot
                       from public.delivery_items di
                       where di.delivery_id = p_skip_delivery and di.product_id = l.product_id),
                      p.price)
        into v_price
      from public.products p
      where p.id = l.product_id;
      if not found then
        raise exception 'ITEM_NOT_FOUND';
      end if;
    end if;

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'product_id', l.product_id, 'give', l.give, 'back', l.back, 'price', v_price));
  end loop;

  if jsonb_array_length(v_out) = 0 then
    raise exception 'NEED_ITEM';
  end if;
  return v_out;
end $$;


-- bill = Σ (give − back) × price   (lib/calc.ts shopBill; may be negative)
create function private.lines_bill(p_lines jsonb) returns integer
language sql immutable set search_path = ''
as $$
  select coalesce(sum(((x ->> 'give')::int - (x ->> 'back')::int) * (x ->> 'price')::int), 0)::int
  from jsonb_array_elements(p_lines) as x
$$;


create function private.insert_items(p_delivery_id uuid, p_lines jsonb) returns void
language sql set search_path = ''
as $$
  insert into public.delivery_items (delivery_id, product_id, given_qty, return_qty, price_snapshot)
  select p_delivery_id, (x ->> 'product_id')::uuid, (x ->> 'give')::int, (x ->> 'back')::int, (x ->> 'price')::int
  from jsonb_array_elements(p_lines) as x
$$;


-- cash = Σ received where mode = CASH   (lib/calc.ts cashCollected)
create function private.cash_collected(p_trip_id uuid) returns integer
language sql stable set search_path = ''
as $$
  select coalesce(sum(d.amount_received), 0)::int
  from public.deliveries d
  where d.trip_id = p_trip_id and d.payment_mode = 'CASH'
$$;


-- Admin changed a shop entry after the salesman sent the day: recompute expected cash
-- and the difference. Counted cash and expenses stay as the salesman entered them.
create function private.refresh_settlement(p_trip_id uuid) returns void
language sql set search_path = ''
as $$
  update public.settlements s
     set expected_cash = t.opening_cash + private.cash_collected(t.id),
         difference    = s.counted_cash + s.expenses_total
                         - (t.opening_cash + private.cash_collected(t.id))
    from public.trips t
   where t.id = p_trip_id and s.trip_id = t.id
$$;


-- A delivery with its items, for the audit log.
create function private.delivery_json(p_delivery_id uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select to_jsonb(d) || jsonb_build_object('items', coalesce((
           select jsonb_agg(to_jsonb(di) order by di.product_id)
           from public.delivery_items di where di.delivery_id = d.id), '[]'::jsonb))
  from public.deliveries d
  where d.id = p_delivery_id
$$;


create function private.audit(p_action text, p_entity text, p_entity_id uuid, p_before jsonb, p_after jsonb)
returns void
language sql set search_path = ''
as $$
  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values ((select auth.uid()), p_action, p_entity, p_entity_id, p_before, p_after)
$$;


-- =====================================================================
-- create_trip  (admin)
-- truck → route → driver → salesman → opening cash → items. Date = today in India.
-- p_items: [{"product_id": "…", "qty": 40}, …]   (qty 0 lines are ignored)
-- =====================================================================
create function public.create_trip(
  p_truck_id     uuid,
  p_route_id     uuid,
  p_driver_id    uuid,
  p_salesman_id  uuid,
  p_opening_cash integer,
  p_items        jsonb
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := private.today_ist();
  v_trip  uuid;
  v_want  integer;
  v_got   integer;
begin
  if not private.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  if p_opening_cash is null or p_opening_cash < 0 then raise exception 'BAD_AMOUNT'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'BAD_INPUT'; end if;

  -- Everything chosen must exist and be active.
  if not exists (select 1 from public.trucks   where id = p_truck_id    and active) then raise exception 'TRUCK_INACTIVE';    end if;
  if not exists (select 1 from public.routes   where id = p_route_id    and active) then raise exception 'ROUTE_INACTIVE';    end if;
  if not exists (select 1 from public.drivers  where id = p_driver_id   and active) then raise exception 'DRIVER_INACTIVE';   end if;
  if not exists (select 1 from public.salesmen where id = p_salesman_id and active) then raise exception 'SALESMAN_INACTIVE'; end if;

  -- One trip per truck / route / salesman / driver per day (the unique constraints back this up).
  if exists (select 1 from public.trips where trip_date = v_today and truck_id    = p_truck_id)    then raise exception 'TRUCK_HAS_TRIP';    end if;
  if exists (select 1 from public.trips where trip_date = v_today and route_id    = p_route_id)    then raise exception 'ROUTE_HAS_TRIP';    end if;
  if exists (select 1 from public.trips where trip_date = v_today and salesman_id = p_salesman_id) then raise exception 'SALESMAN_HAS_TRIP'; end if;
  if exists (select 1 from public.trips where trip_date = v_today and driver_id   = p_driver_id)   then raise exception 'DRIVER_HAS_TRIP';   end if;

  if exists (select 1 from jsonb_array_elements(p_items) x where (x ->> 'qty')::int < 0) then
    raise exception 'NEGATIVE_QTY';
  end if;
  select count(*) into v_want from jsonb_array_elements(p_items) x where (x ->> 'qty')::int > 0;
  if v_want = 0 then raise exception 'NEED_ITEM'; end if;   -- "Enter at least one item."

  insert into public.trips (trip_date, truck_id, route_id, driver_id, salesman_id, opening_cash, created_by)
  values (v_today, p_truck_id, p_route_id, p_driver_id, p_salesman_id, p_opening_cash, auth.uid())
  returning id into v_trip;

  -- Price snapshot = today's item price. Later price changes don't touch this trip.
  insert into public.trip_load (trip_id, product_id, taken_qty, price_snapshot)
  select v_trip, p.id, (x ->> 'qty')::int, p.price
  from jsonb_array_elements(p_items) x
  join public.products p on p.id = (x ->> 'product_id')::uuid and p.active
  where (x ->> 'qty')::int > 0;

  get diagnostics v_got = row_count;
  if v_got <> v_want then raise exception 'ITEM_INACTIVE'; end if;   -- unknown or switched-off item

  return v_trip;
end $$;


-- =====================================================================
-- save_delivery  (salesman on their trip; admin until the trip is closed)
-- Writes the shop entry, its items and the shop's new balance together.
-- p_lines: [{"product_id": "…", "give": 8, "back": 1}, …]
-- =====================================================================
create function public.save_delivery(
  p_trip_id  uuid,
  p_shop_id  uuid,
  p_mode     public.payment_mode,
  p_received integer,
  p_lines    jsonb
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
  if p_mode is null then raise exception 'BAD_MODE'; end if;
  if p_received is null or p_received < 0 then raise exception 'BAD_AMOUNT'; end if;

  select * into v_shop from public.shops where id = p_shop_id for update;
  if not found or not v_shop.active then raise exception 'SHOP_NOT_FOUND'; end if;
  if v_shop.route_id is distinct from t.route_id then raise exception 'SHOP_NOT_ON_ROUTE'; end if;
  if exists (select 1 from public.deliveries where trip_id = t.id and shop_id = p_shop_id) then
    raise exception 'SHOP_ALREADY_DONE';   -- use edit_delivery instead
  end if;

  v_lines := private.check_lines(t.id, null, p_lines);
  v_bill  := private.lines_bill(v_lines);

  -- No overpaying: received ≤ total due (old balance + today's bill). Paying more than
  -- today's bill clears old dues. If the total due is 0 or less, nothing can be received.
  if p_received > greatest(v_shop.balance + v_bill, 0) then raise exception 'OVERPAID'; end if;

  -- newBalance = prevBalance + bill − received
  insert into public.deliveries
    (trip_id, shop_id, payment_mode, amount_received, net_bill, prev_balance, new_balance, created_by)
  values
    (t.id, p_shop_id, p_mode, p_received, v_bill, v_shop.balance, v_shop.balance + v_bill - p_received, auth.uid())
  returning id into v_id;

  perform private.insert_items(v_id, v_lines);
  update public.shops set balance = v_shop.balance + v_bill - p_received where id = p_shop_id;

  if t.status = 'SENT' then   -- only the admin gets here
    perform private.refresh_settlement(t.id);
    perform private.audit('save_delivery', 'delivery', v_id, null, private.delivery_json(v_id));
  end if;

  return v_id;
end $$;


-- =====================================================================
-- edit_delivery  (salesman on their trip; admin until the trip is closed)
-- Takes the old entry back out (shop balance and truck stock return), then
-- saves the new numbers into the same row, so it keeps its place in the list.
-- =====================================================================
create function public.edit_delivery(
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

  -- Shop balance without this entry. Done as "current − this entry's change" rather than
  -- "= prev_balance", so it stays right even if the balance was changed since.
  -- (When nothing else changed, this is exactly prev_balance.)
  select s.balance - (d.net_bill - d.amount_received) into v_prev
  from public.shops s where s.id = d.shop_id for update;

  -- Stock check ignores this entry's old items (they go back on the truck first).
  v_lines := private.check_lines(t.id, d.id, p_lines);
  v_bill  := private.lines_bill(v_lines);
  if p_received > greatest(v_prev + v_bill, 0) then raise exception 'OVERPAID'; end if;   -- no overpaying

  delete from public.delivery_items where delivery_id = d.id;
  perform private.insert_items(d.id, v_lines);

  update public.deliveries
     set payment_mode    = p_mode,
         amount_received = p_received,
         net_bill        = v_bill,
         prev_balance    = v_prev,
         new_balance     = v_prev + v_bill - p_received,
         updated_at      = now()
   where id = d.id;                      -- delivered_at unchanged → same place in the list
  update public.shops set balance = v_prev + v_bill - p_received where id = d.shop_id;

  if t.status = 'SENT' then perform private.refresh_settlement(t.id); end if;
  perform private.audit('edit_delivery', 'delivery', d.id, v_before, private.delivery_json(d.id));
end $$;


-- =====================================================================
-- cancel_delivery  (salesman on their trip; admin until the trip is closed)
-- "Cancel this shop entry": shop balance goes back, items go back on the truck,
-- the shop shows as not visited again. Kept in the audit log.
-- =====================================================================
create function public.cancel_delivery(p_delivery_id uuid) returns void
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

  v_before := private.delivery_json(d.id);

  -- Undo this entry's change to the shop balance.
  update public.shops
     set balance = balance - (d.net_bill - d.amount_received)
   where id = d.shop_id;

  delete from public.deliveries where id = d.id;   -- items go with it (on delete cascade)

  if t.status = 'SENT' then perform private.refresh_settlement(t.id); end if;
  perform private.audit('cancel_delivery', 'delivery', d.id, v_before, null);
end $$;


-- =====================================================================
-- send_settlement  (salesman: end of day, step 4 "Send to admin")
-- Everything is recomputed here from the database:
--   expected   = opening cash + Σ cash received        (calc.expectedCash)
--   counted    = Σ note × count + coins                 (calc.countedCash)
--   difference = counted + expenses − expected         (calc.cashDifference)
-- p_denominations: {"500": 2, "200": 1, …}
-- p_expenses     : [{"amount": 300, "tag": "DIESEL"}, …]   (amount 0 lines are skipped)
-- Status ON_ROUTE → SENT. Returns the difference (0 tally · < 0 short · > 0 extra).
-- =====================================================================
create function public.send_settlement(
  p_trip_id       uuid,
  p_denominations jsonb,
  p_coins         integer,
  p_expenses      jsonb
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  t            public.trips;
  v_counted    integer;
  v_expenses   integer;
  v_expected   integer;
  v_settlement uuid;
begin
  t := private.lock_trip(p_trip_id);
  if t.status <> 'ON_ROUTE' then raise exception 'TRIP_LOCKED'; end if;   -- only once, only from ON_ROUTE

  p_denominations := coalesce(p_denominations, '{}'::jsonb);
  p_expenses      := coalesce(p_expenses, '[]'::jsonb);
  if jsonb_typeof(p_denominations) <> 'object' or jsonb_typeof(p_expenses) <> 'array' then
    raise exception 'BAD_INPUT';
  end if;
  if p_coins is null or p_coins < 0 then raise exception 'BAD_AMOUNT'; end if;

  -- Notes: only ₹500 ₹200 ₹100 ₹50 ₹20 ₹10 (lib/calc.ts DENOMINATIONS), counts ≥ 0.
  if exists (
    select 1 from jsonb_each_text(p_denominations) e
    where e.key not in ('500', '200', '100', '50', '20', '10') or e.value::int < 0
  ) then
    raise exception 'BAD_DENOMINATIONS';
  end if;

  -- Expenses: amount ≥ 0; every real expense needs a reason (Diesel / Food / Toll / Other).
  if exists (select 1 from jsonb_array_elements(p_expenses) x where (x ->> 'amount')::int < 0) then
    raise exception 'BAD_AMOUNT';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_expenses) x
    where (x ->> 'amount')::int > 0 and coalesce(x ->> 'tag', '') = ''
  ) then
    raise exception 'NEED_EXPENSE_TAG';
  end if;

  select coalesce(sum(e.key::int * e.value::int), 0)::int + p_coins
    into v_counted
  from jsonb_each_text(p_denominations) e;

  select coalesce(sum((x ->> 'amount')::int), 0)::int
    into v_expenses
  from jsonb_array_elements(p_expenses) x;

  v_expected := t.opening_cash + private.cash_collected(t.id);

  insert into public.settlements
    (trip_id, denominations, coins, counted_cash, expected_cash, expenses_total, difference, submitted_by)
  values
    (t.id, p_denominations, p_coins, v_counted, v_expected, v_expenses,
     v_counted + v_expenses - v_expected, auth.uid())
  returning id into v_settlement;

  insert into public.settlement_expenses (settlement_id, amount, tag)
  select v_settlement, (x ->> 'amount')::int, (x ->> 'tag')::public.expense_tag
  from jsonb_array_elements(p_expenses) x
  where (x ->> 'amount')::int > 0;

  update public.trips set status = 'SENT', sent_at = now() where id = t.id;

  return v_counted + v_expenses - v_expected;
end $$;


-- =====================================================================
-- close_trip  (admin: "Cash received – close trip")
-- SENT → SETTLED. Forward only, one step (calc.canMoveTo). Locked for everyone after this.
-- =====================================================================
create function public.close_trip(p_trip_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.trips;
begin
  if not private.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  t := private.lock_trip(p_trip_id);                       -- raises TRIP_LOCKED if already SETTLED
  if t.status <> 'SENT' then raise exception 'TRIP_NOT_SENT'; end if;

  update public.trips
     set status = 'SETTLED', settled_at = now(), settled_by = auth.uid()
   where id = t.id;

  perform private.audit('close_trip', 'trip', t.id,
                        jsonb_build_object('status', 'SENT'), jsonb_build_object('status', 'SETTLED'));
end $$;


-- =====================================================================
-- add_shop  (salesman on the road: "+ Add new shop")
-- Name and area required. The shop joins this trip's route and is flagged New
-- for the admin to review. Returns the new shop id (the app opens it next).
-- =====================================================================
create function public.add_shop(
  p_trip_id  uuid,
  p_name     text,
  p_area     text,
  p_owner    text    default null,
  p_phone    text    default null,
  p_landmark text    default null,
  p_balance  integer default 0          -- old balance the shop already owes
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  t    public.trips;
  v_id uuid;
begin
  t := private.lock_trip(p_trip_id);
  if btrim(coalesce(p_name, '')) = '' then raise exception 'NEED_SHOP_NAME'; end if;
  if btrim(coalesce(p_area, '')) = '' then raise exception 'NEED_AREA'; end if;
  if coalesce(p_balance, 0) < 0 then raise exception 'BAD_AMOUNT'; end if;

  insert into public.shops (name, area, route_id, owner, phone, landmark, balance, is_new, created_by)
  values (btrim(p_name), btrim(p_area), t.route_id,
          nullif(btrim(p_owner), ''), nullif(btrim(p_phone), ''), nullif(btrim(p_landmark), ''),
          coalesce(p_balance, 0), true, auth.uid())
  returning id into v_id;

  return v_id;
end $$;


-- =====================================================================
-- save_route  (admin: Manage → Routes, name + "Shops on this route" ticks)
-- One step, so a half-saved route can't happen. A shop is on one route only:
-- ticking it here moves it from its old route; unticking leaves it with no route.
-- p_route_id null = new route. Returns the route id.
-- =====================================================================
create function public.save_route(p_route_id uuid, p_name text, p_shop_ids uuid[]) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid := p_route_id;
begin
  if not private.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  if btrim(coalesce(p_name, '')) = '' then raise exception 'NEED_NAME'; end if;
  p_shop_ids := coalesce(p_shop_ids, '{}');

  if v_id is null then
    insert into public.routes (name) values (btrim(p_name)) returning id into v_id;
  else
    update public.routes set name = btrim(p_name) where id = v_id;
    if not found then raise exception 'ROUTE_NOT_FOUND'; end if;
  end if;

  update public.shops set route_id = null where route_id = v_id and not (id = any (p_shop_ids));
  update public.shops set route_id = v_id where id = any (p_shop_ids);

  return v_id;
end $$;


-- =====================================================================
-- Who may call what
-- =====================================================================
-- Private helpers: nobody calls them directly (RLS helpers were granted in migration 2).
revoke all on function
  private.lock_trip(uuid), private.check_lines(uuid, uuid, jsonb), private.lines_bill(jsonb),
  private.insert_items(uuid, jsonb), private.cash_collected(uuid), private.refresh_settlement(uuid),
  private.delivery_json(uuid), private.audit(text, text, uuid, jsonb, jsonb)
from public;

-- Public RPCs: logged-in users only. Each one checks the role itself.
revoke all on function
  public.create_trip(uuid, uuid, uuid, uuid, integer, jsonb),
  public.save_delivery(uuid, uuid, public.payment_mode, integer, jsonb),
  public.edit_delivery(uuid, public.payment_mode, integer, jsonb),
  public.cancel_delivery(uuid),
  public.send_settlement(uuid, jsonb, integer, jsonb),
  public.close_trip(uuid),
  public.add_shop(uuid, text, text, text, text, text, integer),
  public.save_route(uuid, text, uuid[])
from public, anon;

grant execute on function
  public.create_trip(uuid, uuid, uuid, uuid, integer, jsonb),
  public.save_delivery(uuid, uuid, public.payment_mode, integer, jsonb),
  public.edit_delivery(uuid, public.payment_mode, integer, jsonb),
  public.cancel_delivery(uuid),
  public.send_settlement(uuid, jsonb, integer, jsonb),
  public.close_trip(uuid),
  public.add_shop(uuid, text, text, text, text, text, integer),
  public.save_route(uuid, text, uuid[])
to authenticated;
