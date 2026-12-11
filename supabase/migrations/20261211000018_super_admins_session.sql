-- 018: super admin management, dashboard standing, idle-timeout setting
--
-- 1. set_super_admin(target, value): super admins only, audit-logged, never
--    removes the last super admin. Plus read helpers for /admin/super-admins.
-- 2. my_access() also returns the caller's membership status and whether they
--    hold an active committee term, so the app decides who gets the Dashboard
--    (and which side-nav groups) from one call.
-- 3. site_settings.idle_timeout_minutes (default 30) for the client idle
--    sign-out; /admin pages use min(this, 15).

-- ---------------------------------------------------------------------------
-- 1. Super admins
-- ---------------------------------------------------------------------------
create or replace function public.set_super_admin(target_profile_id uuid, value boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur boolean;
  remaining int;
begin
  if not public.is_super_admin() then raise exception 'Only super admins can change super admins'; end if;
  if value is null then raise exception 'Choose grant or revoke'; end if;

  -- Lock every super admin row so two concurrent revokes can't both pass the
  -- "last one" check.
  perform 1 from public.profiles where is_super_admin for update;
  select is_super_admin into cur from public.profiles where id = target_profile_id for update;
  if not found then raise exception 'Person not found'; end if;
  if cur = value then
    raise exception '%', case when value then 'They are already a super admin' else 'They are not a super admin' end;
  end if;

  if value then
    if not exists (select 1 from public.members m where m.id = target_profile_id and m.status = 'active') then
      raise exception 'Only active members can be made super admin';
    end if;
  else
    select count(*) into remaining from public.profiles where is_super_admin and id <> target_profile_id;
    if remaining = 0 then
      raise exception 'You can''t remove the last super admin. Make someone else super admin first.';
    end if;
  end if;

  update public.profiles set is_super_admin = value where id = target_profile_id;
  perform public.log_audit(case when value then 'super_admin.grant' else 'super_admin.revoke' end,
    'profiles', target_profile_id::text,
    jsonb_build_object('target', target_profile_id, 'granted', value,
                       'target_name', (select full_name from public.profiles where id = target_profile_id)));
end;
$$;

create or replace function public.super_admin_list()
returns table (id uuid, full_name text, email text, avatar_url text, position_name text, is_self boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_super_admin() then raise exception 'Not allowed'; end if;
  return query
    select p.id, p.full_name, p.email, p.avatar_url, public.current_position_of(p.id), p.id = auth.uid()
    from public.profiles p
    where p.is_super_admin
    order by p.full_name nulls last, p.email;
end;
$$;

-- Active members (not already super admin) by name or email, committee first.
create or replace function public.super_admin_candidates(p_search text)
returns table (id uuid, full_name text, email text, avatar_url text, member_code text, position_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare q text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if not public.is_super_admin() then raise exception 'Not allowed'; end if;
  if q is null or length(q) < 2 then return; end if;
  q := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
    select p.id, p.full_name, p.email, p.avatar_url, m.member_code, public.current_position_of(p.id) as pos
    from public.members m
    join public.profiles p on p.id = m.id
    where m.status = 'active'
      and not p.is_super_admin
      and (p.full_name ilike q or p.email ilike q)
    order by (public.current_position_of(p.id) is null), p.full_name nulls last
    limit 20;
end;
$$;

revoke execute on function public.set_super_admin(uuid, boolean), public.super_admin_list(),
  public.super_admin_candidates(text) from public, anon;
grant execute on function public.set_super_admin(uuid, boolean), public.super_admin_list(),
  public.super_admin_candidates(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. my_access(): + member_status, on_committee
-- ---------------------------------------------------------------------------
create or replace function public.my_access()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select coalesce(
      (select p.is_super_admin from public.profiles p where p.id = (select auth.uid())),
      false
    ) as is_super_admin
  )
  select jsonb_build_object(
    'is_super_admin', me.is_super_admin,
    'permissions', coalesce((
      select jsonb_agg(distinct k.key order by k.key)
      from public.permissions k
      where me.is_super_admin
         or exists (
           select 1
           from public.committee_terms t
           join public.positions pos on pos.id = t.position_id
           join public.position_permissions pp on pp.position_id = t.position_id
           where t.member_id = (select auth.uid())
             and pos.active
             and t.start_date <= current_date
             and (t.end_date is null or t.end_date >= current_date)
             and pp.permission_key = k.key
         )
    ), '[]'::jsonb),
    'member_status', (select m.status from public.members m where m.id = (select auth.uid())),
    'on_committee', exists (
      select 1
      from public.committee_terms t
      join public.positions pos on pos.id = t.position_id
      where t.member_id = (select auth.uid())
        and pos.active
        and t.start_date <= current_date
        and (t.end_date is null or t.end_date >= current_date)
    )
  )
  from me;
$$;

-- ---------------------------------------------------------------------------
-- 3. Idle timeout setting
-- ---------------------------------------------------------------------------
alter table public.site_settings
  add column idle_timeout_minutes int not null default 30 check (idle_timeout_minutes between 5 and 240);
grant update (idle_timeout_minutes) on public.site_settings to authenticated;
