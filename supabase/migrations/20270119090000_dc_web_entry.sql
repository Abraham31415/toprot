-- Web data entry by team members (reorganisation plan, PR 20).
--   dc_submit_response   saves one response to an open form: by the project's owner or an editor (the people who collect data), within
--                        the plan's responses a month. The record number is the next one on the form, given under a lock so two
--                        collectors saving at once get different numbers. The app checks every answer against the questionnaire version
--                        first; here the record is checked to be a flat object of short text values keyed by variable-like names.
-- Additive and safe to run twice. Needs 20270118090000_data_collection_forms.sql.

create or replace function public.dc_record_ok(p jsonb) returns boolean language sql immutable as $$
  select jsonb_typeof(p) = 'object'
     and pg_column_size(p) <= 200000
     and not exists (
       select 1 from jsonb_each(p) e
        where e.key !~ '^[a-z][a-z0-9_]{0,99}$' or jsonb_typeof(e.value) <> 'string' or char_length(e.value #>> '{}') > 2000)
$$;

create or replace function public.dc_submit_response(p_form uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare f public.dc_forms; u jsonb; v_n int; v_id uuid;
begin
  select * into f from public.dc_forms where id = p_form;
  if not found then raise exception 'form_not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.can_write_study(f.study_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if f.status <> 'open' then raise exception 'form_closed' using errcode = 'P0001'; end if;
  if not public.dc_record_ok(p_answers) then raise exception 'bad_record' using errcode = '22023'; end if;
  -- One save at a time per allowance (the monthly count) and per form (the record number).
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

-- Responses per form (not counting voided ones), for the Questionnaires tab.
create or replace function public.dc_form_counts(p_study uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(form_id, n), '{}'::jsonb)
    from (select form_id, count(*) as n from public.dc_responses where study_id = p_study and status <> 'void' group by form_id) c
   where public.can_read_study(p_study)
$$;
revoke execute on function public.dc_form_counts(uuid) from public, anon;
grant execute on function public.dc_form_counts(uuid) to authenticated;
