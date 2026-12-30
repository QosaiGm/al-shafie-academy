-- Independent repair for chat setup plus a separately paid revision subscription.
alter table public.profiles add column if not exists email text not null default '';
update public.profiles p set email=u.email from auth.users u where u.id=p.id and p.email='';
create or replace function public.is_teacher_or_admin()
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('teacher','admin'));
$$;
revoke all on function public.is_teacher_or_admin() from public,anon;
grant execute on function public.is_teacher_or_admin() to authenticated;
create table if not exists public.support_chat_messages (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  sender_role text not null,
  body text not null,
  created_at timestamptz not null default now()
);
alter table public.support_chat_messages drop constraint if exists support_chat_messages_sender_role_check;
alter table public.support_chat_messages add constraint support_chat_messages_sender_role_check check (sender_role in ('student','teacher','admin'));
create index if not exists support_chat_messages_student_time_idx on public.support_chat_messages(student_id,created_at);
alter table public.support_chat_messages enable row level security;
drop policy if exists "chat participants read messages" on public.support_chat_messages;
create policy "chat participants read messages" on public.support_chat_messages for select to authenticated using(student_id=auth.uid() or public.is_teacher_or_admin());
drop policy if exists "students send own chat messages" on public.support_chat_messages;
create policy "students send own chat messages" on public.support_chat_messages for insert to authenticated with check(sender_role='student' and sender_id=auth.uid() and student_id=auth.uid());
drop policy if exists "teachers reply in student chats" on public.support_chat_messages;
create policy "teachers reply in student chats" on public.support_chat_messages for insert to authenticated with check(sender_role in ('teacher','admin') and sender_id=auth.uid() and public.is_teacher_or_admin());
grant select,insert on public.support_chat_messages to authenticated;
drop policy if exists "teacher admin reads student profiles" on public.profiles;
create policy "teacher admin reads student profiles" on public.profiles for select to authenticated using(public.is_teacher_or_admin());
grant select (id,full_name,email,whatsapp_number,academic_branch) on public.profiles to authenticated;

alter table public.revision_plans add column if not exists price_cents integer not null default 0 check(price_cents>=0);
drop policy if exists "students read available revision plans" on public.revision_plans;
create policy "students read available revision plans" on public.revision_plans for select to authenticated using(published and (available_from is null or available_from<=now()) and (available_until is null or available_until>now()) and academic_branch in ('all',coalesce((select case when lower(trim(p.academic_branch)) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end from public.profiles p where p.id=auth.uid()),'scientific')));
create table if not exists public.revision_subscriptions (
  id uuid primary key default gen_random_uuid(),
  revision_plan_id uuid not null references public.revision_plans(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  academic_branch text not null check(academic_branch in ('scientific','literary')),
  amount_cents integer not null check(amount_cents>=0),
  receipt_path text not null,
  payment_method text not null default 'jawwal_pay' check(payment_method in ('jawwal_pay','bank_of_palestine','palpay')),
  status text not null default 'submitted' check(status in ('submitted','approved','rejected')),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists revision_subscriptions_plan_student_idx on public.revision_subscriptions(revision_plan_id,student_id,created_at desc);
alter table public.revision_subscriptions enable row level security;
drop policy if exists "students read own revision subscriptions" on public.revision_subscriptions;
create policy "students read own revision subscriptions" on public.revision_subscriptions for select to authenticated using(student_id=auth.uid() or public.is_teacher_or_admin());
drop policy if exists "students request revision subscription" on public.revision_subscriptions;
create policy "students request revision subscription" on public.revision_subscriptions for insert to authenticated with check(student_id=auth.uid() and academic_branch=coalesce((select case when lower(trim(p.academic_branch)) in ('ادبي','أدبي','literary','arts') then 'literary' else 'scientific' end from public.profiles p where p.id=auth.uid()),'scientific') and status='submitted' and exists(select 1 from public.revision_plans p where p.id=revision_plan_id and p.published and p.price_cents=amount_cents and p.academic_branch in ('all',academic_branch) and (p.available_from is null or p.available_from<=now()) and (p.available_until is null or p.available_until>now())));
drop policy if exists "teachers review revision subscriptions" on public.revision_subscriptions;
create policy "teachers review revision subscriptions" on public.revision_subscriptions for update to authenticated using(public.is_teacher_or_admin()) with check(public.is_teacher_or_admin());
grant select,insert,update on public.revision_subscriptions to authenticated;

