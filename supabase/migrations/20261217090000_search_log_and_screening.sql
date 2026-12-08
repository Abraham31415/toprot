-- Search log, screening and the PRISMA 2020 flow diagram for a literature review.
--
-- 1. study_searches: every database search the researcher chooses to record, with the exact query, the date and the number of
--    records it found, so the search strategy can be reported and repeated. Searches run in the Literature Explorer can be logged
--    in one click; searches in other databases (AJOL, Cochrane, Google Scholar, hand searching) are typed in.
-- 2. reference_screening: the researcher's own decision on each record, at title and abstract and then at full text, with the
--    reason for each full-text exclusion. Nothing is decided automatically.
-- 3. study_review_settings: which collection of references is the review set, and the counts PRISMA asks for that ToProt cannot
--    know (duplicates and other records removed before screening).
--
-- Needs 20261216090000_evidence_and_inline_comments.sql first (the study_id, id key on study_references). Apply as one
-- transaction before deploying the code that uses it.

-- 1. Search log ------------------------------------------------------------------------------------------------------------------------------

create table public.study_searches (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies (id) on delete cascade,
  source text not null check (char_length(btrim(source)) between 1 and 80),
  kind text not null default 'database' check (kind in ('database', 'register', 'other')),
  query text not null check (char_length(btrim(query)) between 1 and 4000),
  filters text not null default '' check (char_length(filters) <= 1000),
  searched_on date not null default current_date,
  results_count int check (results_count is null or results_count between 0 and 1000000000),
  records_identified int check (records_identified is null or records_identified between 0 and 1000000000),
  note text not null default '' check (char_length(note) <= 1000),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index study_searches_study_idx on public.study_searches (study_id, searched_on, created_at);

alter table public.study_searches enable row level security;
create policy study_searches_read on public.study_searches for select to authenticated
  using (public.can_read_study(study_id));
create policy study_searches_insert on public.study_searches for insert to authenticated
  with check (public.can_write_study(study_id) and created_by = auth.uid());
create policy study_searches_update on public.study_searches for update to authenticated
  using (public.can_write_study(study_id)) with check (public.can_write_study(study_id));
create policy study_searches_delete on public.study_searches for delete to authenticated
  using (public.can_write_study(study_id));
grant select, insert, update, delete on public.study_searches to authenticated;
revoke all on public.study_searches from anon;

-- 2. Screening -------------------------------------------------------------------------------------------------------------------------------

create table public.reference_screening (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies (id) on delete cascade,
  reference_id uuid not null,
  title_abstract text check (title_abstract in ('include', 'exclude', 'maybe')),
  full_text text check (full_text in ('include', 'exclude', 'not_retrieved')),
  exclusion_reason text not null default '' check (char_length(exclusion_reason) <= 300),
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (study_id, reference_id),
  foreign key (study_id, reference_id) references public.study_references (study_id, id) on delete cascade,
  -- A full-text decision only follows an inclusion at title and abstract, and a full-text exclusion needs its reason.
  constraint reference_screening_stage_order check (full_text is null or title_abstract = 'include'),
  constraint reference_screening_reason check (full_text is distinct from 'exclude' or char_length(btrim(exclusion_reason)) > 0)
);
create index reference_screening_reference_idx on public.reference_screening (reference_id);

alter table public.reference_screening enable row level security;
create policy reference_screening_read on public.reference_screening for select to authenticated
  using (public.can_read_study(study_id));
create policy reference_screening_insert on public.reference_screening for insert to authenticated
  with check (public.can_write_study(study_id) and updated_by = auth.uid());
create policy reference_screening_update on public.reference_screening for update to authenticated
  using (public.can_write_study(study_id)) with check (public.can_write_study(study_id) and updated_by = auth.uid());
create policy reference_screening_delete on public.reference_screening for delete to authenticated
  using (public.can_write_study(study_id));
grant select, insert, update, delete on public.reference_screening to authenticated;
revoke all on public.reference_screening from anon;

-- 3. Review settings -------------------------------------------------------------------------------------------------------------------------

create table public.study_review_settings (
  study_id uuid primary key references public.studies (id) on delete cascade,
  collection_id uuid references public.reference_collections (id) on delete set null,
  duplicates_removed int not null default 0 check (duplicates_removed between 0 and 1000000000),
  automation_removed int not null default 0 check (automation_removed between 0 and 1000000000),
  other_removed int not null default 0 check (other_removed between 0 and 1000000000),
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- The review set must be a collection of the same project.
create or replace function public.study_review_settings_collection_check() returns trigger language plpgsql set search_path = public, pg_temp
as $$
begin
  if new.collection_id is not null and not exists (select 1 from public.reference_collections c where c.id = new.collection_id and c.study_id = new.study_id) then
    raise exception 'collection_not_in_project' using errcode = '23503';
  end if;
  return new;
end $$;
create trigger study_review_settings_collection before insert or update on public.study_review_settings
  for each row execute function public.study_review_settings_collection_check();

alter table public.study_review_settings enable row level security;
create policy study_review_settings_read on public.study_review_settings for select to authenticated
  using (public.can_read_study(study_id));
create policy study_review_settings_insert on public.study_review_settings for insert to authenticated
  with check (public.can_write_study(study_id) and updated_by = auth.uid());
create policy study_review_settings_update on public.study_review_settings for update to authenticated
  using (public.can_write_study(study_id)) with check (public.can_write_study(study_id) and updated_by = auth.uid());
grant select, insert, update on public.study_review_settings to authenticated;
revoke all on public.study_review_settings from anon;
