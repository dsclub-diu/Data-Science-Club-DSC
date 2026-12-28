-- 031: importing existing members (no application form, no payment, no email)
--
-- The current committee is imported by scripts/import-committee. Those people
-- never filled in the join form, so some application fields are unknown:
--
--   * expected_graduation may be NULL when manual_status says what the member
--     is ('active' | 'alumni'). manual_status is a fixed status: the nightly
--     refresh_alumni_status() skips those rows, and unsuspending restores it.
--     Entering a graduation month later (admin_update_member) clears it, and the
--     status follows the date again.
--   * fee_waived = true: no bKash payment was asked for; the payment columns may
--     be NULL. consented_at is NULL: they haven't ticked the form's consent box.
--
-- Applicants can't set fee_waived or manual_status (no column grants), so the
-- join form still needs every field.
--
-- import_committee_member(): one person, one transaction, secret key only.
-- Calling it again with the same input changes nothing.

-- ---------------------------------------------------------------------------
-- members: optional fields for imported people
-- ---------------------------------------------------------------------------
alter table public.members
  add column manual_status text check (manual_status in ('active', 'alumni')),
  add column fee_waived boolean not null default false,
  alter column expected_graduation drop not null,
  alter column bkash_number drop not null,
  alter column bkash_trxid drop not null,
  alter column fee_amount drop not null,
  alter column consented_at drop not null,
  add constraint members_graduation_or_manual_status
    check (expected_graduation is not null or manual_status is not null),
  add constraint members_payment_or_waived
    check (fee_waived or num_nulls(bkash_number, bkash_trxid, fee_amount) = 0);

comment on column public.members.manual_status is 'Fixed active/alumni status (imported members): the nightly graduation job skips the row. NULL = status follows expected_graduation.';
comment on column public.members.fee_waived is 'No membership payment was required (imported members).';

-- ---------------------------------------------------------------------------
-- Status rules: manual_status wins over the graduation date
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
      and manual_status is null
      and expected_graduation is not null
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
  st := coalesce(m.manual_status, public.member_status_for(m.expected_graduation));
  update public.members set status = st, suspension_reason = null where id = p_member;
  perform public.log_audit('members.unsuspend', 'members', p_member::text, jsonb_build_object('status', st));
  return st;
end;
$$;

-- As in 014, plus: the graduation month may stay empty for a member who has none.
create or replace function public.admin_update_member(
  p_member_id       uuid,
  p_student_id      text,
  p_department      text,
  p_batch           text,
  p_graduation_date date
)
returns text  -- the member's status afterwards
language plpgsql
security definer
set search_path = ''
as $$
declare
  m        public.members;
  sid      text := regexp_replace(coalesce(p_student_id, ''), '\s', '', 'g');
  dept     text := regexp_replace(btrim(coalesce(p_department, '')), '\s+', ' ', 'g');
  bat      text := btrim(coalesce(p_batch, ''));
  grad     date := date_trunc('month', p_graduation_date)::date;
  manual   text;
  st       text;
  changes  jsonb := '{}';
begin
  if not public.has_permission('members.edit') then raise exception 'Not allowed'; end if;
  if p_member_id = auth.uid() then raise exception 'You cannot edit your own membership record'; end if;
  if sid !~ '^[0-9][0-9-]{5,19}$' then raise exception 'Invalid student ID'; end if;
  if length(dept) not between 2 and 60 then raise exception 'Department must be 2–60 characters'; end if;
  if bat !~ '^[0-9]{1,3}$' then raise exception 'Batch must be a number'; end if;
  if extract(year from grad) not between 2000 and extract(year from current_date) + 8 then
    raise exception 'Pick a realistic graduation month';
  end if;

  select * into m from public.members where id = p_member_id for update;
  if not found then raise exception 'Member not found'; end if;
  if grad is null and m.expected_graduation is not null then raise exception 'Expected graduation is required'; end if;

  if sid is distinct from m.student_id then
    if exists (select 1 from public.members where student_id = sid and id <> p_member_id) then
      raise exception 'That student ID belongs to another member';
    end if;
    changes := changes || jsonb_build_object('student_id', jsonb_build_object('from', m.student_id, 'to', sid));
  end if;
  if dept is distinct from m.department then
    changes := changes || jsonb_build_object('department', jsonb_build_object('from', m.department, 'to', dept));
  end if;
  if bat is distinct from m.batch then
    changes := changes || jsonb_build_object('batch', jsonb_build_object('from', m.batch, 'to', bat));
  end if;
  manual := m.manual_status;
  if grad is distinct from m.expected_graduation then
    changes := changes || jsonb_build_object('expected_graduation', jsonb_build_object('from', m.expected_graduation, 'to', grad));
    manual := null; -- a known date takes over from the fixed status
  end if;

  st := case when m.status in ('active', 'alumni') then coalesce(manual, public.member_status_for(grad)) else m.status end;
  if changes = '{}' then return m.status; end if;
  if st is distinct from m.status then
    changes := changes || jsonb_build_object('status', jsonb_build_object('from', m.status, 'to', st));
  end if;

  update public.members
     set student_id = sid, department = dept, batch = bat, expected_graduation = grad, manual_status = manual, status = st
   where id = p_member_id;
  perform public.log_audit('members.edit_details', 'members', p_member_id::text, changes);
  return st;
end;
$$;

-- ---------------------------------------------------------------------------
-- Title-only terms: the position is shown (tree, badge, ID card) but gives that
-- person none of its permissions. Other holders of the position are unaffected.
-- Same definitions as 029 / 008 plus "not t.title_only".
-- ---------------------------------------------------------------------------
alter table public.committee_terms add column title_only boolean not null default false;
comment on column public.committee_terms.title_only is 'Holds the title without the position''s permissions.';

create or replace function public.has_permission(permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.is_super_admin
  )
  or exists (
    select 1
    from public.committee_terms t
    join public.positions pos on pos.id = t.position_id
    join public.position_permissions pp on pp.position_id = t.position_id
    where t.member_id = (select auth.uid())
      and not t.title_only
      and pos.active
      and t.start_date <= current_date
      and (t.end_date is null or t.end_date >= current_date)
      and pp.permission_key = permission
  )
  or exists (
    select 1
    from public.person_permissions g
    join public.members m on m.id = g.profile_id and m.status = 'active'
    where g.profile_id = (select auth.uid())
      and g.permission_key = permission
  );
$$;

create or replace function public.my_access()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select coalesce(
      (select p.is_super_admin from public.profiles p where p.id = (select auth.uid())),
      false
    ) as is_super_admin
  )
  select jsonb_build_object(
    'is_super_admin', me.is_super_admin,
    'permissions', coalesce((
      select jsonb_agg(distinct k.key order by k.key)
      from public.permissions k
      where me.is_super_admin
         or exists (
           select 1
           from public.committee_terms t
           join public.positions pos on pos.id = t.position_id
           join public.position_permissions pp on pp.position_id = t.position_id
           where t.member_id = (select auth.uid())
             and not t.title_only
             and pos.active
             and t.start_date <= current_date
             and (t.end_date is null or t.end_date >= current_date)
             and pp.permission_key = k.key
         )
         or exists (
           select 1
           from public.person_permissions g
           join public.members m on m.id = g.profile_id and m.status = 'active'
           where g.profile_id = (select auth.uid())
             and g.permission_key = k.key
         )
    ), '[]'::jsonb),
    'member_status', (select m.status from public.members m where m.id = (select auth.uid())),
    'on_committee', exists (
      select 1
      from public.committee_terms t
      join public.positions pos on pos.id = t.position_id
      where t.member_id = (select auth.uid())
        and pos.active
        and t.start_date <= current_date
        and (t.end_date is null or t.end_date >= current_date)
    )
  )
  from me;
$$;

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
      where t.member_id = pr.id and not t.title_only and p.active and pp.permission_key = p_permission
        and t.start_date <= current_date and (t.end_date is null or t.end_date >= current_date)))
$$;

-- ---------------------------------------------------------------------------
-- Import one person
-- ---------------------------------------------------------------------------
-- p_profile    the account (created beforehand through the Auth admin API)
-- p_person     the name-only committee entry this account replaces, or NULL
-- p_position   the current position they should hold, or NULL for none
-- p_title_only true: that position without its permissions (false leaves an existing term as it is)
--
-- No members row yet: creates it (approved, fee waived, next member code) and
-- fills in the profile. An existing members row keeps its code, name, photo,
-- student ID and payment data; only status and position change.
-- Name-only entry: its name and photo go to the profile (as custom_avatar_url, so
-- the Google photo never replaces it), its terms move to the account, and it is
-- removed. Past terms are never edited.
-- Returns what changed ({} = nothing).
create function public.import_committee_member(
  p_profile uuid, p_full_name text, p_student_id text, p_department text, p_batch text, p_status text,
  p_position uuid, p_term_label text, p_start_date date, p_person uuid default null,
  p_title_only boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  prof    public.profiles%rowtype;
  person  public.committee_people%rowtype;
  m       public.members%rowtype;
  manual  text;
  yr      int := extract(year from (now() at time zone 'Asia/Dhaka'))::int;
  n       int;
  code    text;
  cur_id  uuid;
  cur_pos uuid;
  changes jsonb := '{}';
begin
  if p_status is null or p_status not in ('active', 'alumni') then raise exception 'Status must be active or alumni'; end if;
  select * into prof from public.profiles where id = p_profile for update;
  if not found then raise exception 'That account does not exist'; end if;
  if p_person is not null then
    select * into person from public.committee_people where id = p_person for update;
    if not found then raise exception 'That name-only person no longer exists'; end if;
  end if;

  -- Membership ---------------------------------------------------------------
  select * into m from public.members where id = p_profile for update;
  if not found then
    insert into public.members (id, student_id, department, batch, university_email, status, manual_status,
                                fee_waived, approved_at, consented_at)
    values (p_profile, p_student_id, p_department, p_batch, lower(prof.email), p_status, p_status, true, now(), null);
    update public.profiles
       set full_name = coalesce(person.full_name, nullif(btrim(p_full_name), ''), full_name),
           member_since = coalesce(member_since, current_date)
     where id = p_profile;
    changes := changes || jsonb_build_object('member', 'created', 'status', p_status);
  else
    if m.status in ('suspended', 'rejected') then
      raise exception 'This member is %; decide that by hand first', m.status;
    end if;
    manual := case when m.expected_graduation is not null
                    and public.member_status_for(m.expected_graduation) = p_status then null else p_status end;
    if m.status = 'pending' then
      update public.members
         set status = p_status, manual_status = manual, fee_waived = true, approved_at = coalesce(approved_at, now())
       where id = p_profile;
      update public.profiles set member_since = coalesce(member_since, current_date) where id = p_profile;
      changes := changes || jsonb_build_object('member', 'approved', 'status', p_status);
    elsif (m.status, m.manual_status) is distinct from (p_status, manual) then
      update public.members set status = p_status, manual_status = manual where id = p_profile;
      changes := changes || jsonb_build_object('status', p_status);
    end if;
  end if;

  if m.member_code is null then
    insert into public.member_code_counters (year, last_value) values (yr, 1)
    on conflict (year) do update set last_value = public.member_code_counters.last_value + 1
    returning last_value into n;
    code := format('DSC-%s-%s', yr, lpad(n::text, 4, '0'));
    update public.members set member_code = code where id = p_profile;
    changes := changes || jsonb_build_object('member_code', code);
  end if;

  -- Name-only entry -> account ----------------------------------------------
  if p_person is not null then
    update public.profiles
       set full_name = person.full_name,
           custom_avatar_url = coalesce(person.photo_url, custom_avatar_url),
           pending_avatar_url = null
     where id = p_profile;
    update public.committee_terms set member_id = p_profile, committee_person_id = null
     where committee_person_id = p_person;
    delete from public.committee_people where id = p_person;
    changes := changes || jsonb_build_object('linked_person', to_jsonb(person));
  end if;

  -- Current position ---------------------------------------------------------
  if p_position is not null then
    select count(*) into n from public.committee_terms t join public.positions p on p.id = t.position_id
     where t.member_id = p_profile and p.active
       and t.start_date <= current_date and (t.end_date is null or t.end_date >= current_date);
    if n > 1 then raise exception 'This person already holds % current positions', n; end if;
    select t.id, t.position_id into cur_id, cur_pos
      from public.committee_terms t join public.positions p on p.id = t.position_id
     where t.member_id = p_profile and p.active
       and t.start_date <= current_date and (t.end_date is null or t.end_date >= current_date);
    if cur_id is null then
      insert into public.committee_terms (member_id, position_id, term_label, start_date, title_only)
      values (p_profile, p_position, p_term_label, p_start_date, coalesce(p_title_only, false));
      changes := changes || jsonb_build_object('position', 'added');
    elsif cur_pos <> p_position then
      update public.committee_terms set position_id = p_position where id = cur_id;
      changes := changes || jsonb_build_object('position', 'changed');
    end if;
    if p_title_only and exists (select 1 from public.committee_terms where id = cur_id and not title_only) then
      update public.committee_terms set title_only = true where id = cur_id;
      changes := changes || jsonb_build_object('access', 'title only');
    end if;
  end if;

  if changes <> '{}' then
    perform public.log_audit('members.import', 'members', p_profile::text, changes);
  end if;
  return changes;
end;
$$;

revoke execute on function public.import_committee_member(uuid, text, text, text, text, text, uuid, text, date, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.import_committee_member(uuid, text, text, text, text, text, uuid, text, date, uuid, boolean)
  to service_role;
