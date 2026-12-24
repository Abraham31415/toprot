-- Data extraction: "Fill from the PDF".
--
-- The AI proposes a value for each field of the review's extraction form from the study's own PDF, each with a quote that is checked
-- word for word against the stored text (and, for a number, that the number is in the quote). Nothing is saved until the reviewer
-- accepts values and saves the form. No new table.
-- One model only, with no cheaper model to fall back to. On the paid plans, like the evidence table fill.
-- Needs 20261227090000_evidence_fill.sql (the AI credit system and plans) and 20270302090000_review_extraction.sql first.
-- Additive and safe to run more than once.

insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('extraction_fill', 'Data extraction: propose a study''s values for the review''s extraction form from its PDF, each with a verified quote',
   array['claude-sonnet-5-5'], 10000, 90000, 1, 0, 250000)
on conflict (feature_key) do nothing;

update public.plans
   set ai_features = array_append(ai_features, 'extraction_fill')
 where is_paid
   and not ('extraction_fill' = any (ai_features));
