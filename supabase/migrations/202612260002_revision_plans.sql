create table if not exists public.revision_plans (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  semester text not null check (semester in ('semester_one','semester_two')),
  academic_branch text not null default 'all' check (academic_branch in ('scientific','literary','all')),
  title text not null check (length(trim(title)) between 1 and 180),
  description text not null default '',
  published boolean not null default false,
  available_from timestamptz,
  available_until timestamptz,
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  constraint revision_plans_valid_window check (available_from is null or available_until is null or available_until > available_from)
);
create index if not exists revision_plans_course_window_idx on public.revision_plans(course_id, semester, available_from, available_until);
alter table public.revision_plans enable row level security;
drop policy if exists "teachers manage revision plans" on public.revision_plans;
create policy "teachers manage revision plans" on public.revision_plans for all to authenticated
  using (public.is_teacher_or_admin()) with check (public.is_teacher_or_admin());
drop policy if exists "students read available revision plans" on public.revision_plans;
create policy "students read available revision plans" on public.revision_plans for select to authenticated
  using (
    published
    and (available_from is null or available_from <= now())
    and (available_until is null or available_until > now())
    and academic_branch in ('all', coalesce((select case when lower(trim(p.academic_branch)) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end from public.profiles p where p.id=auth.uid()), 'scientific'))
    and public.has_semester_access(course_id, semester)
  );
grant select, insert, update, delete on public.revision_plans to authenticated;

