-- 014: admins correct a member's fixed details
--
-- Members can only change student ID, department, batch and expected
-- graduation while their application is pending/rejected (007's
-- enforce_member_change). Afterwards someone with members.edit corrects them
-- through this function. It refuses the caller's own record, keeps
-- active/alumni in step with the new graduation month, and writes audit_log
-- with a from/to diff (the row trigger also records the full row change).

create or replace function public.admin_update_member(
  p_member_id       uuid,
  p_student_id      text,
  p_department      text,
  p_batch           text,
  p_graduation_date date
)
returns text  -- the member's status afterwards
language plpgsql
security definer
set search_path = ''
as $$
declare
  m        public.members;
  sid      text := regexp_replace(coalesce(p_student_id, ''), '\s', '', 'g');
  dept     text := regexp_replace(btrim(coalesce(p_department, '')), '\s+', ' ', 'g');
  bat      text := btrim(coalesce(p_batch, ''));
  grad     date := date_trunc('month', p_graduation_date)::date;
  st       text;
  changes  jsonb := '{}';
begin
  if not public.has_permission('members.edit') then raise exception 'Not allowed'; end if;
  if p_member_id = auth.uid() then raise exception 'You cannot edit your own membership record'; end if;
  if grad is null then raise exception 'Expected graduation is required'; end if;
  if sid !~ '^[0-9][0-9-]{5,19}$' then raise exception 'Invalid student ID'; end if;
  if length(dept) not between 2 and 60 then raise exception 'Department must be 2–60 characters'; end if;
  if bat !~ '^[0-9]{1,3}$' then raise exception 'Batch must be a number'; end if;
  if extract(year from grad) not between 2000 and extract(year from current_date) + 8 then
    raise exception 'Pick a realistic graduation month';
  end if;

  select * into m from public.members where id = p_member_id for update;
  if not found then raise exception 'Member not found'; end if;

  if sid is distinct from m.student_id then
    if exists (select 1 from public.members where student_id = sid and id <> p_member_id) then
      raise exception 'That student ID belongs to another member';
    end if;
    changes := changes || jsonb_build_object('student_id', jsonb_build_object('from', m.student_id, 'to', sid));
  end if;
  if dept is distinct from m.department then
    changes := changes || jsonb_build_object('department', jsonb_build_object('from', m.department, 'to', dept));
  end if;
  if bat is distinct from m.batch then
    changes := changes || jsonb_build_object('batch', jsonb_build_object('from', m.batch, 'to', bat));
  end if;
  if grad is distinct from m.expected_graduation then
    changes := changes || jsonb_build_object('expected_graduation', jsonb_build_object('from', m.expected_graduation, 'to', grad));
  end if;

  st := case when m.status in ('active', 'alumni') then public.member_status_for(grad) else m.status end;
  if changes = '{}' then return m.status; end if;
  if st is distinct from m.status then
    changes := changes || jsonb_build_object('status', jsonb_build_object('from', m.status, 'to', st));
  end if;

  update public.members
     set student_id = sid, department = dept, batch = bat, expected_graduation = grad, status = st
   where id = p_member_id;
  perform public.log_audit('members.edit_details', 'members', p_member_id::text, changes);
  return st;
end;
$$;

revoke execute on function public.admin_update_member(uuid, text, text, text, date) from public, anon;
grant execute on function public.admin_update_member(uuid, text, text, text, date) to authenticated;
