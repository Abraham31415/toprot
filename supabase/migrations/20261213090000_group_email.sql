-- Group email from the admin console, and support replies sent from the address the person wrote to.
--
-- Replies: a conversation remembers which address it came in on (support@, hello@, billing@). admin_support_begin_send now takes the
-- list of addresses the server may send from (p_from_options) and replies from the conversation's own address when it is one of them,
-- otherwise from p_from. It returns the address it chose.
--
-- Group email ("broadcasts"): an administrator writes one message for everyone, everyone on a plan, or chosen people. Saving a draft
-- takes a snapshot of the recipients; starting the send takes it again and must match the count the administrator confirmed, so
-- nobody is emailed who was not on the screen. Each person gets their own email (no shared To line).
--   * kind 'news': product news. People who turned off product news (notification_preferences.news_email) are skipped, and every
--     email carries a personal unsubscribe link and the List-Unsubscribe headers.
--   * kind 'service': notices about the service or the account. Sent to everyone in the audience, without an unsubscribe link.
-- Suspended accounts and addresses that were never confirmed are always skipped. Sending shares the Resend quota with the other
-- email (collab_email_quota): broadcast_claim hands out only what is left today, and the daily job (/api/email/broadcasts) sends the
-- rest on the following days. Only an accepted send counts as sent.

insert into public.billing_settings (key, value_num, description) values
  ('broadcast_max_recipients', 5000, 'Most people one group email may go to.'),
  ('broadcast_sends_per_day', 10, 'Most group emails one administrator may start in 24 hours.'),
  ('broadcast_tests_per_hour', 20, 'Most group email test copies one administrator may send per hour.')
on conflict (key) do nothing;

-- 1. Replies from the address the person wrote to ------------------------------------------------------------------------------

drop function public.admin_support_begin_send(uuid, uuid, text, text, text, text, text);
create function public.admin_support_begin_send(p_actor uuid, p_thread uuid, p_to text, p_subject text, p_body text, p_from text, p_ip text default null,
                                                p_from_options text[] default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  t public.support_threads%rowtype; v_last public.support_messages%rowtype;
  v_body text := btrim(coalesce(p_body, ''), E' \t\r\n');
  v_from text := lower(btrim(coalesce(p_from, '')));
  v_options text[] := array(select lower(btrim(x)) from unnest(coalesce(p_from_options, '{}'::text[])) x where btrim(x) <> '');
  v_to text; v_subject text; v_user uuid; v_id uuid; v_refs text[] := '{}'; v_irt text;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'support.email', public.billing_setting_num('support_sends_per_hour')::int);
  if (public.collab_email_quota() ->> 'blocked')::boolean then raise exception 'email_quota_reached' using errcode = 'P0001'; end if;
  if length(v_body) < 1 or length(v_body) > 20000 then raise exception 'invalid_body' using errcode = '22023'; end if;
  if v_from !~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$' or (cardinality(v_options) > 0 and v_from <> all(v_options)) then
    raise exception 'invalid_sender' using errcode = '22023';
  end if;

  if p_thread is not null then
    select * into t from public.support_threads where id = p_thread for update;
    if not found then raise exception 'unknown_thread' using errcode = 'P0002'; end if;
    -- Answer from the address the person wrote to, when the server may send from it.
    if lower(coalesce(t.mailbox, '')) = any(v_options) then v_from := lower(t.mailbox); end if;
    v_to := t.contact_email;
    v_subject := case when t.subject ~* '^\s*re\s*:' then t.subject else 'Re: ' || t.subject end;
    select * into v_last from public.support_messages where thread_id = t.id and direction = 'in' order by created_at desc, id desc limit 1;
    if v_last.message_id is not null then
      v_irt := v_last.message_id;
      v_refs := v_last.refs || v_last.message_id;
      v_refs := v_refs[greatest(cardinality(v_refs) - 19, 1):];
    end if;
  else
    v_to := lower(btrim(coalesce(p_to, '')));
    if v_to !~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$' then raise exception 'invalid_recipient' using errcode = '22023'; end if;
    v_subject := btrim(coalesce(p_subject, ''));
    if length(v_subject) < 1 or length(v_subject) > 200 then raise exception 'invalid_subject' using errcode = '22023'; end if;
    select id into v_user from auth.users where lower(email) = v_to order by created_at limit 1;
    insert into public.support_threads (subject, subject_key, contact_email, mailbox, user_id)
    values (v_subject, public.support_subject_key(v_subject), v_to, v_from, v_user)
    returning * into t;
  end if;

  insert into public.support_messages (thread_id, direction, from_email, to_email, subject, body, in_reply_to, refs, sent_by, delivery_status)
  values (t.id, 'out', v_from, v_to, v_subject, v_body, v_irt, v_refs, p_actor, 'sending')
  returning id into v_id;
  update public.support_threads set message_count = message_count + 1, last_message_at = now(), last_direction = 'out', unread = false where id = t.id;
  perform public.admin_audit_write(p_actor, 'support.email', 'support_thread', t.id::text, null,
                                   jsonb_build_object('message_id', v_id, 'from', v_from, 'to', v_to, 'subject', left(v_subject, 120)), p_ip);

  return jsonb_build_object('message_id', v_id, 'thread_id', t.id, 'from', v_from, 'to', v_to, 'subject', v_subject, 'in_reply_to', v_irt,
    'references', to_jsonb(v_refs),
    'quote', case when v_last.id is null then null
                  else jsonb_build_object('from', coalesce(coalesce(v_last.from_name, t.contact_name) || ' <' || v_last.from_email || '>', v_last.from_email),
                                          'at', v_last.created_at, 'body', left(v_last.body, 6000)) end);
end $$;

-- 2. The "product news" email choice --------------------------------------------------------------------------------------------

alter table public.notification_preferences add column news_email boolean not null default true;

create or replace function public.collab_prefs_get(p_actor uuid) returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$ select to_jsonb(coalesce((select p from public.notification_preferences p where p.user_id = p_actor),
                               row(p_actor, true, true, true, false, true, false, now(), true)::public.notification_preferences)) - 'user_id' - 'updated_at' $$;

create or replace function public.collab_prefs_set(p_actor uuid, p_prefs jsonb) returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare k text;
begin
  for k in select jsonb_object_keys(p_prefs) loop
    if k not in ('review_inapp', 'review_email', 'comment_inapp', 'comment_email', 'team_inapp', 'team_email', 'news_email') or jsonb_typeof(p_prefs -> k) <> 'boolean' then
      raise exception 'invalid_preference' using errcode = '22023';
    end if;
  end loop;
  insert into public.notification_preferences (user_id) values (p_actor) on conflict do nothing;
  update public.notification_preferences set
    review_inapp = coalesce((p_prefs ->> 'review_inapp')::boolean, review_inapp), review_email = coalesce((p_prefs ->> 'review_email')::boolean, review_email),
    comment_inapp = coalesce((p_prefs ->> 'comment_inapp')::boolean, comment_inapp), comment_email = coalesce((p_prefs ->> 'comment_email')::boolean, comment_email),
    team_inapp = coalesce((p_prefs ->> 'team_inapp')::boolean, team_inapp), team_email = coalesce((p_prefs ->> 'team_email')::boolean, team_email),
    news_email = coalesce((p_prefs ->> 'news_email')::boolean, news_email), updated_at = now()
  where user_id = p_actor;
end $$;

-- 3. Tables ---------------------------------------------------------------------------------------------------------------------

create table public.broadcasts (
  id uuid primary key default gen_random_uuid(),
  subject text not null check (length(subject) between 1 and 200),
  body text not null check (length(body) between 1 and 20000),
  kind text not null check (kind in ('news', 'service')),
  audience jsonb not null,
  audience_label text not null default '',
  status text not null default 'draft' check (status in ('draft', 'sending', 'sent', 'cancelled')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_by uuid references auth.users (id) on delete set null,
  started_at timestamptz,
  finished_at timestamptz,
  test_sent_at timestamptz,
  test_sent_to text
);
create index broadcasts_status_idx on public.broadcasts (status, started_at);
create index broadcasts_created_idx on public.broadcasts (created_at desc);
create index broadcasts_created_by_idx on public.broadcasts (created_by);
create index broadcasts_started_by_idx on public.broadcasts (started_by);

create table public.broadcast_recipients (
  id uuid primary key default gen_random_uuid(),
  broadcast_id uuid not null references public.broadcasts (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  email text not null check (email = lower(email)),
  name text,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  skip_reason text check (skip_reason in ('unsubscribed', 'suspended', 'unconfirmed', 'cancelled')),
  -- The personal unsubscribe link. 244 random bits; never shown in the console.
  token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  attempts int not null default 0,
  claimed_at timestamptz,
  sent_at timestamptz,
  provider_id text,
  error text,
  unsubscribed_at timestamptz,
  constraint broadcast_recipients_unique_email unique (broadcast_id, email),
  constraint broadcast_recipients_skip_reason check ((status = 'skipped') = (skip_reason is not null))
);
create index broadcast_recipients_queue_idx on public.broadcast_recipients (broadcast_id, status);
create index broadcast_recipients_sending_idx on public.broadcast_recipients (claimed_at) where status = 'sending';
create index broadcast_recipients_user_idx on public.broadcast_recipients (user_id);

alter table public.broadcasts enable row level security;
alter table public.broadcast_recipients enable row level security;
revoke all on table public.broadcasts from public, anon, authenticated;
revoke all on table public.broadcast_recipients from public, anon, authenticated;

-- Group email shares the Resend quota with the other email.
alter table public.collab_usage drop constraint collab_usage_metric_check;
alter table public.collab_usage add constraint collab_usage_metric_check
  check (metric in ('emails_sent', 'emails_failed', 'emails_throttled', 'messages_sent', 'realtime_joins', 'invitation_emails', 'support_emails', 'broadcast_emails'));

create or replace function public.collab_email_quota() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_day bigint; v_month bigint; v_dl numeric := public.billing_setting_num('collab_resend_daily_limit'); v_ml numeric := public.billing_setting_num('collab_resend_monthly_limit');
begin
  select coalesce(sum(count), 0) into v_day from public.collab_usage
   where metric in ('emails_sent', 'invitation_emails', 'support_emails', 'broadcast_emails') and day = (now() at time zone 'UTC')::date;
  select coalesce(sum(count), 0) into v_month from public.collab_usage
   where metric in ('emails_sent', 'invitation_emails', 'support_emails', 'broadcast_emails') and day >= date_trunc('month', now() at time zone 'UTC')::date;
  return jsonb_build_object('day_used', v_day, 'day_limit', v_dl, 'month_used', v_month, 'month_limit', v_ml, 'blocked', v_day >= v_dl or v_month >= v_ml,
    'realtime_joins_today', (select coalesce(sum(count), 0) from public.collab_usage where metric = 'realtime_joins' and day = (now() at time zone 'UTC')::date));
end $$;

-- 4. Helpers --------------------------------------------------------------------------------------------------------------------

create or replace function public.broadcast_counts(p_id uuid) returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'total', count(*), 'queued', count(*) filter (where status = 'queued'), 'sending', count(*) filter (where status = 'sending'),
    'sent', count(*) filter (where status = 'sent'), 'failed', count(*) filter (where status = 'failed'), 'skipped', count(*) filter (where status = 'skipped'),
    'unsubscribed', count(*) filter (where skip_reason = 'unsubscribed'), 'suspended', count(*) filter (where skip_reason = 'suspended'),
    'unconfirmed', count(*) filter (where skip_reason = 'unconfirmed'), 'cancelled', count(*) filter (where skip_reason = 'cancelled'),
    'unsubscribed_after', count(*) filter (where unsubscribed_at is not null))
  from public.broadcast_recipients where broadcast_id = p_id
$$;

-- Rebuilds the recipient list of a draft from its audience. Raises when more people would be emailed than the setting allows.
create or replace function public.broadcast_snapshot(p_id uuid) returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare b public.broadcasts%rowtype; v_type text; v_plan text; v_ids uuid[] := '{}';
begin
  select * into b from public.broadcasts where id = p_id for update;
  if not found then raise exception 'unknown_broadcast' using errcode = 'P0002'; end if;
  v_type := b.audience ->> 'type';
  v_plan := b.audience ->> 'plan';
  if v_type = 'users' then v_ids := array(select x::uuid from jsonb_array_elements_text(b.audience -> 'users') x); end if;

  delete from public.broadcast_recipients where broadcast_id = p_id;
  insert into public.broadcast_recipients (broadcast_id, user_id, email, name, status, skip_reason)
  select distinct on (lower(u.email)) p_id, u.id, lower(u.email), nullif(btrim(pr.full_name), ''),
         case when r.reason is null then 'queued' else 'skipped' end, r.reason
    from auth.users u
    left join public.profiles pr on pr.id = u.id
    cross join lateral (select case
        when exists (select 1 from public.account_suspensions s where s.user_id = u.id) then 'suspended'
        when u.email_confirmed_at is null then 'unconfirmed'
        when b.kind = 'news' and exists (select 1 from public.notification_preferences np where np.user_id = u.id and not np.news_email) then 'unsubscribed'
      end as reason) r
   where u.email ~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$'
     and case v_type when 'all' then true
                     when 'plan' then public.billing_user_plan(u.id) = v_plan
                     when 'users' then u.id = any(v_ids)
                     else false end
   order by lower(u.email), u.created_at;

  if (select count(*) from public.broadcast_recipients where broadcast_id = p_id and status = 'queued') > public.billing_setting_num('broadcast_max_recipients') then
    raise exception 'too_many_recipients' using errcode = 'P0001';
  end if;
  return public.broadcast_counts(p_id);
end $$;

-- A broadcast with nobody left to send to is finished.
create or replace function public.broadcast_close_finished() returns void language sql security definer set search_path = public, pg_temp
as $$
  update public.broadcasts b set status = 'sent', finished_at = now(), updated_at = now()
   where b.status = 'sending' and not exists (select 1 from public.broadcast_recipients r where r.broadcast_id = b.id and r.status in ('queued', 'sending'))
$$;

-- 5. Administrators: drafts, tests, sending, cancelling ------------------------------------------------------------------------

create or replace function public.admin_broadcast_save(p_actor uuid, p_id uuid, p_subject text, p_body text, p_kind text, p_audience jsonb, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_subject text := btrim(coalesce(p_subject, ''));
  v_body text := btrim(coalesce(p_body, ''), E' \t\r\n');
  v_type text := p_audience ->> 'type';
  v_plan text := p_audience ->> 'plan';
  v_audience jsonb; v_label text; v_id uuid := p_id; v_n int;
begin
  perform public.admin_assert(p_actor, true);
  if length(v_subject) < 1 or length(v_subject) > 200 then raise exception 'invalid_subject' using errcode = '22023'; end if;
  if length(v_body) < 1 or length(v_body) > 20000 then raise exception 'invalid_body' using errcode = '22023'; end if;
  if p_kind is null or p_kind not in ('news', 'service') then raise exception 'invalid_value' using errcode = '22023'; end if;

  if v_type = 'all' then
    v_audience := jsonb_build_object('type', 'all'); v_label := 'Everyone';
  elsif v_type = 'plan' and v_plan in ('free', 'pro', 'team') then
    v_audience := jsonb_build_object('type', 'plan', 'plan', v_plan); v_label := 'Everyone on the ' || initcap(v_plan) || ' plan';
  elsif v_type = 'users' and jsonb_typeof(p_audience -> 'users') = 'array' then
    if exists (select 1 from jsonb_array_elements(p_audience -> 'users') x
                where jsonb_typeof(x) <> 'string' or (x #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
      raise exception 'invalid_audience' using errcode = '22023';
    end if;
    select count(distinct x), jsonb_agg(distinct lower(x)) into v_n, v_audience from jsonb_array_elements_text(p_audience -> 'users') x;
    if v_n < 1 or v_n > public.billing_setting_num('broadcast_max_recipients') then raise exception 'invalid_audience' using errcode = '22023'; end if;
    v_audience := jsonb_build_object('type', 'users', 'users', v_audience);
    v_label := case when v_n = 1 then '1 chosen person' else v_n || ' chosen people' end;
  else
    raise exception 'invalid_audience' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.broadcasts (subject, body, kind, audience, audience_label, created_by)
    values (v_subject, v_body, p_kind, v_audience, v_label, p_actor) returning id into v_id;
  else
    update public.broadcasts set subject = v_subject, body = v_body, kind = p_kind, audience = v_audience, audience_label = v_label, updated_at = now(),
                                 test_sent_at = null, test_sent_to = null
     where id = v_id and status = 'draft';
    if not found then raise exception 'not_a_draft' using errcode = 'P0001'; end if;
  end if;
  return jsonb_build_object('id', v_id) || public.broadcast_snapshot(v_id);
end $$;

create or replace function public.admin_broadcast_delete(p_actor uuid, p_id uuid, p_ip text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor, true);
  delete from public.broadcasts where id = p_id and status = 'draft';
  if not found then raise exception 'not_a_draft' using errcode = 'P0001'; end if;
end $$;

create or replace function public.admin_broadcasts(p_actor uuid, p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return jsonb_build_object(
    'total', (select count(*) from public.broadcasts),
    'quota', public.collab_email_quota(),
    'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from (
       select b.id, b.subject, b.kind, b.status, b.audience_label, b.created_at, b.started_at, b.finished_at,
              (select email from auth.users where id = b.created_by) as created_by_email, public.broadcast_counts(b.id) as counts
         from public.broadcasts b order by b.created_at desc
        limit greatest(least(coalesce(p_limit, 50), 100), 1) offset greatest(coalesce(p_offset, 0), 0)) r), '[]'::jsonb));
end $$;

-- One broadcast with its counts and up to p_limit recipients (all of them, or one status: queued, sent, failed, skipped).
create or replace function public.admin_broadcast(p_actor uuid, p_id uuid, p_status text default null, p_limit int default 200)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare b public.broadcasts%rowtype;
begin
  perform public.admin_assert(p_actor);
  select * into b from public.broadcasts where id = p_id;
  if not found then return null; end if;
  return jsonb_build_object(
    'broadcast', jsonb_build_object('id', b.id, 'subject', b.subject, 'body', b.body, 'kind', b.kind, 'audience', b.audience, 'audience_label', b.audience_label,
                                    'status', b.status, 'created_at', b.created_at, 'updated_at', b.updated_at, 'started_at', b.started_at, 'finished_at', b.finished_at,
                                    'test_sent_at', b.test_sent_at, 'test_sent_to', b.test_sent_to,
                                    'created_by_email', (select email from auth.users where id = b.created_by),
                                    'started_by_email', (select email from auth.users where id = b.started_by)),
    'counts', public.broadcast_counts(b.id),
    'quota', public.collab_email_quota(),
    'recipients', coalesce((select jsonb_agg(to_jsonb(r) order by r.ord, r.email) from (
       select br.user_id, br.email, br.name, br.status, br.skip_reason, br.sent_at, br.error, br.unsubscribed_at,
              case br.status when 'failed' then 0 when 'sending' then 1 when 'queued' then 2 when 'sent' then 3 else 4 end as ord
         from public.broadcast_recipients br
        where br.broadcast_id = b.id and (p_status is null or br.status = p_status or (p_status = 'queued' and br.status = 'sending'))
        order by ord, br.email limit greatest(least(coalesce(p_limit, 200), 1000), 1)) r), '[]'::jsonb));
end $$;

-- Everyone who can be chosen as a recipient, newest first, for the picker on the compose page.
create or replace function public.admin_broadcast_people(p_actor uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from (
    select u.id, lower(u.email) as email, nullif(btrim(pr.full_name), '') as name, public.billing_user_plan(u.id) as plan, u.created_at,
           exists (select 1 from public.account_suspensions s where s.user_id = u.id) as suspended,
           u.email_confirmed_at is null as unconfirmed,
           coalesce((select not np.news_email from public.notification_preferences np where np.user_id = u.id), false) as no_news
      from auth.users u left join public.profiles pr on pr.id = u.id
     where u.email ~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$'
     order by u.created_at desc
     limit public.billing_setting_num('broadcast_max_recipients')::int) r), '[]'::jsonb);
end $$;

-- A test copy to the administrator themself. Returns what the server needs to send it; admin_broadcast_test_done records the result.
create or replace function public.admin_broadcast_test(p_actor uuid, p_id uuid, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare b public.broadcasts%rowtype; v_email text; v_name text;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'broadcast.test', public.billing_setting_num('broadcast_tests_per_hour')::int);
  if (public.collab_email_quota() ->> 'blocked')::boolean then raise exception 'email_quota_reached' using errcode = 'P0001'; end if;
  select * into b from public.broadcasts where id = p_id;
  if not found then raise exception 'unknown_broadcast' using errcode = 'P0002'; end if;
  if b.status <> 'draft' then raise exception 'not_a_draft' using errcode = 'P0001'; end if;
  select lower(u.email), nullif(btrim(pr.full_name), '') into v_email, v_name from auth.users u left join public.profiles pr on pr.id = u.id where u.id = p_actor;
  if v_email is null then raise exception 'invalid_recipient' using errcode = '22023'; end if;
  perform public.admin_audit_write(p_actor, 'broadcast.test', 'broadcast', b.id::text, null, jsonb_build_object('to', v_email, 'subject', left(b.subject, 120)), p_ip);
  return jsonb_build_object('to', v_email, 'name', v_name, 'subject', b.subject, 'body', b.body, 'kind', b.kind);
end $$;

create or replace function public.admin_broadcast_test_done(p_actor uuid, p_id uuid, p_accepted boolean)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor, true);
  if not p_accepted then return; end if;
  update public.broadcasts set test_sent_at = now(), test_sent_to = (select lower(email) from auth.users where id = p_actor) where id = p_id and status = 'draft';
  perform public.collab_usage_bump('broadcast_emails', 1);
end $$;

-- Starts sending. The recipient list is taken again now and must have exactly p_expected people, the number the administrator saw
-- and confirmed; otherwise nothing is sent and the page shows the new number.
create or replace function public.admin_broadcast_start(p_actor uuid, p_id uuid, p_expected int, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare b public.broadcasts%rowtype; v_counts jsonb; v_n int;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'broadcast.send', public.billing_setting_num('broadcast_sends_per_day')::int, interval '24 hours');
  select * into b from public.broadcasts where id = p_id for update;
  if not found then raise exception 'unknown_broadcast' using errcode = 'P0002'; end if;
  if b.status <> 'draft' then raise exception 'not_a_draft' using errcode = 'P0001'; end if;
  v_counts := public.broadcast_snapshot(p_id);
  v_n := (v_counts ->> 'queued')::int;
  if v_n = 0 then raise exception 'no_recipients' using errcode = 'P0001'; end if;
  if p_expected is distinct from v_n then raise exception 'audience_changed' using errcode = 'P0001'; end if;
  update public.broadcasts set status = 'sending', started_at = now(), started_by = p_actor, updated_at = now() where id = p_id;
  perform public.admin_audit_write(p_actor, 'broadcast.send', 'broadcast', b.id::text, null,
    jsonb_build_object('subject', left(b.subject, 120), 'kind', b.kind, 'audience', b.audience_label, 'recipients', v_n, 'skipped', (v_counts ->> 'skipped')::int), p_ip);
  return v_counts;
end $$;

-- Stops a send that is still going: nobody still waiting gets it. Emails already handed to the provider are not recalled.
create or replace function public.admin_broadcast_cancel(p_actor uuid, p_id uuid, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_n int;
begin
  perform public.admin_assert(p_actor, true);
  update public.broadcasts set status = 'cancelled', finished_at = now(), updated_at = now() where id = p_id and status = 'sending';
  if not found then raise exception 'not_sending' using errcode = 'P0001'; end if;
  update public.broadcast_recipients set status = 'skipped', skip_reason = 'cancelled' where broadcast_id = p_id and status = 'queued';
  get diagnostics v_n = row_count;
  perform public.admin_audit_write(p_actor, 'broadcast.cancel', 'broadcast', p_id::text, null, jsonb_build_object('not_sent', v_n), p_ip);
  return public.broadcast_counts(p_id);
end $$;

-- 6. Sending (server only) ------------------------------------------------------------------------------------------------------

-- Hands out the next recipients, as many as the shared quota still allows today and this month, and marks them 'sending'. People
-- who were suspended or turned off product news since the draft was saved are skipped here. Claims left 'sending' for 15 minutes
-- (the server stopped half-way) go back to the queue, up to 3 attempts.
create or replace function public.broadcast_claim(p_limit int default 100)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare q jsonb; v_room int; r record; v_rows jsonb := '[]'::jsonb; v_ids uuid[] := '{}';
begin
  update public.broadcast_recipients set status = 'queued', claimed_at = null
   where status = 'sending' and claimed_at < now() - interval '15 minutes' and attempts < 3;
  update public.broadcast_recipients set status = 'failed', error = 'Gave up after 3 attempts'
   where status = 'sending' and claimed_at < now() - interval '15 minutes' and attempts >= 3;
  perform public.broadcast_close_finished();

  q := public.collab_email_quota();
  if (q ->> 'blocked')::boolean then return jsonb_build_object('broadcasts', '{}'::jsonb, 'recipients', v_rows, 'quota_left', 0); end if;
  v_room := least(greatest(coalesce(p_limit, 100), 0), 100,
                  ((q ->> 'day_limit')::numeric - (q ->> 'day_used')::numeric)::int,
                  ((q ->> 'month_limit')::numeric - (q ->> 'month_used')::numeric)::int)
            - (select count(*)::int from public.broadcast_recipients where status = 'sending');

  if v_room > 0 then
    for r in select br.id, br.email, br.name, br.token, br.user_id, b.id as bid, b.kind
               from public.broadcast_recipients br join public.broadcasts b on b.id = br.broadcast_id
              where b.status = 'sending' and br.status = 'queued'
              order by b.started_at, br.email
              limit v_room
                for update of br skip locked
    loop
      if exists (select 1 from public.account_suspensions s where s.user_id = r.user_id) then
        update public.broadcast_recipients set status = 'skipped', skip_reason = 'suspended' where id = r.id; continue;
      end if;
      if r.kind = 'news' and exists (select 1 from public.notification_preferences np where np.user_id = r.user_id and not np.news_email) then
        update public.broadcast_recipients set status = 'skipped', skip_reason = 'unsubscribed' where id = r.id; continue;
      end if;
      update public.broadcast_recipients set status = 'sending', claimed_at = now(), attempts = attempts + 1 where id = r.id;
      v_ids := v_ids || r.bid;
      v_rows := v_rows || jsonb_build_array(jsonb_build_object('id', r.id, 'broadcast_id', r.bid, 'email', r.email, 'name', r.name, 'token', r.token));
    end loop;
    perform public.broadcast_close_finished();
  end if;

  return jsonb_build_object(
    'recipients', v_rows,
    'broadcasts', coalesce((select jsonb_object_agg(b.id, jsonb_build_object('subject', b.subject, 'body', b.body, 'kind', b.kind))
                              from public.broadcasts b where b.id = any(v_ids)), '{}'::jsonb),
    'quota_left', greatest(v_room - jsonb_array_length(v_rows), 0));
end $$;

-- Records what the provider said for each claimed recipient: [{id, status: sent|failed|retry, provider_id, error}]. 'retry' puts the
-- person back in the queue (provider busy or quota reached), unless they have had 3 attempts.
create or replace function public.broadcast_finish(p_results jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare e jsonb; v_status text; v_id uuid; v_sent int := 0; v_failed int := 0; v_retry int := 0;
begin
  if jsonb_typeof(p_results) <> 'array' then raise exception 'invalid_value' using errcode = '22023'; end if;
  for e in select x from jsonb_array_elements(p_results) x loop
    v_status := e ->> 'status';
    v_id := (e ->> 'id')::uuid;
    if v_status = 'sent' then
      update public.broadcast_recipients set status = 'sent', sent_at = now(), provider_id = left(e ->> 'provider_id', 200), error = null
       where id = v_id and status = 'sending';
      if found then v_sent := v_sent + 1; end if;
    elsif v_status = 'failed' then
      update public.broadcast_recipients set status = 'failed', error = left(coalesce(e ->> 'error', 'Not accepted'), 300) where id = v_id and status = 'sending';
      if found then v_failed := v_failed + 1; end if;
    elsif v_status = 'retry' then
      update public.broadcast_recipients set status = case when attempts >= 3 then 'failed' else 'queued' end, claimed_at = null,
                                             error = left(coalesce(e ->> 'error', 'Provider busy'), 300)
       where id = v_id and status = 'sending';
      if found then v_retry := v_retry + 1; end if;
    else
      raise exception 'invalid_value' using errcode = '22023';
    end if;
  end loop;
  if v_sent > 0 then perform public.collab_usage_bump('broadcast_emails', v_sent); end if;
  perform public.broadcast_close_finished();
  return jsonb_build_object('sent', v_sent, 'failed', v_failed, 'retry', v_retry);
end $$;

-- 7. Unsubscribing (the public link in each product news email) -----------------------------------------------------------------

create or replace function public.email_unsubscribe_info(p_token text)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('email', r.email,
                            'unsubscribed', coalesce((select not np.news_email from public.notification_preferences np where np.user_id = r.user_id), false))
    from public.broadcast_recipients r
   where p_token ~ '^[0-9a-f]{64}$' and r.token = p_token
$$;

create or replace function public.email_unsubscribe(p_token text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.broadcast_recipients%rowtype;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into r from public.broadcast_recipients where token = p_token;
  if not found then return null; end if;
  if r.user_id is not null and exists (select 1 from public.profiles where id = r.user_id) then
    insert into public.notification_preferences (user_id) values (r.user_id) on conflict do nothing;
    update public.notification_preferences set news_email = false, updated_at = now() where user_id = r.user_id;
  end if;
  update public.broadcast_recipients set unsubscribed_at = coalesce(unsubscribed_at, now()) where id = r.id;
  return jsonb_build_object('email', r.email, 'unsubscribed', true);
end $$;

-- 8. The Resend allowance and the group email size can be changed in Settings (same function as before, three more keys) ----------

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
                     'collab_resend_daily_limit', 'collab_resend_monthly_limit', 'broadcast_max_recipients');
    if not v_ok then raise exception 'setting_not_editable' using errcode = 'P0001'; end if;
    if p_key = 'payment_fee_pct' and p_value > 30 then raise exception 'invalid_value' using errcode = 'P0001'; end if;
    if p_key in ('collab_resend_daily_limit', 'collab_resend_monthly_limit', 'broadcast_max_recipients') and (p_value < 1 or p_value > 10000000) then raise exception 'invalid_value' using errcode = 'P0001'; end if;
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

-- 9. Privileges -----------------------------------------------------------------------------------------------------------------
-- Nothing here is callable by the browser roles. Every function runs only with the server's service role key.

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public'
              and (p.proname like 'broadcast\_%' or p.proname like 'admin\_broadcast%' or p.proname like 'email\_unsubscribe%'
                   or p.proname = 'admin_support_begin_send' or p.proname = 'collab_email_quota')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
