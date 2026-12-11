-- 009: profile visibility toggles, bulk-email opt-out, avatars bucket
--
-- Members choose which extra fields appear on public pages (committee tree,
-- profile sheet). Department and batch are public by default; email,
-- LinkedIn/GitHub and phone are private by default. The public committee
-- functions (migration 010) return NULL for anything switched off.

alter table public.profiles
  add column show_department boolean not null default true,
  add column show_batch      boolean not null default true,
  add column show_email      boolean not null default false,
  add column show_linkedin   boolean not null default false,
  add column show_phone      boolean not null default false,
  add column email_opt_out   boolean not null default false;

comment on column public.profiles.email_opt_out is 'Skip this person in bulk/announcement emails (transactional mail still goes).';

grant update (show_department, show_batch, show_email, show_linkedin, show_phone, email_opt_out)
  on public.profiles to authenticated;

-- Sane values for user-editable fields. NOT VALID: checked on every new
-- write, without failing the migration on older rows.
alter table public.profiles add constraint profiles_full_name_len
  check (full_name is null or length(full_name) between 1 and 100) not valid;
alter table public.profiles add constraint profiles_avatar_url_http
  check (avatar_url is null or (avatar_url ~ '^https?://' and length(avatar_url) <= 500)) not valid;
alter table public.profiles add constraint profiles_phone_bd
  check (phone is null or phone ~ '^01[3-9][0-9]{8}$') not valid;

-- ---------------------------------------------------------------------------
-- avatars bucket: public read, each user writes only <uid>/...
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "avatars: insert own"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and name like ((select auth.uid())::text || '/%'));
create policy "avatars: update own"
  on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and name like ((select auth.uid())::text || '/%'))
  with check (bucket_id = 'avatars' and name like ((select auth.uid())::text || '/%'));
create policy "avatars: delete own"
  on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and name like ((select auth.uid())::text || '/%'));
-- Listing/reading object rows (upsert needs SELECT); files are public anyway.
create policy "avatars: read"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'avatars');
