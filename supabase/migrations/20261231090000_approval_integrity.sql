-- Only a supervisor can be recorded as having approved something.
--
-- Row level security decides which ROWS a signed-in person may change, not which COLUMNS. The owner policies on protocol_versions and
-- amendments ("owner_all", can_write_study / is_study_owner) therefore let a project owner, through the public database API and without
-- the app, write approved_by / reviewed_by = <any supervisor's id> and mark a protocol "supervisor approved" or an amendment "approved".
-- The app never does this; these triggers make the database refuse it as well.
--
-- Rules for browser sessions (roles authenticated and anon):
--
--   protocol_versions
--     * A new version starts as an unregistered draft: no status other than draft, no approver, registrar or registration method.
--     * approved_by can only change to the person making the change, and only when they are a reviewer (supervisor) on the project.
--     * registration_method 'supervisor_approved' needs that same approver.
--     * registered_by can only be set to the person making the change.
--     * Registering (draft to registered) needs registered_by = that person and a registration method; 'self' leaves approved_by empty.
--
--   amendments
--     * proposed_by is the person proposing it, and never changes afterwards.
--     * A new amendment is either 'proposed' (not yet reviewed) or 'applied'. 'applied' (no review needed) is allowed only when the
--       project has no reviewer, and records the proposer as the reviewer, exactly as the app does.
--     * Reviewing (status, reviewed_by, reviewed_at) is allowed only from 'proposed' to 'approved' or 'rejected', by a reviewer on the
--       project, who is recorded as reviewed_by.
--
-- The trigger functions are SECURITY INVOKER on purpose: current_user is then the role that issued the statement. Server code (the
-- service role) and SECURITY DEFINER database functions, which check the acting person themselves, are not affected, and neither is
-- "on delete set null" from the foreign keys (it runs as the table owner).
--
-- PostgreSQL runs BEFORE triggers in name order. The triggers are named "..._signoff_guard" so they run after protocol_versions_editor_guard
-- and protocol_versions_immutable, whose more specific refusals (an editor locking, a registered version changing) keep their messages.

create or replace function public.protocol_approval_guard() returns trigger
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare v_me uuid := auth.uid();
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;

  if tg_op = 'INSERT' then
    if new.status is distinct from 'draft' or new.approved_by is not null or new.registered_by is not null
       or new.registration_method is not null or new.registered_at is not null then
      raise exception 'A new protocol version must start as an unregistered draft.' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.approved_by is distinct from old.approved_by
     and (v_me is null or new.approved_by is distinct from v_me or not public.is_study_supervisor(new.study_id)) then
    raise exception 'Only a supervisor on this project can approve its protocol, and only in their own name.' using errcode = '42501';
  end if;

  if new.registration_method is distinct from old.registration_method and new.registration_method = 'supervisor_approved'
     and (v_me is null or new.approved_by is distinct from v_me or not public.is_study_supervisor(new.study_id)) then
    raise exception 'Only a supervisor on this project can approve its protocol, and only in their own name.' using errcode = '42501';
  end if;

  if new.registered_by is distinct from old.registered_by and (v_me is null or new.registered_by is distinct from v_me) then
    raise exception 'A protocol version can only be registered in your own name.' using errcode = '42501';
  end if;

  if old.status = 'draft' and new.status = 'registered' then
    if v_me is null or new.registered_by is distinct from v_me or new.registration_method is null then
      raise exception 'A protocol version can only be registered in your own name.' using errcode = '42501';
    end if;
    if new.registration_method = 'self' and new.approved_by is not null then
      raise exception 'A protocol locked without approval cannot name an approver.' using errcode = '42501';
    end if;
  end if;

  return new;
end $$;

drop trigger if exists protocol_versions_signoff_guard on public.protocol_versions;
create trigger protocol_versions_signoff_guard before insert or update on public.protocol_versions
  for each row execute function public.protocol_approval_guard();

create or replace function public.amendment_approval_guard() returns trigger
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare v_me uuid := auth.uid();
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;

  if tg_op = 'INSERT' then
    if v_me is null or new.proposed_by is distinct from v_me then
      raise exception 'An amendment can only be proposed in your own name.' using errcode = '42501';
    end if;
    if new.status = 'proposed' then
      if new.reviewed_by is not null or new.reviewed_at is not null then
        raise exception 'A proposed amendment has not been reviewed yet.' using errcode = '42501';
      end if;
    elsif new.status = 'applied' then
      if new.reviewed_by is distinct from v_me then
        raise exception 'An amendment applied without review records its proposer as the reviewer.' using errcode = '42501';
      end if;
      if exists (select 1 from public.project_memberships m where m.study_id = new.study_id and m.role = 'reviewer') then
        raise exception 'This project has a supervisor, so the amendment must be proposed for their review.' using errcode = '42501';
      end if;
    else
      raise exception 'Only a supervisor on this project can approve or reject an amendment.' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.proposed_by is distinct from old.proposed_by then
    raise exception 'Who proposed an amendment cannot be changed.' using errcode = '42501';
  end if;

  if new.status is distinct from old.status or new.reviewed_by is distinct from old.reviewed_by or new.reviewed_at is distinct from old.reviewed_at then
    if v_me is null or old.status <> 'proposed' or new.status not in ('approved', 'rejected')
       or new.reviewed_by is distinct from v_me or not public.is_study_supervisor(new.study_id) then
      raise exception 'Only a supervisor on this project can approve or reject an amendment, and only in their own name.' using errcode = '42501';
    end if;
  end if;

  return new;
end $$;

drop trigger if exists amendments_signoff_guard on public.amendments;
create trigger amendments_signoff_guard before insert or update on public.amendments
  for each row execute function public.amendment_approval_guard();

-- Trigger functions cannot be called directly, but keep them off the public API anyway.
revoke all on function public.protocol_approval_guard() from public, anon, authenticated;
revoke all on function public.amendment_approval_guard() from public, anon, authenticated;

-- After applying, look for approvals recorded before this fix that do not name a current reviewer (expect none; check any rows by hand):
--   select v.id, v.study_id, v.approved_by from public.protocol_versions v
--    where v.approved_by is not null and public.study_role(v.study_id, v.approved_by) is distinct from 'reviewer';
--   select a.id, a.study_id, a.status, a.reviewed_by from public.amendments a
--    where a.status in ('approved', 'rejected') and public.study_role(a.study_id, a.reviewed_by) is distinct from 'reviewer';
