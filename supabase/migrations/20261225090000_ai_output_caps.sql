-- Output caps for the older AI features, sized for thinking.
--
-- Additive and safe to run more than once. Depends on the AI credit system (20261109120000_ai_usage_credits.sql) and the feature rows
-- added by 20261113090000_writing_and_pdf_library.sql, 20261114090000_ai_research_assistant.sql and 20261126090000_data_studio.sql.
--
-- The current Claude models think before answering, and max_output_tokens (sent as max_tokens) covers the thinking and the answer
-- together. The old caps (1500 to 4096) could cut an answer off, which then failed as unreadable after the tokens were spent. The app
-- now sets an explicit effort on every call and checks the stop reason; these caps give each call room to finish.
--
-- greatest() never lowers a value an administrator already raised. Two per-operation cost ceilings are raised so the larger cap
-- still lets every model in the chain run on the largest allowed input (routeCandidates drops a model whose worst case exceeds it).
-- Only the cap is reserved up front; what is charged is always the real usage.

update public.ai_features f
   set max_output_tokens     = greatest(f.max_output_tokens, v.max_output_tokens),
       max_op_cost_micro_usd = greatest(f.max_op_cost_micro_usd, v.max_op_cost_micro_usd),
       updated_at            = now()
  from (values
          ('pdf_qa',              8000, 150000),
          ('pdf_compare',        12000, 250000),
          ('data_analyst',        6000, 150000),
          ('protocol_review',    10000, 300000),
          ('assistant_light',     6000, 100000),
          ('assistant_standard', 12000, 300000),
          ('assistant_deep',     16000, 750000)
       ) as v (feature_key, max_output_tokens, max_op_cost_micro_usd)
 where f.feature_key = v.feature_key
   and (f.max_output_tokens < v.max_output_tokens or f.max_op_cost_micro_usd < v.max_op_cost_micro_usd);
