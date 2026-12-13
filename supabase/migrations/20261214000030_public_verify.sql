-- 030: public ID card verification (/verify/<code>, opened by the card's QR code).
--
-- public_verify_member(code, client) is called by the server only (secret key):
-- it rate-limits by `client` (a salted hash of the visitor's IP, computed by the
-- app; raw IPs are never stored) and returns public fields only. Email and phone
-- appear only if the member switched them on (profiles.show_email / show_phone);
-- student ID never. Unknown codes, rotated codes (regenerate_verify_code) and
-- pending/rejected members all return 'invalid'.

create table public.verify_lookups (
  id     bigint generated always as identity primary key,
  client text not null check (length(client) between 8 and 128),
  at     timestamptz not null default now()
);
comment on table public.verify_lookups is 'Public verify lookups per hashed client, for rate limiting. Rows older than an hour are pruned.';
create index verify_lookups_client_at_idx on public.verify_lookups (client, at);
create index verify_lookups_at_idx on public.verify_lookups (at);
alter table public.verify_lookups enable row level security;
revoke all on public.verify_lookups from anon, authenticated;

create or replace function public.public_verify_member(p_code text, p_client text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_recent int;
  v_code   text := upper(regexp_replace(coalesce(p_code, ''), '[^a-zA-Z0-9]', '', 'g'));
  r        record;
begin
  if p_client is null or length(p_client) not between 8 and 128 then
    raise exception 'invalid client key';
  end if;

  delete from public.verify_lookups where at < now() - interval '1 hour';
  select count(*) into v_recent from public.verify_lookups
    where client = p_client and at > now() - interval '10 minutes';
  if v_recent >= 30 then
    return jsonb_build_object('result', 'limited');
  end if;
  insert into public.verify_lookups (client) values (p_client);

  if v_code !~ '^[A-Z0-9]{16}$' then
    return jsonb_build_object('result', 'invalid');
  end if;

  select m.id, pr.full_name, coalesce(pr.avatar_url, m.photo_url) as photo_url, m.member_code,
         m.department, m.batch, m.status, m.expected_graduation, pr.member_since,
         case when pr.show_email then pr.email end as email,
         case when pr.show_phone then pr.phone end as phone
    into r
    from public.members m
    join public.profiles pr on pr.id = m.id
   where m.verify_code = v_code
     and m.member_code is not null
     and m.status in ('active', 'alumni', 'suspended');
  if not found then
    return jsonb_build_object('result', 'invalid');
  end if;

  return jsonb_build_object('result', 'ok', 'member', jsonb_build_object(
    'id', r.id, 'full_name', r.full_name, 'photo_url', r.photo_url, 'member_code', r.member_code,
    'department', r.department, 'batch', r.batch, 'status', r.status,
    'expected_graduation', r.expected_graduation, 'member_since', r.member_since,
    'email', r.email, 'phone', r.phone));
end;
$$;

revoke execute on function public.public_verify_member(text, text) from public, anon, authenticated;
grant execute on function public.public_verify_member(text, text) to service_role;
