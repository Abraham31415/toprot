-- The full protocol document's missing parts, from comparing it with a Makerere MMed proposal.
--   protocol_versions.front_matter       { "registration_number", "statement", "institution", "date", "supervisors": [{ "name", "qualifications" }],
--                                          "declaration", "abstract", "abbreviations": [{ "short", "meaning" }], "definitions": [{ "term", "definition" }] }
--                                          The title page, declaration, approval page, abstract, abbreviations and operational definitions.
--   protocol_versions.study_limitations  Chapter three: study limitations.
--   protocol_versions.dissemination_plan Chapter three: dissemination of results.
--   protocol_versions.budget             { "currency", "items": [{ "category", "item", "quantity", "unit_cost" }], "notes" }: the budget appendix.
--   protocol_versions.work_plan          { "activities": [{ "activity", "start", "end" }] } with months as YYYY-MM: the timeline appendix.
--   protocol_versions.extra_appendices   [{ "title", "text" }]: further appendices, such as grading scales.
-- The app keeps only known keys (lib/protocol/front-matter.ts, budget.ts, work-plan.ts); the checks here guard the shape and size.
-- Saved, compared, snapshotted, restored and copied to an amendment like every other protocol field. Additive and safe to run twice.

alter table public.protocol_versions add column if not exists front_matter jsonb not null default '{}'::jsonb;
alter table public.protocol_versions add column if not exists study_limitations text;
alter table public.protocol_versions add column if not exists dissemination_plan text;
alter table public.protocol_versions add column if not exists budget jsonb not null default '{}'::jsonb;
alter table public.protocol_versions add column if not exists work_plan jsonb not null default '{}'::jsonb;
alter table public.protocol_versions add column if not exists extra_appendices jsonb not null default '[]'::jsonb;

alter table public.protocol_versions drop constraint if exists protocol_versions_front_matter_check;
alter table public.protocol_versions add constraint protocol_versions_front_matter_check
  check (jsonb_typeof(front_matter) = 'object' and pg_column_size(front_matter) <= 200000);
alter table public.protocol_versions drop constraint if exists protocol_versions_study_limitations_check;
alter table public.protocol_versions add constraint protocol_versions_study_limitations_check
  check (study_limitations is null or length(study_limitations) <= 20000);
alter table public.protocol_versions drop constraint if exists protocol_versions_dissemination_plan_check;
alter table public.protocol_versions add constraint protocol_versions_dissemination_plan_check
  check (dissemination_plan is null or length(dissemination_plan) <= 20000);
alter table public.protocol_versions drop constraint if exists protocol_versions_budget_check;
alter table public.protocol_versions add constraint protocol_versions_budget_check
  check (jsonb_typeof(budget) = 'object' and pg_column_size(budget) <= 100000);
alter table public.protocol_versions drop constraint if exists protocol_versions_work_plan_check;
alter table public.protocol_versions add constraint protocol_versions_work_plan_check
  check (jsonb_typeof(work_plan) = 'object' and pg_column_size(work_plan) <= 50000);
alter table public.protocol_versions drop constraint if exists protocol_versions_extra_appendices_check;
alter table public.protocol_versions add constraint protocol_versions_extra_appendices_check
  check (jsonb_typeof(extra_appendices) = 'array' and pg_column_size(extra_appendices) <= 200000);

-- save_protocol_section, snapshot_protocol and restore_protocol_snapshot all read this list.
create or replace function public.protocol_content_columns() returns text[] language sql immutable
as $$ select array['study_title','short_title','study_design','site','principal_investigator_name','anticipated_start_date','anticipated_end_date','research_question',
  'target_population','setting','inclusion_criteria','exclusion_criteria','statistical_methods','primary_analysis','significance_level','analysis_software',
  'sample_size_method','sample_size_inputs','calculated_sample_size','stress_test_results','data_collection_methods','data_sources','data_management_plan',
  'ethical_approval_body','consent_process','risks_and_benefits','confidentiality_plan','design_details','background','scope','analysis_plan','sites',
  'objective_sample_sizes','literature_review_id','conceptual_framework','protocol_document_id',
  'front_matter','study_limitations','dissemination_plan','budget','work_plan','extra_appendices'] $$;
