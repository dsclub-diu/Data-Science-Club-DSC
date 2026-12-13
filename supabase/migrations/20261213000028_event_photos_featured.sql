-- 028: event photos, photo dates, featured photos
--
-- gallery_photos becomes the one table behind the event page's Photos section
-- and the /gallery blocks (no duplicate uploads; deleting a photo removes it
-- from both):
--   * event_id: the event a photo belongs to. Photos in an album linked to an
--     event are backfilled with that event (and new ones get it on insert).
--   * album_id is now optional: a photo with neither album nor event is a
--     "General" photo.
--   * taken_on: every photo has a date. Default on insert: the linked event's
--     (Dhaka) date, else the album's date, else the upload date (Dhaka).
--     Blocks and photos are sorted by it, newest first.
--   * featured_order: not null = shown in /gallery's Featured section, in this
--     order. Set by gallery.manage like every other photo write.
-- Visibility: managers (gallery.manage) see everything; everyone else sees a
-- photo only if its album (if any) is published AND its event (if any) is
-- published.

alter table public.gallery_photos alter column album_id drop not null;
alter table public.gallery_photos
  add column event_id uuid references public.events (id) on delete set null,
  add column taken_on date,
  add column featured_order int;

comment on column public.gallery_photos.event_id is 'Event the photo belongs to (shown on the event page and its gallery block).';
comment on column public.gallery_photos.taken_on is 'When the photo was taken; gallery order (newest first).';
comment on column public.gallery_photos.featured_order is 'Not null = featured on /gallery, ascending order.';

-- backfill: event from the album, date from album / event / upload day
update public.gallery_photos p set event_id = a.event_id
  from public.gallery_albums a where a.id = p.album_id and a.event_id is not null and p.event_id is null;
update public.gallery_photos p set taken_on = coalesce(
    (select a.taken_on from public.gallery_albums a where a.id = p.album_id),
    (select (e.starts_at at time zone 'Asia/Dhaka')::date from public.events e where e.id = p.event_id),
    (p.created_at at time zone 'Asia/Dhaka')::date)
  where p.taken_on is null;

-- Defaults on insert. Security definer: a gallery manager without events.manage
-- may not be able to read a draft event's date through RLS.
create or replace function public.gallery_photo_defaults()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.event_id is null and new.album_id is not null then
    select a.event_id into new.event_id from public.gallery_albums a where a.id = new.album_id;
  end if;
  if new.taken_on is null then
    new.taken_on := coalesce(
      (select (e.starts_at at time zone 'Asia/Dhaka')::date from public.events e where e.id = new.event_id),
      (select a.taken_on from public.gallery_albums a where a.id = new.album_id),
      (now() at time zone 'Asia/Dhaka')::date);
  end if;
  return new;
end;
$$;
revoke execute on function public.gallery_photo_defaults() from public, anon, authenticated;

create trigger gallery_photos_defaults
  before insert on public.gallery_photos
  for each row execute function public.gallery_photo_defaults();

alter table public.gallery_photos alter column taken_on set not null;

-- Deleting an event deletes its own photos (those not also in an album), so they
-- never fall back to "General" and turn public. Definer: whoever may delete the
-- event (events.manage) may not hold gallery.manage. The app removes the files.
create or replace function public.delete_event_photos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.gallery_photos where event_id = old.id and album_id is null;
  return old;
end;
$$;
revoke execute on function public.delete_event_photos() from public, anon, authenticated;

create trigger events_delete_photos
  before delete on public.events
  for each row execute function public.delete_event_photos();

create index gallery_photos_taken_idx on public.gallery_photos (taken_on desc, sort_order, created_at);
create index gallery_photos_event_idx on public.gallery_photos (event_id, taken_on desc);
create index gallery_photos_featured_idx on public.gallery_photos (featured_order) where featured_order is not null;

-- ---------- RLS: public sees photos of published albums/events only ----------
drop policy "gallery_photos: read if album published or managers" on public.gallery_photos;
create policy "gallery_photos: read if album and event published, or managers"
  on public.gallery_photos for select to anon, authenticated
  using (
    (select public.has_permission('gallery.manage'))
    or (
      (album_id is null or exists (select 1 from public.gallery_albums a where a.id = album_id and a.status = 'published'))
      and (event_id is null or exists (select 1 from public.events e where e.id = event_id and e.status = 'published'))
    )
  );

grant insert (event_id, taken_on, featured_order), update (event_id, taken_on, featured_order)
  on public.gallery_photos to authenticated;

-- ---------- photo feed (gallery blocks, event photos, featured) ----------
-- security_invoker: RLS of photos, events and albums applies. public_visible
-- repeats the public rule, so pages can filter explicitly and gallery managers
-- (whom RLS shows everything) never see hidden photos on public pages.
create view public.gallery_photo_feed
with (security_invoker = true) as
select
  p.id, p.image_url, p.width, p.height, p.alt, p.caption, p.taken_on, p.sort_order, p.created_at,
  p.featured_order, p.event_id, p.album_id,
  e.slug as event_slug, e.title as event_title, e.starts_at as event_starts_at, e.all_day as event_all_day,
  a.slug as album_slug, a.title as album_title,
  ((p.album_id is null or a.status = 'published') and (p.event_id is null or e.status = 'published')) as public_visible
from public.gallery_photos p
left join public.events e on e.id = p.event_id
left join public.gallery_albums a on a.id = p.album_id;

comment on view public.gallery_photo_feed is 'Photos + event/album names + public_visible. Security invoker: RLS applies.';

revoke all on public.gallery_photo_feed from anon, authenticated;
grant select on public.gallery_photo_feed to anon, authenticated;

-- ---------- site_stats: count the photos the public can see ----------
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
    (select count(*) from public.gallery_photos p
       left join public.gallery_albums a on a.id = p.album_id
       left join public.events e on e.id = p.event_id
      where (p.album_id is null or a.status = 'published') and (p.event_id is null or e.status = 'published')),
    (select count(distinct coalesce(t.member_id, t.committee_person_id)) from public.committee_terms t join public.positions p on p.id = t.position_id
      where p.active and t.start_date <= (now() at time zone 'Asia/Dhaka')::date
        and (t.end_date is null or t.end_date >= (now() at time zone 'Asia/Dhaka')::date));
$$;
