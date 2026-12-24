-- Reference import from Mendeley and other reference managers: keep a book's ISBN and edition.
-- RIS, BibTeX and EndNote files carry both; until now they were dropped on import. Both are optional.
-- Safe to run more than once.

alter table public.study_references add column if not exists isbn text;
alter table public.study_references add column if not exists edition text;

alter table public.study_references drop constraint if exists study_references_isbn_check;
alter table public.study_references add constraint study_references_isbn_check check (isbn is null or isbn ~ '^([0-9]{9}[0-9X]|97[89][0-9]{10})$');
alter table public.study_references drop constraint if exists study_references_edition_size;
alter table public.study_references add constraint study_references_edition_size check (edition is null or length(edition) <= 40);

-- Tell the API about the new columns straight away.
notify pgrst, 'reload schema';
