-- Plan PR 42: linked figures. A saved Data Studio chart can name the protocol objective it answers, like a saved analysis does, so
-- the figure placed in Writing can be traced back to its objective. Safe to run more than once.

alter table public.ds_charts add column if not exists objective_ref uuid;
create index if not exists ds_charts_objective_idx on public.ds_charts (study_id, objective_ref) where objective_ref is not null;
