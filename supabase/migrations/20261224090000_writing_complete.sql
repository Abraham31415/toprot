-- Next-sentence suggestions in the manuscript editor (Ctrl+Space), from the project's saved references and PDFs.
--
-- Additive and safe to run more than once. Depends on 20261223090000_writing_ai.sql (the writing tools and study_ai_settings, whose
-- drafting switch also turns these suggestions off).

-- A fast model first: the author is waiting at the cursor. max_output_tokens covers thinking and the answer; the app sets low effort.
insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('writing_complete', 'Manuscript editor: suggest the next sentence from saved references and project PDFs (on demand)',
   array['claude-haiku-5-5', 'claude-sonnet-5-5'], 2000, 50000, 1, 0, 60000)
on conflict (feature_key) do nothing;

update public.plans p
   set ai_features = p.ai_features || array['writing_complete']
 where p.is_paid
   and not ('writing_complete' = any (p.ai_features));
