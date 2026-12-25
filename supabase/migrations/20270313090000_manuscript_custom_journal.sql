-- A journal that is not in ToProt's list, with the limits the researcher typed in from its instructions for authors (Journal tab,
-- "Another journal"). Used when target_journal is 'custom'. It holds the journal's name, its citation style id and the limits;
-- the app validates its shape before saving (lib/writing/custom-journal.ts). Null means none typed in.
--
-- Additive and safe to run more than once. Row-level security on manuscripts already covers the new column: whoever may update a
-- manuscript may set it.

alter table public.manuscripts
  add column if not exists custom_journal jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'manuscripts_custom_journal_shape') then
    alter table public.manuscripts
      add constraint manuscripts_custom_journal_shape
      check (custom_journal is null or (jsonb_typeof(custom_journal) = 'object' and pg_column_size(custom_journal) <= 16000));
  end if;
end $$;
