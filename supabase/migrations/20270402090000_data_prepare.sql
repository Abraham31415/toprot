-- Data Studio: "Prepare with AI".
--
-- A person describes the column or the checks they need. AI returns a short plan (names of columns, groups of answers, formulas), and
-- ToProt checks it, calculates every value and shows the counts before anything is added. AI is sent column names, labels, types, ranges
-- and counts, never a row. No table or column is added: an approved step is saved with the dataset's version as any other.
-- Safe to run more than once. Without it, the panel still works by hand and only the AI part says it is not available.

-- 1. Metered feature ----------------------------------------------------------------------------------------------------------------
-- One model, with no cheaper model to fall back to. max_output_tokens covers the model's thinking and its answer.
insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('data_prepare', 'Data Studio: a plan for new columns and checks, from column names and counts, never rows',
   array['claude-sonnet-5-5'], 6000, 32000, 1, 0, 100000)
on conflict (feature_key) do nothing;

-- 2. Paid plans only ----------------------------------------------------------------------------------------------------------------
update public.plans
   set ai_features = array_append(ai_features, 'data_prepare')
 where is_paid
   and not ('data_prepare' = any (ai_features));
