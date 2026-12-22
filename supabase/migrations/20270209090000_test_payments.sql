-- Test payments (Dec 22). Payments made while the payment provider ran on test keys were counted as real revenue in the admin
-- pages. This marks them instead of deleting them: payments.is_test, and "live" views that leave out test payments, plans paid only
-- with test payments, and credits bought with test payments. The admin figures are rebuilt on those views. The admin lists still
-- show every payment, with is_test so the page can tag the test ones. Nobody's plan, access or credits change.
-- Safe to run more than once.

alter table public.payments add column if not exists is_test boolean not null default false;

-- Every payment before Dec 22, 10:42 UTC was a test run (the owner's word on Dec 22). Payments after that are marked by the app,
-- which records the provider's mode when it creates or confirms a payment.
update public.payments set is_test = true where not is_test and created_at < timestamptz '2026-12-22 10:42:00+00';

create index if not exists payments_live_idx on public.payments (status, fulfilled_at) where not is_test;

-- Real payments only.
create or replace view public.payments_live as select * from public.payments where not is_test;

-- Plans for the admin figures: a plan whose holder paid for it only with test payments is left out. A plan with no payment at all
-- (for example one an admin granted) is kept, as before.
create or replace view public.ai_subscriptions_live as
  select s.* from public.ai_subscriptions s
   where not (exists (select 1 from public.payments p where p.user_id = s.user_id and p.kind = 'subscription' and p.is_test)
              and not exists (select 1 from public.payments p where p.user_id = s.user_id and p.kind = 'subscription' and not p.is_test));

create or replace view public.team_subscriptions_live as
  select s.* from public.team_subscriptions s
   where not (exists (select 1 from public.payments p where p.team_id = s.team_id and p.kind in ('team_subscription', 'team_seats') and p.is_test)
              and not exists (select 1 from public.payments p where p.team_id = s.team_id and p.kind in ('team_subscription', 'team_seats') and not p.is_test));

-- Credit lots for the admin figures: credits bought with a test payment are left out. Granted credits are kept.
create or replace view public.ai_credit_lots_live as
  select l.* from public.ai_credit_lots l
   where l.payment_id is null or not exists (select 1 from public.payments p where p.id = l.payment_id and p.is_test);

-- Read only by the admin functions below (security definer), never by the browser roles.
do $$
declare v text;
begin
  foreach v in array array['payments_live', 'ai_subscriptions_live', 'team_subscriptions_live', 'ai_credit_lots_live'] loop
    execute format('revoke all on public.%I from public, anon, authenticated', v);
    execute format('grant select on public.%I to service_role', v);
  end loop;
end $$;

create or replace function public.admin_revenue(p_actor uuid, p_from timestamptz, p_to timestamptz, p_tz text default 'UTC')
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_pct numeric := public.billing_setting_num('payment_fee_pct'); v_fixed numeric := public.billing_setting_num('payment_fee_fixed_usd');
        v_infra numeric := (select value_num from public.billing_settings where key = 'monthly_infrastructure_cost_usd');
        v_gross numeric; v_n int; v_ref numeric; v_ai numeric; v_days numeric := greatest(extract(epoch from (p_to - p_from)) / 86400.0, 0);
begin
  perform public.admin_assert(p_actor);
  select coalesce(sum(amount), 0), count(*) into v_gross, v_n from public.payments_live where status in ('succeeded', 'refunded') and currency = 'USD' and fulfilled_at >= p_from and fulfilled_at < p_to;
  select coalesce(sum(amount), 0) into v_ref from public.payments_live where status = 'refunded' and currency = 'USD' and refunded_at >= p_from and refunded_at < p_to;
  select coalesce(sum(cost_micro_usd + platform_exposure_micro_usd), 0) / 1000000.0 into v_ai from public.ai_usage_events where created_at >= p_from and created_at < p_to and status <> 'reserved';
  return jsonb_build_object(
    'tz', p_tz, 'from', p_from, 'to', p_to,
    'by_currency', coalesce((select jsonb_agg(r) from (
        select currency,
               sum(amount) filter (where kind = 'subscription') as subscription,
               sum(amount) filter (where kind = 'pack') as credit_topups,
               sum(amount) as gross, count(*) as payments
          from public.payments_live where status in ('succeeded', 'refunded') and fulfilled_at >= p_from and fulfilled_at < p_to group by currency order by currency) r), '[]'::jsonb),
    'refunds', coalesce((select jsonb_agg(r) from (select currency, sum(amount) as amount, count(*) as payments from public.payments_live where status = 'refunded' and refunded_at >= p_from and refunded_at < p_to group by currency) r), '[]'::jsonb),
    'pending', (select jsonb_build_object('payments', count(*), 'amount_usd', coalesce(sum(amount) filter (where currency = 'USD'), 0)) from public.payments_live where status = 'pending' and created_at > now() - interval '2 days'),
    'usd', jsonb_build_object(
      'gross', v_gross, 'refunds', v_ref, 'estimated_fees', round(v_gross * v_pct / 100 + v_n * v_fixed, 2),
      'net_collected_estimate', round(v_gross - v_ref - (v_gross * v_pct / 100 + v_n * v_fixed), 2),
      'ai_cost', round(v_ai, 4),
      'infrastructure_cost', case when v_infra is null then null else round(v_infra * v_days / 30.0, 2) end,
      'estimated_contribution', round(v_gross - v_ref - (v_gross * v_pct / 100 + v_n * v_fixed) - v_ai - coalesce(v_infra * v_days / 30.0, 0), 2),
      'contribution_excludes_infrastructure', v_infra is null,
      'chargebacks', null),
    'by_plan', coalesce((select jsonb_agg(r) from (select product_key as plan, currency, sum(amount) as amount, count(*) as payments from public.payments_live
                                                   where kind = 'subscription' and status in ('succeeded', 'refunded') and fulfilled_at >= p_from and fulfilled_at < p_to group by 1, 2 order by 3 desc) r), '[]'::jsonb),
    'series', coalesce((select jsonb_agg(r order by r.day) from (
        select d.day,
               coalesce((select sum(amount) from public.payments_live p where p.status in ('succeeded', 'refunded') and p.currency = 'USD' and p.kind = 'subscription'
                          and (p.fulfilled_at at time zone p_tz)::date = d.day), 0) as subscription_usd,
               coalesce((select sum(amount) from public.payments_live p where p.status in ('succeeded', 'refunded') and p.currency = 'USD' and p.kind = 'pack'
                          and (p.fulfilled_at at time zone p_tz)::date = d.day), 0) as topups_usd,
               coalesce((select sum(cost_micro_usd + platform_exposure_micro_usd) / 1000000.0 from public.ai_usage_events e where e.status <> 'reserved'
                          and (e.created_at at time zone p_tz)::date = d.day), 0) as ai_cost_usd,
               (select count(*) from (select user_id, min(fulfilled_at) as first from public.payments_live where kind = 'subscription' and status in ('succeeded', 'refunded') group by user_id) f
                 where (f.first at time zone p_tz)::date <= d.day) as cumulative_subscribers
          from generate_series((p_from at time zone p_tz)::date, ((p_to - interval '1 second') at time zone p_tz)::date, interval '1 day') as d(day)) r), '[]'::jsonb));
end $$;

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
      'total', (select count(*) from auth.users),
      'new_today', (select count(*) from auth.users where created_at >= v_today),
      'new_month', (select count(*) from auth.users where created_at >= v_month),
      'new_in_range', (select count(*) from auth.users where created_at >= p_from and created_at < p_to),
      'active_today', (select count(distinct user_id) from public.admin_activity where at >= v_today),
      'active_30d', (select count(distinct user_id) from public.admin_activity where at >= now() - interval '30 days'),
      'active_in_range', (select count(distinct user_id) from public.admin_activity where at >= p_from and at < p_to),
      'paying', (select count(*) from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan where pl.is_paid and s.status = 'active' and s.current_period_end > now()),
      'paying_by_plan', coalesce((select jsonb_object_agg(plan, n) from (
          select s.plan, count(*) as n from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan
           where pl.is_paid and s.status = 'active' and s.current_period_end > now() group by s.plan) x), '{}'::jsonb),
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

create or replace function public.admin_credits(p_actor uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_cv bigint := public.ai_setting('credit_value_micro_usd'); v_avail_sub numeric; v_avail_lots numeric; v_reserved numeric;
begin
  perform public.admin_assert(p_actor);
  -- Unspent allowance in periods that are still running.
  select coalesce(sum(greatest(allowance_mcr - used_mcr - reserved_mcr, 0)), 0) into v_avail_sub from public.ai_credit_periods
   where period_end is null or period_end > now();
  select coalesce(sum(greatest(credits_mcr - used_mcr - reserved_mcr, 0)), 0) into v_avail_lots from public.ai_credit_lots_live where expired_at is null and expires_at > now();
  select coalesce((select sum(reserved_mcr) from public.ai_credit_periods where period_end is null or period_end > now()), 0)
       + coalesce((select sum(reserved_mcr) from public.ai_credit_lots_live where expired_at is null), 0) into v_reserved;
  return jsonb_build_object(
    'allocated', jsonb_build_object(
      'subscription_credits', (select coalesce(sum(allowance_mcr), 0) / 1000.0 from public.ai_credit_periods where kind = 'pro'),
      'introductory_credits', (select coalesce(sum(allowance_mcr), 0) / 1000.0 from public.ai_credit_periods where kind = 'intro'),
      'purchased_credits', (select coalesce(sum(credits_mcr), 0) / 1000.0 from public.ai_credit_lots_live where source = 'purchase'),
      'granted_credits', (select coalesce(sum(credits_mcr), 0) / 1000.0 from public.ai_credit_lots_live where source = 'grant')),
    'consumed', jsonb_build_object(
      'subscription_pool', (select coalesce(sum(used_mcr), 0) / 1000.0 from public.ai_credit_periods),
      'purchased_pool', (select coalesce(-sum(amount_mcr), 0) / 1000.0 from public.ai_credit_transactions where kind = 'usage' and pool = 'purchased')),
    'expired_credits', (select coalesce(-sum(amount_mcr), 0) / 1000.0 from public.ai_credit_transactions where kind = 'expiry'),
    'reserved_now', v_reserved / 1000.0,
    'available', jsonb_build_object('subscription', v_avail_sub / 1000.0, 'purchased_and_granted', v_avail_lots / 1000.0, 'total', (v_avail_sub + v_avail_lots) / 1000.0),
    'exposure_usd', round((v_avail_sub + v_avail_lots) / 1000.0 * v_cv / 1000000.0, 2),
    'exposure_note', 'Worst case if every available credit were spent: credits times the AI cost one credit stands for. Unspent subscription credits expire at period end.',
    'deferred_purchase_revenue_usd', (select round(coalesce(sum(p.amount * (l.credits_mcr - l.used_mcr)::numeric / l.credits_mcr), 0), 2) from public.ai_credit_lots_live l join public.payments_live p on p.id = l.payment_id
                                        where l.source = 'purchase' and l.expired_at is null and l.expires_at > now() and p.currency = 'USD' and p.status = 'succeeded'),
    'credit_value_micro_usd', v_cv,
    'top_users', coalesce((select jsonb_agg(r) from (
        select u.email, round(sum(e.charged_mcr) / 1000.0, 1) as credits, count(*) as requests, round(sum(e.cost_micro_usd) / 1000000.0, 4) as cost_usd
          from public.ai_usage_events e join auth.users u on u.id = e.user_id where e.created_at > now() - interval '30 days' and e.status = 'committed'
         group by u.email order by sum(e.charged_mcr) desc limit 10) r), '[]'::jsonb),
    'ledger_check', jsonb_build_object(
      'lots_overdrawn', (select count(*) from public.ai_credit_lots_live where used_mcr > credits_mcr),
      'periods_overdrawn', (select count(*) from public.ai_credit_periods where used_mcr > allowance_mcr + reserved_mcr),
      'negative_reserved', (select count(*) from public.ai_credit_lots_live where reserved_mcr < 0) + (select count(*) from public.ai_credit_periods where reserved_mcr < 0)));
end $$;

create or replace function public.admin_funnel(p_actor uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return (with cohort as (select id from auth.users where created_at >= p_from and created_at < p_to)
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
            from public.product_events e where e.event = 'signup_attribution' and e.created_at >= p_from and e.created_at < p_to group by 1, 2 order by 3 desc limit 15) r), '[]'::jsonb)));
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
      'users_total', (select count(*) from auth.users),
      'active_paid', (select count(*) from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan where pl.is_paid and s.status = 'active' and s.current_period_end > now()),
      'active_by_plan', coalesce((select jsonb_object_agg(plan, n) from (select s.plan, count(*) as n from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan
                                    where pl.is_paid and s.status = 'active' and s.current_period_end > now() group by s.plan) x), '{}'::jsonb),
      'scheduled_to_end', (select count(*) from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan where pl.is_paid and s.status = 'active' and s.current_period_end > now() and s.cancel_at_period_end),
      'expired', (select count(*) from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan where pl.is_paid and (s.status in ('expired', 'canceled') or (s.status = 'active' and s.current_period_end <= now()))),
      'past_due', (select count(*) from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan where pl.is_paid and s.status = 'past_due'),
      'new_in_range', (select count(*) from (select user_id, min(fulfilled_at) as first from public.payments_live where kind = 'subscription' and status in ('succeeded', 'refunded') group by user_id) f where f.first >= p_from and f.first < p_to),
      'renewals_in_range', (select count(*) from public.payments_live p where p.kind = 'subscription' and p.status in ('succeeded', 'refunded') and p.fulfilled_at >= p_from and p.fulfilled_at < p_to
                              and exists (select 1 from public.payments_live q where q.user_id = p.user_id and q.kind = 'subscription' and q.status in ('succeeded', 'refunded') and q.fulfilled_at < p.fulfilled_at)),
      'failed_payments_in_range', (select count(*) from public.payments_live where kind = 'subscription' and status = 'failed' and created_at >= p_from and created_at < p_to),
      'registered_in_range', (select count(*) from auth.users where created_at >= p_from and created_at < p_to),
      'registered_in_range_now_paid', (select count(distinct u.id) from auth.users u where u.created_at >= p_from and u.created_at < p_to
                                         and exists (select 1 from public.payments_live p where p.user_id = u.id and p.kind = 'subscription' and p.status in ('succeeded', 'refunded'))));
  return v_out || jsonb_build_object('summary', v_summary);
end $$;

create or replace function public.admin_scan_alerts()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_new int := 0; n int; v_day date := public.ai_utc_day(now()); v_spent numeric; v_budget numeric; v_median numeric; v_hourly numeric; v_last numeric;
begin
  -- Failed subscription renewals in the last day.
  select count(*) into n from public.payments_live where kind = 'subscription' and status = 'failed' and created_at > now() - interval '24 hours' and (meta ->> 'renewal') = 'true';
  if n > 0 and public.system_alert_raise('failed_renewals', 'warning', n || ' subscription renewal payment(s) failed in the last 24 hours.', jsonb_build_object('count', n), 'failed_renewals:' || v_day) then v_new := v_new + 1; end if;
  -- AI spend well above a normal day, or most of the daily budget.
  select coalesce(spent_micro_usd, 0), coalesce(budget_micro_usd, public.ai_setting('platform_daily_budget_micro_usd')) into v_spent, v_budget from public.ai_platform_days where day = v_day;
  select coalesce(percentile_cont(0.5) within group (order by spent_micro_usd), 0) into v_median from public.ai_platform_days where day >= v_day - 14 and day < v_day;
  if coalesce(v_spent, 0) > 0 and v_median > 0 and v_spent > greatest(v_median * 3, 1000000) then
    if public.system_alert_raise('abnormal_ai_spend', 'warning', 'AI spend today is more than three times a typical day.', jsonb_build_object('spent_usd', v_spent / 1000000.0, 'median_usd', v_median / 1000000.0), 'ai_spend:' || v_day) then v_new := v_new + 1; end if;
  end if;
  if coalesce(v_spent, 0) >= 0.9 * v_budget and v_budget > 0 then
    if public.system_alert_raise('ai_budget_near_limit', 'critical', 'AI spend today has reached 90 percent of the daily platform budget.', jsonb_build_object('spent_usd', v_spent / 1000000.0, 'budget_usd', v_budget / 1000000.0), 'ai_budget:' || v_day) then v_new := v_new + 1; end if;
  end if;
  -- Credits issued without an audit entry (not through the console).
  select count(*) into n from public.ai_credit_lots l where l.source = 'grant' and l.granted_at > now() - interval '7 days'
     and not exists (select 1 from public.admin_audit_log a where a.action = 'credits.grant' and a.details ->> 'lot_id' = l.id::text);
  if n > 0 and public.system_alert_raise('unexpected_credit_issuance', 'critical', n || ' credit grant(s) exist with no matching audit entry.', jsonb_build_object('count', n), 'credit_grants_unaudited:' || v_day) then v_new := v_new + 1; end if;
  -- Unusual number of new accounts.
  select count(*) into v_last from auth.users where created_at > now() - interval '1 hour';
  select count(*) / (7 * 24.0) into v_hourly from auth.users where created_at > now() - interval '7 days' and created_at <= now() - interval '1 hour';
  if v_last >= 20 and v_last > v_hourly * 5 then
    if public.system_alert_raise('registration_spike', 'warning', v_last || ' accounts were created in the last hour.', jsonb_build_object('last_hour', v_last, 'typical_per_hour', round(v_hourly, 2)), 'registrations:' || to_char(now(), 'YYYY-MM-DD-HH24')) then v_new := v_new + 1; end if;
  end if;
  -- Provider events that could not be processed.
  select count(*) into n from public.payment_events where received_at > now() - interval '2 days' and received_at < now() - interval '15 minutes' and outcome = 'received';
  if n >= 3 and public.system_alert_raise('webhook_failures', 'critical', n || ' payment provider events were received but never finished processing.', jsonb_build_object('count', n), 'webhooks:' || to_char(now(), 'YYYY-MM-DD-HH24')) then v_new := v_new + 1; end if;
  -- Application errors that keep happening.
  select coalesce(sum(occurrences), 0) into n from public.app_error_events where day = current_date;
  if n >= 25 and public.system_alert_raise('application_errors', 'warning', n || ' unhandled application errors today.', jsonb_build_object('count', n), 'app_errors:' || current_date) then v_new := v_new + 1; end if;
  -- Storage close to the limit the owner configured (skipped when no limit is set).
  select value_num into v_budget from public.billing_settings where key = 'storage_budget_bytes';
  if v_budget is not null and v_budget > 0 then
    select coalesce(sum(file_size), 0) into v_spent from public.pdf_documents;
    if v_spent >= 0.8 * v_budget and public.system_alert_raise('storage_near_limit', 'warning', 'Stored PDFs have reached 80 percent of the configured storage budget.', jsonb_build_object('bytes', v_spent, 'budget', v_budget), 'storage:' || to_char(now(), 'YYYY-MM')) then v_new := v_new + 1; end if;
  end if;
  -- The daily job has stopped running.
  if exists (select 1 from public.job_runs) and not exists (select 1 from public.job_runs where job = 'billing_maintenance' and started_at > now() - interval '36 hours') then
    if public.system_alert_raise('job_not_running', 'warning', 'The daily maintenance job has not run for more than 36 hours.', '{}'::jsonb, 'job_stale:' || v_day) then v_new := v_new + 1; end if;
  end if;
  return jsonb_build_object('new_alerts', v_new);
end $$;

create or replace function public.admin_system(p_actor uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return jsonb_build_object(
    'alerts', coalesce((select jsonb_agg(r) from (select id, created_at, kind, severity, message, details, acknowledged_at from public.system_alerts order by acknowledged_at is not null, created_at desc limit 30) r), '[]'::jsonb),
    'jobs', coalesce((select jsonb_agg(r) from (select job, started_at, finished_at, ok, summary, error from public.job_runs order by started_at desc limit 15) r), '[]'::jsonb),
    'errors', coalesce((select jsonb_agg(r) from (select day, route, name, message, occurrences, last_seen from public.app_error_events order by last_seen desc limit 20) r), '[]'::jsonb),
    'payments', jsonb_build_object(
      'pending_over_1h', (select count(*) from public.payments_live where status = 'pending' and created_at < now() - interval '1 hour' and created_at > now() - interval '2 days'),
      'failed_24h', (select count(*) from public.payments_live where status = 'failed' and created_at > now() - interval '24 hours'),
      'webhook_events_24h', coalesce((select jsonb_agg(r) from (select outcome, count(*) as events from public.payment_events where received_at > now() - interval '24 hours' group by 1 order by 2 desc) r), '[]'::jsonb),
      'subscription_events_24h', (select count(*) from public.ai_subscription_events where received_at > now() - interval '24 hours')),
    'ai', jsonb_build_object(
      'failed_24h', (select count(*) from public.ai_usage_events where created_at > now() - interval '24 hours' and status in ('failed', 'expired')),
      'stuck_reservations', (select count(*) from public.ai_usage_events where status = 'reserved' and expires_at < now())),
    'storage', jsonb_build_object(
      'pdf_bytes', (select coalesce(sum(file_size), 0) from public.pdf_documents), 'pdf_files', (select count(*) from public.pdf_documents),
      'budget_bytes', (select value_num from public.billing_settings where key = 'storage_budget_bytes')),
    'events', jsonb_build_object('events_total', (select count(*) from public.product_events), 'oldest', (select min(created_at) from public.product_events)),
    'audit', public.admin_audit_verify(p_actor));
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

create or replace function public.admin_team_financials(p_actor uuid, p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_base numeric := public.team_price('team'); v_seat numeric := public.team_price('team_seat'); v_free int := public.billing_setting_num('team_base_paid_seats')::int;
begin
  perform public.admin_assert(p_actor);
  return jsonb_build_object(
    'billing_enabled', public.billing_setting_num('teams_billing_enabled') >= 1,
    'prices', jsonb_build_object('base', v_base, 'seat', v_seat, 'base_seats', v_free),
    'active_subscriptions', (select count(*) from public.team_subscriptions_live where status = 'active' and current_period_end > now()),
    'past_due', (select count(*) from public.team_subscriptions_live where status = 'past_due'),
    'cancelling', (select count(*) from public.team_subscriptions_live where status = 'active' and cancel_at_period_end and current_period_end > now()),
    'paid_seats', (select coalesce(sum(paid_seats), 0) from public.team_subscriptions_live where status = 'active' and current_period_end > now()),
    -- Recurring revenue is an ESTIMATE from today's stored prices and the seats currently subscribed. Recorded payments are below.
    'mrr_estimate_usd', case when v_base is null then null else (select coalesce(sum(v_base + greatest(paid_seats - v_free, 0) * coalesce(v_seat, 0)), 0) from public.team_subscriptions_live where status = 'active' and current_period_end > now()) end,
    'payments', coalesce((select jsonb_object_agg(kind, jsonb_build_object('count', n, 'usd', total)) from (select kind, count(*) n, sum(amount) total from public.payments_live
        where team_id is not null and status = 'succeeded' and created_at between p_from and p_to group by kind) x), '{}'::jsonb),
    'refunds_usd', (select coalesce(sum(amount), 0) from public.payments_live where team_id is not null and status = 'refunded' and refunded_at between p_from and p_to),
    'failed_payments', (select count(*) from public.payments_live where team_id is not null and status = 'failed' and created_at between p_from and p_to),
    'pool', jsonb_build_object(
      'credits_added', (select coalesce(sum(amount_mcr), 0) / 1000.0 from public.team_credit_transactions where amount_mcr > 0 and created_at between p_from and p_to),
      'credits_used', (select coalesce(-sum(amount_mcr), 0) / 1000.0 from public.team_credit_transactions where kind = 'usage' and created_at between p_from and p_to),
      'outstanding_balance', (select coalesce(sum(balance_mcr), 0) / 1000.0 from public.team_credit_pools),
      'held', (select coalesce(sum(reserved_mcr), 0) / 1000.0 from public.team_credit_pools)),
    'team_funded_ai', jsonb_build_object(
      'requests', (select count(*) from public.ai_usage_events where funding_source = 'team' and status = 'committed' and created_at between p_from and p_to),
      'provider_cost_usd', (select coalesce(sum(cost_micro_usd), 0) / 1000000.0 from public.ai_usage_events where funding_source = 'team' and status = 'committed' and created_at between p_from and p_to),
      'overrun_credits', (select coalesce(sum(overrun_mcr), 0) / 1000.0 from public.team_ai_reservations where settled_at between p_from and p_to)));
end $$;

create or replace function public.admin_collab_overview(p_actor uuid, p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare q jsonb;
begin
  perform public.admin_assert(p_actor);
  q := public.collab_email_quota();
  return jsonb_build_object(
    'projects', jsonb_build_object(
      'shared', (select count(distinct study_id) from public.project_memberships),
      'team_projects', (select count(*) from public.studies where team_id is not null),
      'members_by_role', coalesce((select jsonb_object_agg(role, n) from (select role, count(*) n from public.project_memberships group by role) x), '{}'::jsonb),
      'dormant_memberships', (select count(*) from public.project_memberships m where public.study_role(m.study_id, m.user_id) is null)),
    'invitations', jsonb_build_object(
      'sent', (select count(*) from public.project_invitations where created_at between p_from and p_to) + (select count(*) from public.team_invitations where created_at between p_from and p_to),
      'accepted', (select count(*) from public.project_invitations where status = 'accepted' and responded_at between p_from and p_to) + (select count(*) from public.team_invitations where status = 'accepted' and responded_at between p_from and p_to),
      'declined', (select count(*) from public.project_invitations where status = 'declined' and responded_at between p_from and p_to) + (select count(*) from public.team_invitations where status = 'declined' and responded_at between p_from and p_to),
      'revoked', (select count(*) from public.project_invitations where status = 'revoked' and responded_at between p_from and p_to) + (select count(*) from public.team_invitations where status = 'revoked' and responded_at between p_from and p_to),
      'pending', (select count(*) from public.project_invitations where status = 'pending' and expires_at > now()) + (select count(*) from public.team_invitations where status = 'pending' and expires_at > now()),
      'expired_unanswered', (select count(*) from public.project_invitations where status = 'pending' and expires_at <= now()) + (select count(*) from public.team_invitations where status = 'pending' and expires_at <= now()),
      'delivery', coalesce((select jsonb_object_agg(delivery_status, n) from (select delivery_status, count(*) n from (
          select delivery_status from public.project_invitations where created_at between p_from and p_to
          union all select delivery_status from public.team_invitations where created_at between p_from and p_to) a group by delivery_status) x), '{}'::jsonb)),
    'reviews', jsonb_build_object(
      'submissions', (select count(*) from public.review_submissions where created_at between p_from and p_to),
      'approvals', (select count(*) from public.review_approvals where approved_at between p_from and p_to),
      'awaiting_review', (select count(*) from public.review_states where status in ('submitted', 'resubmitted')),
      'changes_requested', (select count(*) from public.review_states where status = 'changes_requested'),
      'open_threads', (select count(*) from public.review_threads where status = 'open')),
    'messages', jsonb_build_object('sent', coalesce((select sum(count) from public.collab_usage where metric = 'messages_sent' and day between p_from::date and p_to::date), 0)),
    'notifications', jsonb_build_object(
      'created', (select count(*) from public.notifications where created_at between p_from and p_to),
      'email_by_status', coalesce((select jsonb_object_agg(email_status, n) from (select email_status, count(*) n from public.notifications where created_at between p_from and p_to and email_status <> 'none' group by email_status) x), '{}'::jsonb)),
    'email_quota', q,
    'teams', jsonb_build_object(
      'total', (select count(*) from public.teams where archived_at is null),
      'active_plans', (select count(*) from public.team_subscriptions_live where status in ('active', 'past_due') and current_period_end > now()),
      'members', (select count(*) from public.team_memberships where seat_type = 'paid'),
      'guests', (select count(*) from public.team_memberships where seat_type = 'guest'),
      'pools_enabled', (select count(*) from public.team_credit_pools where enabled)));
end $$;

create or replace function public.billing_admin_overview(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_fee_pct numeric := public.billing_setting_num('payment_fee_pct');
  v_fee_fixed numeric := public.billing_setting_num('payment_fee_fixed_usd');
  v_result jsonb; v_usd_rev numeric; v_usd_n int; v_cost numeric;
begin
  select coalesce(sum(amount), 0), count(*) into v_usd_rev, v_usd_n from public.payments_live
   where status = 'succeeded' and currency = 'USD' and fulfilled_at >= p_from and fulfilled_at < p_to;
  select coalesce(sum(cost_micro_usd + platform_exposure_micro_usd), 0) / 1000000.0 into v_cost from public.ai_usage_events
   where created_at >= p_from and created_at < p_to and status in ('committed', 'released', 'failed', 'expired');

  v_result := jsonb_build_object(
    'window', jsonb_build_object('from', p_from, 'to', p_to),
    'users', jsonb_build_object(
      'total', (select count(*) from auth.users),
      'new', (select count(*) from auth.users where created_at >= p_from and created_at < p_to),
      'ai_active', (select count(distinct user_id) from public.ai_usage_events where created_at >= p_from and created_at < p_to)),
    'paying_subscribers', (select count(*) from public.ai_subscriptions_live s join public.plans pl on pl.plan_key = s.plan
                            where pl.is_paid and s.status = 'active' and s.current_period_end > now()),
    'revenue', coalesce((select jsonb_agg(r) from (
        select currency, kind,
               sum(amount) as amount, count(*) as payments
          from public.payments_live where status = 'succeeded' and fulfilled_at >= p_from and fulfilled_at < p_to
         group by currency, kind order by currency, kind) r), '[]'::jsonb),
    'refunds', coalesce((select jsonb_agg(r) from (
        select currency, sum(amount) as amount, count(*) as payments from public.payments_live
         where status = 'refunded' and refunded_at >= p_from and refunded_at < p_to group by currency) r), '[]'::jsonb),
    'ai_cost_usd', round(v_cost, 4),
    'cost_by_model', coalesce((select jsonb_agg(r) from (
        select model_id, count(*) as operations, sum(cost_micro_usd + platform_exposure_micro_usd) / 1000000.0 as cost_usd,
               sum(input_tokens) as input_tokens, sum(output_tokens) as output_tokens
          from public.ai_usage_events where created_at >= p_from and created_at < p_to and status in ('committed', 'released', 'failed', 'expired')
         group by model_id order by 3 desc) r), '[]'::jsonb),
    'usage_by_feature', coalesce((select jsonb_agg(r) from (
        select feature_key, count(*) as operations, count(*) filter (where status = 'committed') as completed,
               sum(cost_micro_usd) / 1000000.0 as cost_usd, sum(charged_mcr) / 1000.0 as credits_charged
          from public.ai_usage_events where created_at >= p_from and created_at < p_to
         group by feature_key order by 3 desc) r), '[]'::jsonb),
    'margin', jsonb_build_object(
      'usd_revenue', v_usd_rev,
      'estimated_fees_usd', round(v_usd_rev * v_fee_pct / 100 + v_usd_n * v_fee_fixed, 2),
      'ai_cost_usd', round(v_cost, 4),
      'estimated_gross_margin_usd', round(v_usd_rev - (v_usd_rev * v_fee_pct / 100 + v_usd_n * v_fee_fixed) - v_cost, 2),
      'note', 'USD payments only. Other currencies are not converted. Fees are an estimate set in billing_settings.'),
    'payment_failures', jsonb_build_object(
      'count', (select count(*) from public.payments_live where status = 'failed' and created_at >= p_from and created_at < p_to),
      'by_reason', coalesce((select jsonb_agg(r) from (
          select coalesce(failure_reason, 'unknown') as reason, count(*) as payments from public.payments_live
           where status = 'failed' and created_at >= p_from and created_at < p_to group by 1 order by 2 desc limit 10) r), '[]'::jsonb),
      'recent', coalesce((select jsonb_agg(r) from (
          select p.created_at, p.kind, p.product_key, p.currency, p.amount, p.failure_reason,
                 public.billing_mask_email(u.email) as user_masked
            from public.payments_live p left join auth.users u on u.id = p.user_id
           where p.status = 'failed' and p.created_at >= p_from and p.created_at < p_to order by p.created_at desc limit 20) r), '[]'::jsonb)),
    'pending_payments', (select count(*) from public.payments_live where status = 'pending')
  );
  return v_result;
end $$;

create or replace function public.outreach_people_progress(p_users uuid[]) returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'signed_up', count(*),
    'active', count(*) filter (where exists (select 1 from public.admin_activity a where a.user_id = u)),
    'with_project', count(*) filter (where exists (select 1 from public.studies s where s.owner_id = u)),
    'paid', count(*) filter (where exists (select 1 from public.payments_live p where p.user_id = u and p.kind = 'subscription' and p.status in ('succeeded', 'refunded'))))
  from unnest(coalesce(p_users, '{}'::uuid[])) u
$$;

create or replace function public.admin_payments_page(p_actor uuid, p_from timestamptz, p_to timestamptz, p_status text default null, p_limit int default 25, p_offset int default 0)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return jsonb_build_object(
    'total', (select count(*) from public.payments where created_at >= p_from and created_at < p_to and (p_status is null or status = p_status)),
    'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from (
      select p.id, p.created_at, p.fulfilled_at, p.refunded_at, u.email, p.provider, p.provider_transaction_id, p.tx_ref, p.kind, p.product_key, p.amount, p.currency, p.status, p.method, p.failure_reason, p.is_test
        from public.payments p left join auth.users u on u.id = p.user_id
       where p.created_at >= p_from and p.created_at < p_to and (p_status is null or p.status = p_status)
       order by p.created_at desc limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)) r), '[]'::jsonb));
end $$;

create or replace function public.admin_user_detail(p_actor uuid, p_user uuid, p_ip text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v jsonb;
begin
  perform public.admin_assert(p_actor);
  if not exists (select 1 from auth.users where id = p_user) then return null; end if;
  -- Looking at an account is itself recorded. Only counts and timestamps are shown: never project titles or research content.
  perform public.admin_audit_write(p_actor, 'user.view', 'user', p_user::text, null, '{}'::jsonb, p_ip);
  select jsonb_build_object(
    'account', (select jsonb_build_object('id', u.id, 'email', u.email, 'name', pr.full_name, 'role', pr.role, 'institution', pr.institution,
                  'registered_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at, 'is_admin', exists (select 1 from public.app_admins a where a.user_id = u.id))
                 from auth.users u left join public.profiles pr on pr.id = u.id where u.id = p_user),
    'suspension', (select to_jsonb(s) - 'user_id' from public.account_suspensions s where s.user_id = p_user),
    'plan', public.billing_user_plan(p_user),
    'subscription', (select to_jsonb(s) - 'user_id' from public.ai_subscriptions s where s.user_id = p_user),
    'subscription_events', coalesce((select jsonb_agg(e) from (select event_time, plan, status, provider from public.ai_subscription_events where user_id = p_user order by event_time desc limit 20) e), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(p) from (select id, created_at, fulfilled_at, refunded_at, provider, kind, product_key, amount, currency, status, method, failure_reason, is_test
                                                     from public.payments where user_id = p_user order by created_at desc limit 50) p), '[]'::jsonb),
    'headroom', public.ai_get_headroom(p_user),
    'lots', coalesce((select jsonb_agg(l) from (select id, source, credits_mcr / 1000.0 as credits, used_mcr / 1000.0 as used, reserved_mcr / 1000.0 as reserved, granted_at, expires_at, expired_at, note
                                                 from public.ai_credit_lots where user_id = p_user order by granted_at desc limit 30) l), '[]'::jsonb),
    'transactions', coalesce((select jsonb_agg(t) from (select tr.id, tr.created_at, tr.kind, tr.pool, tr.amount_mcr / 1000.0 as credits, tr.note,
                                                               ev.feature_key, ev.model_id
                                                          from public.ai_credit_transactions tr left join public.ai_usage_events ev on ev.id = tr.event_id
                                                         where tr.user_id = p_user order by tr.id desc limit 100) t), '[]'::jsonb),
    'ai', jsonb_build_object(
      'requests', (select count(*) from public.ai_usage_events where user_id = p_user and status <> 'reserved'),
      'cost_usd', (select round(coalesce(sum(cost_micro_usd + platform_exposure_micro_usd), 0) / 1000000.0, 4) from public.ai_usage_events where user_id = p_user and status <> 'reserved'),
      'recent', coalesce((select jsonb_agg(e) from (select created_at, feature_key, model_id, status, charged_mcr / 1000.0 as credits, cost_micro_usd / 1000000.0 as cost_usd, input_tokens, output_tokens, error_code
                                                      from public.ai_usage_events where user_id = p_user order by created_at desc limit 30) e), '[]'::jsonb)),
    'counts', jsonb_build_object(
      'projects', (select count(*) from public.studies where owner_id = p_user),
      'saved_calculations', (select count(*) from public.saved_calculations where created_by = p_user),
      'references', (select count(*) from public.study_references r join public.studies s on s.id = r.study_id where s.owner_id = p_user),
      'manuscripts', (select count(*) from public.manuscripts where created_by = p_user),
      'pdfs', (select count(*) from public.pdf_documents where owner_id = p_user),
      'documents', (select count(*) from public.generated_outputs where generated_by = p_user),
      'supervised_projects', (select count(*) from public.study_supervisors where supervisor_id = p_user),
      'invitations_sent', (select count(*) from public.supervisor_invitations where invited_by = p_user)),
    'recent_activity', coalesce((select jsonb_agg(a) from (select at, kind from (
        select created_at as at, 'project created' as kind from public.studies where owner_id = p_user
        union all select created_at, 'calculation saved' from public.saved_calculations where created_by = p_user
        union all select generated_at, 'document generated' from public.generated_outputs where generated_by = p_user
        union all select created_at, 'AI request' from public.ai_usage_events where user_id = p_user
        union all select created_at, 'PDF uploaded' from public.pdf_documents where owner_id = p_user) x order by at desc limit 15) a), '[]'::jsonb),
    'audit', coalesce((select jsonb_agg(a) from (select created_at, actor_email, action, reason from public.admin_audit_log where target_type = 'user' and target_id = p_user::text and action <> 'user.view' order by id desc limit 20) a), '[]'::jsonb)
  ) into v;
  return v;
end $$;

create or replace function public.admin_team_detail(p_actor uuid, p_team uuid, p_reason text default null, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_name text;
begin
  perform public.admin_assert(p_actor);
  select name into v_name from public.teams where id = p_team;
  if v_name is null then raise exception 'unknown_team' using errcode = 'P0002'; end if;
  perform public.admin_audit_write(p_actor, 'team.view', 'team', p_team::text, p_reason, '{}'::jsonb, p_ip);
  return jsonb_build_object('team', jsonb_build_object('id', p_team, 'name', v_name),
    'entitlements', public.team_entitlements(p_team),
    'subscription', (select to_jsonb(s) - 'provider_subscription_id' - 'billing_owner' from public.team_subscriptions s where s.team_id = p_team),
    'members', coalesce((select jsonb_agg(jsonb_build_object('name', pr.full_name, 'email', public.admin_mask(u.email), 'role', m.role, 'seat', m.seat_type, 'joined', m.created_at,
        'projects_owned', (select count(*) from public.studies s where s.team_id = p_team and s.owner_id = m.user_id)) order by m.created_at)
        from public.team_memberships m join public.profiles pr on pr.id = m.user_id join auth.users u on u.id = m.user_id where m.team_id = p_team), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('ref', left(s.id::text, 8), 'status', s.status, 'people', (select count(*) from public.project_memberships pm where pm.study_id = s.id) + 1,
        'submissions', (select count(*) from public.review_submissions rs where rs.study_id = s.id), 'last_activity', s.last_activity_at) order by s.last_activity_at desc)
        from public.studies s where s.team_id = p_team), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'amount', amount, 'currency', currency, 'status', status, 'at', created_at, 'id', id, 'is_test', is_test) order by created_at desc)
        from (select * from public.payments where team_id = p_team order by created_at desc limit 30) x), '[]'::jsonb),
    'pool', (select jsonb_build_object('enabled', enabled, 'balance', balance_mcr / 1000.0, 'reserved', reserved_mcr / 1000.0, 'team_limit', monthly_team_limit_mcr / 1000.0, 'member_limit', default_member_limit_mcr / 1000.0) from public.team_credit_pools where team_id = p_team),
    'pool_ledger', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'credits', amount_mcr / 1000.0, 'note', note, 'at', created_at) order by created_at desc)
        from (select * from public.team_credit_transactions where team_id = p_team order by created_at desc limit 30) x), '[]'::jsonb),
    'open_reservations', (select count(*) from public.team_ai_reservations where team_id = p_team and status = 'open'),
    'documents', jsonb_build_object('count', (select count(*) from public.team_documents where team_id = p_team and deleted_at is null), 'bytes', (select coalesce(sum(size_bytes), 0) from public.team_documents where team_id = p_team and deleted_at is null)),
    'activity', coalesce((select jsonb_agg(jsonb_build_object('action', action, 'at', created_at) order by created_at desc) from (select action, created_at from public.collab_events where team_id = p_team order by created_at desc limit 25) x), '[]'::jsonb));
end $$;
