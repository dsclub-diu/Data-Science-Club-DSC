-- 010: public committee tree (current + past terms)
--
-- One internal function builds the public rows; two public wrappers expose
-- the current committee and any past term. Public fields only, honouring each
-- person's visibility toggles (migration 009).
--
-- row_tier / row_order place a position on the tree: a position that is
-- "equal to" another sits on that position's row, right after it, even if
-- the other position is vacant.

create or replace function public.committee_rows(p_term_label text)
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
  row_tier              smallint,
  row_order             integer,
  full_name             text,
  avatar_url            text,
  department            text,
  batch                 text,
  email                 text,
  linkedin              text,
  phone                 text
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
    pr.full_name,
    coalesce(m.photo_url, pr.avatar_url),
    case when pr.show_department then coalesce(m.department, pr.department) end,
    case when pr.show_batch then coalesce(m.batch, pr.batch) end,
    case when pr.show_email then pr.email end,
    case when pr.show_linkedin then m.github_linkedin end,
    case when pr.show_phone then coalesce(m.phone, pr.phone) end
  from public.committee_terms t
  join public.positions p on p.id = t.position_id
  left join public.positions e on e.id = p.equal_to_position_id
  join public.profiles pr on pr.id = t.member_id
  left join public.members m on m.id = t.member_id
  where case
          when p_term_label is null then   -- current committee
            p.active and t.start_date <= current_date and (t.end_date is null or t.end_date >= current_date)
          else t.term_label = p_term_label
        end
  order by 10, 11, pr.full_name nulls last, t.start_date;
$$;
revoke execute on function public.committee_rows(text) from public, anon, authenticated;

-- Return type changes (row_tier, row_order, email, linkedin, phone), so drop first.
drop function if exists public.current_committee();

-- Current terms in active positions.
create function public.current_committee()
returns table (
  term_id uuid, term_label text, start_date date, end_date date, position_id uuid, position_name text,
  tier smallint, sort_order integer, equal_to_position_id uuid, row_tier smallint, row_order integer,
  full_name text, avatar_url text, department text, batch text, email text, linkedin text, phone text
)
language sql
stable
security definer
set search_path = ''
as $$ select * from public.committee_rows(null) $$;

-- Every term with this label (past committees), including since-retired positions.
create function public.committee_by_term(p_term_label text)
returns table (
  term_id uuid, term_label text, start_date date, end_date date, position_id uuid, position_name text,
  tier smallint, sort_order integer, equal_to_position_id uuid, row_tier smallint, row_order integer,
  full_name text, avatar_url text, department text, batch text, email text, linkedin text, phone text
)
language sql
stable
security definer
set search_path = ''
as $$ select * from public.committee_rows(nullif(btrim(p_term_label), '')) where p_term_label is not null and btrim(p_term_label) <> '' $$;

-- Term labels with no current term (the "past committees" tabs), newest first.
create function public.past_committee_terms()
returns table (term_label text, start_date date, end_date date, people int)
language sql
stable
security definer
set search_path = ''
as $$
  select t.term_label, min(t.start_date), max(t.end_date), count(*)::int
  from public.committee_terms t
  group by t.term_label
  having bool_and(t.end_date is not null and t.end_date < current_date)
  order by min(t.start_date) desc
$$;

comment on function public.current_committee() is 'Public committee tree: current terms; public fields honouring visibility toggles.';
comment on function public.committee_by_term(text) is 'Public committee tree for one term label (past committees).';

revoke execute on function public.current_committee(), public.committee_by_term(text), public.past_committee_terms() from public;
grant execute on function public.current_committee(), public.committee_by_term(text), public.past_committee_terms() to anon, authenticated;
