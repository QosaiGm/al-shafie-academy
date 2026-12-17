-- Let teachers set how many successful sign-ins a student may use before a reset.
-- Only the newest session remains valid; refreshing that same session is free.

create table if not exists public.student_login_access (
  student_id uuid primary key references public.profiles(id) on delete cascade,
  login_limit integer not null default 1 check (login_limit between 1 and 20),
  used_logins integer not null default 0 check (used_logins >= 0),
  updated_at timestamptz not null default now()
);

insert into public.student_login_access (student_id, login_limit, used_logins)
select p.id, 1, case when d.session_id is null then 0 else 1 end
from public.profiles p
left join public.device_registrations d on d.student_id = p.id
where p.role = 'student'
on conflict (student_id) do nothing;

alter table public.student_login_access enable row level security;
drop policy if exists "teachers view student login access" on public.student_login_access;
create policy "teachers view student login access"
  on public.student_login_access for select to authenticated
  using (public.is_teacher());
revoke all on public.student_login_access from anon, authenticated;
grant select on public.student_login_access to authenticated;

create or replace function public.claim_student_device(p_device_hash text)
returns text
language plpgsql security definer set search_path = public, auth as $$
declare
  v_user_id uuid := auth.uid();
  v_session_id uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  v_role text;
  v_registered_hash text;
  v_registered_session uuid;
  v_login_limit integer;
  v_used_logins integer;
begin
  if v_user_id is null then
    raise exception 'Sign in required' using errcode = '28000';
  end if;
  if p_device_hash is null or length(p_device_hash) < 20 or length(p_device_hash) > 200 then
    raise exception 'Invalid device identifier' using errcode = '22023';
  end if;
  if v_session_id is null then
    raise exception 'Could not verify this sign-in session. Please sign in again.' using errcode = '42501';
  end if;

  select role into v_role from public.profiles where id = v_user_id;
  if v_role is null then
    raise exception 'Student profile not found' using errcode = 'P0002';
  elsif v_role in ('teacher', 'admin') then
    return v_role;
  elsif v_role <> 'student' then
    raise exception 'Unsupported account type' using errcode = '42501';
  end if;

  insert into public.student_login_access(student_id) values (v_user_id)
  on conflict (student_id) do nothing;
  select login_limit, used_logins into v_login_limit, v_used_logins
  from public.student_login_access where student_id = v_user_id for update;

  select device_hash, session_id into v_registered_hash, v_registered_session
  from public.device_registrations where student_id = v_user_id for update;

  if not found then
    if v_used_logins >= v_login_limit then
      raise exception 'انتهت مرات تسجيل الدخول المسموحة. تواصل مع الأستاذ لفتح الحساب مجددًا.' using errcode = '42501';
    end if;
    insert into public.device_registrations(student_id, device_hash, session_id)
    values (v_user_id, p_device_hash, v_session_id);
    update public.student_login_access set used_logins = used_logins + 1, updated_at = now()
    where student_id = v_user_id;
    return 'student';
  end if;

  if v_registered_session = v_session_id then
    if v_registered_hash is distinct from p_device_hash then
      raise exception 'هذا الحساب مرتبط بمتصفح آخر. تواصل مع الأستاذ لإعادة السماح بتسجيل الدخول.' using errcode = '42501';
    end if;
    return 'student';
  end if;

  if v_used_logins >= v_login_limit then
    raise exception 'انتهت مرات تسجيل الدخول المسموحة. تواصل مع الأستاذ لفتح الحساب مجددًا.' using errcode = '42501';
  end if;

  update public.device_registrations
  set device_hash = p_device_hash, session_id = v_session_id, registered_at = now()
  where student_id = v_user_id;
  update public.student_login_access set used_logins = used_logins + 1, updated_at = now()
  where student_id = v_user_id;
  return 'student';
end;
$$;

create or replace function public.teacher_set_student_login_limit(p_student_id uuid, p_login_limit integer)
returns boolean
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null or not public.is_teacher() then
    raise exception 'Teacher access required' using errcode = '42501';
  end if;
  if p_login_limit is null or p_login_limit < 1 or p_login_limit > 20 then
    raise exception 'Login limit must be between 1 and 20' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_student_id and role = 'student') then
    raise exception 'Student not found' using errcode = 'P0002';
  end if;
  insert into public.student_login_access(student_id, login_limit)
  values (p_student_id, p_login_limit)
  on conflict (student_id) do update
  set login_limit = excluded.login_limit, updated_at = now();
  return true;
end;
$$;

create or replace function public.teacher_reset_student_device(p_student_id uuid)
returns boolean
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null or not public.is_teacher() then
    raise exception 'Teacher access required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_student_id and role = 'student') then
    raise exception 'Student not found' using errcode = 'P0002';
  end if;
  delete from public.device_registrations where student_id = p_student_id;
  insert into public.student_login_access(student_id, used_logins)
  values (p_student_id, 0)
  on conflict (student_id) do update set used_logins = 0, updated_at = now();
  return true;
end;
$$;

revoke all on function public.claim_student_device(text) from public, anon;
revoke all on function public.teacher_set_student_login_limit(uuid, integer) from public, anon;
revoke all on function public.teacher_reset_student_device(uuid) from public, anon;
grant execute on function public.claim_student_device(text) to authenticated;
grant execute on function public.teacher_set_student_login_limit(uuid, integer) to authenticated;
grant execute on function public.teacher_reset_student_device(uuid) to authenticated;
