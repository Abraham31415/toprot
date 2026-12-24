-- Risk-of-bias assessments for reviews: RoB 2, ROBINS-I, QUADAS-2 and the Newcastle-Ottawa Scale (cohort and case-control).
--
-- review_rob_assessments: one assessment of one included study with one tool (and, for RoB 2 and ROBINS-I, one result or outcome).
-- answers holds the domain judgements with their support (or, for the Newcastle-Ottawa Scale, the option chosen for each item);
-- overall is the assessor's overall judgement, left empty to use the one the tool's guidance suggests. A second person can mark the
-- assessment as checked, as reviews usually report.
--
-- Owners and editors change assessments; every member reads them. Needs 20270227090000_faster_access_rules.sql (its my_study_ids)
-- first. Additive and safe to run more than once. Apply before deploying.

create table if not exists public.review_rob_assessments (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies (id) on delete cascade,
  reference_id uuid not null,
  tool text not null check (tool in ('rob2', 'robins_i', 'quadas2', 'nos_cohort', 'nos_case_control')),
  outcome text not null default '' check (char_length(outcome) <= 200),
  answers jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 50000),
  overall text check (overall is null or char_length(overall) <= 20),
  assessed_by uuid default auth.uid() references public.profiles (id) on delete set null,
  checked_by uuid references public.profiles (id) on delete set null,
  checked_at timestamptz,
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (study_id, reference_id, tool, outcome),
  foreign key (study_id, reference_id) references public.study_references (study_id, id) on delete cascade,
  constraint review_rob_assessments_checked check ((checked_by is null) = (checked_at is null))
);
create index if not exists review_rob_assessments_study_idx on public.review_rob_assessments (study_id, tool);
create index if not exists review_rob_assessments_reference_idx on public.review_rob_assessments (reference_id);

alter table public.review_rob_assessments enable row level security;
drop policy if exists review_rob_assessments_read on public.review_rob_assessments;
create policy review_rob_assessments_read on public.review_rob_assessments for select to authenticated using (study_id in (select public.my_study_ids(false)));
drop policy if exists review_rob_assessments_insert on public.review_rob_assessments;
create policy review_rob_assessments_insert on public.review_rob_assessments for insert to authenticated
  with check (study_id in (select public.my_study_ids(true)) and updated_by = (select auth.uid()));
drop policy if exists review_rob_assessments_update on public.review_rob_assessments;
create policy review_rob_assessments_update on public.review_rob_assessments for update to authenticated
  using (study_id in (select public.my_study_ids(true))) with check (study_id in (select public.my_study_ids(true)) and updated_by = (select auth.uid()));
drop policy if exists review_rob_assessments_delete on public.review_rob_assessments;
create policy review_rob_assessments_delete on public.review_rob_assessments for delete to authenticated using (study_id in (select public.my_study_ids(true)));
grant select, insert, update, delete on public.review_rob_assessments to authenticated;
revoke all on public.review_rob_assessments from anon;
