-- Protocol front sections, part 1 (reorganisation plan, PR 6): background, problem statement, justification and scope.
--   background  short fields the protocol builder joins into full sections in the download: the burden (global, regional, local),
--               what is already known, the problem, the gap and why this study is needed, each with the project references it
--               cites: { "burden_global": text, ..., "refs": { "known": [study_references.id, ...] } }. The app keeps only known
--               keys (lib/protocol/background.ts); the check here only guards the shape and size.
--   scope       where, who, what and when the study covers.
-- Both are saved, compared, snapshotted and restored like every other protocol field. Additive and safe to run twice.

alter table public.protocol_versions add column if not exists background jsonb not null default '{}'::jsonb;
alter table public.protocol_versions add column if not exists scope text;

alter table public.protocol_versions drop constraint if exists protocol_versions_background_check;
alter table public.protocol_versions add constraint protocol_versions_background_check
  check (jsonb_typeof(background) = 'object' and pg_column_size(background) <= 400000);
alter table public.protocol_versions drop constraint if exists protocol_versions_scope_check;
alter table public.protocol_versions add constraint protocol_versions_scope_check check (scope is null or char_length(scope) <= 20000);

-- save_protocol_section, snapshot_protocol and restore_protocol_snapshot all read this list.
create or replace function public.protocol_content_columns() returns text[] language sql immutable
as $$ select array['study_title','short_title','study_design','site','principal_investigator_name','anticipated_start_date','anticipated_end_date','research_question',
  'target_population','setting','inclusion_criteria','exclusion_criteria','statistical_methods','primary_analysis','significance_level','analysis_software',
  'sample_size_method','sample_size_inputs','calculated_sample_size','stress_test_results','data_collection_methods','data_sources','data_management_plan',
  'ethical_approval_body','consent_process','risks_and_benefits','confidentiality_plan','design_details','background','scope'] $$;
