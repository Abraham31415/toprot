-- Variable groups for the conceptual framework.
--   protocol_variables.variable_group   The group a variable belongs to, such as "Host factors" or "COPD medications". The conceptual
--                                        framework draws one box per group, listing its variables, the way protocols usually present it,
--                                        and the Study variables section lists each role's variables by group. Empty for no group.
-- replace_protocol_variables is recreated exactly as in 20270310090000_editors_save_objectives.sql, with only variable_group added.
-- Additive and safe to run twice.

alter table public.protocol_variables add column if not exists variable_group text;
alter table public.protocol_variables drop constraint if exists protocol_variables_variable_group_check;
alter table public.protocol_variables add constraint protocol_variables_variable_group_check
  check (variable_group is null or char_length(variable_group) <= 80);

create or replace function public.replace_protocol_variables(version_id uuid, rows jsonb)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_study_id uuid;
  v_status protocol_status;
begin
  if rows is null or jsonb_typeof(rows) <> 'array' then
    raise exception 'rows must be a JSON array' using errcode = '22023';
  end if;

  select pv.study_id, pv.status into v_study_id, v_status
  from protocol_versions pv
  where pv.id = version_id
  for update;

  if not found then
    raise exception 'Protocol version not found' using errcode = 'P0002';
  end if;
  if not public.can_write_study(v_study_id) then
    raise exception 'Only the study owner or an editor can edit protocol variables' using errcode = '42501';
  end if;
  if v_status <> 'draft' then
    raise exception 'Only a draft protocol version can be edited' using errcode = '55000';
  end if;

  delete from protocol_variables pvar where pvar.protocol_version_id = version_id;

  insert into protocol_variables (
    protocol_version_id, variable_name, variable_slug, variable_type, role,
    unit, value_labels, measurement_timepoint, description, display_order, objective_refs, variable_group
  )
  select
    version_id, x.variable_name, x.variable_slug, x.variable_type,
    coalesce(x.role, 'other'::variable_role),
    x.unit, x.value_labels, x.measurement_timepoint, x.description, (e.ord - 1)::int,
    coalesce(x.objective_refs, '{}'),
    nullif(left(btrim(x.variable_group), 80), '')
  from jsonb_array_elements(rows) with ordinality as e(elem, ord)
  cross join lateral jsonb_to_record(e.elem) as x(
    variable_name text, variable_slug text, variable_type variable_type, role variable_role,
    unit text, value_labels jsonb, measurement_timepoint text, description text, objective_refs uuid[], variable_group text
  )
  order by e.ord;
end;
$$;

revoke all on function public.replace_protocol_variables(uuid, jsonb) from public, anon;
grant execute on function public.replace_protocol_variables(uuid, jsonb) to authenticated;
