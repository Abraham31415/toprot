-- AI journal fit review in the manuscript editor's Journal tab: the whole manuscript read against the target journal, its limits and
-- the aims and scope the author pastes in, the way an editor screens a submission. Every quote it gives is checked word for word
-- against the manuscript (or the pasted aims and scope) before anyone sees it (lib/writing/journal-review.ts).
--
--  * ai_features rows writing_journal_fit (Standard) and writing_journal_fit_deep (Deep). Standard uses the same model as the
--    reporting guideline check; Deep uses the strongest model only. As everywhere in ToProt, the preferred model is the only one
--    reserved: nothing falls back to a cheaper model by itself. Paid plans get both, as with the reporting check.
--  * manuscripts.journal_fit_review: the latest review, so it is still there when the editor is opened again. Written by the server
--    after checking that the person may comment on the project; read with the manuscript under its row-level security.
--
-- Additive and safe to run more than once.

insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('writing_journal_fit', 'Manuscript editor: review the whole manuscript against the target journal, its limits and its aims and scope',
   array['claude-sonnet-5-5'], 10000, 200000, 1, 0, 400000),
  ('writing_journal_fit_deep', 'Manuscript editor: review the whole manuscript against the target journal (Deep: stronger model, reads and checks more)',
   array['claude-opus-5-5'], 15000, 200000, 1, 0, 1200000)
on conflict (feature_key) do nothing;

update public.plans p
   set ai_features = p.ai_features || array(
         select f from unnest(array['writing_journal_fit', 'writing_journal_fit_deep']) f
          where not (f = any (p.ai_features)))
 where p.is_paid
   and not (array['writing_journal_fit', 'writing_journal_fit_deep'] <@ p.ai_features);

alter table public.manuscripts
  add column if not exists journal_fit_review jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'manuscripts_journal_fit_review_shape') then
    alter table public.manuscripts
      add constraint manuscripts_journal_fit_review_shape
      check (journal_fit_review is null or (jsonb_typeof(journal_fit_review) = 'object' and pg_column_size(journal_fit_review) <= 64000));
  end if;
end $$;
