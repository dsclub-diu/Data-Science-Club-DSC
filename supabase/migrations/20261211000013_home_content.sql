-- 013: home page content
--
-- The overnight brief asked for a gallery_items table and a "gallery" bucket.
-- Migration 005 already has gallery_albums / gallery_photos (with sort_order,
-- caption and an optional event link) and a public "gallery" bucket, so this
-- migration reuses them instead of adding a parallel table. What's new:
--   * home_blocks: editable text for the home page (about, join call-to-action)
--   * site_stats(): public aggregate counts for the about section
--   * event-covers bucket for event cover uploads (events.manage)

-- ---------------------------------------------------------------------------
-- home_blocks
-- ---------------------------------------------------------------------------
create table public.home_blocks (
  id          text primary key check (id ~ '^[a-z][a-z0-9_]{1,39}$'),
  title       text not null check (length(btrim(title)) between 1 and 120),
  body        text not null default '' check (length(body) <= 4000),   -- markdown
  updated_by  uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now()
);

create trigger home_blocks_set_updated_at
  before update on public.home_blocks
  for each row execute function public.set_updated_at();
create trigger audit_home_blocks
  after insert or update or delete on public.home_blocks
  for each row execute function public.audit_row_change();

create or replace function public.stamp_home_block()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then new.updated_by := auth.uid(); end if;
  return new;
end;
$$;
create trigger home_blocks_stamp
  before update on public.home_blocks
  for each row execute function public.stamp_home_block();
revoke execute on function public.stamp_home_block() from public, anon, authenticated;

alter table public.home_blocks enable row level security;
create policy "home_blocks: public read"
  on public.home_blocks for select to anon, authenticated using (true);
-- Content editors are the events.manage holders (the /admin/content page).
create policy "home_blocks: edit"
  on public.home_blocks for update to authenticated
  using ((select public.has_permission('events.manage')))
  with check ((select public.has_permission('events.manage')));

revoke all on public.home_blocks from anon, authenticated;
grant select on public.home_blocks to anon, authenticated;
grant update (title, body) on public.home_blocks to authenticated;

-- Blocks are fixed by the app layout: seeded here, edited but never added or removed by clients.
insert into public.home_blocks (id, title, body) values
  ('about', 'About the club',
   'The Data Science Club at Daffodil International University brings together students who want to learn, build and compete with data. We run hands-on workshops, study circles, Kaggle teams and talks with people working in the field.'),
  ('join_cta', 'Learn data science with us',
   'Membership is open to every DIU student. Apply online, pay the fee by bKash and get your digital member ID card.')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- site_stats(): counts only, safe for anonymous visitors
-- ---------------------------------------------------------------------------
create or replace function public.site_stats()
returns table (members bigint, alumni bigint, events_held bigint, upcoming_events bigint, photos bigint, committee bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*) from public.members where status = 'active'),
    (select count(*) from public.members where status = 'alumni'),
    (select count(*) from public.events where status = 'published' and ends_at < now()),
    (select count(*) from public.events where status = 'published' and ends_at >= now()),
    (select count(*) from public.gallery_photos p join public.gallery_albums a on a.id = p.album_id where a.status = 'published'),
    (select count(distinct t.member_id) from public.committee_terms t join public.positions p on p.id = t.position_id
      where p.active and t.start_date <= (now() at time zone 'Asia/Dhaka')::date
        and (t.end_date is null or t.end_date >= (now() at time zone 'Asia/Dhaka')::date))
$$;
revoke execute on function public.site_stats() from public;
grant execute on function public.site_stats() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- event-covers bucket (public read; writes need events.manage)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-covers', 'event-covers', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
on conflict (id) do nothing;

create policy "event-covers: list (managers)"
  on storage.objects for select to authenticated
  using (bucket_id = 'event-covers' and (select public.has_permission('events.manage')));
create policy "event-covers: upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'event-covers' and (select public.has_permission('events.manage')));
create policy "event-covers: update"
  on storage.objects for update to authenticated
  using (bucket_id = 'event-covers' and (select public.has_permission('events.manage')))
  with check (bucket_id = 'event-covers' and (select public.has_permission('events.manage')));
create policy "event-covers: delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'event-covers' and (select public.has_permission('events.manage')));
