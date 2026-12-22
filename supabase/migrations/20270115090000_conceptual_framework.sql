-- Conceptual framework (reorganisation plan, PR 13).
--   protocol_versions.conceptual_framework  { "boxes": [{ "id", "variable", "label", "group", "x", "y" }], "arrows": [{ "from", "to" }],
--                                              "titles": { "independent", "confounder", "dependent" } }
-- Boxes for the study's variables in three groups, joined by arrows, as the researcher arranged them. The app keeps only known keys
-- (lib/protocol/framework.ts); the check here guards the shape and size. Saved, compared, snapshotted and restored like every other
-- protocol field. Additive and safe to run twice.

alter table public.protocol_versions add column if not exists conceptual_framework jsonb not null default '{}'::jsonb;
alter table public.protocol_versions drop constraint if exists protocol_versions_conceptual_framework_check;
alter table public.protocol_versions add constraint protocol_versions_conceptual_framework_check
  check (jsonb_typeof(conceptual_framework) = 'object' and pg_column_size(conceptual_framework) <= 100000);

-- save_protocol_section, snapshot_protocol and restore_protocol_snapshot all read this list.
create or replace function public.protocol_content_columns() returns text[] language sql immutable
as $$ select array['study_title','short_title','study_design','site','principal_investigator_name','anticipated_start_date','anticipated_end_date','research_question',
  'target_population','setting','inclusion_criteria','exclusion_criteria','statistical_methods','primary_analysis','significance_level','analysis_software',
  'sample_size_method','sample_size_inputs','calculated_sample_size','stress_test_results','data_collection_methods','data_sources','data_management_plan',
  'ethical_approval_body','consent_process','risks_and_benefits','confidentiality_plan','design_details','background','scope','analysis_plan','sites',
  'objective_sample_sizes','literature_review_id','conceptual_framework'] $$;
