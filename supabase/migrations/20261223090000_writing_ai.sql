-- AI help in the manuscript editor.
--
-- Additive and safe to run more than once. Depends on the AI credit system (20261109120000_ai_usage_credits.sql), the plans table
-- (20261115090000_billing_plans_payments.sql) and project roles (20261120090000_collab_foundation.sql).
--
--  * ai_features        five metered writing tools, each with its own model chain and hard limits
--  * plans              the writing tools are added to every paid plan
--  * study_ai_settings  per-project switch for AI drafting; the project owner or a supervisor (reviewer) may change it

-- 1. Writing tools ----------------------------------------------------------------------------------------------------------------------
-- max_output_tokens covers the model's thinking and its answer together; the app sets a low or medium effort on every call.
insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('writing_rewrite', 'Manuscript editor: rewrite a selected passage (clarify, shorten, academic tone, grammar)',
   array['claude-sonnet-5-5', 'claude-haiku-5-5'], 4000, 20000, 1, 0, 100000),
  ('writing_review', 'Manuscript editor: supervisor-style comments on one section, each tied to a quoted passage',
   array['claude-sonnet-5-5', 'claude-haiku-5-5'], 6000, 60000, 1, 0, 200000),
  ('writing_support', 'Manuscript editor: find saved references and project PDFs that support or contradict a claim',
   array['claude-sonnet-5-5', 'claude-haiku-5-5'], 4000, 60000, 1, 0, 150000),
  ('writing_consistency', 'Manuscript editor: compare the Methods with the registered protocol',
   array['claude-sonnet-5-5', 'claude-haiku-5-5'], 6000, 100000, 1, 0, 250000),
  ('writing_draft', 'Manuscript editor: draft one section only from the project''s own material, citing saved references',
   array['claude-opus-5-5', 'claude-sonnet-5-5'], 10000, 120000, 1, 0, 500000)
on conflict (feature_key) do nothing;

-- 2. Plans ------------------------------------------------------------------------------------------------------------------------------
update public.plans p
   set ai_features = p.ai_features || array(
         select f from unnest(array['writing_rewrite', 'writing_review', 'writing_support', 'writing_consistency', 'writing_draft']) f
          where not (f = any (p.ai_features)))
 where p.is_paid
   and not (array['writing_rewrite', 'writing_review', 'writing_support', 'writing_consistency', 'writing_draft'] <@ p.ai_features);

-- 3. AI drafting switch per project -----------------------------------------------------------------------------------------------------
-- No row means drafting is allowed (subject to the plan and credits, like every AI feature).
create table if not exists public.study_ai_settings (
  study_id         uuid primary key references public.studies (id) on delete cascade,
  drafting_allowed boolean not null default true,
  updated_by       uuid references auth.users (id) on delete set null,
  updated_at       timestamptz not null default now()
);

alter table public.study_ai_settings enable row level security;

drop policy if exists "study_ai_settings_read" on public.study_ai_settings;
create policy "study_ai_settings_read" on public.study_ai_settings for select
  using (public.can_read_study(study_id));

drop policy if exists "study_ai_settings_insert" on public.study_ai_settings;
create policy "study_ai_settings_insert" on public.study_ai_settings for insert
  with check (public.study_role(study_id, auth.uid()) in ('owner', 'reviewer') and updated_by = auth.uid());

drop policy if exists "study_ai_settings_update" on public.study_ai_settings;
create policy "study_ai_settings_update" on public.study_ai_settings for update
  using (public.study_role(study_id, auth.uid()) in ('owner', 'reviewer'))
  with check (public.study_role(study_id, auth.uid()) in ('owner', 'reviewer') and updated_by = auth.uid());

revoke all on public.study_ai_settings from anon, authenticated;
grant select, insert, update on public.study_ai_settings to authenticated;
