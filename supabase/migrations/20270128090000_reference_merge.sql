-- Plan PR 33: merging duplicate references keeps everything that pointed at them.
-- Before, merging deleted the duplicates outright: citations to them in Writing documents were dropped the next time the document
-- opened, linked PDFs lost their reference, and reading notes and screening decisions on the duplicates were deleted.
-- study_references_merge moves all of these to the reference that is kept, in one transaction, then deletes the duplicates.
-- Where both the kept reference and a duplicate have a row that may exist only once (reading notes, screening decision, AI screening
-- suggestion, team share), the kept reference's row stays and the duplicate's is dropped. Only project owners and editors can merge.
-- p_documents carries the Writing documents with their citations already pointed at the kept reference, each with the revision it was
-- read at; a document saved by someone else in the meantime stops the merge so nothing is overwritten.
-- Safe to run more than once.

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

  delete from public.study_references where study_id = p_study and id = any (p_remove);
end $$;

revoke all on function public.study_references_merge(uuid, uuid, uuid[], jsonb) from public, anon;
grant execute on function public.study_references_merge(uuid, uuid, uuid[], jsonb) to authenticated;
