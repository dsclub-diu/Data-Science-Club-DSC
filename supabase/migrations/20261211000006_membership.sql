-- 006: membership applications
--
-- Signed-in users apply to join (one open application at a time). Holders
-- of members.approve review them; nobody can review their own. Approval
-- stamps profiles.member_since. Applicants can withdraw a pending
-- application and re-apply after a rejection or withdrawal.

-- ---------- profiles.member_since ----------
-- Set only by the approval trigger (not in the profiles UPDATE grant).
alter table public.profiles add column member_since date;

-- ---------- applications ----------
create table public.membership_applications (
  id              uuid primary key default gen_random_uuid(),
  member_id       uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  motivation      text not null check (length(btrim(motivation)) between 10 and 1000),
  interests       text[] not null default '{}'
                  check (interests <@ array['analytics', 'machine-learning', 'deep-learning', 'nlp',
                                            'computer-vision', 'data-engineering', 'visualization',
                                            'competitions', 'research']::text[]),
  accepted_rules  boolean not null check (accepted_rules),
  status          text not null default 'pending'
                  check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  review_note     text check (length(review_note) <= 500),
  reviewed_by     uuid references public.profiles (id) on delete set null,
  reviewed_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

comment on table public.membership_applications is
  'Join requests. Applicant sees own; members.approve reviews (never their own).';

-- At most one open (pending) or accepted (approved) application per person.
create unique index membership_applications_one_open
  on public.membership_applications (member_id) where status in ('pending', 'approved');
create index membership_applications_queue_idx
  on public.membership_applications (status, created_at);

create trigger membership_applications_set_updated_at
  before update on public.membership_applications
  for each row execute function public.set_updated_at();

create trigger audit_membership_applications
  after insert or update or delete on public.membership_applications
  for each row execute function public.audit_row_change();

-- ---------- state machine ----------
-- RLS decides *who* may update a row; this trigger decides *which* changes:
--   applicant (own row):  pending -> withdrawn, nothing else
--   reviewer:             pending -> approved | rejected (+ review_note),
--                         never on their own application
-- Runs for every role except trusted server code (service_role / SQL).
create or replace function public.enforce_application_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    if uid is not null and new.status <> 'pending' then
      raise exception 'New applications must be pending';
    end if;
    return new;
  end if;

  if uid is null then
    -- Server-side / SQL editor: allowed, but still stamp reviews.
    if new.status in ('approved', 'rejected') and old.status is distinct from new.status then
      new.reviewed_at := now();
    end if;
    return new;
  end if;

  if new.member_id <> old.member_id or new.motivation <> old.motivation
     or new.interests <> old.interests or new.accepted_rules <> old.accepted_rules then
    raise exception 'Application details cannot be changed after submitting';
  end if;

  if old.member_id = uid then
    if old.status = 'pending' and new.status = 'withdrawn'
       and new.review_note is not distinct from old.review_note then
      return new;
    end if;
    raise exception 'You can only withdraw your own pending application';
  end if;

  -- Reviewer (RLS already required members.approve to reach this row).
  if old.status <> 'pending' or new.status not in ('approved', 'rejected') then
    raise exception 'Only pending applications can be approved or rejected';
  end if;
  new.reviewed_by := uid;
  new.reviewed_at := now();
  return new;
end;
$$;

create trigger membership_applications_enforce
  before insert or update on public.membership_applications
  for each row execute function public.enforce_application_change();

-- Approval makes the applicant a member. security definer: member_since is
-- not writable by clients.
create or replace function public.apply_membership_decision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    update public.profiles
       set member_since = coalesce(member_since, current_date)
     where id = new.member_id;
  end if;
  return new;
end;
$$;

create trigger membership_applications_decision
  after update of status on public.membership_applications
  for each row execute function public.apply_membership_decision();

revoke execute on function public.enforce_application_change() from public, anon, authenticated;
revoke execute on function public.apply_membership_decision() from public, anon, authenticated;

-- ---------- RLS: every policy goes through has_permission() ----------
alter table public.membership_applications enable row level security;

create policy "membership_applications: read own or reviewers"
  on public.membership_applications for select to authenticated
  using (
    member_id = (select auth.uid())
    or (select public.has_permission('members.approve'))
    or (select public.has_permission('members.view'))
  );

-- Anyone signed in may apply, for themselves only, and not while already a
-- member. (Like editing your own profile, this needs no permission.)
create policy "membership_applications: apply"
  on public.membership_applications for insert to authenticated
  with check (
    member_id = (select auth.uid())
    and not exists (select 1 from public.profiles p
                    where p.id = (select auth.uid()) and p.member_since is not null)
  );

-- Withdraw own (trigger limits to pending -> withdrawn), or review others.
create policy "membership_applications: withdraw own or review"
  on public.membership_applications for update to authenticated
  using (
    member_id = (select auth.uid())
    or ((select public.has_permission('members.approve')) and member_id <> (select auth.uid()))
  )
  with check (
    member_id = (select auth.uid())
    or ((select public.has_permission('members.approve')) and member_id <> (select auth.uid()))
  );

-- No delete policy: applications are kept (and audited).

revoke all on public.membership_applications from anon, authenticated;
grant select on public.membership_applications to authenticated;
grant insert (motivation, interests, accepted_rules) on public.membership_applications to authenticated;
grant update (status, review_note) on public.membership_applications to authenticated;
