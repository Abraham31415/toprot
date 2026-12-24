-- Dual screening: two reviewers screen each record independently, disagreements are listed for someone to resolve, and agreement
-- (percentage and Cohen's kappa) is reported for the methods section.
--
-- 1. study_review_settings.dual_screening: the review screens with two independent reviewers. Off by default, so single-reviewer
--    reviews work exactly as before.
-- 2. reference_screening_votes: each reviewer's own decision on a record at title and abstract or at full text. One row per reviewer,
--    record and stage. A reviewer adds, changes and removes only their own votes.
-- 3. reference_screening.ta_resolved / ft_resolved: the final decision at that stage was set by hand (resolving a disagreement, or a
--    decision made before dual screening was switched on), so later votes do not change it. reference_screening stays the final
--    decision that the PRISMA diagram counts.
--
-- Needs 20261217090000_search_log_and_screening.sql and 20270227090000_faster_access_rules.sql (its my_study_ids) first. Additive and
-- safe to run more than once. Apply before deploying the code.

alter table public.study_review_settings add column if not exists dual_screening boolean not null default false;

alter table public.reference_screening add column if not exists ta_resolved boolean not null default false;
alter table public.reference_screening add column if not exists ft_resolved boolean not null default false;

create table if not exists public.reference_screening_votes (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies (id) on delete cascade,
  reference_id uuid not null,
  reviewer_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  stage text not null check (stage in ('title_abstract', 'full_text')),
  decision text not null,
  reason text not null default '' check (char_length(reason) <= 300),
  updated_at timestamptz not null default now(),
  unique (study_id, reference_id, reviewer_id, stage),
  foreign key (study_id, reference_id) references public.study_references (study_id, id) on delete cascade,
  constraint reference_screening_votes_decision check (
    (stage = 'title_abstract' and decision in ('include', 'exclude', 'maybe'))
    or (stage = 'full_text' and decision in ('include', 'exclude', 'not_retrieved'))),
  -- A full-text exclusion needs its reason, as the final decision does.
  constraint reference_screening_votes_reason check (stage <> 'full_text' or decision <> 'exclude' or char_length(btrim(reason)) > 0)
);
create index if not exists reference_screening_votes_study_idx on public.reference_screening_votes (study_id, stage);
create index if not exists reference_screening_votes_reference_idx on public.reference_screening_votes (reference_id);

alter table public.reference_screening_votes enable row level security;
drop policy if exists reference_screening_votes_read on public.reference_screening_votes;
create policy reference_screening_votes_read on public.reference_screening_votes for select to authenticated
  using (study_id in (select public.my_study_ids(false)));
drop policy if exists reference_screening_votes_insert on public.reference_screening_votes;
create policy reference_screening_votes_insert on public.reference_screening_votes for insert to authenticated
  with check (study_id in (select public.my_study_ids(true)) and reviewer_id = (select auth.uid()));
drop policy if exists reference_screening_votes_update on public.reference_screening_votes;
create policy reference_screening_votes_update on public.reference_screening_votes for update to authenticated
  using (study_id in (select public.my_study_ids(true)) and reviewer_id = (select auth.uid()))
  with check (study_id in (select public.my_study_ids(true)) and reviewer_id = (select auth.uid()));
drop policy if exists reference_screening_votes_delete on public.reference_screening_votes;
create policy reference_screening_votes_delete on public.reference_screening_votes for delete to authenticated
  using (study_id in (select public.my_study_ids(true)) and reviewer_id = (select auth.uid()));
grant select, insert, update, delete on public.reference_screening_votes to authenticated;
revoke all on public.reference_screening_votes from anon;
