-- Data extraction forms for systematic and scoping reviews.
--
-- 1. review_extraction_forms: the review's own extraction form (one per project): its fields, in order, as JSON. Fields can come from
--    templates (study characteristics, two-group counts or means for a meta-analysis, an effect with its confidence interval, a
--    scoping review charting form) and be changed freely. dataset_id is the Data Studio dataset the extracted data are sent to.
-- 2. review_extraction_records: the data extracted from one included study, one row per study, with who extracted it and who
--    checked it (a second person, as reviews usually report).
-- 3. ds_datasets.source_format gains 'extraction'.
--
-- Owners and editors change both; every member reads them. Needs 20270227090000_faster_access_rules.sql (its my_study_ids) first.
-- Additive and safe to run more than once. Apply before deploying the code.

create table if not exists public.review_extraction_forms (
  study_id uuid primary key references public.studies (id) on delete cascade,
  fields jsonb not null default '[]'::jsonb check (jsonb_typeof(fields) = 'array' and jsonb_array_length(fields) <= 150 and octet_length(fields::text) <= 200000),
  dataset_id uuid references public.ds_datasets (id) on delete set null,
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.review_extraction_forms enable row level security;
drop policy if exists review_extraction_forms_read on public.review_extraction_forms;
create policy review_extraction_forms_read on public.review_extraction_forms for select to authenticated using (study_id in (select public.my_study_ids(false)));
drop policy if exists review_extraction_forms_insert on public.review_extraction_forms;
create policy review_extraction_forms_insert on public.review_extraction_forms for insert to authenticated
  with check (study_id in (select public.my_study_ids(true)) and updated_by = (select auth.uid()));
drop policy if exists review_extraction_forms_update on public.review_extraction_forms;
create policy review_extraction_forms_update on public.review_extraction_forms for update to authenticated
  using (study_id in (select public.my_study_ids(true))) with check (study_id in (select public.my_study_ids(true)) and updated_by = (select auth.uid()));
grant select, insert, update on public.review_extraction_forms to authenticated;
revoke all on public.review_extraction_forms from anon;

create table if not exists public.review_extraction_records (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies (id) on delete cascade,
  reference_id uuid not null,
  "values" jsonb not null default '{}'::jsonb check (jsonb_typeof("values") = 'object' and octet_length("values"::text) <= 100000),
  extracted_by uuid default auth.uid() references public.profiles (id) on delete set null,
  checked_by uuid references public.profiles (id) on delete set null,
  checked_at timestamptz,
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (study_id, reference_id),
  foreign key (study_id, reference_id) references public.study_references (study_id, id) on delete cascade,
  constraint review_extraction_records_checked check ((checked_by is null) = (checked_at is null))
);
create index if not exists review_extraction_records_reference_idx on public.review_extraction_records (reference_id);

alter table public.review_extraction_records enable row level security;
drop policy if exists review_extraction_records_read on public.review_extraction_records;
create policy review_extraction_records_read on public.review_extraction_records for select to authenticated using (study_id in (select public.my_study_ids(false)));
drop policy if exists review_extraction_records_insert on public.review_extraction_records;
create policy review_extraction_records_insert on public.review_extraction_records for insert to authenticated
  with check (study_id in (select public.my_study_ids(true)) and updated_by = (select auth.uid()));
drop policy if exists review_extraction_records_update on public.review_extraction_records;
create policy review_extraction_records_update on public.review_extraction_records for update to authenticated
  using (study_id in (select public.my_study_ids(true))) with check (study_id in (select public.my_study_ids(true)) and updated_by = (select auth.uid()));
drop policy if exists review_extraction_records_delete on public.review_extraction_records;
create policy review_extraction_records_delete on public.review_extraction_records for delete to authenticated using (study_id in (select public.my_study_ids(true)));
grant select, insert, update, delete on public.review_extraction_records to authenticated;
revoke all on public.review_extraction_records from anon;

alter table public.ds_datasets drop constraint if exists ds_datasets_source_format_check;
alter table public.ds_datasets add constraint ds_datasets_source_format_check
  check (source_format in ('csv', 'tsv', 'txt', 'xlsx', 'json', 'manual', 'derived', 'form', 'dta', 'sav', 'extraction'));
