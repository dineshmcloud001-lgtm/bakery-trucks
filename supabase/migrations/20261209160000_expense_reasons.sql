-- =====================================================================
-- Bakery trucks · Expense reasons managed by admin + a note per expense (9 Dec)
--
-- Before: 4 fixed reasons (enum DIESEL / FOOD / TOLL / OTHER).
-- Now   : admin keeps the list in Manage → Expense reasons (English + Tamil name,
--         sort order, active switch; never deleted). The salesman picks from the
--         active ones at End of day and may add a short note to each line.
-- Old expenses are moved to the matching new reason.
-- =====================================================================

create table public.expense_reasons (
  id          uuid primary key default gen_random_uuid(),
  name_en     text    not null check (btrim(name_en) <> ''),
  name_ta     text    not null default '',
  sort_order  integer not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index expense_reasons_name_uniq on public.expense_reasons (lower(btrim(name_en)));

-- The four reasons used so far (same Tamil words as the salesman app).
insert into public.expense_reasons (name_en, name_ta, sort_order) values
  ('Diesel', 'டீசல்',    1),
  ('Food',   'சாப்பாடு', 2),
  ('Toll',   'டோல்',     3),
  ('Other',  'மற்றவை',   4);

-- Every logged-in user reads the list (the salesman needs the names of reasons on
-- their own day, even one switched off later). Admin adds and edits; no delete.
alter table public.expense_reasons enable row level security;
revoke all on public.expense_reasons from anon, authenticated;
grant select, insert, update on public.expense_reasons to authenticated;
create policy admin_all on public.expense_reasons for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy read_all on public.expense_reasons for select to authenticated using (true);


-- Expense lines: reason from the list + optional note (≤ 100 characters).
alter table public.settlement_expenses
  add column reason_id uuid references public.expense_reasons (id),
  add column note text check (note is null or char_length(note) <= 100);

update public.settlement_expenses e
   set reason_id = r.id
  from public.expense_reasons r
 where r.name_en = case e.tag when 'DIESEL' then 'Diesel' when 'FOOD' then 'Food'
                              when 'TOLL' then 'Toll' else 'Other' end;

alter table public.settlement_expenses alter column reason_id set not null;
alter table public.settlement_expenses drop column tag;


-- =====================================================================
-- send_settlement  (salesman: end of day, step 4 "Send to admin")
-- Same as before; expense lines now carry a reason id and an optional note.
--   expected   = opening cash + Σ cash received        (calc.expectedCash)
--   counted    = Σ note × count + coins                 (calc.countedCash)
--   difference = counted + expenses − expected         (calc.cashDifference)
-- p_denominations: {"500": 2, "200": 1, …}
-- p_expenses     : [{"amount": 300, "reason_id": "…", "note": "…"}, …]   (amount 0 lines are skipped)
-- =====================================================================
create or replace function public.send_settlement(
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

  -- Expenses: amount ≥ 0; every real expense needs a reason from the active list.
  if exists (select 1 from jsonb_array_elements(p_expenses) x where (x ->> 'amount')::int < 0) then
    raise exception 'BAD_AMOUNT';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_expenses) x
    where (x ->> 'amount')::int > 0
      and not exists (select 1 from public.expense_reasons r
                      where r.id::text = x ->> 'reason_id' and r.active)
  ) then
    raise exception 'NEED_EXPENSE_TAG';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_expenses) x
    where char_length(btrim(coalesce(x ->> 'note', ''))) > 100
  ) then
    raise exception 'BAD_INPUT';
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

  insert into public.settlement_expenses (settlement_id, amount, reason_id, note)
  select v_settlement, (x ->> 'amount')::int, (x ->> 'reason_id')::uuid, nullif(btrim(x ->> 'note'), '')
  from jsonb_array_elements(p_expenses) x
  where (x ->> 'amount')::int > 0;

  update public.trips set status = 'SENT', sent_at = now() where id = t.id;

  return v_counted + v_expenses - v_expected;
end $$;

-- The old fixed list is no longer used.
drop type public.expense_tag;
