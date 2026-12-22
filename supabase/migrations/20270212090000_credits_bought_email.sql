-- A receipt email when someone buys AI credits (a credit pack, for themselves or a team). Until now a pack purchase sent nothing
-- from ToProt; only the payment provider's receipt arrived. Adds the automatic email "Credits bought" (switched on, unlike the
-- others, because it only confirms a purchase) and teaches lifecycle_claim to send it: one per real payment, test payments never,
-- straight after checkout and by the daily run. A receipt is not held back by the one-email-a-day rule.
-- Safe to run more than once.

insert into public.lifecycle_templates (key, name, trigger_text, kind, grp, sort, subject, body, enabled) values
('credits_bought', 'Credits bought', 'Each successful credit pack purchase (in the last 3 days), personal or for a team. Not test payments.', 'service', 'billing', 49,
 'Your {credits} AI credits are ready',
$t$Hi {first_name},

Thank you for your purchase. {credits} AI credits are now in {credits_place}.
They stay usable until {expiry_date}.

Your receipt comes separately from our payment provider.

You can see your balance on your billing page: {billing_link}

ToProt.org$t$, true)
on conflict (key) do nothing;

create or replace function public.lifecycle_claim(p_limit int default 50, p_user uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare q jsonb; v_room int; v_today int; v_rows jsonb;
  v_upgrade constant text[] := array['free_credits_low', 'project_limit', 'free_credits_used', 'pro_value', 'teams'];
begin
  -- One run at a time, so two runs never pick the same person.
  perform pg_advisory_xact_lock(hashtext('lifecycle_claim'));
  -- A run that stopped half-way: forget those claims so they are picked again (Resend's idempotency key stops a double send).
  delete from public.lifecycle_sends where status = 'sending' and created_at < now() - interval '15 minutes';

  q := public.collab_email_quota();
  select count(*) into v_today from public.lifecycle_sends where created_at >= (now() at time zone 'UTC')::date at time zone 'UTC';
  v_room := least(greatest(coalesce(p_limit, 50), 0), 100,
                  ((q ->> 'day_limit')::numeric - (q ->> 'day_used')::numeric)::int,
                  ((q ->> 'month_limit')::numeric - (q ->> 'month_used')::numeric)::int,
                  public.billing_setting_num('lifecycle_daily_max')::int - v_today);
  if v_room <= 0 or not exists (select 1 from public.lifecycle_templates where enabled) then
    return jsonb_build_object('sends', '[]'::jsonb, 'globals', public.lifecycle_globals());
  end if;

  with g as (select public.lifecycle_globals() as v),
  base as (
    select u.id, lower(u.email) as email, nullif(btrim(pr.full_name), '') as name, pr.role::text as role, u.created_at, u.last_sign_in_at,
           public.billing_user_plan(u.id) as plan,
           coalesce((select np.news_email from public.notification_preferences np where np.user_id = u.id), true) as news_ok,
           exists (select 1 from public.team_memberships m join public.team_subscriptions s on s.team_id = m.team_id
                    where m.user_id = u.id and s.status in ('active', 'past_due') and now() < greatest(s.current_period_end, coalesce(s.grace_until, s.current_period_end))) as paid_team,
           (select coalesce(sum(greatest(l.credits_mcr - l.used_mcr - l.reserved_mcr, 0)), 0) from public.ai_credit_lots l
             where l.user_id = u.id and l.expired_at is null and l.expires_at > now()) as lots_mcr,
           (select max(l.expires_at) from public.ai_credit_lots l
             where l.user_id = u.id and l.expired_at is null and l.expires_at > now() and l.credits_mcr - l.used_mcr > 0) as lots_until,
           -- Nobody gets two automatic emails within a day, except a purchase receipt.
           exists (select 1 from public.lifecycle_sends ls where ls.user_id = u.id and ls.created_at > now() - interval '20 hours') as emailed_today
      from auth.users u join public.profiles pr on pr.id = u.id
     where (p_user is null or u.id = p_user)
       and u.email ~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$'
       and u.email_confirmed_at is not null
       and not exists (select 1 from public.account_suspensions s where s.user_id = u.id)
  ),
  latest_study as (
    select distinct on (s.owner_id) s.owner_id, s.id, s.title from public.studies s join base b on b.id = s.owner_id where s.deleted_at is null
     order by s.owner_id, s.last_activity_at desc, s.created_at desc
  ),
  intro as (
    select p.user_id, sum(p.allowance_mcr) as allow_mcr, sum(p.allowance_mcr - p.used_mcr - p.reserved_mcr) as left_mcr
      from public.ai_credit_periods p join base b on b.id = p.user_id where p.kind = 'intro' group by p.user_id
  ),
  cand as (
    -- Credits bought: a receipt for each real (not test) credit pack paid in the last 3 days, personal or for a team.
    select 'credits_bought' as key, b.id as user_id, p.id::text as period, 1 as prio,
           jsonb_build_object(
             'credits_mcr', coalesce(l.credits_mcr, cp.credits::bigint * 1000),
             'expiry_date', l.expires_at,
             'credits_place', case when p.kind = 'team_pack' then coalesce(nullif(btrim(t.name), ''), 'your team') || '''s shared credits' else 'your account' end,
             'billing_path', case when p.kind = 'team_pack' and p.team_id is not null then '/teams/' || p.team_id || '/billing' else '/billing' end) as vars
      from base b join public.payments p on p.user_id = b.id
      left join public.credit_packs cp on cp.pack_key = p.product_key
      left join public.ai_credit_lots l on l.payment_id = p.id
      left join public.teams t on t.id = p.team_id
     where p.kind in ('pack', 'team_pack') and p.status = 'succeeded' and not p.is_test
       and p.fulfilled_at > now() - interval '3 days'
    union all
    -- Welcome
    select 'welcome', b.id, '', 10, '{}'::jsonb from base b
     where b.role = 'student' and b.created_at > now() - interval '3 days'
    union all
    select 'welcome_supervisor', b.id, '', 10, '{}'::jsonb from base b
     where b.role = 'supervisor' and b.created_at > now() - interval '3 days'
    -- Welcome to a paid plan: the person's first plan payment, fulfilled in the last 3 days.
    union all
    select 'paid_welcome', b.id, '', 5,
           jsonb_build_object('plan_name', coalesce(pl.name, 'your plan'),
                              'plan_bullets', coalesce((select string_agg('- ' || x, E'\n') from unnest(pl.bullets) x), ''))
      from base b
      join lateral (select p.product_key from public.payments p
                     where p.user_id = b.id and p.kind in ('subscription', 'team_subscription') and p.status = 'succeeded' and p.fulfilled_at is not null
                     order by p.fulfilled_at limit 1) first_pay on true
      left join public.plans pl on pl.plan_key = first_pay.product_key
     where exists (select 1 from public.payments p where p.user_id = b.id and p.kind in ('subscription', 'team_subscription') and p.status = 'succeeded'
                     and p.fulfilled_at > now() - interval '3 days')
       and not exists (select 1 from public.payments p where p.user_id = b.id and p.kind in ('subscription', 'team_subscription') and p.status = 'succeeded'
                         and p.fulfilled_at <= now() - interval '3 days')
    -- Plan cancelled (a personal plan set not to renew, more than a day before it ends). A failed renewal is recorded the same way
    -- but only once the period has ended, so it never lands here.
    union all
    select 'plan_cancelled', b.id, to_char(s.current_period_end at time zone 'UTC', 'YYYY-MM-DD'), 6,
           jsonb_build_object('plan_name', pl.name, 'end_date', s.current_period_end, 'purchased_mcr', b.lots_mcr, 'purchased_until', b.lots_until)
      from base b join public.ai_subscriptions s on s.user_id = b.id join public.plans pl on pl.plan_key = s.plan and pl.is_paid
     where s.status = 'active' and s.cancel_at_period_end and s.current_period_end > now() + interval '1 day'
    -- Plan ended (not renewed), in the 3 days after.
    union all
    select 'plan_ended', b.id, to_char(s.current_period_end at time zone 'UTC', 'YYYY-MM-DD'), 6,
           jsonb_build_object('plan_name', pl.name, 'end_date', s.current_period_end, 'purchased_mcr', b.lots_mcr, 'purchased_until', b.lots_until)
      from base b join public.ai_subscriptions s on s.user_id = b.id join public.plans pl on pl.plan_key = s.plan and pl.is_paid
     where s.current_period_end <= now() and s.current_period_end > now() - interval '3 days'
       and (s.cancel_at_period_end or s.status in ('canceled', 'expired')) and b.plan = 'free'
    -- Purchased credits expiring within 14 days (the earliest pack first).
    union all
    select 'credits_expiring', b.id, l.id::text, 7,
           jsonb_build_object('credits_mcr', l.credits_mcr - l.used_mcr - l.reserved_mcr, 'expiry_date', l.expires_at)
      from base b join public.ai_credit_lots l on l.user_id = b.id
     where l.source = 'purchase' and l.expired_at is null and l.expires_at > now() and l.expires_at <= now() + interval '14 days'
       and l.credits_mcr - l.used_mcr - l.reserved_mcr >= 1000
    -- AI credits running low on a paid plan.
    union all
    select 'paid_credits_low', b.id, to_char(p.period_start at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI'), 8,
           jsonb_build_object('credits_mcr', greatest(p.allowance_mcr - p.used_mcr - p.reserved_mcr, 0) + b.lots_mcr,
                              'monthly_credits', p.allowance_mcr / 1000, 'renewal_date', p.period_end)
      from base b join public.ai_credit_periods p on p.user_id = b.id
     where b.plan <> 'free' and p.kind = 'pro' and p.period_start <= now() and p.period_end > now() + interval '3 days' and p.allowance_mcr > 0
       and greatest(p.allowance_mcr - p.used_mcr - p.reserved_mcr, 0) + b.lots_mcr <= p.allowance_mcr / 10
    -- Encouraging free users to subscribe.
    union all
    select 'free_credits_low', b.id, '', 20, jsonb_build_object('credits_mcr', i.left_mcr)
      from base b join intro i on i.user_id = b.id
     where b.plan = 'free' and i.allow_mcr > 0 and i.left_mcr > 0 and i.left_mcr <= 30000
    union all
    select 'project_limit', b.id, '', 22, '{}'::jsonb from base b
     where b.plan = 'free'
       and (select count(*) from public.studies s where s.owner_id = b.id and s.team_id is null and s.deleted_at is null) >= (select max_projects from public.plans where plan_key = 'free')
    union all
    select 'free_credits_used', b.id, '', 21, '{}'::jsonb
      from base b join intro i on i.user_id = b.id
     where b.plan = 'free' and i.allow_mcr > 0 and i.left_mcr <= 0 and b.lots_mcr = 0
    union all
    select 'teams', b.id, '', 23, jsonb_build_object('project_title', t.title, 'project_id', t.id, 'member_count', t.n)
      from base b
      join lateral (select s.id, s.title, count(m.*) as n from public.studies s join public.project_memberships m on m.study_id = s.id
                     where s.owner_id = b.id and m.user_id <> b.id and s.deleted_at is null
                     group by s.id, s.title having count(m.*) >= 2 order by count(m.*) desc limit 1) t on true
     where b.plan = 'free' and not exists (select 1 from public.team_memberships tm where tm.user_id = b.id)
    union all
    select 'pro_value', b.id, '', 24, jsonb_build_object('project_title', ls.title, 'project_id', ls.id)
      from base b join latest_study ls on ls.owner_id = b.id
     where b.plan = 'free' and b.created_at <= now() - interval '14 days' and b.created_at > now() - interval '28 days'
       and (select count(distinct (e.created_at at time zone 'UTC')::date) from public.product_events e
             where e.user_id = b.id and e.authenticated and e.created_at > now() - interval '30 days') >= 3
    -- Getting started.
    union all
    select 'first_project', b.id, '', 30, '{}'::jsonb from base b
     where b.role = 'student' and b.created_at <= now() - interval '2 days' and b.created_at > now() - interval '5 days'
       and not exists (select 1 from public.studies s where s.owner_id = b.id)
       and not exists (select 1 from public.project_memberships m where m.user_id = b.id)
    union all
    select 'three_things', b.id, '', 31, jsonb_build_object('project_title', ls.title, 'project_id', ls.id)
      from base b join latest_study ls on ls.owner_id = b.id
     where b.created_at <= now() - interval '7 days' and b.created_at > now() - interval '10 days'
    union all
    select 'come_back', b.id, 'w' || floor(extract(epoch from now()) / (90 * 86400))::bigint, 40,
           coalesce((select jsonb_build_object('project_title', ls.title, 'project_id', ls.id) from latest_study ls where ls.owner_id = b.id), '{}'::jsonb)
      from base b
     where b.last_sign_in_at < now() - interval '30 days' and b.created_at < now() - interval '30 days'
       and not exists (select 1 from public.lifecycle_sends x where x.user_id = b.id and x.key = 'come_back' and x.created_at > now() - interval '90 days')
       and (select count(*) from public.lifecycle_sends x where x.user_id = b.id and x.key = 'come_back') < 2
  ),
  ok as (
    select c.*, b.email, b.name, b.created_at as user_created
      from cand c join base b on b.id = c.user_id join public.lifecycle_templates t on t.key = c.key and t.enabled
     where (t.kind = 'service' or b.news_ok)
       and (c.key = 'credits_bought' or not b.emailed_today)
       and not exists (select 1 from public.lifecycle_sends x where x.key = c.key and x.user_id = c.user_id and x.period = c.period)
       -- Invitations to subscribe: never to someone in a paid team, at most one every 14 days, five in all.
       and (c.key <> all (v_upgrade) or (not b.paid_team
            and not exists (select 1 from public.lifecycle_sends x where x.user_id = c.user_id and x.key = any (v_upgrade) and x.created_at > now() - interval '14 days')
            and (select count(*) from public.lifecycle_sends x where x.user_id = c.user_id and x.key = any (v_upgrade)) < 5))
  ),
  pick as (
    select * from (select distinct on (user_id) * from ok order by user_id, prio, key) one
     order by prio, user_created limit v_room
  ),
  ins as (
    insert into public.lifecycle_sends (key, user_id, period, email, name, vars)
    select key, user_id, period, email, name, vars from pick
    on conflict do nothing
    returning id, key, email, name, vars, token
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', ins.id, 'key', ins.key, 'email', ins.email, 'name', ins.name, 'vars', ins.vars, 'token', ins.token,
                                               'kind', t.kind, 'subject', t.subject, 'body', t.body)), '[]'::jsonb)
    into v_rows
    from ins join public.lifecycle_templates t on t.key = ins.key;

  return jsonb_build_object('sends', v_rows, 'globals', public.lifecycle_globals());
end $$;
