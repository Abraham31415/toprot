-- Speed: the dashboard counts responses for all open forms in one query instead of one query per form.
--   dc_form_response_counts  responses that are not voided, per form. It runs with the caller's own rights, so row level
--                            security decides what is counted exactly as before.
-- Safe to run more than once. Needs 20270118090000_data_collection_forms.sql.

create or replace function public.dc_form_response_counts(p_forms uuid[])
returns table (form_id uuid, responses bigint)
language sql stable security invoker set search_path = public, pg_temp
as $$
  select r.form_id, count(*)::bigint
    from public.dc_responses r
   where r.form_id = any ((coalesce(p_forms, '{}'::uuid[]))[1:50]) and r.status <> 'void'
   group by r.form_id
$$;
revoke all on function public.dc_form_response_counts(uuid[]) from public, anon;
grant execute on function public.dc_form_response_counts(uuid[]) to authenticated, service_role;
