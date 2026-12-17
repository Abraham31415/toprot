-- Design-specific protocol fields (frontend/src/lib/protocol/design-details.ts): randomisation for a trial, the reference standard
-- for a diagnostic accuracy study, the sampling technique for a cross-sectional study, and so on. Stored together as one JSON object
-- of { field key: text }, so new fields need no migration. The app keeps only known keys with text values; the check here only
-- guards the shape and size.

alter table public.protocol_versions
  add column if not exists design_details jsonb not null default '{}'::jsonb;

alter table public.protocol_versions drop constraint if exists protocol_versions_design_details_check;
alter table public.protocol_versions add constraint protocol_versions_design_details_check
  check (jsonb_typeof(design_details) = 'object' and pg_column_size(design_details) <= 400000);

-- Saved, compared, snapshotted and restored like every other protocol field (save_protocol_section, snapshot_protocol,
-- restore_protocol_snapshot all read this list).
create or replace function public.protocol_content_columns() returns text[] language sql immutable
as $$ select array['study_title','short_title','study_design','site','principal_investigator_name','anticipated_start_date','anticipated_end_date','research_question',
  'target_population','setting','inclusion_criteria','exclusion_criteria','statistical_methods','primary_analysis','significance_level','analysis_software',
  'sample_size_method','sample_size_inputs','calculated_sample_size','stress_test_results','data_collection_methods','data_sources','data_management_plan',
  'ethical_approval_body','consent_process','risks_and_benefits','confidentiality_plan','design_details'] $$;
