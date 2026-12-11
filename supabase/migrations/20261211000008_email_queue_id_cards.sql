-- 008: outgoing email queue (server only) and the private id-cards bucket
--
-- Server code enqueues mail with the secret key after checking permissions;
-- /api/cron/send-mail drains the queue over SMTP, at most DAILY_SEND_LIMIT
-- per Dhaka day, highest priority first, 3 attempts with backoff.
-- No client role can read or write the queue.

create table public.email_queue (
  id           bigint generated always as identity primary key,
  to_address   text not null check (to_address ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(to_address) <= 320),
  subject      text not null check (length(subject) between 1 and 300),
  html         text not null,
  text         text,
  -- [{ "filename": "...", "contentType": "image/png", "bucket": "id-cards", "path": "..." }]
  attachments  jsonb not null default '[]' check (jsonb_typeof(attachments) = 'array'),
  kind         text not null default 'other',          -- welcome | rejection | card_reissued | digest | announcement | bulk | test
  priority     int not null default 0,                 -- higher first: 10 transactional, 5 digest, 0 bulk
  status       text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts     int not null default 0,
  last_error   text,
  send_after   timestamptz not null default now(),
  locked_at    timestamptz,
  sent_at      timestamptz,
  created_by   uuid,
  created_at   timestamptz not null default now()
);

comment on table public.email_queue is 'Outgoing mail. Server only (secret key); drained by /api/cron/send-mail.';

create index email_queue_ready_idx on public.email_queue (priority desc, send_after, id) where status = 'pending';
create index email_queue_sent_idx on public.email_queue (sent_at) where status = 'sent';
create index email_queue_kind_idx on public.email_queue (kind, created_at);

alter table public.email_queue enable row level security;
revoke all on public.email_queue from public, anon, authenticated;
-- (no policies: only service_role, which bypasses RLS, can touch it)

-- Start of today in Dhaka, as an instant.
create or replace function public.dhaka_day_start()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka'
$$;

-- Emails sent so far today (Dhaka).
create or replace function public.email_sent_today()
returns int
language sql
stable
set search_path = ''
as $$
  select count(*)::int from public.email_queue where status = 'sent' and sent_at >= public.dhaka_day_start()
$$;

-- Lock and return the next batch, respecting the daily limit. Rows stuck in
-- 'sending' for 15+ minutes (crashed run) go back to pending first.
create or replace function public.claim_email_batch(p_daily_limit int, p_max int default 50)
returns setof public.email_queue
language plpgsql
set search_path = ''
as $$
declare n int;
begin
  update public.email_queue set status = 'pending', locked_at = null
   where status = 'sending' and locked_at < now() - interval '15 minutes';
  n := least(p_max, greatest(p_daily_limit - public.email_sent_today(), 0));
  if n = 0 then return; end if;
  return query
    update public.email_queue q set status = 'sending', locked_at = now(), attempts = q.attempts + 1
     where q.id in (
       select id from public.email_queue
        where status = 'pending' and send_after <= now()
        order by priority desc, send_after, id
        limit n
        for update skip locked)
    returning q.*;
end;
$$;

-- Record the outcome of one send. Failures retry after 5, then 30 minutes;
-- the third failure is final.
create or replace function public.finish_email(p_id bigint, p_error text default null)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_error is null then
    update public.email_queue set status = 'sent', sent_at = now(), locked_at = null, last_error = null where id = p_id;
  else
    update public.email_queue
       set status = case when attempts >= 3 then 'failed' else 'pending' end,
           send_after = now() + case attempts when 1 then interval '5 minutes' else interval '30 minutes' end,
           locked_at = null,
           last_error = left(p_error, 1000)
     where id = p_id;
  end if;
end;
$$;

-- Emails of everyone who currently holds a permission (active terms in
-- active positions) plus super admins. For the approver digest.
create or replace function public.permission_holder_emails(p_permission text)
returns table (email text, full_name text)
language sql
stable
set search_path = ''
as $$
  select distinct pr.email, pr.full_name
  from public.profiles pr
  where pr.email is not null
    and (pr.is_super_admin or exists (
      select 1
      from public.committee_terms t
      join public.positions p on p.id = t.position_id
      join public.position_permissions pp on pp.position_id = p.id
      where t.member_id = pr.id and p.active and pp.permission_key = p_permission
        and t.start_date <= current_date and (t.end_date is null or t.end_date >= current_date)))
$$;

revoke execute on function public.dhaka_day_start(), public.email_sent_today(), public.claim_email_batch(int, int),
  public.finish_email(bigint, text), public.permission_holder_emails(text)
  from public, anon, authenticated;
grant execute on function public.dhaka_day_start(), public.email_sent_today(), public.claim_email_batch(int, int),
  public.finish_email(bigint, text), public.permission_holder_emails(text)
  to service_role;

-- ---------------------------------------------------------------------------
-- ID cards (Step 4): private bucket, one PNG per member at <member id>/card.png
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('id-cards', 'id-cards', false, 2097152, array['image/png'])
on conflict (id) do nothing;

-- Members read their own card; members.view can read any. Writes are server
-- only (secret key), so there are no insert/update/delete policies.
create policy "id-cards: read own or members.view"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'id-cards'
    and (name like ((select auth.uid())::text || '/%') or (select public.has_permission('members.view')))
  );

-- When the card was last generated, and from which inputs (so the app can
-- tell when it needs regenerating).
alter table public.members
  add column card_path         text,
  add column card_generated_at timestamptz,
  add column card_fingerprint  text;
