-- Data Studio: suggestions from one step to another, for the analysis log.
--
-- The analysis log is one record per dataset of what was done and why: Prepare's steps (saved with the version, each with its note),
-- each analysis (its settings, how the adjusted factors were chosen, and why it was run) and these suggestions. A suggestion is made by
-- one AI step for another, for example the results chat proposing a smaller adjusted model. It waits in the target step until the
-- person opens or dismisses it, and nothing is ever applied by itself. Rows are written by the server only; members read them.
-- Safe to run more than once.

create table if not exists public.ds_suggestions (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies (id) on delete cascade,
  dataset_id uuid not null references public.ds_datasets (id) on delete cascade,
  -- The result the suggestion came from, when it came from one.
  analysis_id uuid references public.ds_analyses (id) on delete set null,
  from_step text not null check (from_step in ('results', 'analyse', 'prepare')),
  to_step text not null check (to_step in ('analyse', 'prepare')),
  title text not null check (char_length(title) between 1 and 200),
  why text not null default '' check (char_length(why) <= 600),
  -- For the Statistical Laboratory: the method and its checked settings. For Prepare: the request to start from.
  method text check (method is null or method ~ '^[a-z][a-z0-9_]{1,60}$'),
  params jsonb,
  request text check (request is null or char_length(request) <= 400),
  status text not null default 'open' check (status in ('open', 'opened', 'dismissed')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  constraint ds_suggestions_params_size check (params is null or pg_column_size(params) <= 20000),
  constraint ds_suggestions_has_content check ((to_step = 'analyse' and method is not null and params is not null) or (to_step = 'prepare' and request is not null))
);

create index if not exists ds_suggestions_dataset_idx on public.ds_suggestions (dataset_id, created_at desc);

alter table public.ds_suggestions enable row level security;
drop policy if exists ds_suggestions_read on public.ds_suggestions;
create policy ds_suggestions_read on public.ds_suggestions for select to authenticated using ((select public.can_read_study(study_id)));
revoke insert, update, delete on public.ds_suggestions from anon, authenticated;
