-- Library access: the link prefix that opens a paper through the user's own institution library (an EZproxy or similar
-- address), for "Open via my library" in the Literature Explorer and the references list.
--
-- Additive and safe to run more than once. Needs only public.profiles. Kept out of profiles on purpose: profiles can be read
-- by the people a user shares a project or team with, and a library address is the user's own business. Only the user can
-- read or change their row.

create table if not exists public.user_library_access (
  user_id      uuid primary key references public.profiles (id) on delete cascade,
  proxy_prefix text not null check (char_length(proxy_prefix) between 12 and 500 and proxy_prefix ~ '^https://[^[:space:]]+$'),
  updated_at   timestamptz not null default now()
);

alter table public.user_library_access enable row level security;

drop policy if exists user_library_access_own on public.user_library_access;
create policy user_library_access_own on public.user_library_access for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.user_library_access from anon;
grant select, insert, update, delete on public.user_library_access to authenticated;
