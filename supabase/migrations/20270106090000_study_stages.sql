-- Study stages and pathways (reorganisation plan, PR 3). A project moves through up to five stages: project, protocol, execution,
-- dissertation, manuscript. Which stages it uses depends on its pathway, which follows the study design unless set by hand. The
-- pathways themselves live in code (frontend/src/lib/protocol/pathways.ts); the database keeps only, per project:
--   stage          where the project is now (shown on the dashboard and the overview page; never locks anything)
--   pathway        null follows the design; set only when someone picks a pathway by hand (a later PR)
--   stage_settings optional stages switched on or off, for example {"protocol": false} or {"recWarning": false}
--   design_family  the family of the working protocol's design, kept up to date by a trigger, for lists and counts
-- All additive. Safe to run twice: the backfill runs only in the run that adds the stage column.

-- 1. Design family and pathway of a free-text design. These copy designFamily() in lib/protocol/design-details.ts and designPathway()
--    in lib/protocol/pathways.ts; a database test checks that both give the same answer for every listed design.
create or replace function public.design_family_of(p_design text) returns text
language sql immutable set search_path = public, pg_temp
as $$
  select case
    when d is null or d = '' then null
    when d ~ '(systematic review|meta-?analys|scoping review|narrative review|umbrella review|rapid review)' then 'systematic_review'
    when d ~ '(case report|single case)' then 'case_report'
    when d ~ 'mixed[- ]methods?' then 'mixed_methods'
    when d ~ '(qualitative|phenomenolog|grounded theory|ethnograph|narrative inquiry|focus group|in-depth interview)' then 'qualitative'
    when d ~ '(diagnostic|accuracy|screening|method comparison|agreement)' then 'diagnostic'
    when d ~ '(random|\yrct\y|trial|quasi|before-and-after|pre-?post|interrupted time series|experimental)' then 'trial'
    when d ~ '(case[- ]control|case-crossover)' then 'case_control'
    when d ~ '(cohort|longitudinal|panel|prognostic|prediction model|follow-up study)' then 'cohort'
    when d ~ '(cross[- ]sectional|prevalence|survey|descriptive|case series|audit|service evaluation|ecological)' then 'cross_sectional'
    else 'general'
  end
  from (select lower(btrim(coalesce(p_design, ''))) as d) x
$$;

create or replace function public.design_pathway_of(p_design text) returns text
language sql immutable set search_path = public, pg_temp
as $$
  with x as (select lower(regexp_replace(btrim(coalesce(p_design, '')), '\s+', ' ', 'g')) as d),
  listed(design, pathway) as (values
    ('prediction model validation study', 'secondary_data'),
    ('systematic review', 'evidence_synthesis'),
    ('systematic review and meta-analysis', 'evidence_synthesis'),
    ('scoping review', 'evidence_synthesis'),
    ('case report', 'direct_manuscript'),
    ('narrative review', 'direct_manuscript'),
    ('case series', 'secondary_data'),
    ('ecological study', 'secondary_data'),
    ('audit / service evaluation', 'secondary_data'),
    ('economic evaluation (cost-effectiveness)', 'secondary_data'),
    ('secondary data analysis', 'secondary_data'),
    ('retrospective record review', 'secondary_data'))
  select case
    when x.d = '' then null
    when exists (select 1 from listed where listed.design = x.d) then (select pathway from listed where listed.design = x.d)
    when x.d ~ '(narrative review|literature review)' then 'direct_manuscript'
    when x.d ~ '(secondary (data|analysis)|record review|chart review|records? (audit|study)|registry|database study|ecological|\yaudit\y|service evaluation|case series|economic evaluation|cost[- ](effectiveness|utility|benefit)|prediction model validation|validation of a prediction model)' then 'secondary_data'
    else case public.design_family_of(x.d)
      when 'systematic_review' then 'evidence_synthesis'
      when 'case_report' then 'direct_manuscript'
      else 'full_study'
    end
  end
  from x
$$;

-- 2. Where an existing project is, from what it already has. Used once by the backfill below; kept as a function so it can be tested.
create or replace function public.study_stage_from_data(p_study uuid) returns text
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_design text; v_pathway text;
begin
  select pv.study_design into v_design from public.protocol_versions pv
   where pv.study_id = p_study and pv.status in ('draft', 'registered') order by pv.version_number desc limit 1;
  select coalesce(s.pathway, public.design_pathway_of(v_design)) into v_pathway from public.studies s where s.id = p_study;
  if v_pathway = 'direct_manuscript' then return 'manuscript'; end if;
  if exists (select 1 from public.manuscripts m where m.study_id = p_study and m.template in (
      'original_article', 'observational_article', 'trial_article', 'diagnostic_accuracy_article', 'qualitative_article',
      'systematic_review', 'case_report', 'conference_abstract')) then return 'manuscript'; end if;
  if exists (select 1 from public.manuscripts m where m.study_id = p_study and m.template in ('thesis', 'dissertation')) then return 'dissertation'; end if;
  if exists (select 1 from public.ds_datasets d where d.study_id = p_study) then return 'execution'; end if;
  if v_pathway = 'evidence_synthesis' and exists (select 1 from public.reference_screening r where r.study_id = p_study) then return 'execution'; end if;
  return 'protocol';
end $$;

-- 3. The columns, and the one-time backfill.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'studies' and column_name = 'stage') then
    alter table public.studies add column stage text not null default 'project';
    alter table public.studies add column if not exists pathway text;
    alter table public.studies add column if not exists stage_settings jsonb not null default '{}'::jsonb;
    alter table public.studies add column if not exists design_family text;

    update public.studies s set
      design_family = public.design_family_of((select pv.study_design from public.protocol_versions pv
        where pv.study_id = s.id and pv.status in ('draft', 'registered') order by pv.version_number desc limit 1)),
      stage = public.study_stage_from_data(s.id);
  end if;
end $$;

alter table public.studies drop constraint if exists studies_stage_check;
alter table public.studies add constraint studies_stage_check check (stage in ('project', 'protocol', 'execution', 'dissertation', 'manuscript'));
alter table public.studies drop constraint if exists studies_pathway_check;
alter table public.studies add constraint studies_pathway_check
  check (pathway is null or pathway in ('full_study', 'evidence_synthesis', 'direct_manuscript', 'secondary_data', 'data_collection'));
alter table public.studies drop constraint if exists studies_stage_settings_check;
alter table public.studies add constraint studies_stage_settings_check
  check (jsonb_typeof(stage_settings) = 'object' and pg_column_size(stage_settings) <= 4000);
alter table public.studies drop constraint if exists studies_design_family_check;
alter table public.studies add constraint studies_design_family_check check (design_family is null or design_family in (
  'cross_sectional', 'cohort', 'case_control', 'trial', 'diagnostic', 'systematic_review', 'qualitative', 'mixed_methods', 'case_report', 'general'));

-- 4. Keep design_family in step with the working protocol's design. Runs as the definer because only the owner may update studies
--    directly, while editors also change the design.
create or replace function public.protocol_versions_sync_design_family() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.status in ('draft', 'registered') and (tg_op = 'INSERT' or new.study_design is distinct from old.study_design) then
    update public.studies set design_family = public.design_family_of(new.study_design)
     where id = new.study_id and design_family is distinct from public.design_family_of(new.study_design);
  end if;
  return null;
end $$;

drop trigger if exists protocol_versions_sync_design_family on public.protocol_versions;
create trigger protocol_versions_sync_design_family after insert or update of study_design, status on public.protocol_versions
  for each row execute function public.protocol_versions_sync_design_family();

-- 5. Move a project to a stage. Owners and editors may; stages never lock, so any stage may be chosen.
create or replace function public.set_study_stage(p_study uuid, p_stage text) returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if p_stage is null or p_stage not in ('project', 'protocol', 'execution', 'dissertation', 'manuscript') then
    raise exception 'invalid_stage' using errcode = '22023';
  end if;
  if not public.can_write_study(p_study) then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.studies set stage = p_stage where id = p_study and deleted_at is null;
  return p_stage;
end $$;

revoke all on function public.set_study_stage(uuid, text) from public, anon;
grant execute on function public.set_study_stage(uuid, text) to authenticated, service_role;
revoke all on function public.study_stage_from_data(uuid) from public, anon, authenticated;
grant execute on function public.study_stage_from_data(uuid) to service_role;
