-- Plan PR 44: the case report consent checkbox. On the straight-to-manuscript path a case report asks the author to confirm that the
-- patient (or a parent or guardian) gave written consent for publication; journals require it. It is the author's own record, not a
-- REC step and not a lock. Safe to run more than once.

alter table public.studies add column if not exists case_consent_confirmed_at timestamptz;
alter table public.studies add column if not exists case_consent_confirmed_by uuid references public.profiles (id) on delete set null;
