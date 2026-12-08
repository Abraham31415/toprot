-- PDF library hardening.
--  1. Only the server writes a PDF's text and file facts. Before this, the owner could rewrite pdf_chunks (or swap the stored file) from
--     the browser, so an AI answer could be marked "Verified in the document" against text that is not in the PDF.
--  2. Uploads that never became a library entry (a failed or abandoned upload) stop counting toward the 100 MB limit after a day,
--     and the server can find them to delete them.
--  3. OCR for scanned pages: which pages still need it, which passages came from it, and a claim so two tabs never OCR the same PDF.
-- Run in one transaction. Safe to run once; nothing is deleted.

-- 1. Server-only text ------------------------------------------------------------------------------------------------

-- New columns first, so the grants below can name them.
alter table public.pdf_documents
  -- Where the text came from: the PDF's own text layer, OCR of page images, or both.
  add column if not exists text_source text not null default 'pdf' check (text_source in ('pdf', 'ocr', 'mixed')),
  -- Pages with no text layer still waiting for OCR, in order. Empty when nothing is left to do.
  add column if not exists ocr_pending int[] not null default '{}' check (cardinality(ocr_pending) <= 400),
  add column if not exists ocr_claimed_until timestamptz;
alter table public.pdf_chunks add column if not exists ocr boolean not null default false;

comment on column public.pdf_documents.status is
  'ready = searchable text (from the PDF or OCR); no_text = no text layer and OCR has not (yet) found text; failed = could not be read.';

-- The server (service role) creates library entries and writes their text. The owner can still rename, file, tag, annotate, link and delete.
revoke insert, update on public.pdf_documents from anon, authenticated;
grant update (title, folder, tags, notes, doi, study_id, reference_id, updated_at) on public.pdf_documents to authenticated;

drop policy if exists "pdf_chunks_owner_all" on public.pdf_chunks;
drop policy if exists "pdf_chunks_owner_select" on public.pdf_chunks;
create policy "pdf_chunks_owner_select" on public.pdf_chunks for select using (public.owns_pdf(document_id));
-- Chunks still go when their document is deleted (the foreign key cascade does not need these privileges).
revoke insert, update, delete on public.pdf_chunks from anon, authenticated;

-- The stored file can no longer be deleted or replaced from the browser; the server deletes it with its library entry.
-- (There is no update policy, so an upload can never overwrite an existing file.)
drop policy if exists "research_pdfs_owner_delete" on storage.objects;

-- 2. Abandoned uploads -----------------------------------------------------------------------------------------------

-- An upload with no library entry counts toward the limit for a day (long enough for any real upload to be registered), then stops counting.
create or replace function public.research_pdf_bytes_used(p_user uuid)
returns bigint language sql stable security definer set search_path = public, storage as $$
  select coalesce(sum(coalesce((o.metadata ->> 'size')::bigint, 0)), 0)
    from storage.objects o
   where o.bucket_id = 'research-pdfs' and (storage.foldername(o.name))[1] = p_user::text
     and (o.created_at > now() - interval '1 day' or exists (select 1 from public.pdf_documents d where d.storage_path = o.name));
$$;

-- Uploads go only to "<own user id>/<uuid>.pdf", the only shape the server registers.
drop policy if exists "research_pdfs_owner_insert" on storage.objects;
create policy "research_pdfs_owner_insert" on storage.objects for insert
  with check (
    bucket_id = 'research-pdfs'
    and (storage.foldername(name))[1] = auth.uid()::text
    and name ~ ('^' || auth.uid()::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$')
    and public.research_pdf_bytes_used(auth.uid()) < 104857600
  );

-- Files in the bucket with no library entry, older than p_older_than. For the server's cleanup only.
create or replace function public.research_pdf_orphans(p_older_than interval, p_user uuid default null, p_limit int default 500)
returns table (name text) language sql stable security definer set search_path = public, storage as $$
  select o.name
    from storage.objects o
   where o.bucket_id = 'research-pdfs'
     and o.created_at < now() - p_older_than
     and (p_user is null or (storage.foldername(o.name))[1] = p_user::text)
     and not exists (select 1 from public.pdf_documents d where d.storage_path = o.name)
   order by o.created_at
   limit least(greatest(coalesce(p_limit, 500), 1), 1000);
$$;
revoke execute on function public.research_pdf_orphans(interval, uuid, int) from public, anon, authenticated;
grant execute on function public.research_pdf_orphans(interval, uuid, int) to service_role;

-- 3. OCR claim -------------------------------------------------------------------------------------------------------

-- Claims a document's remaining OCR work for p_seconds. Returns the pages still pending, or nothing if there is no work or another
-- request holds the claim. The database clock decides, so two server instances never disagree.
create or replace function public.pdf_ocr_claim(p_document_id uuid, p_seconds int)
returns int[] language sql volatile security definer set search_path = public as $$
  update public.pdf_documents
     set ocr_claimed_until = now() + make_interval(secs => least(greatest(p_seconds, 10), 300))
   where id = p_document_id
     and cardinality(ocr_pending) > 0
     and (ocr_claimed_until is null or ocr_claimed_until < now())
  returning ocr_pending;
$$;
revoke execute on function public.pdf_ocr_claim(uuid, int) from public, anon, authenticated;
grant execute on function public.pdf_ocr_claim(uuid, int) to service_role;
