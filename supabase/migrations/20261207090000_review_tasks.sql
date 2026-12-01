-- Supervisor comments become tasks. A task usually comes from a review comment (review_comments, 20261121090000_collab_supervision.sql)
-- and keeps a link to it; it can also be written on its own. Owners, editors and supervisors (reviewers) create and update tasks;
-- viewers read them. A task can be assigned to an owner or editor of the project, who is notified in the app.

create table public.review_tasks (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies (id) on delete cascade,
  thread_id uuid references public.review_threads (id) on delete set null,
  comment_id uuid references public.review_comments (id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 300),
  details text not null default '' check (char_length(details) <= 2000),
  assignee_id uuid references public.profiles (id) on delete set null,
  due_date date,
  status text not null default 'open' check (status in ('open', 'done', 'wont_do')),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_by uuid references public.profiles (id) on delete set null,
  completed_at timestamptz
);
create index review_tasks_study_idx on public.review_tasks (study_id, status, created_at desc);
create index review_tasks_assignee_idx on public.review_tasks (assignee_id) where status = 'open';
create index review_tasks_thread_idx on public.review_tasks (thread_id);
create index review_tasks_comment_idx on public.review_tasks (comment_id);
create index review_tasks_created_by_idx on public.review_tasks (created_by);
create index review_tasks_completed_by_idx on public.review_tasks (completed_by);

-- Keeps a task consistent: its comment and thread belong to the project, the assignee can edit the project, the creator never changes,
-- and completion is stamped by the database. Notifies a newly assigned person.
create or replace function public.review_task_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_title text;
begin
  if new.comment_id is not null then
    if not exists (select 1 from public.review_comments c where c.id = new.comment_id and c.study_id = new.study_id) then
      raise exception 'task_comment_not_in_project' using errcode = '23514';
    end if;
    if new.thread_id is null then new.thread_id := (select thread_id from public.review_comments where id = new.comment_id); end if;
  end if;
  if new.thread_id is not null and not exists (select 1 from public.review_threads t where t.id = new.thread_id and t.study_id = new.study_id) then
    raise exception 'task_thread_not_in_project' using errcode = '23514';
  end if;
  -- study_role() answers browser callers only about themselves, so the assignee's role is read here directly (same rules: the owner,
  -- or an editor whose role is not dormant under the owner's plan).
  if new.assignee_id is not null and not (
    exists (select 1 from public.studies s where s.id = new.study_id and s.owner_id = new.assignee_id)
    or (exists (select 1 from public.project_memberships m where m.study_id = new.study_id and m.user_id = new.assignee_id and m.role = 'editor')
        and public.collab_role_limit(public.collab_project_plan(new.study_id), 'editor') > 0)
  ) then
    raise exception 'task_assignee_not_editor' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' then
    if new.study_id <> old.study_id or new.created_by is distinct from old.created_by or new.created_at <> old.created_at then
      raise exception 'task_immutable_fields' using errcode = '23514';
    end if;
    new.updated_at := now();
  end if;
  if new.status = 'open' then
    new.completed_by := null; new.completed_at := null;
  elsif tg_op = 'INSERT' or old.status = 'open' then
    new.completed_by := auth.uid(); new.completed_at := now();
  else
    new.completed_by := old.completed_by; new.completed_at := old.completed_at;
  end if;
  if new.assignee_id is not null and new.assignee_id is distinct from auth.uid() and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    select title into v_title from public.studies where id = new.study_id;
    perform public.collab_notify(new.assignee_id, 'task_assigned', new.study_id, 'Task assigned to you on ' || v_title, left(new.title, 200), '/studies/' || new.study_id || '/review');
  end if;
  return new;
end $$;
create trigger review_task_guard before insert or update on public.review_tasks for each row execute function public.review_task_guard();
revoke all on function public.review_task_guard() from public, anon, authenticated;

alter table public.review_tasks enable row level security;
create policy review_tasks_read on public.review_tasks for select to authenticated using (public.can_read_study(study_id));
create policy review_tasks_insert on public.review_tasks for insert to authenticated
  with check ((public.can_write_study(study_id) or public.is_study_supervisor(study_id)) and created_by = auth.uid());
create policy review_tasks_update on public.review_tasks for update to authenticated
  using (public.can_write_study(study_id) or public.is_study_supervisor(study_id))
  with check (public.can_write_study(study_id) or public.is_study_supervisor(study_id));
-- Owners and editors delete any task; a supervisor deletes only tasks they created.
create policy review_tasks_delete on public.review_tasks for delete to authenticated
  using (public.can_write_study(study_id) or (public.is_study_supervisor(study_id) and created_by = auth.uid()));
revoke all on public.review_tasks from anon, authenticated;
grant select, insert, update, delete on public.review_tasks to authenticated;
