-- 029: per-person permission grants + the Approvals badge
--
-- 1. person_permissions: a super admin can grant any permission key to one
--    person (on top of what their committee position gives). It counts while
--    that person is an active member. has_permission() and my_access() read it.
--    Writes only through set_person_permission() (super admins; audited).
-- 2. Approvals badge (members.approve holders): pending applications
--    submitted since anyone with the permission last opened /dashboard/approvals.
--    members.submitted_at = when an application was (re)submitted (set by
--    trigger, not client-writable); site_settings.approvals_seen_at is shared.
--    approvals_badge() counts, mark_approvals_seen() clears it for everyone.
--    The daily "applications waiting" digest email is gone (app change).

-- ---------------------------------------------------------------------------
-- 1. per-person grants
-- ---------------------------------------------------------------------------
create table public.person_permissions (
  profile_id      uuid not null references public.profiles (id) on delete cascade,
  permission_key  text not null references public.permissions (key) on delete cascade,
  granted_by      uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  primary key (profile_id, permission_key)
);
comment on table public.person_permissions is 'Permission granted to one person by a super admin (counts while they are an active member).';

create index person_permissions_key_idx on public.person_permissions (permission_key);
create index person_permissions_granted_by_idx on public.person_permissions (granted_by);

create trigger audit_person_permissions
  after insert or update or delete on public.person_permissions
  for each row execute function public.audit_row_change();

alter table public.person_permissions enable row level security;
-- Read: super admins (the admin screen) and the person themself. Writes: only set_person_permission().
create policy "person_permissions: read own or super admin"
  on public.person_permissions for select to authenticated
  using (profile_id = (select auth.uid()) or (select public.is_super_admin()));
revoke all on public.person_permissions from anon, authenticated;
grant select on public.person_permissions to authenticated;

create or replace function public.has_permission(permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.is_super_admin
  )
  or exists (
    select 1
    from public.committee_terms t
    join public.positions pos on pos.id = t.position_id
    join public.position_permissions pp on pp.position_id = t.position_id
    where t.member_id = (select auth.uid())
      and pos.active
      and t.start_date <= current_date
      and (t.end_date is null or t.end_date >= current_date)
      and pp.permission_key = permission
  )
  or exists (
    select 1
    from public.person_permissions g
    join public.members m on m.id = g.profile_id and m.status = 'active'
    where g.profile_id = (select auth.uid())
      and g.permission_key = permission
  );
$$;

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
         or exists (
           select 1
           from public.person_permissions g
           join public.members m on m.id = g.profile_id and m.status = 'active'
           where g.profile_id = (select auth.uid())
             and g.permission_key = k.key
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

-- Grant (p_grant = true) or revoke one permission for one active member. Super admins only.
create or replace function public.set_person_permission(p_target uuid, p_key text, p_grant boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_super_admin() then raise exception 'Only super admins can grant permissions to a person'; end if;
  if not exists (select 1 from public.permissions where key = p_key) then raise exception 'Unknown permission %', p_key; end if;
  if p_grant then
    if not exists (select 1 from public.members where id = p_target and status = 'active') then
      raise exception 'Permissions can only be granted to active members';
    end if;
    insert into public.person_permissions (profile_id, permission_key, granted_by)
    values (p_target, p_key, auth.uid())
    on conflict (profile_id, permission_key) do nothing;
  else
    delete from public.person_permissions where profile_id = p_target and permission_key = p_key;
  end if;
end;
$$;

-- The grants, for the admin screen. Super admins only.
create or replace function public.person_permission_list()
returns table (profile_id uuid, full_name text, email text, member_code text, position_name text,
               permission_key text, granted_at timestamptz, granted_by_name text, active boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_super_admin() then raise exception 'Not allowed'; end if;
  return query
    select g.profile_id, p.full_name, p.email, m.member_code, public.current_position_of(p.id),
           g.permission_key, g.created_at, gb.full_name, coalesce(m.status = 'active', false)
    from public.person_permissions g
    join public.profiles p on p.id = g.profile_id
    left join public.members m on m.id = g.profile_id
    left join public.profiles gb on gb.id = g.granted_by
    order by p.full_name nulls last, g.permission_key;
end;
$$;

revoke execute on function public.set_person_permission(uuid, text, boolean), public.person_permission_list() from public, anon;
grant execute on function public.set_person_permission(uuid, text, boolean), public.person_permission_list() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Approvals badge
-- ---------------------------------------------------------------------------
alter table public.members add column submitted_at timestamptz;
update public.members set submitted_at = created_at;
alter table public.members alter column submitted_at set not null, alter column submitted_at set default now();
comment on column public.members.submitted_at is 'When the application was (re)submitted. Set by trigger only.';

-- Runs after members_enforce (alphabetical), which turns a re-applying row back to pending.
create or replace function public.member_submitted_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.submitted_at := now();
  elsif new.status = 'pending' and old.status is distinct from 'pending' then
    new.submitted_at := now();
  else
    new.submitted_at := old.submitted_at;
  end if;
  return new;
end;
$$;
revoke execute on function public.member_submitted_at() from public, anon, authenticated;

create trigger members_submitted_at
  before insert or update on public.members
  for each row execute function public.member_submitted_at();

create index members_pending_submitted_idx on public.members (submitted_at) where status = 'pending';

alter table public.site_settings add column approvals_seen_at timestamptz;
comment on column public.site_settings.approvals_seen_at is 'Last time anyone with members.approve opened /dashboard/approvals (badge).';

-- Opening the approvals page isn't worth an audit entry: log site_settings
-- updates only when something other than approvals_seen_at / updated_at changes.
drop trigger audit_site_settings on public.site_settings;
create trigger audit_site_settings
  after update on public.site_settings
  for each row
  when ((to_jsonb(old) - 'approvals_seen_at' - 'updated_at') is distinct from (to_jsonb(new) - 'approvals_seen_at' - 'updated_at'))
  execute function public.audit_row_change();

-- Pending applications submitted since the page was last opened; null without members.approve.
create or replace function public.approvals_badge()
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.has_permission('members.approve') then (
    select count(*)::int from public.members m
    where m.status = 'pending'
      and m.submitted_at > coalesce((select s.approvals_seen_at from public.site_settings s limit 1), '-infinity'::timestamptz)
  ) end;
$$;

-- Clears the badge for everyone. members.approve only.
create or replace function public.mark_approvals_seen()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('members.approve') then raise exception 'Not allowed'; end if;
  update public.site_settings set approvals_seen_at = now() where true; -- single row (where: PostgREST safeupdate)
end;
$$;

revoke execute on function public.approvals_badge(), public.mark_approvals_seen() from public, anon;
grant execute on function public.approvals_badge(), public.mark_approvals_seen() to authenticated;
