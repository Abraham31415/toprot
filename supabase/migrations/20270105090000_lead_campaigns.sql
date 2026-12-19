-- Lead engine, stage 4: outreach campaigns that send approved drafts.
--
-- Who can get an email: a lead with an approved draft that can be contacted when the campaign starts AND again at the moment of
-- sending (lead_block_reason() is null: active, not suppressed, not a user, legal basis allowed and recorded, verified address),
-- and that has never been sent a first outreach email before. Starting a campaign needs the administrator to confirm the exact
-- number of recipients they saw. Nothing is sent from a draft campaign.
--
-- How much: outreach uses the shared Resend quota but never all of it. Each day it sends at most lead_outreach_daily_max, and never
-- so much that fewer than lead_outreach_reserve emails of the day's quota are left for sign-in, support and other mail.
--
-- Each email is the approved draft with {link} replaced by the campaign's link, then the sender's name, ToProt's postal address and
-- the person's own unsubscribe link (also as one-click List-Unsubscribe headers). Replies go to the support inbox; a reply from a
-- recipient's address stops their follow-up. The optional follow-up goes lead_follow_up_days after the first email, unless the
-- person replied, unsubscribed, bounced, complained or stopped being contactable.
--
-- Bounces (permanent) and spam complaints arrive from Resend's webhook and put the address on the suppression list for good.

insert into public.billing_settings (key, value_num, description) values
  ('lead_outreach_daily_max', 40, 'Most outreach emails per UTC day (first emails and follow-ups together).'),
  ('lead_outreach_reserve', 30, 'Emails of the daily Resend quota that outreach always leaves for sign-in, support and other mail.'),
  ('lead_follow_up_days', 7, 'Days between a first outreach email and its follow-up.'),
  ('lead_campaign_starts_per_day', 10, 'Most outreach campaigns one administrator may start in 24 hours.')
on conflict (key) do nothing;

-- Outreach shares the Resend quota with the other email.
alter table public.collab_usage drop constraint collab_usage_metric_check;
alter table public.collab_usage add constraint collab_usage_metric_check
  check (metric in ('emails_sent', 'emails_failed', 'emails_throttled', 'messages_sent', 'realtime_joins', 'invitation_emails', 'support_emails', 'broadcast_emails',
                    'lifecycle_emails', 'outreach_emails'));

create or replace function public.collab_email_quota() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_day bigint; v_month bigint; v_dl numeric := public.billing_setting_num('collab_resend_daily_limit'); v_ml numeric := public.billing_setting_num('collab_resend_monthly_limit');
begin
  select coalesce(sum(count), 0) into v_day from public.collab_usage
   where metric in ('emails_sent', 'invitation_emails', 'support_emails', 'broadcast_emails', 'lifecycle_emails', 'outreach_emails') and day = (now() at time zone 'UTC')::date;
  select coalesce(sum(count), 0) into v_month from public.collab_usage
   where metric in ('emails_sent', 'invitation_emails', 'support_emails', 'broadcast_emails', 'lifecycle_emails', 'outreach_emails') and day >= date_trunc('month', now() at time zone 'UTC')::date;
  return jsonb_build_object('day_used', v_day, 'day_limit', v_dl, 'month_used', v_month, 'month_limit', v_ml, 'blocked', v_day >= v_dl or v_month >= v_ml,
    'realtime_joins_today', (select coalesce(sum(count), 0) from public.collab_usage where metric = 'realtime_joins' and day = (now() at time zone 'UTC')::date));
end $$;

-- 1. Tables ---------------------------------------------------------------------------------------------------------------------

create table public.outreach_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  -- Used as utm_campaign on the link in each email, so sign-ups are credited to the campaign.
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,60}$'),
  country text check (country ~ '^[A-Z]{2}$'),
  include_follow_up boolean not null default true,
  status text not null default 'draft' check (status in ('draft', 'sending', 'paused', 'finished', 'cancelled')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  started_by uuid references auth.users (id) on delete set null,
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);
create index outreach_campaigns_created_by_idx on public.outreach_campaigns (created_by);
create index outreach_campaigns_started_by_idx on public.outreach_campaigns (started_by);
create index outreach_campaigns_status_idx on public.outreach_campaigns (status);

create table public.outreach_recipients (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.outreach_campaigns (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  draft_id uuid references public.lead_drafts (id) on delete set null,
  step text not null check (step in ('first', 'follow_up')),
  email text not null check (email = lower(email)),
  first_name text,
  subject text not null,
  body text not null,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  skip_reason text check (skip_reason in ('not_contactable', 'replied', 'unsubscribed', 'bounced', 'complained', 'cancelled')),
  -- The person's own unsubscribe link. 244 random bits.
  token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  due_at timestamptz not null default now(),
  attempts int not null default 0,
  claimed_at timestamptz,
  sent_at timestamptz,
  provider_id text,
  error text,
  delivered_at timestamptz,
  bounced_at timestamptz,
  complained_at timestamptz,
  replied_at timestamptz,
  unsubscribed_at timestamptz,
  constraint outreach_recipients_once unique (campaign_id, lead_id, step),
  constraint outreach_recipients_skip_reason check ((status = 'skipped') = (skip_reason is not null))
);
create index outreach_recipients_queue_idx on public.outreach_recipients (status, due_at);
create index outreach_recipients_campaign_idx on public.outreach_recipients (campaign_id, status);
create index outreach_recipients_lead_idx on public.outreach_recipients (lead_id);
create index outreach_recipients_draft_idx on public.outreach_recipients (draft_id);
create index outreach_recipients_email_idx on public.outreach_recipients (email);
create index outreach_recipients_provider_idx on public.outreach_recipients (provider_id) where provider_id is not null;
-- A lead gets one first email, ever, across all campaigns.
create unique index outreach_recipients_one_first_idx on public.outreach_recipients (lead_id) where step = 'first' and status <> 'skipped';

alter table public.outreach_campaigns enable row level security;
alter table public.outreach_recipients enable row level security;
revoke all on table public.outreach_campaigns, public.outreach_recipients from public, anon, authenticated;

-- 2. Audience and counts ---------------------------------------------------------------------------------------------------------

-- Leads that a new campaign would email: an approved draft, contactable now, never emailed, optionally in one country.
create or replace function public.outreach_audience(p_country text) returns table (lead_id uuid, draft_id uuid) language sql stable security definer set search_path = public, pg_temp
as $$
  select l.id, d.id from public.leads l join public.lead_drafts d on d.lead_id = l.id and d.status = 'approved'
   where public.lead_block_reason(l) is null
     and (p_country is null or l.country = p_country)
     and not exists (select 1 from public.outreach_recipients r where r.lead_id = l.id and r.step = 'first' and r.status <> 'skipped')
$$;

create or replace function public.outreach_counts(p_campaign uuid) returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'first_queued', count(*) filter (where step = 'first' and status in ('queued', 'sending')),
    'first_sent', count(*) filter (where step = 'first' and status = 'sent'),
    'follow_up_queued', count(*) filter (where step = 'follow_up' and status in ('queued', 'sending')),
    'follow_up_sent', count(*) filter (where step = 'follow_up' and status = 'sent'),
    'failed', count(*) filter (where status = 'failed'),
    'skipped', count(*) filter (where status = 'skipped'),
    'delivered', count(*) filter (where delivered_at is not null),
    'bounced', count(*) filter (where bounced_at is not null),
    'complained', count(*) filter (where complained_at is not null),
    'replied', count(distinct lead_id) filter (where replied_at is not null),
    'unsubscribed', count(distinct lead_id) filter (where unsubscribed_at is not null))
  from public.outreach_recipients where campaign_id = p_campaign
$$;

-- Today's outreach and what may still go today.
create or replace function public.outreach_room() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare q jsonb := public.collab_email_quota(); v_today int;
begin
  select coalesce(sum(count), 0)::int into v_today from public.collab_usage where metric = 'outreach_emails' and day = (now() at time zone 'UTC')::date;
  return jsonb_build_object('today', v_today, 'daily_max', public.billing_setting_num('lead_outreach_daily_max'), 'reserve', public.billing_setting_num('lead_outreach_reserve'),
    'room', greatest(0, least(
      public.billing_setting_num('lead_outreach_daily_max')::int - v_today,
      ((q ->> 'day_limit')::numeric - public.billing_setting_num('lead_outreach_reserve') - (q ->> 'day_used')::numeric)::int,
      ((q ->> 'month_limit')::numeric - (q ->> 'month_used')::numeric)::int)),
    'quota', q);
end $$;

-- 3. Admin: campaigns ------------------------------------------------------------------------------------------------------------

create or replace function public.admin_outreach_campaign_create(p_actor uuid, p_name text, p_country text, p_follow_up boolean, p_ip text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_id uuid; v_name text := btrim(coalesce(p_name, '')); v_country text := nullif(upper(btrim(coalesce(p_country, ''))), ''); v_slug text;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'leads.', public.billing_setting_num('lead_edits_per_hour')::int);
  if length(v_name) not between 1 and 120 then raise exception 'invalid_campaign_name' using errcode = '22023'; end if;
  if v_country is not null and v_country !~ '^[A-Z]{2}$' then raise exception 'invalid_country' using errcode = '22023'; end if;
  v_slug := left(trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g')), 40);
  if length(v_slug) < 3 then v_slug := 'campaign'; end if;
  v_slug := v_slug || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
  insert into public.outreach_campaigns (name, slug, country, include_follow_up, created_by) values (v_name, v_slug, v_country, coalesce(p_follow_up, true), p_actor)
  returning id into v_id;
  perform public.admin_audit_write(p_actor, 'leads.campaign_create', 'outreach_campaign', v_id::text, null, jsonb_build_object('name', v_name, 'country', v_country), p_ip);
  return v_id;
end $$;

create or replace function public.admin_outreach_campaigns(p_actor uuid) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return jsonb_build_object('room', public.outreach_room(),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug, 'country', c.country, 'status', c.status, 'created_at', c.created_at,
                                                          'started_at', c.started_at, 'finished_at', c.finished_at, 'counts', public.outreach_counts(c.id),
                                                          'audience', case when c.status = 'draft' then (select count(*) from public.outreach_audience(c.country)) end)
                                       order by c.created_at desc) from public.outreach_campaigns c), '[]'::jsonb));
end $$;

create or replace function public.admin_outreach_campaign(p_actor uuid, p_id uuid, p_limit int default 200) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare c public.outreach_campaigns%rowtype;
begin
  perform public.admin_assert(p_actor);
  select * into c from public.outreach_campaigns where id = p_id;
  if not found then return null; end if;
  return jsonb_build_object(
    'campaign', to_jsonb(c) - 'created_by' - 'started_by' || jsonb_build_object('started_by_email', (select email from auth.users where id = c.started_by)),
    'counts', public.outreach_counts(c.id), 'room', public.outreach_room(),
    'audience', case when c.status = 'draft' then (select count(*) from public.outreach_audience(c.country)) end,
    'recipients', coalesce((select jsonb_agg(to_jsonb(r) order by r.ord, r.email) from (
       select x.lead_id, x.email, x.step, x.status, x.skip_reason, x.due_at, x.sent_at, x.delivered_at, x.bounced_at, x.complained_at, x.replied_at, x.unsubscribed_at, x.error,
              case x.status when 'failed' then 0 when 'sending' then 1 when 'queued' then 2 when 'sent' then 3 else 4 end as ord
         from public.outreach_recipients x where x.campaign_id = c.id order by ord, x.email limit greatest(least(coalesce(p_limit, 200), 1000), 1)) r), '[]'::jsonb));
end $$;

-- Starts sending. p_expected is the number of recipients the administrator saw; if the audience changed since, nothing starts.
create or replace function public.admin_outreach_campaign_start(p_actor uuid, p_id uuid, p_expected int, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.outreach_campaigns%rowtype; v_n int;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'leads.campaign_start', public.billing_setting_num('lead_campaign_starts_per_day')::int, interval '24 hours');
  select * into c from public.outreach_campaigns where id = p_id for update;
  if not found then raise exception 'unknown_campaign' using errcode = 'P0002'; end if;
  if c.status <> 'draft' then raise exception 'campaign_not_draft' using errcode = 'P0001'; end if;
  select count(*) into v_n from public.outreach_audience(c.country);
  if v_n = 0 then raise exception 'no_recipients' using errcode = 'P0001'; end if;
  if p_expected is distinct from v_n then raise exception 'audience_changed' using errcode = 'P0001'; end if;
  insert into public.outreach_recipients (campaign_id, lead_id, draft_id, step, email, first_name, subject, body)
  select c.id, l.id, d.id, 'first', l.email, nullif(split_part(btrim(coalesce(l.full_name, '')), ' ', 1), ''), d.subject, d.body
    from public.outreach_audience(c.country) a join public.leads l on l.id = a.lead_id join public.lead_drafts d on d.id = a.draft_id;
  get diagnostics v_n = row_count;
  update public.outreach_campaigns set status = 'sending', started_at = now(), started_by = p_actor, updated_at = now() where id = c.id;
  perform public.admin_audit_write(p_actor, 'leads.campaign_start', 'outreach_campaign', c.id::text, null, jsonb_build_object('name', c.name, 'recipients', v_n), p_ip);
  return public.outreach_counts(c.id);
end $$;

-- pause | resume | cancel. Cancelling skips everyone still waiting (follow-ups included). Emails already handed to Resend are not recalled.
create or replace function public.admin_outreach_campaign_set(p_actor uuid, p_id uuid, p_action text, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.outreach_campaigns%rowtype; v_n int := 0;
begin
  perform public.admin_assert(p_actor, true);
  select * into c from public.outreach_campaigns where id = p_id for update;
  if not found then raise exception 'unknown_campaign' using errcode = 'P0002'; end if;
  if p_action = 'pause' and c.status = 'sending' then
    update public.outreach_campaigns set status = 'paused', updated_at = now() where id = p_id;
  elsif p_action = 'resume' and c.status = 'paused' then
    update public.outreach_campaigns set status = 'sending', updated_at = now() where id = p_id;
  elsif p_action = 'cancel' and c.status in ('draft', 'sending', 'paused') then
    update public.outreach_campaigns set status = 'cancelled', finished_at = now(), updated_at = now() where id = p_id;
    update public.outreach_recipients set status = 'skipped', skip_reason = 'cancelled' where campaign_id = p_id and status = 'queued';
    get diagnostics v_n = row_count;
  else
    raise exception 'campaign_state' using errcode = 'P0001';
  end if;
  perform public.admin_audit_write(p_actor, 'leads.campaign_' || p_action, 'outreach_campaign', p_id::text, null, jsonb_build_object('not_sent', v_n), p_ip);
  return public.outreach_counts(p_id);
end $$;

-- 4. Sending (server only) -------------------------------------------------------------------------------------------------------

create or replace function public.outreach_close_finished() returns void language sql security definer set search_path = public, pg_temp
as $$
  update public.outreach_campaigns c set status = 'finished', finished_at = now(), updated_at = now()
   where c.status = 'sending' and not exists (select 1 from public.outreach_recipients r where r.campaign_id = c.id and r.status in ('queued', 'sending'));
$$;

-- Hands out the next emails that are due, within today's outreach room, and marks them 'sending'. Each one is checked again here:
-- a lead that is no longer contactable, or (for a follow-up) replied, unsubscribed, bounced or complained, is skipped.
create or replace function public.outreach_claim(p_limit int default 50)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_room int; r record; l public.leads%rowtype; v_rows jsonb := '[]'::jsonb; v_first public.outreach_recipients%rowtype;
begin
  update public.outreach_recipients set status = 'queued', claimed_at = null where status = 'sending' and claimed_at < now() - interval '15 minutes' and attempts < 3;
  update public.outreach_recipients set status = 'failed', error = 'Gave up after 3 attempts' where status = 'sending' and claimed_at < now() - interval '15 minutes' and attempts >= 3;
  perform public.outreach_close_finished();

  v_room := least(greatest(coalesce(p_limit, 50), 0), 100, (public.outreach_room() ->> 'room')::int)
            - (select count(*)::int from public.outreach_recipients where status = 'sending');
  if v_room > 0 then
    for r in select x.*, c.slug from public.outreach_recipients x join public.outreach_campaigns c on c.id = x.campaign_id
              where c.status = 'sending' and x.status = 'queued' and x.due_at <= now()
              order by x.due_at, c.started_at, x.email limit v_room
                for update of x skip locked
    loop
      select * into l from public.leads where id = r.lead_id;
      if public.lead_block_reason(l) is not null then
        update public.outreach_recipients set status = 'skipped', skip_reason = case when public.lead_block_reason(l) = 'suppressed' then 'unsubscribed' else 'not_contactable' end where id = r.id;
        continue;
      end if;
      if r.step = 'follow_up' then
        select * into v_first from public.outreach_recipients where campaign_id = r.campaign_id and lead_id = r.lead_id and step = 'first';
        if v_first.replied_at is not null or v_first.unsubscribed_at is not null or v_first.bounced_at is not null or v_first.complained_at is not null then
          update public.outreach_recipients set status = 'skipped',
                 skip_reason = case when v_first.replied_at is not null then 'replied' when v_first.unsubscribed_at is not null then 'unsubscribed'
                                    when v_first.bounced_at is not null then 'bounced' else 'complained' end where id = r.id;
          continue;
        end if;
      end if;
      update public.outreach_recipients set status = 'sending', claimed_at = now(), attempts = attempts + 1 where id = r.id;
      v_rows := v_rows || jsonb_build_array(jsonb_build_object('id', r.id, 'email', r.email, 'first_name', r.first_name, 'subject', r.subject, 'body', r.body,
                                                               'token', r.token, 'step', r.step, 'campaign', r.slug));
    end loop;
    perform public.outreach_close_finished();
  end if;
  return jsonb_build_object('recipients', v_rows);
end $$;

-- Records what Resend said: [{id, status: sent|failed|retry, provider_id, error}]. A sent first email queues its follow-up.
create or replace function public.outreach_finish(p_results jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare e jsonb; v_status text; r public.outreach_recipients%rowtype; v_sent int := 0; v_failed int := 0; v_retry int := 0; d public.lead_drafts%rowtype;
begin
  if jsonb_typeof(p_results) <> 'array' then raise exception 'invalid_value' using errcode = '22023'; end if;
  for e in select x from jsonb_array_elements(p_results) x loop
    v_status := e ->> 'status';
    if v_status = 'sent' then
      update public.outreach_recipients set status = 'sent', sent_at = now(), provider_id = left(e ->> 'provider_id', 200), error = null
       where id = (e ->> 'id')::uuid and status = 'sending' returning * into r;
      if r.id is not null then
        v_sent := v_sent + 1;
        if r.step = 'first' and (select include_follow_up from public.outreach_campaigns where id = r.campaign_id) then
          select * into d from public.lead_drafts where id = r.draft_id;
          if d.id is not null then
            insert into public.outreach_recipients (campaign_id, lead_id, draft_id, step, email, first_name, subject, body, due_at)
            values (r.campaign_id, r.lead_id, r.draft_id, 'follow_up', r.email, r.first_name, d.follow_up_subject, d.follow_up_body,
                    now() + make_interval(days => public.billing_setting_num('lead_follow_up_days')::int))
            on conflict do nothing;
          end if;
        end if;
      end if;
      r := null;
    elsif v_status = 'failed' then
      update public.outreach_recipients set status = 'failed', error = left(coalesce(e ->> 'error', 'Not accepted'), 300) where id = (e ->> 'id')::uuid and status = 'sending';
      if found then v_failed := v_failed + 1; end if;
    elsif v_status = 'retry' then
      update public.outreach_recipients set status = case when attempts >= 3 then 'failed' else 'queued' end, claimed_at = null, error = left(coalesce(e ->> 'error', 'Provider busy'), 300)
       where id = (e ->> 'id')::uuid and status = 'sending';
      if found then v_retry := v_retry + 1; end if;
    else
      raise exception 'invalid_value' using errcode = '22023';
    end if;
  end loop;
  if v_sent > 0 then perform public.collab_usage_bump('outreach_emails', v_sent); end if;
  perform public.outreach_close_finished();
  return jsonb_build_object('sent', v_sent, 'failed', v_failed, 'retry', v_retry);
end $$;

-- 5. What comes back -------------------------------------------------------------------------------------------------------------

-- An event from Resend's webhook for an email it accepted: delivered, bounced (permanent only) or complained. Unknown ids are ignored.
create or replace function public.outreach_provider_event(p_provider_id text, p_type text, p_permanent boolean default true)
returns boolean language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.outreach_recipients%rowtype;
begin
  select * into r from public.outreach_recipients where provider_id = left(coalesce(p_provider_id, ''), 200);
  if not found then return false; end if;
  if p_type = 'delivered' then
    update public.outreach_recipients set delivered_at = coalesce(delivered_at, now()) where id = r.id;
  elsif p_type = 'bounced' and coalesce(p_permanent, true) then
    update public.outreach_recipients set bounced_at = coalesce(bounced_at, now()) where id = r.id;
    insert into public.email_suppressions (email, reason, note) values (r.email, 'bounced', 'Resend reported a permanent bounce') on conflict (email) do nothing;
    update public.outreach_recipients set status = 'skipped', skip_reason = 'bounced' where lead_id = r.lead_id and status = 'queued';
  elsif p_type = 'complained' then
    update public.outreach_recipients set complained_at = coalesce(complained_at, now()) where id = r.id;
    insert into public.email_suppressions (email, reason, note) values (r.email, 'complained', 'Marked as spam') on conflict (email) do nothing;
    update public.outreach_recipients set status = 'skipped', skip_reason = 'complained' where lead_id = r.lead_id and status = 'queued';
  end if;
  return true;
end $$;

-- A reply in the support inbox from someone who got outreach stops their follow-up.
create or replace function public.outreach_note_reply() returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.direction = 'in' then
    update public.outreach_recipients set replied_at = coalesce(replied_at, new.created_at)
     where email = lower(new.from_email) and status = 'sent' and step = 'first' and replied_at is null and sent_at < new.created_at;
    update public.outreach_recipients set status = 'skipped', skip_reason = 'replied' where email = lower(new.from_email) and status = 'queued' and step = 'follow_up';
  end if;
  return new;
end $$;
create trigger support_messages_outreach_reply after insert on public.support_messages for each row execute function public.outreach_note_reply();

-- Unsubscribing: the same pages and one-click address as product news. For an outreach token, the address goes on the suppression
-- list for good and nothing more is sent to it; the answer then carries kind 'outreach' (product news answers stay as they were).
create or replace function public.email_unsubscribe_info(p_token text)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(
    (select jsonb_build_object('email', r.email,
                               'unsubscribed', coalesce((select not np.news_email from public.notification_preferences np where np.user_id = r.user_id), false))
       from (select user_id, email from public.broadcast_recipients where token = p_token
             union all
             select user_id, email from public.lifecycle_sends where token = p_token) r
      where p_token ~ '^[0-9a-f]{64}$' limit 1),
    (select jsonb_build_object('email', o.email, 'kind', 'outreach', 'unsubscribed', exists (select 1 from public.email_suppressions s where s.email = o.email))
       from public.outreach_recipients o where o.token = p_token and p_token ~ '^[0-9a-f]{64}$' limit 1))
$$;

create or replace function public.email_unsubscribe(p_token text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_user uuid; v_email text; o public.outreach_recipients%rowtype;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into o from public.outreach_recipients where token = p_token;
  if found then
    insert into public.email_suppressions (email, reason, note) values (o.email, 'unsubscribed', 'Unsubscribe link in an outreach email') on conflict (email) do nothing;
    update public.outreach_recipients set unsubscribed_at = coalesce(unsubscribed_at, now()) where id = o.id;
    update public.outreach_recipients set status = 'skipped', skip_reason = 'unsubscribed' where email = o.email and status = 'queued';
    return jsonb_build_object('email', o.email, 'unsubscribed', true, 'kind', 'outreach');
  end if;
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

-- 6. Privileges ------------------------------------------------------------------------------------------------------------------

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public'
              and (p.proname like 'outreach\_%' or p.proname like 'admin\_outreach%' or p.proname like 'email\_unsubscribe%' or p.proname = 'collab_email_quota')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
