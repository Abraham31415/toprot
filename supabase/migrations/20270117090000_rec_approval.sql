-- The "REC approved" mark (reorganisation plan, PR 15).
-- The research ethics committee (REC) is outside ToProt: the researcher downloads the protocol, submits it, and once the REC approves
-- it, marks that protocol version as approved here with the approval date and, if they want, the REC's reference number and the
-- approval letter. Marking a draft also registers (locks) it, because the approved protocol must not change afterwards; a change
-- after approval is an amendment, a new version that needs its own mark. Supervisors play no part. The mark also ticks the
-- "Ethics approved" milestone with the approval date.
--   protocol_versions.rec_approved_on    the date on the approval letter
--   protocol_versions.rec_reference      the REC's reference number, optional
--   protocol_versions.rec_letter_path    the letter in the protocol-outputs bucket at <study id>/<version id>/..., optional
--   protocol_versions.rec_marked_at/by   who set the mark, and when
-- These are not protocol content columns: an amendment starts without a mark. Additive and safe to run twice.

alter table public.protocol_versions add column if not exists rec_approved_on date;
alter table public.protocol_versions add column if not exists rec_reference text;
alter table public.protocol_versions add column if not exists rec_letter_path text;
alter table public.protocol_versions add column if not exists rec_marked_at timestamptz;
alter table public.protocol_versions add column if not exists rec_marked_by uuid references public.profiles(id) on delete set null;

alter table public.protocol_versions drop constraint if exists protocol_versions_rec_reference_len;
alter table public.protocol_versions add constraint protocol_versions_rec_reference_len check (rec_reference is null or char_length(rec_reference) <= 200);

-- A registered version stays immutable, except that mark_rec_approval may set or clear its REC mark (it says so for its own
-- transaction only). The account deletion clean-up from 20261231100000 is kept, and now also clears rec_marked_by.
create or replace function public.protect_registered_protocol()
returns trigger
language plpgsql
as $$
declare
  v_skip text[] := array['status', 'registered_by', 'approved_by'];
begin
  -- Deleting an account clears its name from these columns (ON DELETE SET NULL). That is allowed; nothing else changes here.
  if tg_op = 'UPDATE' and public.only_clears_deleted_accounts(to_jsonb(old), to_jsonb(new), array['updated_by', 'approved_by', 'registered_by', 'rec_marked_by']) then return new; end if;
  if OLD.status not in ('registered', 'superseded') then
    return NEW;
  end if;

  if coalesce(current_setting('toprot.rec_mark', true), '') = 'on' then
    v_skip := v_skip || array['rec_approved_on', 'rec_reference', 'rec_letter_path', 'rec_marked_at', 'rec_marked_by'];
  end if;

  if (to_jsonb(NEW) - v_skip) is distinct from (to_jsonb(OLD) - v_skip) then
    raise exception 'Registered protocol versions are immutable';
  end if;

  if NEW.status is distinct from OLD.status
     and not (OLD.status = 'registered' and NEW.status = 'superseded') then
    raise exception 'Registered protocol versions are immutable';
  end if;

  if NEW.registered_by is distinct from OLD.registered_by and NEW.registered_by is not null then
    raise exception 'Registered protocol versions are immutable';
  end if;

  if NEW.approved_by is distinct from OLD.approved_by and NEW.approved_by is not null then
    raise exception 'Registered protocol versions are immutable';
  end if;

  return NEW;
end;
$$;

-- Sets (p_date given) or clears (p_date null) the REC mark on a protocol version. Owner only, like locking a protocol.
-- A draft is registered first, superseding the version registered before it. A superseded version cannot be marked.
create or replace function public.mark_rec_approval(p_version uuid, p_date date, p_reference text, p_letter_path text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v record;
  v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
  v_path text := nullif(btrim(coalesce(p_letter_path, '')), '');
begin
  select id, study_id, status into v from public.protocol_versions where id = p_version for update;
  if not found then raise exception 'version_not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.is_study_owner(v.study_id) then raise exception 'not_owner' using errcode = '42501'; end if;
  if v.status = 'superseded' then raise exception 'version_superseded' using errcode = '22023'; end if;
  if p_date is not null and (p_date > current_date + 1 or p_date < date '1990-01-01') then raise exception 'bad_date' using errcode = '22023'; end if;
  if v_ref is not null and char_length(v_ref) > 200 then raise exception 'reference_too_long' using errcode = '22023'; end if;
  if v_path is not null and v_path not like v.study_id::text || '/' || v.id::text || '/%' then raise exception 'bad_letter_path' using errcode = '22023'; end if;

  perform set_config('toprot.rec_mark', 'on', true);

  if p_date is not null and v.status = 'draft' then
    update public.protocol_versions set status = 'superseded' where study_id = v.study_id and status = 'registered' and id <> v.id;
    update public.protocol_versions
       set status = 'registered', registered_at = now(), registration_method = 'self', registered_by = auth.uid()
     where id = v.id;
  end if;

  update public.protocol_versions
     set rec_approved_on = p_date,
         rec_reference = case when p_date is null then null else v_ref end,
         rec_letter_path = case when p_date is null then null else v_path end,
         rec_marked_at = case when p_date is null then null else now() end,
         rec_marked_by = case when p_date is null then null else auth.uid() end
   where id = v.id;

  perform set_config('toprot.rec_mark', '', true);

  if p_date is not null then
    insert into public.milestones (study_id, milestone_type, status, completed_at, updated_by, updated_at)
    values (v.study_id, 'ethics_approved', 'complete', p_date::timestamptz, auth.uid(), now())
    on conflict (study_id, milestone_type) do update
      set status = 'complete', completed_at = excluded.completed_at, updated_by = excluded.updated_by, updated_at = now();
  end if;

  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.mark_rec_approval(uuid, date, text, text) from public, anon;
grant execute on function public.mark_rec_approval(uuid, date, text, text) to authenticated;
