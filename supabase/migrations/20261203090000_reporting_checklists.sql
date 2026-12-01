-- Reporting checklists (STROBE, CONSORT, PRISMA, STARD, CARE): what the researcher has marked for each item of a guideline, per study.
-- The checklist items themselves live in code (frontend/src/lib/checklists/data.ts), numbered as in the official statements. Nothing is
-- scored and nothing is filled in automatically: every row is a researcher's own mark.

create table public.reporting_checklist_items (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies (id) on delete cascade,
  checklist text not null check (checklist in ('strobe', 'consort', 'prisma', 'stard', 'care')),
  item_key text not null check (item_key ~ '^[0-9]{1,2}[a-f]?$'),
  status text not null default 'missing' check (status in ('reported', 'not_applicable', 'missing', 'unsure')),
  location text not null default '' check (char_length(location) <= 200),
  note text not null default '' check (char_length(note) <= 1000),
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (study_id, checklist, item_key)
);
create index reporting_checklist_items_study_idx on public.reporting_checklist_items (study_id, checklist);

alter table public.reporting_checklist_items enable row level security;

-- Anyone who can read the project can read its checklists; owners and editors can change them. Reviewers and viewers read only.
create policy reporting_checklist_items_read on public.reporting_checklist_items for select to authenticated
  using (public.can_read_study(study_id));
create policy reporting_checklist_items_insert on public.reporting_checklist_items for insert to authenticated
  with check (public.can_write_study(study_id) and updated_by = auth.uid());
create policy reporting_checklist_items_update on public.reporting_checklist_items for update to authenticated
  using (public.can_write_study(study_id)) with check (public.can_write_study(study_id) and updated_by = auth.uid());
create policy reporting_checklist_items_delete on public.reporting_checklist_items for delete to authenticated
  using (public.can_write_study(study_id));

grant select, insert, update, delete on public.reporting_checklist_items to authenticated;
revoke all on public.reporting_checklist_items from anon;
