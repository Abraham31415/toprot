-- Data Studio lineage across datasets. Versions of one dataset already form a chain through ds_versions.parent_version_id; this table
-- records that a version of one dataset was derived from a version of another (merged, appended, subset, recoded or otherwise made
-- from it). Merging and appending record the link automatically; researchers can also record one by hand, with a note.
-- Links are a record of what happened, so they are never edited: delete a wrong link and record it again.

create table public.ds_dataset_links (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies (id) on delete cascade,
  source_version_id uuid not null references public.ds_versions (id) on delete cascade,
  target_version_id uuid not null references public.ds_versions (id) on delete cascade,
  relation text not null check (relation in ('merged_from', 'appended_from', 'subset_of', 'recoded_from', 'derived_from')),
  note text not null default '' check (char_length(note) <= 500),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (source_version_id, target_version_id),
  check (source_version_id <> target_version_id)
);
create index ds_dataset_links_study_idx on public.ds_dataset_links (study_id);
create index ds_dataset_links_target_idx on public.ds_dataset_links (target_version_id);
create index ds_dataset_links_created_by_idx on public.ds_dataset_links (created_by);

-- Both versions must belong to this project and to two different datasets (a dataset's own history is parent_version_id).
create or replace function public.ds_dataset_link_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_src uuid; v_tgt uuid;
begin
  select dataset_id into v_src from public.ds_versions where id = new.source_version_id and study_id = new.study_id;
  select dataset_id into v_tgt from public.ds_versions where id = new.target_version_id and study_id = new.study_id;
  if v_src is null or v_tgt is null then
    raise exception 'link_version_not_in_project' using errcode = '23514';
  end if;
  if v_src = v_tgt then
    raise exception 'link_same_dataset' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger ds_dataset_link_guard before insert or update on public.ds_dataset_links for each row execute function public.ds_dataset_link_guard();
revoke all on function public.ds_dataset_link_guard() from public, anon, authenticated;

alter table public.ds_dataset_links enable row level security;
create policy ds_dataset_links_read on public.ds_dataset_links for select to authenticated using (public.can_read_study(study_id));
create policy ds_dataset_links_insert on public.ds_dataset_links for insert to authenticated
  with check (public.can_write_study(study_id) and created_by = auth.uid());
create policy ds_dataset_links_delete on public.ds_dataset_links for delete to authenticated using (public.can_write_study(study_id));
revoke all on public.ds_dataset_links from anon, authenticated;
grant select, insert, delete on public.ds_dataset_links to authenticated;
