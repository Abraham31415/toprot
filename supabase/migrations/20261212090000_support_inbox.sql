-- Support inbox in the admin console.
--
-- Email sent to support@toprot.org (or any other address routed to the Cloudflare Email Worker in workers/support-email) is copied
-- here by POST /api/support/inbound. Administrators read it at /admin/inbox and reply, or write to a user, from there. Replies go out
-- through Resend from SUPPORT_FROM_EMAIL.
--
-- Inbound mail is kept as plain text only: the server turns HTML into text and the console never renders it. Attachments are listed
-- (name, type, size) but not stored. The Worker also forwards every message to the owner's own mailbox, which keeps the original.
--
-- Threading: an inbound message joins a conversation when its In-Reply-To or References header names an earlier message of that
-- conversation, otherwise when the same sender wrote with the same subject (ignoring "Re:" and "Fwd:") within 60 days. Either way the
-- sender must be the conversation's own contact, so a forged header cannot put a stranger's message into someone else's conversation.
--
-- Sending is two steps, so the record never claims more than happened: admin_support_begin_send checks the limits, writes the audit
-- entry and records the message as 'sending'; the server calls Resend; admin_support_finish_send records the provider's answer. Only
-- 'provider_accepted' counts as sent, and it counts towards the shared Resend quota (collab_email_quota).

insert into public.billing_settings (key, value_num, description) values
  ('support_inbound_per_hour', 300, 'Most inbound support emails stored per hour. Beyond it they are refused; the copy in the forwarding mailbox is unaffected.'),
  ('support_sends_per_hour', 40, 'Most support emails one administrator may send per hour.')
on conflict (key) do nothing;

-- 1. Tables ---------------------------------------------------------------------------------------------------------------------

create table public.support_threads (
  id uuid primary key default gen_random_uuid(),
  subject text not null default '',
  subject_key text not null default '',
  contact_email text not null check (contact_email = lower(contact_email)),
  contact_name text,
  mailbox text,
  user_id uuid references auth.users (id) on delete set null,
  status text not null default 'open' check (status in ('open', 'closed', 'spam')),
  unread boolean not null default false,
  message_count int not null default 0,
  last_message_at timestamptz not null default now(),
  last_direction text check (last_direction in ('in', 'out')),
  created_at timestamptz not null default now()
);
create index support_threads_status_idx on public.support_threads (status, last_message_at desc);
create index support_threads_contact_idx on public.support_threads (contact_email, subject_key, last_message_at desc);
create index support_threads_user_idx on public.support_threads (user_id);

create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.support_threads (id) on delete cascade,
  direction text not null check (direction in ('in', 'out')),
  from_email text not null,
  from_name text,
  to_email text not null,
  subject text not null default '',
  body text not null default '',
  message_id text,
  in_reply_to text,
  refs text[] not null default '{}',
  attachments jsonb not null default '[]'::jsonb,
  truncated boolean not null default false,
  sent_by uuid references auth.users (id) on delete set null,
  delivery_status text check (delivery_status in ('sending', 'provider_accepted', 'failed', 'not_configured')),
  provider_id text,
  delivery_error text,
  created_at timestamptz not null default now(),
  constraint support_messages_delivery_only_outbound check ((direction = 'out') = (delivery_status is not null))
);
create index support_messages_thread_idx on public.support_messages (thread_id, created_at);
create unique index support_messages_inbound_mid_idx on public.support_messages (message_id) where direction = 'in' and message_id is not null;
create index support_messages_sent_by_idx on public.support_messages (sent_by);

alter table public.support_threads enable row level security;
alter table public.support_messages enable row level security;
revoke all on table public.support_threads from public, anon, authenticated;
revoke all on table public.support_messages from public, anon, authenticated;

-- 2. Helpers --------------------------------------------------------------------------------------------------------------------

-- "Re: Re: Fwd: Login problem " and "login problem" are the same conversation.
create or replace function public.support_subject_key(p_subject text) returns text language sql immutable
as $$ select btrim(regexp_replace(regexp_replace(lower(coalesce(p_subject, '')), '^(\s*(re|fwd?|aw|sv|antw|tr|rv)\s*(\[\d+\])?\s*:\s*)+', ''), '\s+', ' ', 'g')) $$;

-- 3. Inbound --------------------------------------------------------------------------------------------------------------------

-- Stores one inbound message, already parsed and reduced to text by the server. Called only by /api/support/inbound with the service
-- key, after the Worker's shared secret was checked. Safe to repeat: a Message-ID already stored returns the earlier record.
create or replace function public.support_ingest(p_msg jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_from text := lower(btrim(coalesce(p_msg ->> 'from_email', '')));
  v_name text := nullif(left(btrim(coalesce(p_msg ->> 'from_name', '')), 200), '');
  v_mailbox text := nullif(lower(left(btrim(coalesce(p_msg ->> 'mailbox', '')), 200)), '');
  v_mid text := nullif(left(btrim(coalesce(p_msg ->> 'message_id', '')), 300), '');
  v_irt text := nullif(left(btrim(coalesce(p_msg ->> 'in_reply_to', '')), 300), '');
  v_subject text := left(btrim(coalesce(p_msg ->> 'subject', '')), 300);
  v_key text := public.support_subject_key(v_subject);
  v_refs text[]; v_ids text[]; v_att jsonb;
  v_thread uuid; v_id uuid; v_user uuid;
begin
  if v_from !~ '^[^@\s<>]+@[^@\s<>]+$' then raise exception 'invalid_sender' using errcode = '22023'; end if;

  if v_mid is not null then
    select thread_id, id into v_thread, v_id from public.support_messages where direction = 'in' and message_id = v_mid;
    if found then return jsonb_build_object('thread_id', v_thread, 'message_id', v_id, 'duplicate', true); end if;
  end if;

  if (select count(*) from public.support_messages where direction = 'in' and created_at > now() - interval '1 hour')
     >= public.billing_setting_num('support_inbound_per_hour') then
    raise exception 'inbound_rate_limited' using errcode = 'P0001';
  end if;

  v_refs := array(
    select left(btrim(x.v), 300)
      from jsonb_array_elements_text(case when jsonb_typeof(p_msg -> 'references') = 'array' then p_msg -> 'references' else '[]'::jsonb end) as x(v)
     where btrim(x.v) <> '' limit 50);
  v_ids := v_refs || case when v_irt is null then '{}'::text[] else array[v_irt] end;
  v_att := case when jsonb_typeof(p_msg -> 'attachments') = 'array'
                then (select coalesce(jsonb_agg(jsonb_build_object('name', left(coalesce(a ->> 'name', ''), 200), 'type', left(coalesce(a ->> 'type', ''), 100),
                                                                   'size', coalesce((a ->> 'size')::bigint, 0))), '[]'::jsonb)
                        from (select a from jsonb_array_elements(p_msg -> 'attachments') as e(a) limit 50) s)
                else '[]'::jsonb end;

  if cardinality(v_ids) > 0 then
    select m.thread_id into v_thread
      from public.support_messages m join public.support_threads t on t.id = m.thread_id
     where m.direction = 'in' and m.message_id = any(v_ids) and t.contact_email = v_from
     order by m.created_at desc limit 1;
  end if;
  if v_thread is null and v_key <> '' then
    select id into v_thread from public.support_threads
     where contact_email = v_from and subject_key = v_key and last_message_at > now() - interval '60 days'
     order by last_message_at desc limit 1;
  end if;

  select id into v_user from auth.users where lower(email) = v_from order by created_at limit 1;
  if v_thread is null then
    insert into public.support_threads (subject, subject_key, contact_email, contact_name, mailbox, user_id)
    values (coalesce(nullif(v_subject, ''), '(no subject)'), v_key, v_from, v_name, v_mailbox, v_user)
    returning id into v_thread;
  end if;

  begin
    insert into public.support_messages (thread_id, direction, from_email, from_name, to_email, subject, body, message_id, in_reply_to, refs, attachments, truncated)
    values (v_thread, 'in', v_from, v_name, coalesce(v_mailbox, 'unknown'), v_subject, left(coalesce(p_msg ->> 'body', ''), 100000), v_mid, v_irt, v_refs, v_att,
            coalesce((p_msg ->> 'truncated')::boolean, false))
    returning id into v_id;
  exception when unique_violation then
    -- The same message arrived twice at once; the other copy won.
    select thread_id, id into v_thread, v_id from public.support_messages where direction = 'in' and message_id = v_mid;
    return jsonb_build_object('thread_id', v_thread, 'message_id', v_id, 'duplicate', true);
  end;

  -- A new message reopens a closed conversation. One marked as spam stays there.
  update public.support_threads
     set unread = true, message_count = message_count + 1, last_message_at = now(), last_direction = 'in',
         status = case when status = 'closed' then 'open' else status end,
         user_id = coalesce(user_id, v_user), contact_name = coalesce(contact_name, v_name)
   where id = v_thread;
  return jsonb_build_object('thread_id', v_thread, 'message_id', v_id, 'duplicate', false);
end $$;

-- 4. Reading --------------------------------------------------------------------------------------------------------------------

create or replace function public.admin_support_threads(p_actor uuid, p_status text default 'open', p_search text default null, p_user uuid default null,
                                                        p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_status text := case when p_status in ('open', 'closed', 'spam', 'all') then p_status else 'open' end;
  v_like text := case when nullif(btrim(coalesce(p_search, '')), '') is null then null
                      else '%' || replace(replace(replace(lower(left(btrim(p_search), 100)), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  v_total bigint; v_rows jsonb;
begin
  perform public.admin_assert(p_actor);
  with pick as (
    select t.* from public.support_threads t
     where (v_status = 'all' or t.status = v_status) and (p_user is null or t.user_id = p_user)
       and (v_like is null or t.contact_email like v_like escape '\' or lower(coalesce(t.contact_name, '')) like v_like escape '\'
            or lower(t.subject) like v_like escape '\'
            or exists (select 1 from public.support_messages m where m.thread_id = t.id and lower(m.body) like v_like escape '\')))
  select (select count(*) from pick),
         (select coalesce(jsonb_agg(to_jsonb(r) order by r.last_message_at desc), '[]'::jsonb) from (
            select t.id, t.subject, t.contact_email, t.contact_name, t.user_id, t.status, t.unread, t.message_count, t.last_message_at, t.last_direction, t.mailbox,
                   (select left(regexp_replace(m.body, '\s+', ' ', 'g'), 160) from public.support_messages m where m.thread_id = t.id order by m.created_at desc limit 1) as snippet,
                   (select m.delivery_status from public.support_messages m where m.thread_id = t.id and m.direction = 'out' order by m.created_at desc limit 1) as last_delivery
              from pick t
             order by t.last_message_at desc
             limit greatest(least(coalesce(p_limit, 50), 100), 1) offset greatest(coalesce(p_offset, 0), 0)) r)
    into v_total, v_rows;
  return jsonb_build_object('total', v_total, 'rows', v_rows, 'counts', (
    select jsonb_build_object('open', count(*) filter (where status = 'open'), 'closed', count(*) filter (where status = 'closed'),
                              'spam', count(*) filter (where status = 'spam'), 'unread', count(*) filter (where status = 'open' and unread))
      from public.support_threads where p_user is null or user_id = p_user));
end $$;

-- One conversation with all its messages. Opening it marks it read.
create or replace function public.admin_support_thread(p_actor uuid, p_thread uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare t public.support_threads%rowtype; v_user uuid;
begin
  perform public.admin_assert(p_actor);
  select * into t from public.support_threads where id = p_thread;
  if not found then return null; end if;
  if t.unread then update public.support_threads set unread = false where id = p_thread; end if;
  -- The sender may have registered after writing in.
  v_user := coalesce(t.user_id, (select id from auth.users where lower(email) = t.contact_email order by created_at limit 1));
  return jsonb_build_object(
    'thread', jsonb_build_object('id', t.id, 'subject', t.subject, 'contact_email', t.contact_email, 'contact_name', t.contact_name, 'mailbox', t.mailbox,
                                 'status', t.status, 'created_at', t.created_at, 'last_message_at', t.last_message_at, 'message_count', t.message_count),
    'user', (select jsonb_build_object('id', u.id, 'email', u.email, 'name', nullif(pr.full_name, ''))
               from auth.users u left join public.profiles pr on pr.id = u.id where u.id = v_user),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'direction', m.direction, 'from_email', m.from_email, 'from_name', m.from_name, 'to_email', m.to_email,
                                          'subject', m.subject, 'body', m.body, 'attachments', m.attachments, 'truncated', m.truncated, 'created_at', m.created_at,
                                          'delivery_status', m.delivery_status, 'delivery_error', m.delivery_error,
                                          'sent_by_email', (select email from auth.users where id = m.sent_by)) order by m.created_at, m.id)
        from public.support_messages m where m.thread_id = t.id), '[]'::jsonb));
end $$;

-- 5. Sending --------------------------------------------------------------------------------------------------------------------

-- Step one of sending: either a reply in a conversation (p_thread) or a new conversation with p_to and p_subject. Returns what the
-- server needs to send it, including the headers that keep the reply in the recipient's own thread and the message being answered.
create or replace function public.admin_support_begin_send(p_actor uuid, p_thread uuid, p_to text, p_subject text, p_body text, p_from text, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  t public.support_threads%rowtype; v_last public.support_messages%rowtype;
  v_body text := btrim(coalesce(p_body, ''), E' \t\r\n');
  v_from text := lower(btrim(coalesce(p_from, '')));
  v_to text; v_subject text; v_user uuid; v_id uuid; v_refs text[] := '{}'; v_irt text;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'support.email', public.billing_setting_num('support_sends_per_hour')::int);
  if (public.collab_email_quota() ->> 'blocked')::boolean then raise exception 'email_quota_reached' using errcode = 'P0001'; end if;
  if length(v_body) < 1 or length(v_body) > 20000 then raise exception 'invalid_body' using errcode = '22023'; end if;
  if v_from !~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$' then raise exception 'invalid_sender' using errcode = '22023'; end if;

  if p_thread is not null then
    select * into t from public.support_threads where id = p_thread for update;
    if not found then raise exception 'unknown_thread' using errcode = 'P0002'; end if;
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
                                   jsonb_build_object('message_id', v_id, 'to', v_to, 'subject', left(v_subject, 120)), p_ip);

  return jsonb_build_object('message_id', v_id, 'thread_id', t.id, 'to', v_to, 'subject', v_subject, 'in_reply_to', v_irt, 'references', to_jsonb(v_refs),
    'quote', case when v_last.id is null then null
                  else jsonb_build_object('from', coalesce(coalesce(v_last.from_name, t.contact_name) || ' <' || v_last.from_email || '>', v_last.from_email),
                                          'at', v_last.created_at, 'body', left(v_last.body, 6000)) end);
end $$;

-- Step two: what Resend said. Only the administrator who began the send can finish it, and only once.
create or replace function public.admin_support_finish_send(p_actor uuid, p_message uuid, p_status text, p_provider_id text default null, p_error text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor, true);
  if p_status not in ('provider_accepted', 'failed', 'not_configured') then raise exception 'invalid_value' using errcode = '22023'; end if;
  update public.support_messages set delivery_status = p_status, provider_id = left(p_provider_id, 200), delivery_error = left(p_error, 300)
   where id = p_message and direction = 'out' and sent_by = p_actor and delivery_status = 'sending';
  if found and p_status = 'provider_accepted' then perform public.collab_usage_bump('support_emails', 1); end if;
end $$;

-- Open, close or mark a conversation as spam (audited), or mark it unread again (not audited).
create or replace function public.admin_support_set_status(p_actor uuid, p_thread uuid, p_status text, p_ip text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor, true);
  if p_status not in ('open', 'closed', 'spam', 'unread') then raise exception 'invalid_value' using errcode = '22023'; end if;
  if p_status = 'unread' then
    update public.support_threads set unread = true where id = p_thread;
    if not found then raise exception 'unknown_thread' using errcode = 'P0002'; end if;
    return;
  end if;
  update public.support_threads set status = p_status, unread = case when p_status = 'open' then unread else false end where id = p_thread;
  if not found then raise exception 'unknown_thread' using errcode = 'P0002'; end if;
  perform public.admin_audit_write(p_actor, 'support.status', 'support_thread', p_thread::text, null, jsonb_build_object('status', p_status), p_ip);
end $$;

-- 6. Support email shares the Resend quota with collaboration email -------------------------------------------------------------

alter table public.collab_usage drop constraint collab_usage_metric_check;
alter table public.collab_usage add constraint collab_usage_metric_check
  check (metric in ('emails_sent', 'emails_failed', 'emails_throttled', 'messages_sent', 'realtime_joins', 'invitation_emails', 'support_emails'));

create or replace function public.collab_email_quota() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_day bigint; v_month bigint; v_dl numeric := public.billing_setting_num('collab_resend_daily_limit'); v_ml numeric := public.billing_setting_num('collab_resend_monthly_limit');
begin
  select coalesce(sum(count), 0) into v_day from public.collab_usage where metric in ('emails_sent', 'invitation_emails', 'support_emails') and day = (now() at time zone 'UTC')::date;
  select coalesce(sum(count), 0) into v_month from public.collab_usage where metric in ('emails_sent', 'invitation_emails', 'support_emails') and day >= date_trunc('month', now() at time zone 'UTC')::date;
  return jsonb_build_object('day_used', v_day, 'day_limit', v_dl, 'month_used', v_month, 'month_limit', v_ml, 'blocked', v_day >= v_dl or v_month >= v_ml,
    'realtime_joins_today', (select coalesce(sum(count), 0) from public.collab_usage where metric = 'realtime_joins' and day = (now() at time zone 'UTC')::date));
end $$;

-- 7. Privileges -----------------------------------------------------------------------------------------------------------------
-- Nothing here is callable by the browser roles. Every function runs only with the server's service role key.

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and (p.proname like 'support\_%' or p.proname like 'admin\_support\_%')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
