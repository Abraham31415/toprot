-- Review AI help at full text and for risk of bias.
--
-- Additive and safe to run more than once. Depends on the AI credit system (20261109120000_ai_usage_credits.sql), the plans table
-- (20261115090000_billing_plans_payments.sql), screening (20261217090000_search_log_and_screening.sql) and risk of bias (20270303090000_review_risk_of_bias.sql).
--
--  * ai_features            screening_fulltext_suggest: include, exclude or unsure from the study's PDF, checked against the protocol
--                           criteria, with an exclusion reason and a quote checked word for word against the PDF (Claude Sonnet 5.5).
--                           rob_suggest: an answer for each domain, item or question of the review's risk-of-bias tool from the PDF,
--                           each with a quote checked against the PDF (Claude Opus 5.5, the strongest model, for judgements).
--                           One model each and nothing falls back to a cheaper one. Paid plans, like the other review AI help.
--  * review_ai_suggestions  each person's latest suggestion per study (and per tool and outcome for risk of bias), so a reload shows it
--                           without paying again. Read only by the person who asked for it, so two reviewers stay independent. A
--                           suggestion is never a decision or a judgement: those are saved only when the reviewer uses one.

-- 1. Metered features ---------------------------------------------------------------------------------------------------------------
insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('screening_fulltext_suggest', 'Screening: include/exclude/unsure at full text from the study''s PDF, checked against the protocol criteria, with a verified quote',
   array['claude-sonnet-5-5'], 3000, 90000, 1, 0, 250000),
  ('rob_suggest', 'Risk of bias: an answer for each domain or question of the review''s tool from the study''s PDF, each with a verified quote',
   array['claude-opus-5-5'], 16000, 90000, 1, 0, 1200000)
on conflict (feature_key) do nothing;

-- 2. Paid plans only ----------------------------------------------------------------------------------------------------------------
update public.plans p
   set ai_features = p.ai_features || array(
         select f from unnest(array['screening_fulltext_suggest', 'rob_suggest']) f
          where not (f = any (p.ai_features)))
 where p.is_paid
   and not (array['screening_fulltext_suggest', 'rob_suggest'] <@ p.ai_features);

-- 3. Suggestions --------------------------------------------------------------------------------------------------------------------
create table if not exists public.review_ai_suggestions (
  study_id     uuid not null references public.studies (id) on delete cascade,
  reference_id uuid not null,
  kind         text not null check (kind in ('full_text', 'rob')),
  tool         text not null default '' check (char_length(tool) <= 40),
  outcome      text not null default '' check (char_length(outcome) <= 200),
  created_by   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  payload      jsonb not null check (pg_column_size(payload) <= 100000),
  model        text check (char_length(model) <= 80),
  created_at   timestamptz not null default now(),
  primary key (study_id, reference_id, kind, tool, outcome, created_by),
  foreign key (study_id, reference_id) references public.study_references (study_id, id) on delete cascade
);
create index if not exists review_ai_suggestions_reference_idx on public.review_ai_suggestions (reference_id);
create index if not exists review_ai_suggestions_creator_idx on public.review_ai_suggestions (created_by);

alter table public.review_ai_suggestions enable row level security;

drop policy if exists review_ai_suggestions_read on public.review_ai_suggestions;
create policy review_ai_suggestions_read on public.review_ai_suggestions for select to authenticated
  using (created_by = (select auth.uid()) and study_id in (select public.my_study_ids(false)));
drop policy if exists review_ai_suggestions_insert on public.review_ai_suggestions;
create policy review_ai_suggestions_insert on public.review_ai_suggestions for insert to authenticated
  with check (created_by = (select auth.uid()) and study_id in (select public.my_study_ids(true)));
drop policy if exists review_ai_suggestions_update on public.review_ai_suggestions;
create policy review_ai_suggestions_update on public.review_ai_suggestions for update to authenticated
  using (created_by = (select auth.uid()) and study_id in (select public.my_study_ids(true)))
  with check (created_by = (select auth.uid()) and study_id in (select public.my_study_ids(true)));
drop policy if exists review_ai_suggestions_delete on public.review_ai_suggestions;
create policy review_ai_suggestions_delete on public.review_ai_suggestions for delete to authenticated
  using (created_by = (select auth.uid()) and study_id in (select public.my_study_ids(true)));

revoke all on public.review_ai_suggestions from anon;
grant select, insert, update, delete on public.review_ai_suggestions to authenticated;

notify pgrst, 'reload schema';
