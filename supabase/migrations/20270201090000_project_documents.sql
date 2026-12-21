-- Plan PR 37: a documents area for every project, and files brought in from Google Drive or OneDrive.
-- Files are private: reading needs read access to the project; uploading needs a pending record that the same editor made.
-- Stored bytes count, with Data Studio's datasets, against the storage total of whoever's plan governs the project (Free 250 MB,
-- Pro 5 GB, Advanced 20 GB, Team shared). Largest file 25 MB. Safe to run more than once.

create table if not exists public.project_documents (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  mime text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  storage_path text not null unique,
  status text not null default 'pending' check (status in ('pending', 'ready')),
  source text not null default 'upload' check (source in ('upload', 'google', 'microsoft')),
  cloud_file_id text check (cloud_file_id is null or length(cloud_file_id) <= 300),
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists project_documents_study_idx on public.project_documents (study_id, created_at desc) where deleted_at is null;

alter table public.project_documents enable row level security;
revoke all on table public.project_documents from public, anon, authenticated;
grant select (id, study_id, name, mime, size_bytes, status, source, cloud_file_id, uploaded_by, created_at, deleted_at) on public.project_documents to authenticated;
drop policy if exists project_documents_read on public.project_documents;
create policy project_documents_read on public.project_documents for select to authenticated
  using (deleted_at is null and status = 'ready' and public.can_read_study(study_id));

create or replace function public.project_doc_mime_ok(p_mime text) returns boolean language sql immutable set search_path = public, pg_temp
as $$ select p_mime in ('application/pdf', 'text/plain', 'text/csv', 'image/png', 'image/jpeg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/rtf') $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-documents', 'project-documents', false, 26214400, array['application/pdf', 'text/plain', 'text/csv', 'image/png', 'image/jpeg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/rtf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.project_doc_storage_can_read(p_name text) returns boolean language sql stable security definer set search_path = public, pg_temp
as $$ select exists (select 1 from public.project_documents d where d.storage_path = p_name and d.status = 'ready' and d.deleted_at is null and public.can_read_study(d.study_id)) $$;
create or replace function public.project_doc_storage_can_insert(p_name text) returns boolean language sql stable security definer set search_path = public, pg_temp
as $$ select exists (select 1 from public.project_documents d where d.storage_path = p_name and d.status = 'pending' and d.uploaded_by = auth.uid() and public.can_write_study(d.study_id)) $$;

drop policy if exists project_documents_storage_read on storage.objects;
create policy project_documents_storage_read on storage.objects for select
  using (bucket_id = 'project-documents' and public.project_doc_storage_can_read(name));
drop policy if exists project_documents_storage_insert on storage.objects;
create policy project_documents_storage_insert on storage.objects for insert
  with check (bucket_id = 'project-documents' and public.project_doc_storage_can_insert(name));

-- Bytes used by the account that governs this project: its Data Studio datasets plus its project documents.
create or replace function public.project_docs_account_bytes(p_study uuid) returns bigint language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare s public.studies%rowtype; v_docs bigint; v_ds bigint;
begin
  select * into s from public.studies where id = p_study;
  if not found then return 0; end if;
  if coalesce(public.collab_project_plan(p_study), 'free') = 'team' and s.team_id is not null then
    select coalesce(sum(d.size_bytes), 0) into v_docs from public.project_documents d join public.studies x on x.id = d.study_id where x.team_id = s.team_id and d.deleted_at is null;
  else
    select coalesce(sum(d.size_bytes), 0) into v_docs from public.project_documents d join public.studies x on x.id = d.study_id
     where x.owner_id = s.owner_id and d.deleted_at is null and (x.team_id is null or public.collab_project_plan(x.id) <> 'team');
  end if;
  v_ds := coalesce((public.ds_storage_usage(p_study) ->> 'account_bytes')::bigint, 0);
  return v_docs + v_ds;
end $$;

create or replace function public.project_doc_register(p_actor uuid, p_study uuid, p_name text, p_mime text, p_size bigint, p_source text default 'upload', p_cloud_id text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_id uuid := gen_random_uuid(); v_name text := btrim(coalesce(p_name, '')); v_safe text; v_limit bigint;
begin
  if coalesce(public.study_role(p_study, p_actor), '') not in ('owner', 'editor') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if length(v_name) < 1 or length(v_name) > 200 or p_size is null or p_size <= 0 or p_size > 26214400 then raise exception 'invalid_document' using errcode = '22023'; end if;
  if not public.project_doc_mime_ok(p_mime) then raise exception 'unsupported_type' using errcode = '22023'; end if;
  if coalesce(p_source, 'upload') not in ('upload', 'google', 'microsoft') then raise exception 'invalid_document' using errcode = '22023'; end if;
  v_limit := coalesce((public.ds_project_limits(p_study) ->> 'max_account_storage_bytes')::bigint, 262144000);
  if public.project_docs_account_bytes(p_study) + p_size > v_limit then raise exception 'storage_full' using errcode = 'P0001'; end if;
  if (select count(*) from public.project_documents where uploaded_by = p_actor and created_at > now() - interval '1 hour') >= 60 then raise exception 'rate_limited' using errcode = 'P0001'; end if;
  v_safe := regexp_replace(v_name, '[^A-Za-z0-9._-]+', '_', 'g');
  insert into public.project_documents (id, study_id, name, mime, size_bytes, storage_path, source, cloud_file_id, uploaded_by)
  values (v_id, p_study, v_name, p_mime, p_size, p_study || '/' || v_id || '/' || left(v_safe, 120), coalesce(p_source, 'upload'), left(p_cloud_id, 300), p_actor);
  return jsonb_build_object('id', v_id, 'path', (select storage_path from public.project_documents where id = v_id));
end $$;

create or replace function public.project_doc_finalize(p_actor uuid, p_doc uuid)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare d public.project_documents%rowtype; v_size bigint;
begin
  select * into d from public.project_documents where id = p_doc and uploaded_by = p_actor and status = 'pending' for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select coalesce((metadata ->> 'size')::bigint, -1) into v_size from storage.objects where bucket_id = 'project-documents' and name = d.storage_path;
  if v_size is null or v_size <= 0 then raise exception 'upload_missing' using errcode = 'P0001'; end if;
  update public.project_documents set status = 'ready', size_bytes = least(v_size, 26214400) where id = p_doc;
end $$;

-- The uploader or the project owner may delete. Returns the stored path so the server can remove the file.
create or replace function public.project_doc_delete(p_actor uuid, p_doc uuid)
returns text language plpgsql security definer set search_path = public, pg_temp
as $$
declare d public.project_documents%rowtype;
begin
  select * into d from public.project_documents where id = p_doc and deleted_at is null for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not (d.uploaded_by = p_actor and coalesce(public.study_role(d.study_id, p_actor), '') in ('owner', 'editor')) and coalesce(public.study_role(d.study_id, p_actor), '') <> 'owner' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.project_documents set deleted_at = now() where id = p_doc;
  return d.storage_path;
end $$;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('project_docs_account_bytes', 'project_doc_register', 'project_doc_finalize', 'project_doc_delete')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- A project deleted from Trash takes its documents with it (the server removes the listed files, then the records).
create or replace function public.study_purge_files(p_study uuid)
returns jsonb language sql stable security definer set search_path = public, storage, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object('bucket', o.bucket_id, 'name', o.name) order by o.bucket_id, o.name), '[]'::jsonb)
    from storage.objects o
   where exists (select 1 from public.studies s where s.id = p_study and s.purge_after <= now())
     and ((o.bucket_id in ('protocol-outputs', 'ds-data', 'ds-uploads', 'project-documents') and o.name like p_study::text || '/%')
       or (o.bucket_id = 'manuscript-figures' and public.figure_manuscript(o.name) in (select id from public.manuscripts where study_id = p_study)))
$$;
revoke all on function public.study_purge_files(uuid) from public, anon, authenticated;
grant execute on function public.study_purge_files(uuid) to service_role;
