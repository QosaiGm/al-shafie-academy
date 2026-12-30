-- A legacy enrollment with study_plan='both' was copied into two completed
-- semester_subscriptions. A student who later paid only for semester one could
-- therefore still inherit a completed semester-two row. Keep semester access
-- tied to that exact semester and require an approved payment for semester two.

update public.semester_subscriptions s
set status='pending_payment',
    installments_paid=0,
    next_due_at=null,
    grace_until=null,
    completed_at=null,
    updated_at=now()
where s.semester='semester_two'
  and not exists (
    select 1 from public.payment_submissions ps
    where ps.student_id=s.student_id
      and ps.course_id=s.course_id
      and ps.study_plan='semester_two'
      and ps.academic_branch=s.academic_branch
      and ps.status='approved'
  );

create or replace function public.has_semester_access(target_course uuid, target_semester text)
returns boolean
language sql stable security definer set search_path=public,auth as $$
  select exists (
    select 1
    from public.profiles p
    join public.semester_subscriptions s on s.student_id=p.id
    join public.device_registrations d on d.student_id=p.id
    where p.id=auth.uid()
      and p.role in ('student','admin')
      and p.status='approved'
      and s.course_id=target_course
      and s.semester=target_semester
      and s.academic_branch=case when lower(trim(coalesce(p.academic_branch,''))) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end
      and d.session_id=nullif(auth.jwt()->>'session_id','')::uuid
      and (
        (s.status='completed' and s.installments_paid=s.installment_count)
        or (s.status='active' and s.installments_paid between 1 and s.installment_count-1 and s.grace_until is not null and now()<=s.grace_until)
        or exists (
          select 1 from public.payment_submissions ps
          where ps.student_id=s.student_id
            and ps.course_id=s.course_id
            and ps.study_plan=s.semester
            and ps.academic_branch=s.academic_branch
            and ps.installment_number=s.installments_paid+1
            and ps.status='submitted'
            and s.grace_until is not null
            and ps.created_at<=s.grace_until
        )
      )
      and (
        target_semester<>'semester_two'
        or exists (
          select 1 from public.payment_submissions ps
          where ps.student_id=s.student_id
            and ps.course_id=s.course_id
            and ps.study_plan='semester_two'
            and ps.academic_branch=s.academic_branch
            and ps.status='approved'
        )
      )
  )
$$;
revoke all on function public.has_semester_access(uuid,text) from public,anon;
grant execute on function public.has_semester_access(uuid,text) to authenticated;

create or replace function public.has_course_access(target_course uuid)
returns boolean
language sql stable security definer set search_path=public,auth as $$
  select public.has_semester_access(target_course,'semester_one')
      or public.has_semester_access(target_course,'semester_two')
$$;
revoke all on function public.has_course_access(uuid) from public,anon;
grant execute on function public.has_course_access(uuid) to authenticated;

-- Remove the original course-wide lesson policy if it survived an incomplete
-- migration sequence. The semester-aware policy remains in place.
drop policy if exists "lessons readable with access" on public.lessons;

