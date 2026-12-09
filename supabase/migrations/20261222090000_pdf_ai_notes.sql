-- PDF library: AI answers and paper comparisons saved as notes.
--
-- A saved note is a snapshot of an answer or comparison, with the question asked and which statements were verified. Only the server
-- writes notes: before saving, it checks every "verified" quote again against the PDF page's stored text and downgrades any it cannot
-- find, so a saved note never shows a quote as verified that is not in the paper. The owner reads and deletes their notes.
-- At most 1,000 notes per user. Run in one transaction. Safe to run more than once.

create table if not exists public.pdf_ai_notes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('answer', 'comparison')),
  title text not null check (length(btrim(title)) between 1 and 200),
  question text check (question is null or length(question) <= 1000),
  content jsonb not null check (jsonb_typeof(content) = 'object' and pg_column_size(content) <= 200000),
  document_ids uuid[] not null default '{}' check (cardinality(document_ids) <= 20),
  created_at timestamptz not null default now()
);
create index if not exists pdf_ai_notes_owner_idx on public.pdf_ai_notes (owner_id, created_at desc);

alter table public.pdf_ai_notes enable row level security;
drop policy if exists "pdf_ai_notes_owner_select" on public.pdf_ai_notes;
create policy "pdf_ai_notes_owner_select" on public.pdf_ai_notes for select using (owner_id = auth.uid());
drop policy if exists "pdf_ai_notes_owner_delete" on public.pdf_ai_notes;
create policy "pdf_ai_notes_owner_delete" on public.pdf_ai_notes for delete using (owner_id = auth.uid());
-- The browser can read and delete its own notes, nothing else; the server (service role) creates them.
revoke all on public.pdf_ai_notes from anon, authenticated;
grant select, delete on public.pdf_ai_notes to authenticated;

create or replace function public.pdf_ai_notes_limit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('pdf_ai_notes:' || new.owner_id::text, 0));
  if (select count(*) from public.pdf_ai_notes where owner_id = new.owner_id) >= 1000 then
    raise exception 'pdf_ai_notes_full' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists pdf_ai_notes_limit on public.pdf_ai_notes;
create trigger pdf_ai_notes_limit before insert on public.pdf_ai_notes for each row execute function public.pdf_ai_notes_limit();
