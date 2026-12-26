-- Certainty of evidence (GRADE) for a review's outcomes, for the Summary of findings table (PRISMA 2020 items 15 and 22).
-- One row per outcome: the reviewers' judgements on the five GRADE domains (and the upgrades for observational evidence), the saved
-- Data Studio meta-analysis that gives its effect, and the numbers for the table. Safe to run more than once.

create table if not exists public.review_grade_outcomes (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 300),
  importance text not null default 'critical' check (importance in ('critical', 'important', 'limited')),
  start text not null default 'high' check (start in ('high', 'low')),
  domains jsonb not null default '{}'::jsonb check (jsonb_typeof(domains) = 'object' and octet_length(domains::text) <= 20000),
  upgrades jsonb not null default '{}'::jsonb check (jsonb_typeof(upgrades) = 'object' and octet_length(upgrades::text) <= 1000),
  analysis_id uuid references public.ds_analyses (id) on delete set null,
  assumed_risk numeric check (assumed_risk is null or (assumed_risk >= 0 and assumed_risk <= 1000)),
  participants integer check (participants is null or participants between 0 and 100000000),
  studies integer check (studies is null or studies between 0 and 100000),
  effect_note text not null default '' check (char_length(effect_note) <= 1000),
  comments text not null default '' check (char_length(comments) <= 2000),
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists review_grade_outcomes_study_idx on public.review_grade_outcomes (study_id, display_order);
create index if not exists review_grade_outcomes_analysis_idx on public.review_grade_outcomes (analysis_id) where analysis_id is not null;

alter table public.review_grade_outcomes enable row level security;
drop policy if exists review_grade_outcomes_read on public.review_grade_outcomes;
create policy review_grade_outcomes_read on public.review_grade_outcomes for select to authenticated using (study_id in (select public.my_study_ids(false)));
drop policy if exists review_grade_outcomes_insert on public.review_grade_outcomes;
create policy review_grade_outcomes_insert on public.review_grade_outcomes for insert to authenticated
  with check (study_id in (select public.my_study_ids(true)) and updated_by = (select auth.uid()));
drop policy if exists review_grade_outcomes_update on public.review_grade_outcomes;
create policy review_grade_outcomes_update on public.review_grade_outcomes for update to authenticated
  using (study_id in (select public.my_study_ids(true))) with check (study_id in (select public.my_study_ids(true)) and updated_by = (select auth.uid()));
drop policy if exists review_grade_outcomes_delete on public.review_grade_outcomes;
create policy review_grade_outcomes_delete on public.review_grade_outcomes for delete to authenticated using (study_id in (select public.my_study_ids(true)));
grant select, insert, update, delete on public.review_grade_outcomes to authenticated;
revoke all on public.review_grade_outcomes from anon;
