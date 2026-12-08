-- Evidence table and inline manuscript comments.
--
-- 1. study_evidence: the literature evidence table of a project, one row per saved reference, with the researcher's own reading notes
--    in fixed columns. Nothing is filled in automatically except, when a record comes from PubMed, its publication type as a design
--    hint. Rows go when their reference is deleted.
-- 2. review_threads.anchor: a supervision comment can point at a passage of a manuscript. The anchor is the quoted text with a little
--    context either side (a text quote selector), so it can be found again after the text around it is edited, and it never changes
--    the manuscript itself. A reviewer who cannot edit can still comment on a passage.
--
-- Apply in the SQL editor as one transaction, before deploying the code that uses it. The code already live keeps working: the comment
-- function keeps its old arguments (the new one has a default) and the overview only gains a field.

-- 1. Evidence table --------------------------------------------------------------------------------------------------------------------------

-- So a row can only point at a reference of the same project.
alter table public.study_references add constraint study_references_study_id_id_key unique (study_id, id);

create or replace function public.evidence_cells_ok(c jsonb) returns boolean language sql immutable set search_path = public, pg_temp
as $$
  select jsonb_typeof(c) = 'object'
     and not exists (
       select 1 from jsonb_each(c) e
        where e.key not in ('design', 'population', 'exposure', 'outcome', 'findings', 'limitations', 'notes')
           or jsonb_typeof(e.value) <> 'string'
           or char_length(e.value #>> '{}') > 4000)
$$;

create table public.study_evidence (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies (id) on delete cascade,
  reference_id uuid not null,
  cells jsonb not null default '{}'::jsonb check (public.evidence_cells_ok(cells)),
  display_order int not null default 0 check (display_order between 0 and 100000),
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (study_id, reference_id),
  foreign key (study_id, reference_id) references public.study_references (study_id, id) on delete cascade
);
create index study_evidence_study_idx on public.study_evidence (study_id, display_order);
create index study_evidence_reference_idx on public.study_evidence (reference_id);

alter table public.study_evidence enable row level security;

-- Anyone who can read the project can read its evidence table; owners and editors can change it. Reviewers and viewers read only.
create policy study_evidence_read on public.study_evidence for select to authenticated
  using (public.can_read_study(study_id));
create policy study_evidence_insert on public.study_evidence for insert to authenticated
  with check (public.can_write_study(study_id) and updated_by = auth.uid());
create policy study_evidence_update on public.study_evidence for update to authenticated
  using (public.can_write_study(study_id)) with check (public.can_write_study(study_id) and updated_by = auth.uid());
create policy study_evidence_delete on public.study_evidence for delete to authenticated
  using (public.can_write_study(study_id));

grant select, insert, update, delete on public.study_evidence to authenticated;
revoke all on public.study_evidence from anon;

-- 2. Inline comments on manuscripts --------------------------------------------------------------------------------------------------------

create or replace function public.review_anchor_ok(a jsonb) returns boolean language sql immutable set search_path = public, pg_temp
as $$
  select a is null or (
    jsonb_typeof(a) = 'object'
    and not exists (select 1 from jsonb_object_keys(a) k where k not in ('exact', 'prefix', 'suffix'))
    and jsonb_typeof(a -> 'exact') = 'string' and char_length(btrim(a ->> 'exact')) between 1 and 1000
    and coalesce(jsonb_typeof(a -> 'prefix'), 'string') = 'string' and char_length(coalesce(a ->> 'prefix', '')) <= 80
    and coalesce(jsonb_typeof(a -> 'suffix'), 'string') = 'string' and char_length(coalesce(a ->> 'suffix', '')) <= 80)
$$;

alter table public.review_threads add column anchor jsonb;
alter table public.review_threads add constraint review_threads_anchor_ok
  check (public.review_anchor_ok(anchor) and (anchor is null or section like 'manuscript:%'));

-- Same as before, with an optional anchor for a new thread on a manuscript passage.
drop function if exists public.collab_comment_add(uuid, uuid, text, text, uuid);
create or replace function public.collab_comment_add(p_actor uuid, p_study uuid, p_section text, p_body text, p_thread uuid default null, p_anchor jsonb default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_role text := public.study_role(p_study, p_actor); v_thread uuid := p_thread; v_sub uuid; v_title text; v_body text := btrim(coalesce(p_body, ''));
begin
  if coalesce(v_role, '') not in ('owner', 'editor', 'reviewer') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if length(v_body) < 1 or length(v_body) > 4000 then raise exception 'invalid_comment' using errcode = '22023'; end if;
  if (select count(*) from public.review_comments where author_id = p_actor and created_at > now() - interval '1 minute') >= 20 then raise exception 'rate_limited' using errcode = 'P0001'; end if;
  select title into v_title from public.studies where id = p_study;
  if v_thread is null then
    if p_section !~ '^(general|protocol:[a-z_]{1,60}|manuscript:[0-9a-f-]{36})$' then raise exception 'invalid_section' using errcode = '22023'; end if;
    if p_anchor is not null and (p_section not like 'manuscript:%' or not public.review_anchor_ok(p_anchor)) then raise exception 'invalid_anchor' using errcode = '22023'; end if;
    if p_anchor is not null and not exists (select 1 from public.manuscripts where id = substr(p_section, 12)::uuid and study_id = p_study) then
      raise exception 'invalid_section' using errcode = '22023';
    end if;
    select id into v_sub from public.review_submissions where study_id = p_study order by submission_number desc limit 1;
    insert into public.review_threads (study_id, submission_id, section, created_by, anchor) values (p_study, v_sub, p_section, p_actor, p_anchor) returning id into v_thread;
  else
    if not exists (select 1 from public.review_threads where id = v_thread and study_id = p_study) then raise exception 'thread_not_found' using errcode = 'P0002'; end if;
    update public.review_threads set status = 'open', resolved_by = null, resolved_at = null where id = v_thread and status = 'resolved';
  end if;
  insert into public.review_comments (thread_id, study_id, author_id, body) values (v_thread, p_study, p_actor, v_body);
  perform public.collab_notify_project(p_study, p_actor, 'comment', 'New comment on ' || v_title, left(v_body, 200),
    case when p_section like 'manuscript:%' then '/studies/' || p_study || '/writing/' || substr(p_section, 12) else '/studies/' || p_study || '/review' end,
    array['owner', 'editor', 'reviewer']);
  return jsonb_build_object('thread_id', v_thread);
end $$;

-- The comment threads on one manuscript, for the editor's Comments panel. Anyone who can read the project can read them.
create or replace function public.collab_manuscript_threads(p_actor uuid, p_study uuid, p_manuscript uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if public.study_role(p_study, p_actor) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'status', t.status, 'anchor', t.anchor, 'created_at', t.created_at, 'resolved_at', t.resolved_at,
      'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'author', a.full_name, 'author_id', c.author_id, 'body', c.body, 'at', c.created_at) order by c.created_at)
          from public.review_comments c left join public.profiles a on a.id = c.author_id where c.thread_id = t.id), '[]'::jsonb)) order by t.created_at)
    from public.review_threads t where t.study_id = p_study and t.section = 'manuscript:' || p_manuscript::text), '[]'::jsonb);
end $$;

-- The review overview, unchanged apart from each thread's anchor.
create or replace function public.collab_review_overview(p_actor uuid, p_study uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_role text := public.study_role(p_study, p_actor); v_latest uuid; v_latest_n int;
begin
  if v_role is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select id, submission_number into v_latest, v_latest_n from public.review_submissions where study_id = p_study order by submission_number desc limit 1;
  return jsonb_build_object(
    'your_role', v_role,
    'latest_submission', (select jsonb_build_object('id', s.id, 'number', s.submission_number, 'note', s.note, 'created_at', s.created_at,
        'submitted_by', p.full_name, 'content_hash', s.content_hash,
        'manuscripts', coalesce(s.snapshot -> 'manuscripts', '[]'::jsonb)) from public.review_submissions s left join public.profiles p on p.id = s.submitted_by where s.id = v_latest),
    'submissions', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'number', s.submission_number, 'created_at', s.created_at, 'note', s.note, 'submitted_by', p.full_name) order by s.submission_number desc)
        from public.review_submissions s left join public.profiles p on p.id = s.submitted_by where s.study_id = p_study), '[]'::jsonb),
    'reviewers', coalesce((select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id, 'full_name', p.full_name, 'title_label', m.title_label,
        'status', coalesce(rs.status, 'draft'), 'on_latest', rs.submission_id = v_latest, 'updated_at', rs.updated_at,
        'history', coalesce((select jsonb_agg(jsonb_build_object('from', h.from_status, 'to', h.to_status, 'note', h.note, 'at', h.created_at, 'submission', sub.submission_number) order by h.created_at)
            from public.review_history h left join public.review_submissions sub on sub.id = h.submission_id where h.study_id = p_study and h.reviewer_id = m.user_id), '[]'::jsonb),
        'approvals', coalesce((select jsonb_agg(jsonb_build_object('number', a.approval_number, 'at', a.approved_at, 'statement', a.statement, 'submission', sub.submission_number,
              'content_hash', a.content_hash, 'current', a.submission_id = v_latest) order by a.approval_number desc)
            from public.review_approvals a join public.review_submissions sub on sub.id = a.submission_id where a.study_id = p_study and a.reviewer_id = m.user_id), '[]'::jsonb)
      ) order by m.created_at)
      from public.project_memberships m join public.profiles p on p.id = m.user_id left join public.review_states rs on rs.study_id = m.study_id and rs.reviewer_id = m.user_id
      where m.study_id = p_study and m.role = 'reviewer' and public.study_role(p_study, m.user_id) = 'reviewer'), '[]'::jsonb),
    'threads', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'section', t.section, 'status', t.status, 'created_at', t.created_at, 'submission', sub.submission_number,
        'anchor', t.anchor,
        'resolved_at', t.resolved_at,
        'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'author', a.full_name, 'author_id', c.author_id, 'body', c.body, 'at', c.created_at) order by c.created_at)
            from public.review_comments c left join public.profiles a on a.id = c.author_id where c.thread_id = t.id), '[]'::jsonb)) order by t.created_at desc)
        from public.review_threads t left join public.review_submissions sub on sub.id = t.submission_id where t.study_id = p_study), '[]'::jsonb));
end $$;

revoke all on function public.collab_comment_add(uuid, uuid, text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.collab_comment_add(uuid, uuid, text, text, uuid, jsonb) to service_role;
revoke all on function public.collab_manuscript_threads(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.collab_manuscript_threads(uuid, uuid, uuid) to service_role;
