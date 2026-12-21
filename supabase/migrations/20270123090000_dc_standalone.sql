-- Standalone data collection projects (reorganisation plan, PR 25).
--   studies.kind   'study' (a research project, as before) or 'collection': a light project for questionnaires and datasets that is not a
--                  research study, for example a clinic survey or a dataset someone wants to analyse. It has no protocol stages. Collection
--                  projects do not count toward the plan's number of research projects; an account may have up to 20.
--   dc_move_questionnaire  moves a questionnaire from a collection project into a research project, with its versions, its form, the
--                  form's responses and their history, and the form's Data Studio dataset with its versions, analyses and charts. From then
--                  on the research project's roles apply. Only the collection project's owner can move, into a project they can edit.
-- Additive and safe to run twice. Needs 20270122090000.

alter table public.studies add column if not exists kind text not null default 'study';
alter table public.studies drop constraint if exists studies_kind_check;
alter table public.studies add constraint studies_kind_check check (kind in ('study', 'collection'));

-- As in 20261230090000_project_trash.sql (team projects and projects in Trash do not count), plus: collection projects do not count, and
-- an account may have up to 20 of them.
create or replace function public.studies_enforce_plan_limit()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_max int; v_plan text;
begin
  if new.kind = 'collection' then
    if (select count(*) from public.studies where owner_id = new.owner_id and kind = 'collection' and deleted_at is null) >= 20 then
      raise exception 'collection_limit' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if new.team_id is not null then return new; end if;
  v_plan := public.billing_user_plan(new.owner_id);
  select max_projects into v_max from public.plans where plan_key = v_plan;
  if v_max is not null and (select count(*) from public.studies where owner_id = new.owner_id and team_id is null and deleted_at is null and kind = 'study') >= v_max then
    raise exception 'plan_project_limit' using errcode = 'P0001', detail = v_max::text, hint = v_plan;
  end if;
  return new;
end $$;

-- Dataset versions stay immutable, except that dc_move_questionnaire may move them to another project (their contents unchanged).
create or replace function public.ds_version_guard()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  -- Deleting an account clears its name from these columns (ON DELETE SET NULL). That is allowed; nothing else changes here.
  if tg_op = 'UPDATE' and public.only_clears_deleted_accounts(to_jsonb(old), to_jsonb(new), array['created_by']) then return new; end if;
  if tg_op = 'UPDATE' and coalesce(current_setting('toprot.ds_move', true), '') = 'on' and (to_jsonb(new) - 'study_id') = (to_jsonb(old) - 'study_id') then return new; end if;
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
end $$;

-- A questionnaire's versions and form follow it when it moves to another project.
alter table public.study_questionnaire_versions drop constraint if exists study_questionnaire_versions_study_id_questionnaire_id_fkey;
alter table public.study_questionnaire_versions add constraint study_questionnaire_versions_study_id_questionnaire_id_fkey
  foreign key (study_id, questionnaire_id) references public.study_questionnaires (study_id, id) on update cascade on delete cascade;
alter table public.dc_forms drop constraint if exists dc_forms_study_id_questionnaire_id_fkey;
alter table public.dc_forms add constraint dc_forms_study_id_questionnaire_id_fkey
  foreign key (study_id, questionnaire_id) references public.study_questionnaires (study_id, id) on update cascade on delete cascade;

create or replace function public.dc_move_questionnaire(p_questionnaire uuid, p_target uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_source uuid; v_kind text; v_target_kind text; v_datasets uuid[];
begin
  select q.study_id, s.kind into v_source, v_kind from public.study_questionnaires q join public.studies s on s.id = q.study_id where q.id = p_questionnaire for update of q;
  if not found then raise exception 'questionnaire_not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.is_study_owner(v_source) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_kind <> 'collection' then raise exception 'not_a_collection' using errcode = '22023'; end if;
  select kind into v_target_kind from public.studies where id = p_target;
  if not found or v_target_kind <> 'study' or p_target = v_source or not public.can_write_study(p_target) then raise exception 'bad_target' using errcode = '22023'; end if;

  select coalesce(array_agg(dataset_id) filter (where dataset_id is not null), '{}') into v_datasets from public.dc_forms where questionnaire_id = p_questionnaire;

  -- The versions and the form follow through their foreign keys (on update cascade); versions lose the old project's protocol link.
  update public.study_questionnaires set study_id = p_target, updated_at = now() where id = p_questionnaire;
  update public.study_questionnaire_versions set protocol_version_id = null where questionnaire_id = p_questionnaire;
  update public.dc_forms set updated_at = now() where questionnaire_id = p_questionnaire;
  update public.dc_responses set study_id = p_target where form_id in (select id from public.dc_forms where questionnaire_id = p_questionnaire);
  update public.dc_response_audit set study_id = p_target where response_id in (select r.id from public.dc_responses r join public.dc_forms f on f.id = r.form_id where f.questionnaire_id = p_questionnaire);

  if cardinality(v_datasets) > 0 then
    -- Links between a moved dataset and one that stays behind, and links to the old project's protocol, do not move.
    delete from public.ds_dataset_links l using public.ds_versions a, public.ds_versions b
     where a.id = l.source_version_id and b.id = l.target_version_id and ((a.dataset_id = any(v_datasets)) <> (b.dataset_id = any(v_datasets)));
    delete from public.ds_variable_mappings where dataset_id = any(v_datasets);
    update public.ds_datasets set study_id = p_target where id = any(v_datasets);
    perform set_config('toprot.ds_move', 'on', true);
    update public.ds_versions set study_id = p_target where dataset_id = any(v_datasets);
    perform set_config('toprot.ds_move', '', true);
    update public.ds_analyses set study_id = p_target where dataset_id = any(v_datasets);
    update public.ds_charts set study_id = p_target where dataset_id = any(v_datasets);
    update public.ds_dataset_links l set study_id = p_target from public.ds_versions v where v.id = l.source_version_id and v.dataset_id = any(v_datasets);
  end if;
  return jsonb_build_object('moved', true, 'datasets', cardinality(v_datasets));
end $$;
revoke execute on function public.dc_move_questionnaire(uuid, uuid) from public, anon;
grant execute on function public.dc_move_questionnaire(uuid, uuid) to authenticated;
