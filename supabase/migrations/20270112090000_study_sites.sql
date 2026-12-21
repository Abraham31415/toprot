-- Study sites, worldwide (reorganisation plan, PR 9).
--   protocol_versions.sites  [{ "name", "ror_id", "country", "city", "sample_size", "region" }]: one or more study sites, each picked
--                            from the Research Organization Registry or typed, with its country (ISO 3166 two-letter code), city and
--                            planned sample size. The app keeps only known keys (lib/protocol/sites.ts); the check here guards the
--                            shape and size. Saved, compared, snapshotted and restored like every other protocol field.
-- The old single `site` column stays: the app writes the first site's name there, so everything that reads it keeps working, and the
-- app reads a protocol that has only that text as having that one site, with no country until one is added. Nothing is rewritten here,
-- since registered versions cannot change.
-- Additive and safe to run twice.

alter table public.protocol_versions add column if not exists sites jsonb not null default '[]'::jsonb;
alter table public.protocol_versions drop constraint if exists protocol_versions_sites_check;
alter table public.protocol_versions add constraint protocol_versions_sites_check
  check (jsonb_typeof(sites) = 'array' and jsonb_array_length(sites) <= 30 and pg_column_size(sites) <= 100000);

-- save_protocol_section, snapshot_protocol and restore_protocol_snapshot all read this list.
create or replace function public.protocol_content_columns() returns text[] language sql immutable
as $$ select array['study_title','short_title','study_design','site','principal_investigator_name','anticipated_start_date','anticipated_end_date','research_question',
  'target_population','setting','inclusion_criteria','exclusion_criteria','statistical_methods','primary_analysis','significance_level','analysis_software',
  'sample_size_method','sample_size_inputs','calculated_sample_size','stress_test_results','data_collection_methods','data_sources','data_management_plan',
  'ethical_approval_body','consent_process','risks_and_benefits','confidentiality_plan','design_details','background','scope','analysis_plan','sites'] $$;
