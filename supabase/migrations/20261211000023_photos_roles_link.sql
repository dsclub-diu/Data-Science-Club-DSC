-- 023: profile photo rules, committee roles in the member directory, photo
--      handling when linking a name-only committee person
--
-- PHOTOS
--   profiles.google_avatar_url   the Google account photo (kept in sync on every sign-in)
--   profiles.custom_avatar_url   an uploaded photo; only current committee members may set
--                                their own (committee.manage may set any committee member's)
--   profiles.pending_avatar_url  a club photo waiting for the person's choice (see link below)
--   profiles.avatar_url          DERIVED: coalesce(custom, google). Clients can no longer write it.
--   members.photo_url            DERIVED: always the profile's avatar_url (ID card, admin list,
--                                committee tree read it), so general members always show their
--                                Google photo.
--   Changes go through set_profile_photo() / resolve_photo_choice() / link_committee_person(),
--   which audit-log them. Uploads to avatars/<uid>/ need a current committee term.
--
-- ROLES
--   member_directory(): + p_role ('committee' = holds a current position), p_sort ('role'),
--   and columns position_tier, past_ec, is_super_admin. member_status_counts() also returns
--   a 'committee' row (not a status; the page doesn't add it to All).
--
-- LINKING
--   link_committee_person() now returns jsonb {terms_moved, photo}. If the name-only
--   person had a photo: an account without any photo gets it straight away
--   (photo = 'applied'); an account that has one keeps it and gets the club photo as
--   pending (photo = 'pending'), chosen by the person at their next sign-in.

-- ---------------------------------------------------------------------------
-- Photos: columns + backfill
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column google_avatar_url  text check (google_avatar_url is null or (google_avatar_url ~ '^https?://' and length(google_avatar_url) <= 1000)),
  add column custom_avatar_url  text check (custom_avatar_url is null or (custom_avatar_url ~ '^https?://' and length(custom_avatar_url) <= 1000)),
  add column pending_avatar_url text check (pending_avatar_url is null or (pending_avatar_url ~ '^https?://' and length(pending_avatar_url) <= 1000));

-- Photo-only changes are audited by the functions below; don't log every Google
-- photo refresh as an edit by "someone else".
drop trigger audit_profiles on public.profiles;
create trigger audit_profiles
  after update on public.profiles
  for each row
  when (old.is_super_admin is distinct from new.is_super_admin
        or (new.id is distinct from auth.uid()
            and (to_jsonb(old) - array['avatar_url', 'google_avatar_url', 'custom_avatar_url', 'pending_avatar_url', 'updated_at'])
                is distinct from
                (to_jsonb(new) - array['avatar_url', 'google_avatar_url', 'custom_avatar_url', 'pending_avatar_url', 'updated_at'])))
  execute function public.audit_row_change();

create or replace function public.google_photo_of(p_meta jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when u ~ '^https?://' and length(u) <= 1000 then u end
  from (select coalesce(nullif(p_meta ->> 'avatar_url', ''), nullif(p_meta ->> 'picture', '')) as u) s
$$;

update public.profiles pr
   set google_avatar_url = public.google_photo_of(u.raw_user_meta_data)
  from auth.users u
 where u.id = pr.id;
-- Earlier uploads survive only for people who hold (or held) a committee term.
update public.profiles pr
   set custom_avatar_url = pr.avatar_url
 where pr.avatar_url ~ '^https?://' and length(pr.avatar_url) <= 1000
   and pr.avatar_url is distinct from pr.google_avatar_url
   and exists (select 1 from public.committee_terms t where t.member_id = pr.id);

-- avatar_url is derived from the other two.
create or replace function public.profiles_derive_avatar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.google_avatar_url is null then
    new.google_avatar_url := new.avatar_url; -- handle_new_user() fills avatar_url from Google
  end if;
  new.avatar_url := coalesce(new.custom_avatar_url, new.google_avatar_url);
  return new;
end;
$$;
create trigger profiles_derive_avatar
  before insert or update on public.profiles
  for each row execute function public.profiles_derive_avatar();
revoke execute on function public.profiles_derive_avatar() from public, anon, authenticated;

-- members.photo_url mirrors the profile photo.
create or replace function public.members_photo_from_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.photo_url := (select pr.avatar_url from public.profiles pr where pr.id = new.id);
  return new;
end;
$$;
create trigger members_photo_from_profile
  before insert or update on public.members
  for each row execute function public.members_photo_from_profile();
revoke execute on function public.members_photo_from_profile() from public, anon, authenticated;

create or replace function public.profiles_push_photo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.members set photo_url = new.avatar_url
   where id = new.id and photo_url is distinct from new.avatar_url;
  return null;
end;
$$;
create trigger profiles_push_photo
  after update of avatar_url, custom_avatar_url, google_avatar_url on public.profiles
  for each row when (old.avatar_url is distinct from new.avatar_url)
  execute function public.profiles_push_photo();
revoke execute on function public.profiles_push_photo() from public, anon, authenticated;

-- Recompute everyone once (fires the derive trigger), then align members.
update public.profiles set google_avatar_url = google_avatar_url;
update public.members m set photo_url = pr.avatar_url
  from public.profiles pr
 where pr.id = m.id and m.photo_url is distinct from pr.avatar_url;

-- Keep the Google photo current: Supabase rewrites raw_user_meta_data at sign-in.
create or replace function public.sync_google_avatar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare g text := public.google_photo_of(new.raw_user_meta_data);
begin
  update public.profiles set google_avatar_url = g
   where id = new.id and google_avatar_url is distinct from g;
  return null;
end;
$$;
create trigger on_auth_user_photo_sync
  after update of raw_user_meta_data on auth.users
  for each row execute function public.sync_google_avatar();
revoke execute on function public.sync_google_avatar() from public, anon, authenticated;

-- Nobody writes the photo columns directly.
revoke update (avatar_url) on public.profiles from authenticated;

-- ---------------------------------------------------------------------------
-- Who may change a photo
-- ---------------------------------------------------------------------------
create or replace function public.is_current_committee(p_profile uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_profile is not null and exists (
    select 1
    from public.committee_terms t
    join public.positions p on p.id = t.position_id
    where t.member_id = p_profile and p.active
      and t.start_date <= current_date and (t.end_date is null or t.end_date >= current_date))
$$;
revoke execute on function public.is_current_committee(uuid) from public, anon;
grant execute on function public.is_current_committee(uuid) to authenticated, service_role;

-- Set (or with NULL clear, back to the Google photo) someone's uploaded photo.
-- Self: needs a current committee term. Others: committee.manage, and the person
-- must hold (or have held) a committee term. The URL must be one of our avatars
-- uploads: avatars/<that person>/… or avatars/committee/… (admin uploads).
-- Returns the replaced custom photo URL (for storage cleanup) or NULL.
create or replace function public.set_profile_photo(p_profile uuid, p_url text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  old_url text;
  url text := nullif(btrim(p_url), '');
begin
  if me is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not ((p_profile = me and public.is_current_committee(me))
          or (public.has_permission('committee.manage')
              and exists (select 1 from public.committee_terms t where t.member_id = p_profile))) then
    raise exception 'Only current committee members can change their photo. Everyone else uses their Google account photo.'
      using errcode = 'P0001';
  end if;
  if url is not null and not (
       length(url) <= 1000 and url !~ '[\s"''<>]'
       and (url ~ ('^https?://[^/]+(/[^/]+)*/storage/v1/object/public/avatars/' || p_profile::text || '/[^/]+$')
            or url ~ '^https?://[^/]+(/[^/]+)*/storage/v1/object/public/avatars/committee/[^/]+$')) then
    raise exception 'That photo isn''t one of the club''s uploads.' using errcode = 'P0001';
  end if;
  select custom_avatar_url into old_url from public.profiles where id = p_profile for update;
  if not found then raise exception 'That account no longer exists.' using errcode = 'P0001'; end if;
  update public.profiles set custom_avatar_url = url where id = p_profile;
  perform public.log_audit('profiles.photo', 'profiles', p_profile::text,
    jsonb_build_object('by_self', p_profile = me, 'old', old_url, 'new', url));
  return case when old_url is distinct from url then old_url end;
end;
$$;
revoke execute on function public.set_profile_photo(uuid, text) from public, anon;
grant execute on function public.set_profile_photo(uuid, text) to authenticated;

-- The one-time "Which photo do you want to use?" answer (own profile only).
-- Returns the photo URL that is no longer used (to delete from storage), or NULL.
create or replace function public.resolve_photo_choice(p_use_club boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  cur text;
  pend text;
  unused text;
begin
  if me is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  select custom_avatar_url, pending_avatar_url into cur, pend from public.profiles where id = me for update;
  if pend is null then raise exception 'There is no photo choice waiting.' using errcode = 'P0001'; end if;
  if coalesce(p_use_club, false) then
    update public.profiles set custom_avatar_url = pend, pending_avatar_url = null where id = me;
    unused := cur; -- a previous upload (NULL if they were on their Google photo)
  else
    update public.profiles set pending_avatar_url = null where id = me;
    unused := pend;
  end if;
  perform public.log_audit('profiles.photo_choice', 'profiles', me::text,
    jsonb_build_object('choice', case when p_use_club then 'club' else 'mine' end, 'kept', case when p_use_club then pend else coalesce(cur, 'google') end, 'unused', unused));
  return unused;
end;
$$;
revoke execute on function public.resolve_photo_choice(boolean) from public, anon;
grant execute on function public.resolve_photo_choice(boolean) to authenticated;

-- Storage: own-folder uploads need a current committee term (deleting own files stays allowed).
-- committee.manage keeps uploading to avatars/committee/ (020).
drop policy "avatars: insert own" on storage.objects;
drop policy "avatars: update own" on storage.objects;
create policy "avatars: insert own (committee)"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and name like ((select auth.uid())::text || '/%')
              and (select public.is_current_committee((select auth.uid()))));
create policy "avatars: update own (committee)"
  on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and name like ((select auth.uid())::text || '/%')
         and (select public.is_current_committee((select auth.uid()))))
  with check (bucket_id = 'avatars' and name like ((select auth.uid())::text || '/%')
              and (select public.is_current_committee((select auth.uid()))));

-- ---------------------------------------------------------------------------
-- Linking a name-only person: + photo handling
-- ---------------------------------------------------------------------------
drop function public.link_committee_person(uuid, uuid);
create function public.link_committee_person(p_person uuid, p_profile uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  person public.committee_people%rowtype;
  prof public.profiles%rowtype;
  moved int;
  blocked text;
  photo text := 'none';
  replaced_pending text;
begin
  if not public.has_permission('committee.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into person from public.committee_people where id = p_person for update;
  if not found then raise exception 'That person no longer exists.' using errcode = 'P0001'; end if;
  select * into prof from public.profiles where id = p_profile for update;
  if not found then raise exception 'That account no longer exists.' using errcode = 'P0001'; end if;

  -- Same anti-escalation rules as editing terms: never onto yourself, tier 1-2 super admin only.
  select p.name into blocked
    from public.committee_terms t join public.positions p on p.id = t.position_id
   where t.committee_person_id = p_person and not public.term_target_allowed(p_profile, t.position_id)
   limit 1;
  if blocked is not null then
    raise exception 'Only a super admin can link this: it would give % the % term%.',
      coalesce(prof.full_name, 'this account'), blocked,
      case when p_profile = (select auth.uid()) then ' (your own account)' else '' end
      using errcode = 'P0001';
  end if;

  update public.committee_terms
     set member_id = p_profile, committee_person_id = null
   where committee_person_id = p_person;
  get diagnostics moved = row_count;

  -- The club's photo (moved before the name-only record goes).
  if person.photo_url is not null then
    if prof.custom_avatar_url is null and prof.google_avatar_url is null then
      update public.profiles set custom_avatar_url = person.photo_url where id = p_profile;
      photo := 'applied';
    elsif person.photo_url is distinct from coalesce(prof.custom_avatar_url, prof.google_avatar_url) then
      replaced_pending := prof.pending_avatar_url;
      update public.profiles set pending_avatar_url = person.photo_url where id = p_profile;
      photo := 'pending';
    end if;
  end if;

  delete from public.committee_people where id = p_person;

  perform public.log_audit('committee_people.link', 'committee_people', p_person::text,
    jsonb_build_object('person', to_jsonb(person), 'profile_id', p_profile, 'profile_name', prof.full_name,
                       'terms_moved', moved, 'photo', photo, 'replaced_pending_photo', replaced_pending));
  return jsonb_build_object('terms_moved', moved, 'photo', photo, 'replaced_pending_photo', replaced_pending);
end;
$$;
revoke execute on function public.link_committee_person(uuid, uuid) from public, anon;
grant execute on function public.link_committee_person(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Member directory: roles
-- ---------------------------------------------------------------------------
drop function public.member_directory(text, text, int, int);
create function public.member_directory(
  p_status text default null,
  p_search text default null,
  p_limit int default 50,
  p_offset int default 0,
  p_role text default null,   -- 'committee': holds a current position
  p_sort text default null    -- 'role': super admins + current EC by seniority, then past EC, then members
)
returns table (
  id uuid, full_name text, email text, photo_url text, member_code text, student_id text,
  department text, batch text, expected_graduation date, phone text, university_email text,
  status text, suspension_reason text, rejection_reason text, fee_amount int, bkash_trxid text,
  approved_at timestamptz, created_at timestamptz, card_generated_at timestamptz,
  position_name text, position_tier int, past_ec boolean, is_super_admin boolean, total bigint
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
           cur.name, cur.tier::int,
           (cur.name is null and exists (select 1 from public.committee_terms t where t.member_id = m.id)),
           pr.is_super_admin,
           count(*) over ()
    from public.members m
    join public.profiles pr on pr.id = m.id
    left join lateral (
      select p.name, p.tier, p.sort_order
      from public.committee_terms t
      join public.positions p on p.id = t.position_id
      where t.member_id = m.id and p.active
        and t.start_date <= current_date and (t.end_date is null or t.end_date >= current_date)
      order by p.tier, p.sort_order
      limit 1
    ) cur on true
    where (p_status is null or m.status = p_status)
      and (p_role is distinct from 'committee' or cur.name is not null)
      and (s is null
           or pr.full_name ilike '%' || s || '%'
           or pr.email ilike '%' || s || '%'
           or m.university_email ilike '%' || s || '%'
           or m.student_id ilike '%' || s || '%'
           or m.member_code ilike '%' || s || '%'
           or m.bkash_trxid ilike '%' || s || '%')
    order by
      case when p_sort = 'role' then
        case when cur.name is not null then 1
             when exists (select 1 from public.committee_terms t where t.member_id = m.id) then 2
             else 3 end
      end nulls first,
      case when p_sort = 'role' then cur.tier end nulls last,
      case when p_sort = 'role' then cur.sort_order end nulls last,
      case when p_sort = 'role' then not pr.is_super_admin end nulls first,
      m.created_at desc
    limit least(greatest(p_limit, 1), 5000) offset greatest(p_offset, 0);
end;
$$;
revoke execute on function public.member_directory(text, text, int, int, text, text) from public, anon;
grant execute on function public.member_directory(text, text, int, int, text, text) to authenticated;

create or replace function public.member_status_counts()
returns table (status text, n bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('members.view') then raise exception 'Not allowed'; end if;
  return query
    select m.status, count(*) from public.members m group by m.status
    union all
    select 'committee'::text, count(*) from public.members m where public.is_current_committee(m.id);
end;
$$;
