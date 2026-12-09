-- =====================================================================
-- Bakery trucks · edit_trip_load  (admin: "✎ Edit load / opening cash")
--
-- Fixes a typing mistake made in Create Trip after the truck has left:
-- the loaded quantity of each item and the opening cash.
-- Not for top-ups: admin sets the correct TOTAL per item, and the report shows
-- one Loaded number. The before/after values go to the audit log.
--
-- Rules:
--   • admin only, while the trip is ON_ROUTE or SENT (locked once SETTLED)
--   • new loaded qty ≥ Σ given at shops for that item, otherwise "left on truck"
--     would go negative → LOAD_BELOW_GIVEN (fix the shop entry first)
--   • qty 0 (or item left out) removes the item from the load: only possible
--     when none of it was given. Expired take-backs don't count (they are waste).
--   • at least one item must stay loaded
--   • items already loaded keep their trip price (price snapshot);
--     a newly added item gets today's price and must be active
--   • SENT: expected cash and the difference are recomputed (opening cash is
--     part of expected cash); counted cash and expenses stay as the salesman sent them
-- p_items: [{"product_id": "…", "qty": 50}, …]
-- =====================================================================

-- Opening cash + load of a trip, for the audit log.
create function private.trip_load_json(p_trip_id uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
           'opening_cash', t.opening_cash,
           'load', coalesce((
             select jsonb_agg(jsonb_build_object('product_id', tl.product_id, 'taken_qty', tl.taken_qty,
                                                 'price_snapshot', tl.price_snapshot) order by tl.product_id)
             from public.trip_load tl where tl.trip_id = t.id), '[]'::jsonb))
  from public.trips t
  where t.id = p_trip_id
$$;


create function public.edit_trip_load(
  p_trip_id      uuid,
  p_opening_cash integer,
  p_items        jsonb
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t        public.trips;
  v_before jsonb;
  v_bad    uuid;
  v_want   integer;
  v_got    integer;
begin
  if not private.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  -- Locks the trip: a salesman saving a shop at the same moment waits, so the
  -- "given" numbers below can't change under us. Raises TRIP_LOCKED when SETTLED.
  t := private.lock_trip(p_trip_id);

  if p_opening_cash is null or p_opening_cash < 0 then raise exception 'BAD_AMOUNT'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'BAD_INPUT'; end if;
  if (select count(*) from jsonb_array_elements(p_items))
     <> (select count(distinct x ->> 'product_id') from jsonb_array_elements(p_items) x) then
    raise exception 'BAD_INPUT';   -- the same item twice
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) x where coalesce((x ->> 'qty')::int, 0) < 0) then
    raise exception 'NEGATIVE_QTY';
  end if;
  if not exists (select 1 from jsonb_array_elements(p_items) x where (x ->> 'qty')::int > 0) then
    raise exception 'NEED_ITEM';
  end if;

  v_before := private.trip_load_json(t.id);

  -- Loaded can't be less than what the salesman already gave at shops (item left out = 0).
  select g.product_id into v_bad
  from (
    select di.product_id, sum(di.given_qty) as given
    from public.delivery_items di
    join public.deliveries d on d.id = di.delivery_id
    where d.trip_id = t.id
    group by di.product_id
  ) g
  where g.given > coalesce((
    select (x ->> 'qty')::int from jsonb_array_elements(p_items) x
    where (x ->> 'product_id')::uuid = g.product_id), 0)
  limit 1;
  if found then raise exception 'LOAD_BELOW_GIVEN' using detail = v_bad::text; end if;

  -- Removed items (qty 0 or left out). None of them were given (checked above).
  delete from public.trip_load tl
  where tl.trip_id = t.id
    and not exists (select 1 from jsonb_array_elements(p_items) x
                    where (x ->> 'product_id')::uuid = tl.product_id and (x ->> 'qty')::int > 0);

  -- Items already on the load: new qty, same trip price.
  update public.trip_load tl
     set taken_qty = (x ->> 'qty')::int
    from jsonb_array_elements(p_items) x
   where tl.trip_id = t.id
     and tl.product_id = (x ->> 'product_id')::uuid
     and (x ->> 'qty')::int > 0;

  -- Newly added items: today's price, like create_trip.
  select count(*) into v_want
  from jsonb_array_elements(p_items) x
  where (x ->> 'qty')::int > 0
    and not exists (select 1 from public.trip_load tl
                    where tl.trip_id = t.id and tl.product_id = (x ->> 'product_id')::uuid);

  insert into public.trip_load (trip_id, product_id, taken_qty, price_snapshot)
  select t.id, p.id, (x ->> 'qty')::int, p.price
  from jsonb_array_elements(p_items) x
  join public.products p on p.id = (x ->> 'product_id')::uuid and p.active
  where (x ->> 'qty')::int > 0
    and not exists (select 1 from public.trip_load tl where tl.trip_id = t.id and tl.product_id = p.id);

  get diagnostics v_got = row_count;
  if v_got <> v_want then raise exception 'ITEM_INACTIVE'; end if;   -- unknown or switched-off item

  -- Always written (even when unchanged), so Realtime on trips refreshes open screens.
  update public.trips set opening_cash = p_opening_cash where id = t.id;

  -- expected = opening cash + Σ cash received
  if t.status = 'SENT' then perform private.refresh_settlement(t.id); end if;

  perform private.audit('edit_trip_load', 'trip', t.id, v_before, private.trip_load_json(t.id));
end $$;


revoke all on function private.trip_load_json(uuid) from public;
revoke all on function public.edit_trip_load(uuid, integer, jsonb) from public, anon;
grant execute on function public.edit_trip_load(uuid, integer, jsonb) to authenticated;
