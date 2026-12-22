-- Response management (reorganisation plan, PR 21): edit with an audit trail, flag and void.
--   dc_responses.flagged / flag_note   a response marked for a second look, with a short note
--   dc_responses.void_reason          why a response was voided; voided responses stay, are left out of counts and datasets, and
--                                     can be restored
--   dc_response_audit                 every edit, flag and void: who, when, why, and for edits the values before and after. Rows are
--                                     only ever added, by the functions below; nobody can change or delete them (they go with the
--                                     project when it is deleted).
-- Owners and editors manage responses; every project member can read them and their trail. Additive and safe to run twice.

alter table public.dc_responses add column if not exists flagged boolean not null default false;
alter table public.dc_responses add column if not exists flag_note text check (flag_note is null or char_length(flag_note) <= 500);
alter table public.dc_responses add column if not exists void_reason text check (void_reason is null or char_length(void_reason) <= 500);

create table if not exists public.dc_response_audit (
  id bigint generated always as identity primary key,
  response_id uuid not null references public.dc_responses (id) on delete cascade,
  study_id uuid not null references public.studies (id) on delete cascade,
  action text not null check (action in ('edit', 'flag', 'unflag', 'void', 'restore')),
  changes jsonb not null default '{}' check (jsonb_typeof(changes) = 'object'),
  reason text check (reason is null or char_length(reason) <= 500),
  actor uuid references public.profiles (id) on delete set null,
  at timestamptz not null default now()
);
create index if not exists dc_response_audit_response_idx on public.dc_response_audit (response_id, at);
alter table public.dc_response_audit enable row level security;
drop policy if exists dc_response_audit_read on public.dc_response_audit;
create policy dc_response_audit_read on public.dc_response_audit for select to authenticated using (public.can_read_study(study_id));
revoke all on public.dc_response_audit from anon;
revoke insert, update, delete on public.dc_response_audit from authenticated;
grant select on public.dc_response_audit to authenticated;

-- The response, locked, after checking the caller may manage it.
create or replace function public.dc_response_for_change(p_response uuid)
returns public.dc_responses language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.dc_responses;
begin
  select * into r from public.dc_responses where id = p_response for update;
  if not found then raise exception 'response_not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.can_write_study(r.study_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return r;
end $$;
revoke execute on function public.dc_response_for_change(uuid) from public, anon, authenticated;

-- Replaces a response's answers. A reason is required; the trail keeps each changed value, before and after.
create or replace function public.dc_update_response(p_response uuid, p_answers jsonb, p_reason text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.dc_responses; v_reason text := nullif(btrim(coalesce(p_reason, '')), ''); v_changes jsonb;
begin
  r := public.dc_response_for_change(p_response);
  if v_reason is null then raise exception 'reason_required' using errcode = '22023'; end if;
  if char_length(v_reason) > 500 then raise exception 'reason_too_long' using errcode = '22023'; end if;
  if r.status = 'void' then raise exception 'response_void' using errcode = 'P0001'; end if;
  if not public.dc_record_ok(p_answers) then raise exception 'bad_record' using errcode = '22023'; end if;
  select coalesce(jsonb_object_agg(k, jsonb_build_object('from', r.answers -> k, 'to', p_answers -> k)), '{}'::jsonb) into v_changes
    from (select jsonb_object_keys(r.answers) as k union select jsonb_object_keys(p_answers)) keys
   where (r.answers -> k) is distinct from (p_answers -> k);
  if v_changes = '{}'::jsonb then return jsonb_build_object('changed', 0); end if;
  update public.dc_responses set answers = p_answers, updated_at = now() where id = r.id;
  insert into public.dc_response_audit (response_id, study_id, action, changes, reason, actor) values (r.id, r.study_id, 'edit', v_changes, v_reason, auth.uid());
  return jsonb_build_object('changed', (select count(*) from jsonb_object_keys(v_changes)));
end $$;
revoke execute on function public.dc_update_response(uuid, jsonb, text) from public, anon;
grant execute on function public.dc_update_response(uuid, jsonb, text) to authenticated;

-- Flags a response for a second look (with an optional note), or clears the flag.
create or replace function public.dc_flag_response(p_response uuid, p_flag boolean, p_note text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.dc_responses; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  r := public.dc_response_for_change(p_response);
  if v_note is not null and char_length(v_note) > 500 then raise exception 'reason_too_long' using errcode = '22023'; end if;
  if r.flagged = coalesce(p_flag, false) and (not p_flag or r.flag_note is not distinct from v_note) then return jsonb_build_object('flagged', r.flagged); end if;
  update public.dc_responses set flagged = coalesce(p_flag, false), flag_note = case when p_flag then v_note end, updated_at = now() where id = r.id;
  insert into public.dc_response_audit (response_id, study_id, action, reason, actor)
  values (r.id, r.study_id, case when p_flag then 'flag' else 'unflag' end, v_note, auth.uid());
  return jsonb_build_object('flagged', coalesce(p_flag, false));
end $$;
revoke execute on function public.dc_flag_response(uuid, boolean, text) from public, anon;
grant execute on function public.dc_flag_response(uuid, boolean, text) to authenticated;

-- Voids a response (a reason is required) or restores it. Nothing is deleted.
create or replace function public.dc_void_response(p_response uuid, p_void boolean, p_reason text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.dc_responses; v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  r := public.dc_response_for_change(p_response);
  if p_void and v_reason is null then raise exception 'reason_required' using errcode = '22023'; end if;
  if v_reason is not null and char_length(v_reason) > 500 then raise exception 'reason_too_long' using errcode = '22023'; end if;
  if (r.status = 'void') = coalesce(p_void, false) then return jsonb_build_object('status', r.status); end if;
  update public.dc_responses set status = case when p_void then 'void' else 'complete' end, void_reason = case when p_void then v_reason end, updated_at = now() where id = r.id;
  insert into public.dc_response_audit (response_id, study_id, action, reason, actor)
  values (r.id, r.study_id, case when p_void then 'void' else 'restore' end, v_reason, auth.uid());
  return jsonb_build_object('status', case when p_void then 'void' else 'complete' end);
end $$;
revoke execute on function public.dc_void_response(uuid, boolean, text) from public, anon;
grant execute on function public.dc_void_response(uuid, boolean, text) to authenticated;
