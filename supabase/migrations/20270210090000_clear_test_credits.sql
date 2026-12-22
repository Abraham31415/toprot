-- Clear test credits (Dec 22). Run in the Supabase SQL editor after 20270209090000_test_payments.sql. Safe to run twice.
--
-- 1. Credits bought with test payments are taken out of the buyers' balances: each unused test-bought credit lot is closed
--    (expired now, remaining credits written to the ledger as an adjustment). Nothing is deleted, and lots held by a running AI
--    request are left for the next run. Plans, access, granted credits and monthly plan credits are not changed.
-- 2. The admin AI Credits page leaves test credits out: monthly credits of plans paid only with test payments (the same rule as
--    ai_subscriptions_live), and usage or expiry recorded against test-bought lots.

do $$
declare lot record; v_left bigint; v_n int := 0;
begin
  for lot in
    select l.* from public.ai_credit_lots l join public.payments p on p.id = l.payment_id
     where p.is_test and l.source = 'purchase' and l.expired_at is null and l.reserved_mcr = 0
     for update of l
  loop
    v_left := lot.credits_mcr - lot.used_mcr;
    if v_left > 0 then
      insert into public.ai_credit_transactions (user_id, kind, pool, amount_mcr, payment_id, lot_id, note)
      values (lot.user_id, 'adjustment', 'purchased', -v_left, lot.payment_id, lot.id, 'Test purchase cleared');
    end if;
    update public.ai_credit_lots set expired_at = now(), used_mcr = credits_mcr where id = lot.id;
    v_n := v_n + 1;
  end loop;
  raise notice 'Test credit lots cleared: %', v_n;
end $$;

-- Monthly plan credits, leaving out plans paid only with test payments.
create or replace view public.ai_credit_periods_live as
  select c.* from public.ai_credit_periods c
   where c.kind <> 'pro'
      or not (exists (select 1 from public.payments p where p.user_id = c.user_id and p.kind = 'subscription' and p.is_test)
              and not exists (select 1 from public.payments p where p.user_id = c.user_id and p.kind = 'subscription' and not p.is_test));

do $$
begin
  execute 'revoke all on public.ai_credit_periods_live from public, anon, authenticated';
  execute 'grant select on public.ai_credit_periods_live to service_role';
end $$;

create or replace function public.admin_credits(p_actor uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_cv bigint := public.ai_setting('credit_value_micro_usd'); v_avail_sub numeric; v_avail_lots numeric; v_reserved numeric;
begin
  perform public.admin_assert(p_actor);
  -- Unspent allowance in periods that are still running.
  select coalesce(sum(greatest(allowance_mcr - used_mcr - reserved_mcr, 0)), 0) into v_avail_sub from public.ai_credit_periods_live
   where period_end is null or period_end > now();
  select coalesce(sum(greatest(credits_mcr - used_mcr - reserved_mcr, 0)), 0) into v_avail_lots from public.ai_credit_lots_live where expired_at is null and expires_at > now();
  select coalesce((select sum(reserved_mcr) from public.ai_credit_periods_live where period_end is null or period_end > now()), 0)
       + coalesce((select sum(reserved_mcr) from public.ai_credit_lots_live where expired_at is null), 0) into v_reserved;
  return jsonb_build_object(
    'allocated', jsonb_build_object(
      'subscription_credits', (select coalesce(sum(allowance_mcr), 0) / 1000.0 from public.ai_credit_periods_live where kind = 'pro'),
      'introductory_credits', (select coalesce(sum(allowance_mcr), 0) / 1000.0 from public.ai_credit_periods_live where kind = 'intro'),
      'purchased_credits', (select coalesce(sum(credits_mcr), 0) / 1000.0 from public.ai_credit_lots_live where source = 'purchase'),
      'granted_credits', (select coalesce(sum(credits_mcr), 0) / 1000.0 from public.ai_credit_lots_live where source = 'grant')),
    'consumed', jsonb_build_object(
      'subscription_pool', (select coalesce(sum(used_mcr), 0) / 1000.0 from public.ai_credit_periods_live),
      'purchased_pool', (select coalesce(-sum(t.amount_mcr), 0) / 1000.0 from public.ai_credit_transactions t where t.kind = 'usage' and t.pool = 'purchased' and (t.lot_id is null or exists (select 1 from public.ai_credit_lots_live l where l.id = t.lot_id)))),
    'expired_credits', (select coalesce(-sum(t.amount_mcr), 0) / 1000.0 from public.ai_credit_transactions t where t.kind = 'expiry' and (t.lot_id is null or exists (select 1 from public.ai_credit_lots_live l where l.id = t.lot_id))),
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
      'periods_overdrawn', (select count(*) from public.ai_credit_periods_live where used_mcr > allowance_mcr + reserved_mcr),
      'negative_reserved', (select count(*) from public.ai_credit_lots_live where reserved_mcr < 0) + (select count(*) from public.ai_credit_periods_live where reserved_mcr < 0)));
end $$;
