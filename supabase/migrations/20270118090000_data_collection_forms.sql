-- Data collection: published forms and their responses (reorganisation plan, PR 19).
--   dc_plan_limits   limits per plan, edited with SQL (and later on the admin Plan limits page):
--                      plan       open forms   responses a month   storage (shared with Data Studio)   team tools   live datasets
--                      free           1               100                  250 MB                        no           no
--                      pro            5             1,000                    5 GB                        no           yes
--                      advanced      20            10,000                   20 GB                        yes          yes
--                      team     unlimited          50,000                   20 GB                        yes          yes
--   dc_forms         a questionnaire published for data entry: one form per questionnaire, pointing at the saved (immutable) version it
--                    collects with. Open forms take responses; closed ones keep theirs. Publishing a newer version moves the form to it;
--                    each response keeps the version it was entered on.
--   dc_responses     one row per response (record), its answers keyed by the questionnaire's variable names. Entry and editing arrive
--                    in later PRs; the table is made here so the limits can count it.
-- Limits are counted for the people who share an allowance: a team project's team, or the project owner's own projects. Lowering a
-- limit never closes or deletes anything; it only stops new forms opening and new responses arriving. Additive and safe to run twice.

create table if not exists public.dc_plan_limits (
  plan_key text primary key references public.plans (plan_key) on update cascade on delete cascade,
  max_open_forms int check (max_open_forms is null or max_open_forms >= 0),          -- null: no limit
  max_responses_per_month int not null check (max_responses_per_month >= 0),
  max_storage_bytes bigint not null check (max_storage_bytes > 0),
  team_tools boolean not null default false,       -- several collectors, assignment, cross-checking
  live_datasets boolean not null default false,    -- responses kept up to date in Data Studio, merging rounds
  updated_at timestamptz not null default now()
);
comment on table public.dc_plan_limits is 'Data collection limits per plan. Edit with SQL; the application reads them on every request.';
alter table public.dc_plan_limits enable row level security;
drop policy if exists dc_plan_limits_read on public.dc_plan_limits;
create policy dc_plan_limits_read on public.dc_plan_limits for select using (true);
revoke insert, update, delete on public.dc_plan_limits from anon, authenticated;

insert into public.dc_plan_limits (plan_key, max_open_forms, max_responses_per_month, max_storage_bytes, team_tools, live_datasets)
select v.* from (values
  ('free',     1,    100,   262144000::bigint,   false, false),
  ('pro',      5,    1000,  5368709120::bigint,  false, true),
  ('advanced', 20,   10000, 21474836480::bigint, true,  true),
  ('team',     null::int, 50000, 21474836480::bigint, true, true)
) as v(plan_key, a, b, c, d, e)
where exists (select 1 from public.plans p where p.plan_key = v.plan_key)
on conflict (plan_key) do nothing;

create table if not exists public.dc_forms (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies (id) on delete cascade,
  questionnaire_id uuid not null,
  questionnaire_version_id uuid not null references public.study_questionnaire_versions (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_at timestamptz,
  closed_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (study_id, questionnaire_id) references public.study_questionnaires (study_id, id) on delete cascade,
  unique (questionnaire_id)
);
create index if not exists dc_forms_study_idx on public.dc_forms (study_id, status);

create table if not exists public.dc_responses (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.dc_forms (id) on delete cascade,
  study_id uuid not null references public.studies (id) on delete cascade,
  questionnaire_version_id uuid references public.study_questionnaire_versions (id) on delete set null,
  record_number int not null check (record_number >= 1),
  answers jsonb not null default '{}' check (jsonb_typeof(answers) = 'object' and pg_column_size(answers) <= 200000),
  status text not null default 'complete' check (status in ('complete', 'incomplete', 'void')),
  source text not null default 'team' check (source in ('team', 'public')),
  entered_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (form_id, record_number)
);
create index if not exists dc_responses_form_idx on public.dc_responses (form_id, record_number);
create index if not exists dc_responses_study_month_idx on public.dc_responses (study_id, created_at);

alter table public.dc_forms enable row level security;
alter table public.dc_responses enable row level security;
-- Members read; every write goes through the functions below (and later ones), which check the role and the limits.
drop policy if exists dc_forms_read on public.dc_forms;
create policy dc_forms_read on public.dc_forms for select to authenticated using (public.can_read_study(study_id));
drop policy if exists dc_responses_read on public.dc_responses;
create policy dc_responses_read on public.dc_responses for select to authenticated using (public.can_read_study(study_id));
revoke all on public.dc_forms from anon;
revoke all on public.dc_responses from anon;
revoke insert, update, delete on public.dc_forms from authenticated;
revoke insert, update, delete on public.dc_responses from authenticated;
grant select on public.dc_forms, public.dc_responses to authenticated;

-- The projects that share p_study's allowance: its team's projects when the team plan applies, otherwise its owner's own projects.
create or replace function public.dc_pool(p_study uuid)
returns setof uuid language sql stable security definer set search_path = public, pg_temp as $$
  select s2.id from public.studies s
    join public.studies s2 on (case when public.collab_project_plan(s.id) = 'team' then s2.team_id = s.team_id
                                    else s2.owner_id = s.owner_id and (s2.team_id is null or public.collab_project_plan(s2.id) <> 'team') end)
   where s.id = p_study;
$$;
revoke execute on function public.dc_pool(uuid) from public, anon, authenticated;

-- Limits and use for a project's allowance. Missing rows fall back to the free row, then to built-in minimums, never to more.
create or replace function public.dc_usage(p_study uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_plan text; l public.dc_plan_limits; v_open int; v_month int;
begin
  if auth.uid() is not null and not public.can_read_study(p_study) then raise exception 'not_member' using errcode = '42501'; end if;
  v_plan := coalesce(public.collab_project_plan(p_study), 'free');
  select * into l from public.dc_plan_limits where plan_key = v_plan;
  if not found then select * into l from public.dc_plan_limits where plan_key = 'free'; end if;
  if not found then l := row('free', 1, 100, 262144000, false, false, now())::public.dc_plan_limits; end if;
  select count(*) into v_open from public.dc_forms where status = 'open' and study_id in (select public.dc_pool(p_study));
  select count(*) into v_month from public.dc_responses where study_id in (select public.dc_pool(p_study)) and created_at >= date_trunc('month', now());
  return jsonb_build_object('plan', v_plan, 'max_open_forms', l.max_open_forms, 'open_forms', v_open,
    'max_responses_per_month', l.max_responses_per_month, 'responses_this_month', v_month, 'max_storage_bytes', l.max_storage_bytes,
    'team_tools', l.team_tools, 'live_datasets', l.live_datasets);
end $$;
revoke execute on function public.dc_usage(uuid) from public, anon;
grant execute on function public.dc_usage(uuid) to authenticated, service_role;

-- Publishes a questionnaire's latest saved version as an open form, or moves an existing form to that version. Editors and owners.
create or replace function public.dc_publish_form(p_study uuid, p_questionnaire uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_version record; f public.dc_forms; u jsonb;
begin
  if auth.uid() is null or not public.can_write_study(p_study) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select v.id, v.title into v_version from public.study_questionnaire_versions v
   where v.study_id = p_study and v.questionnaire_id = p_questionnaire order by v.version_number desc limit 1;
  if not found then raise exception 'questionnaire_not_found' using errcode = 'P0002'; end if;
  -- One change at a time per allowance, so two publishes cannot both take the last open slot.
  perform pg_advisory_xact_lock(hashtextextended('dc_forms:' || coalesce((select min(x::text) from public.dc_pool(p_study) x), ''), 0));
  select * into f from public.dc_forms where questionnaire_id = p_questionnaire for update;
  if not found or f.status = 'closed' then
    u := public.dc_usage(p_study);
    if (u ->> 'max_open_forms') is not null and (u ->> 'open_forms')::int >= (u ->> 'max_open_forms')::int then
      raise exception 'open_form_limit' using errcode = 'P0001';
    end if;
  end if;
  if not found then
    insert into public.dc_forms (study_id, questionnaire_id, questionnaire_version_id, title, status, opened_at, created_by)
    values (p_study, p_questionnaire, v_version.id, v_version.title, 'open', now(), auth.uid()) returning * into f;
  else
    update public.dc_forms set questionnaire_version_id = v_version.id, title = v_version.title, status = 'open',
      opened_at = case when status = 'closed' then now() else opened_at end, closed_at = null, updated_at = now()
     where id = f.id returning * into f;
  end if;
  return jsonb_build_object('id', f.id, 'status', f.status);
end $$;
revoke execute on function public.dc_publish_form(uuid, uuid) from public, anon;
grant execute on function public.dc_publish_form(uuid, uuid) to authenticated;

-- Opens or closes a form. Reopening counts toward the open-form limit.
create or replace function public.dc_set_form_status(p_form uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare f public.dc_forms; u jsonb;
begin
  if p_status not in ('open', 'closed') then raise exception 'bad_status' using errcode = '22023'; end if;
  select * into f from public.dc_forms where id = p_form for update;
  if not found then raise exception 'form_not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.can_write_study(f.study_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if f.status = p_status then return jsonb_build_object('id', f.id, 'status', f.status); end if;
  if p_status = 'open' then
    perform pg_advisory_xact_lock(hashtextextended('dc_forms:' || coalesce((select min(x::text) from public.dc_pool(f.study_id) x), ''), 0));
    u := public.dc_usage(f.study_id);
    if (u ->> 'max_open_forms') is not null and (u ->> 'open_forms')::int >= (u ->> 'max_open_forms')::int then
      raise exception 'open_form_limit' using errcode = 'P0001';
    end if;
  end if;
  update public.dc_forms set status = p_status, updated_at = now(),
    opened_at = case when p_status = 'open' then now() else opened_at end,
    closed_at = case when p_status = 'closed' then now() else null end
   where id = f.id;
  return jsonb_build_object('id', f.id, 'status', p_status);
end $$;
revoke execute on function public.dc_set_form_status(uuid, text) from public, anon;
grant execute on function public.dc_set_form_status(uuid, text) to authenticated;
