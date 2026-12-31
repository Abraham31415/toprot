-- AI research assistant: "Ask the literature".
--
-- Answers a question from papers it finds in the literature databases, as well as the project's own references and PDFs. Every statement
-- needs a quote found word for word in a paper's title or abstract. Additive and safe to run more than once. No new table.

-- 1. Metered feature ----------------------------------------------------------------------------------------------------------------
-- One model, with no cheaper model to fall back to. max_output_tokens covers the model's thinking and its answer over the whole request.
insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('assistant_literature', 'Research assistant: answer a question from papers found in the literature databases, each statement with a verified quote',
   array['claude-sonnet-5-5'], 14000, 150000, 6, 8, 400000)
on conflict (feature_key) do nothing;

-- 2. Paid plans only ----------------------------------------------------------------------------------------------------------------
update public.plans
   set ai_features = array_append(ai_features, 'assistant_literature')
 where is_paid
   and not ('assistant_literature' = any (ai_features));
