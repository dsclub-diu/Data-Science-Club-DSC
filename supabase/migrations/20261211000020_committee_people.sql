-- 020: committee members without an account ("name-only people")
--
-- Past committees often include people who never signed up. Admins with
-- committee.manage can record them by name (photo, department, batch,
-- optional email and links) and give them terms like anyone else.
--
--   * committee_people: the name-only records. Public can read the public
--     columns (not email) of people who hold a term; managers read and write
--     everything. Changes are audit-logged by the generic row trigger.
--   * committee_terms: a term belongs to EITHER a profile (member_id) OR a
--     committee person (committee_person_id), never both. Holder limits
--     (President = 1) count terms per position, so they cover both kinds.
--   * create_committee_person_with_term(): add a person and their first term
--     in one transaction (security invoker: RLS and the anti-escalation rules
--     apply exactly as for a normal term).
--   * link_committee_person(): when the person signs up later, move their
--     terms onto the real profile and remove the name-only record (audited).
--   * Public tree (committee_rows) and admin read models include them.
--   * avatars bucket: committee.manage may upload photos under committee/.

-- ---------------------------------------------------------------------------
-- committee_people
-- ---------------------------------------------------------------------------
create table public.committee_people (
  id            uuid primary key default gen_random_uuid(),
  full_name     text not null check (length(btrim(full_name)) between 2 and 120),
  photo_url     text check (photo_url is null or (photo_url ~ '^https?://' and length(photo_url) <= 1000)),
  department    text check (department is null or length(btrim(department)) between 1 and 80),
  batch         text check (batch is null or length(btrim(batch)) between 1 and 20),
  email         text check (email is null or (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 320)),
  linkedin_url  text check (linkedin_url is null or (linkedin_url ~ '^https?://' and length(linkedin_url) <= 500)),
  facebook_url  text check (facebook_url is null or (facebook_url ~ '^https?://' and length(facebook_url) <= 500)),
  created_by    uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on table public.committee_people is 'Committee members without an account (name only). Email is private; public reads go through committee_rows().';

create trigger committee_people_set_updated_at
  before update on public.committee_people
  for each row execute function public.set_updated_at();
create trigger audit_committee_people
  after insert or update or delete on public.committee_people
  for each row execute function public.audit_row_change();

-- ---------------------------------------------------------------------------
-- committee_terms: a profile OR a committee person
-- ---------------------------------------------------------------------------
alter table public.committee_terms alter column member_id drop not null;
alter table public.committee_terms
  add column committee_person_id uuid references public.committee_people (id) on delete restrict;
alter table public.committee_terms
  add constraint committee_terms_one_holder check (num_nonnulls(member_id, committee_person_id) = 1);
create index committee_terms_person_idx on public.committee_terms (committee_person_id) where committee_person_id is not null;

-- Readable error instead of a foreign-key violation when deleting someone who still holds terms.
create or replace function public.committee_person_guard_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
declare n int;
begin
  select count(*) into n from public.committee_terms where committee_person_id = old.id;
  if n > 0 then
    raise exception '% still holds % committee term(s). Remove those terms first, or link them to an account.', old.full_name, n
      using errcode = 'P0001';
  end if;
  return old;
end;
$$;
create trigger committee_people_guard_delete
  before delete on public.committee_people
  for each row execute function public.committee_person_guard_delete();
revoke execute on function public.committee_person_guard_delete() from public, anon, authenticated;

-- Does this person hold any term (current or past)? Definer: avoids RLS recursion
-- through committee_terms, whose own policy hides past terms from the public.
create or replace function public.committee_person_has_term(p_person uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.committee_terms t where t.committee_person_id = p_person) $$;
revoke execute on function public.committee_person_has_term(uuid) from public;
grant execute on function public.committee_person_has_term(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- RLS + privileges
-- ---------------------------------------------------------------------------
alter table public.committee_people enable row level security;

create policy "committee_people: read term holders or managers"
  on public.committee_people for select to anon, authenticated
  using ((select public.has_permission('committee.manage')) or public.committee_person_has_term(id));
create policy "committee_people: insert"
  on public.committee_people for insert to authenticated
  with check ((select public.has_permission('committee.manage')));
create policy "committee_people: update"
  on public.committee_people for update to authenticated
  using ((select public.has_permission('committee.manage')))
  with check ((select public.has_permission('committee.manage')));
create policy "committee_people: delete"
  on public.committee_people for delete to authenticated
  using ((select public.has_permission('committee.manage')));

revoke all on public.committee_people from anon, authenticated;
-- Public columns only (no email, created_by): RLS picks the rows, these grants pick the columns.
grant select (id, full_name, photo_url, department, batch, linkedin_url, facebook_url) on public.committee_people to anon, authenticated;
grant insert (full_name, photo_url, department, batch, email, linkedin_url, facebook_url) on public.committee_people to authenticated;
grant update (full_name, photo_url, department, batch, email, linkedin_url, facebook_url) on public.committee_people to authenticated;
grant delete on public.committee_people to authenticated;
grant select, insert, update, delete on public.committee_people to service_role;

-- ---------------------------------------------------------------------------
-- Add a person and their term together
-- ---------------------------------------------------------------------------
create or replace function public.create_committee_person_with_term(
  p_full_name text, p_photo_url text, p_department text, p_batch text, p_email text,
  p_position uuid, p_term_label text, p_start_date date, p_end_date date
)
returns uuid
language plpgsql
security invoker   -- RLS, term_target_allowed() and the holder-limit trigger apply as usual
set search_path = ''
as $$
declare pid uuid;
begin
  if not public.has_permission('committee.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  insert into public.committee_people (full_name, photo_url, department, batch, email)
  values (btrim(p_full_name), nullif(btrim(p_photo_url), ''), nullif(btrim(p_department), ''),
          nullif(btrim(p_batch), ''), nullif(lower(btrim(p_email)), ''))
  returning id into pid;
  insert into public.committee_terms (committee_person_id, position_id, term_label, start_date, end_date)
  values (pid, p_position, btrim(p_term_label), p_start_date, p_end_date);
  return pid;
end;
$$;
revoke execute on function public.create_committee_person_with_term(text, text, text, text, text, uuid, text, date, date) from public, anon;
grant execute on function public.create_committee_person_with_term(text, text, text, text, text, uuid, text, date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Link a name-only person to a real account
-- ---------------------------------------------------------------------------
create or replace function public.link_committee_person(p_person uuid, p_profile uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  person public.committee_people%rowtype;
  prof_name text;
  moved int;
  blocked text;
begin
  if not public.has_permission('committee.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into person from public.committee_people where id = p_person for update;
  if not found then raise exception 'That person no longer exists.' using errcode = 'P0001'; end if;
  select full_name into prof_name from public.profiles where id = p_profile;
  if not found then raise exception 'That account no longer exists.' using errcode = 'P0001'; end if;

  -- Same anti-escalation rules as editing terms: never onto yourself, tier 1-2 super admin only.
  select p.name into blocked
    from public.committee_terms t join public.positions p on p.id = t.position_id
   where t.committee_person_id = p_person and not public.term_target_allowed(p_profile, t.position_id)
   limit 1;
  if blocked is not null then
    raise exception 'Only a super admin can link this: it would give % the % term%.',
      coalesce(prof_name, 'this account'), blocked,
      case when p_profile = (select auth.uid()) then ' (your own account)' else '' end
      using errcode = 'P0001';
  end if;

  update public.committee_terms
     set member_id = p_profile, committee_person_id = null
   where committee_person_id = p_person;
  get diagnostics moved = row_count;

  delete from public.committee_people where id = p_person;

  perform public.log_audit('committee_people.link', 'committee_people', p_person::text,
    jsonb_build_object('person', to_jsonb(person), 'profile_id', p_profile, 'profile_name', prof_name, 'terms_moved', moved));
  return moved;
end;
$$;
revoke execute on function public.link_committee_person(uuid, uuid) from public, anon;
grant execute on function public.link_committee_person(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Admin read models (committee.manage)
-- ---------------------------------------------------------------------------
-- Candidates for a term: registered people and name-only people.
drop function if exists public.committee_candidates(text);
create function public.committee_candidates(p_search text)
returns table (id uuid, kind text, full_name text, email text, member_code text, status text, department text, batch text)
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
    (select pr.id, 'member'::text, pr.full_name, pr.email, m.member_code, m.status,
            coalesce(m.department, pr.department), coalesce(m.batch, pr.batch)
       from public.profiles pr
       left join public.members m on m.id = pr.id
      where pr.full_name ilike '%' || s || '%' or pr.email ilike '%' || s || '%' or m.member_code ilike '%' || s || '%'
         or m.student_id ilike '%' || s || '%'
      order by (m.status in ('active', 'alumni')) desc nulls last, pr.full_name
      limit 20)
    union all
    (select cp.id, 'person'::text, cp.full_name, cp.email, null::text, null::text, cp.department, cp.batch
       from public.committee_people cp
      where cp.full_name ilike '%' || s || '%' or cp.email ilike '%' || s || '%'
      order by cp.full_name
      limit 10);
end;
$$;

-- All terms with names, for /admin/committee.
drop function if exists public.committee_terms_admin();
create function public.committee_terms_admin()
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
    order by t.start_date desc, p.tier, p.sort_order, coalesce(pr.full_name, cp.full_name);
end;
$$;

-- Name-only people with their term counts (email included: managers only).
create or replace function public.committee_people_admin()
returns table (
  id uuid, full_name text, photo_url text, department text, batch text, email text,
  linkedin_url text, facebook_url text, terms int, positions text, created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('committee.manage') then raise exception 'Not allowed'; end if;
  return query
    select cp.id, cp.full_name, cp.photo_url, cp.department, cp.batch, cp.email, cp.linkedin_url, cp.facebook_url,
           count(t.id)::int,
           string_agg(p.name || ' ' || t.term_label, ', ' order by t.start_date desc),
           cp.created_at
    from public.committee_people cp
    left join public.committee_terms t on t.committee_person_id = cp.id
    left join public.positions p on p.id = t.position_id
    group by cp.id
    order by cp.full_name;
end;
$$;

revoke execute on function public.committee_candidates(text), public.committee_terms_admin(), public.committee_people_admin() from public, anon;
grant execute on function public.committee_candidates(text), public.committee_terms_admin(), public.committee_people_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- Public tree: name-only people appear like members (photo or initials, name,
-- position; department/batch/LinkedIn; never their email). Same columns as 010.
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
    and case
          when p_term_label is null then   -- current committee
            p.active and t.start_date <= current_date and (t.end_date is null or t.end_date >= current_date)
          else t.term_label = p_term_label
        end
  order by 10, 11, 12 nulls last, t.start_date;
$$;
revoke execute on function public.committee_rows(text) from public, anon, authenticated;

-- Committee head count on the home page includes name-only people.
create or replace function public.site_stats()
returns table (members bigint, alumni bigint, events_held bigint, upcoming_events bigint, photos bigint, committee bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*) from public.members where status = 'active'),
    (select count(*) from public.members where status = 'alumni'),
    (select count(*) from public.events where status = 'published' and ends_at < now()),
    (select count(*) from public.events where status = 'published' and ends_at >= now()),
    (select count(*) from public.gallery_photos p join public.gallery_albums a on a.id = p.album_id where a.status = 'published'),
    (select count(distinct coalesce(t.member_id, t.committee_person_id)) from public.committee_terms t join public.positions p on p.id = t.position_id
      where p.active and t.start_date <= (now() at time zone 'Asia/Dhaka')::date
        and (t.end_date is null or t.end_date >= (now() at time zone 'Asia/Dhaka')::date));
$$;

-- ---------------------------------------------------------------------------
-- avatars bucket: committee.manage uploads name-only people's photos to committee/
-- ---------------------------------------------------------------------------
create policy "avatars: committee photos insert"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and name like 'committee/%' and (select public.has_permission('committee.manage')));
create policy "avatars: committee photos update"
  on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and name like 'committee/%' and (select public.has_permission('committee.manage')))
  with check (bucket_id = 'avatars' and name like 'committee/%' and (select public.has_permission('committee.manage')));
create policy "avatars: committee photos delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and name like 'committee/%' and (select public.has_permission('committee.manage')));
