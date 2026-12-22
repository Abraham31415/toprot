-- Responses to a Data Studio dataset (reorganisation plan, PR 23).
--   dc_forms.dataset_id     the Data Studio dataset a form's responses are converted into. Each conversion adds a new version of that
--                           dataset (versions are never changed), so analyses keep pointing at the data they used.
--   ds_datasets.source_format gains 'form' (and 'dta' and 'sav', used from 20270126090000, so running this again never narrows it).
-- The conversion itself runs on the server with the service role, like every other Data Studio write. Additive and safe to run twice.

alter table public.ds_datasets drop constraint if exists ds_datasets_source_format_check;
alter table public.ds_datasets add constraint ds_datasets_source_format_check
  check (source_format in ('csv', 'tsv', 'txt', 'xlsx', 'json', 'manual', 'derived', 'form', 'dta', 'sav'));

alter table public.dc_forms add column if not exists dataset_id uuid references public.ds_datasets (id) on delete set null;
