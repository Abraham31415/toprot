-- Data collectors, form assignments and double entry with a cross-check (plans with dc_plan_limits.team_tools: Advanced and Team).
--   dc_collectors        people invited to collect data for a project, by email. A collector is not a project member: they see only
--                        the forms assigned to them and the responses they entered themselves, and nothing else of the project. The
--                        invitation link works only for the invited email address.
--   dc_form_assignments  which collectors may enter data on which form, with an optional target number of responses.
--   dc_forms.double_entry  each response is entered a second time, blind, by someone other than the first person. A second entry that
--                        matches marks the response verified; one that differs waits on the cross-check, where an owner or editor picks
--                        the right value for each difference. Every resolution is kept in the response's history.
--   dc_second_entries    the second entry of a response.
--   dc_responses.verified_at / verified_by   when the response was confirmed by double entry.
-- Owners and editors manage collectors, assignments and double entry. Without team tools on the plan, collectors and assignments stay
-- but are paused: nothing new can be entered through them until the plan includes team tools again. Nothing already entered changes.
-- dc_submit_response now also lets an assigned collector save to an open form. Additive and safe to run more than once.
-- Needs 20270221090000_shared_storage_responses.sql.

create table if not exists public.dc_collectors (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies (id) on delete cascade,
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254),
  name text check (name is null or char_length(name) between 1 and 120),
  user_id uuid references public.profiles (id) on delete cascade,
  token_hash text,
  status text not null default 'invited' check (status in ('invited', 'active')),
  invited_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  unique (study_id, email)
);
create unique index if not exists dc_collectors_token_idx on public.dc_collectors (token_hash) where token_hash is not null;
create index if not exists dc_collectors_user_idx on public.dc_collectors (user_id) where user_id is not null;

create table if not exists public.dc_form_assignments (
  form_id uuid not null references public.dc_forms (id) on delete cascade,
  collector_id uuid not null references public.dc_collectors (id) on delete cascade,
  target int check (target is null or target between 1 and 100000),
  created_at timestamptz not null default now(),
  primary key (form_id, collector_id)
);
create index if not exists dc_form_assignments_collector_idx on public.dc_form_assignments (collector_id);

alter table public.dc_forms add column if not exists double_entry boolean not null default false;
alter table public.dc_responses add column if not exists verified_at timestamptz;
alter table public.dc_responses add column if not exists verified_by uuid references public.profiles (id) on delete set null;

create table if not exists public.dc_second_entries (
  response_id uuid primary key references public.dc_responses (id) on delete cascade,
  study_id uuid not null references public.studies (id) on delete cascade,
  answers jsonb not null check (public.dc_record_ok(answers)),
  entered_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists dc_second_entries_study_idx on public.dc_second_entries (study_id);

alter table public.dc_response_audit drop constraint if exists dc_response_audit_action_check;
alter table public.dc_response_audit add constraint dc_response_audit_action_check check (action in ('edit', 'flag', 'unflag', 'void', 'restore', 'verify'));

alter table public.dc_collectors enable row level security;
alter table public.dc_form_assignments enable row level security;
alter table public.dc_second_entries enable row level security;
drop policy if exists dc_collectors_read on public.dc_collectors;
create policy dc_collectors_read on public.dc_collectors for select to authenticated using (public.can_read_study(study_id));
drop policy if exists dc_form_assignments_read on public.dc_form_assignments;
create policy dc_form_assignments_read on public.dc_form_assignments for select to authenticated
  using (exists (select 1 from public.dc_forms f where f.id = form_id and public.can_read_study(f.study_id)));
drop policy if exists dc_second_entries_read on public.dc_second_entries;
create policy dc_second_entries_read on public.dc_second_entries for select to authenticated using (public.can_read_study(study_id));
revoke all on public.dc_collectors, public.dc_form_assignments, public.dc_second_entries from anon;
revoke insert, update, delete on public.dc_collectors, public.dc_form_assignments, public.dc_second_entries from authenticated;
grant select on public.dc_form_assignments, public.dc_second_entries to authenticated;
-- Every column but the token hash, which never leaves the database.
revoke select on public.dc_collectors from authenticated;
grant select (id, study_id, email, name, user_id, status, invited_by, created_at, accepted_at) on public.dc_collectors to authenticated;

-- Whether the plan that governs a project includes team tools (collectors, assignments, double entry).
create or replace function public.dc_team_tools(p_study uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select l.team_tools from public.dc_plan_limits l where l.plan_key = coalesce(public.collab_project_plan(p_study), 'free')),
                  (select l.team_tools from public.dc_plan_limits l where l.plan_key = 'free'), false)
$$;
revoke execute on function public.dc_team_tools(uuid) from public, anon;
grant execute on function public.dc_team_tools(uuid) to authenticated, service_role;

-- The active collector assigned to a form for this user, or null (also null while the plan lacks team tools or the project is in Trash).
create or replace function public.dc_assigned_collector(p_form uuid, p_user uuid) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select c.id from public.dc_form_assignments a
    join public.dc_collectors c on c.id = a.collector_id
    join public.dc_forms f on f.id = a.form_id
    join public.studies s on s.id = f.study_id
   where a.form_id = p_form and c.user_id = p_user and p_user is not null and c.status = 'active'
     and s.deleted_at is null and public.dc_team_tools(f.study_id)
   limit 1
$$;
revoke execute on function public.dc_assigned_collector(uuid, uuid) from public, anon, authenticated;

-- Limits and use for a project's allowance. Active collectors may read it too, so their saves are counted against the month's limit.
create or replace function public.dc_usage(p_study uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_plan text; l public.dc_plan_limits; v_open int; v_month int; v_storage jsonb;
begin
  if auth.uid() is not null and not public.can_read_study(p_study)
     and not exists (select 1 from public.dc_collectors c where c.study_id = p_study and c.user_id = auth.uid() and c.status = 'active') then raise exception 'not_member' using errcode = '42501'; end if;
  v_plan := coalesce(public.collab_project_plan(p_study), 'free');
  select * into l from public.dc_plan_limits where plan_key = v_plan;
  if not found then select * into l from public.dc_plan_limits where plan_key = 'free'; end if;
  if not found then l := row('free', 1, 100, 262144000, false, false, now())::public.dc_plan_limits; end if;
  select count(*) into v_open from public.dc_forms where status = 'open' and study_id in (select public.dc_pool(p_study));
  select count(*) into v_month from public.dc_responses where study_id in (select public.dc_pool(p_study)) and created_at >= date_trunc('month', now());
  v_storage := public.ds_storage_usage(p_study);
  return jsonb_build_object('plan', v_plan, 'max_open_forms', l.max_open_forms, 'open_forms', v_open,
    'max_responses_per_month', l.max_responses_per_month, 'responses_this_month', v_month,
    'max_storage_bytes', coalesce((public.ds_project_limits(p_study) ->> 'max_account_storage_bytes')::bigint, 262144000),
    'storage_used', coalesce((v_storage ->> 'account_bytes')::bigint, 0), 'storage_scope', coalesce(v_storage ->> 'scope', 'personal'),
    'team_tools', l.team_tools, 'live_datasets', l.live_datasets);
end $$;
revoke execute on function public.dc_usage(uuid) from public, anon;
grant execute on function public.dc_usage(uuid) to authenticated, service_role;

-- Saves one response to an open form: by the project's owner or an editor, or by a collector assigned to the form.
create or replace function public.dc_submit_response(p_form uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare f public.dc_forms; u jsonb; v_n int; v_id uuid;
begin
  select * into f from public.dc_forms where id = p_form;
  if not found then raise exception 'form_not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not (public.can_write_study(f.study_id) or public.dc_assigned_collector(f.id, auth.uid()) is not null) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if f.status <> 'open' then raise exception 'form_closed' using errcode = 'P0001'; end if;
  if not public.dc_record_ok(p_answers) then raise exception 'bad_record' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('dc_responses:' || coalesce((select min(x::text) from public.dc_pool(f.study_id) x), ''), 0));
  u := public.dc_usage(f.study_id);
  if (u ->> 'responses_this_month')::int >= (u ->> 'max_responses_per_month')::int then raise exception 'response_limit' using errcode = 'P0001'; end if;
  select coalesce(max(record_number), 0) + 1 into v_n from public.dc_responses where form_id = f.id;
  insert into public.dc_responses (form_id, study_id, questionnaire_version_id, record_number, answers, status, source, entered_by)
  values (f.id, f.study_id, f.questionnaire_version_id, v_n, p_answers, 'complete', 'team', auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'record_number', v_n);
end $$;
revoke execute on function public.dc_submit_response(uuid, jsonb) from public, anon;
grant execute on function public.dc_submit_response(uuid, jsonb) to authenticated;

-- Invites a collector by email (or makes a fresh link for someone already invited). Owners and editors, on plans with team tools.
create or replace function public.dc_collector_invite(p_study uuid, p_email text, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); v_name text := nullif(btrim(coalesce(p_name, '')), ''); v_token text; c public.dc_collectors;
begin
  if auth.uid() is null or not public.can_write_study(p_study) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not public.dc_team_tools(p_study) then raise exception 'needs_team_tools' using errcode = 'P0001'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then raise exception 'bad_email' using errcode = '22023'; end if;
  if v_name is not null and char_length(v_name) > 120 then raise exception 'bad_name' using errcode = '22023'; end if;
  if v_email = public.collab_user_email((select owner_id from public.studies where id = p_study))
     or exists (select 1 from public.project_memberships m where m.study_id = p_study and public.collab_user_email(m.user_id) = v_email) then
    raise exception 'already_member' using errcode = 'P0001';
  end if;
  select * into c from public.dc_collectors where study_id = p_study and email = v_email;
  if not found and (select count(*) from public.dc_collectors where study_id = p_study) >= 100 then raise exception 'too_many_collectors' using errcode = 'P0001'; end if;
  if found and c.status = 'active' then
    if v_name is not null then update public.dc_collectors set name = v_name where id = c.id; end if;
    return jsonb_build_object('id', c.id, 'status', 'active', 'token', null);
  end if;
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.dc_collectors (study_id, email, name, token_hash, invited_by)
  values (p_study, v_email, v_name, public.collab_hash_token(v_token), auth.uid())
  on conflict (study_id, email) do update set token_hash = excluded.token_hash, name = coalesce(excluded.name, public.dc_collectors.name), invited_by = excluded.invited_by
  returning * into c;
  return jsonb_build_object('id', c.id, 'status', c.status, 'token', v_token);
end $$;
revoke execute on function public.dc_collector_invite(uuid, text, text) from public, anon;
grant execute on function public.dc_collector_invite(uuid, text, text) to authenticated;

-- What an invitation link points to, for the person signed in: the project's title and who invited them, or why it does not work.
create or replace function public.dc_collector_preview(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare c public.dc_collectors;
begin
  if auth.uid() is null then return jsonb_build_object('state', 'signed_out'); end if;
  select * into c from public.dc_collectors where token_hash = public.collab_hash_token(p_token);
  if not found then return jsonb_build_object('state', 'invalid'); end if;
  if c.email is distinct from public.collab_user_email(auth.uid()) then return jsonb_build_object('state', 'wrong_account', 'email', c.email); end if;
  return jsonb_build_object('state', 'pending', 'study_title', (select title from public.studies where id = c.study_id),
    'invited_by', (select full_name from public.profiles where id = c.invited_by));
end $$;
revoke execute on function public.dc_collector_preview(text) from public, anon;
grant execute on function public.dc_collector_preview(text) to authenticated;

-- Accepts an invitation with the link sent to the signed-in person's own email address.
create or replace function public.dc_collector_accept(p_token text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.dc_collectors;
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into c from public.dc_collectors where token_hash = public.collab_hash_token(p_token) for update;
  if not found or c.email is distinct from public.collab_user_email(auth.uid()) then raise exception 'invitation_invalid' using errcode = 'P0002'; end if;
  update public.dc_collectors set user_id = auth.uid(), status = 'active', token_hash = null, accepted_at = now() where id = c.id;
  return jsonb_build_object('id', c.id, 'study_id', c.study_id);
end $$;
revoke execute on function public.dc_collector_accept(text) from public, anon;
grant execute on function public.dc_collector_accept(text) to authenticated;

-- Removes a collector from the project (their assignments go too; the responses they entered stay). Owners and editors.
create or replace function public.dc_collector_remove(p_collector uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.dc_collectors;
begin
  select * into c from public.dc_collectors where id = p_collector;
  if not found then raise exception 'collector_not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.can_write_study(c.study_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from public.dc_collectors where id = c.id;
end $$;
revoke execute on function public.dc_collector_remove(uuid) from public, anon;
grant execute on function public.dc_collector_remove(uuid) to authenticated;

-- Assigns a collector to a form, with an optional target, or takes the assignment away. Owners and editors, on plans with team tools.
create or replace function public.dc_assign_form(p_form uuid, p_collector uuid, p_on boolean, p_target int default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare f public.dc_forms; c public.dc_collectors;
begin
  select * into f from public.dc_forms where id = p_form;
  if not found then raise exception 'form_not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.can_write_study(f.study_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into c from public.dc_collectors where id = p_collector and study_id = f.study_id;
  if not found then raise exception 'collector_not_found' using errcode = 'P0002'; end if;
  if not coalesce(p_on, false) then delete from public.dc_form_assignments where form_id = f.id and collector_id = c.id; return; end if;
  if not public.dc_team_tools(f.study_id) then raise exception 'needs_team_tools' using errcode = 'P0001'; end if;
  if p_target is not null and (p_target < 1 or p_target > 100000) then raise exception 'bad_target' using errcode = '22023'; end if;
  insert into public.dc_form_assignments (form_id, collector_id, target) values (f.id, c.id, p_target)
  on conflict (form_id, collector_id) do update set target = excluded.target;
end $$;
revoke execute on function public.dc_assign_form(uuid, uuid, boolean, int) from public, anon;
grant execute on function public.dc_assign_form(uuid, uuid, boolean, int) to authenticated;

-- Turns double entry on or off for a form. Owners and editors; turning it on needs team tools.
create or replace function public.dc_set_double_entry(p_form uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare f public.dc_forms;
begin
  select * into f from public.dc_forms where id = p_form;
  if not found then raise exception 'form_not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.can_write_study(f.study_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if coalesce(p_on, false) and not public.dc_team_tools(f.study_id) then raise exception 'needs_team_tools' using errcode = 'P0001'; end if;
  update public.dc_forms set double_entry = coalesce(p_on, false), updated_at = now() where id = f.id;
end $$;
revoke execute on function public.dc_set_double_entry(uuid, boolean) from public, anon;
grant execute on function public.dc_set_double_entry(uuid, boolean) to authenticated;

-- Collectors per form for the project's people: who, their status, whether assigned to this form, the target and how many they entered.
create or replace function public.dc_form_collectors(p_form uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare f public.dc_forms;
begin
  select * into f from public.dc_forms where id = p_form;
  if not found or not public.can_read_study(f.study_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'email', c.email, 'name', coalesce(c.name, p.full_name), 'status', c.status,
      'assigned', a.form_id is not null, 'target', a.target,
      'entered', (select count(*) from public.dc_responses r where r.form_id = f.id and r.entered_by = c.user_id and c.user_id is not null and r.status <> 'void'))
      order by c.created_at)
    from public.dc_collectors c left join public.profiles p on p.id = c.user_id
    left join public.dc_form_assignments a on a.collector_id = c.id and a.form_id = f.id
   where c.study_id = f.study_id), '[]'::jsonb);
end $$;
revoke execute on function public.dc_form_collectors(uuid) from public, anon;
grant execute on function public.dc_form_collectors(uuid) to authenticated;

-- The forms this person collects for, across projects: title, project, status, target, their count and second entries waiting for them.
create or replace function public.dc_my_collection()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('form_id', f.id, 'title', f.title, 'status', f.status, 'project', s.title,
      'paused', not public.dc_team_tools(f.study_id), 'target', a.target, 'double_entry', f.double_entry,
      'entered', (select count(*) from public.dc_responses r where r.form_id = f.id and r.entered_by = auth.uid() and r.status <> 'void'),
      'second_waiting', case when f.double_entry then (select count(*) from public.dc_responses r where r.form_id = f.id and r.status = 'complete'
          and r.entered_by is distinct from auth.uid() and r.verified_at is null and not exists (select 1 from public.dc_second_entries e where e.response_id = r.id)) else 0 end)
      order by s.title, f.title)
    from public.dc_collectors c join public.dc_form_assignments a on a.collector_id = c.id
    join public.dc_forms f on f.id = a.form_id join public.studies s on s.id = f.study_id
   where c.user_id = auth.uid() and c.status = 'active' and s.deleted_at is null), '[]'::jsonb);
end $$;
revoke execute on function public.dc_my_collection() from public, anon;
grant execute on function public.dc_my_collection() to authenticated;

-- One assigned form for its collector: what the entry screen needs, and the records they entered (numbers and dates, not answers).
create or replace function public.dc_collector_form(p_form uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare f public.dc_forms; v record; a public.dc_form_assignments;
begin
  select * into f from public.dc_forms where id = p_form;
  if not found or public.dc_assigned_collector(p_form, auth.uid()) is null then raise exception 'not_assigned' using errcode = '42501'; end if;
  select x.definition, x.version_number into v from public.study_questionnaire_versions x where x.id = f.questionnaire_version_id;
  select * into a from public.dc_form_assignments where form_id = f.id and collector_id = public.dc_assigned_collector(p_form, auth.uid());
  return jsonb_build_object('form_id', f.id, 'title', f.title, 'status', f.status, 'project', (select title from public.studies where id = f.study_id),
    'definition', v.definition, 'version_number', v.version_number, 'target', a.target, 'double_entry', f.double_entry,
    'mine', coalesce((select jsonb_agg(jsonb_build_object('record_number', r.record_number, 'created_at', r.created_at, 'status', r.status, 'verified', r.verified_at is not null) order by r.record_number desc)
       from public.dc_responses r where r.form_id = f.id and r.entered_by = auth.uid()), '[]'::jsonb));
end $$;
revoke execute on function public.dc_collector_form(uuid) from public, anon;
grant execute on function public.dc_collector_form(uuid) to authenticated;

-- Whether this person may enter second entries on a form: owners, editors and assigned collectors, while double entry is on.
create or replace function public.dc_can_second_enter(p_form uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select f.double_entry and public.dc_team_tools(f.study_id)
                          and (public.study_role(f.study_id, p_user) in ('owner', 'editor') or public.dc_assigned_collector(f.id, p_user) is not null)
                     from public.dc_forms f where f.id = p_form), false)
$$;
revoke execute on function public.dc_can_second_enter(uuid, uuid) from public, anon, authenticated;

-- Responses waiting for a second entry that this person can give (not ones they entered first). Record numbers only, never answers.
create or replace function public.dc_second_entry_queue(p_form uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.dc_can_second_enter(p_form, auth.uid()) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('response_id', r.id, 'record_number', r.record_number) order by r.record_number)
    from (select r.id, r.record_number from public.dc_responses r
           where r.form_id = p_form and r.status = 'complete' and r.verified_at is null and r.entered_by is distinct from auth.uid()
             and not exists (select 1 from public.dc_second_entries e where e.response_id = r.id)
           order by r.record_number limit 200) r), '[]'::jsonb);
end $$;
revoke execute on function public.dc_second_entry_queue(uuid) from public, anon;
grant execute on function public.dc_second_entry_queue(uuid) to authenticated;

-- The variables whose values differ between two records (keys in either).
create or replace function public.dc_record_diff(p_a jsonb, p_b jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(k, jsonb_build_object('first', p_a -> k, 'second', p_b -> k)), '{}'::jsonb)
    from (select jsonb_object_keys(p_a) as k union select jsonb_object_keys(p_b)) keys
   where coalesce(p_a ->> k, '') is distinct from coalesce(p_b ->> k, '')
$$;

-- Saves a second entry. If it matches the first, the response is verified at once; otherwise it waits on the cross-check.
create or replace function public.dc_second_entry_save(p_response uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.dc_responses; v_diff jsonb;
begin
  select * into r from public.dc_responses where id = p_response for update;
  if not found then raise exception 'response_not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.dc_can_second_enter(r.form_id, auth.uid()) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if r.entered_by = auth.uid() then raise exception 'same_person' using errcode = 'P0001'; end if;
  if r.status <> 'complete' or r.verified_at is not null then raise exception 'not_waiting' using errcode = 'P0001'; end if;
  if exists (select 1 from public.dc_second_entries where response_id = r.id) then raise exception 'already_entered' using errcode = 'P0001'; end if;
  if not public.dc_record_ok(p_answers) then raise exception 'bad_record' using errcode = '22023'; end if;
  insert into public.dc_second_entries (response_id, study_id, answers, entered_by) values (r.id, r.study_id, p_answers, auth.uid());
  v_diff := public.dc_record_diff(r.answers, p_answers);
  if v_diff = '{}'::jsonb then
    update public.dc_responses set verified_at = now(), verified_by = auth.uid() where id = r.id;
    insert into public.dc_response_audit (response_id, study_id, action, changes, reason, actor) values (r.id, r.study_id, 'verify', '{}'::jsonb, 'Second entry matched', auth.uid());
  end if;
  return jsonb_build_object('matched', v_diff = '{}'::jsonb, 'differences', (select count(*) from jsonb_object_keys(v_diff)));
end $$;
revoke execute on function public.dc_second_entry_save(uuid, jsonb) from public, anon;
grant execute on function public.dc_second_entry_save(uuid, jsonb) to authenticated;

-- The cross-check for owners and editors: progress counts, and each response whose two entries differ, with the differing values.
create or replace function public.dc_cross_check(p_form uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare f public.dc_forms;
begin
  select * into f from public.dc_forms where id = p_form;
  if not found or auth.uid() is null or not public.can_write_study(f.study_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'double_entry', f.double_entry, 'team_tools', public.dc_team_tools(f.study_id),
    'complete', (select count(*) from public.dc_responses where form_id = f.id and status = 'complete'),
    'verified', (select count(*) from public.dc_responses where form_id = f.id and status = 'complete' and verified_at is not null),
    'waiting', (select count(*) from public.dc_responses r where r.form_id = f.id and r.status = 'complete' and r.verified_at is null
                  and not exists (select 1 from public.dc_second_entries e where e.response_id = r.id)),
    'mismatches', coalesce((select jsonb_agg(jsonb_build_object('response_id', r.id, 'record_number', r.record_number,
        'first_by', (select full_name from public.profiles where id = r.entered_by), 'second_by', (select full_name from public.profiles where id = e.entered_by),
        'differences', public.dc_record_diff(r.answers, e.answers)) order by r.record_number)
      from public.dc_responses r join public.dc_second_entries e on e.response_id = r.id
     where r.form_id = f.id and r.status = 'complete' and r.verified_at is null), '[]'::jsonb));
end $$;
revoke execute on function public.dc_cross_check(uuid) from public, anon;
grant execute on function public.dc_cross_check(uuid) to authenticated;

-- Resolves a cross-check: for every variable that differs, p_values gives the value to keep (one of the two entries, or a corrected
-- one). The response's answers change where needed, the history keeps each change, and the response is marked verified.
create or replace function public.dc_resolve_check(p_response uuid, p_values jsonb, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.dc_responses; e public.dc_second_entries; v_diff jsonb; v_new jsonb; v_changes jsonb; k text;
  v_reason text := coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Double entry cross-check');
begin
  r := public.dc_response_for_change(p_response);
  select * into e from public.dc_second_entries where response_id = r.id;
  if not found or r.verified_at is not null or r.status <> 'complete' then raise exception 'not_waiting' using errcode = 'P0001'; end if;
  if char_length(v_reason) > 500 then raise exception 'reason_too_long' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_values, 'null'::jsonb)) <> 'object' then raise exception 'bad_record' using errcode = '22023'; end if;
  v_diff := public.dc_record_diff(r.answers, e.answers);
  v_new := r.answers;
  for k in select jsonb_object_keys(v_diff) loop
    if not (p_values ? k) then raise exception 'unresolved' using errcode = '22023', detail = k; end if;
    if jsonb_typeof(p_values -> k) = 'null' or coalesce(p_values ->> k, '') = '' then v_new := v_new - k;
    else v_new := jsonb_set(v_new, array[k], p_values -> k); end if;
  end loop;
  if not public.dc_record_ok(v_new) then raise exception 'bad_record' using errcode = '22023'; end if;
  select coalesce(jsonb_object_agg(x, jsonb_build_object('from', r.answers -> x, 'to', v_new -> x)), '{}'::jsonb) into v_changes
    from (select jsonb_object_keys(r.answers) as x union select jsonb_object_keys(v_new)) keys
   where (r.answers -> x) is distinct from (v_new -> x);
  update public.dc_responses set answers = v_new, verified_at = now(), verified_by = auth.uid(), updated_at = now() where id = r.id;
  insert into public.dc_response_audit (response_id, study_id, action, changes, reason, actor) values (r.id, r.study_id, 'verify', v_changes, v_reason, auth.uid());
  return jsonb_build_object('changed', (select count(*) from jsonb_object_keys(v_changes)));
end $$;
revoke execute on function public.dc_resolve_check(uuid, jsonb, text) from public, anon;
grant execute on function public.dc_resolve_check(uuid, jsonb, text) to authenticated;

-- What the blind second entry screen needs for one response: the form's questions and the record number, never the first answers.
create or replace function public.dc_second_entry_form(p_response uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r public.dc_responses; f public.dc_forms; v record;
begin
  select * into r from public.dc_responses where id = p_response;
  if not found or auth.uid() is null or not public.dc_can_second_enter(r.form_id, auth.uid()) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if r.entered_by = auth.uid() then raise exception 'same_person' using errcode = 'P0001'; end if;
  select * into f from public.dc_forms where id = r.form_id;
  select x.definition, x.version_number into v from public.study_questionnaire_versions x where x.id = r.questionnaire_version_id;
  return jsonb_build_object('response_id', r.id, 'form_id', f.id, 'study_id', f.study_id, 'title', f.title, 'record_number', r.record_number,
    'definition', v.definition, 'waiting', r.status = 'complete' and r.verified_at is null and not exists (select 1 from public.dc_second_entries e where e.response_id = r.id));
end $$;
revoke execute on function public.dc_second_entry_form(uuid) from public, anon;
grant execute on function public.dc_second_entry_form(uuid) to authenticated;
