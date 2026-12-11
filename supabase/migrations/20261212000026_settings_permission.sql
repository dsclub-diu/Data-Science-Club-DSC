-- settings.manage: open /admin/settings (mail queue, Send queued mail now, SMTP
-- check, bKash number/fee, idle sign-out) to positions that hold it, not only
-- super admins (has_permission() still returns true for them).
--
-- * Appears in the /admin/positions grid like every other key. Granting it is
--   super-admin only, as for all keys (position_permissions insert/delete RLS).
-- * site_settings UPDATE now needs settings.manage (it used positions.manage).
-- * Default holder: Treasurer.

insert into public.permissions (key, description) values
  ('settings.manage', 'Change site settings (fee, bKash, sessions) and run the mail queue')
on conflict (key) do nothing;

insert into public.position_permissions (position_id, permission_key)
select p.id, 'settings.manage' from public.positions p where p.name = 'Treasurer'
on conflict do nothing;

drop policy if exists "site_settings: update" on public.site_settings;
create policy "site_settings: update"
  on public.site_settings for update to authenticated
  using ((select public.has_permission('settings.manage')))
  with check ((select public.has_permission('settings.manage')));
