-- 025: indexes for the hottest queries.
--
-- * has_permission() / my_access() / is_current_committee() run on almost every
--   request (RLS policies, layouts): they look up the caller's terms by member
--   and date range. The member index (002) finds the rows; this one also covers
--   the date filter.
-- * claim_email_batch() (mail cron, every 10 min, and the immediate welcome
--   send) scans pending rows by priority/send time; the stuck-row reset scans
--   'sending' rows by locked_at. Partial indexes keep both tiny as sent rows pile up.
-- * set_super_admin() and the super-admin page count/list super admins.

create index if not exists committee_terms_member_dates_idx
  on public.committee_terms (member_id, start_date, end_date)
  where member_id is not null;

create index if not exists email_queue_pending_idx
  on public.email_queue (priority desc, send_after, id)
  where status = 'pending';

create index if not exists email_queue_sending_idx
  on public.email_queue (locked_at)
  where status = 'sending';

create index if not exists profiles_super_admin_idx
  on public.profiles (id)
  where is_super_admin;
