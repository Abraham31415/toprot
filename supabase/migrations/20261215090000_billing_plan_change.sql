-- Upgrading a subscription that Dodo renews automatically, in place (for example Pro to Advanced), without cancelling it first.
--
-- Before this, an active auto-renewing subscriber could only change plan by cancelling the renewal and buying the new plan as a second
-- subscription (billing_create_payment refused with already_subscribed). Now:
--
--   * billing_plan_change_quote   checks that an in-place upgrade is allowed and estimates the prorated charge (shown to the customer).
--   * billing_start_plan_change   writes the pending payment row FIRST (kind 'subscription', meta.plan_change = true), exactly like a
--                                 checkout. The backend then asks Dodo to change the plan, charging the prorated difference at once and
--                                 keeping the billing date, with our reference in the payment's metadata.
--   * billing_fulfill_payment     applies a plan change only after the backend has re-fetched the payment from Dodo and verified it
--                                 (succeeded, our reference, the customer's subscription, which is now on the new plan's product). It
--                                 switches the plan, keeps the paid period, and adds the new plan's extra monthly credits for the rest
--                                 of the current monthly slice, prorated, so an upgrade on the last day does not buy a month of credits.
--                                 Future slices get the new plan's full allowance through ai_entitlement as before.
--   * billing_refund_payment      undoing a plan change goes back to the previous plan and takes back what is left of the extra credits,
--                                 instead of ending the whole subscription.
--   * billing_start_renewal_payment takes the plan Dodo now bills (optional), so a renewal is recorded at the right plan and price even if
--                                 the subscription's product was changed at Dodo outside this flow.
--
-- Downgrades are unchanged: they wait until the paid period ends (downgrade_at_period_end). Credits and access still only ever change
-- inside billing_fulfill_payment.

-- 1. Quote ---------------------------------------------------------------------------------------------------------------------------------
create or replace function public.billing_plan_change_quote(p_user uuid, p_product text, p_provider text default 'dodo')
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  s public.ai_subscriptions%rowtype; v_new public.plans%rowtype; v_cur public.plans%rowtype; v_kind text;
  v_new_price numeric; v_cur_price numeric; v_frac numeric; v_est numeric;
begin
  select * into v_new from public.plans where plan_key = p_product and is_paid and active and audience = 'individual';
  if not found then return jsonb_build_object('ok', false, 'code', 'unknown_product'); end if;

  select * into s from public.ai_subscriptions where user_id = p_user;
  if not found or s.status <> 'active' or s.current_period_end <= now() or s.provider is distinct from p_provider or s.provider_subscription_id is null then
    return jsonb_build_object('ok', false, 'code', 'no_managed_subscription');
  end if;
  -- A subscription set to end is not changed in place: the customer resumes the renewal first (or buys the new plan once it ends).
  if s.cancel_at_period_end then return jsonb_build_object('ok', false, 'code', 'renewal_cancelled', 'ends_on', s.current_period_end); end if;
  if s.plan = p_product then return jsonb_build_object('ok', false, 'code', 'same_plan'); end if;
  select * into v_cur from public.plans where plan_key = s.plan;
  if v_new.tier_rank <= coalesce(v_cur.tier_rank, 0) then
    return jsonb_build_object('ok', false, 'code', 'downgrade_at_period_end', 'available_from', s.current_period_end);
  end if;

  -- The upgrade keeps the subscription's billing interval and billing date.
  v_kind := case when s.billing_interval = 'year' then 'plan_annual' else 'plan' end;
  select amount into v_new_price from public.billing_prices where kind = v_kind and product_key = p_product and currency = 'USD' and active;
  if not found then return jsonb_build_object('ok', false, 'code', 'currency_unavailable'); end if;
  select amount into v_cur_price from public.billing_prices where kind = v_kind and product_key = s.plan and currency = 'USD' order by active desc limit 1;

  -- Estimate only (the provider computes the real charge): the price difference for the part of the paid period still to run.
  v_frac := least(greatest(extract(epoch from s.current_period_end - now()) / nullif(extract(epoch from s.current_period_end - s.current_period_start), 0), 0), 1);
  v_est := greatest(round((v_new_price - coalesce(v_cur_price, 0)) * coalesce(v_frac, 1), 2), 0.01);
  return jsonb_build_object('ok', true, 'from_plan', s.plan, 'to_plan', p_product, 'interval', s.billing_interval,
    'provider_subscription_id', s.provider_subscription_id, 'estimate', v_est, 'currency', 'USD', 'new_price', v_new_price,
    'renews_on', s.current_period_end);
end $$;

-- 2. Start: the pending payment row is written before the provider is asked to change anything -----------------------------------------
create or replace function public.billing_start_plan_change(p_user uuid, p_product text, p_tx_ref text, p_provider text default 'dodo')
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare q jsonb; v_pending int; v_id uuid;
begin
  if p_tx_ref is null or length(p_tx_ref) < 16 or p_provider is null or p_provider !~ '^[a-z][a-z0-9_]{1,30}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;
  -- One change at a time per person: concurrent requests queue on the subscription row.
  perform 1 from public.ai_subscriptions where user_id = p_user for update;
  q := public.billing_plan_change_quote(p_user, p_product, p_provider);
  if not coalesce((q ->> 'ok')::boolean, false) then return q; end if;

  if exists (select 1 from public.payments where user_id = p_user and kind = 'subscription' and status = 'pending'
              and coalesce((meta ->> 'plan_change')::boolean, false) and created_at > now() - interval '30 minutes') then
    return jsonb_build_object('ok', false, 'code', 'change_in_progress');
  end if;
  select count(*) into v_pending from public.payments
   where user_id = p_user and created_at > now() - interval '1 hour' and status in ('pending', 'succeeded');
  if v_pending >= public.billing_setting_num('max_pending_payments_per_hour') then
    return jsonb_build_object('ok', false, 'code', 'too_many_attempts');
  end if;

  -- amount holds the estimate until the verified charge replaces it in billing_fulfill_payment.
  insert into public.payments (user_id, provider, tx_ref, kind, product_key, amount, currency, billing_interval, meta)
  values (p_user, p_provider, p_tx_ref, 'subscription', p_product, (q ->> 'estimate')::numeric, 'USD', q ->> 'interval',
          jsonb_build_object('plan_change', true, 'from_plan', q ->> 'from_plan', 'provider_subscription_id', q ->> 'provider_subscription_id'))
  returning id into v_id;
  return q || jsonb_build_object('payment_id', v_id, 'tx_ref', p_tx_ref);
end $$;

-- 3. Fulfilment: everything from 20261201090000 unchanged, plus the plan-change branch -------------------------------------------------
create or replace function public.billing_fulfill_payment(
  p_tx_ref text, p_provider_txn text, p_provider_status text, p_amount numeric, p_currency text,
  p_method text default null, p_event_key text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  pay public.payments%rowtype; sub public.ai_subscriptions%rowtype; pl public.plans%rowtype; opl public.plans%rowtype; pk public.credit_packs%rowtype;
  v_base timestamptz; v_end timestamptz; v_lot uuid; v_dup boolean := false; v_change boolean;
  v_slice_start timestamptz; v_slice_end timestamptz; v_frac numeric; v_extra bigint := 0;
begin
  select * into pay from public.payments where tx_ref = p_tx_ref for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'unknown_reference'); end if;
  v_change := pay.kind = 'subscription' and coalesce((pay.meta ->> 'plan_change')::boolean, false);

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

  -- A plan change is charged by the provider from its own proration, on a change the server asked for on the customer's own
  -- subscription, so the stored amount is only an estimate: the currency must match and the amount cannot be negative.
  if p_currency is distinct from pay.currency or p_amount is null or p_amount < (case when v_change then 0 else pay.amount end) then
    update public.payments set status = 'failed', failure_reason = 'amount_or_currency_mismatch' where id = pay.id;
    return jsonb_build_object('ok', false, 'code', 'mismatch');
  end if;

  if p_provider_txn is null or length(p_provider_txn) = 0 then return jsonb_build_object('ok', false, 'code', 'missing_transaction'); end if;
  if exists (select 1 from public.payments where provider = pay.provider and provider_transaction_id = p_provider_txn and id <> pay.id) then
    return jsonb_build_object('ok', false, 'code', 'transaction_already_used');
  end if;

  if pay.kind in ('team_subscription', 'team_seats', 'team_pack') then
    perform public.team_apply_payment(pay);
  elsif v_change then
    select * into pl from public.plans where plan_key = pay.product_key and is_paid and audience = 'individual';
    if not found then return jsonb_build_object('ok', false, 'code', 'unknown_product'); end if;
    select * into sub from public.ai_subscriptions where user_id = pay.user_id for update;
    if not found then return jsonb_build_object('ok', false, 'code', 'no_subscription'); end if;
    if sub.plan <> pl.plan_key then
      select * into opl from public.plans where plan_key = sub.plan;
      if sub.status = 'active' and sub.current_period_end > now() then
        -- The rest of this month's slice gets the new plan's extra credits, prorated. The slice row is opened at the OLD allowance if
        -- the person has not used AI this month yet, so the first AI call does not pick up the new plan's full month for free.
        select b.o_start, b.o_end into v_slice_start, v_slice_end from public.billing_credit_slice(sub.current_period_start, sub.current_period_end, now()) b;
        v_frac := least(greatest(extract(epoch from v_slice_end - now()) / nullif(extract(epoch from v_slice_end - v_slice_start), 0), 0), 1);
        v_extra := greatest(round((coalesce(pl.monthly_credits, 0) - coalesce(opl.monthly_credits, 0))::numeric * 1000 * coalesce(v_frac, 0)), 0)::bigint;
        insert into public.ai_credit_periods (user_id, kind, period_start, period_end, allowance_mcr)
        values (pay.user_id, 'pro', v_slice_start, v_slice_end, coalesce(opl.monthly_credits, 0)::bigint * 1000)
        on conflict (user_id, kind, period_start) do nothing;
        if v_extra > 0 then
          update public.ai_credit_periods set allowance_mcr = allowance_mcr + v_extra
           where user_id = pay.user_id and kind = 'pro' and period_start = v_slice_start;
          insert into public.ai_credit_transactions (user_id, kind, pool, amount_mcr, payment_id, note)
          values (pay.user_id, 'subscription_grant', 'subscription', v_extra, pay.id, 'Upgrade to ' || pl.name || ': extra credits for the rest of this month');
        end if;
      end if;
      -- The paid period and billing date stay as they are; only the plan changes.
      update public.ai_subscriptions set plan = pl.plan_key, last_event_at = now(), updated_at = now() where user_id = pay.user_id;
    end if;
    update public.payments set meta = meta || jsonb_build_object('credit_slice_start', v_slice_start, 'extra_credits_mcr', v_extra) where id = pay.id;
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

  -- A plan change records what was actually charged (before tax), in place of the estimate.
  update public.payments set status = 'succeeded', provider_transaction_id = p_provider_txn, method = p_method,
         amount = case when v_change and p_amount > 0 then p_amount else amount end,
         failure_reason = null, verified_at = now(), fulfilled_at = now() where id = pay.id;
  if p_event_key is not null then update public.payment_events set outcome = 'fulfilled', payment_id = pay.id where provider = pay.provider and event_key = p_event_key; end if;
  return jsonb_build_object('ok', true, 'duplicate', false, 'status', 'succeeded', 'kind', pay.kind, 'plan_change', v_change);
end $$;

-- 4. Refunds: undoing an upgrade goes back to the previous plan; everything else is unchanged from 20261128090000 ----------------------
create or replace function public.billing_refund_payment(p_payment uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare pay public.payments%rowtype; lot public.ai_credit_lots%rowtype; v_credits bigint; v_take bigint; per public.ai_credit_periods%rowtype;
begin
  select * into pay from public.payments where id = p_payment for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if pay.status <> 'succeeded' then return jsonb_build_object('ok', false, 'code', 'not_succeeded'); end if;
  if pay.kind = 'pack' then
    select * into lot from public.ai_credit_lots where payment_id = pay.id for update;
    if found and lot.expired_at is null and lot.credits_mcr - lot.used_mcr > 0 then
      insert into public.ai_credit_transactions (user_id, kind, pool, amount_mcr, payment_id, lot_id, note)
      values (lot.user_id, 'refund', 'purchased', -(lot.credits_mcr - lot.used_mcr), pay.id, lot.id, left(p_reason, 200));
      update public.ai_credit_lots set expired_at = now(), used_mcr = credits_mcr where id = lot.id;
    end if;
  elsif pay.kind in ('team_subscription', 'team_seats', 'team_pack') then
    if pay.kind = 'team_subscription' then
      update public.team_subscriptions set status = 'canceled', current_period_end = least(current_period_end, now() + interval '1 second'), grace_until = null, updated_at = now() where team_id = pay.team_id;
    elsif pay.kind = 'team_seats' then
      update public.team_subscriptions set paid_seats = greatest(paid_seats - coalesce((pay.meta ->> 'add')::int, 0), public.billing_setting_num('team_base_paid_seats')::int), provider_seat_sync_pending = true, updated_at = now() where team_id = pay.team_id;
    end if;
    select amount_mcr into v_credits from public.team_credit_transactions where payment_id = pay.id and kind = case when pay.kind = 'team_pack' then 'purchase' else 'subscription_grant' end;
    if v_credits is not null then
      select least(v_credits, balance_mcr - reserved_mcr) into v_take from public.team_credit_pools where team_id = pay.team_id for update;
      if coalesce(v_take, 0) > 0 then
        update public.team_credit_pools set balance_mcr = balance_mcr - v_take,
               period_grant_mcr = case when pay.kind = 'team_pack' then least(period_grant_mcr, balance_mcr - v_take) else greatest(period_grant_mcr - v_take, 0) end,
               updated_at = now() where team_id = pay.team_id;
        insert into public.team_credit_transactions (team_id, user_id, kind, amount_mcr, payment_id, note) values (pay.team_id, pay.user_id, 'refund', -v_take, pay.id, left(p_reason, 200));
      end if;
    end if;
  elsif pay.kind = 'subscription' and coalesce((pay.meta ->> 'plan_change')::boolean, false) then
    -- Back to the plan the upgrade was made from (the paid period is untouched), and what is left of this upgrade's extra credits in
    -- that month is taken back. Change the plan back at the provider as well, or the next renewal bills the higher plan.
    update public.ai_subscriptions set plan = pay.meta ->> 'from_plan', updated_at = now()
     where user_id = pay.user_id and plan = pay.product_key and exists (select 1 from public.plans where plan_key = pay.meta ->> 'from_plan');
    v_credits := coalesce((pay.meta ->> 'extra_credits_mcr')::bigint, 0);
    if v_credits > 0 and pay.meta ? 'credit_slice_start' then
      select * into per from public.ai_credit_periods
       where user_id = pay.user_id and kind = 'pro' and period_start = (pay.meta ->> 'credit_slice_start')::timestamptz for update;
      if found then
        v_take := least(v_credits, greatest(per.allowance_mcr - per.used_mcr - per.reserved_mcr, 0));
        if v_take > 0 then
          update public.ai_credit_periods set allowance_mcr = allowance_mcr - v_take where id = per.id;
          insert into public.ai_credit_transactions (user_id, kind, pool, amount_mcr, payment_id, note)
          values (pay.user_id, 'refund', 'subscription', -v_take, pay.id, left(p_reason, 200));
        end if;
      end if;
    end if;
  else
    update public.ai_subscriptions set status = 'canceled', current_period_end = least(current_period_end, now()), updated_at = now() where user_id = pay.user_id;
  end if;
  update public.payments set status = 'refunded', refunded_at = now(), failure_reason = left(p_reason, 200) where id = pay.id;
  return jsonb_build_object('ok', true);
end $$;

-- 5. Renewals at the plan the provider now bills ------------------------------------------------------------------------------------------
-- Same name with two more (defaulted) parameters: drop the old signature so calls are not ambiguous.
drop function if exists public.billing_start_renewal_payment(text, text, text);
create or replace function public.billing_start_renewal_payment(
  p_provider text, p_provider_subscription_id text, p_provider_payment_id text, p_plan text default null, p_interval text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare s public.ai_subscriptions%rowtype; v_price public.billing_prices%rowtype; v_existing public.payments%rowtype; v_ref text; v_plan text; v_interval text;
begin
  if p_provider_payment_id is null or length(p_provider_payment_id) < 3 or p_provider_subscription_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;
  select * into v_existing from public.payments where provider = p_provider and provider_transaction_id = p_provider_payment_id;
  if found then return jsonb_build_object('ok', true, 'tx_ref', v_existing.tx_ref, 'existing', true); end if;
  select * into s from public.ai_subscriptions where provider = p_provider and provider_subscription_id = p_provider_subscription_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'unknown_subscription'); end if;
  -- The plan the provider's subscription is on now (looked up by the backend from its product), when it is one of our personal plans.
  -- Otherwise our own record.
  v_plan := s.plan; v_interval := s.billing_interval;
  if p_plan is not null and exists (select 1 from public.plans where plan_key = p_plan and is_paid and audience = 'individual') then
    v_plan := p_plan;
    v_interval := case when p_interval in ('month', 'year') then p_interval else s.billing_interval end;
  end if;
  select * into v_price from public.billing_prices
   where kind = case when v_interval = 'year' then 'plan_annual' else 'plan' end and product_key = v_plan and currency = 'USD' and active;
  if not found then return jsonb_build_object('ok', false, 'code', 'no_price'); end if;
  v_ref := left('renewal-' || p_provider || '-' || p_provider_payment_id, 100);
  if length(v_ref) < 16 then v_ref := rpad(v_ref, 16, '0'); end if;
  insert into public.payments (user_id, provider, tx_ref, kind, product_key, amount, currency, billing_interval, meta)
  values (s.user_id, p_provider, v_ref, 'subscription', v_plan, v_price.amount, 'USD', v_interval, jsonb_build_object('renewal', true))
  on conflict (tx_ref) do nothing;
  return jsonb_build_object('ok', true, 'tx_ref', v_ref, 'existing', false);
end $$;

-- 6. Privileges: server only -----------------------------------------------------------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('billing_plan_change_quote', 'billing_start_plan_change', 'billing_fulfill_payment',
       'billing_refund_payment', 'billing_start_renewal_payment')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
