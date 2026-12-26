-- Screening can search ClinicalTrials.gov, the trials register that the Cochrane Handbook asks reviewers to search, and bring the
-- registered studies straight into the review set. Those records are saved with source 'clinicaltrials' so they show as coming
-- from the register. Until this runs they are saved as 'import' (shown as "Imported file") instead, so nothing is lost.
-- Safe to run more than once.

alter table public.study_references drop constraint if exists study_references_source_check;
alter table public.study_references add constraint study_references_source_check
  check (source is null or source in ('manual', 'crossref', 'pubmed', 'openalex', 'europepmc', 'semanticscholar', 'import', 'zotero', 'clinicaltrials'));

notify pgrst, 'reload schema';
