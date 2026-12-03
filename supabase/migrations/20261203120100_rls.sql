-- =====================================================================
-- Bakery trucks · 2/3 · Row Level Security
--
-- Admin    : reads everything. Writes master data directly (no DELETE: use `active`).
--            Trips / deliveries / settlements: read-only here, written via RPC only,
--            so stock and shop balances can never drift.
-- Salesman : reads only today's own trip, its load, deliveries and settlement,
--            the shops on that trip's route, active items, and the truck / driver /
--            route / salesman rows of that trip. Writes nothing directly: RPC only.
-- Not logged in (anon): nothing.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Turn RLS on everywhere
-- ---------------------------------------------------------------------
alter table public.products            enable row level security;
alter table public.trucks              enable row level security;
alter table public.drivers             enable row level security;
alter table public.salesmen            enable row level security;
alter table public.routes              enable row level security;
alter table public.shops               enable row level security;
alter table public.profiles            enable row level security;
alter table public.trips               enable row level security;
alter table public.trip_load           enable row level security;
alter table public.deliveries          enable row level security;
alter table public.delivery_items      enable row level security;
alter table public.settlements         enable row level security;
alter table public.settlement_expenses enable row level security;
alter table public.audit_log           enable row level security;
alter table public.login_attempts      enable row level security;   -- no policies at all: secret key only

-- ---------------------------------------------------------------------
-- Table privileges (which operations exist at all; RLS then picks the rows)
-- ---------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;

grant select on all tables in schema public to authenticated;
revoke select on public.login_attempts from authenticated;

-- Master data: insert + update, never delete.
grant insert, update on public.products, public.trucks, public.drivers,
                        public.routes, public.shops to authenticated;
-- Salesmen are created and their phone / PIN changed by the server with the secret key
-- (the Auth login has to change too). Admin may only rename or switch active here.
grant update (name, active) on public.salesmen to authenticated;
-- Admin notes changes made in Manage (e.g. a shop's balance) in the audit log.
grant insert on public.audit_log to authenticated;

-- RLS policies call these helpers as the logged-in user.
grant usage on schema private to authenticated;
revoke all on all functions in schema private from public;
grant execute on function private.today_ist(), private.is_admin(), private.my_salesman_id(),
                          private.my_trip_id(), private.my_route_id() to authenticated;

-- ---------------------------------------------------------------------
-- Admin: one policy per table. The grants above decide which operations it covers.
-- ---------------------------------------------------------------------
create policy admin_all on public.products            for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.trucks              for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.drivers             for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.salesmen            for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.routes              for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.shops               for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.profiles            for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.trips               for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.trip_load           for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.deliveries          for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.delivery_items      for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.settlements         for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.settlement_expenses for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.audit_log           for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------
-- Everyone logged in: their own profile (the app reads it to know the role).
-- ---------------------------------------------------------------------
create policy own_profile on public.profiles for select to authenticated
  using (id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- Salesman: read-only, today's own trip and what it needs.
-- my_trip_id() is null for admins and for salesmen with no trip today → no rows.
-- ---------------------------------------------------------------------
create policy salesman_read on public.trips for select to authenticated
  using (id = (select private.my_trip_id()));

create policy salesman_read on public.trip_load for select to authenticated
  using (trip_id = (select private.my_trip_id()));

create policy salesman_read on public.deliveries for select to authenticated
  using (trip_id = (select private.my_trip_id()));

create policy salesman_read on public.delivery_items for select to authenticated
  using (exists (
    select 1 from public.deliveries d
    where d.id = delivery_id and d.trip_id = (select private.my_trip_id())
  ));

create policy salesman_read on public.settlements for select to authenticated
  using (trip_id = (select private.my_trip_id()));

create policy salesman_read on public.settlement_expenses for select to authenticated
  using (exists (
    select 1 from public.settlements s
    where s.id = settlement_id and s.trip_id = (select private.my_trip_id())
  ));

-- Shops on today's route, plus any shop already visited on this trip
-- (in case the admin moves a shop to another route during the day).
create policy salesman_read on public.shops for select to authenticated
  using (
    route_id = (select private.my_route_id())
    or exists (
      select 1 from public.deliveries d
      where d.shop_id = shops.id and d.trip_id = (select private.my_trip_id())
    )
  );

-- Active items, plus anything loaded on today's truck (even if switched off since).
create policy salesman_read on public.products for select to authenticated
  using (
    (select private.my_salesman_id()) is not null
    and (
      active
      or exists (
        select 1 from public.trip_load l
        where l.product_id = products.id and l.trip_id = (select private.my_trip_id())
      )
    )
  );

-- Names shown on the salesman home screen (truck number, driver, route, own name).
create policy salesman_read on public.trucks for select to authenticated
  using (id = (select t.truck_id from public.trips t where t.id = (select private.my_trip_id())));

create policy salesman_read on public.drivers for select to authenticated
  using (id = (select t.driver_id from public.trips t where t.id = (select private.my_trip_id())));

create policy salesman_read on public.routes for select to authenticated
  using (id = (select private.my_route_id()));

create policy salesman_read on public.salesmen for select to authenticated
  using (id = (select private.my_salesman_id()));
