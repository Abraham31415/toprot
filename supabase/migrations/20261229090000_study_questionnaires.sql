-- Questionnaires saved to a study from the Questionnaire Builder, with versions.
--
-- Additive and safe to run more than once. Depends on the collaboration roles (20261120090000_collab_foundation.sql): members read,
-- owners and editors write, exactly as for other study data.
--
--  * study_questionnaires           one row per questionnaire in a study (a study can have several, e.g. baseline and follow-up)
--  * study_questionnaire_versions   every save is a new numbered version; versions are never changed, so a submitted version stays
--                                   as it was. Each version records the protocol version it was linked to and the variable names it
--                                   produces, so the protocol's variables can be matched to the questions that collect them.
--  * save_study_questionnaire       saves a new version (creating the questionnaire if needed) under one lock, so two people saving at
--                                   once get versions n and n + 1, never the same number.

-- 1. Questionnaires ----------------------------------------------------------------------------------------------------------------
create table if not exists public.study_questionnaires (
  id          uuid primary key default gen_random_uuid(),
  study_id    uuid not null references public.studies (id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 200),
  created_by  uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (study_id, id)
);
create index if not exists study_questionnaires_study_idx on public.study_questionnaires (study_id, updated_at desc);
create index if not exists study_questionnaires_created_by_idx on public.study_questionnaires (created_by);

-- 2. Versions ----------------------------------------------------------------------------------------------------------------------
create table if not exists public.study_questionnaire_versions (
  id                   uuid primary key default gen_random_uuid(),
  questionnaire_id     uuid not null,
  study_id             uuid not null,
  version_number       integer not null check (version_number >= 1),
  title                text not null check (char_length(btrim(title)) between 1 and 200),
  definition           jsonb not null check (jsonb_typeof(definition) = 'object' and pg_column_size(definition) <= 400000),
  question_count       integer not null check (question_count between 0 and 500),
  protocol_version_id  uuid references public.protocol_versions (id) on delete set null,
  variable_slugs       text[] not null default '{}' check (cardinality(variable_slugs) <= 3000),
  note                 text check (char_length(note) <= 500),
  created_by           uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at           timestamptz not null default now(),
  foreign key (study_id, questionnaire_id) references public.study_questionnaires (study_id, id) on delete cascade,
  unique (questionnaire_id, version_number)
);
create index if not exists study_questionnaire_versions_study_idx on public.study_questionnaire_versions (study_id, created_at desc);
create index if not exists study_questionnaire_versions_protocol_idx on public.study_questionnaire_versions (protocol_version_id);
create index if not exists study_questionnaire_versions_created_by_idx on public.study_questionnaire_versions (created_by);

-- 3. Row level security ------------------------------------------------------------------------------------------------------------
alter table public.study_questionnaires enable row level security;
alter table public.study_questionnaire_versions enable row level security;

drop policy if exists study_questionnaires_read on public.study_questionnaires;
create policy study_questionnaires_read on public.study_questionnaires for select to authenticated
  using (public.can_read_study(study_id));
drop policy if exists study_questionnaires_insert on public.study_questionnaires;
create policy study_questionnaires_insert on public.study_questionnaires for insert to authenticated
  with check (public.can_write_study(study_id) and created_by = auth.uid());
drop policy if exists study_questionnaires_update on public.study_questionnaires;
create policy study_questionnaires_update on public.study_questionnaires for update to authenticated
  using (public.can_write_study(study_id)) with check (public.can_write_study(study_id));
drop policy if exists study_questionnaires_delete on public.study_questionnaires;
create policy study_questionnaires_delete on public.study_questionnaires for delete to authenticated
  using (public.can_write_study(study_id));

-- Versions are added, read and removed with their questionnaire; they are never edited.
drop policy if exists study_questionnaire_versions_read on public.study_questionnaire_versions;
create policy study_questionnaire_versions_read on public.study_questionnaire_versions for select to authenticated
  using (public.can_read_study(study_id));
drop policy if exists study_questionnaire_versions_insert on public.study_questionnaire_versions;
create policy study_questionnaire_versions_insert on public.study_questionnaire_versions for insert to authenticated
  with check (
    public.can_write_study(study_id)
    and created_by = auth.uid()
    and (protocol_version_id is null or exists (
      select 1 from public.protocol_versions pv where pv.id = protocol_version_id and pv.study_id = study_questionnaire_versions.study_id))
  );

revoke all on public.study_questionnaires from anon;
revoke all on public.study_questionnaire_versions from anon;
grant select, insert, update, delete on public.study_questionnaires to authenticated;
-- Supabase grants every privilege on new tables by default; versions are never edited, so take update and delete away.
revoke update, delete, truncate on public.study_questionnaire_versions from authenticated;
grant select, insert on public.study_questionnaire_versions to authenticated;

-- 4. Save a version ----------------------------------------------------------------------------------------------------------------
-- Runs as the caller, so the policies above still decide; the explicit check gives a clear message instead of a policy error.
create or replace function public.save_study_questionnaire(
  p_study uuid,
  p_questionnaire uuid,
  p_title text,
  p_definition jsonb,
  p_question_count integer,
  p_protocol_version uuid,
  p_variable_slugs text[],
  p_note text
) returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_id uuid := p_questionnaire;
  v_next integer;
  v_version uuid;
  v_title text := btrim(coalesce(p_title, ''));
begin
  if auth.uid() is null then
    raise exception 'Sign in to save a questionnaire.' using errcode = '42501';
  end if;
  if not public.can_write_study(p_study) then
    raise exception 'You cannot change this project.' using errcode = '42501';
  end if;
  if v_title = '' then v_title := 'Questionnaire'; end if;
  v_title := left(v_title, 200);

  if v_id is null then
    insert into public.study_questionnaires (study_id, title, created_by) values (p_study, v_title, auth.uid()) returning id into v_id;
    v_next := 1;
  else
    -- Lock the questionnaire so concurrent saves are numbered one after the other.
    perform 1 from public.study_questionnaires where id = v_id and study_id = p_study for update;
    if not found then
      raise exception 'That questionnaire is not in this project.' using errcode = 'P0002';
    end if;
    select coalesce(max(version_number), 0) + 1 into v_next from public.study_questionnaire_versions where questionnaire_id = v_id;
    update public.study_questionnaires set title = v_title, updated_at = now() where id = v_id;
  end if;

  insert into public.study_questionnaire_versions
    (questionnaire_id, study_id, version_number, title, definition, question_count, protocol_version_id, variable_slugs, note, created_by)
  values
    (v_id, p_study, v_next, v_title, p_definition, coalesce(p_question_count, 0), p_protocol_version, coalesce(p_variable_slugs, '{}'), nullif(btrim(coalesce(p_note, '')), ''), auth.uid())
  returning id into v_version;

  return jsonb_build_object('questionnaire_id', v_id, 'version_id', v_version, 'version_number', v_next);
end $$;

revoke all on function public.save_study_questionnaire(uuid, uuid, text, jsonb, integer, uuid, text[], text) from public, anon;
grant execute on function public.save_study_questionnaire(uuid, uuid, text, jsonb, integer, uuid, text[], text) to authenticated;
