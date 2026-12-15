-- Deleting a project, by its owner, in one of two ways:
--
--   Move to Trash: the project closes at once for everyone (its owner included) and can be restored from Trash for 30 days.
--                  After that the daily housekeeping job deletes it for good.
--   Delete permanently: the owner types the project's title; the project closes at once and is deleted straight away.
--
-- Both set deleted_at. purge_after says when the project may be purged: 30 days later for Trash, now for a permanent delete. Purging is
-- done by the server (it has to remove the project's files through the Storage API first), so a purge that fails part way is simply
-- tried again by the next daily run; until then the project stays closed. A project in Trash does not count towards the plan's project
-- limit; restoring it is refused while the owner is at the limit.
--
-- Other people on the project get a notification. Pending invitations are withdrawn, so nobody can join a deleted project.

-- 1. Columns ------------------------------------------------------------------------------------------------------------------------------

alter table public.studies
  add column deleted_at timestamptz,
  add column deleted_by uuid references public.profiles (id) on delete set null,
  add column purge_after timestamptz,
  add constraint studies_trash_consistent check ((deleted_at is null) = (purge_after is null));
create index studies_trash_idx on public.studies (owner_id, deleted_at desc) where deleted_at is not null;
create index studies_purge_idx on public.studies (purge_after) where purge_after is not null;
create index studies_deleted_by_idx on public.studies (deleted_by) where deleted_by is not null;

-- 2. A project in Trash is closed: no role for anyone, so every policy and server check built on study_role refuses it ------------------
create or replace function public.study_role(p_study uuid, p_user uuid default auth.uid())
returns text language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_owner uuid; v_deleted timestamptz; v_role text;
begin
  if p_user is null then return null; end if;
  -- Browser callers may only ask about themselves (so the function cannot be used to probe other people's access).
  if p_user is distinct from auth.uid() and current_setting('role', true) in ('anon', 'authenticated') then return null; end if;
  select owner_id, deleted_at into v_owner, v_deleted from public.studies where id = p_study;
  if v_owner is null or v_deleted is not null then return null; end if; -- a project in Trash is closed to everyone, its owner included
  if v_owner = p_user then return 'owner'; end if;
  select role into v_role from public.project_memberships where study_id = p_study and user_id = p_user;
  if v_role is null then return null; end if;
  if public.collab_role_limit(public.collab_project_plan(p_study), v_role) <= 0 then return null; end if; -- dormant under the owner's plan
  return v_role;
end $$;

-- The owner's own policy also hides a project in Trash, and stops the browser putting one there or taking one out (that is done only
-- through the functions below).
drop policy if exists "studies_owner_all" on public.studies;
create policy "studies_owner_all" on public.studies for all
  using (owner_id = auth.uid() and deleted_at is null)
  with check (owner_id = auth.uid() and deleted_at is null);

-- 3. Projects in Trash do not count towards project limits, and do not appear in lists ---------------------------------------------------
create or replace function public.studies_enforce_plan_limit()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_max int; v_plan text;
begin
  if new.team_id is not null then return new; end if;
  v_plan := public.billing_user_plan(new.owner_id);
  select max_projects into v_max from public.plans where plan_key = v_plan;
  if v_max is not null and (select count(*) from public.studies where owner_id = new.owner_id and team_id is null and deleted_at is null) >= v_max then
    raise exception 'plan_project_limit' using errcode = 'P0001', detail = v_max::text, hint = v_plan;
  end if;
  return new;
end $$;

create or replace function public.studies_team_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_max int;
begin
  if tg_op = 'UPDATE' then
    if new.team_id is distinct from old.team_id and auth.uid() is not null then raise exception 'team_id_immutable' using errcode = '42501'; end if;
    return new;
  end if;
  if new.team_id is null then return new; end if;
  if auth.uid() is not null and (new.owner_id <> auth.uid() or not public.team_is_paid_member(new.team_id, auth.uid())) then raise exception 'not_team_member' using errcode = '42501'; end if;
  if not exists (select 1 from public.team_memberships where team_id = new.team_id and user_id = new.owner_id and seat_type = 'paid') then raise exception 'not_team_member' using errcode = '42501'; end if;
  v_max := (public.team_entitlements(new.team_id) ->> 'max_projects')::int;
  if (select count(*) from public.studies where team_id = new.team_id and deleted_at is null) >= v_max then raise exception 'team_project_limit' using errcode = 'P0001', detail = v_max::text; end if;
  return new;
end $$;

create or replace function public.collab_shared_with(p_actor uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object('study_id', s.id, 'title', s.title, 'role', m.role, 'title_label', m.title_label,
           'owner_name', o.full_name, 'status', s.status, 'last_activity_at', s.last_activity_at, 'joined_at', m.created_at,
           'active', public.study_role(s.id, p_actor) is not null) order by s.last_activity_at desc), '[]'::jsonb)
    from public.project_memberships m join public.studies s on s.id = m.study_id join public.profiles o on o.id = s.owner_id
   where m.user_id = p_actor and s.deleted_at is null
$$;

create or replace function public.team_list(p_actor uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'role', m.role, 'seat_type', m.seat_type,
      'members', (select count(*) from public.team_memberships x where x.team_id = t.id),
      'projects', (select count(*) from public.studies s where s.team_id = t.id and s.deleted_at is null and (m.seat_type = 'paid' or public.study_role(s.id, p_actor) is not null))) order by t.created_at), '[]'::jsonb)
    from public.team_memberships m join public.teams t on t.id = m.team_id where m.user_id = p_actor and t.archived_at is null
$$;

create or replace function public.team_overview(p_actor uuid, p_team uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_role text := public.team_role_of(p_team, p_actor); v_ent jsonb; v_use jsonb; v_paid_member boolean;
begin
  if v_role is null then raise exception 'forbidden' using errcode = '42501'; end if;
  v_paid_member := v_role in ('owner', 'administrator', 'member');
  v_ent := public.team_entitlements(p_team); v_use := public.team_seat_usage(p_team);
  return jsonb_build_object(
    'team', (select jsonb_build_object('id', t.id, 'name', t.name, 'created_at', t.created_at) from public.teams t where t.id = p_team),
    'your_role', v_role, 'entitlements', v_ent, 'seats', v_use,
    'members', coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'full_name', p.full_name, 'institution', p.institution, 'role', m.role, 'seat_type', m.seat_type, 'joined_at', m.created_at,
        'projects', (select count(*) from public.studies s where s.team_id = p_team and s.owner_id = m.user_id and s.deleted_at is null)) order by (m.role = 'owner') desc, m.created_at)
        from public.team_memberships m join public.profiles p on p.id = m.user_id where m.team_id = p_team and (v_paid_member or m.user_id = p_actor or m.role in ('owner', 'administrator'))), '[]'::jsonb),
    'invitations', case when v_role in ('owner', 'administrator') then coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.role, 'created_at', i.created_at, 'expires_at', i.expires_at,
        'delivery_status', i.delivery_status, 'delivery_error', i.delivery_error, 'expired', i.expires_at <= now()) order by i.created_at desc)
        from public.team_invitations i where i.team_id = p_team and i.status = 'pending'), '[]'::jsonb) else '[]'::jsonb end,
    'stats', jsonb_build_object(
      'projects', (select count(*) from public.studies where team_id = p_team and deleted_at is null and (v_paid_member or public.study_role(id, p_actor) is not null)),
      'active_projects', (select count(*) from public.studies where team_id = p_team and deleted_at is null and status = 'active' and (v_paid_member or public.study_role(id, p_actor) is not null)),
      'documents', (select count(*) from public.team_documents where team_id = p_team and deleted_at is null and status = 'ready' and (v_paid_member or (study_id is not null and public.study_role(study_id, p_actor) is not null))),
      'storage_bytes', (select coalesce(sum(size_bytes), 0) from public.team_documents where team_id = p_team and deleted_at is null),
      'shared_references', (select count(*) from public.team_references where team_id = p_team),
      'submissions', (select count(*) from public.review_submissions rs join public.studies s on s.id = rs.study_id where s.team_id = p_team),
      'approvals', (select count(*) from public.review_approvals a join public.studies s on s.id = a.study_id where s.team_id = p_team)),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'status', s.status, 'owner', o.full_name, 'owner_id', s.owner_id,
        'last_activity_at', s.last_activity_at, 'people', (select count(*) from public.project_memberships pm where pm.study_id = s.id) + 1,
        'your_role', public.study_role(s.id, p_actor)) order by s.last_activity_at desc)
        from public.studies s join public.profiles o on o.id = s.owner_id
       where s.team_id = p_team and s.deleted_at is null and (v_paid_member or public.study_role(s.id, p_actor) is not null)), '[]'::jsonb));
end $$;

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
    select distinct on (s.owner_id) s.owner_id, s.id, s.title from public.studies s join base b on b.id = s.owner_id where s.deleted_at is null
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

-- 4. Server functions (service role only; each takes the acting user and checks it) -------------------------------------------------------

-- Closes a live project: withdraws pending invitations and tells the other people on it. Used by both ways of deleting.
create or replace function public.study_close(p_actor uuid, p_study uuid, p_purge_after timestamptz)
returns text language plpgsql security definer set search_path = public, pg_temp
as $$
declare s public.studies%rowtype; v_who text; r record;
begin
  select * into s from public.studies where id = p_study for update;
  if not found or s.deleted_at is not null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if s.owner_id is distinct from p_actor then raise exception 'not_project_owner' using errcode = '42501'; end if;
  update public.project_invitations set status = 'revoked' where study_id = p_study and status = 'pending';
  select coalesce(nullif(btrim(full_name), ''), 'The owner') into v_who from public.profiles where id = p_actor;
  -- Sent without a project link, so the notice stays even after the project is purged.
  for r in select m.user_id from public.project_memberships m where m.study_id = p_study and m.user_id <> p_actor loop
    perform public.collab_notify(r.user_id, 'project_deleted', null, left('The project ' || s.title || ' was deleted', 200),
      left(coalesce(v_who, 'The owner') || ' deleted this project. You no longer have access to it.', 500), null);
  end loop;
  update public.studies set deleted_at = now(), deleted_by = p_actor, purge_after = p_purge_after where id = p_study;
  perform public.collab_log(p_study, p_actor, case when p_purge_after > now() then 'project_trashed' else 'project_deleted' end);
  return s.title;
end $$;

-- Move to Trash. Restorable until purge_after.
create or replace function public.study_trash(p_actor uuid, p_study uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_title text; v_until timestamptz := now() + interval '30 days';
begin
  v_title := public.study_close(p_actor, p_study, v_until);
  return jsonb_build_object('title', v_title, 'purge_after', v_until);
end $$;

-- Delete permanently: from a live project or from Trash. The title typed must match. The server then purges it.
create or replace function public.study_delete_now(p_actor uuid, p_study uuid, p_confirm_title text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare s public.studies%rowtype;
begin
  select * into s from public.studies where id = p_study for update;
  if not found or (s.deleted_at is not null and s.purge_after <= now()) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if s.owner_id is distinct from p_actor then raise exception 'not_project_owner' using errcode = '42501'; end if;
  if btrim(coalesce(p_confirm_title, '')) is distinct from btrim(s.title) then raise exception 'title_mismatch' using errcode = '22023'; end if;
  if s.deleted_at is null then
    perform public.study_close(p_actor, p_study, now());
  else
    update public.studies set purge_after = now() where id = p_study;
    perform public.collab_log(p_study, p_actor, 'project_deleted');
  end if;
end $$;

-- Restore from Trash, within the project limit that applies to it.
create or replace function public.study_restore(p_actor uuid, p_study uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare s public.studies%rowtype; v_max int; v_plan text;
begin
  select * into s from public.studies where id = p_study for update;
  if not found or s.deleted_at is null or s.purge_after <= now() then raise exception 'not_found' using errcode = 'P0002'; end if;
  if s.owner_id is distinct from p_actor then raise exception 'not_project_owner' using errcode = '42501'; end if;
  if s.team_id is null then
    v_plan := public.billing_user_plan(s.owner_id);
    select max_projects into v_max from public.plans where plan_key = v_plan;
    if v_max is not null and (select count(*) from public.studies where owner_id = s.owner_id and team_id is null and deleted_at is null) >= v_max then
      raise exception 'plan_project_limit' using errcode = 'P0001', detail = v_max::text, hint = v_plan;
    end if;
  else
    v_max := (public.team_entitlements(s.team_id) ->> 'max_projects')::int;
    if (select count(*) from public.studies where team_id = s.team_id and deleted_at is null) >= v_max then
      raise exception 'team_project_limit' using errcode = 'P0001', detail = v_max::text;
    end if;
  end if;
  update public.studies set deleted_at = null, deleted_by = null, purge_after = null where id = p_study;
  perform public.collab_log(p_study, p_actor, 'project_restored');
  return jsonb_build_object('title', s.title);
end $$;

-- The owner's Trash: projects that can still be restored.
create or replace function public.study_trash_list(p_actor uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'deleted_at', s.deleted_at, 'purge_after', s.purge_after,
           'team_name', t.name) order by s.deleted_at desc), '[]'::jsonb)
    from public.studies s left join public.teams t on t.id = s.team_id
   where s.owner_id = p_actor and s.deleted_at is not null and s.purge_after > now()
$$;

-- Projects due to be purged, oldest first.
create or replace function public.study_purge_due(p_limit int default 20)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(x.id order by x.purge_after), '[]'::jsonb)
    from (select id, purge_after from public.studies where purge_after <= now() order by purge_after limit least(greatest(p_limit, 1), 200)) x
$$;

-- Every stored file that belongs to a project due to be purged: generated documents and reports, datasets, uploads waiting to be
-- imported, and manuscript figures. Files in the PDF library and team documents belong to a person or a team, so they stay.
create or replace function public.study_purge_files(p_study uuid)
returns jsonb language sql stable security definer set search_path = public, storage, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object('bucket', o.bucket_id, 'name', o.name) order by o.bucket_id, o.name), '[]'::jsonb)
    from storage.objects o
   where exists (select 1 from public.studies s where s.id = p_study and s.purge_after <= now())
     and ((o.bucket_id in ('protocol-outputs', 'ds-data', 'ds-uploads') and o.name like p_study::text || '/%')
       or (o.bucket_id = 'manuscript-figures' and public.figure_manuscript(o.name) in (select id from public.manuscripts where study_id = p_study)))
$$;

-- Deletes the project's records. The server calls it only after the files are gone. Returns whether a project was deleted.
create or replace function public.study_purge(p_study uuid)
returns boolean language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform 1 from public.studies where id = p_study and purge_after <= now() for update;
  if not found then return false; end if;
  delete from public.studies where id = p_study;
  return true;
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.study_close(uuid, uuid, timestamptz)', 'public.study_trash(uuid, uuid)', 'public.study_delete_now(uuid, uuid, text)',
                           'public.study_restore(uuid, uuid)', 'public.study_trash_list(uuid)', 'public.study_purge_due(int)',
                           'public.study_purge_files(uuid)', 'public.study_purge(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
