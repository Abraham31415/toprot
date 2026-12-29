-- Ad campaign results in the admin console: what each campaign brought in and what each paying user cost.
--
-- Additive and safe to run more than once. Depends on the admin console (20261119090000_admin_console.sql), test payments
-- (20270209090000_test_payments.sql) and admin insights (20270325090000_admin_insights.sql).
--
--  1. ad_campaign_spend   what an administrator says a campaign cost, typed by hand (no ad account is linked). One row per source and
--                         campaign, in US dollars.
--  2. admin_ad_campaigns  per source and campaign, for the campaign's whole life: sign-ups, how many of them paid, how much (verified
--                         payments only, refunds left out), the spend, and the accounts with no source recorded. Totals only.
--  3. admin_set_ad_spend  saves or clears a campaign's spend, with an audit entry.
--  4. admin_user_source   the source one account was credited to, for that account's admin page.
--  5. analytics_prune     keeps an existing account's sign-up source when old page views are pruned, so a campaign's results do not
--                         shrink after 400 days. A source whose account was deleted is pruned as before.

-- 1. Spend typed by an administrator ---------------------------------------------------------------------------------------------------
create table if not exists public.ad_campaign_spend (
  source text not null check (source ~ '^[a-z0-9 _.+%-]{1,80}$'),
  campaign text not null check (campaign ~ '^[a-z0-9 _.+%()-]{1,80}$'),
  spend_usd numeric(12, 2) not null check (spend_usd >= 0 and spend_usd <= 1000000),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  primary key (source, campaign)
);
alter table public.ad_campaign_spend enable row level security;
revoke all on table public.ad_campaign_spend from public, anon, authenticated;

-- 2. Results per campaign ---------------------------------------------------------------------------------------------------------------
-- A sign-up is credited to the campaign tags (or, without tags, the referring website) on the visit that brought the person, as recorded
-- at registration. Paid means a verified payment of any kind (subscription or credit pack) that was not refunded and is not a test.
-- Amounts are summed per currency; cost per paying user is worked out on the page from the US dollar spend.
create or replace function public.admin_ad_campaigns(p_actor uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return (with attr as (
      select e.user_id, coalesce(e.utm_source, e.referrer_host, '(none)') as source, coalesce(e.utm_campaign, '(none)') as campaign,
             e.utm_medium as medium, e.created_at
        from public.product_events e
       where e.event = 'signup_attribution' and e.user_id is not null
         and not exists (select 1 from public.account_suspensions x where x.user_id = e.user_id)),
    pay as (
      select p.user_id, p.currency, sum(p.amount) as amount, count(*) as n
        from public.payments_live p where p.status = 'succeeded' group by p.user_id, p.currency),
    per as (
      select a.source, a.campaign, min(a.medium) as medium, count(*) as signups, min(a.created_at) as first_signup, max(a.created_at) as last_signup,
             count(*) filter (where exists (select 1 from pay where pay.user_id = a.user_id)) as paying_users,
             coalesce((select sum(pay.n) from pay join attr b on b.user_id = pay.user_id where b.source = a.source and b.campaign = a.campaign), 0) as payments,
             coalesce((select jsonb_object_agg(c.currency, c.amount) from (select pay.currency, sum(pay.amount) as amount from pay join attr b on b.user_id = pay.user_id
                        where b.source = a.source and b.campaign = a.campaign group by pay.currency) c), '{}'::jsonb) as paid
        from attr a group by a.source, a.campaign),
    rows as (
      select coalesce(per.source, s.source) as source, coalesce(per.campaign, s.campaign) as campaign, per.medium,
             coalesce(per.signups, 0) as signups, coalesce(per.paying_users, 0) as paying_users, coalesce(per.payments, 0) as payments,
             coalesce(per.paid, '{}'::jsonb) as paid, per.first_signup, per.last_signup, s.spend_usd, s.updated_at as spend_updated_at
        from per full join public.ad_campaign_spend s on s.source = per.source and s.campaign = per.campaign)
    select jsonb_build_object(
      'tracking_since', (select min(created_at) from public.product_events where event in ('page_view', 'signup_attribution')),
      'campaigns', coalesce((select jsonb_agg(r order by r.spend_usd is null, r.signups desc, r.source, r.campaign) from rows r), '[]'::jsonb),
      'no_source', (select count(*) from auth.users u
                     where u.created_at >= coalesce((select min(created_at) from public.product_events where event in ('page_view', 'signup_attribution')), now())
                       and not exists (select 1 from public.product_events e where e.event = 'signup_attribution' and e.user_id = u.id)
                       and not exists (select 1 from public.account_suspensions x where x.user_id = u.id))));
end $$;
revoke all on function public.admin_ad_campaigns(uuid) from public, anon, authenticated;
grant execute on function public.admin_ad_campaigns(uuid) to service_role;

-- 3. Save or clear a campaign's spend ---------------------------------------------------------------------------------------------------
create or replace function public.admin_set_ad_spend(p_actor uuid, p_source text, p_campaign text, p_spend_usd numeric, p_ip text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_source text := lower(trim(coalesce(p_source, ''))); v_campaign text := lower(trim(coalesce(p_campaign, ''))); v_old numeric;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'ad_spend.', 120);
  if v_source !~ '^[a-z0-9 _.+%-]{1,80}$' or v_campaign !~ '^[a-z0-9 _.+%()-]{1,80}$' then raise exception 'invalid_value' using errcode = 'P0001'; end if;
  if p_spend_usd is not null and (p_spend_usd < 0 or p_spend_usd > 1000000) then raise exception 'invalid_value' using errcode = 'P0001'; end if;
  select spend_usd into v_old from public.ad_campaign_spend where source = v_source and campaign = v_campaign;
  if p_spend_usd is null then
    delete from public.ad_campaign_spend where source = v_source and campaign = v_campaign;
  else
    insert into public.ad_campaign_spend (source, campaign, spend_usd, updated_at, updated_by) values (v_source, v_campaign, round(p_spend_usd, 2), now(), p_actor)
    on conflict (source, campaign) do update set spend_usd = excluded.spend_usd, updated_at = now(), updated_by = p_actor;
  end if;
  perform public.admin_audit_write(p_actor, case when p_spend_usd is null then 'ad_spend.clear' else 'ad_spend.set' end, 'ad_campaign', v_source || ' / ' || v_campaign,
    'Ad spend entered by hand', jsonb_build_object('old_usd', v_old, 'new_usd', round(p_spend_usd, 2)), p_ip);
  return jsonb_build_object('source', v_source, 'campaign', v_campaign, 'spend_usd', round(p_spend_usd, 2));
end $$;
revoke all on function public.admin_set_ad_spend(uuid, text, text, numeric, text) from public, anon, authenticated;
grant execute on function public.admin_set_ad_spend(uuid, text, text, numeric, text) to service_role;

-- 4. One account's source ---------------------------------------------------------------------------------------------------------------
create or replace function public.admin_user_source(p_actor uuid, p_user uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return (select jsonb_build_object('source', e.utm_source, 'medium', e.utm_medium, 'campaign', e.utm_campaign, 'referrer', e.referrer_host, 'at', e.created_at)
            from public.product_events e where e.event = 'signup_attribution' and e.user_id = p_user limit 1);
end $$;
revoke all on function public.admin_user_source(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_user_source(uuid, uuid) to service_role;

-- 5. Pruning keeps the sign-up source of existing accounts ----------------------------------------------------------------------------
create or replace function public.analytics_prune(p_days int default 400)
returns int language plpgsql security definer set search_path = public, pg_temp
as $$
declare n int; m int;
begin
  delete from public.product_events where created_at < now() - make_interval(days => greatest(p_days, 30))
     and not (event = 'signup_attribution' and user_id is not null);
  get diagnostics n = row_count;
  delete from public.usage_daily_counts where day < (now() - make_interval(days => greatest(p_days, 30)))::date;
  get diagnostics m = row_count;
  -- Technical error reports can hold a short error message, so they are kept for 90 days only. Not counted in the result.
  delete from public.app_error_events where day < current_date - 90;
  return n + m;
end $$;
revoke all on function public.analytics_prune(int) from public, anon, authenticated;
grant execute on function public.analytics_prune(int) to service_role;

notify pgrst, 'reload schema';
