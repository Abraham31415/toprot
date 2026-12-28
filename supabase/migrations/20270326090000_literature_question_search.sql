-- Literature Explorer: start a search from a plain research question.
--
-- Additive and safe to run more than once. Depends on the AI credit system (20261109120000_ai_usage_credits.sql) and the plans table
-- (20261115090000_billing_plans_payments.sql).
--
--  * ai_features  lit_query_builder: the question's concepts (PICO, PECO and similar) with MeSH headings and free-text synonyms, from
--                 which the app builds an editable PubMed query. Every MeSH heading is checked against NLM's MeSH vocabulary in the app
--                 and one that is not found is left out. One model (Claude Sonnet 5.5) and nothing falls back to a cheaper one.
--                 max_output_tokens covers the model's thinking and its answer; the worst case is about 70 credits and a usual
--                 question uses far fewer.
--  * plans        on every plan, the free plan included, because searching is where every project starts. It uses the person's
--                 own AI credits like every other feature.

insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('lit_query_builder', 'Literature search: a plain research question turned into concepts, MeSH headings (checked against MeSH) and an editable PubMed query',
   array['claude-sonnet-5-5'], 6000, 12000, 1, 0, 100000)
on conflict (feature_key) do nothing;

update public.plans p
   set ai_features = p.ai_features || array['lit_query_builder']
 where not ('lit_query_builder' = any (p.ai_features));

notify pgrst, 'reload schema';
