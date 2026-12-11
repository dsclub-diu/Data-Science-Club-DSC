-- 019: give the server's secret key (service_role) access to the public schema.
--
-- Newer Supabase projects no longer grant new tables/functions in `public` to
-- anon/authenticated/service_role automatically. Earlier migrations grant
-- exactly what anon/authenticated need, but never granted anything to
-- service_role, so every createAdminClient() call failed with
-- "permission denied for table …" (ID cards, email queue, settings page, …).
--
-- service_role is the trusted server role (it already bypasses RLS); it gets
-- the table/sequence/function access Supabase normally gives it. anon and
-- authenticated are unchanged. audit_log stays append-only: its trigger still
-- blocks UPDATE/DELETE/TRUNCATE for every role.

grant usage on schema public to service_role;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select, update on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Objects created by later migrations (run as postgres) get the same access.
alter default privileges for role postgres in schema public
  grant select, insert, update, delete on tables to service_role;
alter default privileges for role postgres in schema public
  grant usage, select, update on sequences to service_role;
alter default privileges for role postgres in schema public
  grant execute on functions to service_role;
