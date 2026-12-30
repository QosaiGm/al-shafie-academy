-- Legacy course enrollments used to grant access to the whole course. Semester access
-- is now determined only by the matching semester_subscriptions row.
create or replace function public.keep_legacy_enrollment_from_granting_course_access()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.status='approved' then new.status:='pending'; end if;
  return new;
end;
$$;
drop trigger if exists keep_legacy_enrollment_from_granting_course_access on public.enrollments;
create trigger keep_legacy_enrollment_from_granting_course_access
before insert or update on public.enrollments
for each row execute function public.keep_legacy_enrollment_from_granting_course_access();

update public.enrollments set status='pending' where status='approved';

-- Ensure access checks cannot infer the other semester from an enrollment record.
create or replace function public.has_semester_access(target_course uuid, target_semester text)
returns boolean language sql stable security definer set search_path=public,auth as $$
  select exists(
    select 1 from public.profiles p
    join public.semester_subscriptions s on s.student_id=p.id
    join public.device_registrations d on d.student_id=p.id
    where p.id=auth.uid() and p.role in ('student','admin') and p.status='approved'
      and s.course_id=target_course and s.semester=target_semester
      and s.academic_branch=case when lower(trim(coalesce(p.academic_branch,''))) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end
      and d.session_id=nullif(auth.jwt()->>'session_id','')::uuid
      and ((s.status='completed' and s.installments_paid=s.installment_count)
        or (s.status='active' and s.installments_paid>0 and now()<=s.grace_until)
        or exists(select 1 from public.payment_submissions ps where ps.student_id=s.student_id and ps.course_id=s.course_id
          and ps.study_plan=s.semester and ps.academic_branch=s.academic_branch and ps.installment_number=s.installments_paid+1
          and ps.status='submitted' and s.grace_until is not null and ps.created_at<=s.grace_until))
  );
$$;
revoke all on function public.has_semester_access(uuid,text) from public,anon;
grant execute on function public.has_semester_access(uuid,text) to authenticated;

