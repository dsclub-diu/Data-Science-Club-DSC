-- 011: admin read models
--
-- Admin pages show people's names next to terms, audit entries and member
-- rows. profiles RLS only lets members.view read other people, so these
-- security definer functions check the page's own permission and return just
-- what the page needs. All writes still go through table RLS or the
-- definer functions from 007.

-- Member directory for /admin/members (members.view).
create or replace function public.member_directory(
  p_status text default null,
  p_search text default null,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  id uuid, full_name text, email text, photo_url text, member_code text, student_id text,
  department text, batch text, expected_graduation date, phone text, university_email text,
  status text, suspension_reason text, rejection_reason text, fee_amount int, bkash_trxid text,
  approved_at timestamptz, created_at timestamptz, card_generated_at timestamptz,
  position_name text, total bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare s text := nullif(btrim(p_search), '');
begin
  if not public.has_permission('members.view') then raise exception 'Not allowed'; end if;
  return query
    select m.id, pr.full_name, pr.email, coalesce(m.photo_url, pr.avatar_url), m.member_code, m.student_id,
           m.department, m.batch, m.expected_graduation, m.phone, m.university_email,
           m.status, m.suspension_reason, m.rejection_reason, m.fee_amount, m.bkash_trxid,
           m.approved_at, m.created_at, m.card_generated_at,
           public.current_position_of(m.id),
           count(*) over ()
    from public.members m
    join public.profiles pr on pr.id = m.id
    where (p_status is null or m.status = p_status)
      and (s is null
           or pr.full_name ilike '%' || s || '%'
           or pr.email ilike '%' || s || '%'
           or m.university_email ilike '%' || s || '%'
           or m.student_id ilike '%' || s || '%'
           or m.member_code ilike '%' || s || '%'
           or m.bkash_trxid ilike '%' || s || '%')
    order by m.created_at desc
    limit least(greatest(p_limit, 1), 5000) offset greatest(p_offset, 0);
end;
$$;

-- Status counts for the tabs (members.view).
create or replace function public.member_status_counts()
returns table (status text, n bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('members.view') then raise exception 'Not allowed'; end if;
  return query select m.status, count(*) from public.members m group by m.status;
end;
$$;

-- People who can be given a committee position (committee.manage).
create or replace function public.committee_candidates(p_search text)
returns table (id uuid, full_name text, email text, member_code text, status text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare s text := nullif(btrim(p_search), '');
begin
  if not public.has_permission('committee.manage') then raise exception 'Not allowed'; end if;
  if s is null or length(s) < 2 then return; end if;
  return query
    select pr.id, pr.full_name, pr.email, m.member_code, m.status
    from public.profiles pr
    left join public.members m on m.id = pr.id
    where pr.full_name ilike '%' || s || '%' or pr.email ilike '%' || s || '%' or m.member_code ilike '%' || s || '%'
       or m.student_id ilike '%' || s || '%'
    order by (m.status in ('active', 'alumni')) desc nulls last, pr.full_name
    limit 20;
end;
$$;

-- All terms with names, for /admin/committee (committee.manage).
create or replace function public.committee_terms_admin()
returns table (
  id uuid, member_id uuid, full_name text, email text, position_id uuid, position_name text,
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
    select t.id, t.member_id, pr.full_name, pr.email, p.id, p.name, p.tier, p.active, t.term_label,
           t.start_date, t.end_date,
           t.start_date <= current_date and (t.end_date is null or t.end_date >= current_date),
           public.term_target_allowed(t.member_id, t.position_id)
    from public.committee_terms t
    join public.positions p on p.id = t.position_id
    join public.profiles pr on pr.id = t.member_id
    order by t.start_date desc, p.tier, p.sort_order, pr.full_name;
end;
$$;

-- Audit feed with actor names and filters (audit.view).
create or replace function public.audit_feed(
  p_actor text default null,
  p_action text default null,
  p_from date default null,
  p_to date default null,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  id bigint, created_at timestamptz, actor_id uuid, actor_name text, actor_email text,
  action text, target_table text, target_id text, old_data jsonb, new_data jsonb, total bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare a text := nullif(btrim(p_actor), '');
begin
  if not public.has_permission('audit.view') then raise exception 'Not allowed'; end if;
  return query
    select l.id, l.created_at, l.actor_id, pr.full_name, pr.email, l.action, l.target_table, l.target_id,
           l.old_data, l.new_data, count(*) over ()
    from public.audit_log l
    left join public.profiles pr on pr.id = l.actor_id
    where (a is null or pr.full_name ilike '%' || a || '%' or pr.email ilike '%' || a || '%'
           or (a = 'system' and l.actor_id is null))
      and (nullif(p_action, '') is null or l.action = p_action)
      and (p_from is null or l.created_at >= (p_from::timestamp at time zone 'Asia/Dhaka'))
      and (p_to is null or l.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Dhaka'))
    order by l.created_at desc, l.id desc
    limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end;
$$;

-- Distinct actions for the filter dropdown (audit.view).
create or replace function public.audit_actions()
returns table (action text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('audit.view') then raise exception 'Not allowed'; end if;
  return query select distinct l.action from public.audit_log l order by 1;
end;
$$;

revoke execute on function public.member_directory(text, text, int, int), public.member_status_counts(),
  public.committee_candidates(text), public.committee_terms_admin(),
  public.audit_feed(text, text, date, date, int, int), public.audit_actions()
  from public, anon;
grant execute on function public.member_directory(text, text, int, int), public.member_status_counts(),
  public.committee_candidates(text), public.committee_terms_admin(),
  public.audit_feed(text, text, date, date, int, int), public.audit_actions()
  to authenticated;

-- Server code (secret key) logging on behalf of a signed-in person, e.g.
-- CSV exports and bulk emails. log_audit() would record a NULL actor there.
create or replace function public.log_audit_as(
  p_actor uuid, p_action text, p_target_table text default null, p_target_id text default null,
  p_details jsonb default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (actor_id, action, target_table, target_id, new_data)
  values (p_actor, p_action, p_target_table, p_target_id, p_details);
$$;
revoke execute on function public.log_audit_as(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.log_audit_as(uuid, text, text, text, jsonb) to service_role;
