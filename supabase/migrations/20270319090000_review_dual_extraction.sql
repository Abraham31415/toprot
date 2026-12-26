-- Several outcomes per study, and two people extracting and appraising each study independently.
--
-- 1. review_extraction_forms.outcomes lists the outcomes a review extracts results for. Fields marked "per outcome" on the form are
--    filled once for each, so one study can give results for several outcomes (stored in the same record, keyed field@outcome).
-- 2. study_review_settings.dual_extraction: two people extract each study's data and judge its risk of bias on their own, then compare
--    and save the agreed version (Cochrane Handbook 5.5.2: double extraction of outcome data). Each reviewer's own copy has
--    reviewer_id set; the agreed record, which analyses and plots use, has none, as every record made before this update.
--    Reviewers can write only their own copy and the agreed one.
-- 3. study_references_merge (last defined in 20270318090000_review_study_reports.sql) keeps each reviewer's copy when duplicates are
--    merged. Everything else it does is unchanged.
--
-- Needs 20270318090000_review_study_reports.sql first. Safe to run more than once.

alter table public.review_extraction_forms add column if not exists outcomes jsonb not null default '[]'::jsonb;
alter table public.review_extraction_forms drop constraint if exists review_extraction_forms_outcomes_check;
alter table public.review_extraction_forms add constraint review_extraction_forms_outcomes_check
  check (jsonb_typeof(outcomes) = 'array' and jsonb_array_length(outcomes) <= 30 and octet_length(outcomes::text) <= 10000);

alter table public.study_review_settings add column if not exists dual_extraction boolean not null default false;

alter table public.review_extraction_records add column if not exists reviewer_id uuid references public.profiles (id) on delete cascade;
alter table public.review_extraction_records drop constraint if exists review_extraction_records_study_id_reference_id_key;
create unique index if not exists review_extraction_records_one_per_reviewer
  on public.review_extraction_records (study_id, reference_id, coalesce(reviewer_id, '00000000-0000-0000-0000-000000000000'::uuid));

alter table public.review_rob_assessments add column if not exists reviewer_id uuid references public.profiles (id) on delete cascade;
alter table public.review_rob_assessments drop constraint if exists review_rob_assessments_study_id_reference_id_tool_outcome_key;
create unique index if not exists review_rob_assessments_one_per_reviewer
  on public.review_rob_assessments (study_id, reference_id, tool, outcome, coalesce(reviewer_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- Owners and editors write the agreed records and their own copies, never another reviewer's copy.
drop policy if exists review_extraction_records_insert on public.review_extraction_records;
create policy review_extraction_records_insert on public.review_extraction_records for insert to authenticated
  with check (study_id in (select public.my_study_ids(true)) and updated_by = (select auth.uid()) and (reviewer_id is null or reviewer_id = (select auth.uid())));
drop policy if exists review_extraction_records_update on public.review_extraction_records;
create policy review_extraction_records_update on public.review_extraction_records for update to authenticated
  using (study_id in (select public.my_study_ids(true)) and (reviewer_id is null or reviewer_id = (select auth.uid())))
  with check (study_id in (select public.my_study_ids(true)) and updated_by = (select auth.uid()) and (reviewer_id is null or reviewer_id = (select auth.uid())));
drop policy if exists review_extraction_records_delete on public.review_extraction_records;
create policy review_extraction_records_delete on public.review_extraction_records for delete to authenticated
  using (study_id in (select public.my_study_ids(true)) and (reviewer_id is null or reviewer_id = (select auth.uid())));

drop policy if exists review_rob_assessments_insert on public.review_rob_assessments;
create policy review_rob_assessments_insert on public.review_rob_assessments for insert to authenticated
  with check (study_id in (select public.my_study_ids(true)) and updated_by = (select auth.uid()) and (reviewer_id is null or reviewer_id = (select auth.uid())));
drop policy if exists review_rob_assessments_update on public.review_rob_assessments;
create policy review_rob_assessments_update on public.review_rob_assessments for update to authenticated
  using (study_id in (select public.my_study_ids(true)) and (reviewer_id is null or reviewer_id = (select auth.uid())))
  with check (study_id in (select public.my_study_ids(true)) and updated_by = (select auth.uid()) and (reviewer_id is null or reviewer_id = (select auth.uid())));
drop policy if exists review_rob_assessments_delete on public.review_rob_assessments;
create policy review_rob_assessments_delete on public.review_rob_assessments for delete to authenticated
  using (study_id in (select public.my_study_ids(true)) and (reviewer_id is null or reviewer_id = (select auth.uid())));

create or replace function public.study_references_merge(p_study uuid, p_keep uuid, p_remove uuid[], p_documents jsonb default '[]'::jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_doc jsonb;
  v_rows int;
  v_id uuid;
begin
  if not public.can_write_study(p_study) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_keep is null or coalesce(cardinality(p_remove), 0) = 0 or cardinality(p_remove) > 20 or p_keep = any (p_remove) then
    raise exception 'bad_request' using errcode = '22023';
  end if;
  if (select count(*) from public.study_references where study_id = p_study and (id = p_keep or id = any (p_remove)))
     <> 1 + (select count(distinct x) from unnest(p_remove) x) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  -- Writing documents: citations re-pointed by the app, saved only if nobody saved the document since it was read.
  for v_doc in select * from jsonb_array_elements(coalesce(p_documents, '[]'::jsonb)) loop
    update public.manuscripts
       set content = v_doc -> 'content', revision = revision + 1, updated_at = now()
     where id = (v_doc ->> 'id')::uuid and study_id = p_study and revision = (v_doc ->> 'revision')::int;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then raise exception 'document_changed' using errcode = '40001'; end if;
  end loop;

  -- Background citations in the draft protocol (registered versions are never changed).
  foreach v_id in array p_remove loop
    update public.protocol_versions
       set background = replace(background::text, v_id::text, p_keep::text)::jsonb
     where study_id = p_study and status = 'draft' and background::text like '%' || v_id::text || '%';
  end loop;

  -- Linked PDFs and their filing under this project.
  update public.pdf_documents set reference_id = p_keep where reference_id = any (p_remove);
  update public.pdf_document_projects set reference_id = p_keep where reference_id = any (p_remove);

  -- Rows that may exist once per reference: the kept reference's row wins; otherwise the first duplicate's row moves over.
  if not exists (select 1 from public.study_evidence where study_id = p_study and reference_id = p_keep) then
    update public.study_evidence set reference_id = p_keep
     where study_id = p_study and reference_id = (select reference_id from public.study_evidence where study_id = p_study and reference_id = any (p_remove) order by updated_at desc limit 1);
  end if;
  if not exists (select 1 from public.reference_screening where study_id = p_study and reference_id = p_keep) then
    update public.reference_screening set reference_id = p_keep
     where study_id = p_study and reference_id = (select reference_id from public.reference_screening where study_id = p_study and reference_id = any (p_remove) limit 1);
  end if;
  if not exists (select 1 from public.reference_screening_suggestions where study_id = p_study and reference_id = p_keep) then
    update public.reference_screening_suggestions set reference_id = p_keep
     where study_id = p_study and reference_id = (select reference_id from public.reference_screening_suggestions where study_id = p_study and reference_id = any (p_remove) limit 1);
  end if;
  update public.team_references t set reference_id = p_keep
   where t.reference_id = any (p_remove)
     and not exists (select 1 from public.team_references k where k.team_id = t.team_id and k.reference_id = p_keep)
     and t.id = (select min(x.id::text)::uuid from public.team_references x where x.team_id = t.team_id and x.reference_id = any (p_remove));

  -- Review work on the duplicates (20270301-03): each reviewer's own screening vote per stage, the extraction record, and each
  -- appraisal (per tool and outcome). Where the kept reference has none, the latest from a duplicate moves over; otherwise the kept
  -- reference's stays and the duplicate's goes with it.
  update public.reference_screening_votes v set reference_id = p_keep
   where v.study_id = p_study and v.reference_id = any (p_remove)
     and not exists (select 1 from public.reference_screening_votes k where k.study_id = p_study and k.reference_id = p_keep and k.reviewer_id = v.reviewer_id and k.stage = v.stage)
     and v.id = (select x.id from public.reference_screening_votes x where x.study_id = p_study and x.reference_id = any (p_remove) and x.reviewer_id = v.reviewer_id and x.stage = v.stage
                  order by x.updated_at desc, x.id limit 1);
  -- Extraction records and appraisals are kept per reviewer (20270319090000_review_dual_extraction.sql): the agreed record (no reviewer)
  -- and each reviewer's own move over where the kept reference has none of that kind.
  update public.review_extraction_records r set reference_id = p_keep
   where r.study_id = p_study and r.reference_id = any (p_remove)
     and not exists (select 1 from public.review_extraction_records k where k.study_id = p_study and k.reference_id = p_keep and k.reviewer_id is not distinct from r.reviewer_id)
     and r.id = (select x.id from public.review_extraction_records x where x.study_id = p_study and x.reference_id = any (p_remove) and x.reviewer_id is not distinct from r.reviewer_id
                  order by x.updated_at desc, x.id limit 1);
  update public.review_rob_assessments a set reference_id = p_keep
   where a.study_id = p_study and a.reference_id = any (p_remove)
     and not exists (select 1 from public.review_rob_assessments k where k.study_id = p_study and k.reference_id = p_keep and k.tool = a.tool and k.outcome = a.outcome and k.reviewer_id is not distinct from a.reviewer_id)
     and a.id = (select x.id from public.review_rob_assessments x where x.study_id = p_study and x.reference_id = any (p_remove) and x.tool = a.tool and x.outcome = a.outcome
                  and x.reviewer_id is not distinct from a.reviewer_id order by x.updated_at desc, x.id limit 1);

  -- Report links (20270318090000_review_study_reports.sql): links that would tie the kept reference to itself go; links to a duplicate
  -- as a study's main report point at the kept reference; a duplicate's own link moves over when the kept reference has none.
  delete from public.review_report_links
   where study_id = p_study and ((reference_id = p_keep and main_reference_id = any (p_remove)) or (reference_id = any (p_remove) and main_reference_id = p_keep));
  update public.review_report_links set main_reference_id = p_keep where study_id = p_study and main_reference_id = any (p_remove);
  if not exists (select 1 from public.review_report_links where study_id = p_study and reference_id = p_keep) then
    update public.review_report_links set reference_id = p_keep
     where study_id = p_study and reference_id = (select reference_id from public.review_report_links where study_id = p_study and reference_id = any (p_remove) and main_reference_id <> p_keep order by created_at desc limit 1);
  end if;

  delete from public.study_references where study_id = p_study and id = any (p_remove);
end $$;

revoke all on function public.study_references_merge(uuid, uuid, uuid[], jsonb) from public, anon;
grant execute on function public.study_references_merge(uuid, uuid, uuid[], jsonb) to authenticated;
