-- 015: course study groups
--
-- Any active member (or anyone with groups.create) starts a group for a
-- course; the creator is added as its first member. Active members join and
-- leave freely. groups.manage moderates: edit, hide/unhide or delete any
-- group and remove members. The creator edits/deletes their own group and can
-- remove members from it. Open groups are visible to active members and
-- alumni; hidden ones only to moderators and the creator.
--
-- The Discord invite is not column-readable by clients: study_group_invite()
-- hands it out to the group's members, its creator and moderators only.

create table public.study_groups (
  id           uuid primary key default gen_random_uuid(),
  course_code  text not null check (course_code ~ '^[A-Z0-9][A-Z0-9 -]{1,14}$'),
  title        text not null check (length(btrim(title)) between 3 and 100),
  description  text check (length(description) <= 2000),
  discord_url  text check (discord_url ~ '^https://(discord\.gg|discord\.com/invite)/[A-Za-z0-9-]{2,40}$'),
  status       text not null default 'open' check (status in ('open', 'hidden')),
  created_by   uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
comment on table public.study_groups is 'Course study groups. Members join via study_group_members; groups.manage moderates.';
create index study_groups_list_idx on public.study_groups (status, course_code, created_at desc);
create index study_groups_creator_idx on public.study_groups (created_by);

create table public.study_group_members (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references public.study_groups (id) on delete cascade,
  member_id  uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  joined_at  timestamptz not null default now(),
  unique (group_id, member_id)
);
create index study_group_members_member_idx on public.study_group_members (member_id);

create trigger study_groups_set_updated_at
  before update on public.study_groups
  for each row execute function public.set_updated_at();
create trigger audit_study_groups
  after insert or update or delete on public.study_groups
  for each row execute function public.audit_row_change();
-- Joining/leaving yourself is routine; log only removals by someone else.
create trigger audit_study_group_removals
  after delete on public.study_group_members
  for each row when (old.member_id is distinct from auth.uid())
  execute function public.audit_row_change();

-- Who may start a group / join one.
create or replace function public.can_start_group()
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.is_active_member() or public.has_permission('groups.create')
$$;
revoke execute on function public.can_start_group() from public, anon;
grant execute on function public.can_start_group() to authenticated;

create or replace function public.enforce_study_group_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  moderator boolean := public.has_permission('groups.manage');
begin
  new.course_code := upper(regexp_replace(btrim(new.course_code), '\s+', ' ', 'g'));
  new.title := regexp_replace(btrim(new.title), '\s+', ' ', 'g');
  new.description := nullif(btrim(new.description), '');
  new.discord_url := nullif(btrim(new.discord_url), '');
  if uid is null then return new; end if;  -- server code / SQL

  if tg_op = 'INSERT' then
    new.created_by := uid;
    new.status := 'open';
    if not moderator and (select count(*) from public.study_groups g
                          where g.created_by = uid and g.status = 'open') >= 5 then
      raise exception 'You can run at most 5 open groups at a time';
    end if;
    return new;
  end if;

  new.created_by := old.created_by;
  new.created_at := old.created_at;
  if new.status is distinct from old.status and not moderator then
    raise exception 'Only moderators can hide or unhide groups';
  end if;
  return new;
end;
$$;
create trigger study_groups_enforce
  before insert or update on public.study_groups
  for each row execute function public.enforce_study_group_change();
revoke execute on function public.enforce_study_group_change() from public, anon, authenticated;

-- The creator becomes the first member (definer: a groups.create holder may
-- not be an active member, so the join policy wouldn't let them in).
create or replace function public.study_group_add_creator()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.created_by is not null then
    insert into public.study_group_members (group_id, member_id) values (new.id, new.created_by)
    on conflict do nothing;
  end if;
  return null;
end;
$$;
create trigger study_groups_add_creator
  after insert on public.study_groups
  for each row execute function public.study_group_add_creator();
revoke execute on function public.study_group_add_creator() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.study_groups enable row level security;
alter table public.study_group_members enable row level security;

create policy "study_groups: read"
  on public.study_groups for select to authenticated
  using (
    (status = 'open' and (select public.is_member_or_alumni()))
    or created_by = (select auth.uid())
    or (select public.has_permission('groups.manage'))
  );
create policy "study_groups: create"
  on public.study_groups for insert to authenticated
  with check ((select public.is_active_member()) or (select public.has_permission('groups.create')));
create policy "study_groups: edit own or moderate"
  on public.study_groups for update to authenticated
  using (created_by = (select auth.uid()) or (select public.has_permission('groups.manage')))
  with check (created_by = (select auth.uid()) or (select public.has_permission('groups.manage')));
create policy "study_groups: delete own or moderate"
  on public.study_groups for delete to authenticated
  using (created_by = (select auth.uid()) or (select public.has_permission('groups.manage')));

-- Roster rows are visible wherever the group is (the subquery applies the
-- groups' own RLS).
create policy "study_group_members: read"
  on public.study_group_members for select to authenticated
  using (exists (select 1 from public.study_groups g where g.id = group_id));
create policy "study_group_members: join"
  on public.study_group_members for insert to authenticated
  with check (
    member_id = (select auth.uid())
    and (select public.is_active_member())
    and exists (select 1 from public.study_groups g where g.id = group_id and g.status = 'open')
  );
create policy "study_group_members: leave or remove"
  on public.study_group_members for delete to authenticated
  using (
    member_id = (select auth.uid())
    or (select public.has_permission('groups.manage'))
    or exists (select 1 from public.study_groups g where g.id = group_id and g.created_by = (select auth.uid()))
  );

revoke all on public.study_groups, public.study_group_members from anon, authenticated;
grant select (id, course_code, title, description, status, created_by, created_at, updated_at)
  on public.study_groups to authenticated;
grant insert (course_code, title, description, discord_url) on public.study_groups to authenticated;
grant update (course_code, title, description, discord_url, status) on public.study_groups to authenticated;
grant delete on public.study_groups to authenticated;
grant select on public.study_group_members to authenticated;
grant insert (group_id) on public.study_group_members to authenticated;
grant delete on public.study_group_members to authenticated;

-- ---------------------------------------------------------------------------
-- Read helpers
-- ---------------------------------------------------------------------------

-- Discord invite for members of the group, its creator and moderators.
create or replace function public.study_group_invite(p_group uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select g.discord_url from public.study_groups g
  where g.id = p_group
    and (g.created_by = (select auth.uid())
         or public.has_permission('groups.manage')
         or (g.status = 'open' and exists (select 1 from public.study_group_members m
                                           where m.group_id = g.id and m.member_id = (select auth.uid()))))
$$;
revoke execute on function public.study_group_invite(uuid) from public, anon;
grant execute on function public.study_group_invite(uuid) to authenticated;

-- Members of a group the caller can see: name and avatar, plus department and
-- batch only where the person's profile shows them (migration 009 toggles).
create or replace function public.study_group_roster(p_group uuid)
returns table (
  member_id   uuid,
  full_name   text,
  avatar_url  text,
  department  text,
  batch       text,
  joined_at   timestamptz,
  is_creator  boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare g public.study_groups;
begin
  select * into g from public.study_groups x where x.id = p_group;
  if not found or not (
       (g.status = 'open' and public.is_member_or_alumni())
       or g.created_by = auth.uid()
       or public.has_permission('groups.manage')) then
    raise exception 'Group not found';
  end if;
  return query
    select sm.member_id, p.full_name, p.avatar_url,
           case when p.show_department then mb.department end,
           case when p.show_batch then mb.batch end,
           sm.joined_at, sm.member_id = g.created_by
    from public.study_group_members sm
    join public.profiles p on p.id = sm.member_id
    left join public.members mb on mb.id = sm.member_id
    where sm.group_id = p_group
    order by sm.member_id = g.created_by desc, sm.joined_at;
end;
$$;
revoke execute on function public.study_group_roster(uuid) from public, anon;
grant execute on function public.study_group_roster(uuid) to authenticated;

-- Cards for the list page (security invoker: the tables' RLS applies).
create view public.study_group_cards
with (security_invoker = true) as
  select g.id, g.course_code, g.title, g.description, g.status, g.created_by, g.created_at, g.updated_at,
         public.author_name(g.created_by) as creator_name,
         (select count(*) from public.study_group_members m where m.group_id = g.id)::int as member_count,
         exists (select 1 from public.study_group_members m
                 where m.group_id = g.id and m.member_id = (select auth.uid())) as joined
  from public.study_groups g;
revoke all on public.study_group_cards from anon, authenticated;
grant select on public.study_group_cards to authenticated;

-- author_name() (012) also resolves group creators now.
create or replace function public.author_name(p_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.full_name from public.profiles p
  where p.id = p_id
    and (exists (select 1 from public.announcements a where a.created_by = p_id)
         or exists (select 1 from public.resources r where r.created_by = p_id)
         or exists (select 1 from public.study_groups g where g.created_by = p_id))
$$;
