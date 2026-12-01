-- ai_commit: charge only credits that no other in-flight request is holding.
--
-- ai_reserve holds credits from the subscription period first and from purchased lots only for the rest. ai_commit charged the
-- period first up to allowance - used, ignoring what other requests still had reserved there. A request funded from a lot could
-- therefore, on commit, take period credits another request was holding; the lot it had held became free again, and a later
-- reservation was admitted against credits that were already spent. Under concurrency a user could spend more than their balance
-- (seen as an intermittent failure of "stays consistent and within balances under heavy concurrency" in billing.db.test.ts).
--
-- Now the charge comes first from credits nobody else holds (period, then lots by earliest expiry). Only a real overrun, a cost
-- above what was reserved, falls back to the previous rule (period up to its allowance, then any lot balance, then an overrun on
-- the period), so usage is still never lost. Everything else is the 20261124090000_collab_billing.sql version unchanged.

create or replace function public.ai_commit(
  p_event uuid, p_input bigint, p_output bigint,
  p_cache_read bigint default 0, p_cache_write_5m bigint default 0, p_cache_write_1h bigint default 0,
  p_tool_usage jsonb default '{}'::jsonb, p_iterations int default 1,
  p_error_code text default null, p_platform_exposure_micro_usd bigint default 0,
  p_usage_known boolean default true
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_probe record;
  v_ev public.ai_usage_events%rowtype;
  v_period public.ai_credit_periods%rowtype;
  v_cost bigint; v_tool_cost bigint; v_unpriced text[]; v_tool_calls int;
  v_charged bigint; v_overrun bigint; v_was_reserved boolean;
  v_from_period bigint := 0; v_from_lots bigint := 0; v_left bigint; v_take bigint; l record; v_pass int;
begin
  if least(p_input, p_output, p_cache_read, p_cache_write_5m, p_cache_write_1h, coalesce(p_platform_exposure_micro_usd, 0)) < 0
     or coalesce(p_iterations, 1) < 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_usage');
  end if;

  select user_id, period_id, platform_day into v_probe from public.ai_usage_events where id = p_event;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;

  perform 1 from public.ai_platform_days where day = v_probe.platform_day for update;
  select * into v_period from public.ai_credit_periods where id = v_probe.period_id for update;
  select * into v_ev from public.ai_usage_events where id = p_event for update;

  if v_ev.status = 'committed' then
    return jsonb_build_object('ok', true, 'duplicate', true, 'charged_mcr', v_ev.charged_mcr, 'cost_micro_usd', v_ev.cost_micro_usd);
  end if;
  if v_ev.status in ('released', 'failed') then
    return jsonb_build_object('ok', false, 'code', 'already_finalized', 'status', v_ev.status);
  end if;

  v_was_reserved := v_ev.status = 'reserved';
  v_cost := public.ai_cost_micro_usd(v_ev.model_id, p_input, p_output, p_cache_read, p_cache_write_5m, p_cache_write_1h);
  select o_cost, o_unpriced, o_calls into v_tool_cost, v_unpriced, v_tool_calls from public.ai_tool_cost(p_tool_usage);
  v_cost := v_cost + v_tool_cost;
  v_charged := public.ai_micro_to_mcr(v_cost);
  v_overrun := greatest(v_charged - v_ev.reserved_mcr, 0);

  -- Free this request's own hold first; what other requests hold stays in reserved_mcr and is not charged below (pass 1).
  if v_was_reserved then perform public.ai_free_reservation(v_ev.id); end if;
  select * into v_period from public.ai_credit_periods where id = v_probe.period_id;

  v_left := v_charged;
  -- Pass 1: credits nobody else holds. Pass 2 (only for a cost above what is free): the previous rule, ignoring other holds.
  for v_pass in 1..2 loop
    exit when v_left = 0;
    if v_ev.only_lot_id is null then
      v_take := least(v_left, greatest(v_period.allowance_mcr - v_period.used_mcr - v_from_period
                                       - case when v_pass = 1 then v_period.reserved_mcr else 0 end, 0));
      v_from_period := v_from_period + v_take;
      v_left := v_left - v_take;
    end if;
    if v_left > 0 then
      for l in select id, credits_mcr - used_mcr - case when v_pass = 1 then reserved_mcr else 0 end as rem from public.ai_credit_lots
                where user_id = v_ev.user_id and expired_at is null and expires_at > now()
                  and credits_mcr - used_mcr - case when v_pass = 1 then reserved_mcr else 0 end > 0
                  and (v_ev.only_lot_id is null or id = v_ev.only_lot_id)
                order by expires_at, id for update
      loop
        v_take := least(l.rem, v_left);
        update public.ai_credit_lots set used_mcr = used_mcr + v_take where id = l.id;
        insert into public.ai_credit_transactions (user_id, kind, pool, amount_mcr, event_id, lot_id, note)
        values (v_ev.user_id, 'usage', 'purchased', -v_take, v_ev.id, l.id, v_ev.feature_key);
        v_from_lots := v_from_lots + v_take;
        v_left := v_left - v_take;
        exit when v_left = 0;
      end loop;
    end if;
  end loop;
  -- Whatever neither pool can cover is recorded as an overrun on the period, so usage is never lost. For a pool-funded event any
  -- cost beyond the advance lot is recorded as the event's overrun only; it is never added to the person's own period.
  if v_from_period + v_left > 0 and v_ev.only_lot_id is null then
    insert into public.ai_credit_transactions (user_id, kind, pool, amount_mcr, event_id, note)
    values (v_ev.user_id, 'usage', 'subscription', -(v_from_period + v_left), v_ev.id, v_ev.feature_key);
  end if;

  update public.ai_usage_events set
    status = 'committed', charged_mcr = v_charged, charged_lot_mcr = v_from_lots, cost_micro_usd = v_cost,
    input_tokens = p_input, output_tokens = p_output, cache_read_tokens = p_cache_read,
    cache_write_5m_tokens = p_cache_write_5m, cache_write_1h_tokens = p_cache_write_1h,
    tool_calls = v_tool_calls, tool_usage = coalesce(p_tool_usage, '{}'::jsonb), unpriced_tools = v_unpriced,
    iterations = coalesce(p_iterations, 1), usage_known = p_usage_known, overrun_mcr = v_overrun,
    platform_exposure_micro_usd = coalesce(p_platform_exposure_micro_usd, 0),
    error_code = p_error_code, finished_at = now()
  where id = v_ev.id;

  if v_ev.only_lot_id is null then update public.ai_credit_periods set used_mcr = used_mcr + v_from_period + v_left where id = v_ev.period_id; end if;

  update public.ai_platform_days set
    reserved_micro_usd = case when v_was_reserved then greatest(reserved_micro_usd - v_ev.reserved_micro_usd, 0) else reserved_micro_usd end,
    spent_micro_usd = spent_micro_usd + v_cost + coalesce(p_platform_exposure_micro_usd, 0), updated_at = now()
  where day = v_ev.platform_day;

  perform public.ai_check_alerts(v_ev.platform_day);

  return jsonb_build_object('ok', true, 'duplicate', false, 'charged_mcr', v_charged, 'cost_micro_usd', v_cost,
                            'overrun_mcr', v_overrun, 'unpriced_tools', to_jsonb(v_unpriced));
end $$;
