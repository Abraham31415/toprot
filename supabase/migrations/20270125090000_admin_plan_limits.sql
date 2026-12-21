-- Plan limits page (reorganisation plan, PR 27): administrators read and change the data collection, Data Studio and PDF library limits
-- per plan in one place. Only the listed number and yes/no columns can change, within sensible ranges, with a reason; old and new values
-- go to the admin audit log. Lowering a limit never deletes anything (as each limit table already says). Additive and safe to run twice.

create or replace function public.admin_plan_limits(p_actor uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return jsonb_build_object(
    'data_collection', coalesce((select jsonb_agg(to_jsonb(l) order by l.plan_key) from public.dc_plan_limits l), '[]'::jsonb),
    'data_studio', coalesce((select jsonb_agg(to_jsonb(l) order by l.plan_key) from public.ds_plan_limits l), '[]'::jsonb),
    'pdf_library', coalesce((select jsonb_agg(to_jsonb(l) order by l.plan_key) from public.pdf_plan_limits l), '[]'::jsonb));
end $$;

-- p_value null means "no limit", allowed only where the column allows it (open forms).
create or replace function public.admin_set_plan_limit(p_actor uuid, p_area text, p_plan text, p_column text, p_value numeric, p_reason text, p_ip text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_table text; v_min numeric; v_max numeric; v_bool boolean := false; v_nullable boolean := false; v_old jsonb; v_rows int;
begin
  perform public.admin_assert(p_actor, true);
  if p_reason is null or length(trim(p_reason)) < 10 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  perform public.admin_rate_check(p_actor, 'plan_limit.', 60);
  v_table := case p_area when 'data_collection' then 'dc_plan_limits' when 'data_studio' then 'ds_plan_limits' when 'pdf_library' then 'pdf_plan_limits' end;
  if v_table is null then raise exception 'setting_not_editable' using errcode = 'P0001'; end if;
  select x.lo, x.hi, x.b, x.n into v_min, v_max, v_bool, v_nullable from (values
    ('dc_plan_limits', 'max_open_forms', 0::numeric, 100000::numeric, false, true),
    ('dc_plan_limits', 'max_responses_per_month', 0, 10000000, false, false),
    ('dc_plan_limits', 'max_storage_bytes', 1048576, 1099511627776, false, false),
    ('dc_plan_limits', 'team_tools', 0, 1, true, false),
    ('dc_plan_limits', 'live_datasets', 0, 1, true, false),
    ('ds_plan_limits', 'max_datasets_per_project', 0, 10000, false, false),
    ('ds_plan_limits', 'max_rows', 1, 1000000, false, false),
    ('ds_plan_limits', 'max_columns', 1, 5000, false, false),
    ('ds_plan_limits', 'max_upload_bytes', 1048576, 1073741824, false, false),
    ('ds_plan_limits', 'max_project_storage_bytes', 1048576, 1099511627776, false, false),
    ('ds_plan_limits', 'max_versions_per_dataset', 1, 100000, false, false),
    ('ds_plan_limits', 'max_analyses_per_day', 0, 1000000, false, false),
    ('pdf_plan_limits', 'max_documents', 1, 1000000, false, false),
    ('pdf_plan_limits', 'max_storage_bytes', 1048576, 1099511627776, false, false),
    ('pdf_plan_limits', 'max_file_bytes', 1048576, 52428800, false, false)
  ) as x(t, c, lo, hi, b, n) where x.t = v_table and x.c = p_column;
  if v_min is null then raise exception 'setting_not_editable' using errcode = 'P0001'; end if;
  if p_value is null and not v_nullable then raise exception 'invalid_value' using errcode = 'P0001'; end if;
  if p_value is not null and (p_value < v_min or p_value > v_max or p_value <> trunc(p_value)) then raise exception 'invalid_value' using errcode = 'P0001'; end if;
  execute format('select to_jsonb(t) -> %L from public.%I t where plan_key = $1', p_column, v_table) into v_old using p_plan;
  if v_old is null and not exists (select 1 from public.plans where plan_key = p_plan) then raise exception 'plan_not_found' using errcode = 'P0002'; end if;
  if v_bool then
    execute format('update public.%I set %I = $1, updated_at = now() where plan_key = $2', v_table, p_column) using (p_value = 1), p_plan;
  else
    execute format('update public.%I set %I = $1, updated_at = now() where plan_key = $2', v_table, p_column) using p_value, p_plan;
  end if;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then raise exception 'plan_not_found' using errcode = 'P0002'; end if;
  perform public.admin_audit_write(p_actor, 'plan_limit.change', 'plan_limit', p_area || '.' || p_plan || '.' || p_column, trim(p_reason),
    jsonb_build_object('old', v_old, 'new', case when v_bool then to_jsonb(p_value = 1) else to_jsonb(p_value) end), p_ip);
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.admin_plan_limits(uuid) from public, anon, authenticated;
grant execute on function public.admin_plan_limits(uuid) to service_role;
revoke execute on function public.admin_set_plan_limit(uuid, text, text, text, numeric, text, text) from public, anon, authenticated;
grant execute on function public.admin_set_plan_limit(uuid, text, text, text, numeric, text, text) to service_role;
