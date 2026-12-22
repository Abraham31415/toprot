-- Plan PR 34: Zotero sync, part 1. A project can be connected to one Zotero library (or one collection in it) with a key that has
-- write access, and new and changed items are pulled into the project's references, on demand or once a day.
-- The key is sealed (AES-256-GCM) by the server before it is stored; the table has no policies, so browsers can never read it and
-- only the server, after checking the person can edit the project, uses it.
-- Each linked reference remembers its Zotero item key and version, and when it was last brought in line with Zotero, so that edits
-- made in ToProt since then are not overwritten (part 2 shows both versions and lets you choose).
-- Safe to run more than once.

create table if not exists public.zotero_connections (
  study_id uuid primary key references public.studies (id) on delete cascade,
  connected_by uuid references public.profiles (id) on delete set null,
  library_kind text not null check (library_kind in ('user', 'group')),
  library_id text not null check (library_id ~ '^[0-9]{1,12}$'),
  collection_key text check (collection_key is null or collection_key ~ '^[A-Z0-9]{8}$'),
  target_collection_id uuid references public.reference_collections (id) on delete set null,
  api_key_sealed text not null check (char_length(api_key_sealed) <= 400),
  auto_pull boolean not null default false,
  last_version bigint not null default 0,
  last_synced_at timestamptz,
  last_result jsonb,
  created_at timestamptz not null default now()
);
alter table public.zotero_connections enable row level security;
revoke all on table public.zotero_connections from public, anon, authenticated;

alter table public.study_references add column if not exists zotero_library text;
alter table public.study_references add column if not exists zotero_key text;
alter table public.study_references add column if not exists zotero_version bigint;
alter table public.study_references add column if not exists zotero_synced_at timestamptz;
-- Set when Zotero changed a reference that was also edited in ToProt: the Zotero version waiting for your choice (part 2).
alter table public.study_references add column if not exists zotero_conflict_version bigint;

do $$ begin
  alter table public.study_references add constraint study_references_zotero_key_check
    check (zotero_key is null or (zotero_key ~ '^[A-Z0-9]{8}$' and zotero_library ~ '^(users|groups)/[0-9]{1,12}$'));
exception when duplicate_object then null; end $$;

create unique index if not exists study_references_zotero_item_idx
  on public.study_references (study_id, zotero_library, zotero_key) where zotero_key is not null;
