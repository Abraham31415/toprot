-- Plan PR 40: optional sync between a Writing document and the copy saved in Google Drive or OneDrive. A link records the cloud file
-- and where both sides stood at the last sync, so a later change on either side (or both) can be noticed and the person can choose:
-- keep both, replace the cloud copy, or bring the cloud version in. Links belong to the person whose Drive or OneDrive holds the copy.
-- Safe to run more than once.

create table if not exists public.cloud_links (
  id uuid primary key default gen_random_uuid(),
  manuscript_id uuid not null references public.manuscripts (id) on delete cascade,
  study_id uuid not null references public.studies (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null check (provider in ('google', 'microsoft')),
  file_id text not null check (length(file_id) between 1 and 300),
  file_name text not null default '' check (length(file_name) <= 300),
  web_url text check (web_url is null or (web_url ~ '^https://' and length(web_url) <= 2000)),
  cloud_version text not null default '' check (length(cloud_version) <= 300),
  local_revision bigint not null default 0,
  last_synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (manuscript_id, user_id, provider, file_id)
);
create index if not exists cloud_links_manuscript_idx on public.cloud_links (manuscript_id, user_id);

alter table public.cloud_links enable row level security;
revoke all on table public.cloud_links from public, anon, authenticated;
grant select on public.cloud_links to authenticated;
drop policy if exists cloud_links_own_read on public.cloud_links;
create policy cloud_links_own_read on public.cloud_links for select to authenticated using (user_id = auth.uid());
