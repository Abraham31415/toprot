-- The Project context tab is removed. Its aims, setting, abbreviations and definitions now live in the protocol builder, and the AI
-- assistant reads abbreviations and operational definitions from the protocol instead.
-- So that nothing a project wrote is lost, each non-empty context is copied into that project's Discussion, in parts of up to 3,800
-- characters (a Discussion message holds 4,000), credited to whoever last saved it and dated when it was saved, so it adds no unread
-- badge. The project_contexts table and its rows are kept untouched. Safe to run twice: a project that already has the copy is skipped.

insert into public.collab_messages (study_id, author_id, body, created_at)
select c.study_id,
       c.updated_by,
       'From the old Project context page'
         || case when parts.n > 1 then ' (part ' || g.i || ' of ' || parts.n || ')' else '' end
         || E':\n\n' || substr(btrim(c.body), (g.i - 1) * 3800 + 1, 3800),
       c.updated_at + make_interval(secs => g.i * 0.001)
from public.project_contexts c
cross join lateral (select ceil(length(btrim(c.body)) / 3800.0)::int as n) parts
cross join lateral generate_series(1, parts.n) as g(i)
where length(btrim(c.body)) > 0
  and not exists (
    select 1 from public.collab_messages m
    where m.study_id = c.study_id and m.body like 'From the old Project context page%'
  );
