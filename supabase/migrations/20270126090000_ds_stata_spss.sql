-- Stata and SPSS import in Data Studio (reorganisation plan, PR 28): datasets may now come from .dta and .sav files. The files are read
-- by the app itself, in the browser for the preview and on the server for the saved version; nothing else is needed.
-- Additive and safe to run twice. Keeps 'form' from 20270122090000.

alter table public.ds_datasets drop constraint if exists ds_datasets_source_format_check;
alter table public.ds_datasets add constraint ds_datasets_source_format_check
  check (source_format in ('csv', 'tsv', 'txt', 'xlsx', 'json', 'manual', 'derived', 'form', 'dta', 'sav'));
