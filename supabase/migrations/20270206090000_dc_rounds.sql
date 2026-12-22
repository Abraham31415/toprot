-- Data collection rounds (Data Studio follow-up, live form datasets).
-- A form can carry a round label (for example Baseline or 6-month follow-up), so its dataset can be merged with another round's
-- by a participant ID, with that round's variables named after it. Safe to run more than once.

alter table public.dc_forms add column if not exists round_label text
  check (round_label is null or char_length(btrim(round_label)) between 1 and 60);

-- Sets or clears a form's round label. Owners and editors only.
create or replace function public.dc_set_form_round(p_form uuid, p_label text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare f public.dc_forms; v text := nullif(btrim(coalesce(p_label, '')), '');
begin
  if v is not null and char_length(v) > 60 then raise exception 'bad_round' using errcode = '22023'; end if;
  select * into f from public.dc_forms where id = p_form for update;
  if not found then raise exception 'form_not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.can_write_study(f.study_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.dc_forms set round_label = v, updated_at = now() where id = f.id;
  return jsonb_build_object('id', f.id, 'round_label', v);
end $$;
revoke execute on function public.dc_set_form_round(uuid, text) from public, anon;
grant execute on function public.dc_set_form_round(uuid, text) to authenticated;
