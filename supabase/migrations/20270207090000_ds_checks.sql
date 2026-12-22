-- Data checks (Data Studio follow-up, cleaning PR). A dataset keeps the checks its data should pass: rules across variables, such
-- as "discharge on or after admission", each a name and an expression. They belong to the dataset, not a version, so every new
-- version is checked the same way. Written by the app's server with the service role after the project role is checked.
-- Safe to run more than once.

alter table public.ds_datasets add column if not exists checks jsonb not null default '[]'::jsonb;
alter table public.ds_datasets drop constraint if exists ds_datasets_checks_check;
alter table public.ds_datasets add constraint ds_datasets_checks_check
  check (jsonb_typeof(checks) = 'array' and jsonb_array_length(checks) <= 100 and pg_column_size(checks) <= 200000);
