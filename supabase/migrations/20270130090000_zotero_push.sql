-- Plan PR 35: Zotero sync, part 2 (sending back). Deleting a reference in ToProt never deletes it in Zotero by itself: the deletion is
-- noted here, and the References page asks whether to move those items to Zotero's trash too or keep them there.
-- Only references linked to a Zotero item in a project that is connected to Zotero are noted. No policies: only the server reads it.
-- Safe to run more than once.

create table if not exists public.zotero_pending_deletions (
  study_id uuid not null,
  zotero_library text not null,
  zotero_key text not null,
  title text not null default '',
  deleted_at timestamptz not null default now(),
  primary key (study_id, zotero_library, zotero_key)
);
alter table public.zotero_pending_deletions enable row level security;
revoke all on table public.zotero_pending_deletions from public, anon, authenticated;

create or replace function public.note_zotero_deletion() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.zotero_key is not null and exists (select 1 from public.zotero_connections where study_id = old.study_id) then
    insert into public.zotero_pending_deletions (study_id, zotero_library, zotero_key, title)
    values (old.study_id, old.zotero_library, old.zotero_key, left(coalesce(old.title, ''), 300))
    on conflict do nothing;
  end if;
  return old;
end $$;

drop trigger if exists study_references_note_zotero_deletion on public.study_references;
create trigger study_references_note_zotero_deletion after delete on public.study_references
  for each row execute function public.note_zotero_deletion();

-- Disconnecting forgets the deletions waiting for an answer.
create or replace function public.forget_zotero_deletions() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from public.zotero_pending_deletions where study_id = old.study_id;
  return old;
end $$;
drop trigger if exists zotero_connections_forget_deletions on public.zotero_connections;
create trigger zotero_connections_forget_deletions after delete on public.zotero_connections
  for each row execute function public.forget_zotero_deletions();
