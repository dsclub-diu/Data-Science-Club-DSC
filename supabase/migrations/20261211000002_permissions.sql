-- 002: positions, permissions, committee terms, super admins, audit log
--
-- Access model
--   * A member's permissions come from the positions they hold through an
--     ACTIVE committee term (today within [start_date, end_date], position
--     active). profiles.is_super_admin grants everything.
--   * public.has_permission(key) is the single source of truth; every RLS
--     policy below goes through it.
--   * The 001 `role` column is replaced by this model and dropped.
--   * Anti-escalation: committee.manage holders cannot write their own
--     terms; tier 1-2 terms, tier 1-2 positions and position_permissions
--     are super-admin only. Super admins are set via SQL, never the API.

-- ---------------------------------------------------------------------------
-- Profiles: super admin flag replaces role
-- ---------------------------------------------------------------------------
alter table public.profiles drop column role;
alter table public.profiles
  add column is_super_admin boolean not null default false;
-- Not added to the column UPDATE grant from 001, so no API user can set it.
-- Grant it from the SQL editor:
--   update public.profiles set is_super_admin = true where email = '...';

-- ---------------------------------------------------------------------------
-- Permissions (fixed keys)
-- ---------------------------------------------------------------------------
create table public.permissions (
  key         text primary key,
  description text not null
);

insert into public.permissions (key, description) values
  ('members.view',           'View member profiles'),
  ('members.approve',        'Approve or reject membership requests'),
  ('members.edit',           'Edit other members'' profiles'),
  ('members.export',         'Export member data'),
  ('committee.manage',       'Assign members to committee positions'),
  ('positions.manage',       'Create and edit positions and their permissions'),
  ('announcements.post',     'Post announcements'),
  ('announcements.moderate', 'Edit or remove any announcement'),
  ('messages.send_all',      'Email all members'),
  ('messages.send_segment',  'Email a filtered group of members'),
  ('resources.post',         'Share learning resources'),
  ('resources.moderate',     'Edit or remove any resource'),
  ('groups.create',          'Create study/project groups'),
  ('groups.manage',          'Manage any group'),
  ('events.manage',          'Create and edit events'),
  ('audit.view',             'Read the audit log');

-- ---------------------------------------------------------------------------
-- Positions
-- ---------------------------------------------------------------------------
create table public.positions (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null unique,
  -- 1 = most senior. Positions in the same tier are peers.
  tier                  smallint not null check (tier between 1 and 9),
  sort_order            integer not null default 0,
  -- Ranks the same as another position (e.g. for display/precedence).
  equal_to_position_id  uuid references public.positions (id) on delete set null,
  -- NULL = unlimited holders at the same time.
  max_holders           integer check (max_holders is null or max_holders > 0),
  active                boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint positions_not_equal_to_self check (equal_to_position_id <> id),
  -- Hard rule: there is only ever one President at a time.
  constraint president_single_holder check (name <> 'President' or max_holders = 1)
);

create index positions_order_idx on public.positions (tier, sort_order);

create trigger positions_set_updated_at
  before update on public.positions
  for each row execute function public.set_updated_at();

create table public.position_permissions (
  position_id     uuid not null references public.positions (id) on delete cascade,
  permission_key  text not null references public.permissions (key) on delete cascade,
  primary key (position_id, permission_key)
);

create index position_permissions_key_idx on public.position_permissions (permission_key);

-- ---------------------------------------------------------------------------
-- Committee terms
-- ---------------------------------------------------------------------------
create table public.committee_terms (
  id           uuid primary key default gen_random_uuid(),
  member_id    uuid not null references public.profiles (id) on delete cascade,
  position_id  uuid not null references public.positions (id) on delete restrict,
  term_label   text not null,                         -- e.g. '2026-27'
  start_date   date not null default current_date,
  end_date     date,                                  -- NULL = open-ended
  created_at   timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);

create index committee_terms_member_idx on public.committee_terms (member_id);
create index committee_terms_position_idx on public.committee_terms (position_id);

-- ---------------------------------------------------------------------------
-- Permission check
-- ---------------------------------------------------------------------------
-- security definer: reads profiles/terms without recursing into their RLS.
-- stable + (select auth.uid()) lets Postgres evaluate it once per statement.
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
  );
$$;

-- Everything the current user may do, in one round trip (used by the app).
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
    ), '[]'::jsonb)
  )
  from me;
$$;

revoke execute on function public.has_permission(text) from public;
revoke execute on function public.my_access() from public;
-- anon needs has_permission because public-read policies call it (it
-- simply returns false for signed-out visitors).
grant execute on function public.has_permission(text) to anon, authenticated;
grant execute on function public.my_access() to authenticated;

-- ---------------------------------------------------------------------------
-- Holder limits (blocks a second active President)
-- ---------------------------------------------------------------------------
-- Rejects a term whose date range overlaps existing terms for the same
-- position once max_holders is reached. Locks the position row so two
-- concurrent inserts cannot both slip through.
create or replace function public.enforce_position_holders()
returns trigger
language plpgsql
security definer  -- must see/lock rows regardless of the caller's RLS
set search_path = ''
as $$
declare
  pos public.positions%rowtype;
  overlapping integer;
begin
  select * into pos from public.positions where id = new.position_id for update;

  if not pos.active then
    raise exception 'Position "%" is inactive', pos.name using errcode = 'check_violation';
  end if;

  if pos.max_holders is null then
    return new;
  end if;

  select count(*) into overlapping
  from public.committee_terms t
  where t.position_id = new.position_id
    and t.id <> new.id
    and daterange(t.start_date, t.end_date, '[]')
        && daterange(new.start_date, new.end_date, '[]');

  if overlapping >= pos.max_holders then
    raise exception 'Position "%" already has % active holder(s) (max %)',
      pos.name, overlapping, pos.max_holders
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger committee_terms_enforce_holders
  before insert or update of position_id, start_date, end_date on public.committee_terms
  for each row execute function public.enforce_position_holders();

-- ---------------------------------------------------------------------------
-- Audit log (append-only)
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id            bigint generated always as identity primary key,
  -- Plain uuid (no FK) so deleting a user never rewrites history.
  actor_id      uuid default auth.uid(),
  action        text not null,                         -- e.g. 'positions.update'
  target_table  text,
  target_id     text,
  old_data      jsonb,
  new_data      jsonb,
  created_at    timestamptz not null default now()
);

create index audit_log_created_idx on public.audit_log (created_at desc);
create index audit_log_actor_idx on public.audit_log (actor_id);

-- Blocks UPDATE/DELETE/TRUNCATE for everyone, including the secret key.
create or replace function public.audit_log_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_log is append-only' using errcode = 'insufficient_privilege';
end;
$$;

create trigger audit_log_no_update_delete
  before update or delete on public.audit_log
  for each row execute function public.audit_log_immutable();

create trigger audit_log_no_truncate
  before truncate on public.audit_log
  for each statement execute function public.audit_log_immutable();

-- Generic row-change logger for privileged tables.
create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_data jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into public.audit_log (actor_id, action, target_table, target_id, old_data, new_data)
  values (
    (select auth.uid()),
    tg_table_name || '.' || lower(tg_op),
    tg_table_name,
    coalesce(row_data ->> 'id', row_data ->> 'position_id'),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end;
$$;

create trigger audit_positions
  after insert or update or delete on public.positions
  for each row execute function public.audit_row_change();
create trigger audit_position_permissions
  after insert or update or delete on public.position_permissions
  for each row execute function public.audit_row_change();
create trigger audit_committee_terms
  after insert or update or delete on public.committee_terms
  for each row execute function public.audit_row_change();
-- Profiles: only log edits made by someone else, or super-admin changes.
create trigger audit_profiles
  after update on public.profiles
  for each row
  when (old.is_super_admin is distinct from new.is_super_admin
        or new.id is distinct from auth.uid())
  execute function public.audit_row_change();

-- Server code (secret key) may add its own entries, e.g. 'messages.send_all'.
create or replace function public.log_audit(
  p_action text, p_target_table text default null, p_target_id text default null,
  p_details jsonb default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (actor_id, action, target_table, target_id, new_data)
  values ((select auth.uid()), p_action, p_target_table, p_target_id, p_details);
$$;

revoke execute on function public.enforce_position_holders() from public, anon, authenticated;
revoke execute on function public.audit_log_immutable() from public, anon, authenticated;
revoke execute on function public.audit_row_change() from public, anon, authenticated;
revoke execute on function public.log_audit(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.log_audit(text, text, text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Anti-escalation helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.is_super_admin from public.profiles p where p.id = (select auth.uid())),
    false
  );
$$;

-- Reads tier regardless of the caller's RLS (inactive positions are hidden).
create or replace function public.position_tier(p_position uuid)
returns smallint
language sql
stable
security definer
set search_path = ''
as $$
  select tier from public.positions where id = p_position;
$$;

-- May the caller write a committee term for this member/position?
--   * never for themselves (unless super admin)
--   * tier 1-2 positions (President, Vice President): super admins only
create or replace function public.term_target_allowed(p_member uuid, p_position uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_super_admin()
      or (p_member is distinct from (select auth.uid())
          and coalesce(public.position_tier(p_position), 1) > 2);
$$;

revoke execute on function public.is_super_admin() from public, anon;
revoke execute on function public.position_tier(uuid) from public, anon;
revoke execute on function public.term_target_allowed(uuid, uuid) from public, anon;
grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.position_tier(uuid) to authenticated;
grant execute on function public.term_target_allowed(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security: every policy goes through has_permission()
-- ---------------------------------------------------------------------------
alter table public.permissions          enable row level security;
alter table public.positions            enable row level security;
alter table public.position_permissions enable row level security;
alter table public.committee_terms      enable row level security;
alter table public.audit_log            enable row level security;

-- profiles: replace the own-row-only policies from 001
drop policy "Users can view their own profile" on public.profiles;
drop policy "Users can update their own profile" on public.profiles;

create policy "profiles: read own or members.view"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.has_permission('members.view')));

create policy "profiles: edit own or members.edit"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select public.has_permission('members.edit')))
  with check (id = (select auth.uid()) or (select public.has_permission('members.edit')));

-- permissions: readable by those who assign them
create policy "permissions: read for managers"
  on public.permissions for select to authenticated
  using ((select public.has_permission('positions.manage'))
      or (select public.has_permission('committee.manage')));

-- positions: active ones are public (committee page); writes need positions.manage
create policy "positions: read active or managers"
  on public.positions for select to anon, authenticated
  using (active or (select public.has_permission('positions.manage')));

-- Tier 1-2 positions can only be created/changed by super admins.
create policy "positions: insert"
  on public.positions for insert to authenticated
  with check ((select public.has_permission('positions.manage'))
              and (tier > 2 or (select public.is_super_admin())));

create policy "positions: update"
  on public.positions for update to authenticated
  using ((select public.has_permission('positions.manage'))
         and (tier > 2 or (select public.is_super_admin())))
  with check ((select public.has_permission('positions.manage'))
              and (tier > 2 or (select public.is_super_admin())));

create policy "positions: delete"
  on public.positions for delete to authenticated
  using ((select public.has_permission('positions.manage'))
         and (tier > 2 or (select public.is_super_admin())));

-- position_permissions: readable by managers; writable by super admins only
create policy "position_permissions: read for managers"
  on public.position_permissions for select to authenticated
  using ((select public.has_permission('positions.manage'))
      or (select public.has_permission('committee.manage')));

create policy "position_permissions: insert (super admin)"
  on public.position_permissions for insert to authenticated
  with check ((select public.has_permission('positions.manage'))
              and (select public.is_super_admin()));

create policy "position_permissions: delete (super admin)"
  on public.position_permissions for delete to authenticated
  using ((select public.has_permission('positions.manage'))
         and (select public.is_super_admin()));

-- committee_terms: current terms are public; own history; managers see all.
-- Writes need committee.manage AND term_target_allowed(): no terms for
-- yourself, and tier 1-2 terms are super-admin only. Applied to both the
-- existing row (USING) and the new row (WITH CHECK), so a term can't be
-- moved onto yourself or onto/off a tier 1-2 position.
create policy "committee_terms: read current, own, or managers"
  on public.committee_terms for select to anon, authenticated
  using (
    (start_date <= current_date and (end_date is null or end_date >= current_date))
    or member_id = (select auth.uid())
    or (select public.has_permission('committee.manage'))
  );

create policy "committee_terms: insert"
  on public.committee_terms for insert to authenticated
  with check ((select public.has_permission('committee.manage'))
              and public.term_target_allowed(member_id, position_id));

create policy "committee_terms: update"
  on public.committee_terms for update to authenticated
  using ((select public.has_permission('committee.manage'))
         and public.term_target_allowed(member_id, position_id))
  with check ((select public.has_permission('committee.manage'))
              and public.term_target_allowed(member_id, position_id));

create policy "committee_terms: delete"
  on public.committee_terms for delete to authenticated
  using ((select public.has_permission('committee.manage'))
         and public.term_target_allowed(member_id, position_id));

-- audit_log: read with audit.view; rows are written only by triggers/log_audit
create policy "audit_log: read"
  on public.audit_log for select to authenticated
  using ((select public.has_permission('audit.view')));

-- Table privileges (RLS narrows these further)
revoke all on public.permissions, public.positions, public.position_permissions,
              public.committee_terms, public.audit_log from anon, authenticated;
grant select on public.positions, public.committee_terms to anon;
grant select on public.permissions, public.audit_log to authenticated;
grant select, insert, update, delete on public.positions, public.committee_terms to authenticated;
grant select, insert, delete on public.position_permissions to authenticated;

-- ---------------------------------------------------------------------------
-- Seed: the 20 DSC committee positions and default permissions
-- (Reference data lives in the migration so production gets it too.)
-- max_holders is NULL (unlimited) for every position except President.
-- ---------------------------------------------------------------------------
insert into public.positions (name, tier, sort_order, max_holders) values
  ('President',                            1,  10, 1),
  ('Vice President',                       2,  20, null),
  ('General Secretary',                    3,  30, null),
  ('Treasurer',                            3,  40, null),
  ('Joint Secretary',                      4,  50, null),
  ('International Relations Secretary',    5,  60, null),
  ('Student Welfare Secretary',            5,  70, null),
  ('Women Student Welfare Secretary',      5,  80, null),
  ('Office & Organization Secretary',      5,  90, null),
  ('AI & Automation Secretary',            5, 100, null),
  ('Public Relations Secretary',           5, 110, null),
  ('Cultural Secretary',                   5, 120, null),
  ('Development Secretary',                6, 130, null),
  ('Program & Organizing Secretary',       6, 140, null),
  ('HR Secretary',                         6, 150, null),
  ('Creative Designer Secretary',          6, 160, null),
  ('Research Secretary',                   6, 170, null),
  ('Industrial Secretary',                 6, 180, null),
  ('Media & Press Secretary',              6, 190, null),
  ('Sports Secretary',                     6, 200, null);

update public.positions p set equal_to_position_id = e.id
from public.positions e
where p.name = 'Treasurer' and e.name = 'General Secretary';

-- Default permissions: (position, permission set)
with grants (position_name, keys) as (
  values
    ('President', array[
      'members.view','members.approve','members.edit','members.export',
      'committee.manage','announcements.post','announcements.moderate',
      'messages.send_all','messages.send_segment','resources.post','resources.moderate',
      'groups.create','groups.manage','events.manage','audit.view']),  -- all except positions.manage
    ('Vice President', array[
      'members.view','members.approve','members.edit','members.export',
      'committee.manage','announcements.post','announcements.moderate',
      'messages.send_all','messages.send_segment','resources.post','resources.moderate',
      'groups.create','groups.manage','events.manage','audit.view']),
    ('General Secretary', array[
      'members.view','members.approve','members.edit','members.export',
      'committee.manage','announcements.post','announcements.moderate',
      'messages.send_all','messages.send_segment','resources.post','resources.moderate',
      'groups.create','groups.manage','events.manage','audit.view']),
    ('Joint Secretary', array[
      'members.view','members.approve','announcements.post','messages.send_segment',
      'resources.post','events.manage']),
    ('Office & Organization Secretary', array[
      'members.view','members.approve','announcements.post','messages.send_segment',
      'resources.post','events.manage']),
    ('HR Secretary', array[
      'members.view','members.approve','announcements.post','messages.send_segment',
      'resources.post','events.manage']),
    ('Treasurer', array[
      'members.view','members.export','announcements.post','resources.post']),
    ('Public Relations Secretary', array[
      'announcements.post','announcements.moderate','messages.send_segment','resources.post']),
    ('Media & Press Secretary', array[
      'announcements.post','announcements.moderate','messages.send_segment','resources.post']),
    ('Development Secretary', array[
      'resources.post','resources.moderate','groups.create','groups.manage','announcements.post']),
    ('AI & Automation Secretary', array[
      'resources.post','resources.moderate','groups.create','groups.manage','announcements.post']),
    ('Research Secretary', array[
      'resources.post','resources.moderate','groups.create','groups.manage','announcements.post']),
    ('Program & Organizing Secretary', array[
      'announcements.post','events.manage','messages.send_segment','resources.post']),
    ('Cultural Secretary', array[
      'announcements.post','events.manage','messages.send_segment','resources.post']),
    ('Sports Secretary', array[
      'announcements.post','events.manage','messages.send_segment','resources.post']),
    ('International Relations Secretary', array[
      'announcements.post','resources.post','messages.send_segment']),
    ('Industrial Secretary', array[
      'announcements.post','resources.post','messages.send_segment']),
    ('Student Welfare Secretary', array[
      'members.view','announcements.post','messages.send_segment','resources.post']),
    ('Women Student Welfare Secretary', array[
      'members.view','announcements.post','messages.send_segment','resources.post']),
    ('Creative Designer Secretary', array[
      'announcements.post','resources.post'])
)
insert into public.position_permissions (position_id, permission_key)
select p.id, k.key
from grants g
join public.positions p on p.name = g.position_name   -- typo in a name => row missing => caught by tests
cross join lateral unnest(g.keys) as k(key);           -- typo in a key  => FK error
