-- 017: drop membership_applications (migration 006)
--
-- Superseded by public.members (007). Nothing in the app, views or functions
-- reads it any more. Any rows left are kept as one audit_log snapshot first
-- (audit_log also already holds every insert/update made through 006's row
-- trigger). No CASCADE: if something unexpected still depends on the table,
-- this migration fails instead of silently dropping it.

do $do$
declare n int;
begin
  if to_regclass('public.membership_applications') is null then return; end if;
  select count(*) into n from public.membership_applications;
  if n > 0 then
    insert into public.audit_log (actor_id, action, target_table, target_id, new_data)
    select null, 'membership_applications.archived', 'membership_applications', null,
           jsonb_build_object('rows', jsonb_agg(to_jsonb(a) order by a.created_at), 'count', n)
    from public.membership_applications a;
  end if;
  raise notice 'membership_applications: % row(s) archived to audit_log before drop', n;
end
$do$;

drop table if exists public.membership_applications;
drop function if exists public.enforce_application_change();
drop function if exists public.apply_membership_decision();
