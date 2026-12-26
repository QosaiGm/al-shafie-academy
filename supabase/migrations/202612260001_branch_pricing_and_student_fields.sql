-- Branch-specific semester pricing, student email visibility, and access rules.
-- Existing content remains available to both branches unless the teacher tags it.

alter table public.profiles add column if not exists email text not null default '';
update public.profiles p set email = coalesce(u.email, '')
from auth.users u where u.id = p.id and p.email = '';

create or replace function public.create_profile_for_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles as existing(id, full_name, email, role, status, whatsapp_number, academic_branch)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', ''),
    coalesce(new.email, ''),
    'student', 'pending_payment',
    coalesce(new.raw_user_meta_data->>'whatsapp_number', ''),
    coalesce(new.raw_user_meta_data->>'academic_branch', '')
  )
  on conflict (id) do update set
    email = excluded.email,
    full_name = case when existing.full_name = '' then excluded.full_name else existing.full_name end,
    whatsapp_number = case when existing.whatsapp_number = '' then excluded.whatsapp_number else existing.whatsapp_number end,
    academic_branch = case when existing.academic_branch = '' then excluded.academic_branch else existing.academic_branch end;
  return new;
end $$;

create or replace function public.is_teacher_or_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher','admin'))
$$;
revoke all on function public.is_teacher_or_admin() from public, anon;
grant execute on function public.is_teacher_or_admin() to authenticated;

drop policy if exists "teacher admin reads student profiles" on public.profiles;
create policy "teacher admin reads student profiles" on public.profiles
  for select to authenticated using (public.is_teacher_or_admin());
grant select (id, full_name, email, role, status, whatsapp_number, phone_number, school_name, governorate, academic_branch, created_at) on public.profiles to authenticated;

alter table public.platform_settings
  add column if not exists semester_one_scientific_price_cents integer not null default 15000 check (semester_one_scientific_price_cents >= 0),
  add column if not exists semester_one_scientific_installments smallint not null default 3 check (semester_one_scientific_installments between 1 and 12),
  add column if not exists semester_one_scientific_amounts_cents jsonb not null default '[5000,5000,5000]'::jsonb,
  add column if not exists semester_one_literary_price_cents integer not null default 15000 check (semester_one_literary_price_cents >= 0),
  add column if not exists semester_one_literary_installments smallint not null default 3 check (semester_one_literary_installments between 1 and 12),
  add column if not exists semester_one_literary_amounts_cents jsonb not null default '[5000,5000,5000]'::jsonb,
  add column if not exists semester_two_scientific_price_cents integer not null default 0 check (semester_two_scientific_price_cents >= 0),
  add column if not exists semester_two_scientific_installments smallint not null default 3 check (semester_two_scientific_installments between 1 and 12),
  add column if not exists semester_two_scientific_amounts_cents jsonb not null default '[0,0,0]'::jsonb,
  add column if not exists semester_two_literary_price_cents integer not null default 0 check (semester_two_literary_price_cents >= 0),
  add column if not exists semester_two_literary_installments smallint not null default 3 check (semester_two_literary_installments between 1 and 12),
  add column if not exists semester_two_literary_amounts_cents jsonb not null default '[0,0,0]'::jsonb;
create or replace function public.equal_installment_amounts(p_total integer,p_count integer)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(case when n<p_count then p_total/p_count else p_total-(p_total/p_count)*(p_count-1) end order by n),'[]'::jsonb)
  from generate_series(1,greatest(1,p_count)) n
$$;
revoke all on function public.equal_installment_amounts(integer,integer) from public,anon;
grant execute on function public.equal_installment_amounts(integer,integer) to authenticated;
update public.platform_settings set
  semester_one_scientific_price_cents = case when semester_one_scientific_price_cents = 15000 and semester_one_price_cents > 0 then semester_one_price_cents else semester_one_scientific_price_cents end,
  semester_one_literary_price_cents = case when semester_one_literary_price_cents = 15000 and semester_one_price_cents > 0 then semester_one_price_cents else semester_one_literary_price_cents end,
  semester_two_scientific_price_cents = case when semester_two_scientific_price_cents = 0 then semester_two_price_cents else semester_two_scientific_price_cents end,
  semester_two_literary_price_cents = case when semester_two_literary_price_cents = 0 then semester_two_price_cents else semester_two_literary_price_cents end
where id = true;
update public.platform_settings set
  semester_one_scientific_amounts_cents = public.equal_installment_amounts(semester_one_scientific_price_cents,semester_one_scientific_installments),
  semester_one_literary_amounts_cents = public.equal_installment_amounts(semester_one_literary_price_cents,semester_one_literary_installments),
  semester_two_scientific_amounts_cents = public.equal_installment_amounts(semester_two_scientific_price_cents,semester_two_scientific_installments),
  semester_two_literary_amounts_cents = public.equal_installment_amounts(semester_two_literary_price_cents,semester_two_literary_installments)
where id = true;

alter table public.semester_subscriptions
  add column if not exists academic_branch text not null default 'scientific',
  add column if not exists installment_count smallint not null default 3,
  add column if not exists installment_amounts_cents jsonb not null default '[]'::jsonb,
  add column if not exists total_amount_cents integer not null default 0;
update public.semester_subscriptions s set
  academic_branch = case
    when lower(trim(coalesce(p.academic_branch,''))) in ('ادبي','أدبي','literary','arts') then 'literary'
    else 'scientific' end,
  total_amount_cents = case
    when s.total_amount_cents > 0 then s.total_amount_cents
    when s.semester = 'semester_one' then coalesce(ps.semester_one_price_cents,0)
    else coalesce(ps.semester_two_price_cents,0) end,
  installment_amounts_cents = case
    when s.installment_amounts_cents <> '[]'::jsonb then s.installment_amounts_cents
    when s.semester = 'semester_one' then case when coalesce(ps.semester_one_price_cents,0) > 0 then jsonb_build_array(ps.semester_one_price_cents/3,ps.semester_one_price_cents/3,ps.semester_one_price_cents-(ps.semester_one_price_cents/3)*2) else '[0,0,0]'::jsonb end
    else case when coalesce(ps.semester_two_price_cents,0) > 0 then jsonb_build_array(ps.semester_two_price_cents/3,ps.semester_two_price_cents/3,ps.semester_two_price_cents-(ps.semester_two_price_cents/3)*2) else '[0,0,0]'::jsonb end end
from public.profiles p cross join public.platform_settings ps
where p.id = s.student_id and ps.id = true;
alter table public.semester_subscriptions drop constraint if exists semester_subscriptions_student_id_course_id_semester_key;
alter table public.semester_subscriptions drop constraint if exists semester_subscriptions_installments_paid_check;
alter table public.semester_subscriptions drop constraint if exists semester_subscriptions_check;
alter table public.semester_subscriptions drop constraint if exists semester_subscriptions_installment_count_check;
alter table public.semester_subscriptions drop constraint if exists semester_subscriptions_installment_progress_check;
alter table public.semester_subscriptions drop constraint if exists semester_subscriptions_total_amount_check;
alter table public.semester_subscriptions add constraint semester_subscriptions_installments_paid_check check (installments_paid between 0 and 12);
alter table public.semester_subscriptions add constraint semester_subscriptions_installment_count_check check (installment_count between 1 and 12);
alter table public.semester_subscriptions add constraint semester_subscriptions_installment_progress_check
  check ((status = 'completed') = (installments_paid = installment_count));
alter table public.semester_subscriptions add constraint semester_subscriptions_total_amount_check check (total_amount_cents >= 0);
create unique index if not exists semester_subscriptions_student_branch_unique
  on public.semester_subscriptions(student_id, course_id, semester, academic_branch);

alter table public.payment_submissions
  add column if not exists academic_branch text not null default 'scientific',
  add column if not exists installment_count smallint not null default 3;
alter table public.payment_submissions drop constraint if exists payment_submissions_installment_number_check;
alter table public.payment_submissions add constraint payment_submissions_installment_number_check
  check (installment_number between 1 and 12);
update public.payment_submissions ps set academic_branch = case
  when lower(trim(coalesce(p.academic_branch,''))) in ('ادبي','أدبي','literary','arts') then 'literary'
  else 'scientific' end
from public.profiles p where p.id = ps.student_id;
update public.payment_submissions ps set installment_count = s.installment_count
from public.semester_subscriptions s
where s.student_id=ps.student_id and s.course_id=ps.course_id and s.semester=ps.study_plan and s.academic_branch=ps.academic_branch;
alter table public.payment_submissions drop constraint if exists payment_submissions_installment_count_check;
alter table public.payment_submissions add constraint payment_submissions_installment_count_check check (installment_count between 1 and 12);

alter table public.lessons add column if not exists academic_branch text not null default 'all';
alter table public.course_library_resources add column if not exists academic_branch text not null default 'all';
alter table public.exams add column if not exists academic_branch text not null default 'all';
alter table public.exams add column if not exists open_access boolean not null default false;

create or replace function public.has_semester_access(target_course uuid, target_semester text)
returns boolean language sql stable security definer set search_path = public, auth as $$
  select exists (
    select 1
    from public.profiles p
    join public.semester_subscriptions s on s.student_id = p.id
    join public.device_registrations d on d.student_id = p.id
    where p.id = auth.uid() and p.role in ('student','admin') and p.status = 'approved'
      and s.course_id = target_course and s.semester = target_semester
      and s.academic_branch = case when lower(trim(coalesce(p.academic_branch,''))) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end
      and d.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
      and (
        (s.status = 'completed' and s.installments_paid = s.installment_count)
        or (s.status = 'active' and s.installments_paid > 0 and now() <= s.grace_until)
        or exists (
          select 1 from public.payment_submissions ps
          where ps.student_id = s.student_id and ps.course_id = s.course_id
            and ps.study_plan = s.semester and ps.academic_branch = s.academic_branch
            and ps.installment_number = s.installments_paid + 1 and ps.status = 'submitted'
            and s.grace_until is not null and ps.created_at <= s.grace_until
        )
      )
  )
$$;
revoke all on function public.has_semester_access(uuid,text) from public, anon;
grant execute on function public.has_semester_access(uuid,text) to authenticated;

drop policy if exists "authenticated lessons preview or active" on public.lessons;
create policy "authenticated lessons preview or active" on public.lessons for select to authenticated
  using (status = 'published' and (is_preview or public.is_teacher_or_admin() or
    (academic_branch in ('all',coalesce((select case when lower(trim(p.academic_branch)) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end from public.profiles p where p.id=auth.uid()),'scientific'))
      and public.has_semester_access(course_id,semester))));

drop policy if exists "students and teachers read course library" on public.course_library_resources;
create policy "students and teachers read course library" on public.course_library_resources for select to authenticated
  using (public.is_teacher_or_admin() or (academic_branch in ('all',coalesce((select case when lower(trim(p.academic_branch)) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end from public.profiles p where p.id=auth.uid()),'scientific')) and public.has_semester_access(course_id,semester)));
drop policy if exists "enrolled students read library materials" on storage.objects;
create policy "enrolled students read library materials" on storage.objects for select to authenticated
  using (bucket_id='course-materials' and exists (select 1 from public.course_library_resources r
    where r.storage_path=name and r.academic_branch in ('all',coalesce((select case when lower(trim(p.academic_branch)) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end from public.profiles p where p.id=auth.uid()),'scientific'))
      and public.has_semester_access(r.course_id,r.semester)));
drop policy if exists "enrolled students read permitted course materials" on storage.objects;
create policy "enrolled students read permitted course materials" on storage.objects for select to authenticated
  using (bucket_id='course-materials' and exists (select 1 from public.lesson_resources r join public.lessons l on l.id=r.lesson_id
    where r.storage_path=name and l.academic_branch in ('all',coalesce((select case when lower(trim(p.academic_branch)) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end from public.profiles p where p.id=auth.uid()),'scientific'))
      and public.has_semester_access(l.course_id,l.semester)));

drop policy if exists "exams public if published" on public.exams;
create policy "exams public if published" on public.exams for select to authenticated
  using (public.is_teacher_or_admin() or (published
    and academic_branch in ('all',coalesce((select case when lower(trim(p.academic_branch)) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end from public.profiles p where p.id=auth.uid()),'scientific'))
    and (open_access or public.has_semester_access(course_id,semester))));

drop policy if exists "questions only via exam access" on public.exam_questions;
create policy "questions only via exam access" on public.exam_questions for select to authenticated
  using (public.is_teacher_or_admin() or exists (select 1 from public.exams e where e.id=exam_id and e.published
    and e.academic_branch in ('all',coalesce((select case when lower(trim(p.academic_branch)) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end from public.profiles p where p.id=auth.uid()),'scientific'))
    and (e.open_access or public.has_semester_access(e.course_id,e.semester))));
drop policy if exists "options only via question access" on public.question_options;
create policy "options only via question access" on public.question_options for select to authenticated
  using (public.is_teacher_or_admin() or exists (select 1 from public.exam_questions q join public.exams e on e.id=q.exam_id where q.id=question_id and e.published
    and e.academic_branch in ('all',coalesce((select case when lower(trim(p.academic_branch)) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end from public.profiles p where p.id=auth.uid()),'scientific'))
    and (e.open_access or public.has_semester_access(e.course_id,e.semester))));

create or replace function public.guard_exam_attempt_access()
returns trigger language plpgsql security definer set search_path = public, auth as $$
declare v_course_id uuid; v_semester text; v_open boolean; v_content_branch text; v_student_branch text; v_profile_status text;
begin
  if auth.role() = 'service_role' or public.is_teacher_or_admin() then return new; end if;
  select e.course_id,e.semester,e.open_access,e.academic_branch into v_course_id,v_semester,v_open,v_content_branch
    from public.exams e where e.id=new.exam_id and e.published;
  select case when lower(trim(coalesce(p.academic_branch,''))) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end,p.status::text
    into v_student_branch,v_profile_status from public.profiles p where p.id=auth.uid();
  if v_course_id is null or new.student_id is distinct from auth.uid()
     or v_student_branch is null or v_profile_status is null
     or v_content_branch not in ('all',v_student_branch)
     or v_profile_status='suspended'
     or (not coalesce(v_open,false) and not public.has_semester_access(v_course_id,v_semester)) then
    raise exception 'An active subscription is required for this exam' using errcode='42501';
  end if;
  return new;
end;
$$;

create or replace function public.submit_exam_attempt(p_exam_id uuid,p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare
  v_user_id uuid:=auth.uid(); v_course_id uuid; v_semester text; v_open_access boolean; v_exam_branch text;
  v_role text; v_profile_status public.account_status; v_student_branch text; v_question record;
  v_answer text; v_correct_answer text; v_correct boolean; v_score numeric:=0; v_max_score numeric:=0;
  v_question_count integer:=0; v_answer_count integer; v_attempt_id uuid;
begin
  if v_user_id is null then raise exception 'Sign in required' using errcode='28000'; end if;
  if jsonb_typeof(p_answers)<>'object' then raise exception 'Answers must be an object' using errcode='22023'; end if;
  select e.course_id,e.semester,e.open_access,e.academic_branch into v_course_id,v_semester,v_open_access,v_exam_branch
    from public.exams e where e.id=p_exam_id and e.published;
  if not found then raise exception 'Exam is unavailable' using errcode='P0002'; end if;
  select p.role,p.status,case when lower(trim(coalesce(p.academic_branch,''))) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end
    into v_role,v_profile_status,v_student_branch from public.profiles p where p.id=v_user_id;
  if v_role is distinct from 'teacher' and v_role is distinct from 'admin' then
    if v_role is null or v_profile_status is null or v_profile_status='suspended' or v_exam_branch not in ('all',v_student_branch)
       or (not coalesce(v_open_access,false) and (v_profile_status is distinct from 'approved' or not public.has_semester_access(v_course_id,v_semester))) then
      raise exception 'Approved student access is required for this exam' using errcode='42501';
    end if;
  end if;
  select count(*) into v_question_count from public.exam_questions q where q.exam_id=p_exam_id;
  select count(*) into v_answer_count from jsonb_object_keys(p_answers);
  if v_question_count=0 or v_answer_count<>v_question_count then raise exception 'Answer every question in the exam' using errcode='22023'; end if;
  for v_question in select q.id,q.question_type,q.marks from public.exam_questions q where q.exam_id=p_exam_id order by q.question_order,q.id loop
    v_answer:=p_answers->>v_question.id::text;
    if v_answer is null or length(v_answer)>500 then raise exception 'Invalid answer for question %',v_question.id using errcode='22023'; end if;
    if v_question.question_type='multiple_choice' then
      if not exists(select 1 from public.question_options o where o.question_id=v_question.id and lower(trim(o.option_text))=lower(trim(v_answer))) then
        raise exception 'Answer is not one of the available options' using errcode='22023'; end if;
    elsif lower(v_answer) not in ('true','false') then raise exception 'True/false answer must be true or false' using errcode='22023'; end if;
    select k.correct_answer into v_correct_answer from public.exam_answer_keys k where k.question_id=v_question.id;
    if v_correct_answer is null then raise exception 'Exam is missing an answer key' using errcode='23514'; end if;
    v_correct:=lower(trim(v_answer))=lower(trim(v_correct_answer));v_max_score:=v_max_score+v_question.marks;if v_correct then v_score:=v_score+v_question.marks;end if;
  end loop;
  insert into public.exam_attempts(exam_id,student_id,score) values(p_exam_id,v_user_id,v_score) returning id into v_attempt_id;
  insert into public.student_answers(attempt_id,question_id,answer_text,is_correct,marks_awarded)
    select v_attempt_id,q.id,p_answers->>q.id::text,lower(trim(p_answers->>q.id::text))=lower(trim(k.correct_answer)),
      case when lower(trim(p_answers->>q.id::text))=lower(trim(k.correct_answer)) then q.marks else 0 end
    from public.exam_questions q join public.exam_answer_keys k on k.question_id=q.id where q.exam_id=p_exam_id;
  return jsonb_build_object('attempt_id',v_attempt_id,'score',v_score,'max_score',v_max_score);
end;
$$;

create or replace function public.refresh_overdue_semester_subscriptions()
returns integer language plpgsql security definer set search_path = public, auth as $$
declare v_count integer;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='28000'; end if;
  update public.semester_subscriptions s set status='suspended',updated_at=now()
  where s.status='active' and s.installments_paid>0 and s.installments_paid<s.installment_count
    and s.grace_until<now() and not exists (
      select 1 from public.payment_submissions ps where ps.student_id=s.student_id and ps.course_id=s.course_id
        and ps.study_plan=s.semester and ps.academic_branch=s.academic_branch
        and ps.installment_number=s.installments_paid+1 and ps.status='submitted' and ps.created_at<=s.grace_until
    );
  get diagnostics v_count=row_count; return v_count;
end;
$$;

create or replace function public.student_submit_semester_payment(
  p_course_id uuid, p_semester text, p_receipt_path text, p_payment_method text, p_payment_option text
) returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare
  v_student uuid := auth.uid(); v_branch text; v_paid smallint; v_count smallint; v_status text;
  v_total integer; v_amount integer; v_installment smallint; v_schedule jsonb; v_settings public.platform_settings%rowtype; v_id uuid;
begin
  if v_student is null then raise exception 'Sign in required' using errcode='28000'; end if;
  if p_semester not in ('semester_one','semester_two') then raise exception 'Choose one semester' using errcode='22023'; end if;
  if p_payment_method not in ('jawwal_pay','bank_of_palestine','palpay') then raise exception 'Invalid payment method' using errcode='22023'; end if;
  if p_payment_option not in ('installment','full') then raise exception 'Invalid payment option' using errcode='22023'; end if;
  if p_receipt_path is null or split_part(p_receipt_path,'/',1) <> v_student::text then raise exception 'Invalid receipt path' using errcode='42501'; end if;
  select case when lower(trim(coalesce(academic_branch,''))) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end into v_branch
    from public.profiles where id=v_student and role='student' and status <> 'suspended';
  if not found then raise exception 'Student account is unavailable' using errcode='42501'; end if;
  select * into v_settings from public.platform_settings where id=true;
  if not found then raise exception 'Academy payment settings are missing' using errcode='P0002'; end if;
  if v_branch='literary' and p_semester='semester_one' then v_total:=v_settings.semester_one_literary_price_cents; v_count:=v_settings.semester_one_literary_installments; v_schedule:=v_settings.semester_one_literary_amounts_cents;
  elsif v_branch='literary' then v_total:=v_settings.semester_two_literary_price_cents; v_count:=v_settings.semester_two_literary_installments; v_schedule:=v_settings.semester_two_literary_amounts_cents;
  elsif p_semester='semester_one' then v_total:=v_settings.semester_one_scientific_price_cents; v_count:=v_settings.semester_one_scientific_installments; v_schedule:=v_settings.semester_one_scientific_amounts_cents;
  else v_total:=v_settings.semester_two_scientific_price_cents; v_count:=v_settings.semester_two_scientific_installments; v_schedule:=v_settings.semester_two_scientific_amounts_cents; end if;
  if v_total<=0 then raise exception 'The teacher has not set a price for this branch and semester' using errcode='22023'; end if;
  if v_schedule is null or jsonb_array_length(v_schedule)<>v_count or (select sum(value::integer) from jsonb_array_elements_text(v_schedule) as amounts(value))<>v_total then
    raise exception 'Teacher payment schedule does not match the semester price' using errcode='22023'; end if;
  insert into public.semester_subscriptions(student_id,course_id,semester,academic_branch,installment_count,installment_amounts_cents,total_amount_cents)
    values(v_student,p_course_id,p_semester,v_branch,v_count,v_schedule,v_total)
    on conflict(student_id,course_id,semester,academic_branch) do nothing;
  select installments_paid,installment_count,total_amount_cents,status,installment_amounts_cents into v_paid,v_count,v_total,v_status,v_schedule
    from public.semester_subscriptions where student_id=v_student and course_id=p_course_id and semester=p_semester and academic_branch=v_branch for update;
  if v_status='completed' or v_paid>=v_count then raise exception 'This semester has already been paid in full' using errcode='22023'; end if;
  if p_payment_option='full' and v_paid>0 then raise exception 'Installments have already started; continue with the remaining installments' using errcode='22023'; end if;
  if exists(select 1 from public.payment_submissions ps where ps.student_id=v_student and ps.course_id=p_course_id and ps.study_plan=p_semester and ps.academic_branch=v_branch and ps.status='submitted') then
    raise exception 'A receipt for this semester is awaiting teacher review' using errcode='23505'; end if;
  if p_payment_option='full' then v_installment:=null; v_amount:=v_total;
  else v_installment:=v_paid+1; v_amount:=coalesce((v_schedule->>(v_installment-1))::integer,case when v_installment<v_count then v_total/v_count else v_total-((v_total/v_count)*(v_count-1)) end); end if;
  insert into public.payment_submissions(student_id,course_id,receipt_path,status,study_plan,amount_cents,payment_method,installment_number,payment_option,academic_branch,installment_count)
    values(v_student,p_course_id,p_receipt_path,'submitted',p_semester,v_amount,p_payment_method,v_installment,p_payment_option,v_branch,v_count) returning id into v_id;
  return jsonb_build_object('id',v_id,'semester',p_semester,'academic_branch',v_branch,'payment_option',p_payment_option,'installment_number',v_installment,'installment_count',v_count,'amount_cents',v_amount);
end;
$$;

create or replace function public.review_payment_submission(p_submission_id uuid,p_decision text)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare v_student uuid; v_course uuid; v_semester text; v_branch text; v_installment smallint; v_option text; v_sub_status text;
  v_paid smallint; v_count smallint; v_total integer; v_due timestamptz; v_new_paid smallint; v_new_due timestamptz;
begin
  if auth.uid() is null or not public.is_teacher_or_admin() then raise exception 'Teacher access required' using errcode='42501'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'Invalid payment decision' using errcode='22023'; end if;
  select student_id,course_id,study_plan,academic_branch,installment_number,payment_option into v_student,v_course,v_semester,v_branch,v_installment,v_option
    from public.payment_submissions where id=p_submission_id and status='submitted' for update;
  if not found then raise exception 'Payment submission not found or already reviewed' using errcode='P0002'; end if;
  select installments_paid,installment_count,total_amount_cents,status,next_due_at into v_paid,v_count,v_total,v_sub_status,v_due
    from public.semester_subscriptions where student_id=v_student and course_id=v_course and semester=v_semester and academic_branch=v_branch for update;
  if not found then raise exception 'Semester subscription record not found' using errcode='P0002'; end if;
  select payment_option into v_option from public.payment_submissions where id=p_submission_id;
  if v_option='full' then
    if v_paid<>0 then raise exception 'Installments have already started for this semester' using errcode='22023'; end if;
  elsif v_installment is null or v_installment<>v_paid+1 then raise exception 'This installment is no longer current' using errcode='22023'; end if;
  update public.payment_submissions set status=p_decision,reviewed_by=auth.uid(),reviewed_at=now() where id=p_submission_id;
  if p_decision='rejected' then
    if v_paid=0 then update public.semester_subscriptions set status='pending_payment',updated_at=now() where student_id=v_student and course_id=v_course and semester=v_semester and academic_branch=v_branch; end if;
    return jsonb_build_object('ok',true,'status','rejected','payment_option',v_option,'installment_number',v_installment);
  end if;
  if v_option='full' then v_new_paid:=v_count; v_new_due:=null;
  else v_new_paid:=v_paid+1; v_new_due:=case when v_new_paid<v_count then greatest(coalesce(v_due,now()),now())+interval '1 month' else null end; end if;
  update public.semester_subscriptions set installments_paid=v_new_paid,status=case when v_new_paid=v_count then 'completed' else 'active' end,
    next_due_at=v_new_due,grace_until=case when v_new_due is null then null else v_new_due+interval '3 days' end,
    completed_at=case when v_new_paid=v_count then now() else null end,updated_at=now()
    where student_id=v_student and course_id=v_course and semester=v_semester and academic_branch=v_branch;
  update public.profiles set status='approved' where id=v_student and role='student';
  insert into public.enrollments(student_id,course_id,status,study_plan,expires_at) values(v_student,v_course,'approved',v_semester,null)
    on conflict(student_id,course_id) do update set status='approved',study_plan=excluded.study_plan,expires_at=null;
  return jsonb_build_object('ok',true,'status',case when v_new_paid=v_count then 'completed' else 'active' end,'academic_branch',v_branch,
    'payment_option',v_option,'installments_paid',v_new_paid,'installment_count',v_count,'next_due_at',v_new_due);
end;
$$;

revoke all on function public.student_submit_semester_payment(uuid,text,text,text,text) from public,anon;
revoke all on function public.review_payment_submission(uuid,text) from public,anon;
grant execute on function public.student_submit_semester_payment(uuid,text,text,text,text) to authenticated;
grant execute on function public.review_payment_submission(uuid,text) to authenticated;
revoke all on function public.refresh_overdue_semester_subscriptions() from public,anon;
grant execute on function public.refresh_overdue_semester_subscriptions() to authenticated;
revoke all on function public.submit_exam_attempt(uuid,jsonb) from public,anon;
grant execute on function public.submit_exam_attempt(uuid,jsonb) to authenticated;

-- Keep this migration self-contained when the earlier chat migration has not
-- yet been applied in the hosted project.
create table if not exists public.support_chat_messages (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  sender_role text not null check (sender_role in ('student','teacher','admin')),
  body text not null check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
alter table public.support_chat_messages drop constraint if exists support_chat_messages_sender_role_check;
alter table public.support_chat_messages add constraint support_chat_messages_sender_role_check
  check (sender_role in ('student','teacher','admin'));
create index if not exists support_chat_messages_student_time_idx
  on public.support_chat_messages(student_id, created_at);
alter table public.support_chat_messages enable row level security;

drop policy if exists "chat participants read messages" on public.support_chat_messages;
create policy "chat participants read messages" on public.support_chat_messages for select to authenticated
  using (student_id=auth.uid() or public.is_teacher_or_admin());
drop policy if exists "teachers reply in student chats" on public.support_chat_messages;
create policy "teachers reply in student chats" on public.support_chat_messages for insert to authenticated
  with check (public.is_teacher_or_admin() and sender_id=auth.uid() and sender_role in ('teacher','admin'));

