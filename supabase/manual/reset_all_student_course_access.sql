-- One-time operational reset: make every student subscribe again for course access.
-- Student profiles and payment history are preserved. Current unreviewed receipts
-- are marked rejected so students can submit fresh receipts.
begin;

-- Cancel any receipt still awaiting review; keep the receipt and its audit row.
update public.payment_submissions
set status='rejected',
    reviewed_at=coalesce(reviewed_at,now())
where status='submitted';

-- Reset all semester subscriptions, including completed semesters.
update public.semester_subscriptions
set status='pending_payment',
    installments_paid=0,
    next_due_at=null,
    grace_until=null,
    completed_at=null,
    updated_at=now();

-- Keep any old course-wide enrollment from granting access.
update public.enrollments
set status='pending'
where status='approved';

-- Revoke free course-content exceptions for this reset. Teachers can re-enable
-- individual previews/open-access exams later from the dashboard.
update public.lessons set is_preview=false where is_preview;
update public.exams set open_access=false where open_access;

commit;

-- Verify no active/completed semester access remains.
select status, count(*) as subscriptions
from public.semester_subscriptions
group by status
order by status;

select count(*) as pending_payment_receipts
from public.payment_submissions
where status='submitted';

select count(*) as active_free_preview_lessons
from public.lessons
where is_preview;

select count(*) as open_access_exams
from public.exams
where open_access;

