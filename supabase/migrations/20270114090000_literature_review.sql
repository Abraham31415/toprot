-- Literature review, chapter two of the protocol (reorganisation plan, PR 12).
--   manuscripts.template            gains 'literature_review': a Writing document with headings by theme or by objective.
--   protocol_versions.literature_review_id   the Writing document that holds the version's chapter two.
-- The link is a plain id, not a foreign key, so deleting the document never has to touch a registered (locked) version: a link to a
-- document that no longer exists reads as no literature review. A trigger checks that the document belongs to the same project, and
-- drops a link to a document that no longer exists.
-- The link is a protocol content column, so it is saved, compared, snapshotted and restored like every other field. A new protocol
-- version (amendment) gets its own copy of the document, made by the app. Additive and safe to run twice.

-- The list here must match TemplateId in frontend/src/lib/writing/templates.ts.
alter table public.manuscripts drop constraint if exists manuscripts_template_check;
alter table public.manuscripts add constraint manuscripts_template_check check (template in (
  'blank', 'research_proposal', 'original_article', 'observational_article', 'trial_article',
  'diagnostic_accuracy_article', 'qualitative_article', 'systematic_review', 'case_report', 'thesis', 'dissertation',
  'conference_abstract', 'literature_review'));

alter table public.protocol_versions add column if not exists literature_review_id uuid;

create or replace function public.protocol_literature_review_check() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_study uuid;
begin
  if new.literature_review_id is not null and (tg_op = 'INSERT' or new.literature_review_id is distinct from old.literature_review_id) then
    select m.study_id into v_study from public.manuscripts m where m.id = new.literature_review_id;
    -- A document deleted since (for example when an older snapshot is restored) simply leaves no link.
    if not found then new.literature_review_id := null;
    elsif v_study is distinct from new.study_id then raise exception 'literature_review_not_in_study' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.protocol_literature_review_check() from public, anon, authenticated;

drop trigger if exists protocol_literature_review_check on public.protocol_versions;
create trigger protocol_literature_review_check before insert or update of literature_review_id on public.protocol_versions
  for each row execute function public.protocol_literature_review_check();

-- save_protocol_section, snapshot_protocol and restore_protocol_snapshot all read this list.
create or replace function public.protocol_content_columns() returns text[] language sql immutable
as $$ select array['study_title','short_title','study_design','site','principal_investigator_name','anticipated_start_date','anticipated_end_date','research_question',
  'target_population','setting','inclusion_criteria','exclusion_criteria','statistical_methods','primary_analysis','significance_level','analysis_software',
  'sample_size_method','sample_size_inputs','calculated_sample_size','stress_test_results','data_collection_methods','data_sources','data_management_plan',
  'ethical_approval_body','consent_process','risks_and_benefits','confidentiality_plan','design_details','background','scope','analysis_plan','sites',
  'objective_sample_sizes','literature_review_id'] $$;
