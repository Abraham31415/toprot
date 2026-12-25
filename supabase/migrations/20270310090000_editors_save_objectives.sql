-- Editors can save objectives and variables.
-- The protocol page lets owners and editors (can_write_study) edit, and the text sections save through save_protocol_section, which
-- already checks can_write_study. replace_protocol_objectives and replace_protocol_variables still checked is_study_owner, so an
-- editor's Objectives and Variables changes failed to save. The row policies already let editors write these tables
-- (20261120090000_collab_foundation.sql). Both functions are recreated exactly as in 20270110090000_research_questions.sql, with
-- only the permission check (and its message) changed. Safe to run twice.

create or replace function public.replace_protocol_objectives(version_id uuid, rows jsonb)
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
    raise exception 'Only the study owner or an editor can edit protocol objectives' using errcode = '42501';
  end if;
  if v_status <> 'draft' then
    raise exception 'Only a draft protocol version can be edited' using errcode = '55000';
  end if;

  delete from protocol_objectives po where po.protocol_version_id = version_id;

  insert into protocol_objectives (protocol_version_id, objective_type, description, display_order, ref, research_question)
  select version_id, x.objective_type, x.description, (e.ord - 1)::int, coalesce(x.ref, gen_random_uuid()), nullif(btrim(x.research_question), '')
  from jsonb_array_elements(rows) with ordinality as e(elem, ord)
  cross join lateral jsonb_to_record(e.elem) as x(objective_type objective_type, description text, ref uuid, research_question text)
  order by e.ord;
end;
$$;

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
    unit, value_labels, measurement_timepoint, description, display_order, objective_refs
  )
  select
    version_id, x.variable_name, x.variable_slug, x.variable_type,
    coalesce(x.role, 'other'::variable_role),
    x.unit, x.value_labels, x.measurement_timepoint, x.description, (e.ord - 1)::int,
    coalesce(x.objective_refs, '{}')
  from jsonb_array_elements(rows) with ordinality as e(elem, ord)
  cross join lateral jsonb_to_record(e.elem) as x(
    variable_name text, variable_slug text, variable_type variable_type, role variable_role,
    unit text, value_labels jsonb, measurement_timepoint text, description text, objective_refs uuid[]
  )
  order by e.ord;
end;
$$;

revoke all on function public.replace_protocol_objectives(uuid, jsonb) from public, anon;
revoke all on function public.replace_protocol_variables(uuid, jsonb) from public, anon;
grant execute on function public.replace_protocol_objectives(uuid, jsonb) to authenticated;
grant execute on function public.replace_protocol_variables(uuid, jsonb) to authenticated;
