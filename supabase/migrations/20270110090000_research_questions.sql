-- Research questions and objective links (reorganisation plan, PR 7).
--   protocol_objectives.ref                a stable id for each objective. The protocol builder saves objectives by replacing the
--                                          whole list, so the row id changes on every save; ref stays the same, is kept when an
--                                          amendment copies the protocol, and is what every link below points to.
--   protocol_objectives.research_question  the research question for a specific objective. The protocol's own research_question
--                                          stays the main question, which goes with the general objective.
--   protocol_variables.objective_refs      the objectives each variable serves.
--   protocol_versions.analysis_plan        planned analyses: [{ "objective_ref", "outcome", "exposure", "method" }], outcome and
--                                          exposure being variable slugs. Saved, compared, snapshotted and restored like every
--                                          other protocol field. The app keeps only known keys (lib/protocol/objective-links.ts).
--   ds_analyses.objective_ref              the objective a saved Data Studio result answers.
-- Additive and safe to run twice.

-- 1. Objectives -------------------------------------------------------------------------------------------------------------------------

alter table public.protocol_objectives add column if not exists ref uuid not null default gen_random_uuid();
alter table public.protocol_objectives add column if not exists research_question text;
alter table public.protocol_objectives drop constraint if exists protocol_objectives_research_question_check;
alter table public.protocol_objectives add constraint protocol_objectives_research_question_check
  check (research_question is null or char_length(research_question) <= 4000);
create unique index if not exists protocol_objectives_version_ref_idx on public.protocol_objectives (protocol_version_id, ref);

-- 2. Variables --------------------------------------------------------------------------------------------------------------------------

alter table public.protocol_variables add column if not exists objective_refs uuid[] not null default '{}';
alter table public.protocol_variables drop constraint if exists protocol_variables_objective_refs_check;
alter table public.protocol_variables add constraint protocol_variables_objective_refs_check
  check (coalesce(array_length(objective_refs, 1), 0) <= 100);

-- 3. Planned analyses -------------------------------------------------------------------------------------------------------------------

alter table public.protocol_versions add column if not exists analysis_plan jsonb not null default '[]'::jsonb;
alter table public.protocol_versions drop constraint if exists protocol_versions_analysis_plan_check;
alter table public.protocol_versions add constraint protocol_versions_analysis_plan_check
  check (jsonb_typeof(analysis_plan) = 'array' and pg_column_size(analysis_plan) <= 200000);

-- save_protocol_section, snapshot_protocol and restore_protocol_snapshot all read this list.
create or replace function public.protocol_content_columns() returns text[] language sql immutable
as $$ select array['study_title','short_title','study_design','site','principal_investigator_name','anticipated_start_date','anticipated_end_date','research_question',
  'target_population','setting','inclusion_criteria','exclusion_criteria','statistical_methods','primary_analysis','significance_level','analysis_software',
  'sample_size_method','sample_size_inputs','calculated_sample_size','stress_test_results','data_collection_methods','data_sources','data_management_plan',
  'ethical_approval_body','consent_process','risks_and_benefits','confidentiality_plan','design_details','background','scope','analysis_plan'] $$;

-- 4. Data Studio results ----------------------------------------------------------------------------------------------------------------

-- Only result, config, version_id, method, status and engine_version are locked by ds_analysis_guard, so the link can change later.
alter table public.ds_analyses add column if not exists objective_ref uuid;

-- 5. Replace-all saves keep the new fields ----------------------------------------------------------------------------------------------
-- Same checks as before (20261109130000_atomic_protocol_replace.sql); only the columns read from each row are new. A row without a
-- ref gets a fresh one.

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
  if not is_study_owner(v_study_id) then
    raise exception 'Only the study owner can edit protocol objectives' using errcode = '42501';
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
  if not is_study_owner(v_study_id) then
    raise exception 'Only the study owner can edit protocol variables' using errcode = '42501';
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
