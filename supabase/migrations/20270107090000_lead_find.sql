-- Lead engine, stage 6: find published researchers through Europe PMC.
--
-- An administrator chooses a country, a research topic and how recent the papers should be. The server asks Europe PMC's API for
-- matching papers and keeps an author only when the paper's own record gives that author's email address in their affiliation,
-- and that affiliation is in the chosen country. Each lead is imported through admin_leads_import as before (suppressed
-- addresses, existing ToProt users and duplicates are skipped), with legitimate interest as its legal basis, the paper as a
-- verified fact and a dated note of where the address was published.
--
-- Only countries whose country rule allows legitimate interest can be searched; the server checks the rule before every search
-- and every import. No email is sent here: drafts and campaigns still need an administrator's approval.

insert into public.billing_settings (key, value_num, description) values
  ('lead_find_runs_per_hour', 20, 'Most Europe PMC searches (previews and imports) one administrator may run per hour.'),
  ('lead_find_max_papers', 1000, 'Most papers one Europe PMC search reads.')
on conflict (key) do nothing;

insert into public.lead_sources (name, kind, description, terms_note, default_basis)
values ('Europe PMC authors', 'api',
        'Authors found by the Find leads step through the Europe PMC REST API.',
        'Email address published with the author''s affiliation in the paper''s own record (PubMed, via Europe PMC). Imported only for countries whose rule allows legitimate interest, with the paper link and search date kept as evidence.',
        'legitimate_interest')
on conflict (name) do nothing;

-- Checks the administrator, records the search in the audit log (which is what the hourly limit counts) and returns what the
-- search may use.
create or replace function public.admin_lead_find_start(p_actor uuid, p_country text, p_topic text, p_mode text, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_source uuid;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'leads.find', public.billing_setting_num('lead_find_runs_per_hour')::int);
  if p_country !~ '^[A-Z]{2}$' or p_mode not in ('preview', 'import') then raise exception 'invalid_value' using errcode = '22023'; end if;
  select id into v_source from public.lead_sources where name = 'Europe PMC authors';
  if v_source is null then raise exception 'unknown_source' using errcode = 'P0002'; end if;
  perform public.admin_audit_write(p_actor, 'leads.find', null, null, null,
    jsonb_build_object('country', p_country, 'topic', left(coalesce(p_topic, ''), 120), 'mode', p_mode), p_ip);
  return jsonb_build_object('source', v_source, 'max_papers', public.billing_setting_num('lead_find_max_papers')::int,
                            'max_rows', public.billing_setting_num('lead_import_max_rows')::int);
end $$;

-- Of the given addresses, which are already leads, suppressed or ToProt users. Used to preview a search before importing it.
create or replace function public.admin_leads_known(p_actor uuid, p_emails jsonb) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  if jsonb_typeof(p_emails) <> 'array' or jsonb_array_length(p_emails) > 5000 then raise exception 'invalid_value' using errcode = '22023'; end if;
  return (with e as (select distinct lower(btrim(x)) as email from jsonb_array_elements_text(p_emails) x)
    select jsonb_build_object(
      'leads', coalesce((select jsonb_agg(e.email) from e where exists (select 1 from public.leads l where l.email = e.email)), '[]'::jsonb),
      'suppressed', coalesce((select jsonb_agg(e.email) from e where exists (select 1 from public.email_suppressions s where s.email = e.email)), '[]'::jsonb),
      'users', coalesce((select jsonb_agg(e.email) from e where exists (select 1 from auth.users u where lower(u.email) = e.email)), '[]'::jsonb)));
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('admin_lead_find_start', 'admin_leads_known')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
