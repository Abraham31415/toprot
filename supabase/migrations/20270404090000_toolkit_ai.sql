-- Research Toolkit (/tools): AI helps for signed-in accounts.
--
-- 1. "Which tool do I need": from a plain description of a study question, AI picks one calculator and fills the inputs the description
--    states. The person checks them and presses Calculate; the calculator computes every number. (toolkit_pick)
-- 2. After a result: AI explains it in plain words, or writes the sample size justification paragraph for a protocol, from the result
--    the server computed again. Every number is checked against that result. (toolkit_explain)
-- The calculators stay open to everyone without AI or an account. Both helps are charged to the person's own AI credits like every other
-- AI feature, and are on every plan. A Free account may use them a few times a day (toolkit_free_daily_uses, counted per UTC day; failed
-- requests do not count). No table or column is added. Safe to run more than once.

-- 1. The daily allowance for Free accounts ----------------------------------------------------------------------------------------------
insert into public.ai_settings (key, value_num, description) values
  ('toolkit_free_daily_uses', 10, 'AI helps on the Research Toolkit (which tool fits, explain a result, sample size paragraph) a Free account may use per UTC day. Paid from its own credits.')
on conflict (key) do nothing;

-- 2. Metered features ---------------------------------------------------------------------------------------------------------------------
-- One model each, with no cheaper model to fall back to. max_output_tokens covers the model's thinking and its answer.
insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('toolkit_pick', 'Research Toolkit: picks one calculator for a described study question and fills only the inputs the description states',
   array['claude-sonnet-5-5'], 2000, 26000, 1, 0, 60000),
  ('toolkit_explain', 'Research Toolkit: explains a calculator result, or writes a sample size justification paragraph, from the recomputed result',
   array['claude-sonnet-5-5'], 3000, 16000, 1, 0, 60000)
on conflict (feature_key) do nothing;

-- 3. On every plan ------------------------------------------------------------------------------------------------------------------------
update public.plans set ai_features = array_append(ai_features, 'toolkit_pick') where not ('toolkit_pick' = any (ai_features));
update public.plans set ai_features = array_append(ai_features, 'toolkit_explain') where not ('toolkit_explain' = any (ai_features));

-- 4. Where an account stands today: whether it is limited (a plan that is not paid), the limit, and today's uses --------------------------
create or replace function public.toolkit_ai_allowance(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'limited', not coalesce((select p.is_paid from public.plans p where p.plan_key = public.billing_user_plan(p_user)), false),
    'daily', public.ai_setting('toolkit_free_daily_uses'),
    'used', (select count(*) from public.ai_usage_events e
              where e.user_id = p_user and e.feature_key in ('toolkit_pick', 'toolkit_explain') and e.funding_source = 'self'
                and public.ai_utc_day(e.created_at) = public.ai_utc_day(now())
                and ((e.status = 'committed' and e.error_code is null) or (e.status = 'reserved' and e.expires_at > now()))))
$$;
revoke all on function public.toolkit_ai_allowance(uuid) from public, anon, authenticated;
grant execute on function public.toolkit_ai_allowance(uuid) to service_role;

-- 5. The check every AI request goes through (ai_reserve calls it): as before (20270401090000), plus the toolkit's daily limit ------------
create or replace function public.ai_plan_allows(p_user uuid, p_feature text)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select (exists (select 1 from public.plans p where p.plan_key = public.billing_user_plan(p_user) and p_feature = any (p.ai_features))
          and (p_feature not in ('toolkit_pick', 'toolkit_explain')
               or (select not (x.a ->> 'limited')::boolean or (x.a ->> 'used')::bigint < (x.a ->> 'daily')::bigint
                   from (select public.toolkit_ai_allowance(p_user) as a) x)))
      or (p_feature = 'assistant_literature' and public.assistant_literature_access(p_user) = 'free')
$$;
