-- 022: any email on the join form + one-click approval
--
-- 1. members.university_email accepted only @diu.edu.bd addresses. Applicants
--    may now use any valid email (the form prefills their Google email). The
--    column keeps its name; only the check changes to a plain format check.
--
-- 2. verify_and_approve_member(member, trxid): the approvals page's single
--    "Approve" step. In one transaction it marks the payment verified (audit
--    `members.verify_payment`, skipped if it was already verified) and approves
--    via approve_member() (audit `members.approve`, assigns the member code).
--    Same rules as the two old calls: members.approve, never your own, pending
--    only. p_trxid is the TrxID the reviewer confirmed on screen; if the
--    applicant changed it since the page loaded, nothing happens.
--    verify_payment() and approve_member() stay as they were for existing data
--    and scripts; the UI no longer calls verify_payment().

-- 1 ---------------------------------------------------------------------------
alter table public.members drop constraint if exists members_university_email_check;
alter table public.members add constraint members_university_email_check
  check (length(university_email) <= 254
         and university_email ~* '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$');

-- 2 ---------------------------------------------------------------------------
create or replace function public.verify_and_approve_member(p_member uuid, p_trxid text)
returns text  -- the new member code
language plpgsql
security definer
set search_path = ''
as $$
declare m public.members;
begin
  if not public.has_permission('members.approve') then raise exception 'Not allowed'; end if;
  if p_member = auth.uid() then raise exception 'You cannot approve your own application'; end if;
  select * into m from public.members where id = p_member for update;
  if not found then raise exception 'Member not found'; end if;
  if m.status <> 'pending' then raise exception 'Only pending applications can be approved'; end if;
  if m.bkash_trxid is distinct from upper(btrim(coalesce(p_trxid, ''))) then
    raise exception 'The payment details changed since you loaded the page; reload and check again';
  end if;

  if m.payment_verified_at is null then
    update public.members
       set payment_verified_by = auth.uid(), payment_verified_at = now()
     where id = p_member;
    perform public.log_audit('members.verify_payment', 'members', p_member::text,
      jsonb_build_object('trxid', m.bkash_trxid, 'amount', m.fee_amount, 'via', 'approve'));
  end if;

  return public.approve_member(p_member);
end;
$$;

revoke execute on function public.verify_and_approve_member(uuid, text) from public, anon;
grant execute on function public.verify_and_approve_member(uuid, text) to authenticated, service_role;
