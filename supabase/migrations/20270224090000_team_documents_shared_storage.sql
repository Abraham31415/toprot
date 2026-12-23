-- Teams: team documents and project documents share one storage total.
--   team_storage_usage     what a team stores and its limit. With the Team plan active this is the shared total for all the team's
--                          projects (datasets, project documents, collected responses and team documents) against the Team plan's
--                          storage in ds_plan_limits. Without it, only team documents count, against the old team_limits cap.
--   ds_storage_usage       a team project's shared total now includes the team's documents too.
--   team_doc_register      checks that same total; a single file may now be up to 25 MB, like project documents.
--   team_overview          storage_bytes is the shared total; adds storage_limit_bytes and storage_scope.
-- Additive and safe to run more than once. Needs 20270221090000_shared_storage_responses.sql.

update public.billing_settings set value_num = 25, updated_at = now() where key = 'team_documents_max_mb' and value_num < 25;
update storage.buckets set file_size_limit = 26214400 where id = 'team-documents' and coalesce(file_size_limit, 0) < 26214400;

create or replace function public.team_storage_usage(p_team uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_ent jsonb := public.team_entitlements(p_team); v_tdocs bigint; v_ds bigint := 0; v_docs bigint := 0; v_resp bigint := 0; v_limit bigint;
begin
  select coalesce(sum(size_bytes), 0) into v_tdocs from public.team_documents where team_id = p_team and deleted_at is null;
  if v_ent ->> 'state' = 'active' then
    select coalesce(sum(v.bytes), 0) into v_ds
      from public.ds_versions v join public.ds_datasets d on d.id = v.dataset_id join public.studies x on x.id = v.study_id
     where x.team_id = p_team and d.deleted_at is null;
    select coalesce(sum(d.size_bytes), 0) into v_docs
      from public.project_documents d join public.studies x on x.id = d.study_id where x.team_id = p_team and d.deleted_at is null;
    select coalesce(sum(r.bytes), 0) into v_resp
      from public.dc_responses r join public.studies x on x.id = r.study_id where x.team_id = p_team;
    select max_account_storage_bytes into v_limit from public.ds_plan_limits where plan_key = 'team';
    return jsonb_build_object('scope', 'shared', 'used_bytes', v_ds + v_docs + v_resp + v_tdocs, 'limit_bytes', coalesce(v_limit, 53687091200),
      'team_document_bytes', v_tdocs, 'dataset_bytes', v_ds, 'document_bytes', v_docs, 'response_bytes', v_resp);
  end if;
  return jsonb_build_object('scope', 'team_documents', 'used_bytes', v_tdocs, 'limit_bytes', coalesce((v_ent ->> 'max_storage_mb')::bigint, 0) * 1048576,
    'team_document_bytes', v_tdocs, 'dataset_bytes', 0, 'document_bytes', 0, 'response_bytes', 0);
end $$;
revoke all on function public.team_storage_usage(uuid) from public, anon, authenticated;
grant execute on function public.team_storage_usage(uuid) to service_role;

-- Same as 20270221090000, with the team's own documents added to a team project's shared total.
create or replace function public.ds_storage_usage(p_study uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare s public.studies%rowtype; v_plan text; v_scope text; v_project bigint; v_ds bigint; v_docs bigint; v_resp bigint;
begin
  select * into s from public.studies where id = p_study;
  if not found then return null; end if;
  v_plan := coalesce(public.collab_project_plan(p_study), 'free');
  v_project := public.ds_project_bytes(p_study);
  if v_plan = 'team' and s.team_id is not null then
    v_scope := 'team';
    select coalesce(sum(v.bytes), 0) into v_ds
      from public.ds_versions v join public.ds_datasets d on d.id = v.dataset_id join public.studies x on x.id = v.study_id
     where x.team_id = s.team_id and d.deleted_at is null;
    select coalesce(sum(d.size_bytes), 0) into v_docs
      from public.project_documents d join public.studies x on x.id = d.study_id where x.team_id = s.team_id and d.deleted_at is null;
    v_docs := v_docs + (select coalesce(sum(size_bytes), 0) from public.team_documents where team_id = s.team_id and deleted_at is null);
    select coalesce(sum(r.bytes), 0) into v_resp
      from public.dc_responses r join public.studies x on x.id = r.study_id where x.team_id = s.team_id;
  else
    v_scope := 'personal';
    select coalesce(sum(v.bytes), 0) into v_ds
      from public.ds_versions v join public.ds_datasets d on d.id = v.dataset_id join public.studies x on x.id = v.study_id
     where x.owner_id = s.owner_id and d.deleted_at is null and (x.team_id is null or public.collab_project_plan(x.id) <> 'team');
    select coalesce(sum(d.size_bytes), 0) into v_docs
      from public.project_documents d join public.studies x on x.id = d.study_id
     where x.owner_id = s.owner_id and d.deleted_at is null and (x.team_id is null or public.collab_project_plan(x.id) <> 'team');
    select coalesce(sum(r.bytes), 0) into v_resp
      from public.dc_responses r join public.studies x on x.id = r.study_id
     where x.owner_id = s.owner_id and (x.team_id is null or public.collab_project_plan(x.id) <> 'team');
  end if;
  return jsonb_build_object('scope', v_scope, 'plan', v_plan, 'project_bytes', v_project, 'account_bytes', v_ds + v_docs + v_resp,
    'dataset_bytes', v_ds, 'document_bytes', v_docs, 'response_bytes', v_resp);
end $$;
revoke all on function public.ds_storage_usage(uuid) from public, anon, authenticated;
grant execute on function public.ds_storage_usage(uuid) to service_role;

-- Same as 20261122090000, checking the shared total.
create or replace function public.team_doc_register(p_actor uuid, p_team uuid, p_name text, p_mime text, p_size bigint, p_study uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_id uuid := gen_random_uuid(); v_store jsonb; v_name text := btrim(coalesce(p_name, '')); v_safe text; v_max bigint;
begin
  if coalesce(public.team_role_of(p_team, p_actor), '') not in ('owner', 'administrator', 'member') then raise exception 'not_team_member' using errcode = '42501'; end if;
  if p_study is not null and (coalesce(public.study_role(p_study, p_actor), '') not in ('owner', 'editor') or (select team_id from public.studies where id = p_study) is distinct from p_team) then raise exception 'not_allowed' using errcode = '42501'; end if;
  v_max := (public.billing_setting_num('team_documents_max_mb') * 1048576)::bigint;
  if length(v_name) < 1 or length(v_name) > 200 or p_size is null or p_size <= 0 or p_size > v_max then raise exception 'invalid_document' using errcode = '22023'; end if;
  if p_mime not in ('application/pdf', 'text/plain', 'text/csv', 'image/png', 'image/jpeg', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') then raise exception 'unsupported_type' using errcode = '22023'; end if;
  -- One team at a time, so two uploads cannot both squeeze into the last of the space.
  perform pg_advisory_xact_lock(hashtext('team_storage:' || p_team::text));
  v_store := public.team_storage_usage(p_team);
  if (v_store ->> 'used_bytes')::bigint + p_size > (v_store ->> 'limit_bytes')::bigint then raise exception 'storage_full' using errcode = 'P0001'; end if;
  if (select count(*) from public.team_documents where uploaded_by = p_actor and created_at > now() - interval '1 hour') >= 60 then raise exception 'rate_limited' using errcode = 'P0001'; end if;
  v_safe := regexp_replace(v_name, '[^A-Za-z0-9._-]+', '_', 'g');
  insert into public.team_documents (id, team_id, study_id, name, mime, size_bytes, storage_path, uploaded_by)
  values (v_id, p_team, p_study, v_name, p_mime, p_size, p_team || '/' || v_id || '/' || left(v_safe, 120), p_actor);
  return jsonb_build_object('id', v_id, 'path', (select storage_path from public.team_documents where id = v_id));
end $$;
revoke all on function public.team_doc_register(uuid, uuid, text, text, bigint, uuid) from public, anon, authenticated;
grant execute on function public.team_doc_register(uuid, uuid, text, text, bigint, uuid) to service_role;

-- Same as 20261230090000, with the shared storage total.
create or replace function public.team_overview(p_actor uuid, p_team uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_role text := public.team_role_of(p_team, p_actor); v_ent jsonb; v_use jsonb; v_paid_member boolean; v_store jsonb;
begin
  if v_role is null then raise exception 'forbidden' using errcode = '42501'; end if;
  v_paid_member := v_role in ('owner', 'administrator', 'member');
  v_ent := public.team_entitlements(p_team); v_use := public.team_seat_usage(p_team); v_store := public.team_storage_usage(p_team);
  return jsonb_build_object(
    'team', (select jsonb_build_object('id', t.id, 'name', t.name, 'created_at', t.created_at) from public.teams t where t.id = p_team),
    'your_role', v_role, 'entitlements', v_ent, 'seats', v_use,
    'members', coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'full_name', p.full_name, 'institution', p.institution, 'role', m.role, 'seat_type', m.seat_type, 'joined_at', m.created_at,
        'projects', (select count(*) from public.studies s where s.team_id = p_team and s.owner_id = m.user_id and s.deleted_at is null)) order by (m.role = 'owner') desc, m.created_at)
        from public.team_memberships m join public.profiles p on p.id = m.user_id where m.team_id = p_team and (v_paid_member or m.user_id = p_actor or m.role in ('owner', 'administrator'))), '[]'::jsonb),
    'invitations', case when v_role in ('owner', 'administrator') then coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.role, 'created_at', i.created_at, 'expires_at', i.expires_at,
        'delivery_status', i.delivery_status, 'delivery_error', i.delivery_error, 'expired', i.expires_at <= now()) order by i.created_at desc)
        from public.team_invitations i where i.team_id = p_team and i.status = 'pending'), '[]'::jsonb) else '[]'::jsonb end,
    'stats', jsonb_build_object(
      'projects', (select count(*) from public.studies where team_id = p_team and deleted_at is null and (v_paid_member or public.study_role(id, p_actor) is not null)),
      'active_projects', (select count(*) from public.studies where team_id = p_team and deleted_at is null and status = 'active' and (v_paid_member or public.study_role(id, p_actor) is not null)),
      'documents', (select count(*) from public.team_documents where team_id = p_team and deleted_at is null and status = 'ready' and (v_paid_member or (study_id is not null and public.study_role(study_id, p_actor) is not null))),
      'storage_bytes', (v_store ->> 'used_bytes')::bigint, 'storage_limit_bytes', (v_store ->> 'limit_bytes')::bigint, 'storage_scope', v_store ->> 'scope',
      'shared_references', (select count(*) from public.team_references where team_id = p_team),
      'submissions', (select count(*) from public.review_submissions rs join public.studies s on s.id = rs.study_id where s.team_id = p_team),
      'approvals', (select count(*) from public.review_approvals a join public.studies s on s.id = a.study_id where s.team_id = p_team)),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'status', s.status, 'owner', o.full_name, 'owner_id', s.owner_id,
        'last_activity_at', s.last_activity_at, 'people', (select count(*) from public.project_memberships pm where pm.study_id = s.id) + 1,
        'your_role', public.study_role(s.id, p_actor)) order by s.last_activity_at desc)
        from public.studies s join public.profiles o on o.id = s.owner_id
       where s.team_id = p_team and s.deleted_at is null and (v_paid_member or public.study_role(s.id, p_actor) is not null)), '[]'::jsonb));
end $$;
revoke all on function public.team_overview(uuid, uuid) from public, anon, authenticated;
grant execute on function public.team_overview(uuid, uuid) to service_role;
