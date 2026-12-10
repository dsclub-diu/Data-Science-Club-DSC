-- 004: events
--
-- Public reads: published and cancelled events (cancelled ones stay visible
-- so people who planned to attend see the change). Drafts are only visible
-- to events.manage. All writes need events.manage. Changes are audited.

create table public.events (
  id                uuid primary key default gen_random_uuid(),
  slug              text not null unique
                    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 80),
  title             text not null check (length(title) between 1 and 160),
  summary           text check (length(summary) <= 300),       -- one-liner for cards
  description       text,                                      -- plain text; line breaks kept
  starts_at         timestamptz not null,
  ends_at           timestamptz not null,
  location          text,                                      -- e.g. 'DIU Smart City, Room 712'
  online_url        text check (online_url ~ '^https?://'),
  registration_url  text check (registration_url ~ '^https?://'),
  cover_image_url   text check (cover_image_url ~ '^https?://'),
  status            text not null default 'draft'
                    check (status in ('draft', 'published', 'cancelled')),
  created_by        uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (ends_at >= starts_at)
);

comment on table public.events is 'Club events. Public when published/cancelled; drafts for events.manage only.';

create index events_public_time_idx on public.events (status, ends_at);
create index events_starts_idx on public.events (starts_at);

create trigger events_set_updated_at
  before update on public.events
  for each row execute function public.set_updated_at();

create trigger audit_events
  after insert or update or delete on public.events
  for each row execute function public.audit_row_change();

-- RLS: every policy goes through has_permission()
alter table public.events enable row level security;

create policy "events: read public or managers"
  on public.events for select to anon, authenticated
  using (status in ('published', 'cancelled') or (select public.has_permission('events.manage')));

create policy "events: insert"
  on public.events for insert to authenticated
  with check ((select public.has_permission('events.manage')));

create policy "events: update"
  on public.events for update to authenticated
  using ((select public.has_permission('events.manage')))
  with check ((select public.has_permission('events.manage')));

create policy "events: delete"
  on public.events for delete to authenticated
  using ((select public.has_permission('events.manage')));

revoke all on public.events from anon, authenticated;
grant select on public.events to anon;
-- created_by is set by its default; not client-writable.
grant select, delete on public.events to authenticated;
grant insert (slug, title, summary, description, starts_at, ends_at, location, online_url,
              registration_url, cover_image_url, status)
  on public.events to authenticated;
grant update (slug, title, summary, description, starts_at, ends_at, location, online_url,
              registration_url, cover_image_url, status)
  on public.events to authenticated;
