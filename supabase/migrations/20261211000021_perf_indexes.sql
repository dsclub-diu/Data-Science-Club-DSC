-- 021: indexes for columns used in joins and filters
--
-- Found by listing foreign keys with no covering index (the same check as
-- Supabase's "unindexed foreign keys" advisor) and the filters used by pages.
-- All tables are small today; these keep joins, RLS "own rows" checks
-- (created_by = auth.uid()), author lookups and profile deletes (ON DELETE SET
-- NULL scans every referencing table) fast as data grows.
-- `if not exists`, so re-running is harmless.

-- Foreign keys -> profiles
create index if not exists announcements_created_by_idx     on public.announcements (created_by);
create index if not exists resources_created_by_idx         on public.resources (created_by);
create index if not exists resources_reviewed_by_idx        on public.resources (reviewed_by);
create index if not exists events_created_by_idx            on public.events (created_by);
create index if not exists gallery_albums_created_by_idx    on public.gallery_albums (created_by);
create index if not exists gallery_photos_created_by_idx    on public.gallery_photos (created_by);
create index if not exists home_blocks_updated_by_idx       on public.home_blocks (updated_by);
create index if not exists members_approved_by_idx          on public.members (approved_by);
create index if not exists members_payment_verified_by_idx  on public.members (payment_verified_by);
create index if not exists committee_people_created_by_idx  on public.committee_people (created_by);
-- Foreign key -> positions ("equal to" rows on the committee tree)
create index if not exists positions_equal_to_idx           on public.positions (equal_to_position_id) where equal_to_position_id is not null;

-- Filters
-- committee_by_term(label) and past_committee_terms() (grouped by label)
create index if not exists committee_terms_label_idx        on public.committee_terms (term_label, start_date);
-- /admin/audit filters by action, newest first
create index if not exists audit_log_action_created_idx     on public.audit_log (action, created_at desc);
-- Public announcements (audience = 'public'), pinned first, newest first
create index if not exists announcements_public_feed_idx    on public.announcements (pinned desc, published_at desc)
  where status = 'published' and audience = 'public';
