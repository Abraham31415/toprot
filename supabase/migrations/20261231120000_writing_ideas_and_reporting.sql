-- Two more metered tools in the manuscript editor:
--  * writing_ideas      the points one section could make, each resting on the project's own material, for the author to pick, edit
--                       and order before the section is drafted from that outline
--  * writing_reporting  the manuscript checked against a reporting guideline (STROBE, CONSORT, PRISMA, STARD, CARE), item by item,
--                       with a quote from the manuscript for each item it finds
--
-- Additive and safe to run more than once. Depends on 20261223090000_writing_ai.sql (the writing tools and study_ai_settings, whose
-- drafting switch also turns ideas off; the reporting check is not drafting and is not affected by it).

-- Ideas: the same material as a draft (up to 60,000 characters), a shorter answer. Reporting: a whole manuscript (up to 120,000
-- characters) and one short entry per checklist item (PRISMA has the most, about 40).
insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('writing_ideas', 'Manuscript editor: points one section could make, from the project''s own material, to pick and order before drafting',
   array['claude-sonnet-5-5', 'claude-haiku-5-5'], 6000, 120000, 1, 0, 250000),
  ('writing_reporting', 'Manuscript editor: check the manuscript against a reporting guideline, item by item, quoting the manuscript',
   array['claude-sonnet-5-5', 'claude-haiku-5-5'], 12000, 200000, 1, 0, 400000)
on conflict (feature_key) do nothing;

update public.plans p
   set ai_features = p.ai_features || array(
         select f from unnest(array['writing_ideas', 'writing_reporting']) f
          where not (f = any (p.ai_features)))
 where p.is_paid
   and not (array['writing_ideas', 'writing_reporting'] <@ p.ai_features);
