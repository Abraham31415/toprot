-- Admin insights (Dec 28 2026): more about how ToProt is used, inside the line already drawn for the admin console. Per person: counts,
-- dates and plan limits only, never titles, text, answers, data or AI chats. Across everyone: totals only. Additive and safe to run twice.
--   1. usage_daily_counts: a daily total per workspace area opened and per plan limit reached, with nobody attached.
--   2. admin_user_limits: where one account stands against its plan's limits (internal).
--   3. admin_user_usage: per-account use of each area, first-time milestones and days active (counts and dates).
--   4. admin_users_page: adds the furthest stage reached, and filters for no project, no credits left and near a plan limit.
--   5. admin_engagement: weekly active people, return after sign-up, where projects stop, area use, AI failures, plan limits.
--   6. analytics_prune also removes daily totals older than the kept period (400 days by default), and error reports after 90 days.

-- 1. Daily totals with nobody attached -------------------------------------------------------------------------------------------------
create table if not exists public.usage_daily_counts (
  day date not null,
  kind text not null check (kind in ('area', 'limit')),
  key text not null check (key ~ '^[a-z_]{1,40}$'),
  n int not null default 0 check (n >= 0),
  primary key (day, kind, key)
);
alter table public.usage_daily_counts enable row level security;
revoke all on table public.usage_daily_counts from public, anon, authenticated;

-- Only the keys the app knows (lib/analytics/areas.ts and lib/analytics/limits.ts); anything else is ignored.
create or replace function public.usage_count_bump(p_kind text, p_key text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not ((p_kind = 'area' and p_key = any (array['dashboard', 'projects', 'protocol', 'references', 'calculators', 'questionnaires',
            'data_collection', 'data_studio', 'systematic_review', 'writing', 'documents', 'execution', 'supervision', 'sharing', 'library',
            'assistant', 'teams', 'account', 'billing']))
       or (p_kind = 'limit' and p_key = any (array['projects', 'team_projects', 'ai_credits', 'pdf_library', 'pdf_file_size', 'open_forms',
            'responses', 'storage', 'datasets', 'collections']))) then
    return;
  end if;
  insert into public.usage_daily_counts (day, kind, key, n) values ((now() at time zone 'UTC')::date, p_kind, p_key, 1)
  on conflict (day, kind, key) do update set n = public.usage_daily_counts.n + 1;
end $$;
revoke all on function public.usage_count_bump(text, text) from public, anon, authenticated;
grant execute on function public.usage_count_bump(text, text) to service_role;

-- 2. One account against its plan's limits --------------------------------------------------------------------------------------------
-- state: ok, near (90% or more used; for AI credits, 10% or less left) or at (nothing left). max null means no limit.
create or replace function public.admin_user_limits(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_plan text; v_max int; v_n int; h jsonb; v_allow numeric; v_avail numeric; p jsonb; d jsonb; v_study uuid;
        v_forms numeric := 0; v_forms_max numeric; v_resp numeric := 0; v_resp_max numeric; v_store numeric; v_store_max numeric;
        v_out jsonb := '[]'::jsonb;
begin
  v_plan := coalesce(public.billing_user_plan(p_user), 'free');

  select max_projects into v_max from public.plans where plan_key = v_plan;
  select count(*) into v_n from public.studies where owner_id = p_user and team_id is null and deleted_at is null;
  v_out := v_out || jsonb_build_object('key', 'projects', 'used', v_n, 'max', v_max,
    'state', case when v_max is null then 'ok' when v_n >= v_max then 'at' when v_n >= 0.9 * v_max then 'near' else 'ok' end);

  h := public.ai_get_headroom(p_user);
  v_allow := coalesce((h ->> 'allowance_mcr')::numeric, 0) / 1000.0;
  v_avail := coalesce((h ->> 'available_mcr')::numeric, 0) / 1000.0;
  v_out := v_out || jsonb_build_object('key', 'ai_credits', 'used', round(greatest(v_allow - v_avail, 0), 1), 'max', round(v_allow, 1), 'left', round(v_avail, 1),
    'state', case when v_avail <= 0 then 'at' when v_allow > 0 and v_avail <= 0.1 * v_allow then 'near' else 'ok' end);

  p := public.pdf_library_usage(p_user);
  v_out := v_out || jsonb_build_object('key', 'pdf_library', 'used', (p ->> 'documents')::int, 'max', (p ->> 'max_documents')::int,
    'state', case when (p ->> 'documents')::numeric >= (p ->> 'max_documents')::numeric or (p ->> 'bytes')::numeric >= (p ->> 'max_storage_bytes')::numeric then 'at'
                  when (p ->> 'documents')::numeric >= 0.9 * (p ->> 'max_documents')::numeric or (p ->> 'bytes')::numeric >= 0.9 * (p ->> 'max_storage_bytes')::numeric then 'near'
                  else 'ok' end);

  -- Data collection limits belong to each project (or the team's pool); the account is as full as its fullest project. At most 20 are read.
  for v_study in select s.id from public.studies s where s.owner_id = p_user and s.deleted_at is null
                   and exists (select 1 from public.dc_forms f where f.study_id = s.id) order by s.created_at desc limit 20 loop
    begin
      d := public.dc_usage(v_study);
    exception when others then continue;
    end;
    if (d ->> 'max_open_forms') is not null and (v_forms_max is null or (d ->> 'open_forms')::numeric / greatest((d ->> 'max_open_forms')::numeric, 1) > v_forms / greatest(v_forms_max, 1)) then
      v_forms := (d ->> 'open_forms')::numeric; v_forms_max := (d ->> 'max_open_forms')::numeric;
    end if;
    if v_resp_max is null or (d ->> 'responses_this_month')::numeric / greatest((d ->> 'max_responses_per_month')::numeric, 1) > v_resp / greatest(v_resp_max, 1) then
      v_resp := (d ->> 'responses_this_month')::numeric; v_resp_max := (d ->> 'max_responses_per_month')::numeric;
    end if;
    v_store := (d ->> 'storage_used')::numeric; v_store_max := (d ->> 'max_storage_bytes')::numeric;
  end loop;
  if v_forms_max is not null then
    v_out := v_out || jsonb_build_object('key', 'open_forms', 'used', v_forms, 'max', v_forms_max,
      'state', case when v_forms >= v_forms_max then 'at' when v_forms >= 0.9 * v_forms_max then 'near' else 'ok' end);
  end if;
  if v_resp_max is not null then
    v_out := v_out || jsonb_build_object('key', 'responses', 'used', v_resp, 'max', v_resp_max,
      'state', case when v_resp >= v_resp_max then 'at' when v_resp >= 0.9 * v_resp_max then 'near' else 'ok' end);
  end if;
  if v_store_max is not null and v_store_max > 0 then
    v_out := v_out || jsonb_build_object('key', 'storage', 'used', v_store, 'max', v_store_max,
      'state', case when v_store >= v_store_max then 'at' when v_store >= 0.9 * v_store_max then 'near' else 'ok' end);
  end if;
  return v_out;
end $$;
revoke all on function public.admin_user_limits(uuid) from public, anon, authenticated;
grant execute on function public.admin_user_limits(uuid) to service_role;

-- Stage order, so "furthest stage" can be worked out.
create or replace function public.study_stage_rank(p_stage text) returns int language sql immutable set search_path = public, pg_temp as $$
  select case p_stage when 'project' then 1 when 'protocol' then 2 when 'execution' then 3 when 'dissertation' then 4 when 'manuscript' then 5 else 0 end
$$;

-- 3. One account's use: counts and dates only ---------------------------------------------------------------------------------------------
-- Not audited on its own: it is shown only on the user page, whose opening is already recorded (admin_user_detail).
create or replace function public.admin_user_usage(p_actor uuid, p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v jsonb;
begin
  perform public.admin_assert(p_actor);
  if not exists (select 1 from auth.users where id = p_user) then return null; end if;
  with own as (select id from public.studies where owner_id = p_user),
  ev(area, at) as (
    select 'projects', created_at from public.studies where owner_id = p_user
    union all select 'protocol', pv.created_at from public.protocol_versions pv where pv.study_id in (select id from own)
    union all select 'references', r.created_at from public.study_references r where r.study_id in (select id from own)
    union all select 'calculations', created_at from public.saved_calculations where created_by = p_user
    union all select 'questionnaires', created_at from public.study_questionnaire_versions where created_by = p_user
    union all select 'forms', created_at from public.dc_forms where created_by = p_user
    union all select 'responses', x.created_at from public.dc_responses x where x.study_id in (select id from own)
    union all select 'datasets', created_at from public.ds_datasets where created_by = p_user
    union all select 'analyses', created_at from public.ds_analyses where created_by = p_user and status = 'completed'
    union all select 'screening', updated_at from public.reference_screening where updated_by = p_user
    union all select 'extraction', updated_at from public.review_extraction_records where extracted_by = p_user
    union all select 'library', created_at from public.pdf_documents where owner_id = p_user
    union all select 'manuscripts', created_at from public.manuscripts where created_by = p_user
    union all select 'documents', generated_at from public.generated_outputs where generated_by = p_user
    union all select 'assistant', created_at from public.assistant_messages where owner_id = p_user and role = 'user'
    union all select 'ai', created_at from public.ai_usage_events where user_id = p_user and status <> 'reserved'
  )
  select jsonb_build_object(
    'areas', coalesce((select jsonb_agg(jsonb_build_object('area', area, 'count', n, 'first', f, 'last', l) order by l desc)
                         from (select area, count(*) as n, min(at) as f, max(at) as l from ev where at is not null group by area) a), '[]'::jsonb),
    'milestones', jsonb_build_object(
      'registered', (select created_at from auth.users where id = p_user),
      'first_project', (select min(created_at) from public.studies where owner_id = p_user),
      'first_protocol_locked', (select min(registered_at) from public.protocol_versions where registered_by = p_user and status = 'registered'),
      'first_questionnaire', (select min(created_at) from public.study_questionnaire_versions where created_by = p_user),
      'first_form_opened', (select min(coalesce(opened_at, created_at)) from public.dc_forms where created_by = p_user),
      'first_response', (select min(x.created_at) from public.dc_responses x where x.study_id in (select id from own)),
      'first_analysis', (select min(created_at) from public.ds_analyses where created_by = p_user and status = 'completed'),
      'first_manuscript', (select min(created_at) from public.manuscripts where created_by = p_user),
      'first_ai_request', (select min(created_at) from public.ai_usage_events where user_id = p_user and status = 'committed'),
      'first_payment', (select min(created_at) from public.payments_live where user_id = p_user and status in ('succeeded', 'refunded'))),
    'stage', (select stage from public.studies where owner_id = p_user and deleted_at is null order by public.study_stage_rank(stage) desc limit 1),
    'projects_by_stage', coalesce((select jsonb_object_agg(stage, n) from (select stage, count(*) as n from public.studies where owner_id = p_user and deleted_at is null group by stage) s), '{}'::jsonb),
    'days_active_30', (select count(distinct (a.at at time zone 'UTC')::date) from public.admin_activity a where a.user_id = p_user and a.at > now() - interval '30 days'),
    'limits', public.admin_user_limits(p_user)
  ) into v;
  return v;
end $$;
revoke all on function public.admin_user_usage(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_user_usage(uuid, uuid) to service_role;

-- 4. Users list: furthest stage, and three more filters ---------------------------------------------------------------------------------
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
             when 'no_project' then not exists (select 1 from public.studies s where s.owner_id = u.id)
             when 'no_credits' then coalesce((public.ai_get_headroom(u.id) ->> 'available_mcr')::numeric, 0) <= 0
             when 'near_limits' then exists (select 1 from jsonb_array_elements(public.admin_user_limits(u.id)) l where l ->> 'state' in ('near', 'at'))
             else true end
       -- Suspended accounts are counted and listed only under their own filter, or when the admin searches for someone.
       and (coalesce(p_filter, 'all') = 'suspended' or (coalesce(p_filter, 'all') = 'all' and v_like is not null)
            or not exists (select 1 from public.account_suspensions x where x.user_id = u.id))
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
      'stage', (select s.stage from public.studies s where s.owner_id = p.id and s.deleted_at is null order by public.study_stage_rank(s.stage) desc limit 1),
      'credits_available', (public.ai_get_headroom(p.id) ->> 'available_mcr')::numeric / 1000.0,
      'verified_payments', coalesce((select jsonb_agg(x) from (select currency, sum(amount) as amount, count(*) as payments from public.payments_live pa
                                      where pa.user_id = p.id and pa.status in ('succeeded', 'refunded') group by currency) x), '[]'::jsonb)) order by p.created_at desc), '[]'::jsonb))
    into v_out from page p;
  return v_out;
end $$;
revoke all on function public.admin_users_page(uuid, text, text, int, int) from public, anon, authenticated;
grant execute on function public.admin_users_page(uuid, text, text, int, int) to service_role;

-- 5. Engagement: totals across everyone --------------------------------------------------------------------------------------------------
create or replace function public.admin_engagement(p_actor uuid, p_from timestamptz, p_to timestamptz, p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v jsonb; v_week date := date_trunc('week', now() at time zone p_tz)::date;
begin
  perform public.admin_assert(p_actor);
  with people as (select u.id, u.created_at from auth.users u where not exists (select 1 from public.account_suspensions s where s.user_id = u.id)),
  act as (select a.user_id, a.at from public.admin_activity a join people p on p.id = a.user_id where a.at is not null),
  cohort as (
    select date_trunc('week', p.created_at at time zone p_tz)::date as week, p.id,
      exists (select 1 from act a where a.user_id = p.id and a.at < p.created_at + interval '7 days') as week1,
      exists (select 1 from act a where a.user_id = p.id and a.at >= p.created_at + interval '7 days' and a.at < p.created_at + interval '14 days') as week2,
      exists (select 1 from act a where a.user_id = p.id and a.at >= p.created_at + interval '14 days' and a.at < p.created_at + interval '28 days') as weeks3_4
    from people p where p.created_at >= (v_week - 7 * 8)::timestamp at time zone p_tz
  ),
  firsts as (
    select p.id, p.created_at, (select min(s.created_at) from public.studies s where s.owner_id = p.id) as first_project
      from people p where p.created_at >= p_from and p.created_at < p_to
  ),
  st as (
    select s.stage, s.created_at, coalesce(s.last_activity_at, s.created_at) as last_at from public.studies s
     where s.deleted_at is null and exists (select 1 from people p where p.id = s.owner_id)
  )
  select jsonb_build_object(
    'weekly_active', coalesce((select jsonb_agg(jsonb_build_object('week', w.week, 'active', (select count(distinct a.user_id) from act a
                                   where a.at >= w.week::timestamp at time zone p_tz and a.at < (w.week + 7)::timestamp at time zone p_tz)) order by w.week)
                                from (select (v_week - 7 * g)::date as week from generate_series(0, 11) g) w), '[]'::jsonb),
    'cohorts', coalesce((select jsonb_agg(jsonb_build_object('week', week, 'registered', n, 'week1', w1, 'week2', w2, 'weeks3_4', w34) order by week desc)
                           from (select week, count(*) as n, count(*) filter (where week1) as w1, count(*) filter (where week2) as w2, count(*) filter (where weeks3_4) as w34
                                   from cohort group by week) c), '[]'::jsonb),
    'first_project', jsonb_build_object(
      'registered', (select count(*) from firsts),
      'made_project', (select count(*) from firsts where first_project is not null),
      'same_day', (select count(*) from firsts where first_project < created_at + interval '1 day'),
      'median_days', (select round((percentile_cont(0.5) within group (order by extract(epoch from first_project - created_at) / 86400.0))::numeric, 1)
                        from firsts where first_project is not null)),
    'stages', coalesce((select jsonb_agg(jsonb_build_object('stage', stage, 'projects', n, 'quiet_30d', quiet, 'created_in_range', created) order by public.study_stage_rank(stage))
                          from (select stage, count(*) as n, count(*) filter (where last_at < now() - interval '30 days') as quiet,
                                       count(*) filter (where created_at >= p_from and created_at < p_to) as created from st group by stage) x), '[]'::jsonb),
    'areas_since', (select min(day) from public.usage_daily_counts where kind = 'area'),
    'areas', coalesce((select jsonb_agg(jsonb_build_object('area', key, 'views', n) order by n desc)
                         from (select key, sum(n) as n from public.usage_daily_counts where kind = 'area' and day >= (p_from at time zone 'UTC')::date and day < ((p_to at time zone 'UTC')::date + 1) group by key) x), '[]'::jsonb),
    'limits_since', (select min(day) from public.usage_daily_counts where kind = 'limit'),
    'limit_hits', coalesce((select jsonb_agg(jsonb_build_object('limit', key, 'hits', n) order by n desc)
                              from (select key, sum(n) as n from public.usage_daily_counts where kind = 'limit' and day >= (p_from at time zone 'UTC')::date and day < ((p_to at time zone 'UTC')::date + 1) group by key) x), '[]'::jsonb),
    'limits_now', coalesce((select jsonb_agg(jsonb_build_object('limit', k, 'near', nr, 'at', at_) order by k)
                              from (select l ->> 'key' as k, count(*) filter (where l ->> 'state' = 'near') as nr, count(*) filter (where l ->> 'state' = 'at') as at_
                                      from people p cross join lateral jsonb_array_elements(public.admin_user_limits(p.id)) l
                                     where exists (select 1 from act a where a.user_id = p.id and a.at > now() - interval '90 days')
                                     group by 1) x), '[]'::jsonb),
    'ai_failures', coalesce((select jsonb_agg(jsonb_build_object('feature', feature_key, 'requests', n, 'failed', f, 'top_error', top) order by f desc, n desc)
                               from (select e.feature_key, count(*) as n, count(*) filter (where e.status in ('failed', 'expired')) as f,
                                            (select e2.error_code from public.ai_usage_events e2 where e2.feature_key = e.feature_key and e2.status in ('failed', 'expired')
                                               and e2.created_at >= p_from and e2.created_at < p_to and e2.error_code is not null group by 1 order by count(*) desc limit 1) as top
                                       from public.ai_usage_events e where e.created_at >= p_from and e.created_at < p_to and e.status <> 'reserved' group by e.feature_key) x
                              where f > 0), '[]'::jsonb)
  ) into v;
  return v;
end $$;
revoke all on function public.admin_engagement(uuid, timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function public.admin_engagement(uuid, timestamptz, timestamptz, text) to service_role;

-- 6. Pruning also clears old daily totals --------------------------------------------------------------------------------------------------
create or replace function public.analytics_prune(p_days int default 400)
returns int language plpgsql security definer set search_path = public, pg_temp
as $$
declare n int; m int;
begin
  delete from public.product_events where created_at < now() - make_interval(days => greatest(p_days, 30));
  get diagnostics n = row_count;
  delete from public.usage_daily_counts where day < (now() - make_interval(days => greatest(p_days, 30)))::date;
  get diagnostics m = row_count;
  -- Technical error reports can hold a short error message, so they are kept for 90 days only. Not counted in the result.
  delete from public.app_error_events where day < current_date - 90;
  return n + m;
end $$;
revoke all on function public.analytics_prune(int) from public, anon, authenticated;
grant execute on function public.analytics_prune(int) to service_role;
