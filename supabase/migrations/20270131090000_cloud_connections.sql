-- Plan PR 36: Google Drive and OneDrive connections. One connection per person per provider. The tokens are sealed with SECRETS_KEY
-- (AES-256-GCM) by the server before they are stored, and the table has no policies: only the server, with the service role, reads it,
-- so no browser ever sees a token. Deleting the account deletes its connections. Safe to run more than once.

create table if not exists public.cloud_connections (
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null check (provider in ('google', 'microsoft')),
  account_email text,
  account_name text,
  scope text not null default '',
  refresh_token_sealed text not null,
  access_token_sealed text,
  access_expires_at timestamptz,
  status text not null default 'ok' check (status in ('ok', 'reconnect')),
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, provider)
);
alter table public.cloud_connections enable row level security;
revoke all on table public.cloud_connections from public, anon, authenticated;
