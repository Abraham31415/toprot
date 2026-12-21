-- Sample size per objective (reorganisation plan, PR 10).
--   protocol_versions.objective_sample_sizes  { "calcs": { "<objective ref>": { "method", "inputs", "reason" } },
--                                               "adjust": { "nonresponse", "deff", "population" } }
-- One calculation per specific objective (or "none", with a reason), and the study-wide adjustments. The largest result after the
-- adjustments is saved as calculated_sample_size, so everything that reads the study's sample size keeps working. Results are worked out
-- in the browser from these inputs (lib/protocol/objective-sample-size.ts); the app keeps only known keys, and the check here guards the
-- shape and size. Saved, compared, snapshotted and restored like every other protocol field. An existing single calculation is left as
-- it is. Additive and safe to run twice.

alter table public.protocol_versions add column if not exists objective_sample_sizes jsonb not null default '{}'::jsonb;
alter table public.protocol_versions drop constraint if exists protocol_versions_objective_sample_sizes_check;
alter table public.protocol_versions add constraint protocol_versions_objective_sample_sizes_check
  check (jsonb_typeof(objective_sample_sizes) = 'object' and pg_column_size(objective_sample_sizes) <= 100000);

-- save_protocol_section, snapshot_protocol and restore_protocol_snapshot all read this list.
create or replace function public.protocol_content_columns() returns text[] language sql immutable
as $$ select array['study_title','short_title','study_design','site','principal_investigator_name','anticipated_start_date','anticipated_end_date','research_question',
  'target_population','setting','inclusion_criteria','exclusion_criteria','statistical_methods','primary_analysis','significance_level','analysis_software',
  'sample_size_method','sample_size_inputs','calculated_sample_size','stress_test_results','data_collection_methods','data_sources','data_management_plan',
  'ethical_approval_body','consent_process','risks_and_benefits','confidentiality_plan','design_details','background','scope','analysis_plan','sites',
  'objective_sample_sizes'] $$;
