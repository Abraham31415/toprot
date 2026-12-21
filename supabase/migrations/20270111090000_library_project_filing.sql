-- Library papers filed under projects (reorganisation plan, PR 8).
-- A PDF in the library can be filed under one or more of its owner's projects, like folders, or left unfiled. It is stored once and
-- counts once toward the library's limits however many projects it is filed under. Each filing keeps its own link to the project's
-- reference for the paper and its own "share with this project's team" choice, so sharing never spreads to another team unseen.
--
--   pdf_document_projects (document_id, study_id, reference_id, shared_with_project, added_at): one row per project a paper is filed under.
--
-- The PDF's old single link (pdf_documents.study_id, reference_id, shared_with_project) is copied into this table, and anything that
-- still sets that link files the paper under that project too. Who can read a shared PDF is now decided by this table.
-- Additive and safe to run twice.

-- 1. The table --------------------------------------------------------------------------------------------------------------------------

create table if not exists public.pdf_document_projects (
  document_id uuid not null references public.pdf_documents (id) on delete cascade,
  study_id uuid not null references public.studies (id) on delete cascade,
  reference_id uuid references public.study_references (id) on delete set null,
  shared_with_project boolean not null default false,
  added_at timestamptz not null default now(),
  primary key (document_id, study_id)
);
create index if not exists pdf_document_projects_study_idx on public.pdf_document_projects (study_id);
create index if not exists pdf_document_projects_reference_idx on public.pdf_document_projects (reference_id) where reference_id is not null;
create index if not exists pdf_document_projects_shared_idx on public.pdf_document_projects (study_id) where shared_with_project;

-- Whether the signed-in user owns this PDF. Security definer so the policies below can ask without reading pdf_documents through its own
-- policies, which in turn ask about this table.
create or replace function public.owns_pdf(p_document_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.pdf_documents d where d.id = p_document_id and d.owner_id = auth.uid());
$$;
revoke execute on function public.owns_pdf(uuid) from public, anon;
grant execute on function public.owns_pdf(uuid) to authenticated;

-- A filing's reference must be in the project it is filed under.
create or replace function public.pdf_document_projects_check() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.reference_id is not null and not exists (
    select 1 from public.study_references r where r.id = new.reference_id and r.study_id = new.study_id
  ) then
    raise exception 'pdf_filing_reference_mismatch' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists pdf_document_projects_check on public.pdf_document_projects;
create trigger pdf_document_projects_check before insert or update on public.pdf_document_projects
  for each row execute function public.pdf_document_projects_check();

alter table public.pdf_document_projects enable row level security;

-- The owner sees all of a PDF's filings; anyone who can read a project sees the filings shared with it.
drop policy if exists pdf_document_projects_read on public.pdf_document_projects;
create policy pdf_document_projects_read on public.pdf_document_projects for select
  using (public.owns_pdf(document_id) or (shared_with_project and public.can_read_study(study_id)));

-- Only the PDF's owner files it, and only under their own projects, as with the old single link.
drop policy if exists pdf_document_projects_insert on public.pdf_document_projects;
create policy pdf_document_projects_insert on public.pdf_document_projects for insert
  with check (public.owns_pdf(document_id) and public.is_study_owner(study_id));
drop policy if exists pdf_document_projects_update on public.pdf_document_projects;
create policy pdf_document_projects_update on public.pdf_document_projects for update
  using (public.owns_pdf(document_id)) with check (public.owns_pdf(document_id) and public.is_study_owner(study_id));
drop policy if exists pdf_document_projects_delete on public.pdf_document_projects;
create policy pdf_document_projects_delete on public.pdf_document_projects for delete
  using (public.owns_pdf(document_id));

grant select, insert, delete on public.pdf_document_projects to authenticated;
grant update (reference_id, shared_with_project) on public.pdf_document_projects to authenticated;
revoke all on public.pdf_document_projects from anon;

-- 2. Copy the old links -----------------------------------------------------------------------------------------------------------------

insert into public.pdf_document_projects (document_id, study_id, reference_id, shared_with_project, added_at)
select d.id, d.study_id,
       case when exists (select 1 from public.study_references r where r.id = d.reference_id and r.study_id = d.study_id) then d.reference_id end,
       d.shared_with_project, d.updated_at
  from public.pdf_documents d
 where d.study_id is not null
on conflict (document_id, study_id) do nothing;

-- 3. The old link keeps filing ----------------------------------------------------------------------------------------------------------
-- Upload, the DOI match and "save the free PDF" still set the PDF's single link; this files the paper under that project as well. A
-- filing that already exists keeps its own sharing choice unless the old flag itself was changed for the same project, so an old write
-- never re-shares a paper someone stopped sharing. When the old link moves to another project or is cleared, the filing it leaves stays
-- but stops being shared, as the old link's sharing did, so a paper never stays open to a team without the owner choosing it.

create or replace function public.pdf_documents_file_from_link() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  share_changed boolean := tg_op = 'UPDATE' and new.shared_with_project is distinct from old.shared_with_project
                           and new.study_id is not distinct from old.study_id;
  ref uuid;
begin
  if tg_op = 'UPDATE' and old.study_id is not null and old.study_id is distinct from new.study_id then
    update public.pdf_document_projects set shared_with_project = false where document_id = old.id and study_id = old.study_id;
  end if;
  if new.study_id is null then return new; end if;
  -- pdf_documents_check_links has already checked the project and reference are the owner's.
  ref := case when exists (select 1 from public.study_references r where r.id = new.reference_id and r.study_id = new.study_id) then new.reference_id end;
  insert into public.pdf_document_projects (document_id, study_id, reference_id, shared_with_project)
  values (new.id, new.study_id, ref, new.shared_with_project)
  on conflict (document_id, study_id) do update
    set reference_id = coalesce(excluded.reference_id, pdf_document_projects.reference_id),
        shared_with_project = case when share_changed then excluded.shared_with_project else pdf_document_projects.shared_with_project end;
  return new;
end $$;
drop trigger if exists pdf_documents_file_from_link on public.pdf_documents;
create trigger pdf_documents_file_from_link after insert or update of study_id, reference_id, shared_with_project on public.pdf_documents
  for each row execute function public.pdf_documents_file_from_link();

-- 4. Who can read a shared PDF ----------------------------------------------------------------------------------------------------------

create or replace function public.can_read_pdf(p_document_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.pdf_documents d where d.id = p_document_id and d.owner_id = auth.uid())
      or exists (select 1 from public.pdf_document_projects f
                  where f.document_id = p_document_id and f.shared_with_project and public.can_read_study(f.study_id));
$$;
revoke execute on function public.can_read_pdf(uuid) from public, anon;
grant execute on function public.can_read_pdf(uuid) to authenticated;

drop policy if exists "pdf_documents_project_read" on public.pdf_documents;
create policy "pdf_documents_project_read" on public.pdf_documents for select
  using (public.can_read_pdf(id));
