-- Plan PR 31: link a verified ORCID iD to a ToProt profile.
-- The iD is written only by the server after ORCID's own sign-in returns it, so a researcher cannot type someone else's iD.
-- A researcher can remove their own link. Each iD links to one account, which the ORCID sign-in (plan PR 32) relies on.
-- Safe to run more than once.

alter table profiles add column if not exists orcid_id text;
alter table profiles add column if not exists orcid_verified_at timestamptz;

do $$ begin
  alter table profiles add constraint profiles_orcid_format check (orcid_id is null or orcid_id ~ '^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$');
exception when duplicate_object then null; end $$;

create unique index if not exists profiles_orcid_unique on profiles (orcid_id) where orcid_id is not null;

create or replace function protect_profile_orcid() returns trigger language plpgsql as $$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then return new; end if;
  if tg_op = 'INSERT' then
    if new.orcid_id is not null or new.orcid_verified_at is not null then
      raise exception 'An ORCID iD can only be linked by signing in to ORCID.' using errcode = '42501';
    end if;
  elsif (new.orcid_id is distinct from old.orcid_id or new.orcid_verified_at is distinct from old.orcid_verified_at)
        and not (new.orcid_id is null and new.orcid_verified_at is null) then
    raise exception 'An ORCID iD can only be linked by signing in to ORCID.' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists profiles_protect_orcid on profiles;
create trigger profiles_protect_orcid before insert or update on profiles
  for each row execute function protect_profile_orcid();
