-- Plan PRs 43 and 44: the dissertation builder and the manuscript builder. A dissertation or report remembers the protocol version it
-- was written from (the REC-approved one where marked), and an article cut from a dissertation remembers its source, so the
-- Manuscript builder can offer it again. Both nullable; existing documents are untouched. Safe to run more than once.

alter table public.manuscripts add column if not exists protocol_version_id uuid references public.protocol_versions (id) on delete set null;
alter table public.manuscripts add column if not exists source_manuscript_id uuid references public.manuscripts (id) on delete set null;
create index if not exists manuscripts_source_idx on public.manuscripts (source_manuscript_id) where source_manuscript_id is not null;
create index if not exists manuscripts_protocol_version_idx on public.manuscripts (protocol_version_id) where protocol_version_id is not null;
