-- Lead engine, stage 1: prospect records, their sources and legal basis, verified and unverified facts, scoring, a suppression list
-- and per-country outreach rules. Nothing here sends email or calls an AI model.
--
-- Where contacts come from: only lists an administrator imports (CSV of lawfully obtained professional contacts, an authorized
-- provider's export, a sign-up form) or, from stage 2, official APIs. Every lead records its source, the legal basis for contacting
-- it, and the evidence for that basis. Nothing is collected from websites.
--
-- Facts about a lead have one of three kinds:
--   * verified : a fact with a link to the public page or record that shows it.
--   * reported : a fact that came with an imported list but without a link. Counts for less in the score.
--   * inferred : an assumption made by software (from stage 3, Claude). Never counted in the score and never stated as fact in email.
--
-- Scores (0 to 100) are computed by the server from these records with fixed rules (lib/leads/score.ts) and stored with their
-- breakdown. Whether a lead may be contacted is decided here, live, by lead_block_reason(): a lead is eligible only when it is
-- active, not suppressed, not already a ToProt user, its legal basis is allowed in its country, consent is recorded when consent is
-- the basis, the score is at least 40 and the address has been verified (verification arrives in stage 2, so nobody is eligible yet).
-- A country without a rule allows consent only.

insert into public.billing_settings (key, value_num, description) values
  ('lead_target', 2000, 'Target number of qualified prospects for the lead engine.'),
  ('lead_import_max_rows', 2000, 'Most rows one lead import may contain.'),
  ('lead_imports_per_hour', 20, 'Most lead imports one administrator may run per hour.'),
  ('lead_edits_per_hour', 300, 'Most lead edits, facts and suppressions one administrator may make per hour.')
on conflict (key) do nothing;

-- 1. Tables ---------------------------------------------------------------------------------------------------------------------

create table public.lead_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(name) between 1 and 120),
  kind text not null check (kind in ('csv', 'provider', 'api', 'form', 'referral', 'other')),
  description text not null default '' check (length(description) <= 2000),
  terms_note text not null default '' check (length(terms_note) <= 2000),
  default_basis text not null check (default_basis in ('consent', 'legitimate_interest', 'existing_relationship')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index lead_sources_created_by_idx on public.lead_sources (created_by);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email) and email ~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$' and length(email) <= 254),
  full_name text check (length(full_name) <= 200),
  institution text check (length(institution) <= 300),
  country text check (country ~ '^[A-Z]{2}$'),
  position text not null default 'other' check (position in ('masters_student', 'phd_candidate', 'early_career_researcher', 'research_assistant',
                                                             'lecturer_supervisor', 'biomedical_researcher', 'public_health_researcher', 'other')),
  discipline text check (length(discipline) <= 200),
  research_interests text check (length(research_interests) <= 2000),
  profile_url text check (profile_url ~ '^https?://' and length(profile_url) <= 1000),
  source_id uuid not null references public.lead_sources (id) on delete restrict,
  source_ref text check (length(source_ref) <= 1000),
  lawful_basis text not null check (lawful_basis in ('consent', 'legitimate_interest', 'existing_relationship')),
  basis_evidence text check (length(basis_evidence) <= 1000),
  consent_at timestamptz,
  verification_status text not null default 'unverified' check (verification_status in ('unverified', 'valid', 'invalid', 'risky', 'unknown')),
  verified_at timestamptz,
  score int not null default 0 check (score between 0 and 100),
  score_breakdown jsonb not null default '{}'::jsonb,
  status text not null default 'active' check (status in ('active', 'excluded')),
  exclude_reason text check (length(exclude_reason) <= 500),
  notes text check (length(notes) <= 2000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint leads_exclusion_reason check ((status = 'excluded') = (exclude_reason is not null))
);
create index leads_source_idx on public.leads (source_id);
create index leads_created_by_idx on public.leads (created_by);
create index leads_score_idx on public.leads (score desc);
create index leads_country_idx on public.leads (country);
create index leads_created_idx on public.leads (created_at desc);

create table public.lead_facts (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete cascade,
  kind text not null check (kind in ('verified', 'reported', 'inferred')),
  category text not null check (category in ('publication', 'project', 'interest', 'role', 'other')),
  text text not null check (length(text) between 1 and 500),
  source_url text check (source_url ~ '^https?://' and length(source_url) <= 1000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint lead_facts_verified_has_link check (kind <> 'verified' or source_url is not null)
);
create index lead_facts_lead_idx on public.lead_facts (lead_id);
create index lead_facts_created_by_idx on public.lead_facts (created_by);

-- Addresses that must never get outreach. Kept even when the lead is deleted, so a re-import cannot bring them back.
create table public.email_suppressions (
  email text primary key check (email = lower(email) and length(email) <= 254),
  reason text not null check (reason in ('unsubscribed', 'bounced', 'complained', 'requested', 'manual')),
  note text check (length(note) <= 500),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index email_suppressions_created_by_idx on public.email_suppressions (created_by);

-- Which legal bases an administrator has decided allow outreach in a country. No row: consent only.
create table public.lead_country_rules (
  country text primary key check (country ~ '^[A-Z]{2}$'),
  allowed_bases text[] not null check (cardinality(allowed_bases) >= 1 and allowed_bases <@ array['consent', 'legitimate_interest', 'existing_relationship']),
  note text not null default '' check (length(note) <= 1000),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index lead_country_rules_updated_by_idx on public.lead_country_rules (updated_by);

alter table public.lead_sources enable row level security;
alter table public.leads enable row level security;
alter table public.lead_facts enable row level security;
alter table public.email_suppressions enable row level security;
alter table public.lead_country_rules enable row level security;
revoke all on table public.lead_sources, public.leads, public.lead_facts, public.email_suppressions, public.lead_country_rules from public, anon, authenticated;

-- 2. Helpers --------------------------------------------------------------------------------------------------------------------

create or replace function public.lead_priority(p_score int) returns text language sql immutable
as $$ select case when p_score >= 80 then 'high' when p_score >= 60 then 'medium' when p_score >= 40 then 'low' else 'exclude' end $$;

create or replace function public.lead_basis_allowed(p_country text, p_basis text) returns boolean language sql stable security definer set search_path = public, pg_temp
as $$ select coalesce((select p_basis = any(r.allowed_bases) from public.lead_country_rules r where r.country = p_country), p_basis = 'consent') $$;

-- Why a lead may not be contacted, or null when it may. The first reason that applies, in this order.
create or replace function public.lead_block_reason(l public.leads) returns text language sql stable security definer set search_path = public, pg_temp
as $$
  select case
    when l.status = 'excluded' then 'excluded'
    when exists (select 1 from public.email_suppressions s where s.email = l.email) then 'suppressed'
    when exists (select 1 from auth.users u where lower(u.email) = l.email) then 'already_user'
    when not public.lead_basis_allowed(l.country, l.lawful_basis) then 'basis_not_allowed'
    when l.lawful_basis = 'consent' and l.consent_at is null then 'consent_not_recorded'
    when l.score < 40 then 'score_too_low'
    when l.verification_status <> 'valid' then 'not_verified'
  end
$$;

create or replace function public.lead_row(l public.leads) returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('id', l.id, 'email', l.email, 'full_name', l.full_name, 'institution', l.institution, 'country', l.country,
    'position', l.position, 'discipline', l.discipline, 'score', l.score, 'priority', public.lead_priority(l.score), 'status', l.status,
    'verification_status', l.verification_status, 'lawful_basis', l.lawful_basis, 'source', (select s.name from public.lead_sources s where s.id = l.source_id),
    'created_at', l.created_at, 'block_reason', public.lead_block_reason(l))
$$;

create or replace function public.lead_valid_url(p text) returns text language sql immutable
as $$ select case when btrim(coalesce(p, '')) ~ '^https?://[^\s<>"]+$' and length(btrim(p)) <= 1000 then btrim(p) end $$;

-- 3. Sources --------------------------------------------------------------------------------------------------------------------

create or replace function public.admin_lead_sources(p_actor uuid) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return coalesce((select jsonb_agg(to_jsonb(r) order by r.name) from (
    select s.id, s.name, s.kind, s.description, s.terms_note, s.default_basis, s.created_at,
           (select count(*) from public.leads l where l.source_id = s.id) as leads
      from public.lead_sources s) r), '[]'::jsonb);
end $$;

create or replace function public.admin_lead_source_save(p_actor uuid, p_id uuid, p_name text, p_kind text, p_description text, p_terms_note text,
                                                         p_default_basis text, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_id uuid; v_name text := btrim(coalesce(p_name, ''));
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'leads.', public.billing_setting_num('lead_edits_per_hour')::int);
  if length(v_name) < 1 or length(v_name) > 120 then raise exception 'invalid_source_name' using errcode = '22023'; end if;
  if p_kind not in ('csv', 'provider', 'api', 'form', 'referral', 'other') then raise exception 'invalid_source_kind' using errcode = '22023'; end if;
  if p_default_basis not in ('consent', 'legitimate_interest', 'existing_relationship') then raise exception 'invalid_basis' using errcode = '22023'; end if;
  begin
    if p_id is null then
      insert into public.lead_sources (name, kind, description, terms_note, default_basis, created_by)
      values (v_name, p_kind, left(btrim(coalesce(p_description, '')), 2000), left(btrim(coalesce(p_terms_note, '')), 2000), p_default_basis, p_actor)
      returning id into v_id;
    else
      update public.lead_sources set name = v_name, kind = p_kind, description = left(btrim(coalesce(p_description, '')), 2000),
             terms_note = left(btrim(coalesce(p_terms_note, '')), 2000), default_basis = p_default_basis, updated_at = now()
       where id = p_id returning id into v_id;
      if v_id is null then raise exception 'unknown_source' using errcode = 'P0002'; end if;
    end if;
  exception when unique_violation then raise exception 'duplicate_source' using errcode = '23505';
  end;
  perform public.admin_audit_write(p_actor, case when p_id is null then 'leads.source_add' else 'leads.source_edit' end, 'lead_source', v_id::text, null,
                                   jsonb_build_object('name', v_name, 'kind', p_kind, 'default_basis', p_default_basis), p_ip);
  return jsonb_build_object('id', v_id);
end $$;

-- 4. Import -----------------------------------------------------------------------------------------------------------------------
-- p_rows: rows already checked and scored by the server. Each: email, full_name, institution, country, position, discipline,
-- research_interests, profile_url, source_ref, lawful_basis, basis_evidence, consent_at, score, score_breakdown, facts[]
-- (kind, category, text, source_url). Rows already present, suppressed, or belonging to a ToProt account are skipped and counted.

create or replace function public.admin_leads_import(p_actor uuid, p_source uuid, p_rows jsonb, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  r jsonb; f jsonb; v_email text; v_id uuid; v_basis text; v_country text; v_position text;
  v_inserted int := 0; v_duplicate int := 0; v_suppressed int := 0; v_users int := 0; v_invalid int := 0;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'leads.import', public.billing_setting_num('lead_imports_per_hour')::int);
  if not exists (select 1 from public.lead_sources where id = p_source) then raise exception 'unknown_source' using errcode = 'P0002'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'no_rows' using errcode = '22023'; end if;
  if jsonb_array_length(p_rows) > public.billing_setting_num('lead_import_max_rows') then raise exception 'too_many_rows' using errcode = '22023'; end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_email := lower(btrim(coalesce(r ->> 'email', '')));
    v_basis := r ->> 'lawful_basis';
    v_country := nullif(upper(btrim(coalesce(r ->> 'country', ''))), '');
    v_position := coalesce(nullif(r ->> 'position', ''), 'other');
    if v_email !~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$' or length(v_email) > 254
       or v_basis is null or v_basis not in ('consent', 'legitimate_interest', 'existing_relationship')
       or (v_country is not null and v_country !~ '^[A-Z]{2}$')
       or v_position not in ('masters_student', 'phd_candidate', 'early_career_researcher', 'research_assistant', 'lecturer_supervisor', 'biomedical_researcher', 'public_health_researcher', 'other')
       or coalesce((r ->> 'score')::int, -1) not between 0 and 100 then
      v_invalid := v_invalid + 1; continue;
    end if;
    if exists (select 1 from public.email_suppressions where email = v_email) then v_suppressed := v_suppressed + 1; continue; end if;
    if exists (select 1 from auth.users where lower(email) = v_email) then v_users := v_users + 1; continue; end if;

    insert into public.leads (email, full_name, institution, country, position, discipline, research_interests, profile_url, source_id, source_ref,
                              lawful_basis, basis_evidence, consent_at, score, score_breakdown, created_by)
    values (v_email, left(nullif(btrim(r ->> 'full_name'), ''), 200), left(nullif(btrim(r ->> 'institution'), ''), 300), v_country, v_position,
            left(nullif(btrim(r ->> 'discipline'), ''), 200), left(nullif(btrim(r ->> 'research_interests'), ''), 2000), public.lead_valid_url(r ->> 'profile_url'),
            p_source, left(nullif(btrim(r ->> 'source_ref'), ''), 1000), v_basis, left(nullif(btrim(r ->> 'basis_evidence'), ''), 1000),
            (r ->> 'consent_at')::timestamptz, (r ->> 'score')::int, coalesce(r -> 'score_breakdown', '{}'::jsonb), p_actor)
    on conflict (email) do nothing
    returning id into v_id;
    if v_id is null then v_duplicate := v_duplicate + 1; continue; end if;
    v_inserted := v_inserted + 1;

    for f in select * from jsonb_array_elements(coalesce(r -> 'facts', '[]'::jsonb)) loop
      -- Imports never carry inferred facts; a fact claimed as verified without a link is stored as reported.
      if f ->> 'kind' in ('verified', 'reported') and f ->> 'category' in ('publication', 'project', 'interest', 'role', 'other')
         and length(btrim(coalesce(f ->> 'text', ''))) between 1 and 500 then
        insert into public.lead_facts (lead_id, kind, category, text, source_url, created_by)
        values (v_id, case when f ->> 'kind' = 'verified' and public.lead_valid_url(f ->> 'source_url') is not null then 'verified' else 'reported' end,
                f ->> 'category', btrim(f ->> 'text'), public.lead_valid_url(f ->> 'source_url'), p_actor);
      end if;
    end loop;
    v_id := null;
  end loop;

  perform public.admin_audit_write(p_actor, 'leads.import', 'lead_source', p_source::text, null,
    jsonb_build_object('rows', jsonb_array_length(p_rows), 'inserted', v_inserted, 'duplicates', v_duplicate, 'suppressed', v_suppressed,
                       'existing_users', v_users, 'invalid', v_invalid), p_ip);
  return jsonb_build_object('inserted', v_inserted, 'duplicates', v_duplicate, 'suppressed', v_suppressed, 'existing_users', v_users, 'invalid', v_invalid);
end $$;

-- 5. Reading --------------------------------------------------------------------------------------------------------------------

-- p_view: all, qualified (scoring 60 or more and contactable once the address is verified: active, not suppressed, not a user, lawful
-- basis allowed and recorded), eligible (may be contacted now), blocked (active but not
-- contactable), excluded.
create or replace function public.admin_leads_page(p_actor uuid, p_search text default null, p_country text default null, p_position text default null,
                                                   p_discipline text default null, p_priority text default null, p_view text default 'all',
                                                   p_source uuid default null, p_limit int default 25, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_q text := nullif(btrim(coalesce(p_search, '')), ''); v_d text := nullif(btrim(coalesce(p_discipline, '')), '');
begin
  perform public.admin_assert(p_actor);
  return (with base as (
    select l, public.lead_block_reason(l) as br from public.leads l
     where (v_q is null or l.email ilike '%' || v_q || '%' or l.full_name ilike '%' || v_q || '%' or l.institution ilike '%' || v_q || '%')
       and (p_country is null or l.country = upper(p_country))
       and (p_position is null or l.position = p_position)
       and (v_d is null or l.discipline ilike '%' || v_d || '%')
       and (p_priority is null or public.lead_priority(l.score) = p_priority)
       and (p_source is null or l.source_id = p_source)
  ), v as (
    select * from base b where case coalesce(p_view, 'all')
      when 'qualified' then (b.l).score >= 60 and coalesce(b.br, 'not_verified') = 'not_verified'
      when 'eligible' then b.br is null
      when 'blocked' then (b.l).status = 'active' and b.br is not null
      when 'excluded' then (b.l).status = 'excluded'
      else true end
  )
  select jsonb_build_object('total', (select count(*) from v),
    'rows', coalesce((select jsonb_agg(public.lead_row(x.l) order by (x.l).score desc, (x.l).created_at desc) from (
       select * from v order by (v.l).score desc, (v.l).created_at desc
        limit greatest(least(coalesce(p_limit, 25), 500), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb)));
end $$;

create or replace function public.admin_lead(p_actor uuid, p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare l public.leads%rowtype;
begin
  perform public.admin_assert(p_actor);
  select * into l from public.leads where id = p_id;
  if not found then return null; end if;
  return jsonb_build_object(
    'lead', to_jsonb(l) || jsonb_build_object('priority', public.lead_priority(l.score), 'block_reason', public.lead_block_reason(l),
                                              'basis_allowed', public.lead_basis_allowed(l.country, l.lawful_basis),
                                              'created_by_email', (select email from auth.users where id = l.created_by)),
    'source', (select to_jsonb(s) - 'created_by' from public.lead_sources s where s.id = l.source_id),
    'facts', coalesce((select jsonb_agg(to_jsonb(f) - 'created_by' order by f.kind, f.created_at) from public.lead_facts f where f.lead_id = l.id), '[]'::jsonb),
    'suppression', (select to_jsonb(s) - 'created_by' from public.email_suppressions s where s.email = l.email));
end $$;

create or replace function public.admin_leads_overview(p_actor uuid) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return (with b as (select l, public.lead_block_reason(l) as br from public.leads l),
               q as (select * from b where (b.l).score >= 60 and coalesce(b.br, 'not_verified') = 'not_verified')
  select jsonb_build_object(
    'target', public.billing_setting_num('lead_target'),
    'total', (select count(*) from b),
    'qualified', (select count(*) from q),
    'high', (select count(*) from q where (q.l).score >= 80),
    'verified', (select count(*) from b where (b.l).verification_status = 'valid'),
    'eligible', (select count(*) from b where b.br is null),
    'excluded', (select count(*) from b where (b.l).status = 'excluded'),
    'suppressed_addresses', (select count(*) from public.email_suppressions),
    'blocked', coalesce((select jsonb_object_agg(br, n) from (select br, count(*) as n from b where br is not null and (b.l).status = 'active' group by br) x), '{}'::jsonb),
    'by_country', coalesce((select jsonb_agg(to_jsonb(x) order by x.qualified desc, x.total desc) from (
        select coalesce((b.l).country, '(none)') as key, count(*) as total,
               count(*) filter (where (b.l).score >= 60 and coalesce(b.br, 'not_verified') = 'not_verified') as qualified
          from b group by 1 order by 3 desc, 2 desc limit 15) x), '[]'::jsonb),
    'by_position', coalesce((select jsonb_agg(to_jsonb(x) order by x.qualified desc, x.total desc) from (
        select (b.l).position as key, count(*) as total,
               count(*) filter (where (b.l).score >= 60 and coalesce(b.br, 'not_verified') = 'not_verified') as qualified
          from b group by 1) x), '[]'::jsonb),
    'by_discipline', coalesce((select jsonb_agg(to_jsonb(x) order by x.qualified desc, x.total desc) from (
        select coalesce(lower((b.l).discipline), '(none)') as key, count(*) as total,
               count(*) filter (where (b.l).score >= 60 and coalesce(b.br, 'not_verified') = 'not_verified') as qualified
          from b group by 1 order by 3 desc, 2 desc limit 15) x), '[]'::jsonb),
    'by_source', coalesce((select jsonb_agg(to_jsonb(x) order by x.total desc) from (
        select s.name as key, count(b.*) as total from public.lead_sources s left join b on (b.l).source_id = s.id group by s.name) x), '[]'::jsonb)));
end $$;

-- 6. Changes --------------------------------------------------------------------------------------------------------------------

create or replace function public.admin_lead_update(p_actor uuid, p_id uuid, p_fields jsonb, p_score int, p_breakdown jsonb, p_ip text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_country text := nullif(upper(btrim(coalesce(p_fields ->> 'country', ''))), ''); v_position text := coalesce(nullif(p_fields ->> 'position', ''), 'other');
        v_basis text := p_fields ->> 'lawful_basis';
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'leads.', public.billing_setting_num('lead_edits_per_hour')::int);
  if v_country is not null and v_country !~ '^[A-Z]{2}$' then raise exception 'invalid_country' using errcode = '22023'; end if;
  if v_position not in ('masters_student', 'phd_candidate', 'early_career_researcher', 'research_assistant', 'lecturer_supervisor', 'biomedical_researcher', 'public_health_researcher', 'other') then
    raise exception 'invalid_position' using errcode = '22023'; end if;
  if v_basis not in ('consent', 'legitimate_interest', 'existing_relationship') then raise exception 'invalid_basis' using errcode = '22023'; end if;
  if p_score is null or p_score not between 0 and 100 then raise exception 'invalid_value' using errcode = '22023'; end if;
  update public.leads set
    full_name = left(nullif(btrim(p_fields ->> 'full_name'), ''), 200), institution = left(nullif(btrim(p_fields ->> 'institution'), ''), 300),
    country = v_country, position = v_position, discipline = left(nullif(btrim(p_fields ->> 'discipline'), ''), 200),
    research_interests = left(nullif(btrim(p_fields ->> 'research_interests'), ''), 2000), profile_url = public.lead_valid_url(p_fields ->> 'profile_url'),
    lawful_basis = v_basis, basis_evidence = left(nullif(btrim(p_fields ->> 'basis_evidence'), ''), 1000),
    consent_at = (nullif(p_fields ->> 'consent_at', ''))::timestamptz, notes = left(nullif(btrim(p_fields ->> 'notes'), ''), 2000),
    score = p_score, score_breakdown = coalesce(p_breakdown, '{}'::jsonb), updated_at = now()
  where id = p_id;
  if not found then raise exception 'unknown_lead' using errcode = 'P0002'; end if;
  perform public.admin_audit_write(p_actor, 'leads.edit', 'lead', p_id::text, null, jsonb_build_object('fields', (select jsonb_agg(k) from jsonb_object_keys(p_fields) k), 'score', p_score), p_ip);
end $$;

create or replace function public.admin_lead_rescore(p_actor uuid, p_id uuid, p_score int, p_breakdown jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor, true);
  if p_score is null or p_score not between 0 and 100 then raise exception 'invalid_value' using errcode = '22023'; end if;
  update public.leads set score = p_score, score_breakdown = coalesce(p_breakdown, '{}'::jsonb), updated_at = now() where id = p_id;
  if not found then raise exception 'unknown_lead' using errcode = 'P0002'; end if;
end $$;

create or replace function public.admin_lead_fact_add(p_actor uuid, p_lead uuid, p_kind text, p_category text, p_text text, p_source_url text, p_ip text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_id uuid; v_url text := public.lead_valid_url(p_source_url);
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'leads.', public.billing_setting_num('lead_edits_per_hour')::int);
  -- Administrators record what they can check. Inferred facts come only from the software (stage 3), never from this form.
  if p_kind not in ('verified', 'reported') then raise exception 'invalid_fact_kind' using errcode = '22023'; end if;
  if p_kind = 'verified' and v_url is null then raise exception 'verified_needs_link' using errcode = '22023'; end if;
  if p_category not in ('publication', 'project', 'interest', 'role', 'other') then raise exception 'invalid_fact_kind' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_text, ''))) not between 1 and 500 then raise exception 'invalid_fact_text' using errcode = '22023'; end if;
  if not exists (select 1 from public.leads where id = p_lead) then raise exception 'unknown_lead' using errcode = 'P0002'; end if;
  insert into public.lead_facts (lead_id, kind, category, text, source_url, created_by) values (p_lead, p_kind, p_category, btrim(p_text), v_url, p_actor) returning id into v_id;
  perform public.admin_audit_write(p_actor, 'leads.fact_add', 'lead', p_lead::text, null, jsonb_build_object('fact', v_id, 'kind', p_kind, 'category', p_category), p_ip);
  return v_id;
end $$;

create or replace function public.admin_lead_fact_delete(p_actor uuid, p_fact uuid, p_ip text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_lead uuid;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'leads.', public.billing_setting_num('lead_edits_per_hour')::int);
  delete from public.lead_facts where id = p_fact returning lead_id into v_lead;
  if v_lead is null then raise exception 'unknown_fact' using errcode = 'P0002'; end if;
  perform public.admin_audit_write(p_actor, 'leads.fact_delete', 'lead', v_lead::text, null, jsonb_build_object('fact', p_fact), p_ip);
  return v_lead;
end $$;

create or replace function public.admin_lead_set_status(p_actor uuid, p_id uuid, p_status text, p_reason text, p_ip text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'leads.', public.billing_setting_num('lead_edits_per_hour')::int);
  if p_status not in ('active', 'excluded') then raise exception 'invalid_value' using errcode = '22023'; end if;
  if p_status = 'excluded' and length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'exclude_reason_required' using errcode = '22023'; end if;
  update public.leads set status = p_status, exclude_reason = case when p_status = 'excluded' then left(btrim(p_reason), 500) end, updated_at = now() where id = p_id;
  if not found then raise exception 'unknown_lead' using errcode = 'P0002'; end if;
  perform public.admin_audit_write(p_actor, 'leads.' || case when p_status = 'excluded' then 'exclude' else 'include' end, 'lead', p_id::text,
                                   case when p_status = 'excluded' then left(btrim(p_reason), 500) end, '{}'::jsonb, p_ip);
end $$;

-- Adds an address to the suppression list. There is no way to remove one from the console: an address that bounced, complained
-- or asked to be left alone stays suppressed.
create or replace function public.admin_suppress(p_actor uuid, p_email text, p_reason text, p_note text, p_ip text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_email text := lower(btrim(coalesce(p_email, '')));
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'leads.', public.billing_setting_num('lead_edits_per_hour')::int);
  if v_email !~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$' or length(v_email) > 254 then raise exception 'invalid_recipient' using errcode = '22023'; end if;
  if p_reason not in ('requested', 'manual') then raise exception 'invalid_value' using errcode = '22023'; end if;
  insert into public.email_suppressions (email, reason, note, created_by) values (v_email, p_reason, left(nullif(btrim(p_note), ''), 500), p_actor)
  on conflict (email) do nothing;
  perform public.admin_audit_write(p_actor, 'leads.suppress', 'email', md5(v_email), null, jsonb_build_object('reason', p_reason), p_ip);
end $$;

create or replace function public.admin_suppressions(p_actor uuid, p_search text default null, p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_q text := nullif(lower(btrim(coalesce(p_search, ''))), '');
begin
  perform public.admin_assert(p_actor);
  return jsonb_build_object(
    'total', (select count(*) from public.email_suppressions where v_q is null or email like '%' || v_q || '%'),
    'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from (
       select email, reason, note, created_at from public.email_suppressions where v_q is null or email like '%' || v_q || '%'
        order by created_at desc limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) r), '[]'::jsonb));
end $$;

create or replace function public.admin_lead_country_rules(p_actor uuid) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return coalesce((select jsonb_agg(jsonb_build_object('country', r.country, 'allowed_bases', to_jsonb(r.allowed_bases), 'note', r.note, 'updated_at', r.updated_at,
                                                       'leads', (select count(*) from public.leads l where l.country = r.country)) order by r.country)
                     from public.lead_country_rules r), '[]'::jsonb);
end $$;

-- An empty list of bases removes the rule, so the country goes back to consent only.
create or replace function public.admin_lead_country_rule_set(p_actor uuid, p_country text, p_bases jsonb, p_note text, p_ip text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_country text := upper(btrim(coalesce(p_country, ''))); v_old text[];
        v_bases text[] := case when jsonb_typeof(p_bases) = 'array' then array(select distinct x from jsonb_array_elements_text(p_bases) x order by x) else '{}' end;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'leads.', public.billing_setting_num('lead_edits_per_hour')::int);
  if v_country !~ '^[A-Z]{2}$' then raise exception 'invalid_country' using errcode = '22023'; end if;
  if not v_bases <@ array['consent', 'legitimate_interest', 'existing_relationship'] then raise exception 'invalid_basis' using errcode = '22023'; end if;
  select allowed_bases into v_old from public.lead_country_rules where country = v_country;
  if cardinality(v_bases) = 0 then
    delete from public.lead_country_rules where country = v_country;
  else
    insert into public.lead_country_rules (country, allowed_bases, note, updated_by) values (v_country, v_bases, left(btrim(coalesce(p_note, '')), 1000), p_actor)
    on conflict (country) do update set allowed_bases = excluded.allowed_bases, note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
  end if;
  perform public.admin_audit_write(p_actor, 'leads.country_rule', 'country', v_country, null, jsonb_build_object('old', to_jsonb(v_old), 'new', to_jsonb(v_bases)), p_ip);
end $$;

-- 7. Privileges -----------------------------------------------------------------------------------------------------------------
-- Nothing here is callable by the browser roles. Every function runs only with the server's service role key.

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public'
              and (p.proname like 'lead\_%' or p.proname like 'admin\_lead%' or p.proname like 'admin\_suppress%')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
