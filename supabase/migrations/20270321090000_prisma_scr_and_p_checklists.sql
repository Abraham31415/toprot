-- Reporting checklists for scoping reviews (PRISMA-ScR, 2018) and for review protocols (PRISMA-P, 2015). Scoping reviews were offered the
-- PRISMA 2020 checklist before; marks already made against it stay as they are. Safe to run more than once.

alter table public.reporting_checklist_items drop constraint if exists reporting_checklist_items_checklist_check;
alter table public.reporting_checklist_items add constraint reporting_checklist_items_checklist_check
  check (checklist in ('strobe', 'consort', 'consort2010', 'prisma', 'prisma_scr', 'prisma_p', 'stard', 'care'));
