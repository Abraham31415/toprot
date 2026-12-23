-- Teams: the team's owner and administrators may add team members to a team project, as well as the project's owner.
--   Seat rules stay the same: only team members can be added, and guests can only be reviewers.
--   An owner or administrator who is not the project's owner cannot add themselves (team membership never grants
--   project access) and cannot change the role of someone already on the project. The project's owner is told.
-- Safe to run more than once. Needs 20261122090000_collab_teams.sql.

create or replace function public.team_project_add_member(p_actor uuid, p_study uuid, p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare s public.studies%rowtype; v_seat text; v_is_owner boolean; v_team_role text;
begin
  select * into s from public.studies where id = p_study and deleted_at is null;
  if not found or s.team_id is null then raise exception 'not_team_project' using errcode = 'P0002'; end if;
  v_is_owner := public.study_role(p_study, p_actor) is not distinct from 'owner';
  v_team_role := public.team_role_of(s.team_id, p_actor);
  if not v_is_owner and coalesce(v_team_role, '') not in ('owner', 'administrator') then raise exception 'not_owner' using errcode = '42501'; end if;
  if p_role not in ('editor', 'reviewer', 'viewer') then raise exception 'invalid_role' using errcode = '22023'; end if;
  if p_user = s.owner_id then raise exception 'already_on_project' using errcode = '23505'; end if;
  if not v_is_owner and p_user = p_actor then raise exception 'cannot_add_self' using errcode = '42501'; end if;
  select seat_type into v_seat from public.team_memberships where team_id = s.team_id and user_id = p_user;
  if v_seat is null then raise exception 'not_team_member' using errcode = '42501'; end if;
  if v_seat = 'guest' and p_role <> 'reviewer' then raise exception 'guest_reviewer_only' using errcode = '23514'; end if;
  if v_is_owner then
    insert into public.project_memberships (study_id, user_id, role, added_by) values (p_study, p_user, p_role, p_actor)
    on conflict (study_id, user_id) do update set role = excluded.role;
  else
    if exists (select 1 from public.project_memberships where study_id = p_study and user_id = p_user) then
      raise exception 'already_on_project' using errcode = '23505';
    end if;
    insert into public.project_memberships (study_id, user_id, role, added_by) values (p_study, p_user, p_role, p_actor);
  end if;
  perform public.collab_log(p_study, p_actor, 'member_added_from_team', p_user, jsonb_build_object('role', p_role));
  perform public.team_log(s.team_id, p_actor, 'project_member_added', p_user, jsonb_build_object('study', p_study, 'role', p_role));
  perform public.collab_notify(p_user, 'project_access', p_study, 'You were added to a project: ' || s.title, null, '/studies/' || p_study || '/protocol');
  if not v_is_owner then
    perform public.collab_notify(s.owner_id, 'project_access', p_study, left(
      coalesce(nullif(btrim((select full_name from public.profiles where id = p_actor)), ''), 'A team administrator') || ' added '
        || coalesce(nullif(btrim((select full_name from public.profiles where id = p_user)), ''), 'a team member') || ' to ' || s.title, 200),
      null, '/studies/' || p_study || '/share');
  end if;
end $$;
revoke all on function public.team_project_add_member(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.team_project_add_member(uuid, uuid, uuid, text) to service_role;
