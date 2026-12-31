-- Sample size: "Find published figures".
--
-- Proposes figures an objective's calculation needs (a prevalence, a standard deviation, an odds ratio) from the project's own papers or
-- from papers a database search finds, each with a quote found word for word. Nothing is filled in until the researcher picks a figure.
-- The figure's source is kept inside protocol_versions.objective_sample_sizes, so no table or column is added. Safe to run more than once.

-- 1. Metered feature ----------------------------------------------------------------------------------------------------------------
-- One model, with no cheaper model to fall back to. max_output_tokens covers the model's thinking and its answer.
insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('sample_size_figures', 'Sample size: published figures for one objective''s calculation, each with a verified quote',
   array['claude-sonnet-5-5'], 10000, 70000, 1, 0, 200000)
on conflict (feature_key) do nothing;

-- 2. Paid plans only ----------------------------------------------------------------------------------------------------------------
update public.plans
   set ai_features = array_append(ai_features, 'sample_size_figures')
 where is_paid
   and not ('sample_size_figures' = any (ai_features));
