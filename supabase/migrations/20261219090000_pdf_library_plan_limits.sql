-- PDF library limits by plan. Before this every account had 100 PDFs, 100 MB in all and 20 MB per file.
--
--   plan       PDFs    storage          largest file
--   free        100    250 MB           20 MB
--   pro       1,000    2 GB             50 MB
--   advanced  2,000    5 GB             50 MB
--   team      5,000    20 GB, shared    50 MB
--
-- "Team" applies to anyone holding a paid seat in a team with an active Team plan: that team's paid members share one allowance
-- (PDFs and storage together). Everyone else gets their own plan's limits. Limits are rows in pdf_plan_limits; change them with SQL.
-- Lowering a limit or losing a plan never deletes anything: it only stops new uploads until the library is back under the limit.
-- Run in one transaction. Safe to run more than once.

create table if not exists public.pdf_plan_limits (
  plan_key text primary key,
  max_documents int not null check (max_documents > 0),
  max_storage_bytes bigint not null check (max_storage_bytes > 0),
  -- The bucket and the table never accept more than 50 MB, whatever this says.
  max_file_bytes bigint not null check (max_file_bytes > 0 and max_file_bytes <= 52428800),
  updated_at timestamptz not null default now()
);
comment on table public.pdf_plan_limits is 'PDF library limits by plan (plan_key as in public.plans; "team" = a paid seat in a team with an active Team plan, shared by the team). Edit with SQL.';
alter table public.pdf_plan_limits enable row level security;
drop policy if exists "pdf_plan_limits_read" on public.pdf_plan_limits;
create policy "pdf_plan_limits_read" on public.pdf_plan_limits for select using (true);
revoke insert, update, delete on public.pdf_plan_limits from anon, authenticated;

insert into public.pdf_plan_limits (plan_key, max_documents, max_storage_bytes, max_file_bytes) values
  ('free',      100,   262144000,   20971520),  -- 250 MB, 20 MB
  ('pro',       1000,  2147483648,  52428800),  -- 2 GB,   50 MB
  ('advanced',  2000,  5368709120,  52428800),  -- 5 GB,   50 MB
  ('team',      5000,  21474836480, 52428800)   -- 20 GB,  50 MB
on conflict (plan_key) do update set max_documents = excluded.max_documents, max_storage_bytes = excluded.max_storage_bytes,
  max_file_bytes = excluded.max_file_bytes, updated_at = now();

-- The hard ceiling per file goes from 20 MB to 50 MB; the plan's own limit is checked below.
update storage.buckets set file_size_limit = 52428800 where id = 'research-pdfs';
alter table public.pdf_documents drop constraint if exists pdf_documents_file_size_check;
alter table public.pdf_documents add constraint pdf_documents_file_size_check check (file_size > 0 and file_size <= 52428800);

-- The team whose shared allowance a user draws on: a team with an active Team plan where they hold a paid seat (their oldest such
-- membership), or null.
create or replace function public.pdf_library_team(p_user uuid)
returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select m.team_id from public.team_memberships m
   where m.user_id = p_user and m.seat_type = 'paid' and public.team_entitlements(m.team_id) ->> 'state' = 'active'
   order by m.created_at, m.team_id
   limit 1;
$$;

-- The accounts whose PDFs count toward p_user's allowance: the team's paid members, or the user alone.
create or replace function public.pdf_library_pool(p_user uuid)
returns uuid[] language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select array_agg(m.user_id order by m.user_id) from public.team_memberships m where m.team_id = public.pdf_library_team(p_user) and m.seat_type = 'paid'),
    array[p_user]);
$$;

-- Limits and use for p_user. For the server and the triggers; the browser calls pdf_library_limits() for itself.
create or replace function public.pdf_library_usage(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_team uuid; v_plan text; v_pool uuid[]; l public.pdf_plan_limits; v_docs int; v_bytes bigint; v_own int;
begin
  v_team := public.pdf_library_team(p_user);
  if v_team is not null then v_plan := 'team'; else v_plan := coalesce(public.billing_user_plan(p_user), 'free'); end if;
  v_pool := public.pdf_library_pool(p_user);
  select * into l from public.pdf_plan_limits where plan_key = v_plan;
  if not found then select * into l from public.pdf_plan_limits where plan_key = 'free'; end if;
  if not found then l := row('free', 100, 104857600, 20971520, now())::public.pdf_plan_limits; end if;
  select count(*), coalesce(sum(file_size), 0), count(*) filter (where owner_id = p_user) into v_docs, v_bytes, v_own
    from public.pdf_documents where owner_id = any(v_pool);
  return jsonb_build_object('plan', v_plan, 'scope', case when v_team is null then 'user' else 'team' end,
    'max_documents', l.max_documents, 'max_storage_bytes', l.max_storage_bytes, 'max_file_bytes', l.max_file_bytes,
    'documents', v_docs, 'bytes', v_bytes, 'own_documents', v_own);
end $$;
revoke execute on function public.pdf_library_usage(uuid) from public, anon, authenticated;
grant execute on function public.pdf_library_usage(uuid) to service_role;
revoke execute on function public.pdf_library_team(uuid) from public, anon, authenticated;
revoke execute on function public.pdf_library_pool(uuid) from public, anon, authenticated;

-- The signed-in user's own limits and use.
create or replace function public.pdf_library_limits()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select case when auth.uid() is null then null else public.pdf_library_usage(auth.uid()) end;
$$;
revoke execute on function public.pdf_library_limits() from public, anon;
grant execute on function public.pdf_library_limits() to authenticated, service_role;

-- New entries: the plan's file size, number of PDFs and storage. One upload at a time per allowance, so two uploads cannot both squeeze
-- into the last bit of room.
create or replace function public.pdf_documents_enforce_limits() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare u jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('pdf_library:' || coalesce(public.pdf_library_team(new.owner_id)::text, new.owner_id::text), 0));
  u := public.pdf_library_usage(new.owner_id);
  if new.file_size > (u ->> 'max_file_bytes')::bigint then raise exception 'pdf_file_too_large' using errcode = 'P0001'; end if;
  if (u ->> 'documents')::int >= (u ->> 'max_documents')::int then raise exception 'pdf_library_full' using errcode = 'P0001'; end if;
  if (u ->> 'bytes')::bigint + new.file_size > (u ->> 'max_storage_bytes')::bigint then raise exception 'pdf_quota_exceeded' using errcode = 'P0001'; end if;
  return new;
end $$;

-- Stored bytes for an allowance, counting uploads not yet registered for a day (as before).
create or replace function public.research_pdf_bytes_used(p_user uuid)
returns bigint language sql stable security definer set search_path = public, storage as $$
  select coalesce(sum(coalesce((o.metadata ->> 'size')::bigint, 0)), 0)
    from storage.objects o
   where o.bucket_id = 'research-pdfs' and (storage.foldername(o.name))[1] = any(select u::text from unnest(public.pdf_library_pool(p_user)) u)
     and (o.created_at > now() - interval '1 day' or exists (select 1 from public.pdf_documents d where d.storage_path = o.name));
$$;

-- Whether the signed-in user's allowance still has storage room (used by the upload policy, which runs as the user).
create or replace function public.research_pdf_has_room()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null
     and public.research_pdf_bytes_used(auth.uid()) < (public.pdf_library_usage(auth.uid()) ->> 'max_storage_bytes')::bigint;
$$;
revoke execute on function public.research_pdf_has_room() from public, anon;
grant execute on function public.research_pdf_has_room() to authenticated;

-- Uploads stop once the allowance's storage is used up (the plan's limit instead of a fixed 100 MB).
drop policy if exists "research_pdfs_owner_insert" on storage.objects;
create policy "research_pdfs_owner_insert" on storage.objects for insert
  with check (
    bucket_id = 'research-pdfs'
    and (storage.foldername(name))[1] = auth.uid()::text
    and name ~ ('^' || auth.uid()::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$')
    and public.research_pdf_has_room()
  );
