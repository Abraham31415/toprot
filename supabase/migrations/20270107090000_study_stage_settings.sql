-- Stage switches on the project overview page (reorganisation plan, PR 4): turn the optional protocol stage (review protocol,
-- analysis plan) or the REC reminder on or off. Owners and editors may; only the owner may update studies directly, so this goes
-- through a function. Needs 20270106090000_study_stages.sql. Safe to run twice.

create or replace function public.set_study_stage_settings(p_study uuid, p_settings jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_clean jsonb := '{}'::jsonb;
begin
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then raise exception 'invalid_settings' using errcode = '22023'; end if;
  if not public.can_write_study(p_study) then raise exception 'not_allowed' using errcode = '42501'; end if;
  -- Only the known switches, and only true or false, are kept.
  if jsonb_typeof(p_settings -> 'protocol') = 'boolean' then v_clean := v_clean || jsonb_build_object('protocol', p_settings -> 'protocol'); end if;
  if jsonb_typeof(p_settings -> 'recWarning') = 'boolean' then v_clean := v_clean || jsonb_build_object('recWarning', p_settings -> 'recWarning'); end if;
  update public.studies set stage_settings = stage_settings || v_clean where id = p_study and deleted_at is null;
  return (select stage_settings from public.studies where id = p_study);
end $$;

revoke all on function public.set_study_stage_settings(uuid, jsonb) from public, anon;
grant execute on function public.set_study_stage_settings(uuid, jsonb) to authenticated, service_role;
