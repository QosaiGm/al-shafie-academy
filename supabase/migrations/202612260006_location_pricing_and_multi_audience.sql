-- Student location is selected during semester signup. Course material targets
-- can include any combination of branch and location audiences.
alter table public.semester_subscriptions
  add column if not exists study_location text check (study_location in ('inside_gaza','outside_gaza'));
alter table public.payment_submissions
  add column if not exists study_location text check (study_location in ('inside_gaza','outside_gaza'));
alter table public.revision_subscriptions
  add column if not exists study_location text check (study_location in ('inside_gaza','outside_gaza'));

alter table public.lessons add column if not exists target_audiences text[] not null default array[
  'scientific_inside_gaza','scientific_outside_gaza','literary_inside_gaza','literary_outside_gaza']::text[];
alter table public.exams add column if not exists target_audiences text[] not null default array[
  'scientific_inside_gaza','scientific_outside_gaza','literary_inside_gaza','literary_outside_gaza']::text[];
alter table public.course_library_resources add column if not exists target_audiences text[] not null default array[
  'scientific_inside_gaza','scientific_outside_gaza','literary_inside_gaza','literary_outside_gaza']::text[];
alter table public.revision_plans add column if not exists target_audiences text[] not null default array[
  'scientific_inside_gaza','scientific_outside_gaza','literary_inside_gaza','literary_outside_gaza']::text[];

update public.lessons set target_audiences=case academic_branch
  when 'scientific' then array['scientific_inside_gaza','scientific_outside_gaza']::text[]
  when 'literary' then array['literary_inside_gaza','literary_outside_gaza']::text[]
  else array['scientific_inside_gaza','scientific_outside_gaza','literary_inside_gaza','literary_outside_gaza']::text[] end
where target_audiences=array['scientific_inside_gaza','scientific_outside_gaza','literary_inside_gaza','literary_outside_gaza']::text[];
update public.exams set target_audiences=case academic_branch
  when 'scientific' then array['scientific_inside_gaza','scientific_outside_gaza']::text[]
  when 'literary' then array['literary_inside_gaza','literary_outside_gaza']::text[]
  else array['scientific_inside_gaza','scientific_outside_gaza','literary_inside_gaza','literary_outside_gaza']::text[] end
where target_audiences=array['scientific_inside_gaza','scientific_outside_gaza','literary_inside_gaza','literary_outside_gaza']::text[];
update public.course_library_resources set target_audiences=case academic_branch
  when 'scientific' then array['scientific_inside_gaza','scientific_outside_gaza']::text[]
  when 'literary' then array['literary_inside_gaza','literary_outside_gaza']::text[]
  else array['scientific_inside_gaza','scientific_outside_gaza','literary_inside_gaza','literary_outside_gaza']::text[] end
where target_audiences=array['scientific_inside_gaza','scientific_outside_gaza','literary_inside_gaza','literary_outside_gaza']::text[];
update public.revision_plans set target_audiences=case academic_branch
  when 'scientific' then array['scientific_inside_gaza','scientific_outside_gaza']::text[]
  when 'literary' then array['literary_inside_gaza','literary_outside_gaza']::text[]
  else array['scientific_inside_gaza','scientific_outside_gaza','literary_inside_gaza','literary_outside_gaza']::text[] end
where target_audiences=array['scientific_inside_gaza','scientific_outside_gaza','literary_inside_gaza','literary_outside_gaza']::text[];

alter table public.platform_settings add column if not exists semester_pricing jsonb not null default '{}'::jsonb;
update public.platform_settings ps set semester_pricing=jsonb_build_object(
  'semester_one_scientific_inside_gaza',jsonb_build_object('price_cents',ps.semester_one_scientific_price_cents,'installments',ps.semester_one_scientific_installments,'amounts_cents',ps.semester_one_scientific_amounts_cents),
  'semester_one_scientific_outside_gaza',jsonb_build_object('price_cents',ps.semester_one_scientific_price_cents,'installments',ps.semester_one_scientific_installments,'amounts_cents',ps.semester_one_scientific_amounts_cents),
  'semester_one_literary_inside_gaza',jsonb_build_object('price_cents',ps.semester_one_literary_price_cents,'installments',ps.semester_one_literary_installments,'amounts_cents',ps.semester_one_literary_amounts_cents),
  'semester_one_literary_outside_gaza',jsonb_build_object('price_cents',ps.semester_one_literary_price_cents,'installments',ps.semester_one_literary_installments,'amounts_cents',ps.semester_one_literary_amounts_cents),
  'semester_two_scientific_inside_gaza',jsonb_build_object('price_cents',ps.semester_two_scientific_price_cents,'installments',ps.semester_two_scientific_installments,'amounts_cents',ps.semester_two_scientific_amounts_cents),
  'semester_two_scientific_outside_gaza',jsonb_build_object('price_cents',ps.semester_two_scientific_price_cents,'installments',ps.semester_two_scientific_installments,'amounts_cents',ps.semester_two_scientific_amounts_cents),
  'semester_two_literary_inside_gaza',jsonb_build_object('price_cents',ps.semester_two_literary_price_cents,'installments',ps.semester_two_literary_installments,'amounts_cents',ps.semester_two_literary_amounts_cents),
  'semester_two_literary_outside_gaza',jsonb_build_object('price_cents',ps.semester_two_literary_price_cents,'installments',ps.semester_two_literary_installments,'amounts_cents',ps.semester_two_literary_amounts_cents))
where ps.id=true and ps.semester_pricing='{}'::jsonb;

create or replace function public.has_content_access(target_course uuid,target_semester text,target_audiences text[])
returns boolean language sql stable security definer set search_path=public,auth as $$
  select exists(
    select 1 from public.profiles p
    join public.semester_subscriptions s on s.student_id=p.id and s.course_id=target_course and s.semester=target_semester
    join public.device_registrations d on d.student_id=p.id
    where p.id=auth.uid() and p.role in ('student','admin') and p.status='approved'
      and s.academic_branch=case when lower(trim(coalesce(p.academic_branch,''))) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end
      and (s.study_location is null or target_audiences @> array[
        (case when lower(trim(coalesce(p.academic_branch,''))) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end)||'_'||s.study_location])
      and d.session_id=nullif(auth.jwt()->>'session_id','')::uuid
      and ((s.status='completed' and s.installments_paid=s.installment_count)
        or (s.status='active' and s.installments_paid between 1 and s.installment_count-1 and s.grace_until is not null and now()<=s.grace_until)
        or exists(select 1 from public.payment_submissions ps where ps.student_id=s.student_id and ps.course_id=s.course_id
          and ps.study_plan=s.semester and ps.academic_branch=s.academic_branch
          and ps.study_location is not distinct from s.study_location
          and ps.installment_number=s.installments_paid+1 and ps.status='submitted'
          and s.grace_until is not null and ps.created_at<=s.grace_until))
      and (target_semester<>'semester_two' or s.study_location is null or exists(
        select 1 from public.payment_submissions ps where ps.student_id=s.student_id and ps.course_id=s.course_id
          and ps.study_plan='semester_two' and ps.academic_branch=s.academic_branch
          and ps.study_location is not distinct from s.study_location and ps.status='approved'))
  );
$$;
revoke all on function public.has_content_access(uuid,text,text[]) from public,anon;
grant execute on function public.has_content_access(uuid,text,text[]) to authenticated;

create or replace function public.matches_student_branch_audience(target_audiences text[])
returns boolean language sql stable security definer set search_path=public,auth as $$
  select exists(select 1 from public.profiles p where p.id=auth.uid() and target_audiences && array[
    (case when lower(trim(coalesce(p.academic_branch,''))) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end)||'_inside_gaza',
    (case when lower(trim(coalesce(p.academic_branch,''))) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end)||'_outside_gaza']);
$$;
revoke all on function public.matches_student_branch_audience(text[]) from public,anon;
grant execute on function public.matches_student_branch_audience(text[]) to authenticated;

drop policy if exists "lessons readable with access" on public.lessons;
drop policy if exists "authenticated lessons preview or active" on public.lessons;
drop policy if exists "authenticated lessons preview or audience access" on public.lessons;
create policy "authenticated lessons preview or audience access" on public.lessons for select to authenticated
using(status='published' and (public.is_teacher_or_admin() or (is_preview and public.matches_student_branch_audience(target_audiences)) or public.has_content_access(course_id,semester,target_audiences)));

drop policy if exists "resources readable with lesson access" on public.lesson_resources;
drop policy if exists "resources readable with audience access" on public.lesson_resources;
create policy "resources readable with audience access" on public.lesson_resources for select to authenticated
using(public.is_teacher_or_admin() or exists(select 1 from public.lessons l where l.id=lesson_id and public.has_content_access(l.course_id,l.semester,l.target_audiences)));

drop policy if exists "exams public if published" on public.exams;
create policy "exams public if published" on public.exams for select to authenticated
using(public.is_teacher_or_admin() or (published and ((open_access and public.matches_student_branch_audience(target_audiences)) or (not open_access and public.has_content_access(course_id,semester,target_audiences)))));
drop policy if exists "questions only via exam access" on public.exam_questions;
create policy "questions only via exam access" on public.exam_questions for select to authenticated
using(public.is_teacher_or_admin() or exists(select 1 from public.exams e where e.id=exam_id and e.published and ((e.open_access and public.matches_student_branch_audience(e.target_audiences)) or (not e.open_access and public.has_content_access(e.course_id,e.semester,e.target_audiences)))));
drop policy if exists "options only via question access" on public.question_options;
create policy "options only via question access" on public.question_options for select to authenticated
using(public.is_teacher_or_admin() or exists(select 1 from public.exam_questions q join public.exams e on e.id=q.exam_id where q.id=question_id and e.published and ((e.open_access and public.matches_student_branch_audience(e.target_audiences)) or (not e.open_access and public.has_content_access(e.course_id,e.semester,e.target_audiences)))));

drop policy if exists "students read available revision plans" on public.revision_plans;
create policy "students read available revision plans" on public.revision_plans for select to authenticated
using(published and (available_from is null or available_from<=now()) and (available_until is null or available_until>now())
  and target_audiences && array[
    (case when lower(trim(coalesce((select p.academic_branch from public.profiles p where p.id=auth.uid()),''))) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end)||'_inside_gaza',
    (case when lower(trim(coalesce((select p.academic_branch from public.profiles p where p.id=auth.uid()),''))) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end)||'_outside_gaza']);

drop policy if exists "students request revision subscription" on public.revision_subscriptions;
create policy "students request revision subscription" on public.revision_subscriptions for insert to authenticated
with check(student_id=auth.uid() and study_location in ('inside_gaza','outside_gaza')
  and academic_branch=coalesce((select case when lower(trim(p.academic_branch)) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end from public.profiles p where p.id=auth.uid()),'scientific')
  and status='submitted' and exists(select 1 from public.revision_plans p where p.id=revision_plan_id and p.published
    and p.price_cents=amount_cents and p.target_audiences @> array[academic_branch||'_'||study_location]
    and (p.available_from is null or p.available_from<=now()) and (p.available_until is null or p.available_until>now())));

create or replace function public.refresh_overdue_semester_subscriptions()
returns integer language plpgsql security definer set search_path=public,auth as $$
declare v_count integer;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='28000'; end if;
  update public.semester_subscriptions s set status='suspended',updated_at=now()
  where s.status='active' and s.installments_paid>0 and s.installments_paid<s.installment_count
    and s.grace_until<now() and not exists(select 1 from public.payment_submissions ps
      where ps.student_id=s.student_id and ps.course_id=s.course_id and ps.study_plan=s.semester
        and ps.academic_branch=s.academic_branch and ps.study_location is not distinct from s.study_location
        and ps.installment_number=s.installments_paid+1 and ps.status='submitted' and ps.created_at<=s.grace_until);
  get diagnostics v_count=row_count;return v_count;
end;
$$;

drop function if exists public.student_submit_semester_payment(uuid,text,text,text,text);
drop function if exists public.student_submit_semester_payment(uuid,text,text,text);
drop function if exists public.student_submit_semester_payment(uuid,text,text,text,text,text);
create function public.student_submit_semester_payment(
  p_course_id uuid,p_semester text,p_receipt_path text,p_payment_method text,p_payment_option text,p_study_location text
) returns jsonb language plpgsql security definer set search_path=public,auth as $$
declare v_student uuid:=auth.uid();v_branch text;v_key text;v_plan jsonb;v_paid smallint;v_count smallint;v_status text;
  v_total integer;v_amount integer;v_installment smallint;v_schedule jsonb;v_existing_location text;v_id uuid;
begin
  if v_student is null then raise exception 'Sign in required' using errcode='28000';end if;
  if p_semester not in ('semester_one','semester_two') then raise exception 'Choose one semester' using errcode='22023';end if;
  if p_study_location not in ('inside_gaza','outside_gaza') then raise exception 'Choose a location' using errcode='22023';end if;
  if p_payment_method not in ('jawwal_pay','bank_of_palestine','palpay') or p_payment_option not in ('installment','full') then raise exception 'Invalid payment selection' using errcode='22023';end if;
  if p_receipt_path is null or split_part(p_receipt_path,'/',1)<>v_student::text then raise exception 'Invalid receipt path' using errcode='42501';end if;
  select case when lower(trim(coalesce(academic_branch,''))) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end
  into v_branch from public.profiles where id=v_student and role='student' and status<>'suspended';
  if not found then raise exception 'Student account is unavailable' using errcode='42501';end if;
  v_key:=p_semester||'_'||v_branch||'_'||p_study_location;
  select semester_pricing->v_key into v_plan from public.platform_settings where id=true;
  if v_plan is null then raise exception 'Teacher has not configured this plan' using errcode='22023';end if;
  v_total:=coalesce((v_plan->>'price_cents')::integer,0);v_count:=coalesce((v_plan->>'installments')::smallint,0);v_schedule:=v_plan->'amounts_cents';
  if v_total<=0 or v_count not between 1 and 12 or jsonb_typeof(v_schedule)<>'array'
     or jsonb_array_length(v_schedule)<>v_count
     or (select sum(value::integer) from jsonb_array_elements_text(v_schedule) as parts(value))<>v_total then
    raise exception 'Teacher payment plan is incomplete or invalid' using errcode='22023';
  end if;
  insert into public.semester_subscriptions as existing(student_id,course_id,semester,academic_branch,study_location,installment_count,installment_amounts_cents,total_amount_cents)
  values(v_student,p_course_id,p_semester,v_branch,p_study_location,v_count,v_schedule,v_total)
  on conflict(student_id,course_id,semester,academic_branch) do update set
    study_location=coalesce(existing.study_location,excluded.study_location),
    installment_count=case when existing.study_location is null and existing.installments_paid=0 then excluded.installment_count else existing.installment_count end,
    installment_amounts_cents=case when existing.study_location is null and existing.installments_paid=0 then excluded.installment_amounts_cents else existing.installment_amounts_cents end,
    total_amount_cents=case when existing.study_location is null and existing.installments_paid=0 then excluded.total_amount_cents else existing.total_amount_cents end;
  select installments_paid,installment_count,total_amount_cents,status,installment_amounts_cents,study_location
  into v_paid,v_count,v_total,v_status,v_schedule,v_existing_location
  from public.semester_subscriptions where student_id=v_student and course_id=p_course_id and semester=p_semester and academic_branch=v_branch for update;
  if v_existing_location is distinct from p_study_location then raise exception 'This semester subscription already uses the other location' using errcode='22023';end if;
  if v_status='completed' or v_paid>=v_count then raise exception 'This semester has already been paid in full' using errcode='22023';end if;
  if p_payment_option='full' and v_paid>0 then raise exception 'Installments have already started; continue with the remaining installments' using errcode='22023';end if;
  if exists(select 1 from public.payment_submissions ps where ps.student_id=v_student and ps.course_id=p_course_id and ps.study_plan=p_semester
    and ps.academic_branch=v_branch and ps.study_location=p_study_location and ps.status='submitted') then
    raise exception 'A receipt for this semester is awaiting teacher review' using errcode='23505';end if;
  if p_payment_option='full' then v_installment:=null;v_amount:=v_total;
  else v_installment:=v_paid+1;v_amount:=(v_schedule->>(v_installment-1))::integer;end if;
  insert into public.payment_submissions(student_id,course_id,receipt_path,status,study_plan,amount_cents,payment_method,installment_number,payment_option,academic_branch,installment_count,study_location)
  values(v_student,p_course_id,p_receipt_path,'submitted',p_semester,v_amount,p_payment_method,v_installment,p_payment_option,v_branch,v_count,p_study_location)
  returning id into v_id;
  return jsonb_build_object('id',v_id,'semester',p_semester,'academic_branch',v_branch,'study_location',p_study_location,'payment_option',p_payment_option,'installment_number',v_installment,'installment_count',v_count,'amount_cents',v_amount);
end;
$$;
revoke all on function public.student_submit_semester_payment(uuid,text,text,text,text,text) from public,anon;
grant execute on function public.student_submit_semester_payment(uuid,text,text,text,text,text) to authenticated;

create or replace function public.review_payment_submission(p_submission_id uuid,p_decision text)
returns jsonb language plpgsql security definer set search_path=public,auth as $$
declare v_student uuid;v_course uuid;v_semester text;v_branch text;v_location text;v_installment smallint;v_option text;
  v_paid smallint;v_count smallint;v_status text;v_due timestamptz;v_new_paid smallint;v_new_due timestamptz;
begin
  if auth.uid() is null or not public.is_teacher_or_admin() then raise exception 'Teacher access required' using errcode='42501';end if;
  if p_decision not in ('approved','rejected') then raise exception 'Invalid payment decision' using errcode='22023';end if;
  select student_id,course_id,study_plan,academic_branch,study_location,installment_number,payment_option
  into v_student,v_course,v_semester,v_branch,v_location,v_installment,v_option
  from public.payment_submissions where id=p_submission_id and status='submitted' for update;
  if not found then raise exception 'Payment submission not found or already reviewed' using errcode='P0002';end if;
  select installments_paid,installment_count,status,next_due_at into v_paid,v_count,v_status,v_due
  from public.semester_subscriptions where student_id=v_student and course_id=v_course and semester=v_semester
    and academic_branch=v_branch and study_location is not distinct from v_location for update;
  if not found then raise exception 'Matching semester subscription not found' using errcode='P0002';end if;
  if v_option='full' then if v_paid<>0 then raise exception 'Installments have already started' using errcode='22023';end if;
  elsif v_installment is null or v_installment<>v_paid+1 then raise exception 'This installment is no longer current' using errcode='22023';end if;
  update public.payment_submissions set status=p_decision,reviewed_by=auth.uid(),reviewed_at=now() where id=p_submission_id;
  if p_decision='rejected' then
    if v_paid=0 then update public.semester_subscriptions set status='pending_payment',updated_at=now()
      where student_id=v_student and course_id=v_course and semester=v_semester and academic_branch=v_branch and study_location is not distinct from v_location;end if;
    return jsonb_build_object('ok',true,'status','rejected');
  end if;
  if v_option='full' then v_new_paid:=v_count;v_new_due:=null;
  else v_new_paid:=v_paid+1;v_new_due:=case when v_new_paid<v_count then greatest(coalesce(v_due,now()),now())+interval '1 month' else null end;end if;
  update public.semester_subscriptions set installments_paid=v_new_paid,status=case when v_new_paid=v_count then 'completed' else 'active' end,
    next_due_at=v_new_due,grace_until=case when v_new_due is null then null else v_new_due+interval '3 days' end,
    completed_at=case when v_new_paid=v_count then now() else null end,updated_at=now()
    where student_id=v_student and course_id=v_course and semester=v_semester and academic_branch=v_branch and study_location is not distinct from v_location;
  update public.profiles set status='approved' where id=v_student and role='student';
  insert into public.enrollments(student_id,course_id,status,study_plan,expires_at) values(v_student,v_course,'approved',v_semester,null)
    on conflict(student_id,course_id) do update set status='approved',study_plan=excluded.study_plan,expires_at=null;
  return jsonb_build_object('ok',true,'status',case when v_new_paid=v_count then 'completed' else 'active' end,'study_location',v_location,
    'installments_paid',v_new_paid,'installment_count',v_count,'next_due_at',v_new_due);
end;
$$;
revoke all on function public.review_payment_submission(uuid,text) from public,anon;
grant execute on function public.review_payment_submission(uuid,text) to authenticated;

drop policy if exists "students and teachers read course library" on public.course_library_resources;
create policy "students and teachers read course library" on public.course_library_resources for select to authenticated
using(public.is_teacher_or_admin() or public.has_content_access(course_id,semester,target_audiences));
drop policy if exists "enrolled students read library materials" on storage.objects;
create policy "enrolled students read library materials" on storage.objects for select to authenticated
using(bucket_id='course-materials' and exists(select 1 from public.course_library_resources r where r.storage_path=name and public.has_content_access(r.course_id,r.semester,r.target_audiences)));
drop policy if exists "enrolled students read permitted course materials" on storage.objects;
create policy "enrolled students read permitted course materials" on storage.objects for select to authenticated
using(bucket_id='course-materials' and exists(select 1 from public.lesson_resources r join public.lessons l on l.id=r.lesson_id where r.storage_path=name and public.has_content_access(l.course_id,l.semester,l.target_audiences)));

create or replace function public.guard_exam_attempt_access()
returns trigger language plpgsql security definer set search_path=public,auth as $$
declare v_course_id uuid; v_semester text; v_targets text[]; v_open boolean;
begin
  if auth.role()='service_role' or public.is_teacher_or_admin() then return new; end if;
  select e.course_id,e.semester,e.target_audiences,e.open_access into v_course_id,v_semester,v_targets,v_open
  from public.exams e where e.id=new.exam_id and e.published;
  if v_course_id is null or new.student_id is distinct from auth.uid()
     or (coalesce(v_open,false) and not public.matches_student_branch_audience(v_targets))
     or (not coalesce(v_open,false) and not public.has_content_access(v_course_id,v_semester,v_targets)) then
    raise exception 'Active matching semester subscription required' using errcode='42501';
  end if;
  return new;
end;
$$;

