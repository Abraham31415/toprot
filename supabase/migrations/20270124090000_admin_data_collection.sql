-- Admin dashboard for data collection and Data Studio (reorganisation plan, PR 26). Counts only: no questionnaire, answer or dataset
-- content is ever shown. Exports are recorded as product events ('export', with the area and format only).
-- Additive and safe to run twice.

alter table public.product_events drop constraint if exists product_events_event_check;
alter table public.product_events add constraint product_events_event_check
  check (event in ('page_view', 'calculator_completed', 'literature_search', 'signup_attribution', 'export'));

create or replace function public.admin_data_collection(p_actor uuid, p_from timestamptz, p_to timestamptz, p_tz text default 'UTC')
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return jsonb_build_object(
    'tz', p_tz, 'from', p_from, 'to', p_to,
    'counts', jsonb_build_object(
      'questionnaires_saved', (select count(*) from public.study_questionnaire_versions where created_at >= p_from and created_at < p_to),
      'forms_published', (select count(*) from public.dc_forms where created_at >= p_from and created_at < p_to),
      'forms_open_now', (select count(*) from public.dc_forms where status = 'open'),
      'public_links_on_now', (select count(*) from public.dc_forms where status = 'open' and public_on),
      'responses', (select count(*) from public.dc_responses where created_at >= p_from and created_at < p_to),
      'responses_by_source', coalesce((select jsonb_object_agg(source, n) from (select source, count(*) as n from public.dc_responses where created_at >= p_from and created_at < p_to group by 1) x), '{}'::jsonb),
      'responses_changed', (select count(*) from public.dc_response_audit where at >= p_from and at < p_to),
      'collection_projects', (select count(*) from public.studies where kind = 'collection' and created_at >= p_from and created_at < p_to),
      'datasets_created', (select count(*) from public.ds_datasets where created_at >= p_from and created_at < p_to),
      'datasets_by_source', coalesce((select jsonb_object_agg(coalesce(source_format, 'unknown'), n) from (select source_format, count(*) as n from public.ds_datasets where created_at >= p_from and created_at < p_to group by 1) x), '{}'::jsonb),
      'analyses_run', (select count(*) from public.ds_analyses where created_at >= p_from and created_at < p_to and status = 'completed'),
      'exports', (select count(*) from public.product_events where event = 'export' and created_at >= p_from and created_at < p_to),
      'exports_by_format', coalesce((select jsonb_object_agg(k, n) from (select coalesce(props ->> 'area', '?') || ' ' || coalesce(props ->> 'format', '?') as k, count(*) as n from public.product_events where event = 'export' and created_at >= p_from and created_at < p_to group by 1) x), '{}'::jsonb)),
    'top_methods', coalesce((select jsonb_agg(r) from (select method, count(*) as runs from public.ds_analyses where created_at >= p_from and created_at < p_to and status = 'completed' group by 1 order by 2 desc limit 10) r), '[]'::jsonb),
    'series', coalesce((select jsonb_agg(r order by r.day) from (
        select d.day,
          (select count(*) from public.dc_responses x where (x.created_at at time zone p_tz)::date = d.day) as responses,
          (select count(*) from public.ds_datasets x where (x.created_at at time zone p_tz)::date = d.day) as datasets,
          (select count(*) from public.ds_analyses x where (x.created_at at time zone p_tz)::date = d.day and x.status = 'completed') as analyses
          from generate_series((p_from at time zone p_tz)::date, ((p_to - interval '1 second') at time zone p_tz)::date, interval '1 day') as d(day)) r), '[]'::jsonb));
end $$;
revoke execute on function public.admin_data_collection(uuid, timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function public.admin_data_collection(uuid, timestamptz, timestamptz, text) to service_role;
