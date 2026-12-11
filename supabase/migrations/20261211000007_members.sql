-- 007: members, site settings, bKash payment, approvals
--
-- One members row per profile (members.id = profiles.id). Applicants insert
-- and edit their own row; application fields are editable only while the row
-- is pending or rejected (editing a rejected row re-submits it). Payment
-- verification, approval, rejection, suspension and verify-code rotation
-- happen only through the security definer functions below, which check
-- permissions, refuse to act on the caller's own row, and write audit_log.
--
-- Supersedes membership_applications (migration 006), which is left in place
-- but no longer used by the app.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- 16 uppercase hex chars (64 random bits) from gen_random_uuid(), skipping the
-- fixed version/variant digits.
create or replace function public.random_code16()
returns text
language sql
volatile
set search_path = ''
as $$
  select upper(substr(h, 1, 12) || substr(h, 14, 3) || substr(h, 18, 1))
  from (select replace(gen_random_uuid()::text, '-', '') as h) x
$$;

-- First day of the current month in Dhaka.
create or replace function public.dhaka_month_start()
returns date
language sql
stable
set search_path = ''
as $$
  select date_trunc('month', (now() at time zone 'Asia/Dhaka'))::date
$$;

revoke execute on function public.random_code16() from public, anon;
-- Used by the members.verify_code column default, which runs as the inserting user.
grant execute on function public.random_code16() to authenticated;
revoke execute on function public.dhaka_month_start() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- site_settings (single row)
-- ---------------------------------------------------------------------------
create table public.site_settings (
  id                  boolean primary key default true check (id),
  membership_fee      int  not null default 205 check (membership_fee between 1 and 100000),
  bkash_number        text not null default '01700000000' check (bkash_number ~ '^01[3-9][0-9]{8}$'),
  bkash_account_name  text not null default 'Data Science Club, DIU' check (length(bkash_account_name) between 1 and 80),
  updated_at          timestamptz not null default now()
);
comment on table public.site_settings is 'Single-row club settings (fee, bKash). Public read; positions.manage / super admin write.';

insert into public.site_settings default values;

create trigger site_settings_set_updated_at
  before update on public.site_settings
  for each row execute function public.set_updated_at();
create trigger audit_site_settings
  after update on public.site_settings
  for each row execute function public.audit_row_change();

alter table public.site_settings enable row level security;

-- Public read: the join page shows the fee and the club's bKash number.
create policy "site_settings: public read"
  on public.site_settings for select to anon, authenticated
  using (true);
create policy "site_settings: update"
  on public.site_settings for update to authenticated
  using ((select public.has_permission('positions.manage')))
  with check ((select public.has_permission('positions.manage')));

revoke all on public.site_settings from anon, authenticated;
grant select on public.site_settings to anon, authenticated;
grant update (membership_fee, bkash_number, bkash_account_name) on public.site_settings to authenticated;

-- ---------------------------------------------------------------------------
-- members
-- ---------------------------------------------------------------------------
create table public.members (
  id                   uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  member_code          text unique check (member_code ~ '^DSC-[0-9]{4}-[0-9]{4}$'),
  student_id           text not null unique check (student_id ~ '^[0-9][0-9-]{5,19}$'),
  department           text not null check (length(btrim(department)) between 2 and 60),
  batch                text not null check (batch ~ '^[0-9]{1,3}$'),
  expected_graduation  date not null check (extract(day from expected_graduation) = 1),
  phone                text check (phone ~ '^01[3-9][0-9]{8}$'),
  university_email     text not null check (lower(university_email) ~ '^[a-z0-9._%+-]+@diu\.edu\.bd$'),
  github_linkedin      text check (github_linkedin ~ '^https?://' and length(github_linkedin) <= 300),
  interests            text[] not null default '{}'
                       check (interests <@ array['analytics', 'machine-learning', 'deep-learning', 'nlp',
                                                 'computer-vision', 'data-engineering', 'visualization',
                                                 'competitions', 'research']::text[]),
  photo_url            text check (photo_url ~ '^https?://' and length(photo_url) <= 500),
  status               text not null default 'pending'
                       check (status in ('pending', 'active', 'alumni', 'suspended', 'rejected')),
  rejection_reason     text check (length(rejection_reason) <= 500),
  suspension_reason    text check (length(suspension_reason) <= 500),
  bkash_number         text not null check (bkash_number ~ '^01[3-9][0-9]{8}$'),
  bkash_trxid          text not null check (bkash_trxid ~ '^[A-Z0-9]{8,12}$'),
  fee_amount           int  not null check (fee_amount between 1 and 100000),
  payment_verified_by  uuid references public.profiles (id) on delete set null,
  payment_verified_at  timestamptz,
  verify_code          text not null unique default public.random_code16() check (verify_code ~ '^[A-Z0-9]{16}$'),
  approved_by          uuid references public.profiles (id) on delete set null,
  approved_at          timestamptz,
  consented_at         timestamptz not null default now(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

comment on table public.members is
  'Club membership, one row per profile. Applicant edits own row; approvals via security definer functions only.';

create index members_status_idx on public.members (status, created_at);
-- Not unique on purpose: duplicates are flagged for a human (see member_flags()).
create index members_trxid_idx on public.members (bkash_trxid);

create trigger members_set_updated_at
  before update on public.members
  for each row execute function public.set_updated_at();
create trigger audit_members
  after insert or update or delete on public.members
  for each row execute function public.audit_row_change();

-- Applicant rules. RLS limits plain UPDATEs to the caller's own row; the
-- definer functions below update other people's rows (auth.uid() <> id) and
-- pass straight through.
create or replace function public.enforce_member_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    if uid is not null then
      new.status := 'pending';
      new.member_code := null;
      new.payment_verified_by := null; new.payment_verified_at := null;
      new.approved_by := null; new.approved_at := null;
      new.rejection_reason := null; new.suspension_reason := null;
    end if;
    return new;
  end if;

  if uid is null or uid <> old.id then
    return new; -- definer functions / server code
  end if;

  -- The applicant editing their own row.
  if (new.student_id, new.department, new.batch, new.expected_graduation, new.university_email,
      new.bkash_number, new.bkash_trxid, new.fee_amount)
     is distinct from
     (old.student_id, old.department, old.batch, old.expected_graduation, old.university_email,
      old.bkash_number, old.bkash_trxid, old.fee_amount) then
    if old.status not in ('pending', 'rejected') then
      raise exception 'Application details can only be changed while the application is pending';
    end if;
    if (new.bkash_number, new.bkash_trxid, new.fee_amount) is distinct from
       (old.bkash_number, old.bkash_trxid, old.fee_amount) then
      new.payment_verified_by := null;
      new.payment_verified_at := null;
    end if;
    if old.status = 'rejected' then
      new.status := 'pending'; -- apply again
      new.rejection_reason := null;
      new.payment_verified_by := null;
      new.payment_verified_at := null;
    end if;
  end if;
  return new;
end;
$$;

create trigger members_enforce
  before insert or update on public.members
  for each row execute function public.enforce_member_change();

revoke execute on function public.enforce_member_change() from public, anon, authenticated;

alter table public.members enable row level security;

create policy "members: read own or members.view"
  on public.members for select to authenticated
  using (id = (select auth.uid()) or (select public.has_permission('members.view')));

-- Anyone signed in may apply, for themselves only (like editing your own profile).
create policy "members: apply"
  on public.members for insert to authenticated
  with check (id = (select auth.uid()));

-- Own row only; enforce_member_change() decides which columns may change when.
create policy "members: edit own"
  on public.members for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- No delete policy.

revoke all on public.members from anon, authenticated;
grant select on public.members to authenticated;
grant insert (student_id, department, batch, expected_graduation, phone, university_email,
              github_linkedin, interests, photo_url, bkash_number, bkash_trxid, fee_amount)
  on public.members to authenticated;
grant update (student_id, department, batch, expected_graduation, phone, university_email,
              github_linkedin, interests, photo_url, bkash_number, bkash_trxid, fee_amount)
  on public.members to authenticated;

-- Member codes: DSC-<year>-<NNNN>, a counter per approval year (Dhaka time).
create table public.member_code_counters (
  year        int primary key,
  last_value  int not null
);
alter table public.member_code_counters enable row level security;
revoke all on public.member_code_counters from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Privileged actions
-- ---------------------------------------------------------------------------
create or replace function public.member_status_for(p_expected_graduation date)
returns text
language sql
stable
set search_path = ''
as $$
  select case when p_expected_graduation < public.dhaka_month_start() then 'alumni' else 'active' end
$$;
revoke execute on function public.member_status_for(date) from public, anon, authenticated;

create or replace function public.verify_payment(p_member uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare m public.members;
begin
  if not public.has_permission('members.approve') then raise exception 'Not allowed'; end if;
  if p_member = auth.uid() then raise exception 'You cannot verify your own payment'; end if;
  select * into m from public.members where id = p_member for update;
  if not found then raise exception 'Member not found'; end if;
  if m.status <> 'pending' then raise exception 'Only pending applications can be verified'; end if;
  update public.members
     set payment_verified_by = auth.uid(), payment_verified_at = now()
   where id = p_member;
  perform public.log_audit('members.verify_payment', 'members', p_member::text,
    jsonb_build_object('trxid', m.bkash_trxid, 'amount', m.fee_amount));
end;
$$;

create or replace function public.approve_member(p_member uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.members;
  yr int := extract(year from (now() at time zone 'Asia/Dhaka'))::int;
  n int;
  code text;
  st text;
begin
  if not public.has_permission('members.approve') then raise exception 'Not allowed'; end if;
  if p_member = auth.uid() then raise exception 'You cannot approve your own application'; end if;
  select * into m from public.members where id = p_member for update;
  if not found then raise exception 'Member not found'; end if;
  if m.status <> 'pending' then raise exception 'Only pending applications can be approved'; end if;
  if m.payment_verified_at is null then raise exception 'Verify the payment before approving'; end if;

  insert into public.member_code_counters (year, last_value) values (yr, 1)
  on conflict (year) do update set last_value = public.member_code_counters.last_value + 1
  returning last_value into n;
  code := format('DSC-%s-%s', yr, lpad(n::text, 4, '0'));
  st := public.member_status_for(m.expected_graduation);

  update public.members
     set member_code = code, status = st, approved_by = auth.uid(), approved_at = now(),
         rejection_reason = null
   where id = p_member;
  update public.profiles set member_since = coalesce(member_since, current_date) where id = p_member;
  perform public.log_audit('members.approve', 'members', p_member::text,
    jsonb_build_object('member_code', code, 'status', st));
  return code;
end;
$$;

create or replace function public.reject_member(p_member uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare m public.members;
begin
  if not public.has_permission('members.approve') then raise exception 'Not allowed'; end if;
  if p_member = auth.uid() then raise exception 'You cannot review your own application'; end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then raise exception 'A reason is required'; end if;
  select * into m from public.members where id = p_member for update;
  if not found then raise exception 'Member not found'; end if;
  if m.status <> 'pending' then raise exception 'Only pending applications can be rejected'; end if;
  update public.members set status = 'rejected', rejection_reason = left(btrim(p_reason), 500)
   where id = p_member;
  perform public.log_audit('members.reject', 'members', p_member::text, jsonb_build_object('reason', p_reason));
end;
$$;

create or replace function public.suspend_member(p_member uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare m public.members;
begin
  if not public.has_permission('members.edit') then raise exception 'Not allowed'; end if;
  if p_member = auth.uid() then raise exception 'You cannot suspend yourself'; end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then raise exception 'A reason is required'; end if;
  select * into m from public.members where id = p_member for update;
  if not found then raise exception 'Member not found'; end if;
  if m.status not in ('active', 'alumni') then raise exception 'Only active or alumni members can be suspended'; end if;
  update public.members set status = 'suspended', suspension_reason = left(btrim(p_reason), 500)
   where id = p_member;
  perform public.log_audit('members.suspend', 'members', p_member::text, jsonb_build_object('reason', p_reason));
end;
$$;

create or replace function public.unsuspend_member(p_member uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare m public.members; st text;
begin
  if not public.has_permission('members.edit') then raise exception 'Not allowed'; end if;
  if p_member = auth.uid() then raise exception 'You cannot unsuspend yourself'; end if;
  select * into m from public.members where id = p_member for update;
  if not found then raise exception 'Member not found'; end if;
  if m.status <> 'suspended' then raise exception 'Member is not suspended'; end if;
  st := public.member_status_for(m.expected_graduation);
  update public.members set status = st, suspension_reason = null where id = p_member;
  perform public.log_audit('members.unsuspend', 'members', p_member::text, jsonb_build_object('status', st));
  return st;
end;
$$;

create or replace function public.regenerate_verify_code(p_member uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare code text;
begin
  if not public.has_permission('members.edit') then raise exception 'Not allowed'; end if;
  update public.members set verify_code = public.random_code16() where id = p_member
  returning verify_code into code;
  if code is null then raise exception 'Member not found'; end if;
  perform public.log_audit('members.regenerate_verify_code', 'members', p_member::text, null);
  return code;
end;
$$;

-- Red flags for reviewers: TrxID used by another application, or less than the fee.
create or replace function public.member_flags()
returns table (id uuid, duplicate_trxid boolean, short_payment boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id,
         exists (select 1 from public.members o where o.bkash_trxid = m.bkash_trxid and o.id <> m.id),
         m.fee_amount < s.membership_fee
  from public.members m
  cross join public.site_settings s
  where public.has_permission('members.approve') or public.has_permission('members.view')
$$;

revoke execute on function public.verify_payment(uuid), public.approve_member(uuid),
  public.reject_member(uuid, text), public.suspend_member(uuid, text), public.unsuspend_member(uuid),
  public.regenerate_verify_code(uuid), public.member_flags()
  from public, anon;
grant execute on function public.verify_payment(uuid), public.approve_member(uuid),
  public.reject_member(uuid, text), public.suspend_member(uuid, text), public.unsuspend_member(uuid),
  public.regenerate_verify_code(uuid), public.member_flags()
  to authenticated;

-- ---------------------------------------------------------------------------
-- Nightly alumni refresh (00:05 Asia/Dhaka = 18:05 UTC)
-- ---------------------------------------------------------------------------
create or replace function public.refresh_alumni_status()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare r record; changed int := 0;
begin
  for r in
    select id, status, expected_graduation, public.member_status_for(expected_graduation) as want
    from public.members
    where status in ('active', 'alumni')
      and status <> public.member_status_for(expected_graduation)
    for update
  loop
    update public.members set status = r.want where id = r.id;
    perform public.log_audit('members.auto_status', 'members', r.id::text,
      jsonb_build_object('from', r.status, 'to', r.want, 'expected_graduation', r.expected_graduation));
    changed := changed + 1;
  end loop;
  return changed;
end;
$$;
revoke execute on function public.refresh_alumni_status() from public, anon, authenticated;

do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('dsc-refresh-alumni', '5 18 * * *', 'select public.refresh_alumni_status()');
  else
    raise notice 'pg_cron not available; schedule public.refresh_alumni_status() another way';
  end if;
end
$do$;

-- ---------------------------------------------------------------------------
-- Reviewer and verifier read models
-- ---------------------------------------------------------------------------

-- Highest-ranked current committee position, or null. Used on ID cards and
-- the verify page.
create or replace function public.current_position_of(p_member uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.name
  from public.committee_terms t
  join public.positions p on p.id = t.position_id
  where t.member_id = p_member
    and p.active
    and t.start_date <= current_date
    and (t.end_date is null or t.end_date >= current_date)
  order by p.tier, p.sort_order
  limit 1
$$;
revoke execute on function public.current_position_of(uuid) from public, anon, authenticated;

-- Pending applications with flags, for /ec/approvals. Needs members.approve
-- only (not members.view), so it bypasses members/profiles RLS itself.
create or replace function public.review_queue()
returns table (
  id                  uuid,
  full_name           text,
  email               text,
  photo_url           text,
  student_id          text,
  department          text,
  batch               text,
  expected_graduation date,
  university_email    text,
  phone               text,
  github_linkedin     text,
  interests           text[],
  bkash_number        text,
  bkash_trxid         text,
  fee_amount          int,
  expected_fee        int,
  created_at          timestamptz,
  payment_verified_at timestamptz,
  verified_by_name    text,
  duplicate_trxid     boolean,
  short_payment       boolean,
  is_self             boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('members.approve') then raise exception 'Not allowed'; end if;
  return query
    select m.id, pr.full_name, pr.email, coalesce(m.photo_url, pr.avatar_url), m.student_id, m.department, m.batch,
           m.expected_graduation, m.university_email, m.phone, m.github_linkedin, m.interests,
           m.bkash_number, m.bkash_trxid, m.fee_amount, s.membership_fee, m.created_at, m.payment_verified_at,
           vb.full_name,
           exists (select 1 from public.members o where o.bkash_trxid = m.bkash_trxid and o.id <> m.id),
           m.fee_amount < s.membership_fee,
           m.id = auth.uid()
    from public.members m
    join public.profiles pr on pr.id = m.id
    left join public.profiles vb on vb.id = m.payment_verified_by
    cross join public.site_settings s
    where m.status = 'pending'
    order by m.created_at;
end;
$$;

-- ID card check for /ec/verify: public card fields only. Needs members.view.
create or replace function public.verify_member(p_code text)
returns table (
  full_name           text,
  photo_url           text,
  member_code         text,
  department          text,
  batch               text,
  status              text,
  expected_graduation date,
  position_name       text,
  member_since        date
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('members.view') then raise exception 'Not allowed'; end if;
  return query
    select pr.full_name, coalesce(m.photo_url, pr.avatar_url), m.member_code, m.department, m.batch, m.status,
           m.expected_graduation, public.current_position_of(m.id), pr.member_since
    from public.members m
    join public.profiles pr on pr.id = m.id
    where m.verify_code = upper(btrim(p_code))
      and m.status in ('active', 'alumni', 'suspended');
end;
$$;

revoke execute on function public.review_queue(), public.verify_member(text) from public, anon;
grant execute on function public.review_queue(), public.verify_member(text) to authenticated;
