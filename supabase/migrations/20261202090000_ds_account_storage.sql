-- Data Studio: an account-wide storage cap, merge and append for Pro and above, and Team limits equal to Advanced.
--
--   Account storage   Free 250 MB   Pro 5 GB   Advanced 20 GB   Team 50 GB shared by the team
--
-- "Account" is whoever's plan governs the project (collab_project_plan): a team project of an active team counts against that team's shared
-- total; every other project counts against its owner's total (the owner's personal projects, plus team projects whose team is not active
-- and so fall back to the owner's plan). Deleted datasets do not count. The per-project cap stays as before and both are checked.
-- Limits stay rows in ds_plan_limits; the server reads them on every import and every saved version.

alter table public.ds_plan_limits add column if not exists max_account_storage_bytes bigint check (max_account_storage_bytes > 0);
alter table public.ds_plan_limits add column if not exists can_combine boolean not null default false;

update public.ds_plan_limits set max_account_storage_bytes = 262144000, can_combine = false, updated_at = now() where plan_key = 'free';           -- 250 MB
update public.ds_plan_limits set max_account_storage_bytes = 5368709120, can_combine = true, updated_at = now() where plan_key = 'pro';           -- 5 GB
update public.ds_plan_limits set max_account_storage_bytes = 21474836480, can_combine = true, updated_at = now() where plan_key = 'advanced';     -- 20 GB

-- Team: the same limits as Advanced, with a 50 GB storage total shared by the team.
update public.ds_plan_limits t set
  max_datasets_per_project = a.max_datasets_per_project, max_rows = a.max_rows, max_columns = a.max_columns, max_upload_bytes = a.max_upload_bytes,
  max_project_storage_bytes = a.max_project_storage_bytes, max_versions_per_dataset = a.max_versions_per_dataset, max_analyses_per_day = a.max_analyses_per_day,
  method_tier = a.method_tier, exports = a.exports, can_combine = true, max_account_storage_bytes = 53687091200, updated_at = now()                   -- 50 GB
  from public.ds_plan_limits a where a.plan_key = 'advanced' and t.plan_key = 'team';

update public.ds_plan_limits set max_account_storage_bytes = 262144000 where max_account_storage_bytes is null;
alter table public.ds_plan_limits alter column max_account_storage_bytes set not null;

create or replace function public.ds_project_limits(p_study uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_plan text; l public.ds_plan_limits;
begin
  v_plan := coalesce(public.collab_project_plan(p_study), 'free');
  select * into l from public.ds_plan_limits where plan_key = v_plan;
  if not found then select * into l from public.ds_plan_limits where plan_key = 'free'; end if;
  if not found then
    return jsonb_build_object('plan', v_plan, 'max_datasets_per_project', 1, 'max_rows', 1000, 'max_columns', 50, 'max_upload_bytes', 1048576,
      'max_project_storage_bytes', 5242880, 'max_account_storage_bytes', 5242880, 'can_combine', false, 'max_versions_per_dataset', 5,
      'max_analyses_per_day', 20, 'method_tier', 'basic', 'exports', jsonb_build_array('csv'));
  end if;
  return jsonb_build_object('plan', v_plan, 'max_datasets_per_project', l.max_datasets_per_project, 'max_rows', l.max_rows, 'max_columns', l.max_columns,
    'max_upload_bytes', l.max_upload_bytes, 'max_project_storage_bytes', l.max_project_storage_bytes, 'max_account_storage_bytes', l.max_account_storage_bytes,
    'can_combine', l.can_combine, 'max_versions_per_dataset', l.max_versions_per_dataset,
    'max_analyses_per_day', l.max_analyses_per_day, 'method_tier', l.method_tier, 'exports', to_jsonb(l.exports));
end $$;

-- Bytes stored by the account that governs this project, and by the project itself.
create or replace function public.ds_storage_usage(p_study uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare s public.studies%rowtype; v_plan text; v_scope text; v_account bigint; v_project bigint;
begin
  select * into s from public.studies where id = p_study;
  if not found then return null; end if;
  v_plan := coalesce(public.collab_project_plan(p_study), 'free');
  v_project := public.ds_project_bytes(p_study);
  if v_plan = 'team' and s.team_id is not null then
    v_scope := 'team';
    select coalesce(sum(v.bytes), 0) into v_account
      from public.ds_versions v join public.ds_datasets d on d.id = v.dataset_id join public.studies x on x.id = v.study_id
     where x.team_id = s.team_id and d.deleted_at is null;
  else
    v_scope := 'personal';
    select coalesce(sum(v.bytes), 0) into v_account
      from public.ds_versions v join public.ds_datasets d on d.id = v.dataset_id join public.studies x on x.id = v.study_id
     where x.owner_id = s.owner_id and d.deleted_at is null and (x.team_id is null or public.collab_project_plan(x.id) <> 'team');
  end if;
  return jsonb_build_object('scope', v_scope, 'plan', v_plan, 'project_bytes', v_project, 'account_bytes', v_account);
end $$;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('ds_project_limits', 'ds_storage_usage')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
