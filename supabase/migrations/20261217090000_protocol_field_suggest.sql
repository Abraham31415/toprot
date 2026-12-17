-- AI suggestions for individual protocol fields (objectives, criteria, variables, methods, ethics text).
-- Metered like the reviewer questions: Sonnet first for precise wording, Haiku as the cheaper fallback.

insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('protocol_suggest',
   'AI suggestions for single fields in the protocol builder',
   array['claude-sonnet-5-5', 'claude-haiku-5-5'],
   2048, 40000, 1, 0, 60000)
on conflict (feature_key) do nothing;

-- Every plan that can ask for reviewer questions can also ask for field suggestions.
update public.plans
   set ai_features = array_append(ai_features, 'protocol_suggest'),
       updated_at = now()
 where 'protocol_review' = any (ai_features)
   and not ('protocol_suggest' = any (ai_features));
