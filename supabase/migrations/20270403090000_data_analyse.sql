-- Data Studio: "Analyse with AI".
--
-- From the protocol's objectives (or, without a protocol, the aim the person writes), AI proposes one Data Studio analysis per objective,
-- with its columns and a one-line reason. ToProt checks each proposal against the data, the person ticks, changes or drops each one,
-- and ToProt's own engine computes every number when they run. AI is sent the objectives, planned analyses, protocol variables and the
-- columns' names, labels, types, ranges and counts, never a row or a category's answers. No table or column is added.
-- Safe to run more than once. Without it, the panel still offers the protocol's own plan and only the AI part says it is not available.

-- 1. Metered feature ----------------------------------------------------------------------------------------------------------------
-- One model, with no cheaper model to fall back to. max_output_tokens covers the model's thinking and its answer.
insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('data_analyse', 'Data Studio: one proposed analysis per objective, from the protocol and column names and counts, never rows',
   array['claude-sonnet-5-5'], 8000, 32000, 1, 0, 120000)
on conflict (feature_key) do nothing;

-- 2. Paid plans only ----------------------------------------------------------------------------------------------------------------
update public.plans
   set ai_features = array_append(ai_features, 'data_analyse')
 where is_paid
   and not ('data_analyse' = any (ai_features));
