-- Self-service account deletion (/account). Deleting a row in auth.users removes the person's own data through ON DELETE CASCADE and
-- clears their name from shared project records through ON DELETE SET NULL. Four guards refused that clean-up, so deleting anyone who had
-- ever edited a locked protocol, saved a dataset version or created a review task on a project failed, as did deleting a supervisor who
-- had approved a review. Each guard now lets through exactly that clean-up: the change only clears columns naming people, and every
-- person cleared no longer has an account. Anything else is refused as before.
--
-- The admin audit log is left as it is on purpose: it is append-only and hash-chained, so the app does not offer self-service deletion
-- to anyone who appears in it (see lib/account/deletion.ts).

-- True when p names an account that no longer exists (inside the delete, auth.users no longer has its row).
create or replace function public.account_is_gone(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p is not null and not exists (select 1 from auth.users u where u.id = p)
$$;

-- True when the only differences between two versions of a row are columns in p_cols set to null, each of which named an account that is
-- gone. False when nothing changed.
create or replace function public.only_clears_deleted_accounts(p_old jsonb, p_new jsonb, p_cols text[]) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare k text; v_changed boolean := false;
begin
  for k in select jsonb_object_keys(p_old) loop
    if p_old -> k is distinct from p_new -> k then
      if not (k = any (p_cols)) or jsonb_typeof(p_new -> k) is distinct from 'null' or jsonb_typeof(p_old -> k) is distinct from 'string' then
        return false;
      end if;
      if not public.account_is_gone((p_old ->> k)::uuid) then return false; end if;
      v_changed := true;
    end if;
  end loop;
  return v_changed;
end $$;

revoke all on function public.account_is_gone(uuid) from public, anon;
revoke all on function public.only_clears_deleted_accounts(jsonb, jsonb, text[]) from public, anon;
grant execute on function public.account_is_gone(uuid) to authenticated, service_role;
grant execute on function public.only_clears_deleted_accounts(jsonb, jsonb, text[]) to authenticated, service_role;

-- The four guards, unchanged apart from the first statement of each.
CREATE OR REPLACE FUNCTION public.protect_registered_protocol()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  -- Deleting an account clears its name from these columns (ON DELETE SET NULL). That is allowed; nothing else changes here.
  if tg_op = 'UPDATE' and public.only_clears_deleted_accounts(to_jsonb(old), to_jsonb(new), array['updated_by', 'approved_by', 'registered_by']) then return new; end if;
  if OLD.status not in ('registered', 'superseded') then
    return NEW;
  end if;

  -- Every column except status/registered_by/approved_by must be untouched.
  if (to_jsonb(NEW) - 'status' - 'registered_by' - 'approved_by')
     is distinct from
     (to_jsonb(OLD) - 'status' - 'registered_by' - 'approved_by') then
    raise exception 'Registered protocol versions are immutable';
  end if;

  if NEW.status is distinct from OLD.status
     and not (OLD.status = 'registered' and NEW.status = 'superseded') then
    raise exception 'Registered protocol versions are immutable';
  end if;

  if NEW.registered_by is distinct from OLD.registered_by and NEW.registered_by is not null then
    raise exception 'Registered protocol versions are immutable';
  end if;

  if NEW.approved_by is distinct from OLD.approved_by and NEW.approved_by is not null then
    raise exception 'Registered protocol versions are immutable';
  end if;

  return NEW;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ds_version_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  -- Deleting an account clears its name from these columns (ON DELETE SET NULL). That is allowed; nothing else changes here.
  if tg_op = 'UPDATE' and public.only_clears_deleted_accounts(to_jsonb(old), to_jsonb(new), array['created_by']) then return new; end if;
  if tg_op = 'UPDATE' then
    raise exception 'ds_version_immutable' using errcode = 'P0001', hint = 'Dataset versions cannot be changed. Create a new version instead.';
  end if;
  if not exists (select 1 from public.ds_datasets d where d.id = new.dataset_id and d.study_id = new.study_id) then
    raise exception 'ds_version_study_mismatch' using errcode = 'P0001';
  end if;
  if new.parent_version_id is not null and not exists (select 1 from public.ds_versions p where p.id = new.parent_version_id and p.dataset_id = new.dataset_id) then
    raise exception 'ds_version_parent_mismatch' using errcode = 'P0001';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.review_task_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_title text;
begin
  -- Deleting an account clears its name from these columns (ON DELETE SET NULL). That is allowed; nothing else changes here.
  if tg_op = 'UPDATE' and public.only_clears_deleted_accounts(to_jsonb(old), to_jsonb(new), array['created_by', 'assignee_id', 'completed_by']) then return new; end if;
  if new.comment_id is not null then
    if not exists (select 1 from public.review_comments c where c.id = new.comment_id and c.study_id = new.study_id) then
      raise exception 'task_comment_not_in_project' using errcode = '23514';
    end if;
    if new.thread_id is null then new.thread_id := (select thread_id from public.review_comments where id = new.comment_id); end if;
  end if;
  if new.thread_id is not null and not exists (select 1 from public.review_threads t where t.id = new.thread_id and t.study_id = new.study_id) then
    raise exception 'task_thread_not_in_project' using errcode = '23514';
  end if;
  -- study_role() answers browser callers only about themselves, so the assignee's role is read here directly (same rules: the owner,
  -- or an editor whose role is not dormant under the owner's plan).
  if new.assignee_id is not null and not (
    exists (select 1 from public.studies s where s.id = new.study_id and s.owner_id = new.assignee_id)
    or (exists (select 1 from public.project_memberships m where m.study_id = new.study_id and m.user_id = new.assignee_id and m.role = 'editor')
        and public.collab_role_limit(public.collab_project_plan(new.study_id), 'editor') > 0)
  ) then
    raise exception 'task_assignee_not_editor' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' then
    if new.study_id <> old.study_id or new.created_by is distinct from old.created_by or new.created_at <> old.created_at then
      raise exception 'task_immutable_fields' using errcode = '23514';
    end if;
    new.updated_at := now();
  end if;
  if new.status = 'open' then
    new.completed_by := null; new.completed_at := null;
  elsif tg_op = 'INSERT' or old.status = 'open' then
    new.completed_by := auth.uid(); new.completed_at := now();
  else
    new.completed_by := old.completed_by; new.completed_at := old.completed_at;
  end if;
  if new.assignee_id is not null and new.assignee_id is distinct from auth.uid() and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    select title into v_title from public.studies where id = new.study_id;
    perform public.collab_notify(new.assignee_id, 'task_assigned', new.study_id, 'Task assigned to you on ' || v_title, left(new.title, 200), '/studies/' || new.study_id || '/review');
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.review_approvals_immutable()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  -- The reviewer's account is being deleted, so their approvals go with it (reviewer_id is ON DELETE CASCADE).
  if tg_op = 'DELETE' and public.account_is_gone(old.reviewer_id) then return old; end if;
  if tg_op = 'DELETE' and not exists (select 1 from public.studies where id = old.study_id) then return old; end if; -- the whole project is being deleted
  raise exception 'approvals_are_immutable' using errcode = '42501';
end $function$;
