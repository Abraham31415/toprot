-- A review's screening set (the records Screening screens and the PRISMA diagram counts) can now be several reference collections.
--
-- Each collection says whether it is in the review set (reference_collections.in_review). When no collection of a project is in the
-- review set, Screening screens all of the project's references, as before. "Send whole search to Screening" puts each search in a
-- collection of its own, so a review that sends several searches can now screen all of them without pulling in background references.
--
-- study_review_settings.collection_id held the single collection. Its value is copied into the new flag; the column is no longer read or
-- written by the app and can be dropped by a later migration once this code is live.
--
-- Needs 20261217090000_search_log_and_screening.sql first. Apply as one transaction before deploying the code that uses it.

alter table public.reference_collections add column in_review boolean not null default false;

update public.reference_collections c set in_review = true
  from public.study_review_settings s
  where s.collection_id = c.id and s.study_id = c.study_id;

comment on column public.reference_collections.in_review is
  'In the review set that Screening screens. When no collection of a project is, the review set is all of the project''s references.';
comment on column public.study_review_settings.collection_id is
  'Superseded by reference_collections.in_review (20261231090000_review_collections.sql). No longer used.';

-- Sets the review set in one statement: exactly the given collections (none: all references). Runs as the caller, so row level
-- security on reference_collections decides who may (owners and editors).
create or replace function public.set_review_collections(p_study uuid, p_collections uuid[])
returns void language plpgsql security invoker set search_path = public, pg_temp
as $$
declare v_ids uuid[] := coalesce(p_collections, '{}');
begin
  if not public.can_write_study(p_study) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(v_ids) x(id) where not exists (select 1 from public.reference_collections c where c.id = x.id and c.study_id = p_study)) then
    raise exception 'collection_not_in_project' using errcode = '23503';
  end if;
  update public.reference_collections set in_review = (id = any(v_ids))
    where study_id = p_study and in_review is distinct from (id = any(v_ids));
end $$;

revoke all on function public.set_review_collections(uuid, uuid[]) from public, anon;
grant execute on function public.set_review_collections(uuid, uuid[]) to authenticated;
