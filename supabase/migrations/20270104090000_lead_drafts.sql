-- Lead engine, stage 3: personalised email drafts written by Claude, for an administrator to review, edit and approve.
-- Nothing here sends email (that is stage 4).
--
-- Cost control: Claude is asked only about leads that could be contacted now (lead_block_reason() is null: active, not suppressed,
-- not a user, legal basis allowed and recorded, score 40 or more, address verified as valid), that score at least
-- lead_draft_min_score and have at least lead_draft_min_verified_facts verified facts. A lead has one current draft; it is reused until
-- an administrator rejects it, so the same lead is never paid for twice by accident. Calls go through the AI credit system
-- (feature lead_outreach_draft, Haiku first) and are charged to the administrator who asks, like any other AI request.
--
-- Honesty: the model is given only the lead's name, role, institution, discipline and verified facts (each with its link), and must
-- say which verified facts it used. The server rejects a draft that cites a fact it was not given. Reported and inferred facts are
-- never sent to the model.

insert into public.billing_settings (key, value_num, description) values
  ('lead_draft_min_score', 60, 'Lowest lead score that Claude writes a draft for.'),
  ('lead_draft_min_verified_facts', 1, 'Fewest verified facts a lead needs before Claude writes a draft.'),
  ('lead_drafts_per_run', 5, 'Most drafts one "Write drafts" run asks Claude for.')
on conflict (key) do nothing;

insert into public.ai_features
  (feature_key, description, model_chain, max_output_tokens, max_input_chars, max_iterations, max_tool_calls, max_op_cost_micro_usd)
values
  ('lead_outreach_draft', 'Admin: personalised outreach email drafts for qualified leads', array['claude-haiku-5-5', 'claude-sonnet-5-5'], 1500, 12000, 1, 0, 40000)
on conflict (feature_key) do nothing;

-- The feature must be in the administrator's plan for the credit system to allow it. Only admin actions can call it (they check
-- app_admins first), so adding it to every plan gives nobody else anything.
update public.plans set ai_features = array_append(ai_features, 'lead_outreach_draft'), updated_at = now()
 where not ('lead_outreach_draft' = any (ai_features));

create table public.lead_drafts (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete cascade,
  facts_hash text not null check (facts_hash ~ '^[0-9a-f]{64}$'),
  subject text not null check (length(subject) between 1 and 200),
  body text not null check (length(body) between 1 and 5000),
  follow_up_subject text not null check (length(follow_up_subject) between 1 and 200),
  follow_up_body text not null check (length(follow_up_body) between 1 and 5000),
  -- The verified facts the draft relies on, as they were when it was written: [{id, text, source_url}].
  facts_used jsonb not null default '[]'::jsonb check (jsonb_typeof(facts_used) = 'array'),
  warnings jsonb not null default '[]'::jsonb check (jsonb_typeof(warnings) = 'array'),
  model text,
  ai_event_id uuid,
  status text not null default 'draft' check (status in ('draft', 'approved', 'rejected')),
  edited boolean not null default false,
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  reject_reason text check (length(reject_reason) <= 500),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One current (not rejected) draft per lead.
create unique index lead_drafts_current_idx on public.lead_drafts (lead_id) where status <> 'rejected';
create index lead_drafts_lead_idx on public.lead_drafts (lead_id);
create index lead_drafts_status_idx on public.lead_drafts (status, created_at desc);
create index lead_drafts_decided_by_idx on public.lead_drafts (decided_by);
create index lead_drafts_created_by_idx on public.lead_drafts (created_by);
alter table public.lead_drafts enable row level security;
revoke all on table public.lead_drafts from public, anon, authenticated;

-- 1. Who may get a draft ---------------------------------------------------------------------------------------------------------

create or replace function public.lead_draft_context(l public.leads) returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('id', l.id, 'full_name', l.full_name, 'position', l.position, 'institution', l.institution, 'discipline', l.discipline,
    'country', l.country, 'score', l.score, 'rejected_drafts', (select count(*) from public.lead_drafts d where d.lead_id = l.id and d.status = 'rejected'),
    'facts', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'category', f.category, 'text', f.text, 'source_url', f.source_url) order by f.created_at, f.id)
                         from public.lead_facts f where f.lead_id = l.id and f.kind = 'verified'), '[]'::jsonb))
$$;

-- Null when Claude may be asked for a draft for this lead, otherwise why not.
create or replace function public.lead_draft_block(l public.leads) returns text language sql stable security definer set search_path = public, pg_temp
as $$
  select case
    when public.lead_block_reason(l) is not null then 'not_contactable'
    when l.score < public.billing_setting_num('lead_draft_min_score') then 'score_too_low'
    when (select count(*) from public.lead_facts f where f.lead_id = l.id and f.kind = 'verified') < public.billing_setting_num('lead_draft_min_verified_facts') then 'too_few_facts'
    when exists (select 1 from public.lead_drafts d where d.lead_id = l.id and d.status <> 'rejected') then 'has_draft'
  end
$$;

create or replace function public.admin_leads_to_draft(p_actor uuid, p_limit int default 5)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return coalesce((select jsonb_agg(public.lead_draft_context(l)) from (
    select * from public.leads l where public.lead_draft_block(l) is null
     order by l.score desc, l.created_at
     limit least(greatest(coalesce(p_limit, 5), 1), public.billing_setting_num('lead_drafts_per_run')::int)) l), '[]'::jsonb);
end $$;

-- One lead's drafting context, and why it cannot have a draft now (null when it can).
create or replace function public.admin_lead_draft_context(p_actor uuid, p_lead uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare l public.leads%rowtype;
begin
  perform public.admin_assert(p_actor);
  select * into l from public.leads where id = p_lead;
  if not found then return null; end if;
  return public.lead_draft_context(l) || jsonb_build_object('block', public.lead_draft_block(l));
end $$;

-- 2. Saving, editing and deciding ------------------------------------------------------------------------------------------------

-- p_facts_used: ids of the lead's verified facts that the draft relies on. Every one must be a verified fact of this lead.
create or replace function public.admin_lead_draft_save(p_actor uuid, p_lead uuid, p_facts_hash text, p_subject text, p_body text, p_follow_up_subject text,
                                                        p_follow_up_body text, p_facts_used jsonb, p_warnings jsonb, p_model text, p_event uuid, p_ip text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare l public.leads%rowtype; v_id uuid; v_used jsonb; v_asked int; v_found int;
begin
  perform public.admin_assert(p_actor, true);
  select * into l from public.leads where id = p_lead for update;
  if not found then raise exception 'unknown_lead' using errcode = 'P0002'; end if;
  if public.lead_draft_block(l) is not null then raise exception 'draft_not_allowed' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_facts_used) <> 'array' or jsonb_array_length(p_facts_used) = 0 then raise exception 'draft_without_facts' using errcode = '22023'; end if;
  v_asked := (select count(distinct x) from jsonb_array_elements_text(p_facts_used) x);
  select count(*), coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'text', f.text, 'source_url', f.source_url) order by f.created_at), '[]'::jsonb) into v_found, v_used
    from public.lead_facts f
   where f.lead_id = p_lead and f.kind = 'verified' and f.id::text in (select jsonb_array_elements_text(p_facts_used));
  if v_found <> v_asked then raise exception 'draft_cites_unknown_fact' using errcode = '22023'; end if;
  insert into public.lead_drafts (lead_id, facts_hash, subject, body, follow_up_subject, follow_up_body, facts_used, warnings, model, ai_event_id, created_by)
  values (p_lead, p_facts_hash, btrim(p_subject), btrim(p_body), btrim(p_follow_up_subject), btrim(p_follow_up_body), v_used,
          coalesce(p_warnings, '[]'::jsonb), left(p_model, 80), p_event, p_actor)
  returning id into v_id;
  perform public.admin_audit_write(p_actor, 'leads.draft_write', 'lead', p_lead::text, null, jsonb_build_object('draft', v_id, 'model', p_model, 'facts', v_found), p_ip);
  return v_id;
end $$;

-- An edit puts an approved draft back to draft, so a changed message is always approved again.
create or replace function public.admin_lead_draft_edit(p_actor uuid, p_draft uuid, p_subject text, p_body text, p_follow_up_subject text, p_follow_up_body text, p_ip text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_lead uuid;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'leads.', public.billing_setting_num('lead_edits_per_hour')::int);
  if length(btrim(coalesce(p_subject, ''))) not between 1 and 200 or length(btrim(coalesce(p_follow_up_subject, ''))) not between 1 and 200
     or length(btrim(coalesce(p_body, ''))) not between 1 and 5000 or length(btrim(coalesce(p_follow_up_body, ''))) not between 1 and 5000 then
    raise exception 'invalid_draft' using errcode = '22023';
  end if;
  update public.lead_drafts set subject = btrim(p_subject), body = btrim(p_body), follow_up_subject = btrim(p_follow_up_subject), follow_up_body = btrim(p_follow_up_body),
         edited = true, status = 'draft', decided_by = null, decided_at = null, updated_at = now()
   where id = p_draft and status <> 'rejected' returning lead_id into v_lead;
  if v_lead is null then raise exception 'unknown_draft' using errcode = 'P0002'; end if;
  perform public.admin_audit_write(p_actor, 'leads.draft_edit', 'lead', v_lead::text, null, jsonb_build_object('draft', p_draft), p_ip);
end $$;

-- Approve: only while the lead can still be contacted. Reject: frees the lead for a new draft.
create or replace function public.admin_lead_draft_decide(p_actor uuid, p_draft uuid, p_decision text, p_reason text, p_ip text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare d public.lead_drafts%rowtype; l public.leads%rowtype;
begin
  perform public.admin_assert(p_actor, true);
  perform public.admin_rate_check(p_actor, 'leads.', public.billing_setting_num('lead_edits_per_hour')::int);
  if p_decision not in ('approve', 'reject') then raise exception 'invalid_value' using errcode = '22023'; end if;
  select * into d from public.lead_drafts where id = p_draft and status <> 'rejected' for update;
  if not found then raise exception 'unknown_draft' using errcode = 'P0002'; end if;
  if p_decision = 'approve' then
    select * into l from public.leads where id = d.lead_id;
    if public.lead_block_reason(l) is not null then raise exception 'draft_not_allowed' using errcode = 'P0001'; end if;
    update public.lead_drafts set status = 'approved', decided_by = p_actor, decided_at = now(), updated_at = now() where id = p_draft;
  else
    update public.lead_drafts set status = 'rejected', decided_by = p_actor, decided_at = now(), reject_reason = left(nullif(btrim(p_reason), ''), 500), updated_at = now() where id = p_draft;
  end if;
  perform public.admin_audit_write(p_actor, 'leads.draft_' || p_decision, 'lead', d.lead_id::text, left(nullif(btrim(p_reason), ''), 500), jsonb_build_object('draft', p_draft), p_ip);
end $$;

-- 3. Reading ---------------------------------------------------------------------------------------------------------------------

create or replace function public.admin_lead_drafts(p_actor uuid, p_status text default 'draft', p_limit int default 25, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return jsonb_build_object(
    'counts', (select jsonb_build_object('draft', count(*) filter (where status = 'draft'), 'approved', count(*) filter (where status = 'approved'),
                                         'rejected', count(*) filter (where status = 'rejected')) from public.lead_drafts),
    'ready', (select count(*) from public.leads l where public.lead_draft_block(l) is null),
    'total', (select count(*) from public.lead_drafts where status = coalesce(p_status, 'draft')),
    'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from (
       select d.id, d.lead_id, d.subject, left(d.body, 300) as preview, d.status, d.edited, jsonb_array_length(d.warnings) as warnings, d.model, d.created_at, d.decided_at,
              l.full_name, l.email, l.institution, l.score, public.lead_block_reason(l) as block_reason
         from public.lead_drafts d join public.leads l on l.id = d.lead_id
        where d.status = coalesce(p_status, 'draft')
        order by d.created_at desc limit greatest(least(coalesce(p_limit, 25), 100), 1) offset greatest(coalesce(p_offset, 0), 0)) r), '[]'::jsonb));
end $$;

-- The lead's current draft (not rejected), with whether its facts have changed since it was written.
create or replace function public.admin_lead_draft(p_actor uuid, p_lead uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform public.admin_assert(p_actor);
  return (select to_jsonb(d) - 'created_by' - 'decided_by' || jsonb_build_object('decided_by_email', (select email from auth.users where id = d.decided_by))
            from public.lead_drafts d where d.lead_id = p_lead and d.status <> 'rejected');
end $$;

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
