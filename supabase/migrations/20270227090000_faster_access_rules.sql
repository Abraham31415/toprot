-- Speed: the same access rules, checked once per query instead of once per row.
--   Every access rule stays exactly as strict. Only how it is worked out changes:
--   my_study_ids             the projects the signed-in person can open (or, with p_write, change), by the same rules as
--                            study_role: the owner of a project not in Trash, or a member whose role the owner's plan allows.
--   my_protocol_version_ids  protocol versions of those projects.
--   my_manuscript_ids        documents of those projects.
--   Each rule that asked can_read_study(x) or can_write_study(x) for every row now asks "x is in that list", which the database
--   works out once per query. auth.uid() in a rule is likewise read once per query (wrapped in a select, as Supabase advises).
-- Safe to run more than once. Needs 20261230090000_project_trash.sql.

create or replace function public.my_study_ids(p_write boolean default false)
returns setof uuid language sql stable security definer set search_path = public, pg_temp
as $$
  select s.id from public.studies s
   where s.owner_id = auth.uid() and s.deleted_at is null
  union
  select m.study_id from public.project_memberships m join public.studies s on s.id = m.study_id
   where auth.uid() is not null and m.user_id = auth.uid() and s.deleted_at is null and s.owner_id <> m.user_id
     and (not p_write or m.role = 'editor')
     and public.collab_role_limit(public.collab_project_plan(s.id), m.role) > 0
$$;

create or replace function public.my_protocol_version_ids(p_write boolean default false)
returns setof uuid language sql stable security definer set search_path = public, pg_temp
as $$ select v.id from public.protocol_versions v where v.study_id in (select public.my_study_ids(p_write)) $$;

create or replace function public.my_manuscript_ids(p_write boolean default false)
returns setof uuid language sql stable security definer set search_path = public, pg_temp
as $$ select d.id from public.manuscripts d where d.study_id in (select public.my_study_ids(p_write)) $$;

revoke all on function public.my_study_ids(boolean) from public, anon;
revoke all on function public.my_protocol_version_ids(boolean) from public, anon;
revoke all on function public.my_manuscript_ids(boolean) from public, anon;
grant execute on function public.my_study_ids(boolean) to authenticated, service_role;
grant execute on function public.my_protocol_version_ids(boolean) to authenticated, service_role;
grant execute on function public.my_manuscript_ids(boolean) to authenticated, service_role;

-- Rewrites one rule's text. Applying it twice changes nothing.
create or replace function pg_temp.faster_rule(p text) returns text language plpgsql immutable as $$
declare t text := p;
begin
  if t is null then return null; end if;
  t := regexp_replace(t, '(public\.)?can_read_study\((public\.)?study_id_for_protocol_version\(([a-z_][a-z0-9_.]*)\)\)', '(\3 IN ( SELECT public.my_protocol_version_ids(false) AS my_protocol_version_ids))', 'g');
  t := regexp_replace(t, '(public\.)?can_write_study\((public\.)?study_id_for_protocol_version\(([a-z_][a-z0-9_.]*)\)\)', '(\3 IN ( SELECT public.my_protocol_version_ids(true) AS my_protocol_version_ids))', 'g');
  t := regexp_replace(t, '(public\.)?can_read_study\((public\.)?manuscript_study\(([a-z_][a-z0-9_.]*)\)\)', '(\3 IN ( SELECT public.my_manuscript_ids(false) AS my_manuscript_ids))', 'g');
  t := regexp_replace(t, '(public\.)?can_write_study\((public\.)?manuscript_study\(([a-z_][a-z0-9_.]*)\)\)', '(\3 IN ( SELECT public.my_manuscript_ids(true) AS my_manuscript_ids))', 'g');
  t := regexp_replace(t, '(public\.)?can_read_study\(([a-z_][a-z0-9_.]*)\)', '(\2 IN ( SELECT public.my_study_ids(false) AS my_study_ids))', 'g');
  t := regexp_replace(t, '(public\.)?can_write_study\(([a-z_][a-z0-9_.]*)\)', '(\2 IN ( SELECT public.my_study_ids(true) AS my_study_ids))', 'g');
  t := replace(t, '( SELECT auth.uid() AS uid)', chr(1));
  t := replace(t, 'auth.uid()', '( SELECT auth.uid() AS uid)');
  t := replace(t, chr(1), '( SELECT auth.uid() AS uid)');
  return t;
end $$;

do $$
declare p record; v_using text; v_check text;
begin
  for p in select schemaname, tablename, policyname, cmd, qual, with_check from pg_policies where schemaname = 'public' loop
    v_using := pg_temp.faster_rule(p.qual);
    v_check := pg_temp.faster_rule(p.with_check);
    if v_using is distinct from p.qual then
      execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, v_using);
    end if;
    if v_check is distinct from p.with_check then
      execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename, v_check);
    end if;
  end loop;
end $$;
