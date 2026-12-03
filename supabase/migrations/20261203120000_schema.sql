-- =====================================================================
-- Bakery trucks · 1/3 · tables, enums, indexes, helper functions
--
-- Rules that apply everywhere:
--   • Money is whole rupees (integer). Never numeric/float.
--   • A trip's date is the date in India (Asia/Kolkata), never the server's UTC date.
--   • Master data is never hard-deleted: switch `active` off instead.
--   • Trips, deliveries and settlements are written ONLY by the RPC functions
--     in migration 3 (one transaction each, same rules as lib/calc.ts).
-- =====================================================================

create extension if not exists pg_trgm with schema extensions;   -- fast ilike search on names (SPEC 0.5)

-- Helpers live in `private`, which the Supabase Data API does not expose.
create schema if not exists private;

-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------
create type public.user_role    as enum ('ADMIN', 'SALESMAN');
create type public.trip_status  as enum ('ON_ROUTE', 'SENT', 'SETTLED');   -- forward only, one step at a time
create type public.payment_mode as enum ('CASH', 'GPAY');                  -- no CREDIT: anything unpaid stays on the shop balance
create type public.expense_tag  as enum ('DIESEL', 'FOOD', 'TOLL', 'OTHER');

-- "Today" for trips = the date in India. Between 00:00 and 05:30 IST the
-- UTC date is still yesterday, so never use current_date on the server.
create function private.today_ist() returns date
language sql stable set search_path = ''
as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- ---------------------------------------------------------------------
-- Master data
-- ---------------------------------------------------------------------

-- "Items" in the UI.
create table public.products (
  id          uuid primary key default gen_random_uuid(),
  name_en     text    not null check (btrim(name_en) <> ''),
  name_ta     text    not null default '',
  price       integer not null check (price >= 0),   -- today's price; each trip keeps its own snapshot
  sort_order  integer not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create index products_name_trgm on public.products using gin (name_en extensions.gin_trgm_ops);

create table public.trucks (
  id          uuid primary key default gen_random_uuid(),
  number      text    not null check (btrim(number) <> ''),   -- vehicle number, e.g. "TN 09 AB 3453"
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
-- "TN 09 AB 3453" and "tn09ab3453" are the same truck.
create unique index trucks_number_uniq on public.trucks (upper(regexp_replace(number, '\s', '', 'g')));

-- Drivers don't log in; they are just a name on the trip.
create table public.drivers (
  id          uuid primary key default gen_random_uuid(),
  name        text    not null check (btrim(name) <> ''),
  phone       text,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.salesmen (
  id          uuid primary key default gen_random_uuid(),
  name        text    not null check (btrim(name) <> ''),
  -- Login id. Stored as the last 10 digits (server strips spaces / +91).
  phone       text    not null unique check (phone ~ '^[0-9]{10}$'),
  -- Hidden Supabase Auth user "<phone>@salesman.invalid", created by the server with the secret key.
  -- The PIN is never stored: the Auth password is HMAC_SHA256(PIN_PEPPER, phone || ':' || pin).
  user_id     uuid    unique references auth.users (id) on delete set null,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.routes (
  id          uuid primary key default gen_random_uuid(),
  name        text    not null check (btrim(name) <> ''),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index routes_name_uniq on public.routes (lower(btrim(name)));

create table public.shops (
  id          uuid primary key default gen_random_uuid(),
  name        text    not null check (btrim(name) <> ''),
  area        text    not null check (btrim(area) <> ''),
  route_id    uuid    references public.routes (id),   -- each shop is on one route (or none yet)
  owner       text,
  phone       text,
  landmark    text,
  -- Running credit: what the shop owes us. Changed only by deliveries (and by the admin in Manage).
  -- Overpaying is not allowed, but it can still go below 0 when expired returns exceed what the shop owed.
  balance     integer not null default 0,
  is_new      boolean not null default false,          -- added by a salesman on the road; admin reviews it
  created_by  uuid    references auth.users (id),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create index shops_route_idx on public.shops (route_id);
create index shops_name_trgm on public.shops using gin (name extensions.gin_trgm_ops);

-- ---------------------------------------------------------------------
-- Login → role
-- ---------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  role        public.user_role not null,
  salesman_id uuid unique references public.salesmen (id),
  check ((role = 'SALESMAN') = (salesman_id is not null))   -- every salesman login points at one salesman row
);

-- ---------------------------------------------------------------------
-- Trips
-- ---------------------------------------------------------------------
create table public.trips (
  id            uuid primary key default gen_random_uuid(),
  trip_date     date not null default private.today_ist(),
  truck_id      uuid not null references public.trucks (id),
  route_id      uuid not null references public.routes (id),     -- the route's shops are the trip's shop list
  driver_id     uuid not null references public.drivers (id),
  salesman_id   uuid not null references public.salesmen (id),
  opening_cash  integer not null default 0 check (opening_cash >= 0),   -- change given at the start; part of expected cash
  status        public.trip_status not null default 'ON_ROUTE',
  created_by    uuid not null references auth.users (id),
  created_at    timestamptz not null default now(),
  sent_at       timestamptz,                                     -- salesman sent end of day
  settled_at    timestamptz,                                     -- admin confirmed cash; trip locked
  settled_by    uuid references auth.users (id),
  -- Only one trip per truck per day; a salesman, driver or route can't be on two trips the same day.
  -- (A closed truck stays Closed until tomorrow.)
  -- A trip belongs to the India date it was created on: at midnight IST the salesman loses access to it.
  unique (truck_id, trip_date),
  unique (salesman_id, trip_date),
  unique (driver_id, trip_date),
  unique (route_id, trip_date)
);
create index trips_date_idx on public.trips (trip_date);

-- What was loaded on the truck, at the price of the day the trip was created.
create table public.trip_load (
  id              uuid primary key default gen_random_uuid(),
  trip_id         uuid not null references public.trips (id) on delete cascade,
  product_id      uuid not null references public.products (id),
  taken_qty       integer not null check (taken_qty > 0),
  price_snapshot  integer not null check (price_snapshot >= 0),   -- later price changes don't touch old trips
  unique (trip_id, product_id)
);

-- One row per shop visited on a trip.
create table public.deliveries (
  id               uuid primary key default gen_random_uuid(),
  trip_id          uuid not null references public.trips (id) on delete cascade,
  shop_id          uuid not null references public.shops (id),
  delivered_at     timestamptz not null default now(),   -- list order; unchanged when the entry is edited
  payment_mode     public.payment_mode not null,
  amount_received  integer not null check (amount_received >= 0),
  net_bill         integer not null,                     -- Σ (give − back) × price; negative if returns exceed supply
  prev_balance     integer not null,                     -- shop balance before this entry
  new_balance      integer not null,                     -- shop balance after this entry
  created_by       uuid references auth.users (id),
  updated_at       timestamptz,
  -- One entry per shop per trip. Also stops a double-tap on a weak network from saving twice.
  unique (trip_id, shop_id),
  -- newBalance = prevBalance + bill − received   (lib/calc.ts newShopBalance)
  check (new_balance = prev_balance + net_bill - amount_received)
);
create index deliveries_shop_idx on public.deliveries (shop_id);

create table public.delivery_items (
  id              uuid primary key default gen_random_uuid(),
  delivery_id     uuid not null references public.deliveries (id) on delete cascade,
  product_id      uuid not null references public.products (id),
  given_qty       integer not null default 0 check (given_qty >= 0),
  return_qty      integer not null default 0 check (return_qty >= 0),   -- expired, taken back: waste, never re-sold
  -- Never from the client: trip_load price if loaded; for an expired return of an item
  -- not loaded today, the item's price at the time of the entry.
  price_snapshot  integer not null,
  check (given_qty + return_qty > 0),
  unique (delivery_id, product_id)
);

-- End of day. One per trip, written by send_settlement().
create table public.settlements (
  id              uuid primary key default gen_random_uuid(),
  trip_id         uuid not null unique references public.trips (id) on delete cascade,
  denominations   jsonb   not null default '{}',   -- note counts: {"500": 3, "200": 1, "100": 4, ...}
  coins           integer not null default 0 check (coins >= 0),
  counted_cash    integer not null,                -- Σ note × count + coins
  expected_cash   integer not null,                -- opening cash + Σ cash received
  expenses_total  integer not null,
  difference      integer not null,                -- 0 tally · < 0 short · > 0 extra
  submitted_at    timestamptz not null default now(),
  submitted_by    uuid references auth.users (id),
  -- difference = counted + expenses − expected   (lib/calc.ts cashDifference)
  check (difference = counted_cash + expenses_total - expected_cash)
);

create table public.settlement_expenses (
  id             uuid primary key default gen_random_uuid(),
  settlement_id  uuid not null references public.settlements (id) on delete cascade,
  amount         integer not null check (amount > 0),
  tag            public.expense_tag not null
);

-- ---------------------------------------------------------------------
-- Audit log (edits / cancels of shop entries, closing trips, admin changes)
-- ---------------------------------------------------------------------
create table public.audit_log (
  id         bigint generated always as identity primary key,
  user_id    uuid references auth.users (id),
  action     text not null,          -- edit_delivery, cancel_delivery, close_trip, …
  entity     text not null,          -- delivery, trip, shop, …
  entity_id  uuid,
  before     jsonb,
  after      jsonb,
  at         timestamptz not null default now()
);
create index audit_log_entity_idx on public.audit_log (entity, entity_id);

-- ---------------------------------------------------------------------
-- Salesman PIN lockout: 5 wrong PINs → that phone is blocked for 15 minutes.
-- Read/written only by the login Server Action using the secret key.
-- Unknown phones are counted too, so the lockout doesn't reveal which phones exist.
-- ---------------------------------------------------------------------
create table public.login_attempts (
  phone         text primary key,                 -- last 10 digits
  fail_count    integer not null default 0,
  locked_until  timestamptz,
  updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- "Who is calling?" helpers, used by RLS policies and RPCs.
-- SECURITY DEFINER so they can read profiles/trips without tripping RLS.
-- ---------------------------------------------------------------------
create function private.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'ADMIN'
  )
$$;

-- The caller's salesman id, or null (not a salesman, or switched off by admin).
create function private.my_salesman_id() returns uuid
language sql stable security definer set search_path = ''
as $$
  select p.salesman_id
  from public.profiles p
  join public.salesmen s on s.id = p.salesman_id
  where p.id = (select auth.uid()) and p.role = 'SALESMAN' and s.active
$$;

-- The caller's trip for today (India date), or null. At most one: unique (salesman_id, trip_date).
create function private.my_trip_id() returns uuid
language sql stable security definer set search_path = ''
as $$
  select t.id from public.trips t
  where t.salesman_id = private.my_salesman_id()
    and t.trip_date = private.today_ist()
$$;

create function private.my_route_id() returns uuid
language sql stable security definer set search_path = ''
as $$
  select t.route_id from public.trips t where t.id = private.my_trip_id()
$$;

-- ---------------------------------------------------------------------
-- Live updates for the admin dashboard (Supabase Realtime; RLS still applies).
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table public.trips, public.deliveries;
