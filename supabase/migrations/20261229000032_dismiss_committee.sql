-- 032: dismiss the whole committee + one thank-you email per person
--
-- dismiss_committee(): super admins only, one transaction. Saves a fixed
-- snapshot of the ticked people (name, copied photo, position, tree row/order),
-- then ends their current terms. Permissions come from current terms, so they
-- stop at once; accounts, member codes, statuses and super admin rights are not
-- touched. No email is queued: it only creates an unsent thank-you draft.
-- restore_committee(): puts the same terms back, until a new committee is added.
--
-- A term counts as current through its end_date, so ending "today" would keep
-- permissions until midnight. Dismissed terms therefore end yesterday; the
-- original dates are kept in the snapshot for restoring.
--
-- Thank-you emails go through email_queue (kind 'thank_you'):
--   * thank_you_recipients allows one queue row per person and per address, so
--     a double click or a second "Send to all" can't add another copy;
--   * begin_email() marks the row just before SMTP. If the server dies or the
--     connection drops after that, nobody knows whether Gmail took the message:
--     the row becomes failed + outcome_unknown and is never sent again.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.dismissed_committees (
  id            uuid primary key default gen_random_uuid(),
  -- Used in /committee?term=<name>, so no URL-breaking characters.
  name          text not null check (name = btrim(name) and length(name) between 2 and 40 and name !~ '[/\\%?#]'),
  start_date    date not null,
  end_date      date not null,
  dismissed_at  timestamptz not null default now(),
  dismissed_by  uuid references public.profiles (id) on delete set null,
  restored_at   timestamptz,
  restored_by   uuid references public.profiles (id) on delete set null,
  check (end_date >= start_date)
);
comment on table public.dismissed_committees is 'Committees dismissed as a group. restored_at set = undone (hidden everywhere).';
create unique index dismissed_committees_name_idx on public.dismissed_committees (lower(name)) where restored_at is null;
create index dismissed_committees_dismissed_by_idx on public.dismissed_committees (dismissed_by);
create index dismissed_committees_restored_by_idx on public.dismissed_committees (restored_by);

create table public.past_committee_members (
  id                    uuid primary key default gen_random_uuid(),
  committee_id          uuid not null references public.dismissed_committees (id) on delete cascade,
  term_id               uuid not null,       -- the committee_terms row it came from (no FK: the snapshot stands alone)
  person_key            uuid not null,       -- profile id or committee_people id at dismissal; one email per key
  member_id             uuid references public.profiles (id) on delete set null,
  committee_person_id   uuid references public.committee_people (id) on delete set null,
  -- Public snapshot
  full_name             text,
  photo_url             text,                -- a copy in avatars/past-committees/ (only the server can write there)
  position_id           uuid,
  position_name         text not null,
  tier                  smallint not null,
  sort_order            integer not null,
  equal_to_position_id  uuid,
  row_tier              smallint not null,
  row_order             integer not null,
  -- Private: the thank-you email and restoring
  email                 text,
  member_code           text,
  original_start_date   date not null,
  original_end_date     date,
  unique (committee_id, term_id)
);
comment on table public.past_committee_members is 'Fixed snapshot of a dismissed committee. Public reads go through committee_by_term() (no email, no member code).';
create index past_committee_members_member_idx on public.past_committee_members (member_id) where member_id is not null;
create index past_committee_members_person_idx on public.past_committee_members (committee_person_id) where committee_person_id is not null;

create table public.thank_you_emails (
  committee_id        uuid primary key references public.dismissed_committees (id) on delete cascade,
  subject             text not null default 'Thank you, {{name}}' check (length(btrim(subject)) between 1 and 200),
  html                text check (length(html) <= 1000000),   -- sanitised by the server before it is stored
  body_text           text,
  file_name           text,
  warnings            text[] not null default '{}',
  version             integer not null default 0,             -- +1 on every change
  previewed_version   integer,                                -- must equal version before sending
  sending_started_at  timestamptz,                            -- set = locked
  updated_by          uuid references public.profiles (id) on delete set null,
  updated_at          timestamptz not null default now()
);
create index thank_you_emails_updated_by_idx on public.thank_you_emails (updated_by);

create table public.thank_you_recipients (
  committee_id  uuid not null references public.dismissed_committees (id) on delete cascade,
  person_key    uuid not null,
  email         text not null,
  queue_id      bigint references public.email_queue (id) on delete set null,
  queued_at     timestamptz not null default now(),
  primary key (committee_id, person_key)
);
create unique index thank_you_recipients_email_idx on public.thank_you_recipients (committee_id, lower(email));
create index thank_you_recipients_queue_idx on public.thank_you_recipients (queue_id);

alter table public.committee_terms
  add column dismissal_id uuid references public.dismissed_committees (id) on delete set null;
comment on column public.committee_terms.dismissal_id is 'Ended by dismissing this committee. Listed from the snapshot, not from here.';
create index committee_terms_dismissal_idx on public.committee_terms (dismissal_id) where dismissal_id is not null;

alter table public.email_queue
  add column smtp_started_at timestamptz,
  add column outcome_unknown boolean not null default false;
comment on column public.email_queue.outcome_unknown is 'The connection failed after sending began: it may have been delivered, so it is never retried.';

-- ---------------------------------------------------------------------------
-- RLS: super admins read; nobody writes directly (functions below only)
-- ---------------------------------------------------------------------------
alter table public.dismissed_committees   enable row level security;
alter table public.past_committee_members enable row level security;
alter table public.thank_you_emails       enable row level security;
alter table public.thank_you_recipients   enable row level security;

create policy "dismissed_committees: read (super admin)"
  on public.dismissed_committees for select to authenticated using ((select public.is_super_admin()));
create policy "past_committee_members: read (super admin)"
  on public.past_committee_members for select to authenticated using ((select public.is_super_admin()));
create policy "thank_you_emails: read (super admin)"
  on public.thank_you_emails for select to authenticated using ((select public.is_super_admin()));
create policy "thank_you_recipients: read (super admin)"
  on public.thank_you_recipients for select to authenticated using ((select public.is_super_admin()));

revoke all on public.dismissed_committees, public.past_committee_members,
              public.thank_you_emails, public.thank_you_recipients from public, anon, authenticated;
grant select on public.dismissed_committees, public.past_committee_members,
                public.thank_you_emails, public.thank_you_recipients to authenticated;
grant select, insert, update, delete on public.dismissed_committees, public.past_committee_members,
                public.thank_you_emails, public.thank_you_recipients to service_role;

-- ---------------------------------------------------------------------------
-- committee_terms triggers
-- ---------------------------------------------------------------------------
-- committee.manage may edit terms directly, but not dismissed ones, and may not
-- mark a term as dismissed. Invoker, so current_user is the caller's role;
-- inside the definer functions below it is the owner.
create or replace function public.protect_dismissed_terms()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if (tg_op <> 'INSERT' and old.dismissal_id is not null)
       or (tg_op <> 'DELETE' and new.dismissal_id is not null) then
      raise exception 'This term belongs to a dismissed committee. A super admin can restore that committee.' using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger committee_terms_protect_dismissed
  before insert or update or delete on public.committee_terms
  for each row execute function public.protect_dismissed_terms();
revoke execute on function public.protect_dismissed_terms() from public, anon, authenticated;

-- Same rules as 002, but dismissed terms neither count as holders nor get checked.
create or replace function public.enforce_position_holders()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pos public.positions%rowtype;
  overlapping integer;
begin
  if new.dismissal_id is not null then
    return new;
  end if;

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
    and t.dismissal_id is null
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

-- ---------------------------------------------------------------------------
-- Dismiss
-- ---------------------------------------------------------------------------
-- p_term_ids: terms to end. p_keep_ids: current terms left alone. Together they
-- must be exactly the current committee, so a change made while the dialog was
-- open is never missed. p_photos: { term id: URL of the copied photo }.
create or replace function public.dismiss_committee(
  p_name text, p_start_date date, p_end_date date,
  p_term_ids uuid[], p_keep_ids uuid[], p_photos jsonb default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  nm text := btrim(coalesce(p_name, ''));
  picked uuid[] := coalesce(p_term_ids, '{}');
  kept uuid[] := coalesce(p_keep_ids, '{}');
  current_ids uuid[];
  yesterday date := current_date - 1;
  cid uuid;
  saved int;
  ended int;
begin
  if not public.is_super_admin() then
    raise exception 'Only super admins can dismiss the committee' using errcode = '42501';
  end if;
  if length(nm) not between 2 and 40 or nm ~ '[/\\%?#]' then
    raise exception 'Enter a committee name of 2 to 40 characters, without / \ %% ? or #.' using errcode = 'P0001';
  end if;
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'Enter a start date and an end date that is not before it.' using errcode = 'P0001';
  end if;
  if cardinality(picked) = 0 then
    raise exception 'Tick at least one person.' using errcode = 'P0001';
  end if;

  -- No term can be added or changed until this transaction ends.
  lock table public.committee_terms in share row exclusive mode;

  select coalesce(array_agg(t.id), '{}') into current_ids
    from public.committee_terms t join public.positions p on p.id = t.position_id
   where p.active and t.start_date <= current_date and (t.end_date is null or t.end_date >= current_date);
  if picked && kept or not (current_ids @> (picked || kept) and (picked || kept) @> current_ids) then
    raise exception 'The committee changed while this was open. Reload the page and check the list again.' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.dismissed_committees d where d.restored_at is null and lower(d.name) = lower(nm))
     or exists (select 1 from public.committee_terms t
                 where t.dismissal_id is null and lower(t.term_label) = lower(nm) and t.id <> all (picked)) then
    raise exception 'Another committee is already called "%". Choose a different name.', nm using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_each_text(coalesce(p_photos, '{}')) f
              where f.value !~ '^https?://[^/]+/storage/v1/object/public/avatars/past-committees/[A-Za-z0-9/_.-]+$') then
    raise exception 'A copied photo has an unexpected address.' using errcode = 'P0001';
  end if;

  insert into public.dismissed_committees (name, start_date, end_date, dismissed_by)
  values (nm, p_start_date, p_end_date, (select auth.uid()))
  returning id into cid;

  -- 1. The snapshot (row_tier/row_order exactly as committee_rows() computes them).
  insert into public.past_committee_members (
    committee_id, term_id, person_key, member_id, committee_person_id, full_name, photo_url,
    position_id, position_name, tier, sort_order, equal_to_position_id, row_tier, row_order,
    email, member_code, original_start_date, original_end_date)
  select cid, t.id, coalesce(t.member_id, t.committee_person_id), t.member_id, t.committee_person_id,
         coalesce(pr.full_name, cp.full_name), p_photos ->> t.id::text,
         p.id, p.name, p.tier, p.sort_order, p.equal_to_position_id,
         coalesce(e.tier, p.tier),
         coalesce(e.sort_order, p.sort_order) * 1000 + case when e.id is null then 0 else p.sort_order end,
         coalesce(pr.email, cp.email), m.member_code, t.start_date, t.end_date
    from public.committee_terms t
    join public.positions p on p.id = t.position_id
    left join public.positions e on e.id = p.equal_to_position_id
    left join public.profiles pr on pr.id = t.member_id
    left join public.members m on m.id = t.member_id
    left join public.committee_people cp on cp.id = t.committee_person_id
   where t.id = any (picked);
  get diagnostics saved = row_count;

  -- 2. End the terms.
  update public.committee_terms
     set dismissal_id = cid, end_date = yesterday, start_date = least(start_date, yesterday)
   where id = any (picked);
  get diagnostics ended = row_count;
  if saved <> cardinality(picked) or ended <> saved then
    raise exception 'Not everyone could be saved, so nothing was changed. Please try again.' using errcode = 'P0001';
  end if;

  -- Nothing above touches super admins; refuse rather than leave the site without one.
  if not exists (select 1 from public.profiles where is_super_admin) then
    raise exception 'The site must keep at least one super admin.' using errcode = 'P0001';
  end if;

  -- 3. An unsent thank-you email.
  insert into public.thank_you_emails (committee_id, updated_by) values (cid, (select auth.uid()));

  perform public.log_audit('committee.dismiss', 'dismissed_committees', cid::text,
    jsonb_build_object('name', nm, 'people', saved, 'kept', cardinality(kept),
                       'start_date', p_start_date, 'end_date', p_end_date, 'term_ids', to_jsonb(picked)));
  return cid;
end;
$$;

-- ---------------------------------------------------------------------------
-- Restore
-- ---------------------------------------------------------------------------
-- Possible until someone is added to a committee that runs on or after the
-- dismissal (recording an older committee doesn't count).
create or replace function public.committee_can_restore(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.dismissed_committees d
    where d.id = p_id and d.restored_at is null
      and not exists (
        select 1 from public.committee_terms t
        where t.created_at > d.dismissed_at
          and t.dismissal_id is distinct from d.id
          and (t.dismissal_id is not null or t.end_date is null or t.end_date >= d.dismissed_at::date)))
$$;

create or replace function public.restore_committee(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  dc public.dismissed_committees%rowtype;
  restored int;
  cancelled int;
begin
  if not public.is_super_admin() then
    raise exception 'Only super admins can restore a committee' using errcode = '42501';
  end if;
  lock table public.committee_terms in share row exclusive mode;
  select * into dc from public.dismissed_committees where id = p_id for update;
  if not found or dc.restored_at is not null then
    raise exception 'This committee was already restored.' using errcode = 'P0001';
  end if;
  if not public.committee_can_restore(p_id) then
    raise exception 'A new committee has been added, so this one can no longer be restored.' using errcode = 'P0001';
  end if;

  update public.committee_terms t
     set dismissal_id = null, start_date = s.original_start_date, end_date = s.original_end_date
    from public.past_committee_members s
   where s.committee_id = p_id and s.term_id = t.id and t.dismissal_id = p_id;
  get diagnostics restored = row_count;
  if restored = 0 then
    raise exception 'None of the terms exist any more, so there is nothing to restore.' using errcode = 'P0001';
  end if;

  -- Thank-you emails still waiting must not go out. (Sent ones can't be recalled.)
  delete from public.email_queue q
   using public.thank_you_recipients r
   where r.committee_id = p_id and q.id = r.queue_id and q.status = 'pending';
  get diagnostics cancelled = row_count;

  update public.dismissed_committees set restored_at = now(), restored_by = (select auth.uid()) where id = p_id;
  perform public.log_audit('committee.restore', 'dismissed_committees', p_id::text,
    jsonb_build_object('name', dc.name, 'people', restored, 'emails_cancelled', cancelled));
  return jsonb_build_object('people', restored, 'emails_cancelled', cancelled);
end;
$$;

-- Dismissed committees for /admin/committee.
create or replace function public.dismissed_committees_admin()
returns table (id uuid, name text, start_date date, end_date date, dismissed_at timestamptz, people int,
               can_restore boolean, has_email boolean, emails_total int, emails_sent int, emails_failed int)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_super_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query
    select d.id, d.name, d.start_date, d.end_date, d.dismissed_at,
           (select count(*)::int from public.past_committee_members s where s.committee_id = d.id),
           public.committee_can_restore(d.id),
           exists (select 1 from public.thank_you_emails e where e.committee_id = d.id and e.html is not null),
           (select count(*)::int from public.thank_you_recipients r where r.committee_id = d.id),
           (select count(*)::int from public.thank_you_recipients r join public.email_queue q on q.id = r.queue_id
             where r.committee_id = d.id and q.status = 'sent'),
           (select count(*)::int from public.thank_you_recipients r join public.email_queue q on q.id = r.queue_id
             where r.committee_id = d.id and q.status = 'failed')
      from public.dismissed_committees d
     where d.restored_at is null
     order by d.dismissed_at desc;
end;
$$;

revoke execute on function public.dismiss_committee(text, date, date, uuid[], uuid[], jsonb),
  public.restore_committee(uuid), public.dismissed_committees_admin(), public.committee_can_restore(uuid)
  from public, anon, authenticated;
grant execute on function public.dismiss_committee(text, date, date, uuid[], uuid[], jsonb),
  public.restore_committee(uuid), public.dismissed_committees_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- Read models: dismissed terms come from the snapshot only
-- ---------------------------------------------------------------------------
create or replace function public.committee_rows(p_term_label text)
returns table (
  term_id uuid, term_label text, start_date date, end_date date, position_id uuid, position_name text,
  tier smallint, sort_order integer, equal_to_position_id uuid, row_tier smallint, row_order integer,
  full_name text, avatar_url text, department text, batch text, email text, linkedin text, phone text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    t.id, t.term_label, t.start_date, t.end_date,
    p.id, p.name, p.tier, p.sort_order, p.equal_to_position_id,
    coalesce(e.tier, p.tier),
    coalesce(e.sort_order, p.sort_order) * 1000 + case when e.id is null then 0 else p.sort_order end,
    coalesce(pr.full_name, cp.full_name),
    case when cp.id is not null then cp.photo_url else coalesce(m.photo_url, pr.avatar_url) end,
    case when cp.id is not null then cp.department when pr.show_department then coalesce(m.department, pr.department) end,
    case when cp.id is not null then cp.batch when pr.show_batch then coalesce(m.batch, pr.batch) end,
    case when cp.id is null and pr.show_email then pr.email end,
    case when cp.id is not null then cp.linkedin_url when pr.show_linkedin then m.github_linkedin end,
    case when cp.id is null and pr.show_phone then coalesce(m.phone, pr.phone) end
  from public.committee_terms t
  join public.positions p on p.id = t.position_id
  left join public.positions e on e.id = p.equal_to_position_id
  left join public.profiles pr on pr.id = t.member_id
  left join public.members m on m.id = t.member_id
  left join public.committee_people cp on cp.id = t.committee_person_id
  where (pr.id is not null or cp.id is not null)
    and t.dismissal_id is null
    and case
          when p_term_label is null then   -- current committee
            p.active and t.start_date <= current_date and (t.end_date is null or t.end_date >= current_date)
          else t.term_label = p_term_label
        end
  order by 10, 11, 12 nulls last, t.start_date;
$$;

-- A past committee by label: a dismissed committee's snapshot, else its terms.
create or replace function public.committee_by_term(p_term_label text)
returns table (
  term_id uuid, term_label text, start_date date, end_date date, position_id uuid, position_name text,
  tier smallint, sort_order integer, equal_to_position_id uuid, row_tier smallint, row_order integer,
  full_name text, avatar_url text, department text, batch text, email text, linkedin text, phone text
)
language sql
stable
security definer
set search_path = ''
as $$
  select x.*
  from (
    select s.id, d.name, d.start_date, d.end_date, s.position_id, s.position_name,
           s.tier, s.sort_order, s.equal_to_position_id, s.row_tier, s.row_order,
           s.full_name, s.photo_url, null::text, null::text, null::text, null::text, null::text
      from public.dismissed_committees d
      join public.past_committee_members s on s.committee_id = d.id
     where d.restored_at is null and d.name = btrim(p_term_label)
    union all
    select r.*
      from public.committee_rows(btrim(p_term_label)) r
     where btrim(p_term_label) <> ''   -- also false for NULL: NULL would mean the current committee
       and not exists (select 1 from public.dismissed_committees d where d.restored_at is null and d.name = btrim(p_term_label))
  ) x
  order by 10, 11, 12 nulls last;
$$;

create or replace function public.past_committee_terms()
returns table (term_label text, start_date date, end_date date, people int)
language sql
stable
security definer
set search_path = ''
as $$
  select x.*
  from (
    select d.name, d.start_date, d.end_date,
           (select count(*)::int from public.past_committee_members s where s.committee_id = d.id)
      from public.dismissed_committees d
     where d.restored_at is null
    union all
    select t.term_label, min(t.start_date), max(t.end_date), count(*)::int
      from public.committee_terms t
     where t.dismissal_id is null
       and not exists (select 1 from public.dismissed_committees d where d.restored_at is null and d.name = t.term_label)
     group by t.term_label
    having bool_and(t.end_date is not null and t.end_date < current_date)
  ) x
  order by 2 desc;
$$;

create or replace function public.committee_terms_admin()
returns table (
  id uuid, member_id uuid, committee_person_id uuid, full_name text, email text, position_id uuid, position_name text,
  tier smallint, position_active boolean, term_label text, start_date date, end_date date,
  is_current boolean, can_edit boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('committee.manage') then raise exception 'Not allowed'; end if;
  return query
    select t.id, t.member_id, t.committee_person_id, coalesce(pr.full_name, cp.full_name), coalesce(pr.email, cp.email),
           p.id, p.name, p.tier, p.active, t.term_label, t.start_date, t.end_date,
           t.start_date <= current_date and (t.end_date is null or t.end_date >= current_date),
           public.term_target_allowed(t.member_id, t.position_id)
    from public.committee_terms t
    join public.positions p on p.id = t.position_id
    left join public.profiles pr on pr.id = t.member_id
    left join public.committee_people cp on cp.id = t.committee_person_id
    where t.dismissal_id is null
    order by t.start_date desc, p.tier, p.sort_order, coalesce(pr.full_name, cp.full_name);
end;
$$;

-- ---------------------------------------------------------------------------
-- Mail queue: at most one delivery attempt with an unknown outcome (thank_you)
-- ---------------------------------------------------------------------------
create or replace function public.claim_email_batch(p_daily_limit int, p_max int default 50)
returns setof public.email_queue
language plpgsql
set search_path = ''
as $$
declare n int;
begin
  -- Sending had begun when the run died: it may have arrived, so never send it again.
  update public.email_queue
     set status = 'failed', outcome_unknown = true, locked_at = null,
         last_error = 'The server stopped while sending, so this may have been delivered. Not sent again.'
   where status = 'sending' and kind = 'thank_you' and smtp_started_at is not null
     and locked_at < now() - interval '15 minutes';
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

-- Called right before SMTP. False = another run already started this one.
create or replace function public.begin_email(p_id bigint)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  update public.email_queue set smtp_started_at = now()
   where id = p_id and status = 'sending' and smtp_started_at is null;
  return found;
end;
$$;

create or replace function public.finish_email(p_id bigint, p_error text default null)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_error is null then
    update public.email_queue
       set status = 'sent', sent_at = now(), locked_at = null, last_error = null, outcome_unknown = false
     where id = p_id;
  else
    update public.email_queue
       set status = case when attempts >= 3 then 'failed' else 'pending' end,
           send_after = now() + case attempts when 1 then interval '5 minutes' else interval '30 minutes' end,
           locked_at = null,
           smtp_started_at = null,
           last_error = left(p_error, 1000)
     where id = p_id;
  end if;
end;
$$;

create or replace function public.finish_email_unknown(p_id bigint, p_error text)
returns void
language sql
set search_path = ''
as $$
  update public.email_queue
     set status = 'failed', outcome_unknown = true, locked_at = null, last_error = left(p_error, 1000)
   where id = p_id;
$$;

-- ---------------------------------------------------------------------------
-- Thank-you email (server only: the server sanitises the HTML and renders each
-- copy; p_actor must be a super admin)
-- ---------------------------------------------------------------------------
create or replace function public.lock_thank_you(p_actor uuid, p_committee uuid)
returns public.thank_you_emails
language plpgsql
set search_path = ''
as $$
declare e public.thank_you_emails%rowtype;
begin
  if not exists (select 1 from public.profiles where id = p_actor and is_super_admin) then
    raise exception 'Only super admins can do this' using errcode = '42501';
  end if;
  -- Lock the committee first (as restore_committee does), so restoring and sending can't overlap.
  perform 1 from public.dismissed_committees where id = p_committee and restored_at is null for update;
  if not found then raise exception 'This committee was restored or no longer exists.' using errcode = 'P0001'; end if;
  select * into e from public.thank_you_emails where committee_id = p_committee for update;
  if not found then raise exception 'This committee has no thank-you email.' using errcode = 'P0001'; end if;
  return e;
end;
$$;

-- NULL p_subject / p_html = leave as is.
create or replace function public.save_thank_you(
  p_actor uuid, p_committee uuid, p_subject text default null, p_html text default null,
  p_text text default null, p_file_name text default null, p_warnings text[] default '{}'
)
returns integer
language plpgsql
set search_path = ''
as $$
declare e public.thank_you_emails%rowtype; v int;
begin
  e := public.lock_thank_you(p_actor, p_committee);
  if e.sending_started_at is not null then
    raise exception 'Sending has started, so the email can no longer be changed.' using errcode = 'P0001';
  end if;
  update public.thank_you_emails set
      subject   = coalesce(btrim(p_subject), subject),
      html      = coalesce(p_html, html),
      body_text = case when p_html is null then body_text else p_text end,
      file_name = case when p_html is null then file_name else p_file_name end,
      warnings  = case when p_html is null then warnings else coalesce(p_warnings, '{}') end,
      version = version + 1, updated_by = p_actor, updated_at = now()
   where committee_id = p_committee
   returning version into v;
  perform public.log_audit_as(p_actor, 'thank_you.save', 'dismissed_committees', p_committee::text,
    jsonb_build_object('subject', coalesce(btrim(p_subject), e.subject), 'file', p_file_name));
  return v;
end;
$$;

create or replace function public.mark_thank_you_previewed(p_actor uuid, p_committee uuid, p_version int)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform public.lock_thank_you(p_actor, p_committee);
  update public.thank_you_emails set previewed_version = p_version
   where committee_id = p_committee and version = p_version and html is not null;
end;
$$;

-- One row per person. Email: their current address, else the one at dismissal.
create or replace function public.thank_you_people(p_committee uuid)
returns table (person_key uuid, full_name text, position_name text, member_code text, email text, opted_out boolean,
               was_queued boolean, status text, attempts int, outcome_unknown boolean, last_error text, sent_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select g.person_key, g.full_name, g.position_name, g.member_code,
         coalesce(r.email, case when g.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(g.email) <= 320 then g.email end),
         g.opted_out, r.person_key is not null, q.status, q.attempts, coalesce(q.outcome_unknown, false), q.last_error, q.sent_at
  from (
    select s.person_key, min(s.full_name) as full_name,
           string_agg(s.position_name, ' & ' order by s.row_tier, s.row_order) as position_name,
           min(s.member_code) as member_code,
           min(coalesce(pr.email, cp.email, s.email)) as email,
           coalesce(bool_or(pr.email_opt_out), false) as opted_out,
           min(s.row_tier) as row_tier, min(s.row_order) as row_order
      from public.past_committee_members s
      left join public.profiles pr on pr.id = s.member_id
      left join public.committee_people cp on cp.id = s.committee_person_id
     where s.committee_id = p_committee
     group by s.person_key
  ) g
  left join public.thank_you_recipients r on r.committee_id = p_committee and r.person_key = g.person_key
  left join public.email_queue q on q.id = r.queue_id
  order by g.row_tier, g.row_order, g.full_name;
$$;

-- p_items: [{ person_key, email, subject, html, body_text }], rendered from p_version.
create or replace function public.queue_thank_you(p_actor uuid, p_committee uuid, p_version int, p_items jsonb)
returns integer
language plpgsql
set search_path = ''
as $$
declare e public.thank_you_emails%rowtype; it record; qid bigint; n int := 0;
begin
  e := public.lock_thank_you(p_actor, p_committee);
  if e.html is null then raise exception 'Upload the email first.' using errcode = 'P0001'; end if;
  if e.version <> p_version or e.previewed_version is distinct from e.version then
    raise exception 'The email changed since the last preview. Preview it again before sending.' using errcode = 'P0001';
  end if;
  for it in
    select * from jsonb_to_recordset(p_items) as x(person_key uuid, email text, subject text, html text, body_text text)
  loop
    if not exists (select 1 from public.past_committee_members s where s.committee_id = p_committee and s.person_key = it.person_key) then
      raise exception 'Someone on the list is not in this committee.' using errcode = 'P0001';
    end if;
    -- Already queued (same person or same address): skip, never a second copy.
    insert into public.thank_you_recipients (committee_id, person_key, email)
    values (p_committee, it.person_key, it.email) on conflict do nothing;
    if not found then continue; end if;
    insert into public.email_queue (to_address, subject, html, text, kind, priority, created_by)
    values (it.email, it.subject, it.html, it.body_text, 'thank_you', 0, p_actor)
    returning id into qid;
    update public.thank_you_recipients set queue_id = qid where committee_id = p_committee and person_key = it.person_key;
    n := n + 1;
  end loop;
  if n > 0 then
    update public.thank_you_emails set sending_started_at = coalesce(sending_started_at, now()) where committee_id = p_committee;
    perform public.log_audit_as(p_actor, 'thank_you.send', 'dismissed_committees', p_committee::text, jsonb_build_object('recipients', n));
  end if;
  return n;
end;
$$;

-- Put definite failures back in the queue (the same row, so still one copy).
create or replace function public.retry_thank_you(p_actor uuid, p_committee uuid)
returns integer
language plpgsql
set search_path = ''
as $$
declare n int;
begin
  perform public.lock_thank_you(p_actor, p_committee);
  update public.email_queue q
     set status = 'pending', attempts = 0, send_after = now(), smtp_started_at = null, locked_at = null
    from public.thank_you_recipients r
   where r.committee_id = p_committee and q.id = r.queue_id and q.status = 'failed' and not q.outcome_unknown;
  get diagnostics n = row_count;
  if n > 0 then
    perform public.log_audit_as(p_actor, 'thank_you.retry', 'dismissed_committees', p_committee::text, jsonb_build_object('recipients', n));
  end if;
  return n;
end;
$$;

revoke execute on function public.begin_email(bigint), public.finish_email_unknown(bigint, text),
  public.lock_thank_you(uuid, uuid), public.save_thank_you(uuid, uuid, text, text, text, text, text[]),
  public.mark_thank_you_previewed(uuid, uuid, int), public.thank_you_people(uuid),
  public.queue_thank_you(uuid, uuid, int, jsonb), public.retry_thank_you(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.begin_email(bigint), public.finish_email_unknown(bigint, text),
  public.lock_thank_you(uuid, uuid), public.save_thank_you(uuid, uuid, text, text, text, text, text[]),
  public.mark_thank_you_previewed(uuid, uuid, int), public.thank_you_people(uuid),
  public.queue_thank_you(uuid, uuid, int, jsonb), public.retry_thank_you(uuid, uuid)
  to service_role;
