-- Deleting a team, by its owner.
--
-- The owner types the team's name to confirm. Refused while the team still has projects (a project cannot leave its team, so their
-- owners delete them first), while a Teams plan is active or past due (cancel it and let the period end first, so nothing renews for
-- a team that no longer exists), and while an AI request is drawing on the shared credit pool.
--
-- Everything the team holds goes with it (memberships, invitations, shared references, document records, chat, activity, the credit
-- pool and its history, the subscription row). Payments keep their record with the team link cleared; an unpaid checkout still
-- pending for the team is marked failed so it can never be fulfilled. The other members are notified. The function returns the
-- storage paths of the team's documents so the server can remove the files from the team-documents bucket afterwards.

create or replace function public.team_delete(p_actor uuid, p_team uuid, p_confirm_name text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare t public.teams%rowtype; v_paths jsonb; v_member record;
begin
  select * into t from public.teams where id = p_team and archived_at is null for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if public.team_role_of(p_team, p_actor) is distinct from 'owner' then raise exception 'not_team_owner' using errcode = '42501'; end if;
  if btrim(coalesce(p_confirm_name, '')) is distinct from t.name then raise exception 'name_mismatch' using errcode = '22023'; end if;
  if exists (select 1 from public.studies where team_id = p_team) then raise exception 'team_has_projects' using errcode = 'P0001'; end if;
  if exists (select 1 from public.team_subscriptions where team_id = p_team and status in ('active', 'past_due')) then
    raise exception 'team_has_subscription' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.team_credit_pools where team_id = p_team and reserved_mcr > 0) then raise exception 'team_credits_in_use' using errcode = 'P0001'; end if;

  update public.payments set status = 'failed', failure_reason = 'team_deleted' where team_id = p_team and status = 'pending';

  select coalesce(jsonb_agg(storage_path), '[]'::jsonb) into v_paths from public.team_documents where team_id = p_team;

  for v_member in select user_id from public.team_memberships where team_id = p_team and user_id <> p_actor loop
    perform public.collab_notify(v_member.user_id, 'team_removed', null, left('The team ' || t.name || ' was deleted', 200), 'Its owner deleted the team.', '/teams');
  end loop;

  delete from public.teams where id = p_team;
  return jsonb_build_object('storage_paths', v_paths);
end $$;

revoke all on function public.team_delete(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.team_delete(uuid, uuid, text) to service_role;
