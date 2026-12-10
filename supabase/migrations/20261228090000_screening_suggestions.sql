-- Screening helper: AI suggestions at title and abstract.
--
-- Additive and safe to run more than once. Depends on the AI credit system (20261109120000_ai_usage_credits.sql), the plans table
-- (20261115090000_billing_plans_payments.sql) and screening (20261217090000_search_log_and_screening.sql).
--
--  * ai_features                       screening_suggest: Claude Haiku 5.5, up to 10 records per request
--  * plans                             paid plans only
--  * reference_screening_suggestions   the latest suggestion per record, so a reload shows it without paying again. A suggestion is
--                                      never a decision: decisions stay in reference_screening, recorded only when the researcher
--                                      accepts one. criteria_key ties it to the criteria it was checked against.

-- 1. Metered feature ----------------------------------------------------------------------------------------------------------------
insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('screening_suggest', 'Screening: include/exclude/unsure suggestions at title and abstract, checked against the protocol criteria',
   array['claude-haiku-5-5'], 4000, 60000, 1, 0, 20000)
on conflict (feature_key) do nothing;

-- 2. Paid plans only ----------------------------------------------------------------------------------------------------------------
update public.plans
   set ai_features = array_append(ai_features, 'screening_suggest')
 where is_paid
   and not ('screening_suggest' = any (ai_features));

-- 3. Suggestions --------------------------------------------------------------------------------------------------------------------
create table if not exists public.reference_screening_suggestions (
  study_id        uuid not null references public.studies (id) on delete cascade,
  reference_id    uuid not null,
  suggestion      text not null check (suggestion in ('include', 'exclude', 'unsure')),
  reason          text not null check (char_length(reason) <= 400),
  criteria        text[] not null default '{}' check (cardinality(criteria) <= 12),
  quote           text check (char_length(quote) <= 4000),
  downgraded_from text check (downgraded_from in ('include', 'exclude')),
  criteria_key    text not null check (char_length(criteria_key) <= 32),
  model           text check (char_length(model) <= 80),
  created_by      uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  primary key (study_id, reference_id),
  foreign key (study_id, reference_id) references public.study_references (study_id, id) on delete cascade
);
create index if not exists reference_screening_suggestions_reference_idx on public.reference_screening_suggestions (reference_id);

alter table public.reference_screening_suggestions enable row level security;

drop policy if exists reference_screening_suggestions_read on public.reference_screening_suggestions;
create policy reference_screening_suggestions_read on public.reference_screening_suggestions for select to authenticated
  using (public.can_read_study(study_id));
drop policy if exists reference_screening_suggestions_insert on public.reference_screening_suggestions;
create policy reference_screening_suggestions_insert on public.reference_screening_suggestions for insert to authenticated
  with check (public.can_write_study(study_id) and created_by = auth.uid());
drop policy if exists reference_screening_suggestions_update on public.reference_screening_suggestions;
create policy reference_screening_suggestions_update on public.reference_screening_suggestions for update to authenticated
  using (public.can_write_study(study_id)) with check (public.can_write_study(study_id) and created_by = auth.uid());
drop policy if exists reference_screening_suggestions_delete on public.reference_screening_suggestions;
create policy reference_screening_suggestions_delete on public.reference_screening_suggestions for delete to authenticated
  using (public.can_write_study(study_id));

revoke all on public.reference_screening_suggestions from anon;
grant select, insert, update, delete on public.reference_screening_suggestions to authenticated;
