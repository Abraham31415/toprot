-- AI research assistant: one free "Ask the literature" question for each account.
--
-- Ask the literature is part of the paid plans. An account on the Free plan may now use it once, paid from the one-time credits it already
-- has, so no credits are added. A question counts once it has been answered: one that failed, timed out or was declined does not, and nor
-- does one a team paid for. No table or column is added. Safe to run more than once.

-- 1. Where an account stands: 'plan' (its plan has the feature), 'free' (its free question is still there), 'used' or 'none' -------------
create or replace function public.assistant_literature_access(p_user uuid) returns text
language sql stable security definer set search_path = public, pg_temp
as $$
  select case
    when exists (select 1 from public.plans p where p.plan_key = public.billing_user_plan(p_user) and 'assistant_literature' = any (p.ai_features)) then 'plan'
    when public.billing_user_plan(p_user) <> 'free' then 'none'
    when exists (
      select 1 from public.ai_usage_events e
       where e.user_id = p_user and e.feature_key = 'assistant_literature' and e.funding_source = 'self'
         and ((e.status = 'committed' and e.error_code is null) or (e.status = 'reserved' and e.expires_at > now()))) then 'used'
    else 'free'
  end
$$;
revoke all on function public.assistant_literature_access(uuid) from public, anon, authenticated;
grant execute on function public.assistant_literature_access(uuid) to service_role;

-- 2. The check every AI request goes through (ai_reserve calls it): as before, plus the free question ------------------------------------
create or replace function public.ai_plan_allows(p_user uuid, p_feature text)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (select 1 from public.plans p where p.plan_key = public.billing_user_plan(p_user) and p_feature = any (p.ai_features))
      or (p_feature = 'assistant_literature' and public.assistant_literature_access(p_user) = 'free')
$$;
