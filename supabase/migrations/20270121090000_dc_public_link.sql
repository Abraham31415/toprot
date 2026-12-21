-- Public links for self-completed surveys (reorganisation plan, PR 22).
-- A form's owner or editor can turn on a public link: anyone with it can answer the questionnaire without an account, after a consent
-- screen. The link is a long random token. Limits: the plan's responses a month, an optional cap on the form's responses and an
-- optional closing date. The app reaches these functions only from the server, with the service role, and passes a one-way hash of
-- the respondent's network address so answers from one place can be slowed down (20 an hour per form) without storing the address.
--   dc_forms.public_token / public_on / consent_text / max_responses / closes_on
--   dc_responses.consented   true for public responses, given on the consent screen
--   dc_public_hits           recent public submissions per address hash, kept for a day, for the rate limit
-- Additive and safe to run twice. Needs 20270120090000.

alter table public.dc_forms add column if not exists public_token text;
alter table public.dc_forms add column if not exists public_on boolean not null default false;
alter table public.dc_forms add column if not exists consent_text text check (consent_text is null or char_length(consent_text) <= 4000);
alter table public.dc_forms add column if not exists max_responses int check (max_responses is null or max_responses between 1 and 1000000);
alter table public.dc_forms add column if not exists closes_on date;
create unique index if not exists dc_forms_public_token_idx on public.dc_forms (public_token) where public_token is not null;

alter table public.dc_responses add column if not exists consented boolean;

create table if not exists public.dc_public_hits (
  id bigint generated always as identity primary key,
  form_id uuid not null references public.dc_forms (id) on delete cascade,
  address_hash text not null check (char_length(address_hash) between 16 and 128),
  at timestamptz not null default now()
);
create index if not exists dc_public_hits_idx on public.dc_public_hits (form_id, address_hash, at);
alter table public.dc_public_hits enable row level security;
revoke all on public.dc_public_hits from anon, authenticated;

-- Turns the public link on or off and sets its consent text, cap and closing date. The token is made once and kept, so a link shared
-- earlier works again when it is turned back on.
create or replace function public.dc_set_public_link(p_form uuid, p_on boolean, p_consent text, p_max int, p_closes date)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare f public.dc_forms; v_consent text := nullif(btrim(coalesce(p_consent, '')), '');
begin
  select * into f from public.dc_forms where id = p_form for update;
  if not found then raise exception 'form_not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.can_write_study(f.study_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_on and v_consent is null then raise exception 'consent_required' using errcode = '22023'; end if;
  if v_consent is not null and char_length(v_consent) > 4000 then raise exception 'consent_too_long' using errcode = '22023'; end if;
  if p_max is not null and (p_max < 1 or p_max > 1000000) then raise exception 'bad_cap' using errcode = '22023'; end if;
  update public.dc_forms
     set public_on = coalesce(p_on, false), consent_text = v_consent, max_responses = p_max, closes_on = p_closes, updated_at = now(),
         public_token = coalesce(public_token, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
   where id = f.id returning * into f;
  return jsonb_build_object('token', f.public_token, 'on', f.public_on);
end $$;
revoke execute on function public.dc_set_public_link(uuid, boolean, text, int, date) from public, anon;
grant execute on function public.dc_set_public_link(uuid, boolean, text, int, date) to authenticated;

-- Why a public form takes no answers now, or null when it does.
create or replace function public.dc_public_closed_reason(f public.dc_forms)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when not f.public_on or f.status <> 'open' then 'closed'
    when f.closes_on is not null and current_date > f.closes_on then 'closed'
    when f.max_responses is not null and (select count(*) from public.dc_responses r where r.form_id = f.id and r.status <> 'void') >= f.max_responses then 'full'
    else null end
$$;
revoke execute on function public.dc_public_closed_reason(public.dc_forms) from public, anon, authenticated;

-- What the public page shows, by token. Server only.
create or replace function public.dc_public_form(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare f public.dc_forms; v record;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into f from public.dc_forms where public_token = p_token;
  if not found or not f.public_on then return null; end if;
  select definition, version_number into v from public.study_questionnaire_versions where id = f.questionnaire_version_id;
  return jsonb_build_object('title', f.title, 'consent', f.consent_text, 'definition', v.definition, 'closed', public.dc_public_closed_reason(f));
end $$;
revoke execute on function public.dc_public_form(text) from public, anon, authenticated;
grant execute on function public.dc_public_form(text) to service_role;

-- Saves one public response. Server only; the answers were checked against the questionnaire first.
create or replace function public.dc_public_submit(p_token text, p_answers jsonb, p_address_hash text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare f public.dc_forms; u jsonb; v_n int; v_reason text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'form_not_found' using errcode = 'P0002'; end if;
  select * into f from public.dc_forms where public_token = p_token;
  if not found or not f.public_on then raise exception 'form_not_found' using errcode = 'P0002'; end if;
  if not public.dc_record_ok(p_answers) then raise exception 'bad_record' using errcode = '22023'; end if;
  if p_address_hash is null or char_length(p_address_hash) not between 16 and 128 then raise exception 'bad_request' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('dc_responses:' || coalesce((select min(x::text) from public.dc_pool(f.study_id) x), ''), 0));
  v_reason := public.dc_public_closed_reason(f);
  if v_reason is not null then raise exception 'form_%', v_reason using errcode = 'P0001'; end if;
  delete from public.dc_public_hits where at < now() - interval '1 day';
  if (select count(*) from public.dc_public_hits where form_id = f.id and address_hash = p_address_hash and at > now() - interval '1 hour') >= 20 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  u := public.dc_usage(f.study_id);
  if (u ->> 'responses_this_month')::int >= (u ->> 'max_responses_per_month')::int then raise exception 'response_limit' using errcode = 'P0001'; end if;
  select coalesce(max(record_number), 0) + 1 into v_n from public.dc_responses where form_id = f.id;
  insert into public.dc_responses (form_id, study_id, questionnaire_version_id, record_number, answers, status, source, entered_by, consented)
  values (f.id, f.study_id, f.questionnaire_version_id, v_n, p_answers, 'complete', 'public', null, true);
  insert into public.dc_public_hits (form_id, address_hash) values (f.id, p_address_hash);
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.dc_public_submit(text, jsonb, text) from public, anon, authenticated;
grant execute on function public.dc_public_submit(text, jsonb, text) to service_role;
