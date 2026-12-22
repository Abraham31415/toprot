-- The full protocol document in Writing (reorganisation plan, PR 14).
--   manuscripts.template                     gains 'protocol': the study protocol, filled from the protocol builder.
--   protocol_versions.protocol_document_id   the Writing document that holds the version's full protocol, edited and downloaded there.
-- As with the literature review link (20270114090000): a plain id, checked by a trigger to belong to the same project, and dropped
-- when the document no longer exists. A protocol content column, so it is saved, snapshotted and restored; a new protocol version
-- (amendment) gets its own copy of the document, made by the app. Additive and safe to run twice.

-- The list here must match TemplateId in frontend/src/lib/writing/templates.ts.
alter table public.manuscripts drop constraint if exists manuscripts_template_check;
alter table public.manuscripts add constraint manuscripts_template_check check (template in (
  'blank', 'research_proposal', 'original_article', 'observational_article', 'trial_article',
  'diagnostic_accuracy_article', 'qualitative_article', 'systematic_review', 'case_report', 'thesis', 'dissertation',
  'conference_abstract', 'literature_review', 'protocol'));

alter table public.protocol_versions add column if not exists protocol_document_id uuid;

create or replace function public.protocol_document_check() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_study uuid;
begin
  if new.protocol_document_id is not null and (tg_op = 'INSERT' or new.protocol_document_id is distinct from old.protocol_document_id) then
    select m.study_id into v_study from public.manuscripts m where m.id = new.protocol_document_id;
    if not found then new.protocol_document_id := null;
    elsif v_study is distinct from new.study_id then raise exception 'protocol_document_not_in_study' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.protocol_document_check() from public, anon, authenticated;

drop trigger if exists protocol_document_check on public.protocol_versions;
create trigger protocol_document_check before insert or update of protocol_document_id on public.protocol_versions
  for each row execute function public.protocol_document_check();

-- save_protocol_section, snapshot_protocol and restore_protocol_snapshot all read this list.
create or replace function public.protocol_content_columns() returns text[] language sql immutable
as $$ select array['study_title','short_title','study_design','site','principal_investigator_name','anticipated_start_date','anticipated_end_date','research_question',
  'target_population','setting','inclusion_criteria','exclusion_criteria','statistical_methods','primary_analysis','significance_level','analysis_software',
  'sample_size_method','sample_size_inputs','calculated_sample_size','stress_test_results','data_collection_methods','data_sources','data_management_plan',
  'ethical_approval_body','consent_process','risks_and_benefits','confidentiality_plan','design_details','background','scope','analysis_plan','sites',
  'objective_sample_sizes','literature_review_id','conceptual_framework','protocol_document_id'] $$;
