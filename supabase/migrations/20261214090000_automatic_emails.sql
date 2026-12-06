-- Automatic emails: messages ToProt sends by itself when something happens to an account (a welcome after sign-up, a note when AI
-- credits run low, a reminder before purchased credits expire, an invitation to subscribe when a free user hits a limit).
--
-- * lifecycle_templates holds one row per email: its wording (editable in the admin console), its kind and whether it is switched on.
--   Every email starts switched OFF; an administrator reads it, sends a test and switches it on.
-- * lifecycle_sends records every email handed out, one row per person per email (per period for the ones that may repeat), so
--   nobody gets the same email twice. Each row carries the person's own unsubscribe token for product news.
-- * lifecycle_claim decides who gets what, now: it runs the rules below for every switched-on email, keeps at most one automatic
--   email per person per day, sends service emails before news, respects the person's product news choice, and hands out no more
--   than the shared Resend allowance and lifecycle_daily_max allow. lifecycle_finish records the provider's answer.
-- Nothing is queued for later: each run looks at the accounts as they are at that moment, so a reminder never goes out after the
-- person already did the thing it reminds them of.

insert into public.billing_settings (key, value_num, description) values
  ('lifecycle_daily_max', 40, 'Most automatic emails sent per day, leaving the rest of the daily email allowance for support replies, invitations and group email.')
on conflict (key) do nothing;

-- 1. Tables ---------------------------------------------------------------------------------------------------------------------

create table public.lifecycle_templates (
  key text primary key check (key ~ '^[a-z][a-z_]{2,40}$'),
  name text not null,
  trigger_text text not null,
  kind text not null check (kind in ('news', 'service')),
  grp text not null check (grp in ('start', 'billing', 'upgrade')),
  sort int not null default 0,
  subject text not null check (length(subject) between 1 and 200),
  body text not null check (length(body) between 1 and 20000),
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create index lifecycle_templates_updated_by_idx on public.lifecycle_templates (updated_by);

create table public.lifecycle_sends (
  id uuid primary key default gen_random_uuid(),
  key text not null references public.lifecycle_templates (key) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- '' for once-only emails; otherwise what makes a repeat a different email (a billing period, a credit pack, a 90-day window).
  period text not null default '',
  email text not null check (email = lower(email)),
  name text,
  vars jsonb not null default '{}'::jsonb,
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  provider_id text,
  error text,
  unsubscribed_at timestamptz,
  constraint lifecycle_sends_once unique (key, user_id, period)
);
create index lifecycle_sends_user_idx on public.lifecycle_sends (user_id, created_at desc);
create index lifecycle_sends_key_idx on public.lifecycle_sends (key, created_at desc);
create index lifecycle_sends_sending_idx on public.lifecycle_sends (created_at) where status = 'sending';

alter table public.lifecycle_templates enable row level security;
alter table public.lifecycle_sends enable row level security;
revoke all on table public.lifecycle_templates from public, anon, authenticated;
revoke all on table public.lifecycle_sends from public, anon, authenticated;

-- Automatic emails share the Resend quota with the other email.
alter table public.collab_usage drop constraint collab_usage_metric_check;
alter table public.collab_usage add constraint collab_usage_metric_check
  check (metric in ('emails_sent', 'emails_failed', 'emails_throttled', 'messages_sent', 'realtime_joins', 'invitation_emails', 'support_emails', 'broadcast_emails', 'lifecycle_emails'));

create or replace function public.collab_email_quota() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_day bigint; v_month bigint; v_dl numeric := public.billing_setting_num('collab_resend_daily_limit'); v_ml numeric := public.billing_setting_num('collab_resend_monthly_limit');
begin
  select coalesce(sum(count), 0) into v_day from public.collab_usage
   where metric in ('emails_sent', 'invitation_emails', 'support_emails', 'broadcast_emails', 'lifecycle_emails') and day = (now() at time zone 'UTC')::date;
  select coalesce(sum(count), 0) into v_month from public.collab_usage
   where metric in ('emails_sent', 'invitation_emails', 'support_emails', 'broadcast_emails', 'lifecycle_emails') and day >= date_trunc('month', now() at time zone 'UTC')::date;
  return jsonb_build_object('day_used', v_day, 'day_limit', v_dl, 'month_used', v_month, 'month_limit', v_ml, 'blocked', v_day >= v_dl or v_month >= v_ml,
    'realtime_joins_today', (select coalesce(sum(count), 0) from public.collab_usage where metric = 'realtime_joins' and day = (now() at time zone 'UTC')::date));
end $$;

-- 2. The emails (wording from docs/AUTOMATIC_EMAILS.md; all switched off) -------------------------------------------------------

insert into public.lifecycle_templates (key, name, trigger_text, kind, grp, sort, subject, body) values
('welcome', 'Welcome', 'Right after someone finishes onboarding as a student or researcher (accounts created in the last 3 days).', 'service', 'start', 10,
 'Welcome to ToProt, {first_name}',
$t$Hi {first_name},

Welcome to ToProt. Your free account is ready, with room for {free_projects} projects and {intro_credits} AI credits to try the research assistant.

The best first step is to start a protocol. You enter your study once (title, objectives, population, variables), and ToProt builds the rest from it: the data dictionary, data collection form, analysis templates, table shells and the methods section.

Start a protocol: {site}/dashboard

You can also use these straight away:
- Literature: search OpenAlex, PubMed and Crossref, and keep what you find in your library.
- Research tools: sample size and statistics calculators that show their formulas and assumptions.
- Data Studio: upload a dataset and get descriptive statistics, common tests and a Table 1.

If you get stuck, reply to this email. It comes straight to us.

ToProt.org$t$),

('welcome_supervisor', 'Welcome (supervisors)', 'Right after someone finishes onboarding as a supervisor (accounts created in the last 3 days). Sent instead of Welcome.', 'service', 'start', 11,
 'Welcome to ToProt, {first_name}',
$t$Hi {first_name},

Welcome to ToProt. Your supervisor workspace is ready.

When a student invites you to their project, you can read their protocol section by section, comment on each section, set tasks with due dates and record your decision. You'll be notified when a student invites you or asks for a review.

Open your workspace: {site}/supervisor

If you have a question, reply to this email. It comes straight to us.

ToProt.org$t$),

('first_project', 'Start your first project', '2 to 5 days after sign-up, for students and researchers who have not created or joined a project yet.', 'news', 'start', 20,
 'Ready to start your first protocol?',
$t$Hi {first_name},

You joined ToProt a couple of days ago but haven't started a project yet. Here's the quickest way in:

1. Open your dashboard and choose New project.
2. Give it a working title. You can change it later.
3. Fill in the objectives. Each section has prompts, and ToProt checks your methods as you go.

Start now: {site}/dashboard

Not sure what a finished protocol looks like? Have a look at the sample study first: {site}/examples

ToProt.org$t$),

('three_things', 'Three things to try', '7 to 10 days after sign-up, for people who have a project.', 'news', 'start', 30,
 'Three things to try in {project_title}',
$t$Hi {first_name},

Now that your project is set up, these are the three things that save the most time:

- Add your references. Search the literature from inside your project, save papers to your library, and cite them as you write.
- Check your sample size. Each calculator shows its formula, assumptions and references, so the justification is ready for your protocol.
- Work through a reporting checklist. CONSORT 2025, STROBE and PRISMA are built in.

Open your project: {project_link}

ToProt.org$t$),

('come_back', 'Come back', '30 days without signing in. At most once every 90 days, and twice in all.', 'news', 'start', 40,
 'Your ToProt work is where you left it',
$t$Hi {first_name},

It's been a while since you last opened ToProt.

{project_title} is saved exactly where you left it: {project_link}

If ToProt wasn't what you needed, we'd really like to know why. Just reply; every reply is read.

ToProt.org$t$),

('paid_welcome', 'Welcome to a paid plan', 'The first successful payment for Pro, Advanced or Teams (in the last 3 days). Not renewals or credit packs.', 'service', 'billing', 50,
 'Welcome to {plan_name}',
$t$Hi {first_name},

Thank you for subscribing to {plan_name}. Your plan is active now.

What's included:
{plan_bullets}

Your receipt comes separately from our payment provider.

You can see your credits, change your plan or cancel at any time on your billing page: {site}/billing

Thank you for supporting ToProt.

ToProt.org$t$),

('paid_credits_low', 'AI credits running low (paid plans)', 'A paid plan has 10% or less of this period''s credits left (purchased credits included), and the next top-up is more than 3 days away. Once per period.', 'service', 'billing', 60,
 'Your AI credits are running low',
$t$Hi {first_name},

You have {credits_left} AI credits left this billing period. Your plan adds {monthly_credits} more on {renewal_date}.

If you need more before then, you can buy a credit pack. Purchased credits last up to {pack_months} months and are used after your plan's credits.

Buy credits: {site}/billing

ToProt.org$t$),

('credits_expiring', 'Purchased credits about to expire', 'Within 14 days of a purchased credit pack expiring with credits still unused. Once per pack.', 'service', 'billing', 70,
 '{credits} AI credits expire on {expiry_date}',
$t$Hi {first_name},

{credits} of the AI credits you bought expire on {expiry_date}. After that date they can't be used or refunded.

Use them in the research assistant: {site}/assistant

ToProt.org$t$),

('plan_cancelled', 'Plan cancelled', 'A personal paid plan is set not to renew, more than a day before its paid period ends.', 'service', 'billing', 80,
 'Your {plan_name} plan won''t renew',
$t$Hi {first_name},

Your {plan_name} plan has been cancelled and won't renew. You keep everything it includes until {end_date}.

After that, your account moves to the free plan. Your projects, references and data stay in your account. The free plan allows {free_projects} projects, so if you have more you won't be able to start new ones, but you can still open the ones you have.
{purchased_credits_line}

You can subscribe again whenever you like: {site}/billing

If something about ToProt didn't work for you, please reply and tell us. It helps us more than anything.

ToProt.org$t$),

('plan_ended', 'Plan ended', 'Within 3 days after a personal paid plan that was not renewed ends.', 'service', 'billing', 90,
 'Your account is now on the free plan',
$t$Hi {first_name},

Your {plan_name} plan ended on {end_date}, and your account is now on the free plan.

Your projects, references and data are still in your account.
{purchased_credits_line}

If you'd like your plan back, you can subscribe again at any time: {site}/billing

ToProt.org$t$),

('free_credits_low', 'Free AI credits almost used', 'A free user has 30 or fewer of their introductory AI credits left. Once.', 'news', 'upgrade', 100,
 'You''ve used most of your free AI credits',
$t$Hi {first_name},

You have {credits_left} of your {intro_credits} free AI credits left. They don't renew on the free plan.

Everything that doesn't use AI stays free: protocols, references and citation formatting, literature search, the calculators and the Data Studio essentials.

If you'd like more help from the assistant, Pro adds {pro_credits} AI credits every billing period, plus PDF questions and paper comparison.

See the plans: {site}/pricing

ToProt.org$t$),

('project_limit', 'Project limit reached', 'A free user has as many projects as the free plan allows. Once.', 'news', 'upgrade', 110,
 'You''ve used all {free_projects} free projects',
$t$Hi {first_name},

You now have {free_projects} projects, which is the most the free plan allows.

To start another one, you can either delete a project you no longer need, or move to Pro. Pro allows up to {pro_projects} projects and adds {pro_credits} AI credits every billing period, from {pro_price} a month.

Compare the plans: {site}/pricing

ToProt.org$t$),

('free_credits_used', 'Free AI credits used up', 'A free user''s introductory credits have run out and they have no purchased credits. Once.', 'news', 'upgrade', 120,
 'Your free AI credits are used up',
$t$Hi {first_name},

You've used all {intro_credits} of your free AI credits, so the research assistant can't take new requests on the free plan.

Your protocols, references, literature search, calculators and Data Studio essentials keep working as before. None of them use credits.

Pro gives you {pro_credits} AI credits every billing period, from {pro_price} a month, and adds:
- the full research assistant, working from your own protocol and references
- questions answered from your PDFs, and papers compared side by side
- more Data Studio methods: regression, diagnostic accuracy and ROC curves, reliability, Bland-Altman agreement and bootstrapping

Move to Pro: {site}/billing

ToProt.org$t$),

('pro_value', 'What Pro adds to your project', '14 to 28 days after sign-up, for free users with a project who used ToProt on at least 3 different days in the last 30. Once.', 'news', 'upgrade', 130,
 'What Pro would add to {project_title}',
$t$Hi {first_name},

You've been working on {project_title} for a couple of weeks now. Here's what Pro would add to the same project:

- The full research assistant, working from your protocol and references, with {pro_credits} AI credits every billing period.
- Questions answered from your PDFs, and papers compared side by side.
- More Data Studio: regression, diagnostic accuracy and ROC curves, reliability, Bland-Altman agreement and bootstrapping, with SVG, PNG and Python exports.
- Room for up to {pro_projects} projects.

Pro is {pro_price} a month. Your project stays exactly as it is, and you can cancel at any time.

If your analysis needs survival analysis, Cox regression or PCA, Advanced includes every Data Studio method.

See the plans: {site}/pricing

ToProt.org$t$),

('teams', 'Working together: Teams', 'A free user who is not in a team has 2 or more other people in one of their projects (the most the free plan allows). Once.', 'news', 'upgrade', 140,
 'Working on {project_title} together?',
$t$Hi {first_name},

{member_count} other people are already part of {project_title}. On the free plan they can review and comment, but not edit.

ToProt Teams gives a research group one shared workspace where everyone can edit: shared projects, references and documents, a team chat, and a shared pool of {team_credits} AI credits each month that you can set limits on.

Teams is {team_price} a month with 3 paid seats included, and {seat_price} a month for each extra seat. Supervisors and other guest reviewers join on a free guest seat.

Set up a team: {site}/teams

ToProt.org$t$);

-- The file may have been saved with Windows line endings; the emails use plain newlines.
update public.lifecycle_templates set body = replace(body, E'\r', ''), subject = replace(subject, E'\r', '');

-- 3. Who gets what, now ---------------------------------------------------------------------------------------------------------

-- Numbers from the plans and prices tables, used in the emails ({free_projects}, {pro_price} and so on).
create or replace function public.lifecycle_globals() returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'free_projects', (select max_projects from public.plans where plan_key = 'free'),
    'intro_credits', (select intro_credits from public.plans where plan_key = 'free'),
    'pro_projects', (select max_projects from public.plans where plan_key = 'pro'),
    'pro_credits', (select monthly_credits from public.plans where plan_key = 'pro'),
    'team_credits', (select monthly_credits from public.plans where plan_key = 'team'),
    'pro_price', (select amount from public.billing_prices where kind = 'plan' and product_key = 'pro' and currency = 'USD' and active),
    'team_price', (select amount from public.billing_prices where kind = 'plan' and product_key = 'team' and currency = 'USD' and active),
    'seat_price', (select amount from public.billing_prices where kind = 'plan' and product_key = 'team_seat' and currency = 'USD' and active),
    'pack_months', coalesce((select round(max(expiry_days) / 30.0)::int from public.credit_packs where active), 12))
$$;

-- Hands out the automatic emails due now (all people, or only p_user), marks them 'sending' and returns what the server needs to
-- send them. Every rule about who gets what is here.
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
             where l.user_id = u.id and l.expired_at is null and l.expires_at > now() and l.credits_mcr - l.used_mcr > 0) as lots_until
      from auth.users u join public.profiles pr on pr.id = u.id
     where (p_user is null or u.id = p_user)
       and u.email ~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$'
       and u.email_confirmed_at is not null
       and not exists (select 1 from public.account_suspensions s where s.user_id = u.id)
       -- Nobody gets two automatic emails within a day.
       and not exists (select 1 from public.lifecycle_sends ls where ls.user_id = u.id and ls.created_at > now() - interval '20 hours')
  ),
  latest_study as (
    select distinct on (s.owner_id) s.owner_id, s.id, s.title from public.studies s join base b on b.id = s.owner_id
     order by s.owner_id, s.last_activity_at desc, s.created_at desc
  ),
  intro as (
    select p.user_id, sum(p.allowance_mcr) as allow_mcr, sum(p.allowance_mcr - p.used_mcr - p.reserved_mcr) as left_mcr
      from public.ai_credit_periods p join base b on b.id = p.user_id where p.kind = 'intro' group by p.user_id
  ),
  cand as (
    -- Welcome
    select 'welcome' as key, b.id as user_id, '' as period, 10 as prio, '{}'::jsonb as vars from base b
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
       and (select count(*) from public.studies s where s.owner_id = b.id and s.team_id is null) >= (select max_projects from public.plans where plan_key = 'free')
    union all
    select 'free_credits_used', b.id, '', 21, '{}'::jsonb
      from base b join intro i on i.user_id = b.id
     where b.plan = 'free' and i.allow_mcr > 0 and i.left_mcr <= 0 and b.lots_mcr = 0
    union all
    select 'teams', b.id, '', 23, jsonb_build_object('project_title', t.title, 'project_id', t.id, 'member_count', t.n)
      from base b
      join lateral (select s.id, s.title, count(m.*) as n from public.studies s join public.project_memberships m on m.study_id = s.id
                     where s.owner_id = b.id and m.user_id <> b.id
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

-- Records what the provider said: [{id, status: sent|failed|retry, provider_id, error}]. 'retry' (provider busy, quota reached)
-- forgets the claim, so the email is considered again on the next run if it is still due.
create or replace function public.lifecycle_finish(p_results jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare e jsonb; v_id uuid; v_sent int := 0; v_failed int := 0; v_retry int := 0;
begin
  if jsonb_typeof(p_results) <> 'array' then raise exception 'invalid_value' using errcode = '22023'; end if;
  for e in select x from jsonb_array_elements(p_results) x loop
    v_id := (e ->> 'id')::uuid;
    if e ->> 'status' = 'sent' then
      update public.lifecycle_sends set status = 'sent', sent_at = now(), provider_id = left(e ->> 'provider_id', 200), error = null where id = v_id and status = 'sending';
      if found then v_sent := v_sent + 1; end if;
    elsif e ->> 'status' = 'failed' then
      update public.lifecycle_sends set status = 'failed', error = left(coalesce(e ->> 'error', 'Not accepted'), 300) where id = v_id and status = 'sending';
      if found then v_failed := v_failed + 1; end if;
    elsif e ->> 'status' = 'retry' then
      delete from public.lifecycle_sends where id = v_id and status = 'sending';
      if found then v_retry := v_retry + 1; end if;
    else
      raise exception 'invalid_value' using errcode = '22023';
    end if;
  end loop;
  if v_sent > 0 then perform public.collab_usage_bump('lifecycle_emails', v_sent); end if;
  return jsonb_build_object('sent', v_sent, 'failed', v_failed, 'retry', v_retry);
end $$;

-- 4. Administrators ---------------------------------------------------------------------------------------------------------------

create or replace function public.admin_lifecycle_list(p_actor uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return jsonb_build_object(
    'quota', public.collab_email_quota(),
    'daily_max', public.billing_setting_num('lifecycle_daily_max'),
    'sent_today', (select count(*) from public.lifecycle_sends where status = 'sent' and sent_at >= (now() at time zone 'UTC')::date at time zone 'UTC'),
    'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.sort) from (
      select t.key, t.name, t.trigger_text, t.kind, t.grp, t.sort, t.subject, t.enabled, t.updated_at,
             (select count(*) from public.lifecycle_sends s where s.key = t.key and s.status = 'sent' and s.sent_at > now() - interval '30 days') as sent_30d,
             (select count(*) from public.lifecycle_sends s where s.key = t.key and s.status = 'failed' and s.created_at > now() - interval '30 days') as failed_30d,
             (select count(*) from public.lifecycle_sends s where s.key = t.key and s.unsubscribed_at is not null) as unsubscribed,
             (select max(s.sent_at) from public.lifecycle_sends s where s.key = t.key and s.status = 'sent') as last_sent_at
        from public.lifecycle_templates t) r), '[]'::jsonb));
end $$;

create or replace function public.admin_lifecycle(p_actor uuid, p_key text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare t public.lifecycle_templates%rowtype;
begin
  perform public.admin_assert(p_actor);
  select * into t from public.lifecycle_templates where key = p_key;
  if not found then return null; end if;
  return jsonb_build_object(
    'template', jsonb_build_object('key', t.key, 'name', t.name, 'trigger_text', t.trigger_text, 'kind', t.kind, 'grp', t.grp, 'subject', t.subject,
                                   'body', t.body, 'enabled', t.enabled, 'updated_at', t.updated_at,
                                   'updated_by_email', (select email from auth.users where id = t.updated_by)),
    'globals', public.lifecycle_globals(),
    'sends', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from (
      select s.user_id, s.email, s.name, s.status, s.created_at, s.sent_at, s.error, s.unsubscribed_at
        from public.lifecycle_sends s where s.key = t.key order by s.created_at desc limit 100) r), '[]'::jsonb));
end $$;

create or replace function public.admin_lifecycle_save(p_actor uuid, p_key text, p_subject text, p_body text, p_ip text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_subject text := btrim(coalesce(p_subject, '')); v_body text := btrim(replace(coalesce(p_body, ''), E'\r', ''), E' \t\n'); v_old public.lifecycle_templates%rowtype;
begin
  perform public.admin_assert(p_actor, true);
  if length(v_subject) < 1 or length(v_subject) > 200 then raise exception 'invalid_subject' using errcode = '22023'; end if;
  if length(v_body) < 1 or length(v_body) > 20000 then raise exception 'invalid_body' using errcode = '22023'; end if;
  select * into v_old from public.lifecycle_templates where key = p_key for update;
  if not found then raise exception 'unknown_email' using errcode = 'P0002'; end if;
  if v_old.subject = v_subject and v_old.body = v_body then return; end if;
  update public.lifecycle_templates set subject = v_subject, body = v_body, updated_at = now(), updated_by = p_actor where key = p_key;
  perform public.admin_audit_write(p_actor, 'lifecycle.edit', 'lifecycle_email', p_key, null,
    jsonb_build_object('old_subject', left(v_old.subject, 120), 'subject', left(v_subject, 120), 'body_changed', v_old.body <> v_body), p_ip);
end $$;

create or replace function public.admin_lifecycle_switch(p_actor uuid, p_key text, p_enabled boolean, p_ip text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor, true);
  if p_enabled is null then raise exception 'invalid_value' using errcode = '22023'; end if;
  update public.lifecycle_templates set enabled = p_enabled, updated_at = now(), updated_by = p_actor where key = p_key and enabled is distinct from p_enabled;
  if not found then
    if not exists (select 1 from public.lifecycle_templates where key = p_key) then raise exception 'unknown_email' using errcode = 'P0002'; end if;
    return;
  end if;
  perform public.admin_audit_write(p_actor, case when p_enabled then 'lifecycle.on' else 'lifecycle.off' end, 'lifecycle_email', p_key, null, '{}'::jsonb, p_ip);
end $$;

-- A test copy to the administrator themself, with made-up numbers. admin_lifecycle_test_done records an accepted send.
create or replace function public.admin_lifecycle_test(p_actor uuid, p_key text, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare t public.lifecycle_templates%rowtype; v_email text; v_name text;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'lifecycle.test', public.billing_setting_num('broadcast_tests_per_hour')::int);
  if (public.collab_email_quota() ->> 'blocked')::boolean then raise exception 'email_quota_reached' using errcode = 'P0001'; end if;
  select * into t from public.lifecycle_templates where key = p_key;
  if not found then raise exception 'unknown_email' using errcode = 'P0002'; end if;
  select lower(u.email), nullif(btrim(pr.full_name), '') into v_email, v_name from auth.users u left join public.profiles pr on pr.id = u.id where u.id = p_actor;
  if v_email is null then raise exception 'invalid_recipient' using errcode = '22023'; end if;
  perform public.admin_audit_write(p_actor, 'lifecycle.test', 'lifecycle_email', p_key, null, jsonb_build_object('to', v_email), p_ip);
  return jsonb_build_object('to', v_email, 'name', v_name, 'subject', t.subject, 'body', t.body, 'kind', t.kind, 'globals', public.lifecycle_globals());
end $$;

create or replace function public.admin_lifecycle_test_done(p_actor uuid, p_accepted boolean)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor, true);
  if p_accepted then perform public.collab_usage_bump('lifecycle_emails', 1); end if;
end $$;

-- 5. Unsubscribing works for automatic product news too ------------------------------------------------------------------------

create or replace function public.email_unsubscribe_info(p_token text)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('email', r.email,
                            'unsubscribed', coalesce((select not np.news_email from public.notification_preferences np where np.user_id = r.user_id), false))
    from (select user_id, email from public.broadcast_recipients where token = p_token
          union all
          select user_id, email from public.lifecycle_sends where token = p_token) r
   where p_token ~ '^[0-9a-f]{64}$'
   limit 1
$$;

create or replace function public.email_unsubscribe(p_token text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_user uuid; v_email text;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then return null; end if;
  select user_id, email into v_user, v_email from (
    select user_id, email from public.broadcast_recipients where token = p_token
    union all
    select user_id, email from public.lifecycle_sends where token = p_token) r limit 1;
  if v_email is null then return null; end if;
  if v_user is not null and exists (select 1 from public.profiles where id = v_user) then
    insert into public.notification_preferences (user_id) values (v_user) on conflict do nothing;
    update public.notification_preferences set news_email = false, updated_at = now() where user_id = v_user;
  end if;
  update public.broadcast_recipients set unsubscribed_at = coalesce(unsubscribed_at, now()) where token = p_token;
  update public.lifecycle_sends set unsubscribed_at = coalesce(unsubscribed_at, now()) where token = p_token;
  return jsonb_build_object('email', v_email, 'unsubscribed', true);
end $$;


-- 6. The daily automatic email limit can be changed in Settings (same function as before, one more key) ---------------------------

create or replace function public.admin_set_setting(p_actor uuid, p_scope text, p_key text, p_value numeric, p_reason text, p_ip text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_old numeric; v_ok boolean;
begin
  perform public.admin_assert(p_actor, true);
  if p_reason is null or length(trim(p_reason)) < 10 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if p_value is null or p_value < 0 then raise exception 'invalid_value' using errcode = 'P0001'; end if;
  perform public.admin_rate_check(p_actor, 'setting.', 20);
  if p_scope = 'ai' then
    v_ok := p_key in ('platform_daily_budget_micro_usd', 'platform_monthly_budget_micro_usd', 'max_concurrent_ops_per_user', 'max_ops_per_minute_per_user');
    if not v_ok then raise exception 'setting_not_editable' using errcode = 'P0001'; end if;
    if p_key like 'platform_%' and p_value > 100000000000 then raise exception 'invalid_value' using errcode = 'P0001'; end if;
    select value_num into v_old from public.ai_settings where key = p_key;
    update public.ai_settings set value_num = p_value::bigint, updated_at = now() where key = p_key;
  elsif p_scope = 'billing' then
    v_ok := p_key in ('payment_fee_pct', 'payment_fee_fixed_usd', 'monthly_infrastructure_cost_usd', 'storage_budget_bytes', 'admin_grant_max_credits', 'admin_grant_daily_max_credits', 'admin_sensitive_ops_per_hour',
                     'collab_resend_daily_limit', 'collab_resend_monthly_limit', 'broadcast_max_recipients', 'lifecycle_daily_max');
    if not v_ok then raise exception 'setting_not_editable' using errcode = 'P0001'; end if;
    if p_key = 'payment_fee_pct' and p_value > 30 then raise exception 'invalid_value' using errcode = 'P0001'; end if;
    if p_key in ('collab_resend_daily_limit', 'collab_resend_monthly_limit', 'broadcast_max_recipients') and (p_value < 1 or p_value > 10000000) then raise exception 'invalid_value' using errcode = 'P0001'; end if;
    if p_key = 'lifecycle_daily_max' and p_value > 10000000 then raise exception 'invalid_value' using errcode = 'P0001'; end if;
    select value_num into v_old from public.billing_settings where key = p_key;
    insert into public.billing_settings (key, value_num, description) values (p_key, p_value,
      case p_key when 'monthly_infrastructure_cost_usd' then 'Monthly hosting and infrastructure cost in USD, entered by the owner. Used only for contribution estimates.'
                 when 'storage_budget_bytes' then 'Storage budget in bytes, entered by the owner. Used only for the storage alert.' else p_key end)
    on conflict (key) do update set value_num = excluded.value_num, updated_at = now();
  else
    raise exception 'setting_not_editable' using errcode = 'P0001';
  end if;
  perform public.admin_audit_write(p_actor, 'setting.change', 'setting', p_scope || '.' || p_key, trim(p_reason), jsonb_build_object('old', v_old, 'new', p_value), p_ip);
  return jsonb_build_object('ok', true);
end $$;

-- 7. Privileges -----------------------------------------------------------------------------------------------------------------
-- Nothing here is callable by the browser roles. Every function runs only with the server's service role key.

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public'
              and (p.proname like 'lifecycle\_%' or p.proname like 'admin\_lifecycle%' or p.proname like 'email\_unsubscribe%'
                   or p.proname = 'collab_email_quota')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
