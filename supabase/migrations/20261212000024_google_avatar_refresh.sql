-- 024: Google photo on sign-up and on every sign-in, plus a backfill.
--
-- * handle_new_user() read coalesce(avatar_url, picture), so an empty
--   avatar_url ('') in the Google metadata hid a valid picture. It now uses
--   google_photo_of() (skips blanks, http(s) only) and fills google_avatar_url
--   directly; profiles_derive_avatar() (023) still derives avatar_url.
-- * The sync trigger also fires on last_sign_in_at, which Supabase Auth sets on
--   every sign-in, so the photo refreshes even when the metadata column isn't
--   rewritten.
-- * Backfill: every profile without a Google photo gets it from auth.users.
-- avatar_url stays derived: coalesce(custom_avatar_url, google_avatar_url), so
-- a committee member's uploaded photo still wins.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, google_avatar_url)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), nullif(new.raw_user_meta_data ->> 'name', '')),
    public.google_photo_of(new.raw_user_meta_data)
  );
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_photo_sync on auth.users;
create trigger on_auth_user_photo_sync
  after update of raw_user_meta_data, last_sign_in_at on auth.users
  for each row execute function public.sync_google_avatar();

-- Backfill (the derive trigger recomputes avatar_url; profiles_push_photo
-- updates members.photo_url).
update public.profiles pr
   set google_avatar_url = public.google_photo_of(u.raw_user_meta_data)
  from auth.users u
 where u.id = pr.id
   and pr.google_avatar_url is null
   and public.google_photo_of(u.raw_user_meta_data) is not null;

-- Any profile still holding a blank photo: recompute it from its sources.
update public.profiles
   set google_avatar_url = google_avatar_url
 where avatar_url = '' or avatar_url is distinct from coalesce(custom_avatar_url, google_avatar_url);
