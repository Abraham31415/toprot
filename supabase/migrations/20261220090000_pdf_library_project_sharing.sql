-- PDF library: share a PDF with the team of the project it is linked to.
--
-- The library stays private by default. The owner can switch on "share with the project team" for a PDF linked to one of their
-- projects (studies). Then everyone who can read that project (owner, editors, reviewers, viewers) can open the PDF, its text and the
-- owner's highlights and notes, and search it; those who can write to the project can also quote it into the evidence table.
-- Only the owner can change, link, share or delete the PDF, or add highlights to it.
-- Linking the PDF to a different project, or unlinking it, switches sharing off, so it never moves to another team unseen.
-- Run in one transaction. Safe to run more than once.

alter table public.pdf_documents add column if not exists shared_with_project boolean not null default false;
comment on column public.pdf_documents.shared_with_project is 'When true, people who can read study_id can read this PDF, its text and its annotations. Owner-set.';
grant update (shared_with_project) on public.pdf_documents to authenticated;
create index if not exists pdf_documents_shared_idx on public.pdf_documents (study_id) where shared_with_project;

-- Whether the signed-in user can read this PDF: their own, or shared with a project they can read.
create or replace function public.can_read_pdf(p_document_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.pdf_documents d
     where d.id = p_document_id
       and (d.owner_id = auth.uid() or (d.shared_with_project and d.study_id is not null and public.can_read_study(d.study_id))));
$$;
revoke execute on function public.can_read_pdf(uuid) from public, anon;
grant execute on function public.can_read_pdf(uuid) to authenticated;

drop policy if exists "pdf_documents_project_read" on public.pdf_documents;
create policy "pdf_documents_project_read" on public.pdf_documents for select
  using (shared_with_project and study_id is not null and public.can_read_study(study_id));

drop policy if exists "pdf_chunks_project_read" on public.pdf_chunks;
create policy "pdf_chunks_project_read" on public.pdf_chunks for select using (public.can_read_pdf(document_id));

drop policy if exists "pdf_annotations_project_read" on public.pdf_annotations;
create policy "pdf_annotations_project_read" on public.pdf_annotations for select using (public.can_read_pdf(document_id));

-- Sharing goes off when the project link changes or goes (including when the project is deleted), unless the same change sets it.
create or replace function public.pdf_documents_sharing_follows_link() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.study_id is null then new.shared_with_project := false;
  elsif new.study_id is distinct from old.study_id and new.shared_with_project is not distinct from old.shared_with_project then new.shared_with_project := false;
  end if;
  return new;
end $$;
drop trigger if exists pdf_documents_sharing_follows_link on public.pdf_documents;
create trigger pdf_documents_sharing_follows_link before update on public.pdf_documents
  for each row execute function public.pdf_documents_sharing_follows_link();

-- A new entry is never shared.
alter table public.pdf_documents drop constraint if exists pdf_documents_shared_needs_study;
alter table public.pdf_documents add constraint pdf_documents_shared_needs_study check (not shared_with_project or study_id is not null);

-- Search with no documents named searches only the user's own library (as before); shared PDFs are searched when named.
create or replace function public.search_pdf_chunks(p_query text, p_document_ids uuid[] default null, p_limit int default 20)
returns table (chunk_id bigint, document_id uuid, page int, idx int, text text, headline text, rank real)
language plpgsql stable security invoker set search_path = public as $$
#variable_conflict use_column
declare q tsquery;
begin
  if p_query is null or btrim(p_query) = '' then return; end if;
  q := nullif(replace(plainto_tsquery('english', left(p_query, 1000))::text, ' & ', ' | '), '')::tsquery;
  if q is null then return; end if;
  return query
    select c.id, c.document_id, c.page, c.idx, c.text,
           ts_headline('english', c.text, q, 'StartSel=[[, StopSel=]], MaxFragments=1, MaxWords=35, MinWords=12'),
           ts_rank_cd(c.tsv, q)
      from public.pdf_chunks c
     where c.tsv @@ q
       and (case when p_document_ids is null
                 then exists (select 1 from public.pdf_documents d where d.id = c.document_id and d.owner_id = auth.uid())
                 else c.document_id = any (p_document_ids) end)
     order by ts_rank_cd(c.tsv, q) desc, c.document_id, c.page, c.idx
     limit least(greatest(coalesce(p_limit, 20), 1), 60);
end;
$$;
grant execute on function public.search_pdf_chunks(text, uuid[], int) to authenticated;
revoke execute on function public.search_pdf_chunks(text, uuid[], int) from anon, public;
