-- Files attached to emails sent from the admin inbox (the console and the admin inbox connector).
--
-- An administrator adds a file once: in the console (Inbox > Files for emails) or with the connector's add_attachment tool. The
-- bytes go to the private bucket support-files and the file is listed in support_files. It becomes 'ready' only after the server
-- has read it back from storage, checked its type from its first bytes, and recorded its size and SHA-256 (for a connector upload,
-- these must match what the caller declared).
--
-- Sending names files by id. admin_support_begin_send checks that each one is ready, allows at most 5 files and 15 MB together,
-- records their names, types and sizes on the message and in the audit entry, and returns their storage paths and SHA-256. The
-- server then reads the bytes again, refuses the send if any file no longer has that SHA-256, and only then asks Resend.
--
-- Safe to run more than once. Nothing here is readable by the browser roles. Uploading from the console uses a signed upload address made by the server.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('support-files', 'support-files', false, 10485760, array[
  'application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'text/plain', 'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'])
on conflict (id) do nothing;

insert into public.billing_settings (key, value_num, description) values
  ('support_file_uploads_per_hour', 30, 'Most files one administrator may add for emails per hour.')
on conflict (key) do nothing;

-- 1. The files ----------------------------------------------------------------------------------------------------------------

create table if not exists public.support_files (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  mime_type text not null check (length(mime_type) between 3 and 120),
  -- For a connector upload: what the caller declared, checked when the file is read back. For a console upload: set when checked.
  size bigint check (size is null or size between 1 and 10485760),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  storage_path text not null unique,
  source text not null check (source in ('console', 'connector')),
  status text not null default 'pending' check (status in ('pending', 'ready', 'deleted')),
  uploaded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  deleted_at timestamptz,
  constraint support_files_ready_checked check (status <> 'ready' or (size is not null and sha256 is not null))
);
create index if not exists support_files_status_idx on public.support_files (status, created_at desc);
create index if not exists support_files_uploaded_by_idx on public.support_files (uploaded_by);

alter table public.support_files enable row level security;
revoke all on table public.support_files from public, anon, authenticated;

create or replace function public.support_file_json(f public.support_files) returns jsonb language sql immutable set search_path = public, pg_temp
as $$ select jsonb_build_object('id', f.id, 'name', f.name, 'type', f.mime_type, 'size', f.size, 'sha256', f.sha256, 'path', f.storage_path,
                                'source', f.source, 'status', f.status, 'created_at', f.created_at, 'ready_at', f.ready_at) $$;

-- Starts a file: returns its id and the storage path the server makes a signed upload address for (or uploads to itself).
create or replace function public.admin_support_file_create(p_actor uuid, p_name text, p_type text, p_source text,
                                                            p_size bigint default null, p_sha256 text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_name text := btrim(coalesce(p_name, '')); v_id uuid := gen_random_uuid(); f public.support_files%rowtype;
begin
  perform public.admin_assert(p_actor, true);
  if (select count(*) from public.support_files where uploaded_by = p_actor and created_at > now() - interval '1 hour')
       >= public.billing_setting_num('support_file_uploads_per_hour')::int then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  if length(v_name) < 1 or length(v_name) > 120 or v_name ~ '[[:cntrl:]/\\]' then raise exception 'invalid_file_name' using errcode = '22023'; end if;
  if p_source not in ('console', 'connector') then raise exception 'invalid_value' using errcode = '22023'; end if;
  if p_size is not null and (p_size < 1 or p_size > 10485760) then raise exception 'file_too_large' using errcode = '22023'; end if;
  if p_sha256 is not null and lower(p_sha256) !~ '^[0-9a-f]{64}$' then raise exception 'invalid_value' using errcode = '22023'; end if;
  insert into public.support_files (id, name, mime_type, size, sha256, storage_path, source, uploaded_by)
  values (v_id, v_name, left(coalesce(p_type, ''), 120), p_size, lower(p_sha256), 'files/' || v_id::text, p_source, p_actor)
  returning * into f;
  return public.support_file_json(f);
end $$;

-- Marks a file ready once the server has read it back. A declared size and SHA-256 must match what was read.
create or replace function public.admin_support_file_ready(p_actor uuid, p_id uuid, p_size bigint, p_sha256 text, p_type text, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare f public.support_files%rowtype;
begin
  perform public.admin_assert(p_actor, true);
  select * into f from public.support_files where id = p_id for update;
  if not found or f.status = 'deleted' then raise exception 'unknown_file' using errcode = 'P0002'; end if;
  if f.status = 'ready' then return public.support_file_json(f); end if;
  if p_size is null or p_size < 1 or p_size > 10485760 then raise exception 'file_too_large' using errcode = '22023'; end if;
  if lower(coalesce(p_sha256, '')) !~ '^[0-9a-f]{64}$' then raise exception 'invalid_value' using errcode = '22023'; end if;
  if (f.size is not null and f.size <> p_size) or (f.sha256 is not null and f.sha256 <> lower(p_sha256)) then
    raise exception 'file_mismatch' using errcode = '22023';
  end if;
  update public.support_files set status = 'ready', size = p_size, sha256 = lower(p_sha256), mime_type = left(coalesce(nullif(p_type, ''), mime_type), 120), ready_at = now()
   where id = p_id returning * into f;
  perform public.admin_audit_write(p_actor, 'support.file_add', 'support_file', f.id::text, null,
                                   jsonb_build_object('name', f.name, 'type', f.mime_type, 'size', f.size, 'sha256', f.sha256, 'source', f.source), p_ip);
  return public.support_file_json(f);
end $$;

-- Files that can be attached, newest first, and files still waiting to be uploaded from the last day.
create or replace function public.admin_support_files(p_actor uuid, p_limit int default 50)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return coalesce((select jsonb_agg(public.support_file_json(f) order by f.created_at desc)
    from public.support_files f
   where f.id in (select x.id from public.support_files x
                   where x.status = 'ready' or (x.status = 'pending' and x.created_at > now() - interval '1 day')
                   order by x.created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200))), '[]'::jsonb);
end $$;

create or replace function public.admin_support_files_get(p_actor uuid, p_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return coalesce((select jsonb_agg(public.support_file_json(f)) from public.support_files f where f.id = any(coalesce(p_ids, '{}'::uuid[])) and f.status <> 'deleted'), '[]'::jsonb);
end $$;

-- Removes a file from the list. The server deletes the stored bytes. Emails already sent keep its name and size.
create or replace function public.admin_support_file_delete(p_actor uuid, p_id uuid, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare f public.support_files%rowtype;
begin
  perform public.admin_assert(p_actor, true);
  select * into f from public.support_files where id = p_id for update;
  if not found or f.status = 'deleted' then raise exception 'unknown_file' using errcode = 'P0002'; end if;
  update public.support_files set status = 'deleted', deleted_at = now() where id = p_id returning * into f;
  if f.ready_at is not null then
    perform public.admin_audit_write(p_actor, 'support.file_delete', 'support_file', f.id::text, null, jsonb_build_object('name', f.name), p_ip);
  end if;
  return public.support_file_json(f);
end $$;

-- 2. Sending with files -------------------------------------------------------------------------------------------------------

drop function if exists public.admin_support_begin_send(uuid, uuid, text, text, text, text, text, text[]);
create or replace function public.admin_support_begin_send(p_actor uuid, p_thread uuid, p_to text, p_subject text, p_body text, p_from text, p_ip text default null,
                                                p_from_options text[] default null, p_files uuid[] default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  t public.support_threads%rowtype; v_last public.support_messages%rowtype;
  v_body text := btrim(coalesce(p_body, ''), E' \t\r\n');
  v_from text := lower(btrim(coalesce(p_from, '')));
  v_options text[] := array(select lower(btrim(x)) from unnest(coalesce(p_from_options, '{}'::text[])) x where btrim(x) <> '');
  v_files uuid[] := array(select distinct x from unnest(coalesce(p_files, '{}'::uuid[])) x where x is not null);
  v_att jsonb := '[]'::jsonb; v_paths jsonb := '[]'::jsonb; v_total bigint := 0; v_found int := 0;
  v_to text; v_subject text; v_user uuid; v_id uuid; v_refs text[] := '{}'; v_irt text;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'support.email', public.billing_setting_num('support_sends_per_hour')::int);
  if (public.collab_email_quota() ->> 'blocked')::boolean then raise exception 'email_quota_reached' using errcode = 'P0001'; end if;
  if length(v_body) < 1 or length(v_body) > 20000 then raise exception 'invalid_body' using errcode = '22023'; end if;
  if v_from !~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$' or (cardinality(v_options) > 0 and v_from <> all(v_options)) then
    raise exception 'invalid_sender' using errcode = '22023';
  end if;

  if cardinality(v_files) > 5 then raise exception 'too_many_files' using errcode = '22023'; end if;
  if cardinality(v_files) > 0 then
    select count(*), coalesce(sum(f.size), 0),
           coalesce(jsonb_agg(jsonb_build_object('name', f.name, 'type', f.mime_type, 'size', f.size, 'file_id', f.id) order by array_position(v_files, f.id)), '[]'::jsonb),
           coalesce(jsonb_agg(jsonb_build_object('file_id', f.id, 'name', f.name, 'type', f.mime_type, 'size', f.size, 'sha256', f.sha256, 'path', f.storage_path)
                              order by array_position(v_files, f.id)), '[]'::jsonb)
      into v_found, v_total, v_att, v_paths
      from public.support_files f where f.id = any(v_files) and f.status = 'ready';
    if v_found <> cardinality(v_files) then raise exception 'file_not_ready' using errcode = '22023'; end if;
    if v_total > 15728640 then raise exception 'files_too_large' using errcode = '22023'; end if;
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

  insert into public.support_messages (thread_id, direction, from_email, to_email, subject, body, in_reply_to, refs, attachments, sent_by, delivery_status)
  values (t.id, 'out', v_from, v_to, v_subject, v_body, v_irt, v_refs, v_att, p_actor, 'sending')
  returning id into v_id;
  update public.support_threads set message_count = message_count + 1, last_message_at = now(), last_direction = 'out', unread = false where id = t.id;
  perform public.admin_audit_write(p_actor, 'support.email', 'support_thread', t.id::text, null,
                                   jsonb_build_object('message_id', v_id, 'from', v_from, 'to', v_to, 'subject', left(v_subject, 120))
                                   || case when cardinality(v_files) > 0
                                           then jsonb_build_object('attachments', v_att)
                                           else '{}'::jsonb end, p_ip);

  return jsonb_build_object('message_id', v_id, 'thread_id', t.id, 'from', v_from, 'to', v_to, 'subject', v_subject, 'in_reply_to', v_irt,
    'references', to_jsonb(v_refs), 'files', v_paths,
    'quote', case when v_last.id is null then null
                  else jsonb_build_object('from', coalesce(coalesce(v_last.from_name, t.contact_name) || ' <' || v_last.from_email || '>', v_last.from_email),
                                          'at', v_last.created_at, 'body', left(v_last.body, 6000)) end);
end $$;

-- 3. Privileges -----------------------------------------------------------------------------------------------------------------
-- Nothing here is callable by the browser roles. Every function runs only with the server's service role key.

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and (p.proname like 'admin\_support\_file%' or p.proname = 'support_file_json' or p.proname = 'admin_support_begin_send')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
