-- PDF library: meaning-based search. Each passage of a PDF (pdf_chunks) gets an embedding from Voyage AI (voyage-4-lite, 512 numbers),
-- computed by the server; a search compares the question's embedding with the passages' and is merged with the existing word search.
-- Needs the pgvector extension (Supabase has it). Exact search over the user's own passages, so no index is needed at library sizes.
-- Where pgvector is not available this migration does nothing, and the app keeps word search only.
-- Run in one transaction. Safe to run more than once.

do $outer$
begin
  if not exists (select 1 from pg_available_extensions where name = 'vector') then
    raise notice 'pgvector is not available on this server, so meaning-based search was not set up.';
    return;
  end if;
  execute 'create schema if not exists extensions';
  execute 'create extension if not exists vector with schema extensions';

  execute 'alter table public.pdf_chunks add column if not exists embedding extensions.vector(512)';
  execute $c$comment on column public.pdf_chunks.embedding is 'Voyage AI voyage-4-lite embedding of text (512 dimensions), written by the server. Null until computed.'$c$;

  -- Passages closest in meaning to p_embedding ('[0.1,0.2,...]'). With no documents named: the user's own library; named documents are
  -- searched as far as row-level security lets the user read them (their own, or shared with their project).
  execute $f$
    create or replace function public.search_pdf_chunks_by_meaning(p_embedding text, p_document_ids uuid[] default null, p_limit int default 20)
    returns table (chunk_id bigint, document_id uuid, page int, idx int, text text, similarity real)
    language plpgsql stable security invoker set search_path = public, extensions, pg_temp as $body$
    #variable_conflict use_column
    declare v extensions.vector(512);
    begin
      if p_embedding is null then return; end if;
      v := p_embedding::extensions.vector(512);
      return query
        select c.id, c.document_id, c.page, c.idx, c.text, (1 - (c.embedding <=> v))::real
          from public.pdf_chunks c
         where c.embedding is not null
           and (case when p_document_ids is null
                     then exists (select 1 from public.pdf_documents d where d.id = c.document_id and d.owner_id = auth.uid())
                     else c.document_id = any (p_document_ids) end)
         order by c.embedding <=> v, c.id
         limit least(greatest(coalesce(p_limit, 20), 1), 60);
    end $body$
  $f$;
  execute 'revoke execute on function public.search_pdf_chunks_by_meaning(text, uuid[], int) from public, anon';
  execute 'grant execute on function public.search_pdf_chunks_by_meaning(text, uuid[], int) to authenticated';

  -- Writes embeddings: [{"id": <chunk id>, "e": "[0.1,...]"}, ...]. The server only.
  execute $f$
    create or replace function public.pdf_set_embeddings(p_rows jsonb)
    returns int language plpgsql volatile security definer set search_path = public, extensions, pg_temp as $body$
    declare n int;
    begin
      update public.pdf_chunks c set embedding = r.e::extensions.vector(512)
        from jsonb_to_recordset(p_rows) as r(id bigint, e text)
       where c.id = r.id;
      get diagnostics n = row_count;
      return n;
    end $body$
  $f$;
  execute 'revoke execute on function public.pdf_set_embeddings(jsonb) from public, anon, authenticated';
  execute 'grant execute on function public.pdf_set_embeddings(jsonb) to service_role';
end
$outer$;
