-- One storage total per plan, now with data collection responses in it.
--   Each plan has one storage total: Free 250 MB, Pro 5 GB, Advanced 20 GB, Team 50 GB shared by the team (ds_plan_limits.
--   max_account_storage_bytes). Data Studio datasets and project documents already counted toward it; responses collected on forms now
--   count too, by the size of their stored answers. A response that would go past the total is refused with storage_full (team entry,
--   public links and edits alike); a smaller edit is always allowed. Nothing already stored is removed.
--   ds_storage_usage      account_bytes is now datasets + documents + responses, with each part reported separately. The per-project
--                         cap (project_bytes) is still datasets only, as before.
--   dc_responses.bytes    the size of a response's answers, kept by the database.
--   dc_usage              adds storage_used; max_storage_bytes is now the shared total, so the Questionnaires tab shows one meter.
--   dc_plan_limits.max_storage_bytes is no longer read; the column stays so nothing that reads the row breaks.
-- Additive and safe to run more than once. Needs 20270201090000_project_documents.sql and 20270118090000_data_collection_forms.sql.

alter table public.dc_responses add column if not exists bytes int generated always as (octet_length(answers::text)) stored;
comment on column public.dc_plan_limits.max_storage_bytes is 'Not used since 20270221090000: responses count toward the shared storage total in ds_plan_limits.max_account_storage_bytes.';

-- Bytes stored by the account that governs this project (datasets, documents and responses), and by the project's datasets.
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

-- Documents check the same shared total (it already includes them).
create or replace function public.project_docs_account_bytes(p_study uuid) returns bigint language sql stable security definer set search_path = public, pg_temp
as $$ select coalesce((public.ds_storage_usage(p_study) ->> 'account_bytes')::bigint, 0) $$;

-- A new or larger response must fit in the shared total.
create or replace function public.dc_responses_storage_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_new bigint := octet_length(new.answers::text); v_old bigint := 0; v_limit bigint; v_used bigint;
begin
  if tg_op = 'UPDATE' then v_old := octet_length(old.answers::text); end if;
  if v_new <= v_old then return new; end if;
  v_limit := coalesce((public.ds_project_limits(new.study_id) ->> 'max_account_storage_bytes')::bigint, 262144000);
  v_used := coalesce((public.ds_storage_usage(new.study_id) ->> 'account_bytes')::bigint, 0);
  if v_used + (v_new - v_old) > v_limit then raise exception 'storage_full' using errcode = 'P0001'; end if;
  return new;
end $$;
revoke execute on function public.dc_responses_storage_guard() from public, anon, authenticated;
drop trigger if exists dc_responses_storage_guard on public.dc_responses;
create trigger dc_responses_storage_guard before insert or update of answers on public.dc_responses
  for each row execute function public.dc_responses_storage_guard();

-- Limits and use for a project's allowance, now with the shared storage total and what it holds.
create or replace function public.dc_usage(p_study uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_plan text; l public.dc_plan_limits; v_open int; v_month int; v_storage jsonb;
begin
  if auth.uid() is not null and not public.can_read_study(p_study) then raise exception 'not_member' using errcode = '42501'; end if;
  v_plan := coalesce(public.collab_project_plan(p_study), 'free');
  select * into l from public.dc_plan_limits where plan_key = v_plan;
  if not found then select * into l from public.dc_plan_limits where plan_key = 'free'; end if;
  if not found then l := row('free', 1, 100, 262144000, false, false, now())::public.dc_plan_limits; end if;
  select count(*) into v_open from public.dc_forms where status = 'open' and study_id in (select public.dc_pool(p_study));
  select count(*) into v_month from public.dc_responses where study_id in (select public.dc_pool(p_study)) and created_at >= date_trunc('month', now());
  v_storage := public.ds_storage_usage(p_study);
  return jsonb_build_object('plan', v_plan, 'max_open_forms', l.max_open_forms, 'open_forms', v_open,
    'max_responses_per_month', l.max_responses_per_month, 'responses_this_month', v_month,
    'max_storage_bytes', coalesce((public.ds_project_limits(p_study) ->> 'max_account_storage_bytes')::bigint, 262144000),
    'storage_used', coalesce((v_storage ->> 'account_bytes')::bigint, 0), 'storage_scope', coalesce(v_storage ->> 'scope', 'personal'),
    'team_tools', l.team_tools, 'live_datasets', l.live_datasets);
end $$;
revoke execute on function public.dc_usage(uuid) from public, anon;
grant execute on function public.dc_usage(uuid) to authenticated, service_role;
