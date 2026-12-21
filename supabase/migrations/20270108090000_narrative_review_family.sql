-- Narrative reviews get a design family of their own (reorganisation plan, PR 5). Until now they were grouped with systematic
-- reviews, so they were shown review protocol fields; they now go straight to the manuscript. This keeps design_family_of() in step
-- with designFamily() in lib/protocol/design-details.ts (a database test checks both), allows the new value, and refreshes
-- studies.design_family. Needs 20270106090000_study_stages.sql. Safe to run twice.

create or replace function public.design_family_of(p_design text) returns text
language sql immutable set search_path = public, pg_temp
as $$
  select case
    when d is null or d = '' then null
    when d ~ '(narrative review|literature review)' then 'narrative_review'
    when d ~ '(systematic review|meta-?analys|scoping review|umbrella review|rapid review)' then 'systematic_review'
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

alter table public.studies drop constraint if exists studies_design_family_check;
alter table public.studies add constraint studies_design_family_check check (design_family is null or design_family in (
  'cross_sectional', 'cohort', 'case_control', 'trial', 'diagnostic', 'systematic_review', 'narrative_review', 'qualitative',
  'mixed_methods', 'case_report', 'general'));

update public.studies s set design_family = public.design_family_of(pv.study_design)
  from public.protocol_versions pv
 where pv.study_id = s.id and s.design_family = 'systematic_review'
   and pv.id = (select v.id from public.protocol_versions v where v.study_id = s.id and v.status in ('draft', 'registered')
                order by v.version_number desc limit 1)
   and s.design_family is distinct from public.design_family_of(pv.study_design);
