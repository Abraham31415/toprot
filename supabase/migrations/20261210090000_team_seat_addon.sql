-- Teams extra seats as a Dodo add-on on the Teams subscription.
--
-- Before: one Dodo product ('plan', 'team_seat') was used both as a recurring item next to the Teams product at sign-up and as a
-- one-off when seats were added later. A Dodo product is either recurring or one-off, so one of the two was always billed wrongly,
-- and changes to the seat count had to be copied to Dodo by hand.
--
-- Now:
--   * ('addon', 'team_seat') is a Dodo add-on (extra seat, 6.00 a month) attached to the Teams subscription. A team that signs up
--     with more than the base seats buys the Teams product with that many add-on units, so every renewal charges for them.
--   * ('plan', 'team_seat') stays the ONE-OFF Dodo product for seats added mid-period (full seat price, verified exactly as before).
--   * After a seat change (seats added and paid, seats lowered for the next period, a seat payment refunded) the app sets the
--     add-on quantity on the Dodo subscription without charging (change-plan, do_not_bill). provider_seat_sync_pending marks a team
--     whose Dodo quantity may still differ; the daily maintenance job retries until it is cleared.

alter table public.billing_provider_products drop constraint if exists billing_provider_products_kind_check;
alter table public.billing_provider_products add constraint billing_provider_products_kind_check check (kind in ('plan', 'pack', 'plan_annual', 'addon'));

-- Extra seats (beyond the base seats) the provider subscription should bill from the next renewal on.
create or replace function public.team_seat_extra_target(p_paid_seats int, p_next_paid_seats int) returns int
language sql stable security definer set search_path = public, pg_temp
as $$ select greatest(coalesce(p_next_paid_seats, p_paid_seats) - public.billing_setting_num('team_base_paid_seats')::int, 0) $$;

-- Teams whose Dodo add-on quantity may not match yet (one team when p_team is given).
create or replace function public.team_seat_sync_due(p_team uuid default null, p_limit int default 50)
returns table (team_id uuid, provider_subscription_id text, extra_seats int)
language sql stable security definer set search_path = public, pg_temp
as $$
  select s.team_id, s.provider_subscription_id, public.team_seat_extra_target(s.paid_seats, s.next_paid_seats)
    from public.team_subscriptions s
   where s.provider_seat_sync_pending and s.provider = 'dodo' and s.provider_subscription_id is not null
     and s.status in ('active', 'past_due') and (p_team is null or s.team_id = p_team)
   order by s.updated_at
   limit greatest(least(coalesce(p_limit, 50), 500), 1)
$$;

-- Clears the flag once Dodo carries p_extra add-on units, but only if that is still the target (a seat change made meanwhile keeps
-- the flag, so the next run syncs again).
create or replace function public.team_seat_sync_done(p_team uuid, p_provider_subscription_id text, p_extra int) returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
declare n int;
begin
  update public.team_subscriptions s set provider_seat_sync_pending = false, updated_at = now()
   where s.team_id = p_team and s.provider_seat_sync_pending and s.provider_subscription_id = p_provider_subscription_id
     and public.team_seat_extra_target(s.paid_seats, s.next_paid_seats) = p_extra;
  get diagnostics n = row_count;
  return n > 0;
end $$;

revoke all on function public.team_seat_extra_target(int, int) from public, anon, authenticated;
revoke all on function public.team_seat_sync_due(uuid, int) from public, anon, authenticated;
revoke all on function public.team_seat_sync_done(uuid, text, int) from public, anon, authenticated;
grant execute on function public.team_seat_extra_target(int, int) to service_role;
grant execute on function public.team_seat_sync_due(uuid, int) to service_role;
grant execute on function public.team_seat_sync_done(uuid, text, int) to service_role;
