-- The qualitative study template (SRQR headings). The list here must match TemplateId in frontend/src/lib/writing/templates.ts.

alter table public.manuscripts drop constraint if exists manuscripts_template_check;
alter table public.manuscripts add constraint manuscripts_template_check check (template in (
  'blank', 'research_proposal', 'original_article', 'observational_article', 'trial_article',
  'diagnostic_accuracy_article', 'qualitative_article', 'systematic_review', 'case_report', 'thesis', 'dissertation',
  'conference_abstract'));
