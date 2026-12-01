-- Shared project context: one plain-text document per project that every member can read and owners and editors can edit
-- (aims, setting, definitions, decisions, abbreviations). The AI assistant receives it as context, marked as user-supplied data.
-- `revision` lets the app refuse a save made from an out-of-date copy, so two editors cannot silently overwrite each other.

create table public.project_contexts (
  study_id uuid primary key references public.studies (id) on delete cascade,
  body text not null default '' check (char_length(body) <= 20000),
  revision int not null default 1 check (revision >= 1),
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index project_contexts_updated_by_idx on public.project_contexts (updated_by);

alter table public.project_contexts enable row level security;
create policy project_contexts_read on public.project_contexts for select to authenticated using (public.can_read_study(study_id));
create policy project_contexts_insert on public.project_contexts for insert to authenticated
  with check (public.can_write_study(study_id) and updated_by = auth.uid());
create policy project_contexts_update on public.project_contexts for update to authenticated
  using (public.can_write_study(study_id)) with check (public.can_write_study(study_id) and updated_by = auth.uid());
-- No delete policy: clearing the text empties it, and the row goes with the project.
revoke all on public.project_contexts from anon, authenticated;
grant select, insert, update on public.project_contexts to authenticated;
