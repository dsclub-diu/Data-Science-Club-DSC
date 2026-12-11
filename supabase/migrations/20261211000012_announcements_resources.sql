-- 012: announcements, learning resources, bulk-email recipients
--
-- Announcements: anyone with announcements.post publishes straight away;
-- announcements.moderate can edit, hide or delete any post. "members"
-- audience posts are visible to active members (plus posters/moderators).
--
-- Resources: anyone with resources.post shares a link; it waits as pending
-- until someone with resources.moderate approves it (moderators' own shares
-- are approved immediately). Approved resources are visible to active and
-- alumni members.

-- Is the caller a member in good standing?
create or replace function public.is_active_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.members where id = (select auth.uid()) and status = 'active')
$$;

create or replace function public.is_member_or_alumni()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.members where id = (select auth.uid()) and status in ('active', 'alumni'))
$$;

-- anon needs execute too: the announcements read policy calls it (returns false without a session).
revoke execute on function public.is_active_member(), public.is_member_or_alumni() from public;
grant execute on function public.is_active_member(), public.is_member_or_alumni() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- announcements
-- ---------------------------------------------------------------------------
create table public.announcements (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (length(btrim(title)) between 3 and 150),
  body          text not null check (length(body) between 1 and 20000),   -- markdown
  audience      text not null default 'public' check (audience in ('public', 'members')),
  pinned        boolean not null default false,
  status        text not null default 'published' check (status in ('published', 'hidden')),
  created_by    uuid default auth.uid() references public.profiles (id) on delete set null,
  published_at  timestamptz not null default now(),
  emailed_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index announcements_feed_idx on public.announcements (status, pinned desc, published_at desc);

create trigger announcements_set_updated_at
  before update on public.announcements
  for each row execute function public.set_updated_at();
create trigger audit_announcements
  after insert or update or delete on public.announcements
  for each row execute function public.audit_row_change();

-- Only moderators may hide/unhide; nobody rewrites authorship.
create or replace function public.enforce_announcement_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then return new; end if;      -- server code
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.emailed_at := null;
    if not public.has_permission('announcements.moderate') then new.status := 'published'; end if;
    return new;
  end if;
  new.created_by := old.created_by;
  new.emailed_at := old.emailed_at;
  if new.status is distinct from old.status and not public.has_permission('announcements.moderate') then
    raise exception 'Only moderators can hide or unhide announcements';
  end if;
  return new;
end;
$$;
create trigger announcements_enforce
  before insert or update on public.announcements
  for each row execute function public.enforce_announcement_change();
revoke execute on function public.enforce_announcement_change() from public, anon, authenticated;

alter table public.announcements enable row level security;

create policy "announcements: read"
  on public.announcements for select to anon, authenticated
  using (
    (status = 'published' and audience = 'public')
    or (status = 'published' and audience = 'members' and (select public.is_active_member()))
    or (select public.has_permission('announcements.moderate'))
    or (created_by = (select auth.uid()) and (select public.has_permission('announcements.post')))
    or (status = 'published' and (select public.has_permission('announcements.post')))
  );
create policy "announcements: post"
  on public.announcements for insert to authenticated
  with check ((select public.has_permission('announcements.post')));
create policy "announcements: edit own or moderate"
  on public.announcements for update to authenticated
  using ((created_by = (select auth.uid()) and (select public.has_permission('announcements.post')))
         or (select public.has_permission('announcements.moderate')))
  with check ((created_by = (select auth.uid()) and (select public.has_permission('announcements.post')))
              or (select public.has_permission('announcements.moderate')));
create policy "announcements: delete own or moderate"
  on public.announcements for delete to authenticated
  using ((created_by = (select auth.uid()) and (select public.has_permission('announcements.post')))
         or (select public.has_permission('announcements.moderate')));

revoke all on public.announcements from anon, authenticated;
grant select on public.announcements to anon, authenticated;
grant insert (title, body, audience, pinned, status) on public.announcements to authenticated;
grant update (title, body, audience, pinned, status) on public.announcements to authenticated;
grant delete on public.announcements to authenticated;

-- Public feed with author names (names only; respects the table's RLS
-- because it runs as the caller).
-- ---------------------------------------------------------------------------
-- resources
-- ---------------------------------------------------------------------------
create table public.resources (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (length(btrim(title)) between 3 and 150),
  url          text not null check (url ~ '^https?://' and length(url) <= 500),
  type         text not null default 'article'
               check (type in ('article', 'video', 'course', 'book', 'dataset', 'tool', 'paper', 'other')),
  tags         text[] not null default '{}' check (cardinality(tags) <= 8),
  description  text check (length(description) <= 500),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_by   uuid default auth.uid() references public.profiles (id) on delete set null,
  reviewed_by  uuid references public.profiles (id) on delete set null,
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index resources_status_idx on public.resources (status, created_at desc);
create index resources_tags_idx on public.resources using gin (tags);

create trigger resources_set_updated_at
  before update on public.resources
  for each row execute function public.set_updated_at();
create trigger audit_resources
  after insert or update or delete on public.resources
  for each row execute function public.audit_row_change();

create or replace function public.enforce_resource_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare moderator boolean := public.has_permission('resources.moderate');
begin
  if auth.uid() is null then return new; end if;
  -- lower-case, trimmed, unique, non-empty tags
  new.tags := coalesce((select array_agg(distinct t) from (select lower(btrim(x)) t from unnest(new.tags) x) s where t <> '' and length(t) <= 30), '{}');
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.status := case when moderator then 'approved' else 'pending' end;
    new.reviewed_by := case when moderator then auth.uid() end;
    new.reviewed_at := case when moderator then now() end;
    return new;
  end if;
  new.created_by := old.created_by;
  if new.status is distinct from old.status then
    if not moderator then raise exception 'Only moderators can approve or reject resources'; end if;
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  elsif not moderator and old.status <> 'pending' then
    raise exception 'Reviewed resources can only be changed by moderators';
  end if;
  return new;
end;
$$;
create trigger resources_enforce
  before insert or update on public.resources
  for each row execute function public.enforce_resource_change();
revoke execute on function public.enforce_resource_change() from public, anon, authenticated;

alter table public.resources enable row level security;

create policy "resources: read"
  on public.resources for select to authenticated
  using (
    (status = 'approved' and ((select public.is_member_or_alumni())
                              or (select public.has_permission('resources.post'))))
    or created_by = (select auth.uid())
    or (select public.has_permission('resources.moderate'))
  );
create policy "resources: share"
  on public.resources for insert to authenticated
  with check ((select public.has_permission('resources.post')));
create policy "resources: edit own pending or moderate"
  on public.resources for update to authenticated
  using ((created_by = (select auth.uid()) and (select public.has_permission('resources.post')))
         or (select public.has_permission('resources.moderate')))
  with check ((created_by = (select auth.uid()) and (select public.has_permission('resources.post')))
              or (select public.has_permission('resources.moderate')));
create policy "resources: delete own pending or moderate"
  on public.resources for delete to authenticated
  using ((created_by = (select auth.uid()) and status = 'pending' and (select public.has_permission('resources.post')))
         or (select public.has_permission('resources.moderate')));

revoke all on public.resources from anon, authenticated;
grant select on public.resources to authenticated;
grant insert (title, url, type, tags, description) on public.resources to authenticated;
grant update (title, url, type, tags, description, status) on public.resources to authenticated;
grant delete on public.resources to authenticated;

-- ---------------------------------------------------------------------------
-- Bulk email recipients (service role only; callers check messages.* first)
-- ---------------------------------------------------------------------------
-- Active (and optionally alumni) members who haven't opted out, optionally
-- filtered by department and/or batch.
create or replace function public.email_recipients(
  p_department text default null, p_batch text default null, p_include_alumni boolean default false
)
returns table (email text, full_name text)
language sql
stable
set search_path = ''
as $$
  select distinct on (lower(pr.email)) pr.email, pr.full_name
  from public.members m
  join public.profiles pr on pr.id = m.id
  where pr.email is not null
    and not pr.email_opt_out
    and (m.status = 'active' or (p_include_alumni and m.status = 'alumni'))
    and (nullif(btrim(p_department), '') is null or lower(m.department) = lower(btrim(p_department)))
    and (nullif(btrim(p_batch), '') is null or m.batch = btrim(p_batch))
  order by lower(pr.email)
$$;
revoke execute on function public.email_recipients(text, text, boolean) from public, anon, authenticated;
grant execute on function public.email_recipients(text, text, boolean) to service_role;

-- Departments/batches present among members, for the segment pickers (needs a messages.* permission).
create or replace function public.member_segments()
returns table (department text, batch text, n bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.has_permission('messages.send_all') or public.has_permission('messages.send_segment')) then
    raise exception 'Not allowed';
  end if;
  return query select m.department, m.batch, count(*) from public.members m
               where m.status in ('active', 'alumni') group by 1, 2 order by 1, 2;
end;
$$;
revoke execute on function public.member_segments() from public, anon;
grant execute on function public.member_segments() to authenticated;

-- ---------------------------------------------------------------------------
-- Feeds with author names (security invoker: the tables' RLS applies)
-- ---------------------------------------------------------------------------
-- Display name of someone who authored an announcement or resource. Returns
-- NULL for anyone else, so it can't be used to look up arbitrary profiles.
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
         or exists (select 1 from public.resources r where r.created_by = p_id))
$$;

revoke execute on function public.author_name(uuid) from public;
grant execute on function public.author_name(uuid) to anon, authenticated;

create view public.announcement_feed
with (security_invoker = true) as
  select a.id, a.title, a.body, a.audience, a.pinned, a.status, a.published_at, a.emailed_at, a.created_by,
         a.updated_at, public.author_name(a.created_by) as author_name
  from public.announcements a;

create view public.resource_feed
with (security_invoker = true) as
  select r.*, public.author_name(r.created_by) as author_name
  from public.resources r;

revoke all on public.announcement_feed, public.resource_feed from anon, authenticated;
grant select on public.announcement_feed to anon, authenticated;
grant select on public.resource_feed to authenticated;
