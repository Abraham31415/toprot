-- Admin counts leave out suspended accounts (Dec 28). The dashboard, Users, Subscriptions and funnel figures counted every account,
-- including ones an admin had suspended. People counts (registered, new, active, free, paying, conversion, funnel) now leave them
-- out; the dashboard still shows how many are suspended, and the Users page lists them under the Suspended filter or when you
-- search for someone. Money figures (revenue, MRR, refunds, payments) and recorded usage (AI requests, cost) are unchanged,
-- because that money and usage really happened. Nobody's account, plan or access changes.
-- Safe to run more than once.

create or replace function public.admin_overview(p_actor uuid, p_from timestamptz, p_to timestamptz, p_tz text default 'UTC')
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_today timestamptz := date_trunc('day', now() at time zone p_tz) at time zone p_tz;
  v_month timestamptz := date_trunc('month', now() at time zone p_tz) at time zone p_tz;
  v_pct numeric := public.billing_setting_num('payment_fee_pct');
  v_fixed numeric := public.billing_setting_num('payment_fee_fixed_usd');
  v_infra numeric := (select value_num from public.billing_settings where key = 'monthly_infrastructure_cost_usd');
  v_cost numeric; v_usd numeric; v_usd_n int; v_usd_ref numeric; v_credit_value bigint := public.ai_setting('credit_value_micro_usd');
begin
  perform public.admin_assert(p_actor);
  select coalesce(sum(cost_micro_usd + platform_exposure_micro_usd), 0) / 1000000.0 into v_cost from public.ai_usage_events
   where created_at >= p_from and created_at < p_to and status <> 'reserved';
  select coalesce(sum(amount), 0), count(*) into v_usd, v_usd_n from public.payments_live
   where status in ('succeeded', 'refunded') and currency = 'USD' and fulfilled_at >= p_from and fulfilled_at < p_to;
  select coalesce(sum(amount), 0) into v_usd_ref from public.payments_live where status = 'refunded' and currency = 'USD' and refunded_at >= p_from and refunded_at < p_to;
  return jsonb_build_object(
    'tz', p_tz, 'from', p_from, 'to', p_to, 'computed_at', now(),
    'users', jsonb_build_object(
      'total', (select count(*) from auth.users u where not exists (select 1 from public.account_suspensions x where x.user_id = u.id)),
      'new_today', (select count(*) from auth.users u where created_at >= v_today and not exists (select 1 from public.account_suspensions x where x.user_id = u.id)),
      'new_month', (select count(*) from auth.users u where created_at >= v_month and not exists (select 1 from public.account_suspensions x where x.user_id = u.id)),
      'new_in_range', (select count(*) from auth.users u where created_at >= p_from and created_at < p_to and not exists (select 1 from public.account_suspensions x where x.user_id = u.id)),
      'active_today', (select count(distinct a.user_id) from public.admin_activity a where at >= v_today and not exists (select 1 from public.account_suspensions x where x.user_id = a.user_id)),
      'active_30d', (select count(distinct a.user_id) from public.admin_activity a where at >= now() - interval '30 days' and not exists (select 1 from public.account_suspensions x where x.user_id = a.user_id)),
      'active_in_range', (select count(distinct a.user_id) from public.admin_activity a where at >= p_from and at < p_to and not exists (select 1 from public.account_suspensions x where x.user_id = a.user_id)),
      'paying', (select count(*) from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan where pl.is_paid and s.status = 'active' and s.current_period_end > now() and not exists (select 1 from public.account_suspensions x where x.user_id = s.user_id)),
      'paying_by_plan', coalesce((select jsonb_object_agg(plan, n) from (
          select s.plan, count(*) as n from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan
           where pl.is_paid and s.status = 'active' and s.current_period_end > now() and not exists (select 1 from public.account_suspensions x where x.user_id = s.user_id) group by s.plan) x), '{}'::jsonb),
      'suspended', (select count(*) from public.account_suspensions)),
    'revenue', jsonb_build_object(
      'gross_all_time', coalesce((select jsonb_agg(r) from (select currency, sum(amount) as amount, count(*) as payments from public.payments_live where status in ('succeeded', 'refunded') group by currency order by currency) r), '[]'::jsonb),
      'gross_month', coalesce((select jsonb_agg(r) from (select currency, sum(amount) as amount from public.payments_live where status in ('succeeded', 'refunded') and fulfilled_at >= v_month group by currency order by currency) r), '[]'::jsonb),
      'gross_range', coalesce((select jsonb_agg(r) from (select currency, kind, sum(amount) as amount, count(*) as payments from public.payments_live where status in ('succeeded', 'refunded') and fulfilled_at >= p_from and fulfilled_at < p_to group by currency, kind order by currency, kind) r), '[]'::jsonb),
      'refunds_range', coalesce((select jsonb_agg(r) from (select currency, sum(amount) as amount, count(*) as payments from public.payments_live where status = 'refunded' and refunded_at >= p_from and refunded_at < p_to group by currency) r), '[]'::jsonb),
      'mrr_usd', (select coalesce(sum(bp.amount), 0) from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan
                   join public.billing_prices bp on bp.kind = 'plan' and bp.product_key = s.plan and bp.currency = 'USD' and bp.active
                  where pl.is_paid and s.status = 'active' and s.current_period_end > now()),
      'mrr_scheduled_to_end_usd', (select coalesce(sum(bp.amount), 0) from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan
                   join public.billing_prices bp on bp.kind = 'plan' and bp.product_key = s.plan and bp.currency = 'USD' and bp.active
                  where pl.is_paid and s.status = 'active' and s.current_period_end > now() and s.cancel_at_period_end),
      'estimated_fees_usd', round(v_usd * v_pct / 100 + v_usd_n * v_fixed, 2),
      'ai_cost_usd', round(v_cost, 4),
      'infrastructure_monthly_usd', v_infra,
      'estimated_contribution_usd', round(v_usd - v_usd_ref - (v_usd * v_pct / 100 + v_usd_n * v_fixed) - v_cost, 2)),
    'ai', jsonb_build_object(
      'requests', (select count(*) from public.ai_usage_events where created_at >= p_from and created_at < p_to and status <> 'reserved'),
      'input_tokens', (select coalesce(sum(input_tokens), 0) from public.ai_usage_events where created_at >= p_from and created_at < p_to and status <> 'reserved'),
      'output_tokens', (select coalesce(sum(output_tokens), 0) from public.ai_usage_events where created_at >= p_from and created_at < p_to and status <> 'reserved'),
      'cost_month_usd', (select round(coalesce(sum(cost_micro_usd + platform_exposure_micro_usd), 0) / 1000000.0, 4) from public.ai_usage_events where created_at >= v_month and status <> 'reserved'),
      'cost_range_usd', round(v_cost, 4),
      'active_users', (select count(distinct user_id) from public.ai_usage_events where created_at >= p_from and created_at < p_to and status <> 'reserved'),
      'credits_consumed', (select coalesce(sum(charged_mcr), 0) / 1000.0 from public.ai_usage_events where created_at >= p_from and created_at < p_to),
      'purchased_balance_credits', (select coalesce(sum(credits_mcr - used_mcr), 0) / 1000.0 from public.ai_credit_lots_live where source = 'purchase' and expired_at is null and expires_at > now()),
      'credit_value_micro_usd', v_credit_value),
    'research', jsonb_build_object(
      'projects_total', (select count(*) from public.studies),
      'projects_month', (select count(*) from public.studies where created_at >= v_month),
      'projects_range', (select count(*) from public.studies where created_at >= p_from and created_at < p_to),
      'calculations_saved', (select count(*) from public.saved_calculations where created_at >= p_from and created_at < p_to),
      'calculator_completions_tracked', (select count(*) from public.product_events where event = 'calculator_completed' and created_at >= p_from and created_at < p_to),
      'references_saved', (select count(*) from public.study_references where created_at >= p_from and created_at < p_to),
      'documents_generated', (select count(*) from public.generated_outputs where generated_at >= p_from and generated_at < p_to),
      'supervisor_workspaces_in_use', (select count(distinct workspace_id) from public.study_supervisors)),
    'tracking', jsonb_build_object('events_since', (select min(created_at) from public.product_events)));
end $$;


create or replace function public.admin_users_page(p_actor uuid, p_search text default null, p_filter text default 'all', p_limit int default 25, p_offset int default 0)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_out jsonb; v_q text := nullif(trim(coalesce(p_search, '')), ''); v_like text;
begin
  perform public.admin_assert(p_actor);
  v_like := case when v_q is null then null else '%' || replace(replace(replace(lower(v_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  with scope as (
    select u.id, u.created_at from auth.users u left join public.profiles pr on pr.id = u.id
     where (v_like is null or lower(u.email) like v_like escape '\' or lower(coalesce(pr.full_name, '')) like v_like escape '\')
       and case coalesce(p_filter, 'all')
             when 'free' then public.billing_user_plan(u.id) = 'free'
             when 'pro' then public.billing_user_plan(u.id) = 'pro'
             when 'team' then public.billing_user_plan(u.id) = 'team'
             when 'suspended' then exists (select 1 from public.account_suspensions s where s.user_id = u.id)
             when 'recent' then u.created_at > now() - interval '7 days'
             when 'active' then exists (select 1 from public.admin_activity a where a.user_id = u.id and a.at > now() - interval '30 days')
             when 'inactive' then not exists (select 1 from public.admin_activity a where a.user_id = u.id and a.at > now() - interval '30 days')
             else true end
       -- Suspended accounts are counted and listed only under their own filter, or when the admin searches for someone.
       and (coalesce(p_filter, 'all') = 'suspended' or (coalesce(p_filter, 'all') = 'all' and v_like is not null)
            or not exists (select 1 from public.account_suspensions x where x.user_id = u.id))
  ), page as (
    select u.id, u.email, u.created_at, u.last_sign_in_at, pr.full_name, pr.role
      from scope sc join auth.users u on u.id = sc.id left join public.profiles pr on pr.id = u.id
     order by u.created_at desc limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)
  )
  select jsonb_build_object('total', (select count(*) from scope), 'rows', coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', coalesce(p.full_name, ''), 'email', p.email, 'role', p.role, 'registered_at', p.created_at,
      'suspended', exists (select 1 from public.account_suspensions s where s.user_id = p.id),
      'is_admin', exists (select 1 from public.app_admins a where a.user_id = p.id),
      'plan', public.billing_user_plan(p.id),
      'last_activity', greatest(p.last_sign_in_at, (select max(at) from public.admin_activity a where a.user_id = p.id)),
      'projects', (select count(*) from public.studies s where s.owner_id = p.id),
      'credits_available', (public.ai_get_headroom(p.id) ->> 'available_mcr')::numeric / 1000.0,
      'verified_payments', coalesce((select jsonb_agg(x) from (select currency, sum(amount) as amount, count(*) as payments from public.payments_live pa
                                      where pa.user_id = p.id and pa.status in ('succeeded', 'refunded') group by currency) x), '[]'::jsonb)) order by p.created_at desc), '[]'::jsonb))
    into v_out from page p;
  return v_out;
end $$;


create or replace function public.admin_subscriptions(p_actor uuid, p_from timestamptz, p_to timestamptz, p_filter text default 'all', p_search text default null, p_limit int default 25, p_offset int default 0)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_out jsonb; v_q text := nullif(trim(coalesce(p_search, '')), ''); v_like text; v_summary jsonb;
begin
  perform public.admin_assert(p_actor);
  v_like := case when v_q is null then null else '%' || replace(replace(replace(lower(v_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  with s as (
    select s2.*, u.email,
           case when s2.status = 'active' and s2.current_period_end > now() and s2.cancel_at_period_end then 'ending'
                when s2.status = 'active' and s2.current_period_end > now() then 'active'
                when s2.status = 'past_due' then 'past_due' else 'expired' end as state
      from public.ai_subscriptions_live s2 join public.plans pl on pl.plan_key = s2.plan and pl.is_paid left join auth.users u on u.id = s2.user_id
     where v_like is null or lower(u.email) like v_like escape '\'
  ), picked as (
    select * from s where coalesce(p_filter, 'all') = 'all' or state = p_filter
     order by updated_at desc limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)
  )
  select jsonb_build_object('total', (select count(*) from s where coalesce(p_filter, 'all') = 'all' or state = p_filter),
    'rows', coalesce(jsonb_agg(jsonb_build_object(
      'user_id', p.user_id, 'email', p.email, 'plan', p.plan, 'status', p.status, 'state', p.state, 'cancel_at_period_end', p.cancel_at_period_end,
      'current_period_start', p.current_period_start, 'current_period_end', p.current_period_end, 'provider', p.provider, 'provider_subscription_id', p.provider_subscription_id,
      'price_usd', (select bp.amount from public.billing_prices bp where bp.kind = 'plan' and bp.product_key = p.plan and bp.currency = 'USD' and bp.active),
      'currency', 'USD', 'period', 'month',
      'started_at', (select min(pa.fulfilled_at) from public.payments_live pa where pa.user_id = p.user_id and pa.kind = 'subscription' and pa.status in ('succeeded', 'refunded'))) order by p.updated_at desc), '[]'::jsonb))
    into v_out from picked p;
  v_summary := jsonb_build_object(
      'users_total', (select count(*) from auth.users u where not exists (select 1 from public.account_suspensions x where x.user_id = u.id)),
      'active_paid', (select count(*) from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan where pl.is_paid and s.status = 'active' and s.current_period_end > now() and not exists (select 1 from public.account_suspensions x where x.user_id = s.user_id)),
      'active_by_plan', coalesce((select jsonb_object_agg(plan, n) from (select s.plan, count(*) as n from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan
                                    where pl.is_paid and s.status = 'active' and s.current_period_end > now() and not exists (select 1 from public.account_suspensions x where x.user_id = s.user_id) group by s.plan) x), '{}'::jsonb),
      'scheduled_to_end', (select count(*) from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan where pl.is_paid and s.status = 'active' and s.current_period_end > now() and s.cancel_at_period_end and not exists (select 1 from public.account_suspensions x where x.user_id = s.user_id)),
      'expired', (select count(*) from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan where pl.is_paid and (s.status in ('expired', 'canceled') or (s.status = 'active' and s.current_period_end <= now()))),
      'past_due', (select count(*) from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan where pl.is_paid and s.status = 'past_due'),
      'new_in_range', (select count(*) from (select user_id, min(fulfilled_at) as first from public.payments_live where kind = 'subscription' and status in ('succeeded', 'refunded') group by user_id) f where f.first >= p_from and f.first < p_to),
      'renewals_in_range', (select count(*) from public.payments_live p where p.kind = 'subscription' and p.status in ('succeeded', 'refunded') and p.fulfilled_at >= p_from and p.fulfilled_at < p_to
                              and exists (select 1 from public.payments_live q where q.user_id = p.user_id and q.kind = 'subscription' and q.status in ('succeeded', 'refunded') and q.fulfilled_at < p.fulfilled_at)),
      'failed_payments_in_range', (select count(*) from public.payments_live where kind = 'subscription' and status = 'failed' and created_at >= p_from and created_at < p_to),
      'registered_in_range', (select count(*) from auth.users u where u.created_at >= p_from and u.created_at < p_to and not exists (select 1 from public.account_suspensions x where x.user_id = u.id)),
      'registered_in_range_now_paid', (select count(distinct u.id) from auth.users u where u.created_at >= p_from and u.created_at < p_to and not exists (select 1 from public.account_suspensions x where x.user_id = u.id)
                                         and exists (select 1 from public.payments_live p where p.user_id = u.id and p.kind = 'subscription' and p.status in ('succeeded', 'refunded'))));
  return v_out || jsonb_build_object('summary', v_summary);
end $$;


create or replace function public.admin_funnel(p_actor uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return (with cohort as (select u.id from auth.users u where u.created_at >= p_from and u.created_at < p_to and not exists (select 1 from public.account_suspensions x where x.user_id = u.id))
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'tracking_since', (select min(created_at) from public.product_events where event = 'page_view'),
      'visitors', (select count(distinct visitor || (created_at at time zone 'UTC')::date::text) from public.product_events where event = 'page_view' and not authenticated and created_at >= p_from and created_at < p_to),
      'stages', jsonb_build_array(
        jsonb_build_object('key', 'registered', 'label', 'Free registration', 'count', (select count(*) from cohort)),
        jsonb_build_object('key', 'tool', 'label', 'First research activity', 'count', (select count(*) from cohort c where exists (select 1 from public.admin_activity a where a.user_id = c.id))),
        jsonb_build_object('key', 'project', 'label', 'First project created', 'count', (select count(*) from cohort c where exists (select 1 from public.studies s where s.owner_id = c.id))),
        jsonb_build_object('key', 'pro', 'label', 'Paid subscription', 'count', (select count(*) from cohort c where exists (select 1 from public.payments_live p where p.user_id = c.id and p.kind = 'subscription' and p.status in ('succeeded', 'refunded'))))),
      'campaigns', coalesce((select jsonb_agg(r) from (
          select coalesce(e.utm_campaign, '(none)') as campaign, coalesce(e.utm_source, '(none)') as source, count(*) as registrations,
                 count(*) filter (where exists (select 1 from public.admin_activity a where a.user_id = e.user_id)) as active,
                 count(*) filter (where exists (select 1 from public.studies s where s.owner_id = e.user_id)) as with_project,
                 count(*) filter (where exists (select 1 from public.payments_live p where p.user_id = e.user_id and p.kind = 'subscription' and p.status in ('succeeded', 'refunded'))) as paid
            from public.product_events e where e.event = 'signup_attribution' and e.created_at >= p_from and e.created_at < p_to
             and (e.user_id is null or not exists (select 1 from public.account_suspensions x where x.user_id = e.user_id)) group by 1, 2 order by 3 desc limit 15) r), '[]'::jsonb)));
end $$;
