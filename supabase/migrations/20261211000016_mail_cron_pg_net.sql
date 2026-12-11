-- 016: send queued mail every 10 minutes from Supabase (pg_cron + pg_net)
--
-- Vercel Hobby only allows daily crons, so the database calls
-- /api/cron/send-mail itself. Nothing secret lives in this file or in the
-- cron job: public.call_send_mail() reads two Vault secrets at run time:
--
--   dsc_cron_secret  the same value as the app's CRON_SECRET (16+ chars)
--   dsc_site_url     the deployed origin, e.g. https://dsc.example.com
--
-- Create them once in the SQL editor (see NOTES-OVERNIGHT.md):
--   select vault.create_secret('<CRON_SECRET>', 'dsc_cron_secret', 'Bearer token for /api/cron/send-mail');
--   select vault.create_secret('https://<your-domain>', 'dsc_site_url', 'Site origin for pg_cron mail calls');
-- Until both exist the job runs and does nothing (a NOTICE in the cron log).

create or replace function public.call_send_mail()
returns bigint  -- pg_net request id, or null when not configured
language plpgsql
security definer
set search_path = ''
as $$
declare
  secret text;
  site   text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'dsc_cron_secret' limit 1;
  select decrypted_secret into site   from vault.decrypted_secrets where name = 'dsc_site_url' limit 1;
  site := rtrim(btrim(site), '/');
  if secret is null or length(secret) < 16 or site is null or site !~ '^https?://[^/\s]+$' then
    raise notice 'call_send_mail: set the dsc_cron_secret (16+ chars) and dsc_site_url (origin only) Vault secrets';
    return null;
  end if;
  return net.http_post(
    url := site || '/api/cron/send-mail',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
    timeout_milliseconds := 55000
  );
end;
$$;

comment on function public.call_send_mail() is
  'pg_cron job dsc-send-mail: POST /api/cron/send-mail with the Vault secrets dsc_cron_secret + dsc_site_url.';

-- Only the database owner (and pg_cron, which runs jobs as the owner) calls it.
revoke execute on function public.call_send_mail() from public, anon, authenticated;

do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
    create extension if not exists pg_cron;
    -- Same name again replaces the job, so re-running is safe.
    perform cron.schedule('dsc-send-mail', '*/10 * * * *', 'select public.call_send_mail()');
  else
    raise notice 'pg_cron/pg_net not available; schedule public.call_send_mail() another way';
  end if;
end
$do$;
