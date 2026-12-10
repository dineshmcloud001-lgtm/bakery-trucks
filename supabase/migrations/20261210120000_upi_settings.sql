-- =====================================================================
-- Bakery trucks · UPI details for the GPay QR (10 Dec)
--
-- When the salesman types a GPay amount at a shop, the app shows a UPI QR with
-- that amount. The QR pays to the UPI ID kept here (one row for the whole business).
-- Admin edits it in Manage → UPI for QR; salesmen only read it.
-- upi_id empty (null) = no QR is shown.
-- Every change is audit-logged: it decides where the shops' money goes.
-- =====================================================================

create table public.app_settings (
  id          boolean primary key default true check (id),   -- only one row can exist
  -- Full UPI ID (VPA), e.g. 9445529655@okaxis. Same rule as lib/upi.ts isUpiId().
  upi_id      text check (char_length(upi_id) <= 100 and upi_id ~ '^[a-zA-Z0-9._-]{2,}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$'),
  -- Name shown in the shop's UPI app.
  upi_name    text not null default '' check (char_length(upi_name) <= 50),
  updated_at  timestamptz not null default now()
);
insert into public.app_settings (id) values (true);

-- Everyone logged in reads it (the salesman needs it for the QR). Only admin updates;
-- no insert or delete, so the single row always stays.
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
grant select on public.app_settings to authenticated;
grant update (upi_id, upi_name) on public.app_settings to authenticated;
create policy admin_update on public.app_settings for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy read_all on public.app_settings for select to authenticated using (true);

-- Audit log + updated_at on every change.
create function private.app_settings_audit() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.updated_at := now();
  if (old.upi_id, old.upi_name) is distinct from (new.upi_id, new.upi_name) then
    insert into public.audit_log (user_id, action, entity, before, after)
    values (auth.uid(), 'edit_upi', 'app_settings',
            jsonb_build_object('upi_id', old.upi_id, 'upi_name', old.upi_name),
            jsonb_build_object('upi_id', new.upi_id, 'upi_name', new.upi_name));
  end if;
  return new;
end $$;
revoke all on function private.app_settings_audit() from public;

create trigger app_settings_audit before update on public.app_settings
  for each row execute function private.app_settings_audit();
