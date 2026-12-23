-- Moving a personal project into a team (optional, chosen by the project's owner; nothing moves on its own).
--   team_project_move   the owner of a personal project, who holds a paid seat on a team whose Team plan is active, moves the project
--                       into that team. From then on the Team plan's limits apply to it and the team's shared credits pay for its AI
--                       requests. Who can open the project does not change: its people stay exactly as they are, and team members
--                       still see only its title, status and headcount until the owner adds them. Editors and viewers on a team project
--                       need a paid seat on the team, so a project with editors or viewers (or pending editor or viewer invitations)
--                       who are not paid members of that team cannot move until they are added to the team or made reviewers.
--   studies_team_guard  still refuses any other change of studies.team_id; it allows only the change made by team_project_move, and
--                       checks the team's project limit for it.
-- Safe to run more than once. Needs 20261230090000_project_trash.sql.

create or replace function public.studies_team_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_max int;
begin
  if tg_op = 'UPDATE' then
    if new.team_id is distinct from old.team_id then
      if coalesce(current_setting('toprot.team_move', true), '') <> 'on' and auth.uid() is not null then raise exception 'team_id_immutable' using errcode = '42501'; end if;
      if new.team_id is not null then
        v_max := (public.team_entitlements(new.team_id) ->> 'max_projects')::int;
        if (select count(*) from public.studies where team_id = new.team_id and deleted_at is null) >= v_max then raise exception 'team_project_limit' using errcode = 'P0001', detail = v_max::text; end if;
      end if;
    end if;
    return new;
  end if;
  if new.team_id is null then return new; end if;
  if auth.uid() is not null and (new.owner_id <> auth.uid() or not public.team_is_paid_member(new.team_id, auth.uid())) then raise exception 'not_team_member' using errcode = '42501'; end if;
  if not exists (select 1 from public.team_memberships where team_id = new.team_id and user_id = new.owner_id and seat_type = 'paid') then raise exception 'not_team_member' using errcode = '42501'; end if;
  v_max := (public.team_entitlements(new.team_id) ->> 'max_projects')::int;
  if (select count(*) from public.studies where team_id = new.team_id and deleted_at is null) >= v_max then raise exception 'team_project_limit' using errcode = 'P0001', detail = v_max::text; end if;
  return new;
end $$;

create or replace function public.team_project_move(p_actor uuid, p_study uuid, p_team uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare s public.studies%rowtype; v_blocked int;
begin
  select * into s from public.studies where id = p_study for update;
  if not found or s.deleted_at is not null then raise exception 'project_not_found' using errcode = 'P0002'; end if;
  if s.owner_id is distinct from p_actor then raise exception 'not_owner' using errcode = '42501'; end if;
  if s.team_id is not null then raise exception 'already_team_project' using errcode = 'P0001'; end if;
  if not public.team_is_paid_member(p_team, p_actor) then raise exception 'not_team_member' using errcode = '42501'; end if;
  if (public.team_entitlements(p_team) ->> 'state') <> 'active' then raise exception 'team_plan_inactive' using errcode = 'P0001'; end if;
  select (select count(*) from public.project_memberships m
           where m.study_id = s.id and m.role in ('editor', 'viewer')
             and not exists (select 1 from public.team_memberships t where t.team_id = p_team and t.user_id = m.user_id and t.seat_type = 'paid'))
       + (select count(*) from public.project_invitations i
           where i.study_id = s.id and i.role in ('editor', 'viewer') and i.status = 'pending' and i.expires_at > now())
    into v_blocked;
  if v_blocked > 0 then raise exception 'members_need_seats' using errcode = 'P0001', detail = v_blocked::text; end if;
  perform set_config('toprot.team_move', 'on', true);
  update public.studies set team_id = p_team where id = s.id;
  perform set_config('toprot.team_move', '', true);
  perform public.collab_log(s.id, p_actor, 'project_moved_to_team', null, jsonb_build_object('team', p_team));
  perform public.team_log(p_team, p_actor, 'project_moved_in', null, jsonb_build_object('study', s.id));
  return jsonb_build_object('study_id', s.id, 'team_id', p_team);
end $$;
revoke all on function public.team_project_move(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.team_project_move(uuid, uuid, uuid) to service_role;

-- The teams this person could move a project into: paid seats on teams whose Team plan is active, with room for another project.
create or replace function public.team_move_targets(p_actor uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.name), '[]'::jsonb)
    from public.teams t join public.team_memberships m on m.team_id = t.id
   where m.user_id = p_actor and m.seat_type = 'paid' and t.archived_at is null
     and public.team_entitlements(t.id) ->> 'state' = 'active'
     and (select count(*) from public.studies x where x.team_id = t.id and x.deleted_at is null) < (public.team_entitlements(t.id) ->> 'max_projects')::int
$$;
revoke all on function public.team_move_targets(uuid) from public, anon, authenticated;
grant execute on function public.team_move_targets(uuid) to service_role;
