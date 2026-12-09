-- =====================================================================
-- Bakery trucks · An open trip must be closed before a new one (9 Dec)
-- -- =====================================================================
-- Bakery trucks · An open trip must be closed before a new one (9 Dec)
--
-- A trip is OPEN while its status is not SETTLED (On Road or Back).
-- Owner decisions: update trips set trip_date = trip_date - 1 where id = '…';
--   • No new trip for a TRUCK or a SALESMAN that still has an open trip (any date).
--     (The driver is not checked.)
--   • An open trip does not disappear at midnight: the salesman keeps it, with its
--     date, until they send End of day; admin then closes it as usual.
-- Because of the first rule a salesman has at most one open trip.
-- =====================================================================

-- The salesman's trip: their open trip (any date), otherwise today's trip (India date),
-- which may be Closed (shown read-only). RLS, lock_trip, send_settlement and add_shop
-- all use this, so the old trip keeps working after midnight until it is sent.
create or replace function private.my_trip_id() returns uuid
language sql stable security definer set search_path = ''
as $$
  select t.id from public.trips t
  where t.salesman_id = private.my_salesman_id()
    and (t.status <> 'SETTLED' or t.trip_date = private.today_ist())
  order by (t.status <> 'SETTLED') desc, t.trip_date desc
  limit 1
$$;

create index trips_open_idx on public.trips (truck_id, salesman_id) where status <> 'SETTLED';


-- =====================================================================
-- create_trip  (admin)
-- truck → route → driver → salesman → opening cash → items. Date = today in India.
-- p_items: [{"product_id": "…", "qty": 40}, …]   (qty 0 lines are ignored)
-- Same as before, plus: the truck and the salesman must have no open trip.
-- =====================================================================
create or replace function public.create_trip(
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

  -- The last trip must be closed first (any date): the truck's, and the salesman's
  -- (the salesman still owes that day's cash count).
  if exists (select 1 from public.trips where truck_id    = p_truck_id    and status <> 'SETTLED') then raise exception 'TRUCK_TRIP_OPEN';    end if;
  if exists (select 1 from public.trips where salesman_id = p_salesman_id and status <> 'SETTLED') then raise exception 'SALESMAN_TRIP_OPEN'; end if;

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

-- A trip is OPEN while its status is not SETTLED (On Road or Back).
-- Owner decisions:
--   • No new trip for a TRUCK or a SALESMAN that still has an open trip (any date).
--     (The driver is not checked.)
--   • An open trip does not disappear at midnight: the salesman keeps it, with its
--     date, until they send End of day; admin then closes it as usual.
-- Because of the first rule a salesman has at most one open trip.
-- =====================================================================

-- The salesman's trip: their open trip (any date), otherwise today's trip (India date),
-- which may be Closed (shown read-only). RLS, lock_trip, send_settlement and add_shop
-- all use this, so the old trip keeps working after midnight until it is sent.
create or replace function private.my_trip_id() returns uuid
language sql stable security definer set search_path = ''
as $$
  select t.id from public.trips t
  where t.salesman_id = private.my_salesman_id()
    and (t.status <> 'SETTLED' or t.trip_date = private.today_ist())
  order by (t.status <> 'SETTLED') desc, t.trip_date desc
  limit 1
$$;

create index trips_open_idx on public.trips (truck_id, salesman_id) where status <> 'SETTLED';


-- =====================================================================
-- create_trip  (admin)
-- truck → route → driver → salesman → opening cash → items. Date = today in India.
-- p_items: [{"product_id": "…", "qty": 40}, …]   (qty 0 lines are ignored)
-- Same as before, plus: the truck and the salesman must have no open trip.
-- =====================================================================
create or replace function public.create_trip(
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

  -- The last trip must be closed first (any date): the truck's, and the salesman's
  -- (the salesman still owes that day's cash count).
  if exists (select 1 from public.trips where truck_id    = p_truck_id    and status <> 'SETTLED') then raise exception 'TRUCK_TRIP_OPEN';    end if;
  if exists (select 1 from public.trips where salesman_id = p_salesman_id and status <> 'SETTLED') then raise exception 'SALESMAN_TRIP_OPEN'; end if;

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
