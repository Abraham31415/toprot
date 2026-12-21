-- The journal a manuscript is being written for, chosen in the editor (Journal tab). It sets the citation style and the export layout,
-- and the editor checks the manuscript against that journal's limits (lib/writing/journals.ts). Null means no journal chosen.
--
-- Additive and safe to run more than once. Row-level security on manuscripts already covers the new column: whoever may update a
-- manuscript may set it.

alter table public.manuscripts
  add column if not exists target_journal text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'manuscripts_target_journal_format') then
    alter table public.manuscripts
      add constraint manuscripts_target_journal_format
      check (target_journal is null or (target_journal ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(target_journal) <= 80));
  end if;
end $$;
