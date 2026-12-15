-- Evidence table: "Fill this row from the PDF".
--
-- Additive and safe to run more than once. Depends on the AI credit system (20261109120000_ai_usage_credits.sql), the plans table
-- (20261115090000_billing_plans_payments.sql) and the evidence table (20261216090000_evidence_and_inline_comments.sql).
--
-- The AI proposes a value for each evidence-table column from the reference's own PDF, each with a quote that is checked word for word
-- against the stored text. Nothing is saved until the researcher accepts a cell. No new table: accepted values are ordinary cells.

-- 1. Metered feature ----------------------------------------------------------------------------------------------------------------
-- max_output_tokens covers the model's thinking and its answer together; the app sets a medium effort.
insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('evidence_fill', 'Evidence table: propose a row''s values from the reference''s PDF, each with a verified quote',
   array['claude-sonnet-5-5', 'claude-haiku-5-5'], 8000, 90000, 1, 0, 200000)
on conflict (feature_key) do nothing;

-- 2. Paid plans only ----------------------------------------------------------------------------------------------------------------
update public.plans
   set ai_features = array_append(ai_features, 'evidence_fill')
 where is_paid
   and not ('evidence_fill' = any (ai_features));
