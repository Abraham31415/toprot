-- Protocol to Data Studio mapping: which dataset column holds each protocol variable. The researcher confirms every link (the page
-- suggests matches by name, it never saves one on its own). The consistency report and dataset validation use these links.
-- Variables are keyed by their slug because protocol versions are replaced as a whole and row ids do not survive a new version.

create table public.ds_variable_mappings (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies (id) on delete cascade,
  variable_slug text not null check (variable_slug ~ '^[a-z0-9][a-z0-9_]{0,119}$'),
  dataset_id uuid not null references public.ds_datasets (id) on delete cascade,
  column_name text not null check (char_length(column_name) between 1 and 120),
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (study_id, variable_slug)
);
create index ds_variable_mappings_dataset_idx on public.ds_variable_mappings (dataset_id);

-- A mapping must point to a dataset of the same project.
create or replace function public.ds_variable_mapping_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.ds_datasets d where d.id = new.dataset_id and d.study_id = new.study_id) then
    raise exception 'mapping_dataset_not_in_project' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger ds_variable_mapping_guard before insert or update on public.ds_variable_mappings for each row execute function public.ds_variable_mapping_guard();
revoke all on function public.ds_variable_mapping_guard() from public, anon, authenticated;

alter table public.ds_variable_mappings enable row level security;
create policy ds_variable_mappings_read on public.ds_variable_mappings for select to authenticated using (public.can_read_study(study_id));
create policy ds_variable_mappings_insert on public.ds_variable_mappings for insert to authenticated
  with check (public.can_write_study(study_id) and updated_by = auth.uid());
create policy ds_variable_mappings_update on public.ds_variable_mappings for update to authenticated
  using (public.can_write_study(study_id)) with check (public.can_write_study(study_id) and updated_by = auth.uid());
create policy ds_variable_mappings_delete on public.ds_variable_mappings for delete to authenticated using (public.can_write_study(study_id));
grant select, insert, update, delete on public.ds_variable_mappings to authenticated;
revoke all on public.ds_variable_mappings from anon;
