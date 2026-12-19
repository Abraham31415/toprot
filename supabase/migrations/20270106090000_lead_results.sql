-- Lead engine, stage 5: what outreach brought in and what it cost.
--
-- Who counts as brought in by a campaign, without open or click tracking:
--   by address: someone who registered with the same email address the campaign wrote to, after it wrote to them;
--   by link:    someone whose sign-up carried the campaign's link (utm_source=outreach, utm_campaign=<slug>), from the
--               first-party attribution the site already records at sign-up.
-- A person found both ways is counted once. Their later activity, first project and paid subscription are read from the same
-- tables the traffic and funnel report uses.
--
-- Cost: Claude drafts at what they actually cost (the AI ledger), plus email and mailbox checks at prices the administrator enters.
-- Both prices start at 0 (Resend's free plan; ZeroBounce price not entered), so the page says which figures are not set.
--
-- Also makes the lead engine's main limits editable in Settings, with a reason and an audit entry like every other setting.

insert into public.billing_settings (key, value_num, description) values
  ('lead_cost_per_email_usd', 0, 'Your cost per outreach email in USD, for the lead engine cost estimate. 0 on Resend''s free plan.'),
  ('lead_cost_per_mailbox_check_usd', 0, 'Your cost per ZeroBounce mailbox check in USD, for the lead engine cost estimate. 0 until entered.')
on conflict (key) do nothing;

-- 1. Who each campaign brought in -------------------------------------------------------------------------------------------------

create or replace function public.outreach_campaign_people(p_campaign uuid)
returns table (user_id uuid, lead_id uuid, how text, signed_up_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  return query
  with c as (select id, slug from public.outreach_campaigns where id = p_campaign),
  firsts as (select r.lead_id, r.email, min(r.sent_at) as sent_at from public.outreach_recipients r join c on r.campaign_id = c.id
              where r.status = 'sent' group by r.lead_id, r.email),
  by_address as (select distinct on (u.id) u.id as user_id, f.lead_id, u.created_at from firsts f join auth.users u on lower(u.email) = f.email and u.created_at >= f.sent_at
                  order by u.id, f.sent_at),
  by_link as (select e.user_id, e.created_at from public.product_events e join c on e.utm_campaign = c.slug
               where e.event = 'signup_attribution' and lower(coalesce(e.utm_source, '')) = 'outreach' and e.user_id is not null)
  select coalesce(a.user_id, l.user_id), a.lead_id,
         case when a.user_id is not null and l.user_id is not null then 'both' when a.user_id is not null then 'address' else 'link' end,
         coalesce(a.created_at, l.created_at)
    from by_address a full join by_link l on l.user_id = a.user_id;
end $$;

-- What happened after people signed up, for any set of users.
create or replace function public.outreach_people_progress(p_users uuid[]) returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'signed_up', count(*),
    'active', count(*) filter (where exists (select 1 from public.admin_activity a where a.user_id = u)),
    'with_project', count(*) filter (where exists (select 1 from public.studies s where s.owner_id = u)),
    'paid', count(*) filter (where exists (select 1 from public.payments p where p.user_id = u and p.kind = 'subscription' and p.status in ('succeeded', 'refunded'))))
  from unnest(coalesce(p_users, '{}'::uuid[])) u
$$;

-- Claude's actual cost for a set of drafts, in USD.
create or replace function public.lead_drafts_cost_usd(p_drafts uuid[]) returns numeric language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(sum(e.cost_micro_usd), 0) / 1000000.0 from public.ai_usage_events e
   where e.status in ('committed', 'expired') and e.id in (select d.ai_event_id from public.lead_drafts d where d.id = any(coalesce(p_drafts, '{}'::uuid[])) and d.ai_event_id is not null)
$$;

create or replace function public.outreach_results(p_campaign uuid) returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  with r as (select * from public.outreach_recipients where campaign_id = p_campaign),
       p as (select * from public.outreach_campaign_people(p_campaign))
  select jsonb_build_object(
    'emailed', (select count(distinct lead_id) from r where step = 'first' and status = 'sent'),
    'emails_sent', (select count(*) from r where status = 'sent'),
    'delivered', (select count(*) from r where step = 'first' and delivered_at is not null),
    'replied', (select count(distinct lead_id) from r where replied_at is not null),
    'unsubscribed', (select count(distinct lead_id) from r where unsubscribed_at is not null),
    'bounced', (select count(distinct lead_id) from r where bounced_at is not null),
    'complained', (select count(distinct lead_id) from r where complained_at is not null),
    'by_address', (select count(*) from p where how in ('address', 'both')),
    'by_link', (select count(*) from p where how in ('link', 'both')),
    'draft_cost_usd', public.lead_drafts_cost_usd((select array_agg(distinct draft_id) from r where draft_id is not null and status = 'sent')),
    'email_cost_usd', (select count(*) from r where status = 'sent') * public.billing_setting_num('lead_cost_per_email_usd'))
  || public.outreach_people_progress((select array_agg(user_id) from p))
$$;

-- 2. Admin: results ---------------------------------------------------------------------------------------------------------------

create or replace function public.admin_outreach_campaign_results(p_actor uuid, p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  if not exists (select 1 from public.outreach_campaigns where id = p_id) then return null; end if;
  return public.outreach_results(p_id) || jsonb_build_object(
    'signed_up_leads', coalesce((select jsonb_agg(distinct lead_id) from public.outreach_campaign_people(p_id) where lead_id is not null), '[]'::jsonb));
end $$;

create or replace function public.admin_lead_results(p_actor uuid) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_checks bigint; v_people uuid[]; v_sent bigint;
begin
  perform public.admin_assert(p_actor);
  select coalesce(sum(coalesce((details ->> 'valid')::int, 0) + coalesce((details ->> 'invalid')::int, 0) + coalesce((details ->> 'risky')::int, 0) + coalesce((details ->> 'unknown')::int, 0)), 0)
    into v_checks from public.admin_audit_log where action = 'leads.check_mailboxes';
  select array_agg(distinct p.user_id) into v_people from public.outreach_campaigns c cross join lateral public.outreach_campaign_people(c.id) p;
  select count(*) into v_sent from public.outreach_recipients where status = 'sent';
  return (with b as (select l.score, public.lead_block_reason(l) as br from public.leads l)
    select jsonb_build_object(
      'target', public.billing_setting_num('lead_target'),
      'qualified', (select count(*) from b where score >= 60 and coalesce(br, 'not_verified') = 'not_verified'),
      'eligible', (select count(*) from b where br is null),
      'emailed', (select count(distinct lead_id) from public.outreach_recipients where step = 'first' and status = 'sent'),
      'replied', (select count(distinct lead_id) from public.outreach_recipients where replied_at is not null),
      'unsubscribed', (select count(distinct lead_id) from public.outreach_recipients where unsubscribed_at is not null),
      'bounced', (select count(distinct lead_id) from public.outreach_recipients where bounced_at is not null),
      'complained', (select count(distinct lead_id) from public.outreach_recipients where complained_at is not null),
      'people', public.outreach_people_progress(v_people),
      'costs', jsonb_build_object(
        'drafts_written', (select count(*) from public.lead_drafts),
        'drafts_usd', (select coalesce(sum(cost_micro_usd), 0) / 1000000.0 from public.ai_usage_events where feature_key = 'lead_outreach_draft' and status in ('committed', 'expired')),
        'mailbox_checks', v_checks,
        'check_price_usd', public.billing_setting_num('lead_cost_per_mailbox_check_usd'),
        'emails_sent', v_sent,
        'email_price_usd', public.billing_setting_num('lead_cost_per_email_usd')),
      'campaigns', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug, 'status', c.status, 'started_at', c.started_at,
                                                                 'results', public.outreach_results(c.id)) order by c.started_at desc)
                               from public.outreach_campaigns c where c.status <> 'draft'), '[]'::jsonb)));
end $$;

-- 3. Settings ---------------------------------------------------------------------------------------------------------------------
-- As before, plus the lead engine's main limits and its two prices.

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
                     'collab_resend_daily_limit', 'collab_resend_monthly_limit', 'broadcast_max_recipients', 'lifecycle_daily_max',
                     'lead_target', 'lead_outreach_daily_max', 'lead_outreach_reserve', 'lead_follow_up_days', 'lead_drafts_per_run', 'lead_zerobounce_monthly_max',
                     'lead_cost_per_email_usd', 'lead_cost_per_mailbox_check_usd');
    if not v_ok then raise exception 'setting_not_editable' using errcode = 'P0001'; end if;
    if p_key = 'payment_fee_pct' and p_value > 30 then raise exception 'invalid_value' using errcode = 'P0001'; end if;
    if p_key in ('collab_resend_daily_limit', 'collab_resend_monthly_limit', 'broadcast_max_recipients') and (p_value < 1 or p_value > 10000000) then raise exception 'invalid_value' using errcode = 'P0001'; end if;
    if p_key = 'lifecycle_daily_max' and p_value > 10000000 then raise exception 'invalid_value' using errcode = 'P0001'; end if;
    if p_key in ('lead_target', 'lead_outreach_daily_max', 'lead_outreach_reserve', 'lead_follow_up_days', 'lead_drafts_per_run', 'lead_zerobounce_monthly_max') and p_value <> trunc(p_value) then
      raise exception 'invalid_value' using errcode = 'P0001';
    end if;
    if (p_key = 'lead_target' and (p_value < 1 or p_value > 1000000))
       or (p_key in ('lead_outreach_daily_max', 'lead_outreach_reserve') and p_value > 100000)
       or (p_key = 'lead_follow_up_days' and (p_value < 1 or p_value > 60))
       or (p_key = 'lead_drafts_per_run' and (p_value < 1 or p_value > 20))
       or (p_key = 'lead_zerobounce_monthly_max' and p_value > 1000000)
       or (p_key in ('lead_cost_per_email_usd', 'lead_cost_per_mailbox_check_usd') and p_value > 10) then
      raise exception 'invalid_value' using errcode = 'P0001';
    end if;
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

-- 4. Privileges -------------------------------------------------------------------------------------------------------------------

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public'
              and p.proname in ('outreach_campaign_people', 'outreach_people_progress', 'lead_drafts_cost_usd', 'outreach_results',
                                'admin_outreach_campaign_results', 'admin_lead_results', 'admin_set_setting')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
