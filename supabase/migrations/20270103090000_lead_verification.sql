-- Lead engine, stage 2: checking addresses and confirming research activity from OpenAlex. Nothing here sends email.
--
-- Address checks, cheapest first:
--   1. Domain check (free): the server looks up the domain's mail servers. A domain that cannot receive mail makes the lead invalid.
--   2. Mailbox check (ZeroBounce, paid per address): only for leads that passed the domain check, score at least
--      lead_verify_min_score, and could lawfully be contacted (active, not suppressed, not a user, legal basis allowed and recorded).
--      Never more than lead_zerobounce_monthly_max in a calendar month, and an address is not checked again for
--      lead_verify_recheck_days.
-- OpenAlex (official, free API): the server finds the researcher's public author record and adds their recent works as verified
-- facts with links. A record is used automatically only when the lead's ORCID matches; otherwise an administrator confirms the match.
-- Scores are recomputed by the server after each change (lib/leads/score.ts) and passed in with the results.

insert into public.billing_settings (key, value_num, description) values
  ('lead_verify_min_score', 60, 'Lowest lead score that is sent to the paid mailbox check.'),
  ('lead_verify_batch', 100, 'Most addresses one mailbox check run sends to ZeroBounce.'),
  ('lead_verify_recheck_days', 180, 'Days before an address is checked again.'),
  ('lead_zerobounce_monthly_max', 2000, 'Most ZeroBounce mailbox checks in one calendar month (UTC).'),
  ('lead_checks_per_hour', 60, 'Most check runs and OpenAlex matches one administrator may make per hour.')
on conflict (key) do nothing;

alter table public.leads
  add column domain_ok boolean,
  add column domain_checked_at timestamptz,
  add column verification_provider text check (verification_provider in ('domain', 'zerobounce')),
  add column verification_detail text check (length(verification_detail) <= 200),
  add column openalex_id text check (openalex_id ~ '^A[0-9]{4,15}$'),
  add column openalex_works int check (openalex_works >= 0),
  add column openalex_checked_at timestamptz;
create index leads_zerobounce_month_idx on public.leads (verified_at) where verification_provider = 'zerobounce';

-- 1. What to check next -------------------------------------------------------------------------------------------------------

create or replace function public.lead_check_row(l public.leads) returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('id', l.id, 'email', l.email, 'full_name', l.full_name, 'institution', l.institution, 'country', l.country, 'position', l.position,
    'discipline', l.discipline, 'research_interests', l.research_interests, 'profile_url', l.profile_url, 'source_ref', l.source_ref,
    'verification_status', l.verification_status, 'source_kind', (select s.kind from public.lead_sources s where s.id = l.source_id),
    'facts', coalesce((select jsonb_agg(jsonb_build_object('kind', f.kind, 'category', f.category, 'text', f.text)) from public.lead_facts f where f.lead_id = l.id), '[]'::jsonb))
$$;

create or replace function public.lead_zerobounce_used_this_month() returns int language sql stable security definer set search_path = public, pg_temp
as $$ select count(*)::int from public.leads where verification_provider = 'zerobounce' and verified_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC' $$;

-- p_kind: domain (not checked, or checked longer ago than the recheck period), mailbox (see the header), orcid (has an ORCID link
-- and no OpenAlex check yet).
create or replace function public.admin_leads_to_check(p_actor uuid, p_kind text, p_limit int default 100)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_days int := public.billing_setting_num('lead_verify_recheck_days')::int;
  v_min int := public.billing_setting_num('lead_verify_min_score')::int;
  v_left int := greatest(public.billing_setting_num('lead_zerobounce_monthly_max')::int - public.lead_zerobounce_used_this_month(), 0);
  v_limit int := greatest(least(coalesce(p_limit, 100), 500), 1);
begin
  perform public.admin_assert(p_actor);
  if p_kind = 'domain' then
    return coalesce((select jsonb_agg(public.lead_check_row(l)) from (
      select * from public.leads l where l.status = 'active' and coalesce(public.lead_block_reason(l), '') not in ('suppressed', 'already_user')
         and (l.domain_checked_at is null or l.domain_checked_at < now() - make_interval(days => v_days))
       order by l.domain_checked_at nulls first, l.score desc limit v_limit) l), '[]'::jsonb);
  elsif p_kind = 'mailbox' then
    v_limit := least(v_limit, public.billing_setting_num('lead_verify_batch')::int, v_left);
    if v_limit <= 0 then return '[]'::jsonb; end if;
    return coalesce((select jsonb_agg(public.lead_check_row(l)) from (
      select * from public.leads l where l.domain_ok and l.score >= v_min and coalesce(public.lead_block_reason(l), 'not_verified') = 'not_verified'
         and (l.verification_provider is distinct from 'zerobounce' or l.verified_at < now() - make_interval(days => v_days))
       order by l.score desc, l.created_at limit v_limit) l), '[]'::jsonb);
  elsif p_kind = 'orcid' then
    return coalesce((select jsonb_agg(public.lead_check_row(l)) from (
      select * from public.leads l where l.status = 'active' and l.openalex_checked_at is null and l.profile_url ~* 'orcid\.org/[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]'
       order by l.score desc limit v_limit) l), '[]'::jsonb);
  end if;
  raise exception 'invalid_value' using errcode = '22023';
end $$;

create or replace function public.admin_leads_check_summary(p_actor uuid) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_days int := public.billing_setting_num('lead_verify_recheck_days')::int; v_min int := public.billing_setting_num('lead_verify_min_score')::int;
begin
  perform public.admin_assert(p_actor);
  return (with b as (select l, public.lead_block_reason(l) as br from public.leads l)
  select jsonb_build_object(
    'domain_waiting', (select count(*) from b where (b.l).status = 'active' and coalesce(b.br, '') not in ('suppressed', 'already_user')
                         and ((b.l).domain_checked_at is null or (b.l).domain_checked_at < now() - make_interval(days => v_days))),
    'domain_failed', (select count(*) from b where (b.l).domain_ok = false),
    'mailbox_waiting', (select count(*) from b where (b.l).domain_ok and (b.l).score >= v_min and coalesce(b.br, 'not_verified') = 'not_verified'
                          and ((b.l).verification_provider is distinct from 'zerobounce' or (b.l).verified_at < now() - make_interval(days => v_days))),
    'zerobounce_this_month', public.lead_zerobounce_used_this_month(),
    'zerobounce_monthly_max', public.billing_setting_num('lead_zerobounce_monthly_max'),
    'batch', public.billing_setting_num('lead_verify_batch'),
    'min_score', v_min,
    'by_status', coalesce((select jsonb_object_agg(s, n) from (select (b.l).verification_status as s, count(*) as n from b group by 1) x), '{}'::jsonb),
    'orcid_waiting', (select count(*) from b where (b.l).status = 'active' and (b.l).openalex_checked_at is null
                        and (b.l).profile_url ~* 'orcid\.org/[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]'),
    'openalex_matched', (select count(*) from b where (b.l).openalex_id is not null)));
end $$;

-- 2. Recording results -----------------------------------------------------------------------------------------------------------
-- p_results: [{id, ok, detail, score, breakdown}]. A domain that cannot receive mail makes the address invalid; a domain that can
-- leaves the status as it was, for the mailbox check.
create or replace function public.admin_lead_domain_results(p_actor uuid, p_results jsonb, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare r jsonb; v_ok int := 0; v_bad int := 0;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'leads.check', public.billing_setting_num('lead_checks_per_hour')::int);
  if jsonb_typeof(p_results) <> 'array' or jsonb_array_length(p_results) > 500 then raise exception 'invalid_value' using errcode = '22023'; end if;
  for r in select * from jsonb_array_elements(p_results) loop
    if jsonb_typeof(r -> 'ok') <> 'boolean' or coalesce((r ->> 'score')::int, -1) not between 0 and 100 then continue; end if;
    update public.leads set domain_ok = (r ->> 'ok')::boolean, domain_checked_at = now(), score = (r ->> 'score')::int, score_breakdown = coalesce(r -> 'breakdown', '{}'::jsonb),
           verification_status = case when (r ->> 'ok')::boolean then verification_status else 'invalid' end,
           verification_provider = case when (r ->> 'ok')::boolean then verification_provider else 'domain' end,
           verification_detail = case when (r ->> 'ok')::boolean then verification_detail else left(r ->> 'detail', 200) end,
           verified_at = case when (r ->> 'ok')::boolean then verified_at else now() end, updated_at = now()
     where id = (r ->> 'id')::uuid;
    if found then if (r ->> 'ok')::boolean then v_ok := v_ok + 1; else v_bad := v_bad + 1; end if; end if;
  end loop;
  perform public.admin_audit_write(p_actor, 'leads.check_domains', null, null, null, jsonb_build_object('accepts_mail', v_ok, 'no_mail', v_bad), p_ip);
  return jsonb_build_object('accepts_mail', v_ok, 'no_mail', v_bad);
end $$;

-- p_results: [{id, status, detail, score, breakdown}] from ZeroBounce, already mapped to valid, invalid, risky or unknown.
create or replace function public.admin_lead_mailbox_results(p_actor uuid, p_results jsonb, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare r jsonb; v_counts jsonb := '{}'::jsonb; v_status text;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'leads.check', public.billing_setting_num('lead_checks_per_hour')::int);
  if jsonb_typeof(p_results) <> 'array' or jsonb_array_length(p_results) > 500 then raise exception 'invalid_value' using errcode = '22023'; end if;
  for r in select * from jsonb_array_elements(p_results) loop
    v_status := r ->> 'status';
    if v_status not in ('valid', 'invalid', 'risky', 'unknown') or coalesce((r ->> 'score')::int, -1) not between 0 and 100 then continue; end if;
    update public.leads set verification_status = v_status, verification_provider = 'zerobounce', verification_detail = left(r ->> 'detail', 200), verified_at = now(),
           score = (r ->> 'score')::int, score_breakdown = coalesce(r -> 'breakdown', '{}'::jsonb), updated_at = now()
     where id = (r ->> 'id')::uuid;
    if found then v_counts := jsonb_set(v_counts, array[v_status], to_jsonb(coalesce((v_counts ->> v_status)::int, 0) + 1)); end if;
  end loop;
  perform public.admin_audit_write(p_actor, 'leads.check_mailboxes', null, null, null, v_counts || jsonb_build_object('provider', 'zerobounce'), p_ip);
  return v_counts;
end $$;

-- Records that OpenAlex was asked about a lead and nothing was used, so the lead is not offered for an ORCID match again.
create or replace function public.admin_lead_openalex_none(p_actor uuid, p_id uuid, p_ip text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor, true);
  update public.leads set openalex_checked_at = now(), updated_at = now() where id = p_id;
  if not found then raise exception 'unknown_lead' using errcode = 'P0002'; end if;
end $$;

-- Links a lead to an OpenAlex author record and adds the author's works as verified facts (each with its link; a link already on
-- the lead is not added twice). p_facts: [{category, text, source_url}].
create or replace function public.admin_lead_openalex_apply(p_actor uuid, p_lead uuid, p_openalex_id text, p_works int, p_facts jsonb, p_score int, p_breakdown jsonb,
                                                            p_how text, p_ip text default null)
returns int language plpgsql security definer set search_path = public, pg_temp
as $$
declare f jsonb; v_url text; v_n int := 0;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'leads.check', public.billing_setting_num('lead_checks_per_hour')::int);
  if coalesce(p_openalex_id, '') !~ '^A[0-9]{4,15}$' then raise exception 'invalid_value' using errcode = '22023'; end if;
  if p_how not in ('orcid', 'confirmed') then raise exception 'invalid_value' using errcode = '22023'; end if;
  if p_score is null or p_score not between 0 and 100 then raise exception 'invalid_value' using errcode = '22023'; end if;
  update public.leads set openalex_id = p_openalex_id, openalex_works = greatest(coalesce(p_works, 0), 0), openalex_checked_at = now(),
         score = p_score, score_breakdown = coalesce(p_breakdown, '{}'::jsonb), updated_at = now()
   where id = p_lead;
  if not found then raise exception 'unknown_lead' using errcode = 'P0002'; end if;
  for f in select * from jsonb_array_elements(coalesce(p_facts, '[]'::jsonb)) loop
    v_url := public.lead_valid_url(f ->> 'source_url');
    if v_url is null or f ->> 'category' not in ('publication', 'project', 'interest', 'role', 'other') or length(btrim(coalesce(f ->> 'text', ''))) not between 1 and 500 then continue; end if;
    if exists (select 1 from public.lead_facts where lead_id = p_lead and source_url = v_url) then continue; end if;
    insert into public.lead_facts (lead_id, kind, category, text, source_url, created_by) values (p_lead, 'verified', f ->> 'category', btrim(f ->> 'text'), v_url, p_actor);
    v_n := v_n + 1;
  end loop;
  perform public.admin_audit_write(p_actor, 'leads.openalex', 'lead', p_lead::text, null, jsonb_build_object('author', p_openalex_id, 'how', p_how, 'facts_added', v_n), p_ip);
  return v_n;
end $$;

-- 3. The lead page shows the new fields ------------------------------------------------------------------------------------------
-- admin_lead returns to_jsonb(lead), so the new columns appear without changing it.

-- 4. Privileges ------------------------------------------------------------------------------------------------------------------

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public'
              and (p.proname like 'lead\_%' or p.proname like 'admin\_lead%')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
