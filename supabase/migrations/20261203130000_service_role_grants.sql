-- =====================================================================
-- Secret-key (service_role) privileges.
-- Newer Supabase projects no longer grant table access to the API roles by
-- default, and service_role needs table GRANTs even though it bypasses RLS.
-- Granted here: only what the server code does with the secret key
-- (lib/salesman-login.ts, app/login/actions.ts, admin Manage → Salesmen,
-- scripts/seed-users.ts). Still no DELETE on master data: salesmen are
-- switched off, never deleted.
-- =====================================================================

grant usage on schema public to service_role;

-- Salesman login accounts: link the auth user, create/rename/switch off salesmen.
grant select, insert, update on public.profiles to service_role;
grant select, insert, update on public.salesmen to service_role;

-- PIN lockout counter (not master data; the row is cleared after a good login).
grant select, insert, update, delete on public.login_attempts to service_role;
