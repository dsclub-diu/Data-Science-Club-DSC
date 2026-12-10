-- 003: public committee listing
--
-- The public /committee page needs member names, but profiles RLS only lets
-- people read their own row (or everyone's with members.view). Instead of
-- opening profiles up, expose exactly what the page shows through one
-- security-definer function:
--   * only CURRENT terms (today within [start_date, end_date]) in ACTIVE positions
--   * only public-facing fields: name, photo, department, batch
--   * never email, phone, student_id, member id or super-admin flag

create or replace function public.current_committee()
returns table (
  term_id               uuid,
  term_label            text,
  start_date            date,
  end_date              date,
  position_id           uuid,
  position_name         text,
  tier                  smallint,
  sort_order            integer,
  equal_to_position_id  uuid,
  full_name             text,
  avatar_url            text,
  department            text,
  batch                 text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    t.id, t.term_label, t.start_date, t.end_date,
    p.id, p.name, p.tier, p.sort_order, p.equal_to_position_id,
    pr.full_name, pr.avatar_url, pr.department, pr.batch
  from public.committee_terms t
  join public.positions p on p.id = t.position_id
  join public.profiles pr on pr.id = t.member_id
  where p.active
    and t.start_date <= current_date
    and (t.end_date is null or t.end_date >= current_date)
  order by p.tier, p.sort_order, pr.full_name nulls last, t.start_date;
$$;

comment on function public.current_committee() is
  'Public committee listing: current terms only, public-facing profile fields only.';

revoke execute on function public.current_committee() from public;
grant execute on function public.current_committee() to anon, authenticated;
