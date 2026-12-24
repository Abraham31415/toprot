-- Invite someone to a project by their ORCID iD. Only an account that linked that iD by signing in at ORCID can be found, so the
-- invitation reaches the right person even when two researchers share a name. The invitation is still sent to that account's email
-- and accepted in the usual way, but the email is never shown to the project owner: invited_orcid is shown in its place.
-- Safe to run more than once.

alter table public.project_invitations add column if not exists invited_orcid text;
do $$ begin
  alter table public.project_invitations add constraint project_invitations_orcid_format
    check (invited_orcid is null or invited_orcid ~ '^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$');
exception when duplicate_object then null; end $$;

-- What the owner may see of the address: the email typed for an email invitation, nothing for an iD invitation.
alter table public.project_invitations add column if not exists email_shown text
  generated always as (case when invited_orcid is null then email end) stored;

-- The owner reads invitations through row level security; take the raw email away from that read and offer email_shown instead.
revoke select (email) on public.project_invitations from authenticated;
grant select (email_shown, invited_orcid) on public.project_invitations to authenticated;

create or replace function public.collab_invite_orcid(p_actor uuid, p_study uuid, p_orcid text, p_role text, p_label text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_orcid text := upper(trim(coalesce(p_orcid, ''))); v_user uuid; v_email text; v_res jsonb;
begin
  if public.study_role(p_study, p_actor) is distinct from 'owner' then raise exception 'not_owner' using errcode = '42501'; end if;
  if v_orcid !~ '^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$' then raise exception 'invalid_orcid' using errcode = '22023'; end if;
  select id into v_user from public.profiles where orcid_id = v_orcid;
  if v_user is null then raise exception 'orcid_unknown' using errcode = 'P0002'; end if;
  if v_user = p_actor then raise exception 'cannot_invite_self' using errcode = '22023'; end if;
  v_email := public.collab_user_email(v_user);
  if v_email is null then raise exception 'orcid_unknown' using errcode = 'P0002'; end if;
  -- The usual checks and limits, then the iD is recorded on the same row in the same transaction.
  v_res := public.collab_invite(p_actor, p_study, v_email, p_role, p_label);
  update public.project_invitations set invited_orcid = v_orcid where id = (v_res ->> 'invitation_id')::uuid;
  return v_res || jsonb_build_object('orcid', v_orcid);
end $$;
revoke all on function public.collab_invite_orcid(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.collab_invite_orcid(uuid, uuid, text, text, text) to service_role;

-- People on a project, as before, with the email hidden for invitations sent by ORCID iD.
create or replace function public.collab_project_people(p_actor uuid, p_study uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_role text := public.study_role(p_study, p_actor); v_plan text; v_owner jsonb; v_members jsonb; v_invites jsonb;
begin
  if v_role is null then raise exception 'forbidden' using errcode = '42501'; end if;
  v_plan := public.collab_project_plan(p_study);
  select jsonb_build_object('user_id', p.id, 'full_name', p.full_name, 'institution', p.institution) into v_owner
    from public.studies s join public.profiles p on p.id = s.owner_id where s.id = p_study;
  select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'full_name', p.full_name, 'institution', p.institution, 'role', m.role,
           'title_label', m.title_label, 'joined_at', m.created_at,
           'active', public.collab_role_limit(v_plan, m.role) > 0) order by m.created_at), '[]'::jsonb) into v_members
    from public.project_memberships m join public.profiles p on p.id = m.user_id where m.study_id = p_study;
  if v_role = 'owner' then
    select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email_shown, 'invited_orcid', i.invited_orcid, 'role', i.role, 'title_label', i.title_label, 'status', i.status,
             'created_at', i.created_at, 'expires_at', i.expires_at, 'send_count', i.send_count, 'delivery_status', i.delivery_status,
             'delivery_error', case when i.invited_orcid is null then i.delivery_error end, 'expired', i.expires_at <= now()) order by i.created_at desc), '[]'::jsonb) into v_invites
      from public.project_invitations i where i.study_id = p_study and i.status = 'pending';
  else v_invites := '[]'::jsonb; end if;
  return jsonb_build_object('your_role', v_role, 'plan', v_plan, 'owner', v_owner, 'members', v_members, 'invitations', v_invites,
    'limits', (select coalesce(jsonb_object_agg(l.role, jsonb_build_object('max', l.max_per_project,
        'used', (select count(*) from public.project_memberships m where m.study_id = p_study and m.role = l.role)
              + (select count(*) from public.project_invitations i where i.study_id = p_study and i.role = l.role and i.status = 'pending' and i.expires_at > now()))), '{}'::jsonb)
        from public.collab_role_limits l where l.plan_key = v_plan));
end $$;
revoke all on function public.collab_project_people(uuid, uuid) from public, anon, authenticated;
grant execute on function public.collab_project_people(uuid, uuid) to service_role;
