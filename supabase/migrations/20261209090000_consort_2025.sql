-- CONSORT 2025 replaces CONSORT 2010 in the reporting checklists. The item numbers changed meaning (item 5 was interventions in 2010
-- and is funding in 2025), so existing marks cannot be carried across. They move to the checklist id 'consort2010', which the app
-- still shows, marked as replaced, to any project that has marks for it. The id 'consort' now means CONSORT 2025.
-- Run once, like every migration: running the update again after projects have started CONSORT 2025 would move their marks too.

alter table public.reporting_checklist_items drop constraint if exists reporting_checklist_items_checklist_check;
alter table public.reporting_checklist_items add constraint reporting_checklist_items_checklist_check
  check (checklist in ('strobe', 'consort', 'consort2010', 'prisma', 'stard', 'care'));

update public.reporting_checklist_items set checklist = 'consort2010' where checklist = 'consort';
