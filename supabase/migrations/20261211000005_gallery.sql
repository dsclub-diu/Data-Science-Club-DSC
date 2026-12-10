-- 005: gallery
--
-- Albums (optionally linked to an event) holding ordered photos.
-- Public reads: published albums and their photos. Drafts, and every write,
-- need the new gallery.manage permission. Changes are audited.
-- Images live in the public "gallery" Storage bucket (uploads need
-- gallery.manage) or at any http(s) URL.

-- ---------- permission ----------
insert into public.permissions (key, description) values
  ('gallery.manage', 'Create and edit gallery albums and photos');

-- Default holders: everyone who can manage events, plus Media & Press and
-- Creative Designer. Super admins can change this in position_permissions.
insert into public.position_permissions (position_id, permission_key)
select p.id, 'gallery.manage'
from public.positions p
where p.name in ('Media & Press Secretary', 'Creative Designer Secretary')
   or exists (select 1 from public.position_permissions pp
              where pp.position_id = p.id and pp.permission_key = 'events.manage');

-- ---------- tables ----------
create table public.gallery_albums (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique
               check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 80),
  title        text not null check (length(title) between 1 and 160),
  description  text check (length(description) <= 2000),
  event_id     uuid references public.events (id) on delete set null,
  taken_on     date,                                  -- when the photos were taken
  status       text not null default 'draft' check (status in ('draft', 'published')),
  created_by   uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

comment on table public.gallery_albums is 'Photo albums. Public when published; drafts for gallery.manage only.';

create index gallery_albums_public_idx on public.gallery_albums (status, taken_on desc);
create index gallery_albums_event_idx on public.gallery_albums (event_id);

create table public.gallery_photos (
  id          uuid primary key default gen_random_uuid(),
  album_id    uuid not null references public.gallery_albums (id) on delete cascade,
  image_url   text not null check (image_url ~ '^https?://'),
  -- Intrinsic size, so the grid can reserve space (no layout shift). Optional.
  width       int check (width > 0),
  height      int check (height > 0),
  alt         text not null check (length(btrim(alt)) between 1 and 300),
  caption     text check (length(caption) <= 300),
  sort_order  int not null default 0,
  created_by  uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check ((width is null) = (height is null))
);

comment on table public.gallery_photos is 'Photos in an album; visible when the album is.';

create index gallery_photos_album_idx on public.gallery_photos (album_id, sort_order, created_at);

create trigger gallery_albums_set_updated_at
  before update on public.gallery_albums
  for each row execute function public.set_updated_at();
create trigger gallery_photos_set_updated_at
  before update on public.gallery_photos
  for each row execute function public.set_updated_at();

create trigger audit_gallery_albums
  after insert or update or delete on public.gallery_albums
  for each row execute function public.audit_row_change();
create trigger audit_gallery_photos
  after insert or update or delete on public.gallery_photos
  for each row execute function public.audit_row_change();

-- ---------- RLS: every policy goes through has_permission() ----------
alter table public.gallery_albums enable row level security;
alter table public.gallery_photos enable row level security;

create policy "gallery_albums: read published or managers"
  on public.gallery_albums for select to anon, authenticated
  using (status = 'published' or (select public.has_permission('gallery.manage')));
create policy "gallery_albums: insert"
  on public.gallery_albums for insert to authenticated
  with check ((select public.has_permission('gallery.manage')));
create policy "gallery_albums: update"
  on public.gallery_albums for update to authenticated
  using ((select public.has_permission('gallery.manage')))
  with check ((select public.has_permission('gallery.manage')));
create policy "gallery_albums: delete"
  on public.gallery_albums for delete to authenticated
  using ((select public.has_permission('gallery.manage')));

create policy "gallery_photos: read if album published or managers"
  on public.gallery_photos for select to anon, authenticated
  using (
    (select public.has_permission('gallery.manage'))
    or exists (select 1 from public.gallery_albums a
               where a.id = album_id and a.status = 'published')
  );
create policy "gallery_photos: insert"
  on public.gallery_photos for insert to authenticated
  with check ((select public.has_permission('gallery.manage')));
create policy "gallery_photos: update"
  on public.gallery_photos for update to authenticated
  using ((select public.has_permission('gallery.manage')))
  with check ((select public.has_permission('gallery.manage')));
create policy "gallery_photos: delete"
  on public.gallery_photos for delete to authenticated
  using ((select public.has_permission('gallery.manage')));

revoke all on public.gallery_albums, public.gallery_photos from anon, authenticated;
grant select on public.gallery_albums, public.gallery_photos to anon;
-- created_by is set by its default; not client-writable.
grant select, delete on public.gallery_albums, public.gallery_photos to authenticated;
grant insert (slug, title, description, event_id, taken_on, status),
      update (slug, title, description, event_id, taken_on, status)
  on public.gallery_albums to authenticated;
grant insert (album_id, image_url, width, height, alt, caption, sort_order),
      update (album_id, image_url, width, height, alt, caption, sort_order)
  on public.gallery_photos to authenticated;

-- ---------- album cards (list page) ----------
-- security_invoker: the caller's RLS applies to every table read here, so this
-- exposes nothing the caller couldn't already select. The linked event is only
-- shown when it is public.
create view public.gallery_album_cards
with (security_invoker = true) as
select
  a.id, a.slug, a.title, a.description, a.taken_on, a.status, a.created_at, a.event_id,
  e.slug  as event_slug,
  e.title as event_title,
  (select count(*)::int from public.gallery_photos p where p.album_id = a.id) as photo_count,
  c.image_url as cover_url, c.alt as cover_alt, c.width as cover_width, c.height as cover_height
from public.gallery_albums a
left join public.events e
  on e.id = a.event_id and e.status in ('published', 'cancelled')
left join lateral (
  select p.image_url, p.alt, p.width, p.height
  from public.gallery_photos p
  where p.album_id = a.id
  order by p.sort_order, p.created_at, p.id
  limit 1
) c on true;

comment on view public.gallery_album_cards is 'Album + cover (first photo) + photo count. Security invoker: RLS applies.';

revoke all on public.gallery_album_cards from anon, authenticated;
grant select on public.gallery_album_cards to anon, authenticated;

-- ---------- Storage bucket for uploads ----------
-- Public bucket: files are readable by URL by anyone. Listing, upserting and
-- writing objects through the API need gallery.manage.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gallery', 'gallery', true, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
on conflict (id) do nothing;

create policy "gallery bucket: list (managers)"
  on storage.objects for select to authenticated
  using (bucket_id = 'gallery' and (select public.has_permission('gallery.manage')));
create policy "gallery bucket: upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'gallery' and (select public.has_permission('gallery.manage')));
create policy "gallery bucket: update"
  on storage.objects for update to authenticated
  using (bucket_id = 'gallery' and (select public.has_permission('gallery.manage')))
  with check (bucket_id = 'gallery' and (select public.has_permission('gallery.manage')));
create policy "gallery bucket: delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'gallery' and (select public.has_permission('gallery.manage')));
