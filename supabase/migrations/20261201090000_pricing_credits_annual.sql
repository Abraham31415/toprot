-- Launch pricing: plan prices and credits, subscriber-only credit packs, and annual billing with monthly credit grants.
--
--   Plan      Monthly   Annual    Credits                     Checkout
--   free      0         n/a       150 one time                n/a
--   pro       7.99      79.90     2,000 a month               on
--   advanced  15.99     159.90    5,000 a month               off (plans.active = false)
--   team      29.99     299.90    9,000 a month, 3 seats      off (teams_billing_enabled = 0)
--
--   Packs (active paid subscribers only, credits last 365 days): Mini 500 for 2.99, Standard 2,000 for 9.99, Boost 5,000 for 22.99,
--   Power 10,000 for 42.99. The cheapest pack credit (Power, 0.430 cents) costs more than the dearest plan credit (Pro monthly, 0.3995 cents).
--
-- Period logic (the design is in docs/billing.md, "Annual billing"):
--   * A subscription has one paid period: one month, or one year for annual billing (ai_subscriptions.billing_interval).
--   * Plan credits are granted per monthly slice of that period. Slice n runs from period_start + n months to period_start + (n + 1)
--     months (or the period end, whichever is sooner). ai_entitlement returns the current slice, so ai_reserve opens a fresh
--     ai_credit_periods row each month with that month's allowance. Nothing rolls over: an unused slice is simply never read again.
--     For a monthly subscription there is exactly one slice, so behaviour is unchanged.
--   * Plan credits are spent before purchased credits (unchanged in ai_reserve). Purchased credits live in ai_credit_lots with their own
--     expiry and do not depend on a subscription, so they stay usable after it ends.
--
-- Safe to apply to a live database: no balance, lot or historical transaction changes. Retired packs are switched off, not deleted,
-- because past payments refer to them. Existing subscriptions are monthly.

-- 1. Plans and monthly prices -------------------------------------------------------------------------------------------------------------
update public.plans set intro_credits = 150, monthly_credits = 0 where plan_key = 'free';
update public.plans set monthly_credits = 2000 where plan_key = 'pro';
update public.plans set monthly_credits = 5000 where plan_key = 'advanced';
update public.plans set monthly_credits = 9000,
  bullets = array['Three paid seats included', 'Every Data Studio method, the same as Advanced, on shared team projects',
                  'Shared projects, datasets, references and documents with role-based permissions and team administration',
                  '9,000 shared AI credits each month, with member limits',
                  'Unlimited team projects, subject to fair-use limits']
 where plan_key = 'team';
update public.plans set bullets = array_replace(bullets, '2,000 AI credits each billing period; extra credit packs available', '2,000 AI credits each month; extra credit packs available') where plan_key = 'pro';
update public.plans set bullets = array_replace(bullets, '5,000 AI credits each billing period; extra credit packs available', '5,000 AI credits each month; extra credit packs available') where plan_key = 'advanced';
update public.billing_settings set value_num = 3 where key = 'team_base_paid_seats';

-- 2. Annual prices: a third price kind. product_key is the plan key, so entitlements stay keyed by plan. -------------------------------
alter table public.billing_prices drop constraint if exists billing_prices_kind_check;
alter table public.billing_prices add constraint billing_prices_kind_check check (kind in ('plan', 'pack', 'plan_annual'));
alter table public.billing_provider_products drop constraint if exists billing_provider_products_kind_check;
alter table public.billing_provider_products add constraint billing_provider_products_kind_check check (kind in ('plan', 'pack', 'plan_annual'));

insert into public.billing_prices (kind, product_key, currency, amount) values
  ('plan', 'pro', 'USD', 7.99), ('plan', 'advanced', 'USD', 15.99), ('plan', 'team', 'USD', 29.99),
  ('plan_annual', 'pro', 'USD', 79.90), ('plan_annual', 'advanced', 'USD', 159.90), ('plan_annual', 'team', 'USD', 299.90)
on conflict (kind, product_key, currency) do update set amount = excluded.amount, active = true, updated_at = now();

-- 3. Credit packs ---------------------------------------------------------------------------------------------------------------------------
update public.credit_packs set active = false where pack_key in ('credits_2000', 'credits_5000', 'credits_10000');
update public.billing_prices set active = false, updated_at = now() where kind = 'pack' and product_key in ('credits_2000', 'credits_5000', 'credits_10000');

insert into public.credit_packs (pack_key, name, credits, expiry_days, active, sort) values
  ('mini_500', 'Mini: 500 credits', 500, 365, true, 1),
  ('standard_2000', 'Standard: 2,000 credits', 2000, 365, true, 2),
  ('boost_5000', 'Boost: 5,000 credits', 5000, 365, true, 3),
  ('power_10000', 'Power: 10,000 credits', 10000, 365, true, 4)
on conflict (pack_key) do update set name = excluded.name, credits = excluded.credits, expiry_days = excluded.expiry_days, active = true, sort = excluded.sort;

insert into public.billing_prices (kind, product_key, currency, amount) values
  ('pack', 'mini_500', 'USD', 2.99), ('pack', 'standard_2000', 'USD', 9.99), ('pack', 'boost_5000', 'USD', 22.99), ('pack', 'power_10000', 'USD', 42.99)
on conflict (kind, product_key, currency) do update set amount = excluded.amount, active = true, updated_at = now();

insert into public.billing_settings (key, value_num, description) values ('packs_require_subscription', 1, 'Credit packs only for active paid subscribers (1) or anyone (0).')
on conflict (key) do update set value_num = 1;

-- 4. Billing interval on subscriptions and payments ----------------------------------------------------------------------------------------
alter table public.ai_subscriptions add column if not exists billing_interval text not null default 'month' check (billing_interval in ('month', 'year'));
alter table public.payments add column if not exists billing_interval text not null default 'month' check (billing_interval in ('month', 'year'));

create or replace function public.billing_interval_span(p_interval text) returns interval language sql immutable
as $$ select case when p_interval = 'year' then interval '1 year' else interval '1 month' end $$;

-- The current monthly credit slice of a paid period. n is the number of whole months between the period start and p_now.
create or replace function public.billing_credit_slice(p_start timestamptz, p_end timestamptz, p_now timestamptz, out o_start timestamptz, out o_end timestamptz)
language plpgsql immutable
as $$
declare n int;
begin
  n := greatest((extract(year from age(p_now, p_start)) * 12 + extract(month from age(p_now, p_start)))::int, 0);
  -- age() can land one month high at month ends (31 Jan + 1 month = 28 Feb); step back until the slice really starts at or before p_now.
  while n > 0 and p_start + make_interval(months => n) > p_now loop n := n - 1; end loop;
  o_start := p_start + make_interval(months => n);
  o_end := least(p_start + make_interval(months => n + 1), p_end);
end $$;

create or replace function public.ai_entitlement(
  p_user uuid, p_now timestamptz default now(),
  out o_kind text, out o_period_start timestamptz, out o_period_end timestamptz, out o_allowance_mcr bigint
)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare s public.ai_subscriptions%rowtype; pl public.plans%rowtype; v_plan text;
begin
  v_plan := public.billing_user_plan(p_user, p_now);
  if v_plan <> 'free' then
    select * into s from public.ai_subscriptions where user_id = p_user;
    select * into pl from public.plans where plan_key = v_plan;
    o_kind := 'pro';
    -- Monthly credits, whatever the billing interval: the allowance resets on each monthly slice of the paid period.
    select b.o_start, b.o_end into o_period_start, o_period_end from public.billing_credit_slice(s.current_period_start, s.current_period_end, p_now) b;
    o_allowance_mcr := coalesce(pl.monthly_credits, public.ai_setting('pro_period_credits')) * 1000;
  else
    select * into pl from public.plans where plan_key = 'free';
    o_kind := 'intro';
    o_period_start := '1970-01-01 00:00:00+00'::timestamptz;
    o_period_end := null;
    o_allowance_mcr := coalesce(pl.intro_credits, public.ai_setting('free_intro_credits')) * 1000;
  end if;
end $$;

-- 5. Checkout: an optional billing interval. Same rules as before; annual uses the plan_annual price. -------------------------------------
drop function if exists public.billing_create_payment(uuid, text, text, text, text, text);
create or replace function public.billing_create_payment(
  p_user uuid, p_kind text, p_product text, p_currency text, p_tx_ref text, p_provider text default 'flutterwave', p_interval text default 'month'
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_price public.billing_prices%rowtype; s public.ai_subscriptions%rowtype; v_window int; v_pending int; v_id uuid; v_new_rank int; v_cur_rank int;
begin
  if p_kind not in ('subscription', 'pack') or p_tx_ref is null or length(p_tx_ref) < 16 or p_currency !~ '^[A-Z]{3}$'
     or p_provider !~ '^[a-z][a-z0-9_]{1,30}$' or coalesce(p_interval, '') not in ('month', 'year') or (p_kind = 'pack' and p_interval <> 'month') then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;

  if p_kind = 'subscription' then
    select tier_rank into v_new_rank from public.plans where plan_key = p_product and is_paid and active and audience = 'individual';
    if not found then
      return jsonb_build_object('ok', false, 'code', 'unknown_product');
    end if;
    select * into v_price from public.billing_prices
     where kind = case when p_interval = 'year' then 'plan_annual' else 'plan' end and product_key = p_product and currency = p_currency and active;
  else
    if not exists (select 1 from public.credit_packs where pack_key = p_product and active) then
      return jsonb_build_object('ok', false, 'code', 'unknown_product');
    end if;
    select * into v_price from public.billing_prices where kind = 'pack' and product_key = p_product and currency = p_currency and active;
  end if;
  if not found then return jsonb_build_object('ok', false, 'code', 'currency_unavailable'); end if;

  if p_kind = 'pack' and coalesce(public.billing_setting_num('packs_require_subscription'), 1) >= 1 then
    if not exists (
      select 1 from public.ai_subscriptions a join public.plans p on p.plan_key = a.plan
       where a.user_id = p_user and a.status = 'active' and a.current_period_end > now() and p.is_paid
    ) then
      return jsonb_build_object('ok', false, 'code', 'subscription_required');
    end if;
  end if;

  if p_kind = 'subscription' then
    select * into s from public.ai_subscriptions where user_id = p_user;
    if found and s.provider = p_provider and s.provider_subscription_id is not null and s.status = 'active'
       and s.current_period_end > now() and not s.cancel_at_period_end then
      return jsonb_build_object('ok', false, 'code', 'already_subscribed', 'renews_on', s.current_period_end);
    end if;
    if found and s.status = 'active' and s.current_period_end > now() then
      select tier_rank into v_cur_rank from public.plans where plan_key = s.plan and is_paid;
      if v_cur_rank is not null and v_new_rank < v_cur_rank then
        return jsonb_build_object('ok', false, 'code', 'downgrade_at_period_end', 'available_from', s.current_period_end);
      end if;
    end if;
    v_window := public.billing_setting_num('renewal_window_days')::int;
    if found and s.plan = p_product and s.status = 'active' and s.provider_subscription_id is null
       and s.current_period_end > now() + make_interval(days => v_window) then
      return jsonb_build_object('ok', false, 'code', 'too_early', 'renew_from', s.current_period_end - make_interval(days => v_window));
    end if;
  end if;

  select count(*) into v_pending from public.payments
   where user_id = p_user and created_at > now() - interval '1 hour' and status in ('pending', 'succeeded');
  if v_pending >= public.billing_setting_num('max_pending_payments_per_hour') then
    return jsonb_build_object('ok', false, 'code', 'too_many_attempts');
  end if;

  insert into public.payments (user_id, provider, tx_ref, kind, product_key, amount, currency, billing_interval)
  values (p_user, p_provider, p_tx_ref, p_kind, p_product, v_price.amount, p_currency, p_interval) returning id into v_id;
  return jsonb_build_object('ok', true, 'payment_id', v_id, 'amount', v_price.amount, 'currency', p_currency, 'tx_ref', p_tx_ref, 'interval', p_interval);
end $$;

-- 6. Fulfilment: the paid period is one month or one year. Everything else is unchanged from 20261128090000. ----------------------------
create or replace function public.billing_fulfill_payment(
  p_tx_ref text, p_provider_txn text, p_provider_status text, p_amount numeric, p_currency text,
  p_method text default null, p_event_key text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  pay public.payments%rowtype; sub public.ai_subscriptions%rowtype; pl public.plans%rowtype; pk public.credit_packs%rowtype;
  v_base timestamptz; v_end timestamptz; v_lot uuid; v_dup boolean := false;
begin
  select * into pay from public.payments where tx_ref = p_tx_ref for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'unknown_reference'); end if;

  if p_event_key is not null then
    insert into public.payment_events (provider, event_key, payment_id, outcome) values (pay.provider, p_event_key, pay.id, 'received')
    on conflict do nothing;
    get diagnostics v_dup = row_count;
    v_dup := not v_dup;
  end if;

  if pay.status = 'succeeded' then return jsonb_build_object('ok', true, 'duplicate', true, 'status', 'succeeded'); end if;
  if pay.status = 'refunded' then return jsonb_build_object('ok', false, 'code', 'refunded'); end if;
  if pay.user_id is null then return jsonb_build_object('ok', false, 'code', 'no_user'); end if;

  if p_provider_status is distinct from 'successful' then
    update public.payments set status = 'failed', failure_reason = left(coalesce(p_provider_status, 'unknown'), 100),
           provider_transaction_id = coalesce(provider_transaction_id, p_provider_txn)
     where id = pay.id and status = 'pending';
    if pay.kind = 'team_subscription' and pay.team_id is not null and coalesce((pay.meta ->> 'renewal')::boolean, false) then
      update public.team_subscriptions set status = 'past_due', grace_until = coalesce(grace_until, now() + make_interval(days => public.billing_setting_num('team_grace_days')::int)), updated_at = now()
       where team_id = pay.team_id and status = 'active';
    end if;
    return jsonb_build_object('ok', true, 'status', 'failed');
  end if;

  if p_currency is distinct from pay.currency or p_amount is null or p_amount < pay.amount then
    update public.payments set status = 'failed', failure_reason = 'amount_or_currency_mismatch' where id = pay.id;
    return jsonb_build_object('ok', false, 'code', 'mismatch');
  end if;

  if p_provider_txn is null or length(p_provider_txn) = 0 then return jsonb_build_object('ok', false, 'code', 'missing_transaction'); end if;
  if exists (select 1 from public.payments where provider = pay.provider and provider_transaction_id = p_provider_txn and id <> pay.id) then
    return jsonb_build_object('ok', false, 'code', 'transaction_already_used');
  end if;

  if pay.kind in ('team_subscription', 'team_seats', 'team_pack') then
    perform public.team_apply_payment(pay);
  elsif pay.kind = 'subscription' then
    select * into pl from public.plans where plan_key = pay.product_key and is_paid and audience = 'individual';
    if not found then return jsonb_build_object('ok', false, 'code', 'unknown_product'); end if;
    select * into sub from public.ai_subscriptions where user_id = pay.user_id for update;
    -- Paid time already bought is kept: the new period starts after it. The credit slices count from current_period_start.
    v_base := case when found and sub.status = 'active' and sub.current_period_end > now() then sub.current_period_end else now() end;
    v_end := v_base + public.billing_interval_span(pay.billing_interval);
    insert into public.ai_subscriptions (user_id, plan, status, current_period_start, current_period_end, provider, billing_interval, last_event_at, updated_at)
    values (pay.user_id, pl.plan_key, 'active', now(), v_end, pay.provider, pay.billing_interval, now(), now())
    on conflict (user_id) do update set plan = excluded.plan, status = 'active', current_period_start = excluded.current_period_start,
      current_period_end = excluded.current_period_end, provider = excluded.provider, billing_interval = excluded.billing_interval, last_event_at = now(), updated_at = now();
    insert into public.ai_credit_transactions (user_id, kind, pool, amount_mcr, payment_id, note)
    values (pay.user_id, 'subscription_grant', 'subscription', pl.monthly_credits::bigint * 1000, pay.id,
            pl.name || case when pay.billing_interval = 'year' then ' annual billing: monthly credits' else ' billing period' end);
  else
    select * into pk from public.credit_packs where pack_key = pay.product_key;
    if not found then return jsonb_build_object('ok', false, 'code', 'unknown_product'); end if;
    insert into public.ai_credit_lots (user_id, source, payment_id, credits_mcr, expires_at, note)
    values (pay.user_id, 'purchase', pay.id, pk.credits::bigint * 1000, now() + make_interval(days => pk.expiry_days), pk.name)
    returning id into v_lot;
    insert into public.ai_credit_transactions (user_id, kind, pool, amount_mcr, payment_id, lot_id, note)
    values (pay.user_id, 'purchase', 'purchased', pk.credits::bigint * 1000, pay.id, v_lot, pk.name);
  end if;

  update public.payments set status = 'succeeded', provider_transaction_id = p_provider_txn, method = p_method,
         failure_reason = null, verified_at = now(), fulfilled_at = now() where id = pay.id;
  if p_event_key is not null then update public.payment_events set outcome = 'fulfilled', payment_id = pay.id where provider = pay.provider and event_key = p_event_key; end if;
  return jsonb_build_object('ok', true, 'duplicate', false, 'status', 'succeeded', 'kind', pay.kind);
end $$;

-- 7. Automatic renewals bill the subscription's own interval at the stored price. -------------------------------------------------------
create or replace function public.billing_start_renewal_payment(p_provider text, p_provider_subscription_id text, p_provider_payment_id text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare s public.ai_subscriptions%rowtype; v_price public.billing_prices%rowtype; v_existing public.payments%rowtype; v_ref text;
begin
  if p_provider_payment_id is null or length(p_provider_payment_id) < 3 or p_provider_subscription_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;
  select * into v_existing from public.payments where provider = p_provider and provider_transaction_id = p_provider_payment_id;
  if found then return jsonb_build_object('ok', true, 'tx_ref', v_existing.tx_ref, 'existing', true); end if;
  select * into s from public.ai_subscriptions where provider = p_provider and provider_subscription_id = p_provider_subscription_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'unknown_subscription'); end if;
  select * into v_price from public.billing_prices
   where kind = case when s.billing_interval = 'year' then 'plan_annual' else 'plan' end and product_key = s.plan and currency = 'USD' and active;
  if not found then return jsonb_build_object('ok', false, 'code', 'no_price'); end if;
  v_ref := left('renewal-' || p_provider || '-' || p_provider_payment_id, 100);
  if length(v_ref) < 16 then v_ref := rpad(v_ref, 16, '0'); end if;
  insert into public.payments (user_id, provider, tx_ref, kind, product_key, amount, currency, billing_interval, meta)
  values (s.user_id, p_provider, v_ref, 'subscription', s.plan, v_price.amount, 'USD', s.billing_interval, jsonb_build_object('renewal', true))
  on conflict (tx_ref) do nothing;
  return jsonb_build_object('ok', true, 'tx_ref', v_ref, 'existing', false);
end $$;

-- 8. Privileges: server only -----------------------------------------------------------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('billing_create_payment', 'billing_fulfill_payment', 'billing_start_renewal_payment', 'ai_entitlement',
       'billing_credit_slice', 'billing_interval_span')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
