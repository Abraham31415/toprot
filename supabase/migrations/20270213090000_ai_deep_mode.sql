-- Standard and Deep for AI features. Standard is every feature exactly as it is today (same models, same limits). Deep is a separate
-- ai_features row, "<feature>_deep", that the person chooses for one request: the strongest model only (no cheaper model to fall back
-- to), a larger output allowance and a higher spending cap per request, so it can read and check more. Deep is on the paid plans,
-- like the assistant's deep mode. Nothing here changes a Standard feature. Safe to run more than once.

insert into public.ai_features (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
select f.feature_key || '_deep',
       left(f.description || ' (Deep: stronger model, reads and checks more)', 300),
       array['claude-opus-5-5'],
       greatest(f.max_output_tokens, (f.max_output_tokens * 3) / 2),
       f.max_input_chars,
       f.max_iterations,
       f.max_tool_calls,
       greatest(f.max_op_cost_micro_usd * 3, 300000)
  from public.ai_features f
 where f.feature_key in ('protocol_review', 'writing_review', 'writing_draft', 'writing_reporting', 'writing_consistency', 'pdf_qa', 'pdf_compare', 'data_analyst')
on conflict (feature_key) do nothing;

-- Every paid plan that has a feature also has its Deep version. The free plan keeps Standard only.
update public.plans p
   set ai_features = p.ai_features || array(
         select f || '_deep' from unnest(p.ai_features) f
          where f in ('protocol_review', 'writing_review', 'writing_draft', 'writing_reporting', 'writing_consistency', 'pdf_qa', 'pdf_compare', 'data_analyst')
            and not (f || '_deep') = any (p.ai_features))
 where p.plan_key <> 'free' and p.is_paid;
