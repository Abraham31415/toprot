-- Evidence table: your own columns, filling many rows from abstracts, and suggestions that are kept.
--
-- 1. study_evidence_columns: columns a project adds to its evidence table (name, and what to look for). Adding one is part of the paid
--    plans. Columns already added stay when a plan ends: their notes can still be read, edited and exported.
-- 2. study_evidence_suggestions: what the AI proposed for a cell, with its quote, so a reload does not lose suggestions already paid for.
--    A suggestion never changes a cell. Once used it stays, so the words behind a value can be seen again.
-- 3. evidence_fill_abstracts: a metered AI feature that proposes values for up to 10 rows at a time from their abstracts. Paid plans.
--
-- Additive and safe to run more than once. Run it before merging the code that uses it; the code already live keeps working.

-- 1. Columns -----------------------------------------------------------------------------------------------------------------------------
create table if not exists public.study_evidence_columns (
  study_id uuid not null references public.studies (id) on delete cascade,
  key text not null check (key ~ '^c_[a-z0-9]{8}$'),
  label text not null check (char_length(btrim(label)) between 1 and 80),
  help text not null default '' check (char_length(help) <= 300),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (study_id, key)
);
create unique index if not exists study_evidence_columns_label_key on public.study_evidence_columns (study_id, lower(btrim(label)));
alter table public.study_evidence_columns enable row level security;

-- A cell's key is one of the fixed columns or an added one.
create or replace function public.evidence_cells_ok(c jsonb) returns boolean language sql immutable set search_path = public, pg_temp
as $$
  select jsonb_typeof(c) = 'object'
     and (select count(*) from jsonb_object_keys(c)) <= 40
     and not exists (
       select 1 from jsonb_each(c) e
        where (e.key not in ('design', 'population', 'exposure', 'outcome', 'findings', 'limitations', 'notes') and e.key !~ '^c_[a-z0-9]{8}$')
           or jsonb_typeof(e.value) <> 'string'
           or char_length(e.value #>> '{}') > 4000)
$$;

-- Whether the signed-in person may use the paid evidence tools on this project: their own plan, or the active team plan of the project's team.
create or replace function public.evidence_tools_allowed(p_study uuid) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_team uuid;
begin
  if auth.uid() is null or not public.can_read_study(p_study) then return false; end if;
  if public.ai_plan_allows(auth.uid(), 'evidence_fill_abstracts') then return true; end if;
  select team_id into v_team from public.studies where id = p_study;
  return v_team is not null
     and coalesce(public.team_role_of(v_team, auth.uid()), '') in ('owner', 'administrator', 'member')
     and public.team_entitlements(v_team) ->> 'state' = 'active';
end $$;
revoke all on function public.evidence_tools_allowed(uuid) from public, anon;
grant execute on function public.evidence_tools_allowed(uuid) to authenticated;

create or replace function public.evidence_column_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    if new.study_id <> old.study_id or new.key <> old.key then raise exception 'column_fixed' using errcode = 'P0001'; end if;
    return new;
  end if;
  -- Counted one at a time per project, so two people adding at once cannot pass the limit.
  perform pg_advisory_xact_lock(hashtext('evidence_columns:' || new.study_id::text));
  if auth.uid() is not null and not public.evidence_tools_allowed(new.study_id) then raise exception 'plan_required' using errcode = 'P0001'; end if;
  if (select count(*) from public.study_evidence_columns where study_id = new.study_id) >= 10 then raise exception 'too_many_columns' using errcode = 'P0001'; end if;
  return new;
end $$;
drop trigger if exists evidence_column_guard on public.study_evidence_columns;
create trigger evidence_column_guard before insert or update on public.study_evidence_columns for each row execute function public.evidence_column_guard();

drop policy if exists study_evidence_columns_read on public.study_evidence_columns;
create policy study_evidence_columns_read on public.study_evidence_columns for select to authenticated using (study_id in (select public.my_study_ids(false)));
drop policy if exists study_evidence_columns_insert on public.study_evidence_columns;
create policy study_evidence_columns_insert on public.study_evidence_columns for insert to authenticated
  with check (study_id in (select public.my_study_ids(true)) and created_by = (select auth.uid()));
drop policy if exists study_evidence_columns_update on public.study_evidence_columns;
create policy study_evidence_columns_update on public.study_evidence_columns for update to authenticated
  using (study_id in (select public.my_study_ids(true))) with check (study_id in (select public.my_study_ids(true)));
drop policy if exists study_evidence_columns_delete on public.study_evidence_columns;
create policy study_evidence_columns_delete on public.study_evidence_columns for delete to authenticated using (study_id in (select public.my_study_ids(true)));
revoke all on public.study_evidence_columns from anon, authenticated;
grant select, delete on public.study_evidence_columns to authenticated;
grant insert (study_id, key, label, help, created_by), update (label, help) on public.study_evidence_columns to authenticated;

-- 2. Suggestions -------------------------------------------------------------------------------------------------------------------------
create table if not exists public.study_evidence_suggestions (
  row_id uuid not null references public.study_evidence (id) on delete cascade,
  study_id uuid not null references public.studies (id) on delete cascade,
  column_key text not null check (column_key in ('design', 'population', 'exposure', 'outcome', 'findings', 'limitations') or column_key ~ '^c_[a-z0-9]{8}$'),
  -- suggested: waiting for the researcher. used: they put it in the cell. not_stated: the source does not say.
  -- unchecked: a value was proposed, but its quote or numbers were not found in the source, so it was dropped.
  state text not null check (state in ('suggested', 'used', 'not_stated', 'unchecked')),
  source text not null check (source in ('abstract', 'pdf')),
  value text check (char_length(value) <= 1000),
  quote text check (char_length(quote) <= 2000),
  page int,
  model text,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (row_id, column_key),
  check (state not in ('suggested', 'used') or (value is not null and quote is not null))
);
create index if not exists study_evidence_suggestions_study_idx on public.study_evidence_suggestions (study_id);
alter table public.study_evidence_suggestions enable row level security;

drop policy if exists study_evidence_suggestions_read on public.study_evidence_suggestions;
create policy study_evidence_suggestions_read on public.study_evidence_suggestions for select to authenticated using (study_id in (select public.my_study_ids(false)));
drop policy if exists study_evidence_suggestions_write on public.study_evidence_suggestions;
create policy study_evidence_suggestions_write on public.study_evidence_suggestions for all to authenticated
  using (study_id in (select public.my_study_ids(true)))
  with check (study_id in (select public.my_study_ids(true)) and exists (select 1 from public.study_evidence e where e.id = row_id and e.study_id = study_evidence_suggestions.study_id));
revoke all on public.study_evidence_suggestions from anon;
grant select, insert, update, delete on public.study_evidence_suggestions to authenticated;

-- Removing a column removes its notes and suggestions from every row.
create or replace function public.evidence_column_removed() returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update public.study_evidence set cells = cells - old.key where study_id = old.study_id and cells ? old.key;
  delete from public.study_evidence_suggestions where study_id = old.study_id and column_key = old.key;
  return null;
end $$;
drop trigger if exists evidence_column_removed on public.study_evidence_columns;
create trigger evidence_column_removed after delete on public.study_evidence_columns for each row execute function public.evidence_column_removed();

-- 3. Metered feature ---------------------------------------------------------------------------------------------------------------------
-- One model only, with no cheaper model to fall back to. max_output_tokens covers the model's thinking and its answer.
insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('evidence_fill_abstracts', 'Evidence table: propose values for up to 10 rows from their abstracts, each with a verified quote',
   array['claude-sonnet-5-5'], 16000, 60000, 1, 0, 250000)
on conflict (feature_key) do nothing;

update public.plans
   set ai_features = array_append(ai_features, 'evidence_fill_abstracts')
 where is_paid
   and not ('evidence_fill_abstracts' = any (ai_features));
