-- More appraisal tools for review_rob_assessments: the Newcastle-Ottawa Scale adapted for cross-sectional studies (Herzog et al.), the
-- JBI critical appraisal checklists (analytical cross-sectional, prevalence, cohort, case-control, case series, qualitative) and the
-- CASP qualitative checklist. Only the list of tools a row may name changes.
-- Needs 20270303090000_review_risk_of_bias.sql first. Safe to run more than once. Apply before deploying the code.

alter table public.review_rob_assessments drop constraint if exists review_rob_assessments_tool_check;
alter table public.review_rob_assessments add constraint review_rob_assessments_tool_check check (tool in (
  'rob2', 'robins_i', 'quadas2', 'nos_cohort', 'nos_case_control', 'nos_cross_sectional',
  'jbi_cross_sectional', 'jbi_prevalence', 'jbi_cohort', 'jbi_case_control', 'jbi_case_series', 'jbi_qualitative', 'casp_qualitative'));
