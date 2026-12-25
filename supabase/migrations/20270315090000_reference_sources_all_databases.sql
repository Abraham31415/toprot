-- Literature Explorer: papers found in Europe PMC or Semantic Scholar could not be saved to a project.
-- The References table only accepted papers from Crossref, PubMed and OpenAlex (plus typed-in, imported and Zotero ones),
-- so saving a selection that included Europe PMC or Semantic Scholar records failed for those records with
-- 'violates check constraint "study_references_source_check"'. This adds both databases to the list.
-- Safe to run more than once.

alter table public.study_references drop constraint if exists study_references_source_check;
alter table public.study_references add constraint study_references_source_check
  check (source is null or source in ('manual', 'crossref', 'pubmed', 'openalex', 'europepmc', 'semanticscholar', 'import', 'zotero'));

notify pgrst, 'reload schema';
